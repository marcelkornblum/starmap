import * as THREE from 'three';
import { isRegisteredGpuConstrained } from '../../../services/deviceTierService';
import {
  GalaxyTileStreamer,
  MAX_GALAXY_HULL_DRAW_CALLS,
  type GalaxyHullBatchSnapshot,
  type GalaxyTileStreamerOptions,
} from '../../../services/galaxy/galaxyTileStreamer';
import type { GalaxyShardsIndexManifest } from '../../../types/galaxyShards';
import type { GalaxyTileEntityMetadata } from '../../../utils/galaxyTileCodec';
import type { CartographicHullMaterial } from '../materials/CartographicHullMaterial';
import {
  buildChunkMesh,
  buildEllipsoidInstancedMesh,
  createLodGpuBucket,
  createPooledHullMaterial,
  disposeLodBucket,
  updateLodBucketVisibility,
  type LodGpuBucket,
} from './galaxyTileHullsGpuMeshes';

const DEFAULT_APERTURE_KPC = 3.0;
const DEFAULT_CAM_DIST_KPC = 28.0;
const SPHERE_WIDTH_SEGMENTS = 12;
const SPHERE_HEIGHT_SEGMENTS = 8;
const CONSTRAINED_SPHERE_WIDTH_SEGMENTS = 8;
const CONSTRAINED_SPHERE_HEIGHT_SEGMENTS = 6;

export class GalaxyTileHullsController {
  private readonly streamer: GalaxyTileStreamer;
  private readonly unitSphereGeometry: THREE.SphereGeometry;
  private readonly cloudMeshMat: CartographicHullMaterial;
  private readonly cavityMeshMat: CartographicHullMaterial;
  private readonly cloudInstancedMat: CartographicHullMaterial;
  private readonly cavityInstancedMat: CartographicHullMaterial;
  private readonly cloudMaterials: readonly CartographicHullMaterial[];
  private readonly cavityMaterials: readonly CartographicHullMaterial[];
  private readonly allMaterials: readonly CartographicHullMaterial[];
  private readonly lodBuckets: readonly [LodGpuBucket, LodGpuBucket, LodGpuBucket];
  private activeGroup: THREE.Group | null = null;
  private readonly defaultGetMaxUploads: (() => number) | undefined;
  private fetchImplOverride: typeof fetch | undefined;
  private maxUploadsOverride: (() => number) | undefined;
  private onActiveEntitiesChange: ((entities: readonly GalaxyTileEntityMetadata[]) => void) | undefined;
  private lastNotifiedRevision = -1;
  private pendingNotificationScheduled = false;
  private isDisposed = false;
  private readonly isConstrainedGpu: boolean;
  private readonly notifyEntitiesTask: () => void;

