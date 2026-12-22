import * as THREE from 'three';
import { getApertureActiveCutoff, isRegisteredGpuConstrained } from '../../../services/deviceTierService';
import {
  GalaxyApertureThrottleController, areOrderedIdsEqual, cloneGalaxyApertureEvaluation,
  createGalaxyApertureScratch, rankGalaxyApertureCandidates, type GalaxyApertureScratchBuffer,
} from '../../../services/galaxy/galaxyApertureRanking';
import type { NeighbourhoodIsmBatchSnapshot, NeighbourhoodIsmEntityMetadata } from '../../../services/galaxy/neighbourhoodIsmPacker';
import { NeighbourhoodIsmStreamer, type NeighbourhoodIsmStreamerOptions } from '../../../services/galaxy/neighbourhoodIsmStreamer';
import { useUIStore } from '../../../stores/useUIStore';
import type { GalaxyShardsIndexManifest } from '../../../types/galaxyShards';
import { areSetsEqual } from '../entity/spatialEntityReducers';
import type { CartographicHullMaterial } from '../materials/CartographicHullMaterial';
import { createLodGpuBucket, disposeLodBucket, updateLodBucketVisibility, type LodGpuBucket } from './galaxyTileHullsGpuMeshes';
import { createNeighbourhoodHullMaterial } from './neighbourhoodIsmMaterials';
import {
  commitNeighbourhoodIsmSnapshotToStore,
  hasClampedIsmAnchorDrifted,
  isAnyPinnedIdInGrid,
  rebuildNeighbourhoodIsmGroup,
  recordCommittedIsmPositions,
  type NeighbourhoodIsmCommitSnapshot,
} from './neighbourhoodIsmControllerHelpers';

const NEIGHBOURHOOD_ISM_THROTTLE_MS = 80;

const DEFAULT_APERTURE_PC = 10.0;
const DEFAULT_CAM_DIST_PC = 40.0;
const APERTURE_EVAL_EPSILON_PC = 1e-3;
const APERTURE_FRAME_EPSILON_PC = 0.5;
const SPHERE_WIDTH_SEGMENTS = 20;
const SPHERE_HEIGHT_SEGMENTS = 14;
const CONSTRAINED_SPHERE_WIDTH_SEGMENTS = 8;
const CONSTRAINED_SPHERE_HEIGHT_SEGMENTS = 6;
const EMPTY_ID_SET: ReadonlySet<string> = new Set<string>();

