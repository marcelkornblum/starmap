import type { ExoplanetRecord, SystemSummaryNode } from '../types/astro';
import type { CompactDetailRecord } from '../utils/compactDataTypes';
import { BoundedLruCache } from '../utils/lruCache';
import {
  DETAIL_BUCKET_CACHE_LIMIT,
  DETAIL_RECORD_CACHE_LIMIT,
} from '../config/cacheConfig';
import { clearDetailsRoutingCache, fetchDetailsRoutingTable } from './detailsRouting';
import { loadShardedEnvelopeData } from './shardFetchHelper';
import type { InFlightFetchEntry } from './sharedFetchCore';
import {
  clearSummaryCache,
  fetchSummaryNode as fetchSummaryNodeImpl,
  fetchSummaryNodeByHash as fetchSummaryNodeByHashImpl,
  getCachedSummaryNode,
  getCachedSummaryNodeByHash,
  getCachedSummaryNodeByHashInSector,
  isSummarySectorCached,
  loadSummarySector as loadSummarySectorImpl,
  preloadSummarySectors as preloadSummarySectorsImpl,
  seedSummaryNode as seedSummaryNodeImpl,
} from './detailsSummaryCache';
import {
  SOL_PRIMARY_SHARD,
  decodeDetailRecord,
  extractSectorIdFromShardPath,
  findCachedExoplanet,
  resolveColdLinkShardPath,
  resolveFastDetailShardPath,
  type DecodedDetailRecord,
  type DetailRecordKind,
  type DetailRecordLookup,
} from './detailsShardResolver';

export {
  decodeDetailRecord,
  fetchDetailsRoutingTable,
  getCachedSummaryNode,
  getCachedSummaryNodeByHash,
  getCachedSummaryNodeByHashInSector,
  isSummarySectorCached,
  type DecodedDetailRecord,
  type DetailRecordKind,
  type DetailRecordLookup,
};

const detailsListeners = new Set<() => void>();
let detailsRepoVersion = 0;

export const getDetailsRepositoryVersion = (): number => detailsRepoVersion;

export const subscribeDetailsRepository = (listener: () => void): (() => void) => {
  detailsListeners.add(listener);
  return () => {
    detailsListeners.delete(listener);
  };
};

const notifyDetailsListeners = (): void => {
  detailsRepoVersion++;
  for (const listener of detailsListeners) {
    listener();
  }
};

export const loadSummarySector = (
  sectorId: string,
  fetchImpl: typeof fetch = fetch,
  signal?: AbortSignal,
) => loadSummarySectorImpl(sectorId, fetchImpl, signal, notifyDetailsListeners);

export const preloadSummarySectors = (
  sectorIds: readonly string[],
  fetchImpl: typeof fetch = fetch,
  signal?: AbortSignal,
) => preloadSummarySectorsImpl(sectorIds, fetchImpl, signal, notifyDetailsListeners);

export const fetchSummaryNode = async (
  id: string,
  fetchImpl: typeof fetch = fetch,
  signal?: AbortSignal,
): Promise<SystemSummaryNode | undefined> =>
  fetchSummaryNodeImpl(id, fetchImpl, signal, notifyDetailsListeners);

export const fetchSummaryNodeByHash = async (
  idHash: number,
  fetchImpl: typeof fetch = fetch,
  signal?: AbortSignal,
  sectorId?: string,
): Promise<SystemSummaryNode | undefined> =>
  fetchSummaryNodeByHashImpl(idHash, fetchImpl, signal, notifyDetailsListeners, sectorId);

export const seedSummaryNode = (id: string, node: SystemSummaryNode): void => {
  seedSummaryNodeImpl(id, node, notifyDetailsListeners);
};

const DETAIL_SHARD_CACHE = new BoundedLruCache<
  string,
  InFlightFetchEntry<Record<string, CompactDetailRecord>>
>(DETAIL_BUCKET_CACHE_LIMIT);
const RESOLVED_DETAIL_SHARD_CACHE = new BoundedLruCache<
  string,
  Record<string, CompactDetailRecord>
>(DETAIL_BUCKET_CACHE_LIMIT);
const RESOLVED_DETAIL_RECORD_CACHE = new BoundedLruCache<
  string,
  DecodedDetailRecord
