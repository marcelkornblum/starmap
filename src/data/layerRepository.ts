import type {
  DatasetLayerIndexEntry,
  DatasetLayerManifest,
} from '../types/datasetLayers';
import { assertSchemaVersion, getShardKey } from '../utils/compactDataCodec';
import { COMPACT_SCHEMA_VERSION } from '../utils/compactDataConstants';
import type { ShardedBucketEnvelope } from '../utils/compactDataTypes';
import { decodeEntityAnnotation, decodeLayerManifest } from '../utils/datasetLayerCodec';
import type {
  CompactEntityAnnotation,
  CompactLayerManifest,
  DecodedEntityAnnotation,
} from '../utils/datasetLayerTypes';
import { BoundedLruCache } from '../utils/lruCache';
import {
  LAYER_ENTITY_BUCKET_CACHE_LIMIT,
  LAYER_MANIFEST_CACHE_LIMIT,
} from '../config/cacheConfig';
import {
  abortAndClearPendingStore,
  fetchResourceResponse,
  type InFlightFetchEntry,
  type SharedResolvedStore,
} from './deduplicatedFetchCore';
import { fetchDeduplicatedResource } from './sharedFetchCore';

interface LayerIndexEnvelope {
  readonly v?: number;
  readonly d: readonly DatasetLayerIndexEntry[];
}

const LAYER_INDEX_KEY = 'index';
const LAYER_INDEX_LOGICAL_PATH = 'overlays/layers/index.json';

let resolvedLayerIndex: readonly DatasetLayerIndexEntry[] | undefined;
const LAYER_INDEX_PENDING = new Map<
  string,
  InFlightFetchEntry<readonly DatasetLayerIndexEntry[]>
>();
const LAYER_INDEX_RESOLVED: SharedResolvedStore<readonly DatasetLayerIndexEntry[]> = {
  get: () => resolvedLayerIndex,
  set: (_key, value) => {
    resolvedLayerIndex = value;
  },
};

const MANIFEST_PENDING = new BoundedLruCache<
  string,
  InFlightFetchEntry<DatasetLayerManifest>
>(LAYER_MANIFEST_CACHE_LIMIT);
const RESOLVED_MANIFEST_CACHE = new BoundedLruCache<string, DatasetLayerManifest>(
  LAYER_MANIFEST_CACHE_LIMIT,
);

const ENTITY_BUCKET_PENDING = new BoundedLruCache<
  string,
  InFlightFetchEntry<Record<string, CompactEntityAnnotation[]>>
>(LAYER_ENTITY_BUCKET_CACHE_LIMIT);
const RESOLVED_ENTITY_BUCKET_CACHE = new BoundedLruCache<
  string,
  Record<string, CompactEntityAnnotation[]>
>(LAYER_ENTITY_BUCKET_CACHE_LIMIT);

/**
 * Synchronously retrieves a decoded layer manifest if it has already been fetched.
 */
export const getCachedLayerManifest = (
  layerId: string,
): DatasetLayerManifest | undefined => RESOLVED_MANIFEST_CACHE.get(layerId);

const collectEntityAnnotations = (
  ids: readonly string[],
  bucketsByKey: { get(key: string): Record<string, CompactEntityAnnotation[]> | undefined },
): readonly DecodedEntityAnnotation[] => {
  const seen = new Set<string>();
  const records: DecodedEntityAnnotation[] = [];
  for (const id of ids) {
    for (const compact of bucketsByKey.get(getShardKey(id))?.[id] ?? []) {
      const dedupeKey = `${compact.i}:${compact.t}`;
      if (seen.has(dedupeKey)) {
        continue;
      }
      seen.add(dedupeKey);
      records.push(decodeEntityAnnotation(compact));
    }
  }
  return records;
};

const normaliseEntityIds = (entityIds: readonly string[]): string[] => [
  ...new Set(entityIds.filter((id) => id.length > 0)),
];

/**
 * Checks whether the by-entity annotation buckets for all given entity IDs are already cached.
 * Returns true if entityIds is empty or every required shard bucket is in RESOLVED_ENTITY_BUCKET_CACHE.
 */
export const areEntityAnnotationsCached = (entityIds: readonly string[]): boolean => {
  const ids = normaliseEntityIds(entityIds);
  if (ids.length === 0) {
    return true;
  }
  return ids.every((id) => RESOLVED_ENTITY_BUCKET_CACHE.get(getShardKey(id)) !== undefined);
};

/**
 * Synchronously retrieves the decoded union of annotation records for the given entity IDs
 * from by-entity buckets that have already been fetched (unfetched buckets contribute nothing).
 */