/** Imperative WebGL and aperture controller for `/neighbourhood` `LOD 2` ISM volumetric hulls. */
export class NeighbourhoodIsmController {
  private readonly streamer: NeighbourhoodIsmStreamer;
  private readonly isConstrainedGpu: boolean;
  private readonly unitSphereGeometry: THREE.SphereGeometry;
  private readonly cloudMaterials: readonly [CartographicHullMaterial, CartographicHullMaterial];
  private readonly cavityMaterials: readonly [CartographicHullMaterial, CartographicHullMaterial];
  private readonly allMaterials: readonly CartographicHullMaterial[];
  private readonly gpuBucket: LodGpuBucket;
  private readonly throttle: GalaxyApertureThrottleController<NeighbourhoodIsmCommitSnapshot>;
  private readonly rankingScratch: GalaxyApertureScratchBuffer = createGalaxyApertureScratch();
  private readonly scratchFocusPc: [number, number, number] = [0, 0, 0];
  private readonly lastEvaluatedFocusPc: [number, number, number] = [0, 0, 0];
  private activeGroup: THREE.Group | null = null;
  private readonly defaultGetMaxUploads: (() => number) | undefined;
  private fetchImplOverride: typeof fetch | undefined;
  private maxUploadsOverride: (() => number) | undefined;
  private onActiveEntitiesChange: ((entities: readonly NeighbourhoodIsmEntityMetadata[]) => void) | undefined;
  private lastNotifiedRevision = -1;
  private pendingNotificationScheduled = false;
  private inFrameTick = false;
  private pendingMicrotaskSnapshot: NeighbourhoodIsmCommitSnapshot | null = null;
  private commitMicrotaskScheduled = false;
  private batchDirty = false;
  private hasEvaluatedFocus = false;
  private lastEvaluatedBatchRevision = -1;
  private lastEvaluatedRadiusPc: number | null = null;
  private lastEvaluatedCutoff: number | null = null;
  private lastEvaluatedFocusedId: string | null = null;
  private lastEvaluatedSelectedId: string | null = null;
  private lastEvaluatedSelectedIds: ReadonlySet<string> = EMPTY_ID_SET;
  private readonly scratchFallbackSelectedIds = new Set<string>();
  private lastEvaluatedHoveredId: string | null = null;
  private lastCommittedFocusPc: readonly [number, number, number] | null = null;
  private lastCommittedRadiusPc: number | null = null;
  private lastCommittedBatchRevision = -1;
  private lastCommittedFocusedId: string | null = null;
  private lastCommittedSelectedId: string | null = null;
  private lastCommittedSelectedIds: ReadonlySet<string> = EMPTY_ID_SET;
  private lastCommittedHoveredId: string | null = null;
  private readonly lastCommittedPositionById = new Map<string, readonly [number, number, number]>();
  private isDisposed = false;
  private readonly notifyEntitiesTask: () => void;
  private readonly flushMicrotaskCommit: () => void;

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
    this.throttle = new GalaxyApertureThrottleController<NeighbourhoodIsmCommitSnapshot>(
      (snapshot) => { this.applyCommit(snapshot); },
      NEIGHBOURHOOD_ISM_THROTTLE_MS,
    );
    this.notifyEntitiesTask = () => {
      this.pendingNotificationScheduled = false;
      if (this.isDisposed || !this.onActiveEntitiesChange) return;
      const snapshot = this.streamer.getBatchSnapshot();
      if (snapshot.revision === this.lastNotifiedRevision) return;
      this.lastNotifiedRevision = snapshot.revision;
      this.onActiveEntitiesChange(snapshot.activeIsmEntities);
    };
    this.flushMicrotaskCommit = () => {
      this.commitMicrotaskScheduled = false;
      if (this.isDisposed || !this.pendingMicrotaskSnapshot) return;
      const next = this.pendingMicrotaskSnapshot;
      this.pendingMicrotaskSnapshot = null;
      commitNeighbourhoodIsmSnapshotToStore(next);
    };
  }

  attachGroup(group: THREE.Group | null): void { this.activeGroup = group; }
  setOnActiveEntitiesChange(cb: ((entities: readonly NeighbourhoodIsmEntityMetadata[]) => void) | undefined): void { this.onActiveEntitiesChange = cb; }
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
    group: THREE.Group | null, focusPoint: THREE.Vector3, apertureRadiusPc: number, cameraDistancePc: number,
    pixelRatio: number, viewportWidthPx: number | undefined, focusedId: string | null, selectedId: string | null, hoveredId: string | null, invalidate?: () => void, selectedIds?: ReadonlySet<string>,
  ): void {
    if (this.isDisposed || !group) return;
    this.inFrameTick = true;
    try {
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
        this.batchDirty = true;
        if (!useUIStore.getState().isCameraTransitioning) invalidate?.();
        if (this.onActiveEntitiesChange && !this.pendingNotificationScheduled) {
          this.pendingNotificationScheduled = true;
          queueMicrotask(this.notifyEntitiesTask);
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
      let effectiveSelectedIds: ReadonlySet<string> = EMPTY_ID_SET;
      if (selectedIds) effectiveSelectedIds = selectedIds;
      else if (selectedId) {
        this.scratchFallbackSelectedIds.clear();
        this.scratchFallbackSelectedIds.add(selectedId);
        effectiveSelectedIds = this.scratchFallbackSelectedIds;
      }
      this.tickAperture(focusPoint, safeAperturePc, viewportWidthPx, focusedId, selectedId, effectiveSelectedIds, hoveredId, tickResult.batch);
    } finally {
      this.inFrameTick = false;
    }
  }

  private tickAperture(
    focusPoint: THREE.Vector3, apertureRadiusPc: number, viewportWidthPx: number | undefined,
    focusedId: string | null, selectedId: string | null, selectedIds: ReadonlySet<string>, hoveredId: string | null, batch: NeighbourhoodIsmBatchSnapshot,
  ): void {
    const cutoff = getApertureActiveCutoff(viewportWidthPx ?? 0);
    const prev = this.lastEvaluatedFocusPc;
    const isPinnedSame =
      focusedId === this.lastEvaluatedFocusedId && selectedId === this.lastEvaluatedSelectedId &&
      hoveredId === this.lastEvaluatedHoveredId && areSetsEqual(selectedIds, this.lastEvaluatedSelectedIds);
    if (useUIStore.getState().isCameraTransitioning && this.hasEvaluatedFocus && !this.batchDirty && isPinnedSame) return;
    if (
      !this.batchDirty && this.hasEvaluatedFocus && this.lastEvaluatedBatchRevision === batch.revision &&
      this.lastEvaluatedRadiusPc !== null && cutoff === this.lastEvaluatedCutoff && isPinnedSame &&
      Math.abs(focusPoint.x - prev[0]) <= APERTURE_EVAL_EPSILON_PC && Math.abs(focusPoint.y - prev[1]) <= APERTURE_EVAL_EPSILON_PC &&
      Math.abs(focusPoint.z - prev[2]) <= APERTURE_EVAL_EPSILON_PC && Math.abs(apertureRadiusPc - this.lastEvaluatedRadiusPc) <= APERTURE_EVAL_EPSILON_PC
    ) return;
    this.batchDirty = false;
    this.lastEvaluatedBatchRevision = batch.revision;
    prev[0] = focusPoint.x; prev[1] = focusPoint.y; prev[2] = focusPoint.z;
    this.hasEvaluatedFocus = true; this.lastEvaluatedRadiusPc = apertureRadiusPc; this.lastEvaluatedCutoff = cutoff;
    this.lastEvaluatedFocusedId = focusedId; this.lastEvaluatedSelectedId = selectedId;
    this.lastEvaluatedHoveredId = hoveredId;
    if (!areSetsEqual(selectedIds, this.lastEvaluatedSelectedIds)) {
      this.lastEvaluatedSelectedIds = selectedIds.size === 0 ? EMPTY_ID_SET : new Set(selectedIds);
    }
    if (batch.spatialGridPc.itemCount === 0 && this.throttle.getLastCommittedIds() === null) return;
    this.scratchFocusPc[0] = focusPoint.x; this.scratchFocusPc[1] = focusPoint.y; this.scratchFocusPc[2] = focusPoint.z;
    const evaluation = rankGalaxyApertureCandidates({
      grid: batch.spatialGridPc, focusKpc: this.scratchFocusPc, apertureRadiusKpc: apertureRadiusPc, maxActiveEntities: cutoff, scratch: this.rankingScratch,
    });
    const lastIds = this.throttle.getLastCommittedIds();
    const idsChanged = lastIds === null || !areOrderedIdsEqual(lastIds, evaluation.orderedIds);
    const pinnedUnchanged = focusedId === this.lastCommittedFocusedId && selectedId === this.lastCommittedSelectedId &&
      hoveredId === this.lastCommittedHoveredId && areSetsEqual(this.lastEvaluatedSelectedIds, this.lastCommittedSelectedIds);
    const isTransitioning = useUIStore.getState().isCameraTransitioning;
    const anchorDrifted = !isTransitioning && hasClampedIsmAnchorDrifted(
      evaluation, batch.spatialGridPc, this.scratchFocusPc, apertureRadiusPc,
      this.lastCommittedPositionById, focusedId, selectedId, this.lastEvaluatedSelectedIds, hoveredId,
    );
    if (!idsChanged && this.lastCommittedBatchRevision === batch.revision && pinnedUnchanged) {
      const pf = this.lastCommittedFocusPc, pr = this.lastCommittedRadiusPc;
      const moved = pf === null || pr === null ||
        Math.abs(focusPoint.x - pf[0]) > APERTURE_FRAME_EPSILON_PC || Math.abs(focusPoint.y - pf[1]) > APERTURE_FRAME_EPSILON_PC ||
        Math.abs(focusPoint.z - pf[2]) > APERTURE_FRAME_EPSILON_PC || Math.abs(apertureRadiusPc - pr) > APERTURE_FRAME_EPSILON_PC;
      if (!moved && !anchorDrifted) return;
    }
    const clonedEvaluation = cloneGalaxyApertureEvaluation(evaluation);
    this.throttle.submit({
      orderedIds: clonedEvaluation.orderedIds, evaluation: clonedEvaluation, grid: batch.spatialGridPc,
      focusPointPc: [focusPoint.x, focusPoint.y, focusPoint.z], apertureRadiusPc, batchRevision: batch.revision,
      focusedId, selectedId, selectedIds: this.lastEvaluatedSelectedIds, hoveredId,
    }, !idsChanged);
  }

  private applyCommit(snapshot: NeighbourhoodIsmCommitSnapshot): void {
    if (this.isDisposed) return;
    this.lastCommittedFocusPc = snapshot.focusPointPc;
    this.lastCommittedRadiusPc = snapshot.apertureRadiusPc;
    this.lastCommittedBatchRevision = snapshot.batchRevision;
    this.lastCommittedFocusedId = snapshot.focusedId;
    this.lastCommittedSelectedId = snapshot.selectedId;
    this.lastCommittedHoveredId = snapshot.hoveredId;
    this.lastCommittedSelectedIds = snapshot.selectedIds;
    recordCommittedIsmPositions(snapshot, this.lastCommittedPositionById);
    if (this.inFrameTick) {
      this.pendingMicrotaskSnapshot = snapshot;
      if (!this.commitMicrotaskScheduled) {
        this.commitMicrotaskScheduled = true;
        queueMicrotask(this.flushMicrotaskCommit);
      }
      return;
    }
    this.pendingMicrotaskSnapshot = null;
    commitNeighbourhoodIsmSnapshotToStore(snapshot);
  }

  private rebuildGroup(group: THREE.Group, batch: NeighbourhoodIsmBatchSnapshot): void {
    rebuildNeighbourhoodIsmGroup(group, batch, this.gpuBucket, this.unitSphereGeometry, this.cloudMaterials, this.cavityMaterials);
  }

  dispose(): void {
    if (this.isDisposed) return;
    this.isDisposed = true;
    this.pendingMicrotaskSnapshot = null;
    this.commitMicrotaskScheduled = false;
    this.onActiveEntitiesChange = undefined;
    this.throttle.dispose();
    disposeLodBucket(this.gpuBucket, this.activeGroup);
    this.activeGroup?.clear();
    this.activeGroup = null;
    this.unitSphereGeometry.dispose();
    for (let i = 0; i < this.allMaterials.length; i++) this.allMaterials[i]?.dispose();
    this.streamer.dispose();
  }
}
