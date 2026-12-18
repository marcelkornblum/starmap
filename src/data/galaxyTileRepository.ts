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

interface InFlightRequest<T> {
  readonly controller: AbortController;
  readonly promise: Promise<T>;
  subscribers: number;
}

let tileCacheCapacity = DEFAULT_GALAXY_TILE_CACHE_LIMIT;
let cachedShardsIndex: GalaxyShardsIndexManifest | undefined;
let pendingShardsIndex: InFlightRequest<GalaxyShardsIndexManifest> | undefined;

const pendingTileCache = new Map<string, InFlightRequest<GalaxyTilePayload>>();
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

function attachSubscriber<T>(
  request: InFlightRequest<T>,
  onLastSubscriberAbort: () => void,
  signal?: AbortSignal,
): Promise<T> {
  request.subscribers += 1;
  if (!signal) {
    return request.promise.finally(() => {
      request.subscribers = Math.max(0, request.subscribers - 1);
    });
  }
  return new Promise<T>((resolve, reject) => {
    let settled = false;
    const onAbort = () => {
      if (settled) return;
      settled = true;
      request.subscribers = Math.max(0, request.subscribers - 1);
      if (request.subscribers === 0) {
        onLastSubscriberAbort();
        request.controller.abort();
      }
      reject(createAbortError());
    };
    signal.addEventListener('abort', onAbort, { once: true });
    request.promise.then(
      (value) => {
        if (settled) return;
        settled = true;
        signal.removeEventListener('abort', onAbort);
        request.subscribers = Math.max(0, request.subscribers - 1);
        resolve(value);
      },
      (err: unknown) => {
        if (settled) return;
        settled = true;
        signal.removeEventListener('abort', onAbort);
        request.subscribers = Math.max(0, request.subscribers - 1);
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

function createInFlightFetch<T>(
  logicalPath: string,
  errorLabel: string,
  fetchImpl: typeof fetch,
  decodeResponse: (response: Response) => Promise<T>,
  onSuccess: (value: T) => void,
  onClear: (controller: AbortController) => void,
): InFlightRequest<T> {
  const controller = new AbortController();
  const promise = (async (): Promise<T> => {
    try {
      const url = await resolveManifestDataUrl(logicalPath, fetchImpl, controller.signal);
      if (controller.signal.aborted) throw createAbortError();
      const response = await fetchImpl(url, { signal: controller.signal });
      if (!response.ok) {
        throw new Error(`Failed to load ${errorLabel}: ${response.status} ${response.statusText}`.trim());
      }
      if (controller.signal.aborted) throw createAbortError();
      const decoded = await decodeResponse(response);
      if (controller.signal.aborted) throw createAbortError();
      onSuccess(decoded);
      return decoded;
    } finally {
      onClear(controller);
    }
  })();
  return {
    controller,
    subscribers: 0,
    promise,
  };
}

/**
 * Fetches, validates (`v === COMPACT_SCHEMA_VERSION` and `tiles` array), and caches
 * `galaxy/shards/index.json` with concurrent request deduplication and abort handling.
 */
export const fetchGalaxyShardsIndex = async (
  fetchImpl: typeof fetch = fetch,
  signal?: AbortSignal,
): Promise<GalaxyShardsIndexManifest> => {
  if (cachedShardsIndex) return cachedShardsIndex;
  if (signal?.aborted) throw createAbortError();

  let request = pendingShardsIndex;
  if (!request) {
    request = createInFlightFetch(
      GALAXY_SHARDS_INDEX_LOGICAL_PATH,
      'galaxy shards index',
      fetchImpl,
      async (response) => parseGalaxyShardsIndex(await response.json()),
      (manifest) => {
        cachedShardsIndex = manifest;
      },
      (controller) => {
        if (pendingShardsIndex?.controller === controller) pendingShardsIndex = undefined;
      },
    );
    pendingShardsIndex = request;
  }

  return attachSubscriber(
    request,
    () => {
      if (pendingShardsIndex === request) pendingShardsIndex = undefined;
    },
    signal,
  );
};

/**
 * Synchronously retrieves a decoded GTIL spatial tile from the bounded LRU cache.
 */
export const getCachedGalaxyTile = (logicalPath: string): GalaxyTilePayload | undefined =>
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
  if (!logicalPath) throw new Error('Invalid galaxy tile logical path: empty string');
  const cached = resolvedTileCache.get(logicalPath);
  if (cached) return cached;
  if (signal?.aborted) throw createAbortError();

  let request = pendingTileCache.get(logicalPath);
  if (!request) {
    request = createInFlightFetch(
      logicalPath,
      `galaxy tile "${logicalPath}"`,
      fetchImpl,
      async (response) => decodeGalaxyTile(await response.arrayBuffer()),
      (tile) => {
        resolvedTileCache.set(logicalPath, tile);
      },
      (controller) => {
        if (pendingTileCache.get(logicalPath)?.controller === controller) {
          pendingTileCache.delete(logicalPath);
        }
      },
    );
    pendingTileCache.set(logicalPath, request);
  }

  return attachSubscriber(
    request,
    () => {
      if (pendingTileCache.get(logicalPath) === request) pendingTileCache.delete(logicalPath);
    },
    signal,
  );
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
