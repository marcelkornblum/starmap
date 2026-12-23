import type { CompactSearchEntry } from '../utils/compactDataTypes';
import { BoundedLruCache } from '../utils/lruCache';
import { SEARCH_SHARD_CACHE_LIMIT } from '../config/cacheConfig';
import {
  getAllCachedGalacticCatalogEntries,
  resolveGalacticCatalogBucketForQuery,
  fetchGalacticCatalogPrefixShard,
  getCachedGalacticCatalogPrefixShard,
} from './galacticCatalogSearchRepository';
import {
  loadCorpusForFilterScope,
  mergeSearchShards,
  resolveCachedCorpusForFilter,
  type SearchCorpusScope,
  type SearchShardName,
} from './searchFilterCorpusLoader';
import {
  clearRegisteredSearchCacheListeners,
  fetchValidatedSearchEnvelope,
  getSearchRepositoryVersion,
  notifySearchListeners,
  registerSearchCacheClearListener,
  subscribeSearchRepository,
} from './searchShardEvents';

export type { SearchCorpusScope, SearchShardName };

export {
  fetchGalacticCatalogPrefixShard,
  getCachedGalacticCatalogPrefixShard,
  getSearchRepositoryVersion,
  mergeSearchShards,
  registerSearchCacheClearListener,
  resolveGalacticCatalogBucketForQuery,
  subscribeSearchRepository,
};

const SHARD_LOGICAL_PATHS: Record<SearchShardName, string> = {
  startup: 'search/startup.json',
  core: 'search/core.json',
  stars: 'search/stars.json',
  planets: 'search/planets.json',
  structures: 'search/structures.json',
  'minor-bodies': 'search/minor-bodies.json',
  layers: 'search/layers.json',
};

const shardCache = new BoundedLruCache<SearchShardName, Promise<readonly CompactSearchEntry[]>>(
  SEARCH_SHARD_CACHE_LIMIT,
);
const resolvedShardCache = new BoundedLruCache<SearchShardName, readonly CompactSearchEntry[]>(
  SEARCH_SHARD_CACHE_LIMIT,
);
const resolvedFilterCache = new BoundedLruCache<SearchCorpusScope, readonly CompactSearchEntry[]>(
  SEARCH_SHARD_CACHE_LIMIT,
);

let cachedEntriesById: Map<string, CompactSearchEntry> | null = null;
let cachedEntriesVersion = -1;

/**
 * Synchronously resolves an already-loaded search entry by entity ID in O(1).
 */
export const getCachedSearchEntryById = (
  id: string,
): CompactSearchEntry | undefined => {
  if (!id) {
    return undefined;
  }
  const currentVersion = getSearchRepositoryVersion();
  if (!cachedEntriesById || cachedEntriesVersion !== currentVersion) {
    const nextMap = new Map<string, CompactSearchEntry>();
    for (const entries of resolvedShardCache.values()) {
      for (const entry of entries) {
        if (!nextMap.has(entry.i)) {
          nextMap.set(entry.i, entry);
        }
      }
    }
    for (const entries of getAllCachedGalacticCatalogEntries()) {
      for (const entry of entries) {
        if (!nextMap.has(entry.i)) {
          nextMap.set(entry.i, entry);
        }
      }
    }
    cachedEntriesById = nextMap;
    cachedEntriesVersion = currentVersion;
  }
  return cachedEntriesById.get(id);
};

/**
 * Clears the in-memory search shard cache (primarily for unit test isolation).
 */
export const clearSearchRepositoryCache = (): void => {
  shardCache.clear();
  resolvedShardCache.clear();
  resolvedFilterCache.clear();
  clearRegisteredSearchCacheListeners();
  notifySearchListeners();
};

/**
 * Fetches, validates, and caches a single search index shard (`public/data/search/<shard>.json`)
 * using the background Web Worker JSON parser when available.
 */
export const fetchSearchShard = async (
  shard: SearchShardName,
  fetcher: typeof fetch = fetch,
  signal?: AbortSignal,
): Promise<readonly CompactSearchEntry[]> => {
  const cached = shardCache.get(shard);
  if (cached) {
    return cached.catch((err: unknown) => {
      if (err instanceof Error && err.name === 'AbortError' && !signal?.aborted) {
        return fetchSearchShard(shard, fetcher, signal);
      }
      throw err;
    });
  }

  let abortCleanup: (() => void) | undefined;
  const loadPromise: Promise<readonly CompactSearchEntry[]> = (async (): Promise<
    readonly CompactSearchEntry[]
  > => {
    const payload = await fetchValidatedSearchEnvelope(
      SHARD_LOGICAL_PATHS[shard],
      `search shard "${shard}"`,
      fetcher,
      signal,
    );
    resolvedShardCache.set(shard, payload.d);
    resolvedFilterCache.delete('startup');
    resolvedFilterCache.delete('all');
    if (shard !== 'core') {
      resolvedFilterCache.delete(shard);
    }
    notifySearchListeners();
    return payload.d;
  })()
    .catch((err: unknown) => {
      shardCache.delete(shard);
      throw err;
    })
    .finally(() => {
      abortCleanup?.();
    });

  if (signal) {
    const onAbort = () => {
      if (shardCache.get(shard) === loadPromise) {
        shardCache.delete(shard);
      }
    };
    signal.addEventListener('abort', onAbort, { once: true });
    abortCleanup = () => {
      signal.removeEventListener('abort', onAbort);
    };
  }

  shardCache.set(shard, loadPromise);

  return loadPromise.catch((err: unknown) => {
    if (err instanceof Error && err.name === 'AbortError' && !signal?.aborted) {
      return fetchSearchShard(shard, fetcher, signal);
    }
    throw err;
  });
};

/**
 * Synchronously returns the already-loaded search corpus for a filter if cached in memory.
 * Enables zero-latency keystroke search without async state transitions on every key press.
 */
export const getCachedCorpusForFilter = (
  filter: SearchCorpusScope,
): readonly CompactSearchEntry[] | undefined =>
  resolveCachedCorpusForFilter(filter, resolvedShardCache, resolvedFilterCache);

/**
 * Loads the appropriate search corpus for the requested category filter or `'startup'` tier.
 * - `'startup'` loads ONLY `search/startup` (~lean Sol, layers, and layer-referenced corpus).
 * - Specific category filters load only their dedicated category shard.
 * - `'all'` loads `core` + `structures` + `minor-bodies` in parallel.
 */
export const loadSearchCorpusForFilter = async (
  filter: SearchCorpusScope,
  fetcher: typeof fetch = fetch,
  signal?: AbortSignal,
): Promise<readonly CompactSearchEntry[]> =>
  loadCorpusForFilterScope(
    filter,
    resolvedShardCache,
    resolvedFilterCache,
    fetchSearchShard,
    fetcher,
    signal,
  );
