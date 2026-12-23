import { describe, expect, it, vi } from 'vitest';
import {
  abortAndClearPendingStore,
  createAbortError,
  fetchDeduplicatedWithLoader,
  fetchResourceResponse,
  type InFlightFetchEntry,
} from './deduplicatedFetchCore';

function createDeferred<T>() {
  let resolve!: (value: T | PromiseLike<T>) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

describe('deduplicatedFetchCore', () => {
  it('deduplicates concurrent loads and caches values matching shouldCache', async () => {
    const pendingStore = new Map<string, InFlightFetchEntry<string | null>>();
    const resolvedStore = new Map<string, string | null>();
    const onLoaded = vi.fn();
    const deferred = createDeferred<string | null>();
    const load = vi.fn(() => deferred.promise);

    const p1 = fetchDeduplicatedWithLoader({
      cacheKey: 'k1',
      pendingStore,
      resolvedStore,
      shouldCache: (v) => v !== null,
      load,
      onLoaded,
    });
    const p2 = fetchDeduplicatedWithLoader({
      cacheKey: 'k1',
      pendingStore,
      resolvedStore,
      shouldCache: (v) => v !== null,
      load,
      onLoaded,
    });

    expect(load).toHaveBeenCalledTimes(1);
    deferred.resolve(null);
    expect(await Promise.all([p1, p2])).toEqual([null, null]);
    expect(resolvedStore.has('k1')).toBe(false);
    expect(onLoaded).not.toHaveBeenCalled();

    const okResult = await fetchDeduplicatedWithLoader({
      cacheKey: 'k1',
      pendingStore,
      resolvedStore,
      shouldCache: (v) => v !== null,
      load: async () => 'cached',
      onLoaded,
    });
    expect(okResult).toBe('cached');
    expect(resolvedStore.get('k1')).toBe('cached');
    expect(onLoaded).toHaveBeenCalledTimes(1);
  });

  it('keeps underlying load alive on partial abort and aborts on full abort', async () => {
    const pendingStore = new Map<string, InFlightFetchEntry<string>>();
    const resolvedStore = new Map<string, string>();
    const signals: AbortSignal[] = [];
    const deferred = createDeferred<string>();
    const load = vi.fn((sig: AbortSignal) => {
      signals.push(sig);
      return deferred.promise;
    });

    const c1 = new AbortController();
    const c2 = new AbortController();
    const p1 = fetchDeduplicatedWithLoader({
      cacheKey: 'shared',
      pendingStore,
      resolvedStore,
      signal: c1.signal,
      load,
    });
    const p2 = fetchDeduplicatedWithLoader({
      cacheKey: 'shared',
      pendingStore,
      resolvedStore,
      signal: c2.signal,
      load,
    });

    c1.abort();
    await expect(p1).rejects.toMatchObject({ name: 'AbortError' });
    expect(signals[0]?.aborted).toBe(false);
    expect(pendingStore.size).toBe(1);

    c2.abort();
    await expect(p2).rejects.toMatchObject({ name: 'AbortError' });
    expect(signals[0]?.aborted).toBe(true);
    expect(pendingStore.size).toBe(0);
    deferred.reject(createAbortError());
  });

  it('aborts all pending controllers and clears store in abortAndClearPendingStore', async () => {
    const pendingStore = new Map<string, InFlightFetchEntry<string>>();
    const resolvedStore = new Map<string, string>();
    const signals: AbortSignal[] = [];
    const deferred = createDeferred<string>();

    const p = fetchDeduplicatedWithLoader({
      cacheKey: 'clear-me',
      pendingStore,
      resolvedStore,
      load: (sig) => {
        signals.push(sig);
        return deferred.promise;
      },
    });

    abortAndClearPendingStore(pendingStore);
    expect(pendingStore.size).toBe(0);
    expect(signals[0]?.aborted).toBe(true);

    deferred.resolve('late-value');
    await expect(p).rejects.toMatchObject({ name: 'AbortError' });
    expect(resolvedStore.has('clear-me')).toBe(false);
  });

  it('rejects non-OK responses and aborted signals in fetchResourceResponse', async () => {
    const active = new AbortController();
    const badFetch = vi.fn(async () => new Response('missing', { status: 404, statusText: 'Not Found' }));
    await expect(
      fetchResourceResponse('/data/x.json', 'sample x', badFetch as unknown as typeof fetch, active.signal),
    ).rejects.toThrow('Failed to load sample x: 404 Not Found');

    const aborted = new AbortController();
    aborted.abort();
    await expect(
      fetchResourceResponse('/data/x.json', 'sample x', badFetch as unknown as typeof fetch, aborted.signal),
    ).rejects.toMatchObject({ name: 'AbortError' });
  });
});
