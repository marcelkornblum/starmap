import type {
  GalaxyShardsIndexManifest,
  GalaxyShardTileDescriptor,
  GalaxyTileAabbKpc,
} from '../types/galaxyShards';
import { assertSchemaVersion } from '../utils/compactDataCodec';
import { COMPACT_SCHEMA_VERSION } from '../utils/compactDataConstants';
import {
  decodeGalaxyTile,
  type GalaxyTileLod,
  type GalaxyTilePayload,
} from '../utils/galaxyTileCodec';
import { BoundedLruCache } from '../utils/lruCache';
import { resolveManifestDataUrl } from './dataManifestRepository';

export const GALAXY_SHARDS_INDEX_LOGICAL_PATH = 'galaxy/shards/index.json';
export const DEFAULT_GALAXY_TILE_CACHE_LIMIT = 64;

let tileCacheCapacity = DEFAULT_GALAXY_TILE_CACHE_LIMIT;
let cachedShardsIndex: GalaxyShardsIndexManifest | undefined;
let pendingShardsIndex: Promise<GalaxyShardsIndexManifest> | undefined;

let pendingTileCache = new BoundedLruCache<string, Promise<GalaxyTilePayload>>(
  tileCacheCapacity,
);
let resolvedTileCache = new BoundedLruCache<string, GalaxyTilePayload>(
  tileCacheCapacity,
);

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const isGalaxyTileLod = (value: unknown): value is GalaxyTileLod =>
  value === 0 || value === 1 || value === 2;

const isFiniteNumber = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value);

function createAbortError(): DOMException {
  return new DOMException('The operation was aborted.', 'AbortError');
}

function withAbortSignal<T>(promise: Promise<T>, signal?: AbortSignal): Promise<T> {
  if (!signal) {
    return promise;
  }
  if (signal.aborted) {
    return Promise.reject(createAbortError());
  }
  return new Promise<T>((resolve, reject) => {
    const onAbort = () => {
      reject(createAbortError());
    };
    signal.addEventListener('abort', onAbort, { once: true });
    promise.then(
      (value) => {
        signal.removeEventListener('abort', onAbort);
        resolve(value);
      },
      (err: unknown) => {
        signal.removeEventListener('abort', onAbort);
        reject(err);
      },
    );
  });
}

function parseBoundsKpc(value: unknown, tileIndex: number): GalaxyTileAabbKpc {
  if (!Array.isArray(value) || value.length !== 6) {
    throw new Error(`Invalid galaxy shard tile[${tileIndex}] boundsKpc`);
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
    throw new Error(`Invalid galaxy shard tile[${tileIndex}] boundsKpc coordinates`);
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
    boundsKpc: parseBoundsKpc(value.boundsKpc, index),
    meshCount: value.meshCount,
    ellipsoidCount: value.ellipsoidCount,
    byteLength: value.byteLength,
  };
}

