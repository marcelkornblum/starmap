import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  clearDataManifestCache,
  seedDataManifest,
} from './dataManifestRepository';
import {
  createAbortError,
  fetchResourceResponse,
  type InFlightFetchEntry,
} from './deduplicatedFetchCore';
import { fetchDeduplicatedResource } from './sharedFetchCore';

function makeMapStores<T>() {
  const pendingMap = new Map<string, InFlightFetchEntry<T>>();
  const resolvedMap = new Map<string, T>();
  return {
    pendingMap,
    resolvedMap,
    pendingStore: {
      get: (key: string) => pendingMap.get(key),
      set: (key: string, entry: InFlightFetchEntry<T>) => {
        pendingMap.set(key, entry);
      },
      delete: (key: string) => {
        pendingMap.delete(key);
      },
    },
    resolvedStore: {
      get: (key: string) => resolvedMap.get(key),
      set: (key: string, value: T) => {
        resolvedMap.set(key, value);
      },
    },
  };
}

function createDeferred<T>() {
  let resolve!: (value: T | PromiseLike<T>) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

describe('sharedFetchCore', () => {
  beforeEach(() => {
    clearDataManifestCache();
    vi.restoreAllMocks();
  });

  it('deduplicates concurrent subscribers and serves subsequent reads from resolvedStore', async () => {
    seedDataManifest({
      v: 1,
      generatedAt: '2026-01-01T00:00:00.000Z',
      files: { 'sample/item.bin': 'sample/item.abcd1234.bin' },
    });

    const deferred = createDeferred<Response>();
    const fetchMock = vi.fn(() => deferred.promise) as unknown as typeof fetch;
    const { pendingStore, resolvedStore, pendingMap } = makeMapStores<string>();
    const onLoaded = vi.fn();

    const p1 = fetchDeduplicatedResource({
      cacheKey: 'item',
      logicalPath: 'sample/item.bin',
      label: 'sample item',
      pendingStore,
      resolvedStore,
      fetchImpl: fetchMock,
      onLoaded,
      parse: async (url, signal) => {
        const res = await fetchResourceResponse(url, 'sample item', fetchMock, signal);
        return res.text();
      },
    });
    const p2 = fetchDeduplicatedResource({
      cacheKey: 'item',
      logicalPath: 'sample/item.bin',
      label: 'sample item',
      pendingStore,
      resolvedStore,
      fetchImpl: fetchMock,
      onLoaded,
      parse: async (url, signal) => {
        const res = await fetchResourceResponse(url, 'sample item', fetchMock, signal);
        return res.text();
      },
    });

    expect(pendingMap.size).toBe(1);
    await vi.waitFor(() => {
      expect(fetchMock).toHaveBeenCalledTimes(1);
    });

    deferred.resolve(new Response('payload-ok', { status: 200 }));
    const [r1, r2] = await Promise.all([p1, p2]);

    expect(r1).toBe('payload-ok');
    expect(r2).toBe('payload-ok');
    expect(onLoaded).toHaveBeenCalledTimes(1);
    expect(pendingMap.size).toBe(0);

    const r3 = await fetchDeduplicatedResource({
      cacheKey: 'item',
      logicalPath: 'sample/item.bin',
      label: 'sample item',
      pendingStore,
      resolvedStore,
      fetchImpl: fetchMock,
      parse: async () => 'should-not-run',
    });
    expect(r3).toBe('payload-ok');
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('keeps underlying fetch alive when only one of two concurrent subscribers aborts', async () => {
    seedDataManifest({
      v: 1,
      generatedAt: '2026-01-01T00:00:00.000Z',
      files: { 'sample/shared.bin': 'sample/shared.11111111.bin' },
    });

    let capturedSignal: AbortSignal | undefined;
    const deferred = createDeferred<Response>();
    const fetchMock = vi.fn((_url: string | URL | Request, init?: RequestInit) => {
      capturedSignal = init?.signal ?? undefined;
      return deferred.promise;
    }) as unknown as typeof fetch;
    const { pendingStore, resolvedStore, pendingMap, resolvedMap } = makeMapStores<string>();

    const ctrlA = new AbortController();
    const ctrlB = new AbortController();

    const pA = fetchDeduplicatedResource({
      cacheKey: 'shared',
      logicalPath: 'sample/shared.bin',
      label: 'shared resource',
      pendingStore,
      resolvedStore,
      fetchImpl: fetchMock,
      signal: ctrlA.signal,
      parse: async (url, signal) => (await fetchResourceResponse(url, 'shared', fetchMock, signal)).text(),
    });
    const pB = fetchDeduplicatedResource({
      cacheKey: 'shared',
      logicalPath: 'sample/shared.bin',
      label: 'shared resource',
      pendingStore,
      resolvedStore,
      fetchImpl: fetchMock,
      signal: ctrlB.signal,
      parse: async (url, signal) => (await fetchResourceResponse(url, 'shared', fetchMock, signal)).text(),
    });

    ctrlA.abort();
    await expect(pA).rejects.toMatchObject({ name: 'AbortError' });
    expect(capturedSignal?.aborted).toBe(false);
    expect(pendingMap.size).toBe(1);

    deferred.resolve(new Response('kept-alive', { status: 200 }));
    await expect(pB).resolves.toBe('kept-alive');
    expect(resolvedMap.get('shared')).toBe('kept-alive');
    expect(pendingMap.size).toBe(0);
  });

  it('aborts underlying fetch and evicts pending entry when all subscribers abort, allowing clean retry', async () => {
    seedDataManifest({
      v: 1,
      generatedAt: '2026-01-01T00:00:00.000Z',
      files: { 'sample/retry.bin': 'sample/retry.22222222.bin' },
    });

    const signals: (AbortSignal | undefined)[] = [];
    const deferred = createDeferred<Response>();
    let callCount = 0;
    const fetchMock = vi.fn((_url: string | URL | Request, init?: RequestInit) => {
      callCount += 1;
      signals.push(init?.signal ?? undefined);
      if (callCount === 1) {
        return deferred.promise;
      }
      return Promise.resolve(new Response('retry-ok', { status: 200 }));
    }) as unknown as typeof fetch;

    const { pendingStore, resolvedStore, pendingMap } = makeMapStores<string>();
    const ctrlA = new AbortController();
    const ctrlB = new AbortController();

    const pA = fetchDeduplicatedResource({
      cacheKey: 'retry',
      logicalPath: 'sample/retry.bin',
      label: 'retry resource',
      pendingStore,
      resolvedStore,
      fetchImpl: fetchMock,
      signal: ctrlA.signal,
      parse: async (url, signal) => (await fetchResourceResponse(url, 'retry', fetchMock, signal)).text(),
    });
    const pB = fetchDeduplicatedResource({
      cacheKey: 'retry',
      logicalPath: 'sample/retry.bin',
      label: 'retry resource',
      pendingStore,
      resolvedStore,
      fetchImpl: fetchMock,
      signal: ctrlB.signal,
      parse: async (url, signal) => (await fetchResourceResponse(url, 'retry', fetchMock, signal)).text(),
    });

    await vi.waitFor(() => {
      expect(signals).toHaveLength(1);
    });
    ctrlA.abort();
    ctrlB.abort();

    await expect(pA).rejects.toMatchObject({ name: 'AbortError' });
    await expect(pB).rejects.toMatchObject({ name: 'AbortError' });
    expect(signals[0]?.aborted).toBe(true);
    expect(pendingMap.size).toBe(0);

    deferred.reject(createAbortError());

    const retryResult = await fetchDeduplicatedResource({
      cacheKey: 'retry',
      logicalPath: 'sample/retry.bin',
      label: 'retry resource',
      pendingStore,
      resolvedStore,
      fetchImpl: fetchMock,
      parse: async (url, signal) => (await fetchResourceResponse(url, 'retry', fetchMock, signal)).text(),
    });

    expect(retryResult).toBe('retry-ok');
    expect(callCount).toBe(2);
  });

  it('short-circuits synchronously and post-manifest load when manifest lacks logicalPath', async () => {
    seedDataManifest({
      v: 1,
      generatedAt: '2026-01-01T00:00:00.000Z',
      files: {},
    });

    const parseMock = vi.fn(async () => ({ ok: true }));
    const { pendingStore, resolvedStore, resolvedMap } = makeMapStores<Record<string, unknown>>();

    const syncResult = await fetchDeduplicatedResource({
      cacheKey: 'missing-sync',
      logicalPath: 'missing/sync.json',
      label: 'missing sync',
      pendingStore,
      resolvedStore,
      parse: parseMock,
      onManifestAbsent: () => ({}),
    });

    expect(syncResult).toEqual({});
    expect(parseMock).not.toHaveBeenCalled();
    expect(resolvedMap.get('missing-sync')).toEqual({});

    clearDataManifestCache();
    const manifestFetchMock = vi.fn(async () =>
      new Response(
        JSON.stringify({ v: 1, generatedAt: '2026-01-01T00:00:00.000Z', files: {} }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    ) as unknown as typeof fetch;
    vi.stubGlobal('fetch', manifestFetchMock);

    try {
      const asyncResult = await fetchDeduplicatedResource({
        cacheKey: 'missing-async',
        logicalPath: 'missing/async.json',
        label: 'missing async',
        pendingStore,
        resolvedStore,
        parse: parseMock,
        onManifestAbsent: () => ({}),
      });

      expect(asyncResult).toEqual({});
      expect(parseMock).not.toHaveBeenCalled();
      expect(manifestFetchMock).toHaveBeenCalledTimes(1);
      expect(resolvedMap.get('missing-async')).toEqual({});
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('rejects immediately on a pre-aborted signal without calling fetchImpl', async () => {
    const fetchMock = vi.fn() as unknown as typeof fetch;
    const { pendingStore, resolvedStore } = makeMapStores<string>();
    const ctrl = new AbortController();
    ctrl.abort();

    await expect(
      fetchDeduplicatedResource({
        cacheKey: 'pre-aborted',
        logicalPath: 'sample/pre.bin',
        label: 'pre-aborted',
        pendingStore,
        resolvedStore,
        fetchImpl: fetchMock,
        signal: ctrl.signal,
        parse: async () => 'never',
      }),
    ).rejects.toMatchObject({ name: 'AbortError' });

    expect(fetchMock).not.toHaveBeenCalled();
  });
});
