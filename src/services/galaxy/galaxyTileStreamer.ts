import { fetchGalaxyShardsIndex, fetchGalaxyTile, getCachedGalaxyShardsIndex, getCachedGalaxyTile } from '../../data/galaxyTileRepository';
import type { GalaxyShardsIndexManifest, GalaxyShardTileDescriptor, GalaxyTileLod } from '../../types/galaxyShards';
import type { GalaxyTilePayload } from '../../utils/galaxyTileCodec';
import { getDeviceTierBudget } from '../deviceTierService';
import { EMPTY_GALAXY_BATCH_SNAPSHOT, buildHullBatchSnapshot, type GalaxyHullBatchSnapshot } from './galaxyTileBatching';
import { distanceToAabbKpc, selectActiveTileIds, type GalaxyLodBandState } from './galaxyTileSelection';

export {
  MAX_GALAXY_HULL_DRAW_CALLS, MAX_DRAW_CALLS_PER_LOD, MAX_RENDERABLE_ELLIPSOID_SEMI_AXIS_KPC,
  GALAXY_CONFIDENCE_FLOAT_CONFIRMED, GALAXY_CONFIDENCE_FLOAT_CANDIDATE, GALAXY_CONFIDENCE_FLOAT_PROJECTED,
  classifyHullPatternMode, isRenderableVolumetricEllipsoid, isRenderableVolumetricHullKind,
  mapConfidenceCodeToFloat, buildHullBatchSnapshot, type GalaxyConfidenceTier,
  type GalaxyEllipsoidInstanceBatch, type GalaxyHullBatchBuildOptions, type GalaxyHullBatchSnapshot,
  type GalaxyHullPatternMode, type GalaxyLodHullBucket, type GalaxyMergedMeshChunk,
} from './galaxyTileBatching';
export { distanceToAabbKpc, selectActiveTileIds, type GalaxyLodBandState } from './galaxyTileSelection';

const DEFAULT_MAX_UPLOADS_PER_FRAME = 1;
const SELECTION_EPSILON_KPC = 0.02;

export interface DisposableGpuResource { dispose: () => void; }
export interface GalaxyTileStreamerOptions {
  readonly manifest?: GalaxyShardsIndexManifest;
  readonly fetchImpl?: typeof fetch;
  readonly getMaxUploadsPerFrame?: () => number;
  readonly onQueueReady?: () => void;
  readonly onEvict?: (evictedTileIds: readonly string[]) => void;
  readonly onError?: (error: unknown, tileId?: string) => void;
}
export interface GalaxyTileTickResult {
  readonly changed: boolean;
  readonly evictedTileIds: readonly string[];
  readonly uploadedTileIds: readonly string[];
  readonly batch: GalaxyHullBatchSnapshot;
}

const defaultGetMaxUploadsPerFrame = (): number => getDeviceTierBudget().maxGpuUploadsPerFrame;

/**
 * Stateful multi-LOD spatial tile streamer for `/galaxy` hull meshes and oriented ellipsoids.
 */