function parseGalaxyShardsIndex(payload: unknown): GalaxyShardsIndexManifest {
  assertSchemaVersion(payload, COMPACT_SCHEMA_VERSION, 'galaxy shards index');
  if (!isRecord(payload) || !Array.isArray(payload.tiles)) {
    throw new Error('Invalid galaxy shards index envelope: missing "tiles" array');
  }
  const tiles = payload.tiles.map((tile, idx) => parseTileDescriptor(tile, idx));
  return {
    v: COMPACT_SCHEMA_VERSION,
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
 * Returns the active LRU capacity for cached GTIL tiles and pending tile requests.
 */
export const getGalaxyTileCacheCapacity = (): number => tileCacheCapacity;

/**
 * Configures the bounded LRU cache capacity for GTIL tiles, migrating existing
 * entries in recency order up to the new limit.
 */
export const setGalaxyTileCacheCapacity = (limit: number): void => {
  const nextPending = new BoundedLruCache<string, Promise<GalaxyTilePayload>>(limit);
  const nextResolved = new BoundedLruCache<string, GalaxyTilePayload>(limit);
  for (const [key, value] of pendingTileCache.entries()) {
    nextPending.set(key, value);
  }
  for (const [key, value] of resolvedTileCache.entries()) {
    nextResolved.set(key, value);
  }
  tileCacheCapacity = nextResolved.limit;
  pendingTileCache = nextPending;
  resolvedTileCache = nextResolved;
};

/**
 * Synchronously retrieves the cached GTIL spatial shards index manifest if loaded.
 */
export const getCachedGalaxyShardsIndex = (): GalaxyShardsIndexManifest | undefined =>
  cachedShardsIndex;

/**
 * Fetches, validates (`v === COMPACT_SCHEMA_VERSION` and `tiles` array), and caches
 * `galaxy/shards/index.json` with concurrent request deduplication and abort handling.
 */
export const fetchGalaxyShardsIndex = async (
  fetchImpl: typeof fetch = fetch,
  signal?: AbortSignal,
): Promise<GalaxyShardsIndexManifest> => {
  if (cachedShardsIndex) {
    return cachedShardsIndex;
  }
  if (signal?.aborted) {
    throw createAbortError();
  }

  let currentPending = pendingShardsIndex;
  if (!currentPending) {
    let onAbort: (() => void) | undefined;
    if (signal) {
      const handleAbort = () => {
        signal.removeEventListener('abort', handleAbort);
        if (pendingShardsIndex === currentPending) {
          pendingShardsIndex = undefined;
        }
      };
      onAbort = handleAbort;
      signal.addEventListener('abort', handleAbort);
    }

    currentPending = (async () => {
      try {
        const url = await resolveManifestDataUrl(
          GALAXY_SHARDS_INDEX_LOGICAL_PATH,
          fetchImpl,
          signal,
        );
        const response = signal
          ? await fetchImpl(url, { signal })
          : await fetchImpl(url);
        if (!response.ok) {
          throw new Error(
            `Failed to load galaxy shards index: ${response.status} ${response.statusText}`.trim(),
          );
        }
        if (signal?.aborted) {
          throw createAbortError();
        }
        const payload: unknown = await response.json();
        const manifest = parseGalaxyShardsIndex(payload);
        cachedShardsIndex = manifest;
        return manifest;
      } finally {
        if (pendingShardsIndex === currentPending) {
          pendingShardsIndex = undefined;
        }
        if (signal && onAbort) {
          signal.removeEventListener('abort', onAbort);
        }
      }
    })();

    pendingShardsIndex = currentPending;
  }

  const guarded = currentPending.catch((err: unknown) => {
    if (err instanceof Error && err.name === 'AbortError' && !signal?.aborted) {
      return fetchGalaxyShardsIndex(fetchImpl, signal);
    }
    throw err;
  });

  return withAbortSignal(guarded, signal);
};

/**
 * Synchronously retrieves a decoded GTIL spatial tile from the bounded LRU cache.
 */
export const getCachedGalaxyTile = (
  logicalPath: string,
): GalaxyTilePayload | undefined =>
  logicalPath ? resolvedTileCache.get(logicalPath) : undefined;

/**
 * Fetches, decodes, integrity-checks, and LRU-caches a GTIL v1 binary spatial tile
 * at `logicalPath` with concurrent in-flight deduplication and retry-safe abort handling.
 */
export const fetchGalaxyTile = async (
  logicalPath: string,
  fetchImpl: typeof fetch = fetch,
  signal?: AbortSignal,
): Promise<GalaxyTilePayload> => {
  if (!logicalPath) {
    throw new Error('Invalid galaxy tile logical path: empty string');
  }
  const cached = resolvedTileCache.get(logicalPath);
  if (cached) {
    return cached;
  }
  if (signal?.aborted) {
    throw createAbortError();
  }

  let currentPending = pendingTileCache.get(logicalPath);
  if (!currentPending) {
    let onAbort: (() => void) | undefined;
    if (signal) {
      const handleAbort = () => {
        signal.removeEventListener('abort', handleAbort);
        if (pendingTileCache.peek(logicalPath) === currentPending) {
          pendingTileCache.delete(logicalPath);
        }
      };
      onAbort = handleAbort;
      signal.addEventListener('abort', handleAbort);
    }

    currentPending = (async () => {
      try {
        const url = await resolveManifestDataUrl(logicalPath, fetchImpl, signal);
        const response = signal
          ? await fetchImpl(url, { signal })
          : await fetchImpl(url);
        if (!response.ok) {
          throw new Error(
            `Failed to load galaxy tile "${logicalPath}": ${response.status} ${response.statusText}`.trim(),
          );
        }
        if (signal?.aborted) {
          throw createAbortError();
        }
        const tile = decodeGalaxyTile(await response.arrayBuffer());
        resolvedTileCache.set(logicalPath, tile);
        return tile;
      } finally {
        if (pendingTileCache.peek(logicalPath) === currentPending) {
          pendingTileCache.delete(logicalPath);
        }
        if (signal && onAbort) {
          signal.removeEventListener('abort', onAbort);
        }
      }
    })();

    pendingTileCache.set(logicalPath, currentPending);
  }

  const guarded = currentPending.catch((err: unknown) => {
    if (err instanceof Error && err.name === 'AbortError' && !signal?.aborted) {
      return fetchGalaxyTile(logicalPath, fetchImpl, signal);
    }
    throw err;
  });

  return withAbortSignal(guarded, signal);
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
