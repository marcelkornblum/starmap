import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  clearSearchRepositoryCache,
  fetchGalacticCatalogPrefixShard,
  fetchSearchShard,
  getCachedCorpusForFilter,
  getCachedGalacticCatalogPrefixShard,
  getCachedSearchEntryById,
  loadSearchCorpusForFilter,
  mergeSearchShards,
  resolveGalacticCatalogBucketForQuery,
  subscribeSearchRepository,
} from './searchRepository';

const makeShardResponse = (shard: string, version: unknown = 1) => ({
  ok: true,
  status: 200,
  statusText: 'OK',
  json: async () => ({
    ...(version !== undefined ? { v: version } : {}),
    d: [
      {
        i: `entity-${shard}`,
        n: `Entity in ${shard}`,
        t: 'star',
        p: [0, 0, 0],
      },
    ],
  }),
});

describe('searchRepository (AUD-090 & DEC-R043)', () => {
  beforeEach(() => {
    clearSearchRepositoryCache();
  });

  describe('AbortSignal forwarding and cancellation', () => {
    it('rejects immediately on pre-aborted signal in fetchSearchShard without calling fetcher', async () => {
      const controller = new AbortController();
      controller.abort();

      const fetchMock = vi.fn();

      await expect(
        fetchSearchShard('stars', fetchMock as unknown as typeof fetch, controller.signal),
      ).rejects.toMatchObject({ name: 'AbortError' });

      expect(fetchMock).not.toHaveBeenCalled();
    });

    it('rejects immediately on pre-aborted signal in loadSearchCorpusForFilter for specific filter', async () => {
      const controller = new AbortController();
      controller.abort();

      const fetchMock = vi.fn();

      await expect(
        loadSearchCorpusForFilter('planets', fetchMock as unknown as typeof fetch, controller.signal),
      ).rejects.toMatchObject({ name: 'AbortError' });

      expect(fetchMock).not.toHaveBeenCalled();
    });

    it('rejects immediately on pre-aborted signal in loadSearchCorpusForFilter for "all" filter', async () => {
      const controller = new AbortController();
      controller.abort();

      const fetchMock = vi.fn();

      await expect(
        loadSearchCorpusForFilter('all', fetchMock as unknown as typeof fetch, controller.signal),
      ).rejects.toMatchObject({ name: 'AbortError' });

      expect(fetchMock).not.toHaveBeenCalled();
    });

    it('keeps shared shard fetch alive on partial abort and aborts only when all subscribers abort', async () => {
      let resolveFirst: ((value: Response) => void) | undefined;
      let sharedSignal: AbortSignal | undefined;
      const fetchMock = vi.fn((_url: string, init?: RequestInit) => {
        sharedSignal = init?.signal ?? undefined;
        return new Promise<Response>((resolve, reject) => {
          resolveFirst = resolve;
          init?.signal?.addEventListener('abort', () => {
            reject(new DOMException('The operation was aborted.', 'AbortError'));
          });
        });
      });

      const c1 = new AbortController();
      const c2 = new AbortController();
      const p1 = fetchSearchShard('stars', fetchMock as unknown as typeof fetch, c1.signal);
      const p2 = fetchSearchShard('stars', fetchMock as unknown as typeof fetch, c2.signal);
      await vi.waitFor(() => {
        expect(fetchMock).toHaveBeenCalledTimes(1);
      });

      c1.abort();
      await expect(p1).rejects.toMatchObject({ name: 'AbortError' });
      expect(sharedSignal?.aborted).toBe(false);

      resolveFirst?.(makeShardResponse('stars') as unknown as Response);
      await expect(p2).resolves.toHaveLength(1);
      expect(fetchMock).toHaveBeenCalledTimes(1);

      clearSearchRepositoryCache();
      let secondSignal: AbortSignal | undefined;
      const abortMock = vi.fn((_url: string, init?: RequestInit) => {
        secondSignal = init?.signal ?? undefined;
        return new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => {
            reject(new DOMException('The operation was aborted.', 'AbortError'));
          });
        });
      });
      const c3 = new AbortController();
      const c4 = new AbortController();
      const p3 = fetchSearchShard('planets', abortMock as unknown as typeof fetch, c3.signal);
      const p4 = fetchSearchShard('planets', abortMock as unknown as typeof fetch, c4.signal);
      await vi.waitFor(() => {
        expect(abortMock).toHaveBeenCalledTimes(1);
      });
      c3.abort();
      expect(secondSignal?.aborted).toBe(false);
      c4.abort();
      await expect(p3).rejects.toMatchObject({ name: 'AbortError' });
      await expect(p4).rejects.toMatchObject({ name: 'AbortError' });
      expect(secondSignal?.aborted).toBe(true);
    });

    it('removes abort event listener in finally() once fetchSearchShard settles without aborting', async () => {
      const controller = new AbortController();
      const addSpy = vi.spyOn(controller.signal, 'addEventListener');
      const removeSpy = vi.spyOn(controller.signal, 'removeEventListener');
      const fetchMock = vi.fn(async () => makeShardResponse('stars') as unknown as Response);

      await fetchSearchShard('stars', fetchMock as unknown as typeof fetch, controller.signal);

      expect(addSpy).toHaveBeenCalledWith('abort', expect.any(Function), { once: true });
      const registeredHandler = addSpy.mock.calls[0]?.[1];
      expect(removeSpy).toHaveBeenCalledWith('abort', registeredHandler);
    });

    it('removes abort event listener in finally() even when fetchSearchShard rejects with HTTP error', async () => {
      const controller = new AbortController();
      const addSpy = vi.spyOn(controller.signal, 'addEventListener');
      const removeSpy = vi.spyOn(controller.signal, 'removeEventListener');
      const fetchMock = vi.fn().mockResolvedValue({
        ok: false,
        status: 500,
        json: async () => ({}),
      });

      await expect(
        fetchSearchShard('layers', fetchMock as unknown as typeof fetch, controller.signal),
      ).rejects.toThrow(/Failed to load search shard "layers"/);

      expect(addSpy).toHaveBeenCalledWith('abort', expect.any(Function), { once: true });
      const registeredHandler = addSpy.mock.calls[0]?.[1];
      expect(removeSpy).toHaveBeenCalledWith('abort', registeredHandler);
    });
  });

  describe('Bounded LRU cache', () => {
    it('clears caches cleanly and exposes cached corpus via getCachedCorpusForFilter', async () => {
      const fetchMock = vi.fn(async (url: string) => {
        if (url.includes('stars.json')) return makeShardResponse('stars') as unknown as Response;
        return makeShardResponse('default') as unknown as Response;
      });

      expect(getCachedCorpusForFilter('stars')).toBeUndefined();
      await fetchSearchShard('stars', fetchMock as unknown as typeof fetch);
      expect(getCachedCorpusForFilter('stars')).toBeDefined();

      clearSearchRepositoryCache();
      expect(getCachedCorpusForFilter('stars')).toBeUndefined();
    });
  });

  describe('Cache subscription (AUD-087 & DEC-R042)', () => {
    it('notifies subscribers when search shard cache updates', async () => {
      const listener = vi.fn();
      const unsubscribe = subscribeSearchRepository(listener);

      const fetchMock = vi.fn(async () => makeShardResponse('stars') as unknown as Response);
      await fetchSearchShard('stars', fetchMock as unknown as typeof fetch);

      expect(listener).toHaveBeenCalled();

      listener.mockClear();
      unsubscribe();
      await fetchSearchShard('planets', fetchMock as unknown as typeof fetch);
      expect(listener).not.toHaveBeenCalled();
    });

    it('notifies subscribers when filter corpus cache updates', async () => {
      const listener = vi.fn();
      const unsubscribe = subscribeSearchRepository(listener);

      const fetchMock = vi.fn(async () => makeShardResponse('default') as unknown as Response);
      await loadSearchCorpusForFilter('all', fetchMock as unknown as typeof fetch);

      expect(listener).toHaveBeenCalled();

      unsubscribe();
    });
  });

  describe('Shard Merging and Parallel Loading', () => {
    it('merges shards and deduplicates by entry ID', () => {
      const merged = mergeSearchShards([
        [
          { i: 'sol', n: 'Sol' },
          { i: 'tau-ceti', n: 'Tau Ceti' },
        ],
        [
          { i: 'tau-ceti', n: 'Tau Ceti' },
          { i: 'keid', n: 'Keid' },
        ],
      ]);
      expect(merged).toHaveLength(3);
      expect(merged.map((e) => e.i)).toEqual(['sol', 'tau-ceti', 'keid']);
    });

    it('loads core, structures, and minor-bodies shards in parallel when filter is all', async () => {
      clearSearchRepositoryCache();
      const mockFetch = vi.fn().mockImplementation(async (url: string) => ({
        ok: true,
        status: 200,
        json: async () => ({
          v: 1,
          i: url,
          n: url,
          c: 1,
          t: '2026-10-17T00:00:00Z',
          d: url.includes('minor-bodies')
            ? [{ i: 'mpc-433', n: '433 Eros' }]
            : url.includes('structures')
              ? [{ i: 'ngc-1976', n: 'Orion Nebula' }]
              : [{ i: 'sol', n: 'Sol' }],
        }),
      }));

      const entries = await loadSearchCorpusForFilter(
        'all',
        mockFetch as unknown as typeof fetch,
      );
      expect(mockFetch).toHaveBeenCalledTimes(3);
      expect(entries.map((e) => e.i)).toEqual(['sol', 'ngc-1976', 'mpc-433']);
    });

    it('throws a descriptive error when shard fetch fails or returns invalid schema', async () => {
      const failingFetch = vi.fn().mockResolvedValue({
        ok: false,
        status: 404,
        json: async () => ({}),
      });

      await expect(
        fetchSearchShard('layers', failingFetch as unknown as typeof fetch),
      ).rejects.toThrow(/Failed to load search shard "layers"/);

      const invalidSchemaFetch = vi.fn().mockResolvedValue({
        ok: true,
        status: 200,
        json: async () => ({ invalid: true }),
      });

      await expect(
        fetchSearchShard('layers', invalidSchemaFetch as unknown as typeof fetch),
      ).rejects.toThrow(/Invalid search index envelope/);

      const missingVersionFetch = vi.fn().mockResolvedValue({
        ok: true,
        status: 200,
        statusText: 'OK',
        json: async () => ({ d: [] }),
      });
      await expect(
        fetchSearchShard('layers', missingVersionFetch as unknown as typeof fetch),
      ).rejects.toThrow(/Unsupported schema version/);

      const wrongVersionFetch = vi.fn().mockResolvedValue(
        makeShardResponse('layers', 99),
      );
      await expect(
        fetchSearchShard('layers', wrongVersionFetch as unknown as typeof fetch),
      ).rejects.toThrow(/Unsupported schema version/);
    });

    it('loads only startup shard for startup scope and seamlessly upgrades when background shards arrive', async () => {
      clearSearchRepositoryCache();
      const mockFetch = vi.fn().mockImplementation(async (url: string) => ({
        ok: true,
        status: 200,
        statusText: 'OK',
        json: async () => ({
          v: 1,
          i: url,
          n: url,
          c: 1,
          t: '2026-10-17T00:00:00Z',
          d: url.includes('startup')
            ? [{ i: 'sol', n: 'Sol' }]
            : url.includes('stars')
              ? [{ i: 'faint-star', n: 'Faint Star' }]
              : [{ i: 'faint-planet', n: 'Faint Planet' }],
        }),
      }));

      const startupEntries = await loadSearchCorpusForFilter(
        'startup',
        mockFetch as unknown as typeof fetch,
      );
      expect(mockFetch).toHaveBeenCalledTimes(1);
      expect(mockFetch).toHaveBeenCalledWith(
        expect.stringContaining('/data/search/startup.json'),
        expect.objectContaining({ signal: expect.any(AbortSignal) }),
      );
      expect(startupEntries.map((e) => e.i)).toEqual(['sol']);

      await fetchSearchShard('stars', mockFetch as unknown as typeof fetch);
      await fetchSearchShard('planets', mockFetch as unknown as typeof fetch);

      const upgraded = getCachedCorpusForFilter('startup');
      expect(upgraded?.map((e) => e.i)).toEqual(['sol', 'faint-star', 'faint-planet']);
    });

    it('upgrades startup corpus as soon as structures shard is cached alone', async () => {
      clearSearchRepositoryCache();
      const mockFetch = vi.fn().mockImplementation(async (url: string) => ({
        ok: true,
        status: 200,
        statusText: 'OK',
        json: async () => ({
          v: 1,
          i: url,
          n: url,
          c: 1,
          t: '2026-10-17T00:00:00Z',
          d: url.includes('startup')
            ? [{ i: 'sol', n: 'Sol' }]
            : [{ i: 'crab-nebula', n: 'Crab Nebula' }],
        }),
      }));

      await loadSearchCorpusForFilter('startup', mockFetch as unknown as typeof fetch);
      await fetchSearchShard('structures', mockFetch as unknown as typeof fetch);

      const upgraded = getCachedCorpusForFilter('startup');
      expect(upgraded?.map((e) => e.i)).toEqual(['sol', 'crab-nebula']);
    });

    it('resolves cached search entries in O(1) via getCachedSearchEntryById and invalidates on cache updates', async () => {
      clearSearchRepositoryCache();
      expect(getCachedSearchEntryById('entity-stars')).toBeUndefined();

      const mockFetch = vi.fn(async (url: string) => {
        if (url.includes('stars.json')) {
          return makeShardResponse('stars') as unknown as Response;
        }
        return makeShardResponse('structures') as unknown as Response;
      });

      await fetchSearchShard('stars', mockFetch as unknown as typeof fetch);
      expect(getCachedSearchEntryById('entity-stars')?.i).toBe('entity-stars');
      expect(getCachedSearchEntryById('entity-structures')).toBeUndefined();

      await fetchSearchShard('structures', mockFetch as unknown as typeof fetch);
      expect(getCachedSearchEntryById('entity-structures')?.i).toBe('entity-structures');

      clearSearchRepositoryCache();
      expect(getCachedSearchEntryById('entity-stars')).toBeUndefined();
    });
  });

  describe('Galactic catalog prefix shards', () => {
    it('normalises queries and resolves [0-9a-z] prefix buckets when normalised length >= 2', () => {
      expect(resolveGalacticCatalogBucketForQuery('')).toBeNull();
      expect(resolveGalacticCatalogBucketForQuery('a')).toBeNull();
      expect(resolveGalacticCatalogBucketForQuery('---')).toBeNull();
      expect(resolveGalacticCatalogBucketForQuery(' a- ')).toBeNull();
      expect(resolveGalacticCatalogBucketForQuery('Sgr A*')).toBe('s');
      expect(resolveGalacticCatalogBucketForQuery('  M 42 ')).toBe('m');
      expect(resolveGalacticCatalogBucketForQuery('47 Tuc')).toBe('4');
    });

    it('fetches, validates, caches, notifies subscribers, and clears galactic-catalog prefix shards', async () => {
      const listener = vi.fn();
      const unsubscribe = subscribeSearchRepository(listener);
      const mockFetch = vi.fn(async () => ({
        ok: true,
        status: 200,
        statusText: 'OK',
        json: async () => ({
          v: 1,
          i: `search-galactic-catalog-s`,
          n: 'Galactic Structures Catalog (S)',
          c: 1,
          t: '2026-12-18T00:00:00Z',
          d: [
            {
              i: 'sagittarius-a-star',
              k: 5,
              n: 'Sagittarius A*',
              p: [0, 0, -8178],
              V: 'g',
            },
          ],
        }),
      }));

      expect(getCachedGalacticCatalogPrefixShard('s')).toBeUndefined();
      const entries = await fetchGalacticCatalogPrefixShard(
        's',
        mockFetch as unknown as typeof fetch,
      );

      expect(mockFetch).toHaveBeenCalledTimes(1);
      expect(mockFetch).toHaveBeenCalledWith(
        expect.stringContaining('/data/search/galactic-catalog.s.json'),
        expect.objectContaining({ signal: expect.any(AbortSignal) }),
      );
      expect(entries.map((e) => e.i)).toEqual(['sagittarius-a-star']);
      expect(getCachedGalacticCatalogPrefixShard('s')).toEqual(entries);
      expect(listener).toHaveBeenCalled();

      const secondRead = await fetchGalacticCatalogPrefixShard(
        's',
        mockFetch as unknown as typeof fetch,
      );
      expect(secondRead).toBe(entries);
      expect(mockFetch).toHaveBeenCalledTimes(1);

      clearSearchRepositoryCache();
      expect(getCachedGalacticCatalogPrefixShard('s')).toBeUndefined();
      unsubscribe();
    });

    it('forwards AbortSignal and rejects invalid envelope or HTTP errors for prefix shards', async () => {
      const controller = new AbortController();
      controller.abort();

      const abortedFetch = vi.fn(async (_url: string, init?: RequestInit) => {
        if (init?.signal?.aborted) {
          throw new DOMException('The user aborted a request.', 'AbortError');
        }
        return makeShardResponse('galactic-catalog.n') as unknown as Response;
      });

      await expect(
        fetchGalacticCatalogPrefixShard('n', abortedFetch as unknown as typeof fetch, controller.signal),
      ).rejects.toThrow(/aborted/);

      const httpErrorFetch = vi.fn().mockResolvedValue({
        ok: false,
        status: 404,
        json: async () => ({}),
      });
      await expect(
        fetchGalacticCatalogPrefixShard('n', httpErrorFetch as unknown as typeof fetch),
      ).rejects.toThrow(/Failed to load galactic catalog prefix shard "n"/);

      const wrongVersionFetch = vi.fn().mockResolvedValue(
        makeShardResponse('galactic-catalog.n', 99),
      );
      await expect(
        fetchGalacticCatalogPrefixShard('n', wrongVersionFetch as unknown as typeof fetch),
      ).rejects.toThrow(/Unsupported schema version/);
    });

    it('ignores stale in-flight prefix shard resolution after clearSearchRepositoryCache', async () => {
      let resolveFetch: ((value: Response) => void) | undefined;
      let notifyStarted: (() => void) | undefined;
      const started = new Promise<void>((resolve) => {
        notifyStarted = resolve;
      });
      const deferredFetch: typeof fetch = (input: string | URL | Request) => {
        const url = typeof input === 'string' ? input : input.toString();
        if (url.includes('manifest.json')) {
          return Promise.resolve(new Response(null, { status: 404 }));
        }
        return new Promise<Response>((resolve) => {
          resolveFetch = resolve;
          notifyStarted?.();
        });
      };

      const pending = fetchGalacticCatalogPrefixShard('p', deferredFetch);
      await started;
      clearSearchRepositoryCache();

      const listener = vi.fn();
      const unsubscribe = subscribeSearchRepository(listener);
      resolveFetch?.(
        new Response(
          JSON.stringify({
            v: 1,
            i: 'galactic-catalog.p',
            n: 'galactic-catalog.p',
            c: 1,
            t: '2026-12-18T00:00:00Z',
            d: [{ i: 'entity-p', n: 'Entity in p', p: [0, 0, 0] }],
          }),
          { status: 200 },
        ),
      );
      await expect(pending).rejects.toMatchObject({ name: 'AbortError' });

      expect(getCachedGalacticCatalogPrefixShard('p')).toBeUndefined();
      expect(listener).not.toHaveBeenCalled();
      unsubscribe();
    });

    it('skips populating prefix shard cache when AbortSignal aborts before resolution', async () => {
      const controller = new AbortController();
      let resolveFetch: ((value: Response) => void) | undefined;
      let notifyStarted: (() => void) | undefined;
      const started = new Promise<void>((resolve) => {
        notifyStarted = resolve;
      });
      const deferredFetch: typeof fetch = (input: string | URL | Request) => {
        const url = typeof input === 'string' ? input : input.toString();
        if (url.includes('manifest.json')) {
          return Promise.resolve(new Response(null, { status: 404 }));
        }
        return new Promise<Response>((resolve) => {
          resolveFetch = resolve;
          notifyStarted?.();
        });
      };

      const pending = fetchGalacticCatalogPrefixShard(
        'q',
        deferredFetch,
        controller.signal,
      );
      await started;
      controller.abort();

      const listener = vi.fn();
      const unsubscribe = subscribeSearchRepository(listener);
      resolveFetch?.(
        new Response(
          JSON.stringify({
            v: 1,
            i: 'galactic-catalog.q',
            n: 'galactic-catalog.q',
            c: 1,
            t: '2026-12-18T00:00:00Z',
            d: [{ i: 'entity-q', n: 'Entity in q', p: [0, 0, 0] }],
          }),
          { status: 200 },
        ),
      );
      await expect(pending).rejects.toMatchObject({ name: 'AbortError' });

      expect(getCachedGalacticCatalogPrefixShard('q')).toBeUndefined();
      expect(listener).not.toHaveBeenCalled();
      unsubscribe();
    });

    it('keeps shared prefix shard fetch alive on partial abort and aborts only when all subscribers abort', async () => {
      let resolveFirst: ((value: Response) => void) | undefined;
      let sharedSignal: AbortSignal | undefined;
      const fetchMock = vi.fn((_url: string, init?: RequestInit) => {
        sharedSignal = init?.signal ?? undefined;
        return new Promise<Response>((resolve, reject) => {
          resolveFirst = resolve;
          init?.signal?.addEventListener('abort', () => {
            reject(new DOMException('The operation was aborted.', 'AbortError'));
          });
        });
      });

      const c1 = new AbortController();
      const c2 = new AbortController();
      const p1 = fetchGalacticCatalogPrefixShard('a', fetchMock as unknown as typeof fetch, c1.signal);
      const p2 = fetchGalacticCatalogPrefixShard('a', fetchMock as unknown as typeof fetch, c2.signal);
      await vi.waitFor(() => {
        expect(fetchMock).toHaveBeenCalledTimes(1);
      });

      c1.abort();
      await expect(p1).rejects.toMatchObject({ name: 'AbortError' });
      expect(sharedSignal?.aborted).toBe(false);

      resolveFirst?.(makeShardResponse('galactic-catalog.a') as unknown as Response);
      await expect(p2).resolves.toHaveLength(1);
      expect(fetchMock).toHaveBeenCalledTimes(1);

      clearSearchRepositoryCache();
      let secondSignal: AbortSignal | undefined;
      const abortMock = vi.fn((_url: string, init?: RequestInit) => {
        secondSignal = init?.signal ?? undefined;
        return new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => {
            reject(new DOMException('The operation was aborted.', 'AbortError'));
          });
        });
      });
      const c3 = new AbortController();
      const c4 = new AbortController();
      const p3 = fetchGalacticCatalogPrefixShard('b', abortMock as unknown as typeof fetch, c3.signal);
      const p4 = fetchGalacticCatalogPrefixShard('b', abortMock as unknown as typeof fetch, c4.signal);
      await vi.waitFor(() => {
        expect(abortMock).toHaveBeenCalledTimes(1);
      });
      c3.abort();
      expect(secondSignal?.aborted).toBe(false);
      c4.abort();
      await expect(p3).rejects.toMatchObject({ name: 'AbortError' });
      await expect(p4).rejects.toMatchObject({ name: 'AbortError' });
      expect(secondSignal?.aborted).toBe(true);
    });
  });
});