  constructor(streamerOptions: GalaxyTileStreamerOptions = {}) {
    this.fetchImplOverride = streamerOptions.fetchImpl;
    this.defaultGetMaxUploads = streamerOptions.getMaxUploadsPerFrame;
    this.streamer = new GalaxyTileStreamer({
      ...streamerOptions,
      fetchImpl: (input, init) => (this.fetchImplOverride ?? fetch)(input, init),
      getMaxUploadsPerFrame: () => {
        if (this.maxUploadsOverride) return this.maxUploadsOverride();
        if (this.defaultGetMaxUploads) return this.defaultGetMaxUploads();
        return 1;
      },
    });
    const isConstrainedGpu = isRegisteredGpuConstrained();
    this.isConstrainedGpu = isConstrainedGpu;
    this.unitSphereGeometry = new THREE.SphereGeometry(
      1,
      isConstrainedGpu ? CONSTRAINED_SPHERE_WIDTH_SEGMENTS : SPHERE_WIDTH_SEGMENTS,
      isConstrainedGpu ? CONSTRAINED_SPHERE_HEIGHT_SEGMENTS : SPHERE_HEIGHT_SEGMENTS,
    );

    const meshSide = isConstrainedGpu ? THREE.FrontSide : THREE.DoubleSide;
    this.cloudMeshMat = createPooledHullMaterial('cloud-hachure', false, true, meshSide);
    this.cavityMeshMat = createPooledHullMaterial('cavity-hatch', false, true, meshSide);
    this.cloudInstancedMat = createPooledHullMaterial('cloud-hachure', true, false);
    this.cavityInstancedMat = createPooledHullMaterial('cavity-hatch', true, false);

    this.cloudMaterials = [this.cloudMeshMat, this.cloudInstancedMat];
    this.cavityMaterials = [this.cavityMeshMat, this.cavityInstancedMat];
    this.allMaterials = [...this.cloudMaterials, ...this.cavityMaterials];
    this.lodBuckets = [createLodGpuBucket(), createLodGpuBucket(), createLodGpuBucket()];

    this.notifyEntitiesTask = () => {
      this.pendingNotificationScheduled = false;
      if (this.isDisposed || !this.onActiveEntitiesChange) return;
      const snapshot = this.streamer.getBatchSnapshot();
      if (snapshot.revision === this.lastNotifiedRevision) return;
      this.lastNotifiedRevision = snapshot.revision;
      this.onActiveEntitiesChange(snapshot.activeEntities);
    };
  }

  attachGroup(group: THREE.Group | null): void {
    this.activeGroup = group;
  }

  setOnActiveEntitiesChange(
    callback: ((entities: readonly GalaxyTileEntityMetadata[]) => void) | undefined,
  ): void {
    this.onActiveEntitiesChange = callback;
  }

  setFetchImpl(fetchImpl: typeof fetch | undefined): void {
    this.fetchImplOverride = fetchImpl;
  }

  setGetMaxUploadsPerFrame(getMaxUploads: (() => number) | undefined): void {
    this.maxUploadsOverride = getMaxUploads;
  }

  setManifest(manifest: GalaxyShardsIndexManifest): void {
    if (this.isDisposed) return;
    this.streamer.setManifest(manifest);
  }

  updateColors(
    categoryPlanet: string,
    stateFocus: string,
    categoryOrbit: string,
    gridSecondaryColor: string,
  ): void {
    if (this.isDisposed) return;
    for (let i = 0; i < this.cloudMaterials.length; i++) {
      const mat = this.cloudMaterials[i];
      if (!mat) continue;
      mat.setColor(categoryPlanet);
      mat.setSecondaryColor(stateFocus);
    }
    for (let i = 0; i < this.cavityMaterials.length; i++) {
      const mat = this.cavityMaterials[i];
      if (!mat) continue;
      mat.setColor(categoryOrbit);
      mat.setSecondaryColor(gridSecondaryColor);
    }
  }

  updateOpacity(opacity: number): void {
    if (this.isDisposed) return;
    const safeOpacity = Number.isFinite(opacity) ? Math.min(1, Math.max(0, opacity)) : 1;
    for (let i = 0; i < this.allMaterials.length; i++) {
      this.allMaterials[i]?.setOpacity(safeOpacity);
    }
  }

