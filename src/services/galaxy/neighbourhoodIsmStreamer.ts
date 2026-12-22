import { PC_PER_KPC } from '../../config/galacticConstants';
import { NEIGHBOURHOOD_HORIZON_CEILING_PC } from '../../config/galaxyPoseConstants';
import {
  fetchGalaxyShardsIndex, fetchGalaxyTile, getCachedGalaxyShardsIndex, getCachedGalaxyTile,
} from '../../data/galaxyTileRepository';
import type { GalaxyShardsIndexManifest, GalaxyShardTileDescriptor } from '../../types/galaxyShards';
import type { GalaxyTilePayload } from '../../utils/galaxyTileCodec';
import { getDeviceTierBudget } from '../deviceTierService';
import { distanceToAabbKpc } from './galaxyTileSelection';
import type { DisposableGpuResource } from './galaxyTileStreamer';
import {
  EMPTY_NEIGHBOURHOOD_ISM_BATCH_SNAPSHOT, buildNeighbourhoodIsmBatchSnapshot,
  type NeighbourhoodIsmBatchSnapshot,
} from './neighbourhoodIsmPacker';

const DEFAULT_MAX_UPLOADS_PER_FRAME = 1, NEIGHBOURHOOD_LOD = 2, MIN_SHELL_CONTEXT_KPC = 0.32;
const HORIZON_BUFFER_MULTIPLIER = 1.1, APERTURE_CONTEXT_MULTIPLIER = 1.35, SPATIAL_HYSTERESIS_EXIT_MULTIPLIER = 1.15;
const CAMERA_CONTEXT_MULTIPLIER = 1.05, SELECTION_SKIP_EPSILON_PC = 0.25;

/** Configuration options for `NeighbourhoodIsmStreamer`. */
export interface NeighbourhoodIsmStreamerOptions {
  readonly manifest?: GalaxyShardsIndexManifest;
  readonly fetchImpl?: typeof fetch;
  readonly getMaxUploadsPerFrame?: () => number;
  readonly getMaxResidentTiles?: () => number;
  readonly onQueueReady?: () => void;
  readonly onEvict?: (evictedTileIds: readonly string[]) => void;
  readonly onError?: (error: unknown, tileId?: string) => void;
}

/** Per-frame streaming result emitted by `NeighbourhoodIsmStreamer.tick`. */
export interface NeighbourhoodIsmTickResult {
  readonly changed: boolean;
  readonly evictedTileIds: readonly string[];
  readonly uploadedTileIds: readonly string[];
  readonly batch: NeighbourhoodIsmBatchSnapshot;
}

const defaultGetMaxUploadsPerFrame = (): number => getDeviceTierBudget().maxGpuUploadsPerFrame;
const defaultGetMaxResidentTiles = (): number => getDeviceTierBudget().lruCacheMaxSectors;
const toSafeCoordKpc = (v: number): number => (Number.isFinite(v) ? v / PC_PER_KPC : 0);
const toPositiveOrZero = (v: number): number => (Number.isFinite(v) && v > 0 ? v : 0);

function hasLod2Tile(tiles: readonly GalaxyShardTileDescriptor[], tileId: string): boolean {
  for (let i = 0; i < tiles.length; i++) {
    const tile = tiles[i];
    if (tile && tile.tileId === tileId && tile.lod === NEIGHBOURHOOD_LOD) return true;
  }
  return false;
}

