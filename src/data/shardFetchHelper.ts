import { assertSchemaVersion } from '../utils/compactDataCodec';
import { COMPACT_SCHEMA_VERSION } from '../utils/compactDataConstants';
import type { ShardedBucketEnvelope } from '../utils/compactDataTypes';
import type { BoundedLruCache } from '../utils/lruCache';
import type { SharedPendingStore } from './deduplicatedFetchCore';
import { fetchDeduplicatedResource } from './sharedFetchCore';
import { fetchAndParseJson, JsonHttpError } from './workerJsonParser';

export interface LoadShardedEnvelopeParams<T> {
  readonly cacheKey: string;
  readonly logicalPath: string;
  readonly label: string;
  readonly pendingCache: SharedPendingStore<Record<string, T>>;
  readonly resolvedCache: BoundedLruCache<string, Record<string, T>>;
  readonly fetchImpl?: typeof fetch;
  readonly signal?: AbortSignal;
  readonly onLoaded?: () => void;
}

/**
 * Fetches, parses (via Web Worker when available), validates, and caches a
 * `ShardedBucketEnvelope<T>` dictionary shard with request deduplication,
 * manifest absence short-circuiting, and reference-counted abort handling.
 */
export const loadShardedEnvelopeData = <T>(
  params: LoadShardedEnvelopeParams<T>,
): Promise<Record<string, T>> => {
  const {
    cacheKey,
    logicalPath,
    label,
    pendingCache,
    resolvedCache,
    fetchImpl = fetch,
    signal,
    onLoaded,
  } = params;

  return fetchDeduplicatedResource({
    cacheKey,
    logicalPath,
    label,
    pendingStore: pendingCache,
    resolvedStore: resolvedCache,
    fetchImpl,
    signal,
    onLoaded,
    onManifestAbsent: () => ({}),
    parse: async (url, activeSignal) => {
      let envelope: ShardedBucketEnvelope<T>;
      try {
        envelope = await fetchAndParseJson<ShardedBucketEnvelope<T>>(url, fetchImpl, activeSignal);
      } catch (err: unknown) {
        if (err instanceof JsonHttpError) {
          throw new Error(`Failed to load ${label}: ${err.status} ${err.statusText}`);
        }
        throw err;
      }
      assertSchemaVersion(envelope, COMPACT_SCHEMA_VERSION, label);
      return envelope.d ?? {};
    },
  });
};