export const getCachedEntityAnnotations = (
  entityIds: readonly string[],
): readonly DecodedEntityAnnotation[] =>
  collectEntityAnnotations(
    normaliseEntityIds(entityIds),
    RESOLVED_ENTITY_BUCKET_CACHE,
  );

/**
 * Fetches and caches the dataset layer index (`public/data/overlays/layers/index.json`).
 */
export const fetchLayerIndex = (
  fetchImpl: typeof fetch = fetch,
  signal?: AbortSignal,
): Promise<readonly DatasetLayerIndexEntry[]> =>
  fetchDeduplicatedResource({
    cacheKey: LAYER_INDEX_KEY,
    logicalPath: LAYER_INDEX_LOGICAL_PATH,
    label: 'layer index',
    pendingStore: LAYER_INDEX_PENDING,
    resolvedStore: LAYER_INDEX_RESOLVED,
    fetchImpl,
    signal,
    parse: async (url, sharedSignal) => {
      const response = await fetchResourceResponse(url, 'layer index', fetchImpl, sharedSignal);
      const envelope = (await response.json()) as LayerIndexEnvelope;
      assertSchemaVersion(envelope, COMPACT_SCHEMA_VERSION, 'layer index');
      return envelope.d ?? [];
    },
  });

/**
 * Fetches, decodes and caches a single layer manifest (`public/data/overlays/layers/<layerId>.json`).
 */
export const fetchLayerManifest = (
  layerId: string,
  fetchImpl: typeof fetch = fetch,
  signal?: AbortSignal,
): Promise<DatasetLayerManifest> =>
  fetchDeduplicatedResource({
    cacheKey: layerId,
    logicalPath: `overlays/layers/${layerId}.json`,
    label: `layer manifest "${layerId}"`,
    pendingStore: MANIFEST_PENDING,
    resolvedStore: RESOLVED_MANIFEST_CACHE,
    fetchImpl,
    signal,
    parse: async (url, sharedSignal) => {
      const response = await fetchResourceResponse(
        url,
        `layer manifest "${layerId}"`,
        fetchImpl,
        sharedSignal,
      );
      return decodeLayerManifest((await response.json()) as CompactLayerManifest);
    },
  });

const fetchEntityBucket = (
  bucketKey: string,
  fetchImpl: typeof fetch,
  signal?: AbortSignal,
): Promise<Record<string, CompactEntityAnnotation[]>> =>
  fetchDeduplicatedResource({
    cacheKey: bucketKey,
    logicalPath: `overlays/layers/by-entity/${bucketKey}.json`,
    label: `by-entity layer shard "${bucketKey}"`,
    pendingStore: ENTITY_BUCKET_PENDING,
    resolvedStore: RESOLVED_ENTITY_BUCKET_CACHE,
    fetchImpl,
    signal,
    parse: async (url, sharedSignal) => {
      const response = await fetchResourceResponse(
        url,
        `by-entity layer shard "${bucketKey}"`,
        fetchImpl,
        sharedSignal,
      );
      const envelope = (await response.json()) as ShardedBucketEnvelope<
        CompactEntityAnnotation[]
      >;
      assertSchemaVersion(
        envelope,
        COMPACT_SCHEMA_VERSION,
        `by-entity layer shard "${bucketKey}"`,
      );
      return envelope.d ?? {};
    },
  });

/**
 * Fetches the by-entity annotation buckets covering the given entity IDs (cached per bucket)
 * and returns the decoded union of `records[id]`, deduplicated by layer + target.
 */
export const fetchEntityAnnotations = async (
  entityIds: readonly string[],
  fetchImpl: typeof fetch = fetch,
  signal?: AbortSignal,
): Promise<readonly DecodedEntityAnnotation[]> => {
  const ids = normaliseEntityIds(entityIds);
  const bucketKeys = [...new Set(ids.map((id) => getShardKey(id)))];
  const loaded = await Promise.all(
    bucketKeys.map(
      async (key) => [key, await fetchEntityBucket(key, fetchImpl, signal)] as const,
    ),
  );
  return collectEntityAnnotations(ids, new Map(loaded));
};

/**
 * Clears all in-memory layer caches and aborts pending requests (used in tests).
 */
export const clearLayerRepositoryCache = (): void => {
  resolvedLayerIndex = undefined;
  abortAndClearPendingStore(LAYER_INDEX_PENDING);
  abortAndClearPendingStore(MANIFEST_PENDING);
  RESOLVED_MANIFEST_CACHE.clear();
  abortAndClearPendingStore(ENTITY_BUCKET_PENDING);
  RESOLVED_ENTITY_BUCKET_CACHE.clear();
};
