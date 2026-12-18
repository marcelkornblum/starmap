import { assertSchemaVersion } from '../utils/compactDataCodec';
import { COMPACT_SCHEMA_VERSION } from '../utils/compactDataConstants';
import type { SearchIndexEnvelope } from '../utils/compactDataTypes';
import { resolveManifestDataUrl } from './dataManifestRepository';
import { fetchAndParseJson, JsonHttpError } from './workerJsonParser';

const searchListeners = new Set<() => void>();
const clearCacheListeners = new Set<() => void>();
let searchRepoVersion = 0;

/**
 * Registers a listener invoked when `clearSearchRepositoryCache()` runs (e.g. test cleanup).
 */
export const registerSearchCacheClearListener = (listener: () => void): (() => void) => {
  clearCacheListeners.add(listener);
  return () => {
    clearCacheListeners.delete(listener);
  };
};

/**
 * Returns the current version counter of the search repository cache.
 */
export const getSearchRepositoryVersion = (): number => searchRepoVersion;

/**
 * Subscribes to changes in the search repository in-memory cache.
 * Returns an unsubscribe callback.
 */
export const subscribeSearchRepository = (listener: () => void): (() => void) => {
  searchListeners.add(listener);
  return () => {
    searchListeners.delete(listener);
  };
};

/**
 * Increments the search repository version and notifies all subscribers.
 */
export const notifySearchListeners = (): void => {
  searchRepoVersion++;
  for (const listener of searchListeners) {
    listener();
  }
};

/**
 * Invokes all registered cache-clear listeners (e.g. auxiliary prefix shard caches).
 */
export const clearRegisteredSearchCacheListeners = (): void => {
  for (const listener of clearCacheListeners) {
    listener();
  }
};

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null;

/**
 * Type guard verifying that a parsed JSON payload is a `SearchIndexEnvelope`.
 */
export const isSearchIndexEnvelope = (value: unknown): value is SearchIndexEnvelope => {
  if (!isRecord(value)) {
    return false;
  }
  return Array.isArray(value.d);
};

/**
 * Resolves a search shard's manifest URL, parses its JSON payload, and validates schema version.
 */
export const fetchValidatedSearchEnvelope = async (
  logicalPath: string,
  errorLabel: string,
  fetcher: typeof fetch = fetch,
  signal?: AbortSignal,
): Promise<SearchIndexEnvelope> => {
  const url = await resolveManifestDataUrl(logicalPath, fetcher, signal);
  let payload: unknown;
  try {
    payload = await fetchAndParseJson(url, fetcher, signal);
  } catch (err: unknown) {
    if (err instanceof JsonHttpError) {
      throw new Error(`Failed to load ${errorLabel} (${err.status})`);
    }
    throw err;
  }
  if (!isSearchIndexEnvelope(payload)) {
    throw new Error(`Invalid search index envelope in ${errorLabel}`);
  }
  assertSchemaVersion(payload, COMPACT_SCHEMA_VERSION, errorLabel);
  return payload;
};