  tickFrame(
    group: THREE.Group | null,
    focusPoint: THREE.Vector3,
    apertureRadius: number,
    cameraDistance: number,
    pixelRatio: number,
    invalidate?: () => void,
  ): void {
    if (this.isDisposed || !group) return;
    this.activeGroup = group;

    const safeAperture =
      Number.isFinite(apertureRadius) && apertureRadius > 0
        ? apertureRadius
        : DEFAULT_APERTURE_KPC;
    const safeCamDist =
      Number.isFinite(cameraDistance) && cameraDistance > 0
        ? cameraDistance
        : DEFAULT_CAM_DIST_KPC;
    const safeDpr = Number.isFinite(pixelRatio) && pixelRatio >= 1 ? pixelRatio : 1;

    for (let i = 0; i < this.allMaterials.length; i++) {
      const mat = this.allMaterials[i];
      if (!mat) continue;
      mat.setScope(focusPoint, safeAperture, safeCamDist);
      mat.setPixelRatio(safeDpr);
    }

    const tickResult = this.streamer.tick(
      focusPoint.x,
      focusPoint.y,
      focusPoint.z,
      safeAperture,
      safeCamDist,
    );
    const hideInstanced = this.isConstrainedGpu && safeCamDist >= 22.0;
    if (!tickResult.changed) {
      for (let i = 0; i < this.lodBuckets.length; i++) {
        const b = this.lodBuckets[i];
        if (b) updateLodBucketVisibility(b, focusPoint, safeAperture, hideInstanced);
      }
      if (this.streamer.getPendingUploadCount() > 0) invalidate?.();
      return;
    }

    this.rebuildGroup(group, tickResult.batch);
    for (let i = 0; i < this.lodBuckets.length; i++) {
      const b = this.lodBuckets[i];
      if (b) updateLodBucketVisibility(b, focusPoint, safeAperture, hideInstanced);
    }
    invalidate?.();
    if (this.onActiveEntitiesChange && !this.pendingNotificationScheduled) {
      this.pendingNotificationScheduled = true;
      queueMicrotask(this.notifyEntitiesTask);
    }
  }

  private rebuildGroup(group: THREE.Group, batch: GalaxyHullBatchSnapshot): void {
    const totalCalls = batch.meshChunks.length + batch.ellipsoidBatches.length;
    if (batch.totalDrawCalls > MAX_GALAXY_HULL_DRAW_CALLS || totalCalls > MAX_GALAXY_HULL_DRAW_CALLS) {
      throw new Error(
        `Galaxy hull draw call cap exceeded: ${totalCalls} > ${MAX_GALAXY_HULL_DRAW_CALLS}`,
      );
    }

    for (let lodIdx = 0; lodIdx < batch.lodBuckets.length; lodIdx++) {
      const lodSnapshot = batch.lodBuckets[lodIdx];
      const gpuBucket = this.lodBuckets[lodIdx];
      if (!lodSnapshot || !gpuBucket || gpuBucket.revision === lodSnapshot.revision) continue;

      disposeLodBucket(gpuBucket, group);

      for (let i = 0; i < lodSnapshot.meshChunks.length; i++) {
        const chunk = lodSnapshot.meshChunks[i];
        if (!chunk || chunk.vertexCount === 0 || chunk.indexCount === 0) continue;
        const mat = chunk.patternMode === 'cavity-hatch' ? this.cavityMeshMat : this.cloudMeshMat;
        group.add(buildChunkMesh(chunk, mat, gpuBucket));
      }

      for (let i = 0; i < lodSnapshot.ellipsoidBatches.length; i++) {
        const ellBatch = lodSnapshot.ellipsoidBatches[i];
        if (!ellBatch || ellBatch.count <= 0) continue;
        const mat =
          ellBatch.patternMode === 'cavity-hatch' ? this.cavityInstancedMat : this.cloudInstancedMat;
        group.add(buildEllipsoidInstancedMesh(this.unitSphereGeometry, ellBatch, mat, gpuBucket));
      }

      gpuBucket.revision = lodSnapshot.revision;
    }
  }

  dispose(): void {
    if (this.isDisposed) return;
    this.isDisposed = true;
    this.onActiveEntitiesChange = undefined;
    for (let i = 0; i < this.lodBuckets.length; i++) {
      const bucket = this.lodBuckets[i];
      if (bucket) disposeLodBucket(bucket, this.activeGroup);
    }
    this.activeGroup?.clear();
    this.activeGroup = null;
    this.unitSphereGeometry.dispose();
    for (let i = 0; i < this.allMaterials.length; i++) {
      this.allMaterials[i]?.dispose();
    }
    this.streamer.dispose();
  }
}
