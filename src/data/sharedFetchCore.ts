import { hasManifestDataPath, resolveManifestDataUrl } from './dataManifestRepository';

/** Shared in-flight request handle supporting subscriber reference counting and abort-on-last-leave. */
export interface InFlightFetchEntry<T> {
  readonly controller: AbortController;
  readonly promise: Promise<T>;
  subscribers: number;
}

/** Minimal pending-request storage contract compatible with `Map` and `BoundedLruCache`. */
export interface SharedPendingStore<T> {
  get(key: string): InFlightFetchEntry<T> | undefined;
  set(key: string, value: InFlightFetchEntry<T>): void;
  delete(key: string): void;
}

/** Minimal resolved-value storage contract compatible with `Map`, `BoundedLruCache`, and slot adapters. */
export interface SharedResolvedStore<T> {
  get(key: string): T | undefined;
  set(key: string, value: T): void;
}

/** Options passed to `fetchDeduplicatedResource`. */
export interface SharedFetchOptions<T> {
  readonly cacheKey: string;
  readonly logicalPath: string;
  readonly label: string;
  readonly pendingStore: SharedPendingStore<T>;
  readonly resolvedStore: SharedResolvedStore<T>;
  readonly fetchImpl?: typeof fetch;
  readonly signal?: AbortSignal;
  readonly parse: (url: string, signal: AbortSignal) => Promise<T>;
  readonly onManifestAbsent?: () => T;
  readonly onLoaded?: () => void;
}

/** Creates a standard `AbortError` `DOMException`. */
export function createAbortError(): DOMException {
  return new DOMException('The operation was aborted.', 'AbortError');
}

/** Fetches `url` with `signal`, failing explicitly on non-OK HTTP responses or abort. */
export async function fetchResourceResponse(
  url: string,
  label: string,
  fetchImpl: typeof fetch,
  signal: AbortSignal,
): Promise<Response> {
  if (signal.aborted) {
    throw createAbortError();
  }
  const response = await fetchImpl(url, { signal });
  if (!response.ok) {
    throw new Error(`Failed to load ${label}: ${response.status} ${response.statusText}`.trim());
  }
  if (signal.aborted) {
    throw createAbortError();
  }
  return response;
}

function attachSubscriber<T>(
  cacheKey: string,
  pendingStore: SharedPendingStore<T>,
  entry: InFlightFetchEntry<T>,
  signal?: AbortSignal,
): Promise<T> {
  entry.subscribers += 1;
  if (!signal) {
    return entry.promise.finally(() => {
      entry.subscribers = Math.max(0, entry.subscribers - 1);
    });
  }
  return new Promise<T>((resolve, reject) => {
    let settled = false;
    const onAbort = () => {
      if (settled) return;
      settled = true;
      entry.subscribers = Math.max(0, entry.subscribers - 1);
      if (entry.subscribers === 0) {
        if (pendingStore.get(cacheKey) === entry) {
          pendingStore.delete(cacheKey);
        }
        entry.controller.abort();
      }
      reject(createAbortError());
    };
    signal.addEventListener('abort', onAbort, { once: true });
    entry.promise.then(
      (value) => {
        if (settled) return;
        settled = true;
        signal.removeEventListener('abort', onAbort);
        entry.subscribers = Math.max(0, entry.subscribers - 1);
        resolve(value);
      },
      (err: unknown) => {
        if (settled) return;
        settled = true;
        signal.removeEventListener('abort', onAbort);
        entry.subscribers = Math.max(0, entry.subscribers - 1);
        reject(err);
      },
    );
  });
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
    resolvedStore.set(cacheKey, absentValue);
    return Promise.resolve(absentValue);
  }
  if (signal?.aborted) {
    return Promise.reject(createAbortError());
  }

  let entry = pendingStore.get(cacheKey);
  if (!entry) {
    const controller = new AbortController();
    const promise = (async (): Promise<T> => {
      try {
        const url = await resolveManifestDataUrl(logicalPath, fetchImpl, controller.signal);
        if (controller.signal.aborted) {
          throw createAbortError();
        }
        if (onManifestAbsent && hasManifestDataPath(logicalPath) === false) {
          const absentValue = onManifestAbsent();
          resolvedStore.set(cacheKey, absentValue);
          return absentValue;
        }
        const value = await parse(url, controller.signal);
        if (controller.signal.aborted) {
          throw createAbortError();
        }
        resolvedStore.set(cacheKey, value);
        onLoaded?.();
        return value;
      } finally {
        if (entry && pendingStore.get(cacheKey) === entry) {
          pendingStore.delete(cacheKey);
        }
      }
    })();
    // Prevent unhandled rejections if the underlying promise rejects after all subscribers aborted.
    promise.catch(() => {});

    entry = {
      controller,
      promise,
      subscribers: 0,
    };
    pendingStore.set(cacheKey, entry);
  }

  return attachSubscriber(cacheKey, pendingStore, entry, signal);
}
