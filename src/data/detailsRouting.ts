import { assertSchemaVersion } from '../utils/compactDataCodec';
import { COMPACT_SCHEMA_VERSION } from '../utils/compactDataConstants';
import type { DetailsRoutingIndex } from '../utils/compactDataTypes';
import {
  abortAndClearPendingStore,
  type InFlightFetchEntry,
  type SharedResolvedStore,
} from './deduplicatedFetchCore';
import { fetchDeduplicatedResource } from './sharedFetchCore';
import { fetchAndParseJson, JsonHttpError } from './workerJsonParser';

const ROUTING_LOGICAL_PATH = 'details/routing.json';

let cachedRouting: DetailsRoutingIndex | null = null;
const pendingRoutingStore = new Map<string, InFlightFetchEntry<DetailsRoutingIndex | null>>();
const resolvedRoutingStore: SharedResolvedStore<DetailsRoutingIndex | null> = {
  get: () => cachedRouting ?? undefined,
  set: (_key, value) => {
    if (value !== null) {
      cachedRouting = value;
    }
  },
};

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/**
 * Clears the cached `details/routing.json` index and aborts any in-flight request.
 */
export const clearDetailsRoutingCache = (): void => {
  cachedRouting = null;
  abortAndClearPendingStore(pendingRoutingStore);
};

/**
 * Lazily fetches, validates, and caches `public/data/details/routing.json` via the Web Worker parser.
 */
export const fetchDetailsRoutingTable = (
  fetchImpl: typeof fetch = fetch,
  signal?: AbortSignal,
): Promise<DetailsRoutingIndex | null> =>
  fetchDeduplicatedResource({
    cacheKey: ROUTING_LOGICAL_PATH,
    logicalPath: ROUTING_LOGICAL_PATH,
    label: 'details routing index',
    pendingStore: pendingRoutingStore,
    resolvedStore: resolvedRoutingStore,
    fetchImpl,
    signal,
    shouldCache: (value) => value !== null,
    onManifestAbsent: () => null,
    parse: async (url, sharedSignal) => {
      let payload: unknown;
      try {
        payload = await fetchAndParseJson(url, fetchImpl, sharedSignal);
      } catch (err: unknown) {
        if (err instanceof JsonHttpError) {
          throw new Error(
            `Failed to load details routing index: ${err.status} ${err.statusText}`,
          );
        }
        throw err;
      }
      assertSchemaVersion(payload, COMPACT_SCHEMA_VERSION, 'details routing index');
      if (
        !isRecord(payload) ||
        !Array.isArray(payload.k) ||
        !isRecord(payload.s) ||
        !isRecord(payload.d)
      ) {
        throw new Error('Invalid details routing index envelope');
      }
      return {
        v: COMPACT_SCHEMA_VERSION,
        k: payload.k as string[],
        s: payload.s as Record<string, number>,
        d: payload.d as Record<string, number>,
      };
    },
  });
