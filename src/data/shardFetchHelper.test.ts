import { beforeEach, describe, expect, it, vi } from 'vitest';
import { BoundedLruCache } from '../utils/lruCache';
import { clearDataManifestCache, seedDataManifest } from './dataManifestRepository';
import type { InFlightFetchEntry } from './deduplicatedFetchCore';
import { loadShardedEnvelopeData } from './shardFetchHelper';

function createDeferred<T>() {
  let resolve!: (value: T | PromiseLike<T>) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

describe('shardFetchHelper', () => {
  beforeEach(() => {
    clearDataManifestCache();
    vi.restoreAllMocks();
  });

  it('keeps JSON shard fetch alive on partial abort and aborts only when all subscribers abort', async () => {
    seedDataManifest({
      v: 1,
      generatedAt: '2026-01-01T00:00:00.000Z',
      files: { 'summaries/sector_+000_+000_+000.json': 'summaries/sector_+000_+000_+000.abc.json' },
    });

    const pendingCache = new BoundedLruCache<
      string,
      InFlightFetchEntry<Record<string, { readonly n: string }>>
    >(8);
    const resolvedCache = new BoundedLruCache<
      string,
      Record<string, { readonly n: string }>
    >(8);

    const signals: (AbortSignal | undefined)[] = [];
    const deferred = createDeferred<Response>();
    let callCount = 0;
    const fetchMock = vi.fn((_url: string | URL | Request, init?: RequestInit) => {
      callCount += 1;
      signals.push(init?.signal ?? undefined);
      if (callCount === 1) {
        return deferred.promise;
      }
      return Promise.resolve(
        new Response(
          JSON.stringify({ v: 1, d: { sol: { n: 'Sol' } } }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
      );
    }) as unknown as typeof fetch;

    const ctrlA = new AbortController();
    const ctrlB = new AbortController();

    const pA = loadShardedEnvelopeData({
      cacheKey: 'sector-0',
      logicalPath: 'summaries/sector_+000_+000_+000.json',
      label: 'summary shard "sector-0"',
      pendingCache,
      resolvedCache,
      fetchImpl: fetchMock,
      signal: ctrlA.signal,
    });
    const pB = loadShardedEnvelopeData({
      cacheKey: 'sector-0',
      logicalPath: 'summaries/sector_+000_+000_+000.json',
      label: 'summary shard "sector-0"',
      pendingCache,
      resolvedCache,
      fetchImpl: fetchMock,
      signal: ctrlB.signal,
    });

    await vi.waitFor(() => {
      expect(signals).toHaveLength(1);
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);

    ctrlA.abort();
    await expect(pA).rejects.toMatchObject({ name: 'AbortError' });
    expect(signals[0]?.aborted).toBe(false);

    ctrlB.abort();
    await expect(pB).rejects.toMatchObject({ name: 'AbortError' });
    expect(signals[0]?.aborted).toBe(true);
    expect(pendingCache.get('sector-0')).toBeUndefined();

    deferred.reject(new DOMException('The operation was aborted.', 'AbortError'));

    const pC = loadShardedEnvelopeData({
      cacheKey: 'sector-0',
      logicalPath: 'summaries/sector_+000_+000_+000.json',
      label: 'summary shard "sector-0"',
      pendingCache,
      resolvedCache,
      fetchImpl: fetchMock,
    });

    await expect(pC).resolves.toEqual({ sol: { n: 'Sol' } });
    expect(callCount).toBe(2);
    expect(resolvedCache.get('sector-0')).toEqual({ sol: { n: 'Sol' } });
  });

  it('throws formatted HTTP status errors for non-OK JSON shard responses', async () => {
    seedDataManifest({
      v: 1,
      generatedAt: '2026-01-01T00:00:00.000Z',
      files: { 'details/structures/a.json': 'details/structures/a.def.json' },
    });

    const pendingCache = new BoundedLruCache<
      string,
      InFlightFetchEntry<Record<string, unknown>>
    >(4);
    const resolvedCache = new BoundedLruCache<string, Record<string, unknown>>(4);
    const fetchMock = vi.fn(async () =>
      new Response('missing', { status: 404, statusText: 'Not Found' }),
    ) as unknown as typeof fetch;

    await expect(
      loadShardedEnvelopeData({
        cacheKey: 'details/structures/a.json',
        logicalPath: 'details/structures/a.json',
        label: 'detail shard "details/structures/a.json"',
        pendingCache,
        resolvedCache,
        fetchImpl: fetchMock,
      }),
    ).rejects.toThrow('Failed to load detail shard "details/structures/a.json": 404 Not Found');
  });
});