/** Updates `activeIds` in place with `LOD 2` Neighbourhood tile selection and `1.15` hysteresis. */
export function selectNeighbourhoodLod2TileIds(
  manifest: GalaxyShardsIndexManifest, focusXPc: number, focusYPc: number, focusZPc: number,
  apertureRadiusPc: number, activeIds: Set<string>, cameraDistancePc = 0,
  lod2Tiles?: readonly GalaxyShardTileDescriptor[], lod2Lookup?: ReadonlyMap<string, GalaxyShardTileDescriptor>,
): Set<string> {
  const fxKpc = toSafeCoordKpc(focusXPc), fyKpc = toSafeCoordKpc(focusYPc), fzKpc = toSafeCoordKpc(focusZPc);
  const safeAperturePc = toPositiveOrZero(apertureRadiusPc), safeCamDistPc = toPositiveOrZero(cameraDistancePc);
  const maxHorizonKpc = (NEIGHBOURHOOD_HORIZON_CEILING_PC / PC_PER_KPC) * HORIZON_BUFFER_MULTIPLIER;
  const enterRadiusKpc = Math.min(maxHorizonKpc, Math.max(
    (safeAperturePc / PC_PER_KPC) * APERTURE_CONTEXT_MULTIPLIER,
    (safeCamDistPc / PC_PER_KPC) * CAMERA_CONTEXT_MULTIPLIER,
    MIN_SHELL_CONTEXT_KPC,
  ));
  const tiles = lod2Tiles ?? manifest.tiles;
  for (let i = 0; i < tiles.length; i++) {
    const tile = tiles[i];
    if (!tile || (!lod2Tiles && tile.lod !== NEIGHBOURHOOD_LOD)) continue;
    const wasActive = activeIds.has(tile.tileId);
    const limitRadiusKpc = wasActive ? enterRadiusKpc * SPATIAL_HYSTERESIS_EXIT_MULTIPLIER : enterRadiusKpc;
    if (distanceToAabbKpc(fxKpc, fyKpc, fzKpc, tile.boundsKpc) <= limitRadiusKpc) { if (!wasActive) activeIds.add(tile.tileId); }
    else if (wasActive) activeIds.delete(tile.tileId);
  }
  if (lod2Lookup) { for (const id of activeIds) { if (!lod2Lookup.has(id)) activeIds.delete(id); } }
  else { for (const id of activeIds) { if (!hasLod2Tile(manifest.tiles, id)) activeIds.delete(id); } }
  return activeIds;
}

/** Stateful `LOD 2` Neighbourhood ISM tile streamer with parsec-space batch packing and abort-safe disposal. */
export class NeighbourhoodIsmStreamer {
  private readonly fetchImpl: typeof fetch;
  private readonly getMaxUploadsPerFrame: () => number;
  private readonly getMaxResidentTiles: () => number;
  private readonly onQueueReady?: () => void;
  private readonly onEvict?: (evictedTileIds: readonly string[]) => void;
  private readonly onError?: (error: unknown, tileId?: string) => void;
  private manifest: GalaxyShardsIndexManifest | undefined;
  private manifestFetchController: AbortController | null = null;
  private readonly descriptorById = new Map<string, GalaxyShardTileDescriptor>();
  private readonly lod2Tiles: GalaxyShardTileDescriptor[] = [];
  private activeDesiredIds = new Set<string>(); private prevDesiredIds = new Set<string>();
  private readonly inFlightFetches = new Map<string, AbortController>();
  private readonly fetchedPayloads = new Map<string, GalaxyTilePayload>();
  private readonly residentTiles = new Map<string, GalaxyTilePayload>();
  private readonly readyQueue: string[] = [];
  private readonly trackedResources = new Set<DisposableGpuResource>();
  private readonly scratchDistanceById = new Map<string, number>();
  private readonly scratchDesiredTiles: GalaxyShardTileDescriptor[] = [];
  private readonly scratchMissingTiles: GalaxyShardTileDescriptor[] = [];
  private readonly scratchEvictedIds: string[] = []; private readonly scratchUploadedIds: string[] = [];
  private readonly scratchTickResult = {
    changed: false, evictedTileIds: this.scratchEvictedIds,
    uploadedTileIds: this.scratchUploadedIds, batch: EMPTY_NEIGHBOURHOOD_ISM_BATCH_SNAPSHOT,
  };
  private batchSnapshot: NeighbourhoodIsmBatchSnapshot = EMPTY_NEIGHBOURHOOD_ISM_BATCH_SNAPSHOT;
  private revision = 0; private isDisposed = false;
  private manifestDirty = false; private hasSelectionEval = false;
  private readonly lastEval: [number, number, number, number, number] = [0, 0, 0, 0, 0];
  private sortFocusXKpc = 0; private sortFocusYKpc = 0; private sortFocusZKpc = 0;

