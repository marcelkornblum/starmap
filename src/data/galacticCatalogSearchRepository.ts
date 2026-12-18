import { SEARCH_SHARD_CACHE_LIMIT } from '../config/cacheConfig';
import type { CompactSearchEntry } from '../utils/compactDataTypes';
import { BoundedLruCache } from '../utils/lruCache';
import {
  fetchValidatedSearchEnvelope,
  notifySearchListeners,
  registerSearchCacheClearListener,
} from './searchShardEvents';

const MIN_GALACTIC_BUCKET_QUERY_LENGTH = 2;
const GALACTIC_BUCKET_CHAR_RE = /^[0-9a-z]$/;

const prefixShardCache = new BoundedLruCache<
  string,
  Promise<readonly CompactSearchEntry[]>
>(SEARCH_SHARD_CACHE_LIMIT);

const resolvedPrefixShardCache = new BoundedLruCache<
  string,
  readonly CompactSearchEntry[]
>(SEARCH_SHARD_CACHE_LIMIT);

let clearEpoch = 0;

registerSearchCacheClearListener(() => {
  clearEpoch += 1;
  prefixShardCache.clear();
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
export const fetchGalacticCatalogPrefixShard = async (
  bucket: string,
  fetcher: typeof fetch = fetch,
  signal?: AbortSignal,
): Promise<readonly CompactSearchEntry[]> => {
  const normalized = normalizeBucket(bucket);
  if (!GALACTIC_BUCKET_CHAR_RE.test(normalized)) {
    throw new Error(`Invalid galactic catalog prefix bucket "${bucket}"`);
  }

  const cached = prefixShardCache.get(normalized);
  if (cached) {
    return cached.catch((err: unknown) => {
      if (err instanceof Error && err.name === 'AbortError' && !signal?.aborted) {
        return fetchGalacticCatalogPrefixShard(normalized, fetcher, signal);
      }
      throw err;
    });
  }

  const startEpoch = clearEpoch;
  let abortCleanup: (() => void) | undefined;
  let loadPromise: Promise<readonly CompactSearchEntry[]> | undefined;
  loadPromise = (async (): Promise<
    readonly CompactSearchEntry[]
  > => {
    const payload = await fetchValidatedSearchEnvelope(
      `search/galactic-catalog.${normalized}.json`,
      `galactic catalog prefix shard "${normalized}"`,
      fetcher,
      signal,
    );
    if (clearEpoch === startEpoch && !signal?.aborted) {
      resolvedPrefixShardCache.set(normalized, payload.d);
      notifySearchListeners();
    } else if (signal?.aborted && prefixShardCache.get(normalized) === loadPromise) {
      prefixShardCache.delete(normalized);
    }
    return payload.d;
  })()
    .catch((err: unknown) => {
      if (prefixShardCache.get(normalized) === loadPromise) {
        prefixShardCache.delete(normalized);
      }
      throw err;
    })
    .finally(() => {
      abortCleanup?.();
    });

  if (signal) {
    const onAbort = () => {
      if (prefixShardCache.get(normalized) === loadPromise) {
        prefixShardCache.delete(normalized);
      }
    };
    signal.addEventListener('abort', onAbort, { once: true });
    abortCleanup = () => {
      signal.removeEventListener('abort', onAbort);
    };
  }

  prefixShardCache.set(normalized, loadPromise);

  return loadPromise.catch((err: unknown) => {
    if (err instanceof Error && err.name === 'AbortError' && !signal?.aborted) {
      return fetchGalacticCatalogPrefixShard(normalized, fetcher, signal);
    }
    throw err;
  });
};
