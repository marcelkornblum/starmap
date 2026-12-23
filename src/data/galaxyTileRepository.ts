import {
  GALAXY_SHARDS_INDEX_VERSION,
  type GalaxyShardsIndexManifest,
  type GalaxyShardTileDescriptor,
  type GalaxyTileAabb,
} from '../types/galaxyShards';
import { assertSchemaVersion } from '../utils/compactDataCodec';
import {
  decodeGalaxyTile,
  type GalaxyTileLod,
  type GalaxyTilePayload,
} from '../utils/galaxyTileCodec';
import { BoundedLruCache } from '../utils/lruCache';
import {
  fetchResourceResponse,
  type InFlightFetchEntry,
  type SharedPendingStore,
  type SharedResolvedStore,
} from './deduplicatedFetchCore';
import { fetchDeduplicatedResource } from './sharedFetchCore';

export const GALAXY_SHARDS_INDEX_LOGICAL_PATH = 'galaxy/shards/index.json';
export const DEFAULT_GALAXY_TILE_CACHE_LIMIT = 64;

let tileCacheCapacity = DEFAULT_GALAXY_TILE_CACHE_LIMIT;
let cachedShardsIndex: GalaxyShardsIndexManifest | undefined;
let pendingShardsIndex: InFlightFetchEntry<GalaxyShardsIndexManifest> | undefined;

const shardsIndexPendingStore: SharedPendingStore<GalaxyShardsIndexManifest> = {
  get: () => pendingShardsIndex,
  set: (_key, entry) => {
    pendingShardsIndex = entry;
  },
  delete: () => {
    pendingShardsIndex = undefined;
  },
};

const shardsIndexResolvedStore: SharedResolvedStore<GalaxyShardsIndexManifest> = {
  get: () => cachedShardsIndex,
  set: (_key, value) => {
    cachedShardsIndex = value;
  },
};

const pendingTileCache = new Map<string, InFlightFetchEntry<GalaxyTilePayload>>();
let resolvedTileCache = new BoundedLruCache<string, GalaxyTilePayload>(
  tileCacheCapacity,
);

const tileResolvedStore: SharedResolvedStore<GalaxyTilePayload> = {
  get: (key) => resolvedTileCache.get(key),
  set: (key, value) => {
    resolvedTileCache.set(key, value);
  },
};

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const isGalaxyTileLod = (value: unknown): value is GalaxyTileLod =>
  value === 0 || value === 1 || value === 2;

const isFiniteNumber = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value);

function parseBounds(value: unknown, tileIndex: number): GalaxyTileAabb {
  if (!Array.isArray(value) || value.length !== 6) {
    throw new Error(`Invalid galaxy shard tile[${tileIndex}] bounds`);
  }
  const [xMin, yMin, zMin, xMax, yMax, zMax] = value;
  if (
    !isFiniteNumber(xMin) ||
    !isFiniteNumber(yMin) ||
    !isFiniteNumber(zMin) ||
    !isFiniteNumber(xMax) ||
    !isFiniteNumber(yMax) ||
    !isFiniteNumber(zMax)
  ) {
    throw new Error(`Invalid galaxy shard tile[${tileIndex}] bounds coordinates`);
  }
  return [xMin, yMin, zMin, xMax, yMax, zMax];
}

function parseTileDescriptor(value: unknown, index: number): GalaxyShardTileDescriptor {
  if (!isRecord(value)) {
    throw new Error(`Invalid galaxy shard tile[${index}]: expected object`);
  }
  if (typeof value.tileId !== 'string' || typeof value.logicalPath !== 'string') {
    throw new Error(`Invalid galaxy shard tile[${index}]: missing tileId or logicalPath`);
  }
  if (!isGalaxyTileLod(value.lod)) {
    throw new Error(`Invalid galaxy shard tile[${index}] lod`);
  }
  if (
    !isFiniteNumber(value.meshCount) ||
    !isFiniteNumber(value.ellipsoidCount) ||
    !isFiniteNumber(value.byteLength)
  ) {
    throw new Error(`Invalid galaxy shard tile[${index}] counters`);
  }
  return {
    tileId: value.tileId,
    lod: value.lod,
    logicalPath: value.logicalPath,
    bounds: parseBounds(value.bounds, index),
    meshCount: value.meshCount,
    ellipsoidCount: value.ellipsoidCount,
    byteLength: value.byteLength,
  };
}

function parseGalaxyShardsIndex(payload: unknown): GalaxyShardsIndexManifest {
  assertSchemaVersion(payload, GALAXY_SHARDS_INDEX_VERSION, 'galaxy shards index');
  if (!isRecord(payload) || !Array.isArray(payload.tiles)) {
    throw new Error('Invalid galaxy shards index envelope: missing "tiles" array');
  }
  const tiles = payload.tiles.map((tile, idx) => parseTileDescriptor(tile, idx));
  return {
    v: GALAXY_SHARDS_INDEX_VERSION,
    generatedAt: typeof payload.generatedAt === 'string' ? payload.generatedAt : '',
    sourceDigestBitmask: isFiniteNumber(payload.sourceDigestBitmask)
      ? payload.sourceDigestBitmask
      : 0,
    totalEntities: isFiniteNumber(payload.totalEntities) ? payload.totalEntities : 0,
    totalMeshes: isFiniteNumber(payload.totalMeshes) ? payload.totalMeshes : 0,
    totalEllipsoids: isFiniteNumber(payload.totalEllipsoids) ? payload.totalEllipsoids : 0,
    tiles,
  };
}