export class GalaxyTileStreamer {
  private readonly fetchImpl: typeof fetch;
  private readonly getMaxUploadsPerFrame: () => number;
  private readonly onQueueReady?: () => void;
  private readonly onEvict?: (evictedTileIds: readonly string[]) => void;
  private readonly onError?: (error: unknown, tileId?: string) => void;
  private manifest: GalaxyShardsIndexManifest | undefined;
  private manifestFetchController: AbortController | null = null;
  private readonly descriptorById = new Map<string, GalaxyShardTileDescriptor>();
  private readonly bandState: GalaxyLodBandState = { lod1Active: false, lod2Active: false };
  private activeDesiredIds = new Set<string>();
  private prevDesiredIds = new Set<string>();
  private readonly inFlightFetches = new Map<string, AbortController>();
  private readonly fetchedPayloads = new Map<string, GalaxyTilePayload>();
  private readonly residentTiles = new Map<string, GalaxyTilePayload>();
  private readonly readyQueue: string[] = [];
  private readonly trackedResources = new Set<DisposableGpuResource>();
  private readonly scratchDistanceById = new Map<string, number>();
  private readonly scratchMissingTiles: GalaxyShardTileDescriptor[] = [];
  private readonly scratchEvictedIds: string[] = [];
  private readonly scratchUploadedIds: string[] = [];
  private readonly scratchDirtyLods = new Set<GalaxyTileLod>();
  private readonly scratchTickResult = {
    changed: false, evictedTileIds: this.scratchEvictedIds,
    uploadedTileIds: this.scratchUploadedIds, batch: EMPTY_GALAXY_BATCH_SNAPSHOT,
  };
  private batchSnapshot: GalaxyHullBatchSnapshot = EMPTY_GALAXY_BATCH_SNAPSHOT;
  private revision = 0;
  private isDisposed = false;
  private manifestDirty = true;
  private lastSelX = 0;
  private lastSelY = 0;
  private lastSelZ = 0;
  private lastSelAperture = 0;
  private lastSelCamDist = 0;

  constructor(options: GalaxyTileStreamerOptions = {}) {
    this.fetchImpl = options.fetchImpl ?? fetch;
    this.getMaxUploadsPerFrame = options.getMaxUploadsPerFrame ?? defaultGetMaxUploadsPerFrame;
    this.onQueueReady = options.onQueueReady;
    this.onEvict = options.onEvict;
    this.onError = options.onError;
    if (options.manifest) this.setManifest(options.manifest);
  }

  /** Sets or replaces the spatial shards index manifest synchronously. */
  setManifest(manifest: GalaxyShardsIndexManifest): void {
    this.manifest = manifest;
    this.manifestDirty = true;
    this.descriptorById.clear();
    for (let i = 0; i < manifest.tiles.length; i++) {
      const tile = manifest.tiles[i];
      if (tile) this.descriptorById.set(tile.tileId, tile);
    }
  }

  /** Registers a GPU resource for deterministic `.dispose()` cleanup when the streamer is disposed. */
  trackGpuResource(resource: DisposableGpuResource): void {
    if (this.isDisposed) { resource.dispose(); return; }
    this.trackedResources.add(resource);
  }

  /** Returns the latest draw-call-capped hull batch snapshot. */
  getBatchSnapshot(): GalaxyHullBatchSnapshot { return this.batchSnapshot; }

  /** Returns the number of decoded tiles waiting for GPU upload budget. */
  getPendingUploadCount(): number { return this.readyQueue.length; }

  /** Updates LOD selection, evicts out-of-range tiles, queues fetches, and drains up to maxGpuUploadsPerFrame. */
  tick(focusX: number, focusY: number, focusZ: number, apertureRadiusKpc: number, cameraDistanceKpc: number): GalaxyTileTickResult {
    this.scratchEvictedIds.length = 0;
    this.scratchUploadedIds.length = 0;
    this.scratchDirtyLods.clear();
    if (this.isDisposed) {
      this.scratchTickResult.changed = false;
      this.scratchTickResult.batch = this.batchSnapshot;
      return this.scratchTickResult;
    }
    if (!this.manifest) {
      const cachedManifest = getCachedGalaxyShardsIndex();
      if (cachedManifest) this.setManifest(cachedManifest);
      else {
        this.ensureManifestFetch();
        this.scratchTickResult.changed = false;
        this.scratchTickResult.batch = this.batchSnapshot;
        return this.scratchTickResult;
      }
    }

    this.updateFrameSelection(focusX, focusY, focusZ, apertureRadiusKpc, cameraDistanceKpc);
    this.drainUploadQueue(focusX, focusY, focusZ);

    const changed = this.scratchEvictedIds.length > 0 || this.scratchUploadedIds.length > 0;
    if (changed) {
      this.revision += 1;
      this.batchSnapshot = buildHullBatchSnapshot(this.residentTiles, this.revision, {
        previousSnapshot: this.batchSnapshot, dirtyLods: this.scratchDirtyLods,
      });
      if (this.scratchEvictedIds.length > 0) this.onEvict?.(this.scratchEvictedIds);
    }
    this.scratchTickResult.changed = changed;
    this.scratchTickResult.batch = this.batchSnapshot;
    return this.scratchTickResult;
  }