  private readonly compareMissingTiles = (a: GalaxyShardTileDescriptor, b: GalaxyShardTileDescriptor): number => {
    const diff = (this.scratchDistanceById.get(a.tileId) ?? 0) - (this.scratchDistanceById.get(b.tileId) ?? 0);
    if (diff !== 0) return diff;
    return a.tileId < b.tileId ? -1 : a.tileId > b.tileId ? 1 : 0;
  };

  private readonly compareReadyTileIds = (a: string, b: string): number => {
    const descA = this.descriptorById.get(a), descB = this.descriptorById.get(b);
    const distA = descA ? distanceToAabbKpc(this.sortFocusXKpc, this.sortFocusYKpc, this.sortFocusZKpc, descA.boundsKpc) : Infinity;
    const distB = descB ? distanceToAabbKpc(this.sortFocusXKpc, this.sortFocusYKpc, this.sortFocusZKpc, descB.boundsKpc) : Infinity;
    return distA - distB;
  };

  constructor(options: NeighbourhoodIsmStreamerOptions = {}) {
    this.fetchImpl = options.fetchImpl ?? fetch;
    this.getMaxUploadsPerFrame = options.getMaxUploadsPerFrame ?? defaultGetMaxUploadsPerFrame;
    this.getMaxResidentTiles = options.getMaxResidentTiles ?? defaultGetMaxResidentTiles;
    this.onQueueReady = options.onQueueReady; this.onEvict = options.onEvict; this.onError = options.onError;
    if (options.manifest) this.setManifest(options.manifest);
  }

  /** Sets or replaces the spatial shards index manifest synchronously. */
  setManifest(manifest: GalaxyShardsIndexManifest): void {
    this.manifest = manifest; this.manifestDirty = true; this.hasSelectionEval = false;
    this.descriptorById.clear(); this.lod2Tiles.length = 0;
    for (let i = 0; i < manifest.tiles.length; i++) {
      const tile = manifest.tiles[i];
      if (tile && tile.lod === NEIGHBOURHOOD_LOD) { this.descriptorById.set(tile.tileId, tile); this.lod2Tiles.push(tile); }
    }
  }

  /** Registers a GPU resource for deterministic `.dispose()` cleanup when disposed. */
  trackGpuResource(resource: DisposableGpuResource): void {
    if (this.isDisposed) { resource.dispose(); return; }
    this.trackedResources.add(resource);
  }
  /** Returns the latest parsec-space Neighbourhood ISM batch snapshot. */
  getBatchSnapshot(): NeighbourhoodIsmBatchSnapshot { return this.batchSnapshot; }
  /** Returns the number of decoded LOD 2 tiles awaiting upload budget. */
  getPendingUploadCount(): number { return this.readyQueue.length; }

