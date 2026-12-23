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

/** Pending-request storage contract supporting bulk abort-and-clear on cache invalidation. */
export interface ClearablePendingStore<T> extends SharedPendingStore<T> {
  values(): Iterable<InFlightFetchEntry<T>>;
  clear(): void;
}

/** Minimal resolved-value storage contract compatible with `Map`, `BoundedLruCache`, and slot adapters. */
export interface SharedResolvedStore<T> {
  get(key: string): T | undefined;
  set(key: string, value: T): void;
}

/** Options passed to `fetchDeduplicatedWithLoader`. */
export interface DeduplicatedFetchOptions<T> {
  readonly cacheKey: string;
  readonly pendingStore: SharedPendingStore<T>;
  readonly resolvedStore: SharedResolvedStore<T>;
  readonly signal?: AbortSignal;
  readonly shouldCache?: (value: T) => boolean;
  readonly load: (signal: AbortSignal) => Promise<T>;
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

/**
 * Clears all pending entries before aborting their shared controllers so any
 * synchronous abort listener or immediate retry sees an empty pending store.
 */
export function abortAndClearPendingStore<T>(
  pendingStore: ClearablePendingStore<T>,
): void {
  const entries = Array.from(pendingStore.values());
  pendingStore.clear();
  for (const entry of entries) {
    entry.controller.abort();
  }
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
 * Deduplicates concurrent in-flight requests using a shared `AbortController` and
 * reference-counted abort handling (the underlying request aborts only once every
 * attached subscriber has aborted or `abortAndClearPendingStore` is called).
 */
export function fetchDeduplicatedWithLoader<T>(
  options: DeduplicatedFetchOptions<T>,
): Promise<T> {
  const {
    cacheKey,
    pendingStore,
    resolvedStore,
    signal,
    shouldCache,
    load,
    onLoaded,
  } = options;

  const cached = resolvedStore.get(cacheKey);
  if (cached !== undefined) {
    return Promise.resolve(cached);
  }
  if (signal?.aborted) {
    return Promise.reject(createAbortError());
  }

  let entry = pendingStore.get(cacheKey);
  if (!entry) {
    const controller = new AbortController();
    const promise = (async (): Promise<T> => {
      try {
        const value = await load(controller.signal);
        if (controller.signal.aborted) {
          throw createAbortError();
        }
        if (!shouldCache || shouldCache(value)) {
          resolvedStore.set(cacheKey, value);
          onLoaded?.();
        }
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