  private ensureManifestFetch(): void {
    if (this.manifestFetchController || this.isDisposed) return;
    const controller = new AbortController();
    this.manifestFetchController = controller;
    fetchGalaxyShardsIndex(this.fetchImpl, controller.signal)
      .then((manifest) => {
        if (this.isDisposed || controller.signal.aborted) return;
        this.manifestFetchController = null;
        this.setManifest(manifest);
        this.onQueueReady?.();
      })
      .catch((err: unknown) => {
        if (this.manifestFetchController === controller) this.manifestFetchController = null;
        if (!controller.signal.aborted) this.onError?.(err);
      });
  }

  private updateFrameSelection(focusX: number, focusY: number, focusZ: number, apertureRadiusKpc: number, cameraDistanceKpc: number): void {
    if (!this.manifest) return;
    if (
      !this.manifestDirty &&
      Math.abs(focusX - this.lastSelX) <= SELECTION_EPSILON_KPC &&
      Math.abs(focusY - this.lastSelY) <= SELECTION_EPSILON_KPC &&
      Math.abs(focusZ - this.lastSelZ) <= SELECTION_EPSILON_KPC &&
      Math.abs(apertureRadiusKpc - this.lastSelAperture) <= SELECTION_EPSILON_KPC &&
      Math.abs(cameraDistanceKpc - this.lastSelCamDist) <= SELECTION_EPSILON_KPC
    ) return;
    this.manifestDirty = false;
    this.lastSelX = focusX; this.lastSelY = focusY; this.lastSelZ = focusZ;
    this.lastSelAperture = apertureRadiusKpc; this.lastSelCamDist = cameraDistanceKpc;
    this.activeDesiredIds.clear();
    for (const id of this.prevDesiredIds) this.activeDesiredIds.add(id);
    selectActiveTileIds(this.manifest, focusX, focusY, focusZ, apertureRadiusKpc, cameraDistanceKpc, this.activeDesiredIds, this.bandState);

    for (const prevId of this.prevDesiredIds) {
      if (this.activeDesiredIds.has(prevId)) continue;
      const inflight = this.inFlightFetches.get(prevId);
      if (inflight) { inflight.abort(); this.inFlightFetches.delete(prevId); }
      this.fetchedPayloads.delete(prevId);
      this.removeFromReadyQueue(prevId);
      const evictedPayload = this.residentTiles.get(prevId);
      if (evictedPayload && this.residentTiles.delete(prevId)) {
        this.scratchEvictedIds.push(prevId);
        this.scratchDirtyLods.add(evictedPayload.lod);
      }
    }

    this.scratchMissingTiles.length = 0;
    this.scratchDistanceById.clear();
    for (const desiredId of this.activeDesiredIds) {
      if (this.residentTiles.has(desiredId) || this.inFlightFetches.has(desiredId) || this.fetchedPayloads.has(desiredId)) continue;
      const desc = this.descriptorById.get(desiredId);
      if (!desc) continue;
      this.scratchDistanceById.set(desiredId, distanceToAabbKpc(focusX, focusY, focusZ, desc.boundsKpc));
      this.scratchMissingTiles.push(desc);
    }

    const prevTmp = this.prevDesiredIds;
    this.prevDesiredIds = this.activeDesiredIds;
    this.activeDesiredIds = prevTmp;

    if (this.scratchMissingTiles.length > 1) {
      this.scratchMissingTiles.sort(
        (a, b) => (this.scratchDistanceById.get(a.tileId) ?? 0) - (this.scratchDistanceById.get(b.tileId) ?? 0),
      );
    }
    for (let i = 0; i < this.scratchMissingTiles.length; i++) {
      const desc = this.scratchMissingTiles[i];
      if (!desc) continue;
      const cached = getCachedGalaxyTile(desc.logicalPath);
      if (cached) { this.fetchedPayloads.set(desc.tileId, cached); this.readyQueue.push(desc.tileId); }
      else this.startTileFetch(desc);
    }
  }