>(DETAIL_RECORD_CACHE_LIMIT);

/**
 * Synchronously retrieves a decoded detail record by ID if already cached in memory.
 */
export const getCachedDetailRecord = (id: string): DecodedDetailRecord | undefined => {
  if (!id) {
    return undefined;
  }
  const cachedDecoded = RESOLVED_DETAIL_RECORD_CACHE.get(id);
  if (cachedDecoded) {
    return cachedDecoded;
  }
  for (const [shardPath, shardData] of RESOLVED_DETAIL_SHARD_CACHE.entries()) {
    const compact = shardData[id];
    if (compact) {
      const decoded = decodeDetailRecord(
        compact,
        id,
        extractSectorIdFromShardPath(shardPath),
      );
      RESOLVED_DETAIL_RECORD_CACHE.set(id, decoded);
      return decoded;
    }
  }
  return undefined;
};

/**
 * Synchronously looks up an exoplanet record across a cached host system manifest.
 */
export const getCachedExoplanetFromSystem = (
  systemId: string,
  planetId: string,
): ExoplanetRecord | undefined => findCachedExoplanet(getCachedDetailRecord(systemId), planetId);

/**
 * Fetches and caches the hybrid detail shard (`sectors/`, `sol-primary`, `sol-minor/`, `structures`)
 * keyed by `{ id, kind? }`, resolving unknown cold slugs via routing and lazy search shards.
 */
export const fetchDetailRecord = async (
  lookup: DetailRecordLookup,
  fetchImpl: typeof fetch = fetch,
  signal?: AbortSignal,
): Promise<DecodedDetailRecord | undefined> => {
  const { id } = lookup;
  if (!id) {
    return undefined;
  }
  const cached = getCachedDetailRecord(id);
  if (cached) {
    return cached;
  }

  const shardPath =
    resolveFastDetailShardPath(lookup) ??
    (await resolveColdLinkShardPath(id, fetchImpl, signal));
  if (!shardPath) {
    return undefined;
  }

  await loadShardedEnvelopeData({
    cacheKey: shardPath,
    logicalPath: shardPath,
    label: `detail shard "${shardPath}"`,
    pendingCache: DETAIL_SHARD_CACHE,
    resolvedCache: RESOLVED_DETAIL_SHARD_CACHE,
    fetchImpl,
    signal,
    onLoaded: notifyDetailsListeners,
  });
  return getCachedDetailRecord(id);
};

export const isSolPrimaryShardCached = (): boolean =>
  RESOLVED_DETAIL_SHARD_CACHE.has(SOL_PRIMARY_SHARD);

export const fetchSolPrimaryShard = async (
  fetchImpl: typeof fetch = fetch,
  signal?: AbortSignal,
): Promise<boolean> => {
  if (RESOLVED_DETAIL_SHARD_CACHE.has(SOL_PRIMARY_SHARD)) {
    return true;
  }
  await loadShardedEnvelopeData({
    cacheKey: SOL_PRIMARY_SHARD,
    logicalPath: SOL_PRIMARY_SHARD,
    label: `detail shard "${SOL_PRIMARY_SHARD}"`,
    pendingCache: DETAIL_SHARD_CACHE,
    resolvedCache: RESOLVED_DETAIL_SHARD_CACHE,
    fetchImpl,
    signal,
    onLoaded: notifyDetailsListeners,
  });
  return RESOLVED_DETAIL_SHARD_CACHE.has(SOL_PRIMARY_SHARD);
};

/** Seeds a decoded detail record into the in-memory cache (used in unit tests). */
export const seedDetailRecord = (id: string, record: DecodedDetailRecord): void => {
  RESOLVED_DETAIL_RECORD_CACHE.set(id, record);
  notifyDetailsListeners();
};

/** Clears all in-memory summary, routing, and detail shard caches (used in tests). */
export const clearDetailsRepositoryCache = (): void => {
  clearSummaryCache();
  clearDetailsRoutingCache();
  DETAIL_SHARD_CACHE.clear();
  RESOLVED_DETAIL_SHARD_CACHE.clear();
  RESOLVED_DETAIL_RECORD_CACHE.clear();
  notifyDetailsListeners();
};
