import { hasManifestDataPath, resolveManifestDataUrl } from './dataManifestRepository';
import {
  createAbortError,
  fetchDeduplicatedWithLoader,
  type SharedPendingStore,
  type SharedResolvedStore,
} from './deduplicatedFetchCore';

/** Options passed to `fetchDeduplicatedResource`. */
export interface SharedFetchOptions<T> {
  readonly cacheKey: string;
  readonly logicalPath: string;
  readonly label: string;
  readonly pendingStore: SharedPendingStore<T>;
  readonly resolvedStore: SharedResolvedStore<T>;
  readonly fetchImpl?: typeof fetch;
  readonly signal?: AbortSignal;
  readonly shouldCache?: (value: T) => boolean;
  readonly parse: (url: string, signal: AbortSignal) => Promise<T>;
  readonly onManifestAbsent?: () => T;
  readonly onLoaded?: () => void;
}

/**
 * Fetches, parses, and caches a manifest-resolved resource with request deduplication,
 * optional manifest-absence short-circuiting, and reference-counted abort handling
 * (underlying abort fires only once every subscriber has aborted).
 */
export function fetchDeduplicatedResource<T>(
  options: SharedFetchOptions<T>,
): Promise<T> {
  const {
    cacheKey,
    logicalPath,
    pendingStore,
    resolvedStore,
    fetchImpl = fetch,
    signal,
    shouldCache,
    parse,
    onManifestAbsent,
    onLoaded,
  } = options;

  const cached = resolvedStore.get(cacheKey);
  if (cached !== undefined) {
    return Promise.resolve(cached);
  }
  if (onManifestAbsent && hasManifestDataPath(logicalPath) === false) {
    const absentValue = onManifestAbsent();
    if (!shouldCache || shouldCache(absentValue)) {
      resolvedStore.set(cacheKey, absentValue);
    }
    return Promise.resolve(absentValue);
  }

  return fetchDeduplicatedWithLoader({
    cacheKey,
    pendingStore,
    resolvedStore,
    signal,
    shouldCache,
    onLoaded,
    load: async (sharedSignal) => {
      const url = await resolveManifestDataUrl(logicalPath, fetchImpl, sharedSignal);
      if (sharedSignal.aborted) {
        throw createAbortError();
      }
      if (onManifestAbsent && hasManifestDataPath(logicalPath) === false) {
        return onManifestAbsent();
      }
      return parse(url, sharedSignal);
    },
  });
}
