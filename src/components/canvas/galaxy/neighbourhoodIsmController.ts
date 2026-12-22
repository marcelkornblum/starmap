import * as THREE from 'three';
import { isRegisteredGpuConstrained } from '../../../services/deviceTierService';
import type {
  NeighbourhoodIsmBatchSnapshot,
  NeighbourhoodIsmEntityMetadata,
} from '../../../services/galaxy/neighbourhoodIsmPacker';
import {
  NeighbourhoodIsmStreamer,
  type NeighbourhoodIsmStreamerOptions,
} from '../../../services/galaxy/neighbourhoodIsmStreamer';
import { useUIStore } from '../../../stores/useUIStore';
import type { GalaxyShardsIndexManifest } from '../../../types/galaxyShards';
import type { CartographicHullMaterial } from '../materials/CartographicHullMaterial';
import {
  createLodGpuBucket,
  disposeLodBucket,
  updateLodBucketVisibility,
  type LodGpuBucket,
} from './galaxyTileHullsGpuMeshes';
import { createNeighbourhoodHullMaterial } from './neighbourhoodIsmMaterials';
import {
  isAnyPinnedIdInGrid,
  rebuildNeighbourhoodIsmGroup,
} from './neighbourhoodIsmControllerHelpers';

const DEFAULT_APERTURE_PC = 10.0;
const DEFAULT_CAM_DIST_PC = 40.0;
const SPHERE_WIDTH_SEGMENTS = 20;
const SPHERE_HEIGHT_SEGMENTS = 14;
const CONSTRAINED_SPHERE_WIDTH_SEGMENTS = 8;
const CONSTRAINED_SPHERE_HEIGHT_SEGMENTS = 6;

/** Imperative WebGL streaming controller for `/neighbourhood` `LOD 2` ISM volumetric hulls. */
export class NeighbourhoodIsmController {
  private readonly streamer: NeighbourhoodIsmStreamer;
  private readonly isConstrainedGpu: boolean;
  private readonly unitSphereGeometry: THREE.SphereGeometry;
  private readonly cloudMaterials: readonly [CartographicHullMaterial, CartographicHullMaterial];
  private readonly cavityMaterials: readonly [CartographicHullMaterial, CartographicHullMaterial];
  private readonly allMaterials: readonly CartographicHullMaterial[];
  private readonly gpuBucket: LodGpuBucket;
  private activeGroup: THREE.Group | null = null;
  private readonly defaultGetMaxUploads: (() => number) | undefined;
  private fetchImplOverride: typeof fetch | undefined;
  private maxUploadsOverride: (() => number) | undefined;
  private onActiveEntitiesChange: ((entities: readonly NeighbourhoodIsmEntityMetadata[]) => void) | undefined;
  private onBatchSnapshotChange: ((batch: NeighbourhoodIsmBatchSnapshot) => void) | undefined;
  private lastNotifiedRevision = -1;
  private pendingNotificationScheduled = false;
  private isDisposed = false;
  private readonly notifyBatchTask: () => void;

  constructor(streamerOptions: NeighbourhoodIsmStreamerOptions = {}) {
    this.fetchImplOverride = streamerOptions.fetchImpl;
    this.defaultGetMaxUploads = streamerOptions.getMaxUploadsPerFrame;
    this.streamer = new NeighbourhoodIsmStreamer({
      ...streamerOptions,
      fetchImpl: (input, init) => (this.fetchImplOverride ?? fetch)(input, init),
      getMaxUploadsPerFrame: () => (this.maxUploadsOverride ?? this.defaultGetMaxUploads)?.() ?? 1,
    });
    this.isConstrainedGpu = isRegisteredGpuConstrained();
    this.unitSphereGeometry = new THREE.SphereGeometry(
      1,
      this.isConstrainedGpu ? CONSTRAINED_SPHERE_WIDTH_SEGMENTS : SPHERE_WIDTH_SEGMENTS,
      this.isConstrainedGpu ? CONSTRAINED_SPHERE_HEIGHT_SEGMENTS : SPHERE_HEIGHT_SEGMENTS,
    );
    const cloudMeshMat = createNeighbourhoodHullMaterial('cloud-hachure', false, true, this.isConstrainedGpu ? THREE.FrontSide : THREE.DoubleSide);
    const cloudInstMat = createNeighbourhoodHullMaterial('cloud-hachure', true, false);
    const cavityMeshMat = createNeighbourhoodHullMaterial('cavity-hatch', false, true);
    const cavityInstMat = createNeighbourhoodHullMaterial('cavity-hatch', true, false);
    this.cloudMaterials = [cloudMeshMat, cloudInstMat];
    this.cavityMaterials = [cavityMeshMat, cavityInstMat];
    this.allMaterials = [cloudMeshMat, cloudInstMat, cavityMeshMat, cavityInstMat];
    this.gpuBucket = createLodGpuBucket();
    this.notifyBatchTask = () => {
      this.pendingNotificationScheduled = false;
      if (this.isDisposed || (!this.onActiveEntitiesChange && !this.onBatchSnapshotChange)) return;
      const snapshot = this.streamer.getBatchSnapshot();
      if (snapshot.revision === this.lastNotifiedRevision) return;
      this.lastNotifiedRevision = snapshot.revision;
      this.onActiveEntitiesChange?.(snapshot.activeIsmEntities);
      this.onBatchSnapshotChange?.(snapshot);
    };
  }