  /** Streams missing LOD 2 tiles, evicts out-of-range tiles, and drains upload budget. */
  tick(focusXPc: number, focusYPc: number, focusZPc: number, apertureRadiusPc: number, cameraDistancePc = 0): NeighbourhoodIsmTickResult {
    this.scratchEvictedIds.length = 0; this.scratchUploadedIds.length = 0;
    if (this.isDisposed) {
      this.scratchTickResult.changed = false; this.scratchTickResult.batch = this.batchSnapshot; return this.scratchTickResult;
    }
    if (!this.manifest) {
      const cached = getCachedGalaxyShardsIndex();
      if (cached) this.setManifest(cached);
      else { this.ensureManifestFetch(); this.scratchTickResult.changed = false; this.scratchTickResult.batch = this.batchSnapshot; return this.scratchTickResult; }
    }
    const sx = Number.isFinite(focusXPc) ? focusXPc : 0, sy = Number.isFinite(focusYPc) ? focusYPc : 0, sz = Number.isFinite(focusZPc) ? focusZPc : 0;
    const sa = toPositiveOrZero(apertureRadiusPc), sc = toPositiveOrZero(cameraDistancePc), le = this.lastEval;
    const skip = !this.manifestDirty && this.hasSelectionEval &&
      Math.abs(sx - le[0]) <= SELECTION_SKIP_EPSILON_PC && Math.abs(sy - le[1]) <= SELECTION_SKIP_EPSILON_PC &&
      Math.abs(sz - le[2]) <= SELECTION_SKIP_EPSILON_PC && Math.abs(sa - le[3]) <= SELECTION_SKIP_EPSILON_PC &&
      Math.abs(sc - le[4]) <= SELECTION_SKIP_EPSILON_PC;
    if (!skip) this.updateFrameSelection(sx, sy, sz, sa, sc);
    this.drainUploadQueue(sx, sy, sz);
    const changed = this.scratchEvictedIds.length > 0 || this.scratchUploadedIds.length > 0;
    if (changed) {
      this.revision += 1; this.batchSnapshot = buildNeighbourhoodIsmBatchSnapshot(this.residentTiles, this.revision);
      if (this.scratchEvictedIds.length > 0) this.onEvict?.(this.scratchEvictedIds);
    }
    this.scratchTickResult.changed = changed; this.scratchTickResult.batch = this.batchSnapshot;
    return this.scratchTickResult;
  }

  private ensureManifestFetch(): void {
    if (this.manifestFetchController || this.isDisposed) return;
    const controller = new AbortController(); this.manifestFetchController = controller;
    fetchGalaxyShardsIndex(this.fetchImpl, controller.signal)
      .then((manifest) => { if (!this.isDisposed && !controller.signal.aborted) { this.manifestFetchController = null; this.setManifest(manifest); this.onQueueReady?.(); } })
      .catch((err: unknown) => { if (this.manifestFetchController === controller) this.manifestFetchController = null; if (!controller.signal.aborted) this.onError?.(err); });
  }

