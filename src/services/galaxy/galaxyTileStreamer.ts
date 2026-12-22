import { fetchGalaxyShardsIndex, fetchGalaxyTile, getCachedGalaxyShardsIndex, getCachedGalaxyTile } from '../../data/galaxyTileRepository';
import type { GalaxyShardsIndexManifest, GalaxyShardTileDescriptor, GalaxyTileLod } from '../../types/galaxyShards';
import type { GalaxyTilePayload } from '../../utils/galaxyTileCodec';
import { getDeviceTierBudget } from '../deviceTierService';
import { DEFAULT_GALAXY_HASH_CELL_SIZE_PC } from './galaxySpatialHash';
import type { ActiveTileEntityPredicate } from './galaxyTileBatchCollection';
import {
  EMPTY_GALAXY_BATCH_SNAPSHOT,
  MAX_GALAXY_HULL_DRAW_CALLS,
  buildHullBatchSnapshot,
  type GalaxyHullBatchSnapshot,
} from './galaxyTileBatching';
import { distanceToAabb, selectActiveTileIds, trimDesiredTilesToCap, type GalaxyLodBandState } from './galaxyTileSelection';

const DEFAULT_MAX_BUCKET_REBUILDS_PER_FRAME = 1;
const DEFAULT_SELECTION_EPSILON_PC = 20;