/**
 * Returns the active LRU capacity for resolved GTIL tiles in memory.
 */
export const getGalaxyTileCacheCapacity = (): number => tileCacheCapacity;

/**
 * Configures the bounded LRU cache capacity for GTIL tiles, migrating existing
 * entries in recency order up to the new limit.
 */
export const setGalaxyTileCacheCapacity = (limit: number): void => {
  const nextResolved = new BoundedLruCache<string, GalaxyTilePayload>(limit);
  for (const [key, value] of resolvedTileCache.entries()) {
    nextResolved.set(key, value);
  }
  tileCacheCapacity = nextResolved.limit;
  resolvedTileCache = nextResolved;
};

/**
 * Synchronously retrieves the cached GTIL spatial shards index manifest if loaded.
 */
export const getCachedGalaxyShardsIndex = (): GalaxyShardsIndexManifest | undefined =>
  cachedShardsIndex;

/**
 * Fetches, validates (`v === GALAXY_SHARDS_INDEX_VERSION` and `tiles` array), and caches
 * `galaxy/shards/index.json` with concurrent request deduplication and abort handling.
 */
export const fetchGalaxyShardsIndex = (
  fetchImpl: typeof fetch = fetch,
  signal?: AbortSignal,
): Promise<GalaxyShardsIndexManifest> =>
  fetchDeduplicatedResource({
    cacheKey: GALAXY_SHARDS_INDEX_LOGICAL_PATH,
    logicalPath: GALAXY_SHARDS_INDEX_LOGICAL_PATH,
    label: 'galaxy shards index',
    pendingStore: shardsIndexPendingStore,
    resolvedStore: shardsIndexResolvedStore,
    fetchImpl,
    signal,
    parse: async (url, activeSignal) => {
      const response = await fetchResourceResponse(url, 'galaxy shards index', fetchImpl, activeSignal);
      return parseGalaxyShardsIndex(await response.json());
    },
  });

/**
 * Synchronously retrieves a decoded GTIL spatial tile from the bounded LRU cache.
 */
export const getCachedGalaxyTile = (logicalPath: string): GalaxyTilePayload | undefined =>
  logicalPath ? resolvedTileCache.get(logicalPath) : undefined;

/**
 * Fetches, decodes, integrity-checks, and LRU-caches a GTIL v2 binary spatial tile
 * at `logicalPath` with concurrent in-flight deduplication and retry-safe abort handling.
 */
export const fetchGalaxyTile = (
  logicalPath: string,
  fetchImpl: typeof fetch = fetch,
  signal?: AbortSignal,
): Promise<GalaxyTilePayload> => {
  if (!logicalPath) {
    return Promise.reject(new Error('Invalid galaxy tile logical path: empty string'));
  }
  const label = `galaxy tile "${logicalPath}"`;
  return fetchDeduplicatedResource({
    cacheKey: logicalPath,
    logicalPath,
    label,
    pendingStore: pendingTileCache,
    resolvedStore: tileResolvedStore,
    fetchImpl,
    signal,
    parse: async (url, activeSignal) => {
      const response = await fetchResourceResponse(url, label, fetchImpl, activeSignal);
      return decodeGalaxyTile(await response.arrayBuffer());
    },
  });
};

/**
 * Concurrently fetches and caches a batch of GTIL spatial tiles, returning payloads
 * in the order of `logicalPaths`.
 */
export const prefetchGalaxyTiles = async (
  logicalPaths: readonly string[],
  fetchImpl: typeof fetch = fetch,
  signal?: AbortSignal,
): Promise<readonly GalaxyTilePayload[]> => {
  if (logicalPaths.length === 0) {
    return [];
  }
  return Promise.all(
    logicalPaths.map((logicalPath) => fetchGalaxyTile(logicalPath, fetchImpl, signal)),
  );
};

/**
 * Seeds a decoded GTIL spatial tile into the bounded LRU cache for tests.
 */
export const seedGalaxyTile = (
  logicalPath: string,
  tile: GalaxyTilePayload,
): void => {
  resolvedTileCache.set(logicalPath, tile);
  pendingTileCache.delete(logicalPath);
};

/**
 * Seeds a GTIL spatial shards index manifest into the repository cache for tests.
 */
export const seedGalaxyShardsIndex = (index: GalaxyShardsIndexManifest): void => {
  cachedShardsIndex = index;
  pendingShardsIndex = undefined;
};

/**
 * Clears all cached GTIL shards index state, pending tile promises, and resolved tiles.
 */
export const clearGalaxyTileRepositoryCache = (): void => {
  cachedShardsIndex = undefined;
  pendingShardsIndex = undefined;
  pendingTileCache.clear();
  resolvedTileCache.clear();
};