  private updateFrameSelection(focusXPc: number, focusYPc: number, focusZPc: number, apertureRadiusPc: number, cameraDistancePc: number): void {
    if (!this.manifest) return;
    this.manifestDirty = false; this.hasSelectionEval = true;
    this.lastEval[0] = focusXPc; this.lastEval[1] = focusYPc; this.lastEval[2] = focusZPc;
    this.lastEval[3] = apertureRadiusPc; this.lastEval[4] = cameraDistancePc;
    this.activeDesiredIds.clear();
    for (const id of this.prevDesiredIds) this.activeDesiredIds.add(id);
    selectNeighbourhoodLod2TileIds(this.manifest, focusXPc, focusYPc, focusZPc, apertureRadiusPc, this.activeDesiredIds, cameraDistancePc, this.lod2Tiles, this.descriptorById);
    const fxKpc = toSafeCoordKpc(focusXPc), fyKpc = toSafeCoordKpc(focusYPc), fzKpc = toSafeCoordKpc(focusZPc);
    const rawMax = this.getMaxResidentTiles(), maxResidentTiles = Number.isFinite(rawMax) ? Math.max(1, Math.floor(rawMax)) : 1;
    this.scratchDistanceById.clear();
    if (this.activeDesiredIds.size > maxResidentTiles) {
      this.scratchDesiredTiles.length = 0;
      for (const id of this.activeDesiredIds) {
        const desc = this.descriptorById.get(id);
        if (desc) { this.scratchDistanceById.set(id, distanceToAabbKpc(fxKpc, fyKpc, fzKpc, desc.boundsKpc)); this.scratchDesiredTiles.push(desc); }
      }
      this.scratchDesiredTiles.sort(this.compareMissingTiles);
      for (let i = maxResidentTiles; i < this.scratchDesiredTiles.length; i++) { const ex = this.scratchDesiredTiles[i]; if (ex) this.activeDesiredIds.delete(ex.tileId); }
    }
    for (const prevId of this.prevDesiredIds) {
      if (this.activeDesiredIds.has(prevId)) continue;
      const inflight = this.inFlightFetches.get(prevId);
      if (inflight) { inflight.abort(); this.inFlightFetches.delete(prevId); }
      this.fetchedPayloads.delete(prevId);
      for (let i = this.readyQueue.length - 1; i >= 0; i--) { if (this.readyQueue[i] === prevId) this.readyQueue.splice(i, 1); }
      if (this.residentTiles.delete(prevId)) this.scratchEvictedIds.push(prevId);
    }
    this.scratchMissingTiles.length = 0;
    for (const desiredId of this.activeDesiredIds) {
      if (this.residentTiles.has(desiredId) || this.inFlightFetches.has(desiredId) || this.fetchedPayloads.has(desiredId)) continue;
      const desc = this.descriptorById.get(desiredId);
      if (!desc) continue;
      if (!this.scratchDistanceById.has(desiredId)) this.scratchDistanceById.set(desiredId, distanceToAabbKpc(fxKpc, fyKpc, fzKpc, desc.boundsKpc));
      this.scratchMissingTiles.push(desc);
    }
    const prevTmp = this.prevDesiredIds; this.prevDesiredIds = this.activeDesiredIds; this.activeDesiredIds = prevTmp;
    if (this.scratchMissingTiles.length > 1) this.scratchMissingTiles.sort(this.compareMissingTiles);
    for (let i = 0; i < this.scratchMissingTiles.length; i++) {
      const desc = this.scratchMissingTiles[i];
      if (!desc) continue;
      const cached = getCachedGalaxyTile(desc.logicalPath);
      if (cached) { this.fetchedPayloads.set(desc.tileId, cached); this.readyQueue.push(desc.tileId); } else this.startTileFetch(desc);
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
          this.fetchedPayloads.set(desc.tileId, payload); this.readyQueue.push(desc.tileId);
          if (wasQueueEmpty) this.onQueueReady?.();
        }
      })
      .catch((err: unknown) => {
        if (this.inFlightFetches.get(desc.tileId) === controller) this.inFlightFetches.delete(desc.tileId);
        if (!controller.signal.aborted) this.onError?.(err, desc.tileId);
      });
  }

  private drainUploadQueue(focusXPc: number, focusYPc: number, focusZPc: number): void {
    if (this.readyQueue.length === 0) return;
    if (this.readyQueue.length > 1) {
      this.sortFocusXKpc = toSafeCoordKpc(focusXPc);
      this.sortFocusYKpc = toSafeCoordKpc(focusYPc);
      this.sortFocusZKpc = toSafeCoordKpc(focusZPc);
      this.readyQueue.sort(this.compareReadyTileIds);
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
      uploaded += 1;
    }
  }

  /** Aborts all in-flight fetches, notifies eviction for active tiles, and disposes tracked GPU resources. */
  dispose(): void {
    if (this.isDisposed) return;
    this.isDisposed = true;
    this.manifestFetchController?.abort(); this.manifestFetchController = null;
    for (const controller of this.inFlightFetches.values()) controller.abort();
    this.inFlightFetches.clear();
    const remainingIds = Array.from(this.residentTiles.keys());
    this.residentTiles.clear(); this.fetchedPayloads.clear(); this.readyQueue.length = 0;
    this.activeDesiredIds.clear(); this.prevDesiredIds.clear();
    this.lod2Tiles.length = 0; this.scratchDesiredTiles.length = 0; this.hasSelectionEval = false;
    this.revision += 1;
    this.batchSnapshot = { ...EMPTY_NEIGHBOURHOOD_ISM_BATCH_SNAPSHOT, revision: this.revision };
    if (remainingIds.length > 0) this.onEvict?.(remainingIds);
    for (const resource of this.trackedResources) resource.dispose();
    this.trackedResources.clear();
  }
}
