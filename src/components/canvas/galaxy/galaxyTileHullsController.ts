import * as THREE from 'three';
import { isRegisteredGpuConstrained } from '../../../services/deviceTierService';
import type { GalaxyHullBatchSnapshot } from '../../../services/galaxy/galaxyTileBatching';
import {
  GalaxyTileStreamer,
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
import {
  GALAXY_TILE_HULLS_CONFIG,
  type PinnedEntitySnapshot,
  type TileHullsSceneConfig,
} from './tileHullsConfig';

const EMPTY_PINNED_SNAPSHOT: PinnedEntitySnapshot = {
  focusedId: null,
  selectedId: null,
  hoveredId: null,
};

export interface GalaxyTileHullsControllerOptions extends GalaxyTileStreamerOptions {
  readonly config?: TileHullsSceneConfig;
  readonly shouldDeferInvalidate?: () => boolean;
}

/** Shared imperative WebGL tile-hull controller configured per scene (`pc` data space). */
export class GalaxyTileHullsController {
  private readonly config: TileHullsSceneConfig;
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
  private readonly shouldDeferInvalidate?: () => boolean;
  private activeGroup: THREE.Group | null = null;
  private readonly defaultGetMaxBucketRebuilds: (() => number) | undefined;
  private fetchImplOverride: typeof fetch | undefined;
  private maxBucketRebuildsOverride: (() => number) | undefined;
  private onActiveEntitiesChange: ((entities: readonly GalaxyTileEntityMetadata[]) => void) | undefined;
  private onBatchSnapshotChange: ((batch: GalaxyHullBatchSnapshot) => void) | undefined;
  private lastNotifiedRevision = -1;
  private pendingNotificationScheduled = false;
  private isDisposed = false;
  private readonly isConstrainedGpu: boolean;
  private readonly notifyBatchTask: () => void;

  constructor(options: GalaxyTileHullsControllerOptions = {}) {
    const config = options.config ?? GALAXY_TILE_HULLS_CONFIG;
    this.config = config;
    this.shouldDeferInvalidate = options.shouldDeferInvalidate;
    this.fetchImplOverride = options.fetchImpl;
    this.defaultGetMaxBucketRebuilds = options.getMaxBucketRebuildsPerFrame;
    this.streamer = new GalaxyTileStreamer({
      ...options,
      maxDrawCalls: config.maxDrawCalls,
      spatialHashCellSizePc: config.spatialHashCellSizePc,
      includeActiveEntity: config.includeActiveEntity,
      selectionEpsilonPc: config.selectionEpsilonPc,
      maxSelectionRadiusPc: config.maxSelectionRadiusPc,
      getMaxResidentTiles: config.getMaxResidentTiles,
      fetchImpl: (input, init) => (this.fetchImplOverride ?? fetch)(input, init),
      getMaxBucketRebuildsPerFrame: () => {
        if (this.maxBucketRebuildsOverride) return this.maxBucketRebuildsOverride();
        if (this.defaultGetMaxBucketRebuilds) return this.defaultGetMaxBucketRebuilds();
        return 1;
      },
    });
    const isConstrainedGpu = isRegisteredGpuConstrained();
    this.isConstrainedGpu = isConstrainedGpu;
    this.unitSphereGeometry = new THREE.SphereGeometry(
      1,
      isConstrainedGpu ? config.constrainedSphereWidthSegments : config.sphereWidthSegments,
      isConstrainedGpu ? config.constrainedSphereHeightSegments : config.sphereHeightSegments,
    );

    const meshSide = isConstrainedGpu ? THREE.FrontSide : THREE.DoubleSide;
    this.cloudMeshMat = createPooledHullMaterial(config, 'cloud-hachure', false, true, meshSide);
    this.cavityMeshMat = createPooledHullMaterial(config, 'cavity-hatch', false, true, meshSide);
    this.cloudInstancedMat = createPooledHullMaterial(config, 'cloud-hachure', true, false);
    this.cavityInstancedMat = createPooledHullMaterial(config, 'cavity-hatch', true, false);

    this.cloudMaterials = [this.cloudMeshMat, this.cloudInstancedMat];
    this.cavityMaterials = [this.cavityMeshMat, this.cavityInstancedMat];
    this.allMaterials = [...this.cloudMaterials, ...this.cavityMaterials];
    this.lodBuckets = [createLodGpuBucket(), createLodGpuBucket(), createLodGpuBucket()];

    this.notifyBatchTask = () => {
      this.pendingNotificationScheduled = false;
      if (this.isDisposed || (!this.onActiveEntitiesChange && !this.onBatchSnapshotChange)) return;
      const snapshot = this.streamer.getBatchSnapshot();
      if (snapshot.revision === this.lastNotifiedRevision) return;
      this.lastNotifiedRevision = snapshot.revision;
      this.onActiveEntitiesChange?.(snapshot.activeEntities);
      this.onBatchSnapshotChange?.(snapshot);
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

  setOnBatchSnapshotChange(
    callback: ((batch: GalaxyHullBatchSnapshot) => void) | undefined,
  ): void {
    this.onBatchSnapshotChange = callback;
  }

  setFetchImpl(fetchImpl: typeof fetch | undefined): void {
    this.fetchImplOverride = fetchImpl;
  }

  setGetMaxBucketRebuildsPerFrame(getMax: (() => number) | undefined): void {
    this.maxBucketRebuildsOverride = getMax;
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
    focusPointPc: THREE.Vector3,
    apertureRadiusPc: number,
    cameraDistancePc: number,
    pixelRatio: number,
    invalidate?: () => void,
    pinned: PinnedEntitySnapshot = EMPTY_PINNED_SNAPSHOT,
  ): void {
    if (this.isDisposed || !group) return;
    this.activeGroup = group;

    const safeAperture =
      Number.isFinite(apertureRadiusPc) && apertureRadiusPc > 0
        ? apertureRadiusPc
        : this.config.defaultAperturePc;
    const safeCamDist =
      Number.isFinite(cameraDistancePc) && cameraDistancePc > 0
        ? cameraDistancePc
        : this.config.defaultCamDistPc;
    const safeDpr = Number.isFinite(pixelRatio) && pixelRatio >= 1 ? pixelRatio : 1;

    for (let i = 0; i < this.allMaterials.length; i++) {
      const mat = this.allMaterials[i];
      if (!mat) continue;
      mat.setScope(focusPointPc, safeAperture, safeCamDist);
      mat.setPixelRatio(safeDpr);
    }

    const tickResult = this.streamer.tick(
      focusPointPc.x,
      focusPointPc.y,
      focusPointPc.z,
      safeAperture,
      safeCamDist,
    );
    const hideInstanced =
      this.isConstrainedGpu &&
      this.config.shouldHideInstancedEllipsoids(safeCamDist, tickResult.batch.spatialGrid, pinned);

    if (!tickResult.changed) {
      for (let i = 0; i < this.lodBuckets.length; i++) {
        const b = this.lodBuckets[i];
        if (b) updateLodBucketVisibility(b, focusPointPc, safeAperture, hideInstanced);
      }
      if (this.streamer.getPendingUploadCount() > 0 && !this.shouldDeferInvalidate?.()) {
        invalidate?.();
      }
      return;
    }

    this.rebuildGroup(group, tickResult.batch);
    for (let i = 0; i < this.lodBuckets.length; i++) {
      const b = this.lodBuckets[i];
      if (b) updateLodBucketVisibility(b, focusPointPc, safeAperture, hideInstanced);
    }
    if (!this.shouldDeferInvalidate?.()) invalidate?.();
    if ((this.onActiveEntitiesChange || this.onBatchSnapshotChange) && !this.pendingNotificationScheduled) {
      this.pendingNotificationScheduled = true;
      queueMicrotask(this.notifyBatchTask);
    }
  }

  private rebuildGroup(group: THREE.Group, batch: GalaxyHullBatchSnapshot): void {
    const totalCalls = batch.meshChunks.length + batch.ellipsoidBatches.length;
    if (batch.totalDrawCalls > this.config.maxDrawCalls || totalCalls > this.config.maxDrawCalls) {
      throw new Error(
        `Tile hull draw call cap exceeded: ${totalCalls} > ${this.config.maxDrawCalls}`,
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
    this.onBatchSnapshotChange = undefined;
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
