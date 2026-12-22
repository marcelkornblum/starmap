import { SEARCH_SHARD_CACHE_LIMIT } from '../config/cacheConfig';
import type { CompactSearchEntry } from '../utils/compactDataTypes';
import { BoundedLruCache } from '../utils/lruCache';
import {
  abortAndClearPendingStore,
  type InFlightFetchEntry,
} from './deduplicatedFetchCore';
import { fetchDeduplicatedResource } from './sharedFetchCore';
import {
  notifySearchListeners,
  parseValidatedSearchEnvelope,
  registerSearchCacheClearListener,
} from './searchShardEvents';

const MIN_GALACTIC_BUCKET_QUERY_LENGTH = 2;
const GALACTIC_BUCKET_CHAR_RE = /^[0-9a-z]$/;

const prefixShardCache = new BoundedLruCache<
  string,
  InFlightFetchEntry<readonly CompactSearchEntry[]>
>(SEARCH_SHARD_CACHE_LIMIT);

const resolvedPrefixShardCache = new BoundedLruCache<
  string,
  readonly CompactSearchEntry[]
>(SEARCH_SHARD_CACHE_LIMIT);

registerSearchCacheClearListener(() => {
  abortAndClearPendingStore(prefixShardCache);
  resolvedPrefixShardCache.clear();
});

const normalizeBucket = (bucket: string): string => bucket.trim().toLowerCase();

/**
 * Normalises a search query and returns its `[0-9a-z]` galactic-catalog prefix bucket
 * when the normalised alphanumeric length is at least 2 characters, otherwise `null`.
 */
export const resolveGalacticCatalogBucketForQuery = (query: string): string | null => {
  const clean = query.trim().toLowerCase().replace(/[^a-z0-9]+/g, '');
  if (clean.length < MIN_GALACTIC_BUCKET_QUERY_LENGTH) {
    return null;
  }
  const lead = clean[0];
  return lead && GALACTIC_BUCKET_CHAR_RE.test(lead) ? lead : null;
};

/**
 * Synchronously returns an already-loaded galactic-catalog prefix shard if cached in memory.
 */
export const getCachedGalacticCatalogPrefixShard = (
  bucket: string,
): readonly CompactSearchEntry[] | undefined => {
  const normalized = normalizeBucket(bucket);
  if (!GALACTIC_BUCKET_CHAR_RE.test(normalized)) {
    return undefined;
  }
  return resolvedPrefixShardCache.get(normalized);
};

/**
 * Iterates all cached galactic-catalog prefix shard entry arrays for ID lookup indexing.
 */
export const getAllCachedGalacticCatalogEntries = (): Iterable<
  readonly CompactSearchEntry[]
> => resolvedPrefixShardCache.values();

/**
 * Fetches, validates, and caches an on-demand `search/galactic-catalog.<bucket>.json` prefix shard.
 */
export const fetchGalacticCatalogPrefixShard = (
  bucket: string,
  fetcher: typeof fetch = fetch,
  signal?: AbortSignal,
): Promise<readonly CompactSearchEntry[]> => {
  const normalized = normalizeBucket(bucket);
  if (!GALACTIC_BUCKET_CHAR_RE.test(normalized)) {
    return Promise.reject(new Error(`Invalid galactic catalog prefix bucket "${bucket}"`));
  }

  return fetchDeduplicatedResource({
    cacheKey: normalized,
    logicalPath: `search/galactic-catalog.${normalized}.json`,
    label: `galactic catalog prefix shard "${normalized}"`,
    pendingStore: prefixShardCache,
    resolvedStore: resolvedPrefixShardCache,
    fetchImpl: fetcher,
    signal,
    parse: async (url, sharedSignal) => {
      const payload = await parseValidatedSearchEnvelope(
        url,
        `galactic catalog prefix shard "${normalized}"`,
        fetcher,
        sharedSignal,
      );
      return payload.d;
    },
    onLoaded: notifySearchListeners,
  });
};