  private startTileFetch(desc: GalaxyShardTileDescriptor): void {
    const controller = new AbortController();
    this.inFlightFetches.set(desc.tileId, controller);
    fetchGalaxyTile(desc.logicalPath, this.fetchImpl, controller.signal)
      .then((payload) => {
        if (this.inFlightFetches.get(desc.tileId) === controller) this.inFlightFetches.delete(desc.tileId);
        if (this.isDisposed || controller.signal.aborted || !this.prevDesiredIds.has(desc.tileId)) return;
        if (!this.residentTiles.has(desc.tileId) && !this.fetchedPayloads.has(desc.tileId)) {
          const wasQueueEmpty = this.readyQueue.length === 0;
          this.fetchedPayloads.set(desc.tileId, payload);
          this.readyQueue.push(desc.tileId);
          if (wasQueueEmpty) this.onQueueReady?.();
        }
      })
      .catch((err: unknown) => {
        if (this.inFlightFetches.get(desc.tileId) === controller) this.inFlightFetches.delete(desc.tileId);
        if (!controller.signal.aborted) this.onError?.(err, desc.tileId);
      });
  }

  private removeFromReadyQueue(tileId: string): void {
    for (let i = this.readyQueue.length - 1; i >= 0; i--) { if (this.readyQueue[i] === tileId) this.readyQueue.splice(i, 1); }
  }

  private drainUploadQueue(focusX: number, focusY: number, focusZ: number): void {
    if (this.readyQueue.length === 0) return;
    if (this.readyQueue.length > 1) {
      this.readyQueue.sort((a, b) => {
        const descA = this.descriptorById.get(a);
        const descB = this.descriptorById.get(b);
        const distA = descA ? distanceToAabbKpc(focusX, focusY, focusZ, descA.boundsKpc) : Infinity;
        const distB = descB ? distanceToAabbKpc(focusX, focusY, focusZ, descB.boundsKpc) : Infinity;
        return distA - distB;
      });
    }
    const rawLimit = this.getMaxUploadsPerFrame();
    const limit = Number.isFinite(rawLimit) ? Math.max(0, Math.floor(rawLimit)) : DEFAULT_MAX_UPLOADS_PER_FRAME;
    let uploaded = 0;
    while (uploaded < limit && this.readyQueue.length > 0) {
      const tileId = this.readyQueue.shift();
      if (!tileId) continue;
      const payload = this.fetchedPayloads.get(tileId);
      this.fetchedPayloads.delete(tileId);
      if (!payload || !this.prevDesiredIds.has(tileId)) continue;
      this.residentTiles.set(tileId, payload);
      this.scratchUploadedIds.push(tileId);
      this.scratchDirtyLods.add(payload.lod);
      uploaded += 1;
    }
  }

  /** Aborts all in-flight fetches, notifies eviction for active tiles, and disposes tracked GPU resources. */
  dispose(): void {
    if (this.isDisposed) return;
    this.isDisposed = true;
    this.manifestDirty = true;
    this.manifestFetchController?.abort();
    this.manifestFetchController = null;
    for (const controller of this.inFlightFetches.values()) controller.abort();
    this.inFlightFetches.clear();
    const remainingIds = Array.from(this.residentTiles.keys());
    this.residentTiles.clear();
    this.fetchedPayloads.clear();
    this.readyQueue.length = 0;
    this.activeDesiredIds.clear();
    this.prevDesiredIds.clear();
    this.revision += 1;
    this.batchSnapshot = { ...EMPTY_GALAXY_BATCH_SNAPSHOT, revision: this.revision };
    if (remainingIds.length > 0) this.onEvict?.(remainingIds);
    for (const resource of this.trackedResources) resource.dispose();
    this.trackedResources.clear();
  }
}