  attachGroup(group: THREE.Group | null): void { this.activeGroup = group; }
  setOnActiveEntitiesChange(cb: ((entities: readonly NeighbourhoodIsmEntityMetadata[]) => void) | undefined): void {
    this.onActiveEntitiesChange = cb;
  }
  setOnBatchSnapshotChange(cb: ((batch: NeighbourhoodIsmBatchSnapshot) => void) | undefined): void {
    this.onBatchSnapshotChange = cb;
  }
  setFetchImpl(fetchImpl: typeof fetch | undefined): void { this.fetchImplOverride = fetchImpl; }
  setGetMaxUploadsPerFrame(getMaxUploads: (() => number) | undefined): void { this.maxUploadsOverride = getMaxUploads; }
  setManifest(manifest: GalaxyShardsIndexManifest): void { if (!this.isDisposed) this.streamer.setManifest(manifest); }

  updateColors(categoryPlanet: string, stateFocus: string, categoryOrbit: string, gridSecondaryColor: string): void {
    if (this.isDisposed) return;
    for (let i = 0; i < this.cloudMaterials.length; i++) {
      this.cloudMaterials[i]?.setColor(categoryPlanet);
      this.cloudMaterials[i]?.setSecondaryColor(stateFocus);
    }
    for (let i = 0; i < this.cavityMaterials.length; i++) {
      this.cavityMaterials[i]?.setColor(categoryOrbit);
      this.cavityMaterials[i]?.setSecondaryColor(gridSecondaryColor);
    }
  }

  updateOpacity(opacity: number): void {
    if (this.isDisposed) return;
    const safeOpacity = Number.isFinite(opacity) ? Math.min(1, Math.max(0, opacity)) : 1;
    for (let i = 0; i < this.allMaterials.length; i++) this.allMaterials[i]?.setOpacity(safeOpacity);
  }

  tickFrame(
    group: THREE.Group | null,
    focusPoint: THREE.Vector3,
    apertureRadiusPc: number,
    cameraDistancePc: number,
    pixelRatio: number,
    focusedId: string | null,
    selectedId: string | null,
    hoveredId: string | null,
    invalidate?: () => void,
    selectedIds?: ReadonlySet<string>,
  ): void {
    if (this.isDisposed || !group) return;
    this.activeGroup = group;
    const safeAperturePc = Number.isFinite(apertureRadiusPc) && apertureRadiusPc > 0 ? apertureRadiusPc : DEFAULT_APERTURE_PC;
    const safeCamDistPc = Number.isFinite(cameraDistancePc) && cameraDistancePc > 0 ? cameraDistancePc : DEFAULT_CAM_DIST_PC;
    const safeDpr = Number.isFinite(pixelRatio) && pixelRatio >= 1 ? pixelRatio : 1;
    for (let i = 0; i < this.allMaterials.length; i++) {
      this.allMaterials[i]?.setScope(focusPoint, safeAperturePc, safeCamDistPc);
      this.allMaterials[i]?.setPixelRatio(safeDpr);
    }
    const tickResult = this.streamer.tick(focusPoint.x, focusPoint.y, focusPoint.z, safeAperturePc, safeCamDistPc);
    if (tickResult.changed) {
      this.rebuildGroup(group, tickResult.batch);
      if (!useUIStore.getState().isCameraTransitioning) invalidate?.();
      if ((this.onActiveEntitiesChange || this.onBatchSnapshotChange) && !this.pendingNotificationScheduled) {
        this.pendingNotificationScheduled = true;
        queueMicrotask(this.notifyBatchTask);
      }
    } else if (this.streamer.getPendingUploadCount() > 0 && !useUIStore.getState().isCameraTransitioning) {
      invalidate?.();
    }
    let hideInstanced = false;
    if (this.isConstrainedGpu) {
      const isIsmPinned = isAnyPinnedIdInGrid(
        tickResult.batch.spatialGridPc,
        focusedId,
        selectedId,
        hoveredId,
        selectedIds,
      );
      hideInstanced = !isIsmPinned && (safeCamDistPc <= 9.0 || (focusedId !== null && safeCamDistPc <= 28.0));
    }
    updateLodBucketVisibility(this.gpuBucket, focusPoint, safeAperturePc, hideInstanced);
  }

  private rebuildGroup(group: THREE.Group, batch: NeighbourhoodIsmBatchSnapshot): void {
    rebuildNeighbourhoodIsmGroup(group, batch, this.gpuBucket, this.unitSphereGeometry, this.cloudMaterials, this.cavityMaterials);
  }

  dispose(): void {
    if (this.isDisposed) return;
    this.isDisposed = true;
    this.onActiveEntitiesChange = undefined;
    this.onBatchSnapshotChange = undefined;
    disposeLodBucket(this.gpuBucket, this.activeGroup);
    this.activeGroup?.clear();
    this.activeGroup = null;
    this.unitSphereGeometry.dispose();
    for (let i = 0; i < this.allMaterials.length; i++) this.allMaterials[i]?.dispose();
    this.streamer.dispose();
  }
}