export interface GalaxyTileStreamerOptions {
  readonly manifest?: GalaxyShardsIndexManifest;
  readonly fetchImpl?: typeof fetch;
  readonly getMaxBucketRebuildsPerFrame?: () => number;
  readonly getMaxResidentTiles?: () => number;
  readonly maxDrawCalls?: number;
  readonly spatialHashCellSizePc?: number;
  readonly includeActiveEntity?: ActiveTileEntityPredicate;
  readonly selectionEpsilonPc?: number;
  readonly maxSelectionRadiusPc?: number;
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

const defaultGetMaxBucketRebuildsPerFrame = (): number => getDeviceTierBudget().maxGpuUploadsPerFrame;

/**
 * Stateful multi-LOD spatial tile streamer shared by `/galaxy` and `/neighbourhood` in parsecs.
 */
export class GalaxyTileStreamer {
  private readonly fetchImpl: typeof fetch;
  private readonly getMaxBucketRebuildsPerFrame: () => number;
  private readonly getMaxResidentTiles?: () => number;
  private readonly maxDrawCalls: number;
  private readonly spatialHashCellSizePc: number;
  private readonly includeActiveEntity?: ActiveTileEntityPredicate;
  private readonly selectionEpsilonPc: number;
  private readonly maxSelectionRadiusPc?: number;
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
  private readonly scratchDistanceById = new Map<string, number>();
  private readonly scratchDesiredTiles: GalaxyShardTileDescriptor[] = [];
  private readonly scratchMissingTiles: GalaxyShardTileDescriptor[] = [];
  private readonly scratchEvictedIds: string[] = [];
  private readonly scratchUploadedIds: string[] = [];
  private readonly scratchDirtyLods = new Set<GalaxyTileLod>();
  private readonly scratchAllowedLods = new Set<GalaxyTileLod>();
  private readonly scratchDeferredQueue: string[] = [];
  private readonly scratchTickResult = {
    changed: false,
    evictedTileIds: this.scratchEvictedIds,
    uploadedTileIds: this.scratchUploadedIds,
    batch: EMPTY_GALAXY_BATCH_SNAPSHOT,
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
  private sortFocusX = 0;
  private sortFocusY = 0;
  private sortFocusZ = 0;

  private readonly compareMissingTiles = (a: GalaxyShardTileDescriptor, b: GalaxyShardTileDescriptor): number => {
    const diff = (this.scratchDistanceById.get(a.tileId) ?? 0) - (this.scratchDistanceById.get(b.tileId) ?? 0);
    if (diff !== 0) return diff;
    return a.tileId < b.tileId ? -1 : a.tileId > b.tileId ? 1 : 0;
  };

  private readonly compareReadyIds = (a: string, b: string): number => {
    const descA = this.descriptorById.get(a);
    const descB = this.descriptorById.get(b);
    const distA = descA ? distanceToAabb(this.sortFocusX, this.sortFocusY, this.sortFocusZ, descA.bounds) : Infinity;
    const distB = descB ? distanceToAabb(this.sortFocusX, this.sortFocusY, this.sortFocusZ, descB.bounds) : Infinity;
    return distA - distB;
  };

  constructor(options: GalaxyTileStreamerOptions = {}) {
    this.fetchImpl = options.fetchImpl ?? fetch;
    this.getMaxBucketRebuildsPerFrame = options.getMaxBucketRebuildsPerFrame ?? defaultGetMaxBucketRebuildsPerFrame;
    this.getMaxResidentTiles = options.getMaxResidentTiles;
    this.maxDrawCalls = options.maxDrawCalls ?? MAX_GALAXY_HULL_DRAW_CALLS;
    this.spatialHashCellSizePc = options.spatialHashCellSizePc ?? DEFAULT_GALAXY_HASH_CELL_SIZE_PC;
    this.includeActiveEntity = options.includeActiveEntity;
    this.selectionEpsilonPc = options.selectionEpsilonPc ?? DEFAULT_SELECTION_EPSILON_PC;
    this.maxSelectionRadiusPc = options.maxSelectionRadiusPc;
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

  /** Returns the latest draw-call-capped hull batch snapshot. */
  getBatchSnapshot(): GalaxyHullBatchSnapshot { return this.batchSnapshot; }

  /** Returns the number of decoded tiles waiting for a LOD-bucket rebuild budget slot. */
  getPendingUploadCount(): number { return this.readyQueue.length; }

  /** Updates LOD selection (pc), evicts out-of-range tiles, queues fetches, and drains up to `maxBucketRebuildsPerFrame` LOD buckets. */
  tick(focusX: number, focusY: number, focusZ: number, apertureRadiusPc: number, cameraDistancePc: number): GalaxyTileTickResult {
    this.scratchEvictedIds.length = 0;
    this.scratchUploadedIds.length = 0;
    this.scratchDirtyLods.clear();
    const valid = !this.isDisposed && Number.isFinite(focusX) && Number.isFinite(focusY) && Number.isFinite(focusZ) && Number.isFinite(apertureRadiusPc) && Number.isFinite(cameraDistancePc);
    if (!valid) { this.scratchTickResult.changed = false; this.scratchTickResult.batch = this.batchSnapshot; return this.scratchTickResult; }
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

    this.updateFrameSelection(focusX, focusY, focusZ, apertureRadiusPc, cameraDistancePc);
    this.drainUploadQueue(focusX, focusY, focusZ);

    const changed = this.scratchEvictedIds.length > 0 || this.scratchUploadedIds.length > 0;
    if (changed) {
      this.revision += 1;
      this.batchSnapshot = buildHullBatchSnapshot(this.residentTiles, this.revision, {
        previousSnapshot: this.batchSnapshot,
        dirtyLods: this.scratchDirtyLods,
        maxDrawCalls: this.maxDrawCalls,
        spatialHashCellSizePc: this.spatialHashCellSizePc,
        includeActiveEntity: this.includeActiveEntity,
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

  private updateFrameSelection(focusX: number, focusY: number, focusZ: number, apertureRadiusPc: number, cameraDistancePc: number): void {
    if (!this.manifest) return;
    if (
      !this.manifestDirty &&
      Math.abs(focusX - this.lastSelX) <= this.selectionEpsilonPc &&
      Math.abs(focusY - this.lastSelY) <= this.selectionEpsilonPc &&
      Math.abs(focusZ - this.lastSelZ) <= this.selectionEpsilonPc &&
      Math.abs(apertureRadiusPc - this.lastSelAperture) <= this.selectionEpsilonPc &&
      Math.abs(cameraDistancePc - this.lastSelCamDist) <= this.selectionEpsilonPc
    ) return;
    this.manifestDirty = false;
    this.lastSelX = focusX; this.lastSelY = focusY; this.lastSelZ = focusZ;
    this.lastSelAperture = apertureRadiusPc; this.lastSelCamDist = cameraDistancePc;
    this.activeDesiredIds.clear();
    for (const id of this.prevDesiredIds) this.activeDesiredIds.add(id);
    selectActiveTileIds(
      this.manifest, focusX, focusY, focusZ, apertureRadiusPc, cameraDistancePc,
      this.activeDesiredIds, this.bandState,
      this.maxSelectionRadiusPc !== undefined ? { maxSelectionRadiusPc: this.maxSelectionRadiusPc } : undefined,
    );

    this.scratchDistanceById.clear();
    if (this.getMaxResidentTiles) {
      trimDesiredTilesToCap(
        this.activeDesiredIds, this.descriptorById, focusX, focusY, focusZ,
        this.getMaxResidentTiles(), this.scratchDistanceById, this.scratchDesiredTiles, this.compareMissingTiles,
      );
    }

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
    for (const desiredId of this.activeDesiredIds) {
      if (this.residentTiles.has(desiredId) || this.inFlightFetches.has(desiredId) || this.fetchedPayloads.has(desiredId)) continue;
      const desc = this.descriptorById.get(desiredId);
      if (!desc) continue;
      if (!this.scratchDistanceById.has(desiredId)) this.scratchDistanceById.set(desiredId, distanceToAabb(focusX, focusY, focusZ, desc.bounds));
      this.scratchMissingTiles.push(desc);
    }
    const prevTmp = this.prevDesiredIds; this.prevDesiredIds = this.activeDesiredIds; this.activeDesiredIds = prevTmp;
    if (this.scratchMissingTiles.length > 1) this.scratchMissingTiles.sort(this.compareMissingTiles);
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
    for (let i = this.readyQueue.length - 1; i >= 0; i--) if (this.readyQueue[i] === tileId) this.readyQueue.splice(i, 1);
  }

  private drainUploadQueue(focusX: number, focusY: number, focusZ: number): void {
    if (this.readyQueue.length === 0) return;
    if (this.readyQueue.length > 1) {
      this.sortFocusX = focusX; this.sortFocusY = focusY; this.sortFocusZ = focusZ;
      this.readyQueue.sort(this.compareReadyIds);
    }
    const rawLimit = this.getMaxBucketRebuildsPerFrame();
    const limit = Number.isFinite(rawLimit) ? Math.max(0, Math.floor(rawLimit)) : DEFAULT_MAX_BUCKET_REBUILDS_PER_FRAME;
    if (limit <= 0) return;
    this.scratchAllowedLods.clear();
    for (const dirtyLod of this.scratchDirtyLods) this.scratchAllowedLods.add(dirtyLod);
    this.scratchDeferredQueue.length = 0;
    for (let i = 0; i < this.readyQueue.length; i++) {
      const tileId = this.readyQueue[i];
      if (!tileId) continue;
      const payload = this.fetchedPayloads.get(tileId);
      if (!payload || !this.prevDesiredIds.has(tileId)) { this.fetchedPayloads.delete(tileId); continue; }
      if (!this.scratchAllowedLods.has(payload.lod)) {
        if (this.scratchAllowedLods.size >= limit) { this.scratchDeferredQueue.push(tileId); continue; }
        this.scratchAllowedLods.add(payload.lod);
      }
      this.fetchedPayloads.delete(tileId);
      this.residentTiles.set(tileId, payload);
      this.scratchUploadedIds.push(tileId);
      this.scratchDirtyLods.add(payload.lod);
    }
    this.readyQueue.length = 0;
    for (let i = 0; i < this.scratchDeferredQueue.length; i++) {
      const id = this.scratchDeferredQueue[i];
      if (id) this.readyQueue.push(id);
    }
  }

  /** Aborts all in-flight fetches and notifies eviction for active tiles. */
  dispose(): void {
    if (this.isDisposed) return;
    this.isDisposed = true;
    this.manifestDirty = true;
    this.manifestFetchController?.abort();
    this.manifestFetchController = null;
    for (const controller of this.inFlightFetches.values()) controller.abort();
    this.inFlightFetches.clear();
    const remainingIds = Array.from(this.residentTiles.keys());
    this.residentTiles.clear(); this.fetchedPayloads.clear(); this.readyQueue.length = 0;
    this.activeDesiredIds.clear(); this.prevDesiredIds.clear(); this.scratchDesiredTiles.length = 0;
    this.revision += 1;
    this.batchSnapshot = { ...EMPTY_GALAXY_BATCH_SNAPSHOT, revision: this.revision };
    if (remainingIds.length > 0) this.onEvict?.(remainingIds);
  }
}
