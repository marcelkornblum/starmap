import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { IsmStructuresOverlay } from '../types/ismOverlay';
import {
  clearDataManifestCache,
  seedDataManifest,
  type DataManifest,
} from './dataManifestRepository';
import {
  clearIsmOverlayRepositoryCache,
  getCachedIsmStructuresOverlay,
  loadIsmStructuresOverlay,
} from './ismOverlayRepository';

const makeSampleOverlay = (idSuffix = '01'): IsmStructuresOverlay => ({
  v: 1,
  structures: [
    {
      id: `synthetic-bubble-${idSuffix}`,
      slug: `synthetic-bubble-${idSuffix}`,
      name: 'Synthetic Cavity',
      kind: 'bubble',
      type: 'InterstellarMedium',
      positionPc: [10, 20, 30],
      radiusPc: 150,
      semiAxesPc: [150, 150, 150],
      yawDeg: 0,
      confidence: 'confirmed',
    },
    {
      id: `synthetic-cloud-${idSuffix}`,
      slug: `synthetic-cloud-${idSuffix}`,
      name: 'Synthetic Cloud',
      kind: 'cloud',
      type: 'InterstellarMedium',
      positionPc: [-4, 5, -6],
      radiusPc: 4.5,
      semiAxesPc: [4.5, 4.5, 4.5],
      yawDeg: 15,
      confidence: 'confirmed',
    },
  ],
});

const MOCK_MANIFEST: DataManifest = {
  v: 1,
  generatedAt: '2026-01-01T00:00:00.000Z',
  files: {
    'overlays/ism-structures.json': 'overlays/ism-structures.abcd1234.json',
  },
};

const jsonResponse = (payload: unknown, ok = true, status = 200, statusText = 'OK'): Response =>
  ({
    ok,
    status,
    statusText,
    json: async () => payload,
  }) as unknown as Response;

describe('ismOverlayRepository', () => {
  beforeEach(() => {
    clearIsmOverlayRepositoryCache();
    clearDataManifestCache();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  describe('manifest URL resolution, validation, and caching', () => {
    it('resolves hashed URL from manifest, validates payload, and caches result', async () => {
      const overlay = makeSampleOverlay();
      seedDataManifest(MOCK_MANIFEST);

      const fetchMock = vi.fn(async (url: string) => {
        if (url === '/data/overlays/ism-structures.abcd1234.json') {
          return jsonResponse(overlay);
        }
        return jsonResponse({}, false, 404, 'Not Found');
      });
      vi.stubGlobal('fetch', fetchMock);

      expect(getCachedIsmStructuresOverlay()).toBeNull();

      const loaded = await loadIsmStructuresOverlay();
      expect(loaded).toEqual(overlay);
      expect(getCachedIsmStructuresOverlay()).toBe(loaded);

      // Second call hits module-level cache without issuing extra fetches
      expect(await loadIsmStructuresOverlay()).toBe(loaded);
      expect(fetchMock).toHaveBeenCalledTimes(1);
    });

    it('supports optional fetchImpl injection', async () => {
      const overlay = makeSampleOverlay('custom');
      const globalFetch = vi.fn(() => Promise.reject(new Error('Global fetch should not be called')));
      vi.stubGlobal('fetch', globalFetch);

      const customFetch = vi.fn(async (input: RequestInfo | URL) => {
        if (String(input) === '/data/overlays/ism-structures.json') {
          return jsonResponse(overlay);
        }
        return jsonResponse({}, false, 404, 'Not Found');
      }) as unknown as typeof fetch;

      await expect(loadIsmStructuresOverlay({ fetchImpl: customFetch })).resolves.toEqual(overlay);
      expect(globalFetch).not.toHaveBeenCalled();
      expect(customFetch).toHaveBeenCalledTimes(1);
    });
  });

  describe('concurrent in-flight deduplication', () => {
    it('deduplicates parallel requests into a single fetch', async () => {
      seedDataManifest(MOCK_MANIFEST);
      const overlay = makeSampleOverlay('dedup');

      let resolveFetch!: (r: Response) => void;
      const fetchMock = vi.fn(
        () =>
          new Promise<Response>((resolve) => {
            resolveFetch = resolve;
          }),
      );
      vi.stubGlobal('fetch', fetchMock);

      const p1 = loadIsmStructuresOverlay();
      const p2 = loadIsmStructuresOverlay();

      await Promise.resolve();
      expect(fetchMock).toHaveBeenCalledTimes(1);

      resolveFetch(jsonResponse(overlay));
      const [r1, r2] = await Promise.all([p1, p2]);

      expect(r1).toBe(r2);
      expect(r1).toEqual(overlay);
      expect(fetchMock).toHaveBeenCalledTimes(1);
    });
  });

  describe('AbortSignal handling and isolation', () => {
    it('rejects immediately on pre-aborted signal even when cache is warm', async () => {
      seedDataManifest(MOCK_MANIFEST);
      const overlay = makeSampleOverlay('warm');
      const fetchMock = vi.fn(async () => jsonResponse(overlay));
      vi.stubGlobal('fetch', fetchMock);

      await loadIsmStructuresOverlay();

      const controller = new AbortController();
      controller.abort();

      await expect(loadIsmStructuresOverlay({ signal: controller.signal })).rejects.toMatchObject({
        name: 'AbortError',
      });
      expect(fetchMock).toHaveBeenCalledTimes(1);
    });

    it('isolates an aborted caller from a concurrent live caller', async () => {
      seedDataManifest(MOCK_MANIFEST);
      const overlay = makeSampleOverlay('isolated');

      let resolveFetch!: (r: Response) => void;
      const fetchMock = vi.fn(
        (_url: string, init?: RequestInit) =>
          new Promise<Response>((resolve, reject) => {
            resolveFetch = resolve;
            init?.signal?.addEventListener('abort', () => {
              reject(new DOMException('The operation was aborted.', 'AbortError'));
            });
          }),
      );
      vi.stubGlobal('fetch', fetchMock);

      const controllerA = new AbortController();
      const promiseA = loadIsmStructuresOverlay({ signal: controllerA.signal });
      const promiseB = loadIsmStructuresOverlay();

      await Promise.resolve();
      expect(fetchMock).toHaveBeenCalledTimes(1);

      controllerA.abort();
      await expect(promiseA).rejects.toMatchObject({ name: 'AbortError' });

      resolveFetch(jsonResponse(overlay));
      await expect(promiseB).resolves.toEqual(overlay);
      expect(getCachedIsmStructuresOverlay()).toEqual(overlay);
    });

    it('aborts the underlying request when the sole caller aborts and allows clean retry afterwards', async () => {
      seedDataManifest(MOCK_MANIFEST);
      const overlay = makeSampleOverlay('retry');
      let attempt = 0;

      const fetchMock = vi.fn((_url: string, init?: RequestInit) => {
        attempt += 1;
        if (attempt === 1) {
          return new Promise<Response>((_resolve, reject) => {
            init?.signal?.addEventListener('abort', () => {
              reject(new DOMException('The operation was aborted.', 'AbortError'));
            });
          });
        }
        return Promise.resolve(jsonResponse(overlay));
      });
      vi.stubGlobal('fetch', fetchMock);

      const controller = new AbortController();
      const firstPromise = loadIsmStructuresOverlay({ signal: controller.signal });
      await Promise.resolve();
      controller.abort();

      await expect(firstPromise).rejects.toMatchObject({ name: 'AbortError' });
      expect(getCachedIsmStructuresOverlay()).toBeNull();

      await expect(loadIsmStructuresOverlay()).resolves.toEqual(overlay);
      expect(fetchMock).toHaveBeenCalledTimes(2);
    });

    it('aborts in-flight requests and prevents stale completion from populating cache on clearIsmOverlayRepositoryCache', async () => {
      seedDataManifest(MOCK_MANIFEST);
      const staleOverlay = makeSampleOverlay('stale');
      const freshOverlay = makeSampleOverlay('fresh');
      const capturedSignals: AbortSignal[] = [];
      let resolveFirst!: (r: Response) => void;
      let callCount = 0;

      const fetchMock = vi.fn((_url: string, init?: RequestInit) => {
        callCount += 1;
        if (init?.signal) capturedSignals.push(init.signal);
        if (callCount === 1) {
          return new Promise<Response>((resolve) => {
            resolveFirst = resolve;
          });
        }
        return Promise.resolve(jsonResponse(freshOverlay));
      });
      vi.stubGlobal('fetch', fetchMock);

      const firstPromise = loadIsmStructuresOverlay();
      await Promise.resolve();

      expect(capturedSignals).toHaveLength(1);
      expect(capturedSignals[0]!.aborted).toBe(false);

      clearIsmOverlayRepositoryCache();
      expect(capturedSignals[0]!.aborted).toBe(true);

      resolveFirst(jsonResponse(staleOverlay));
      await expect(firstPromise).rejects.toMatchObject({ name: 'AbortError' });
      expect(getCachedIsmStructuresOverlay()).toBeNull();

      await expect(loadIsmStructuresOverlay()).resolves.toEqual(freshOverlay);
      expect(fetchMock).toHaveBeenCalledTimes(2);
    });
  });

  describe('error propagation and payload validation', () => {
    it('propagates HTTP error status without caching failure', async () => {
      seedDataManifest(MOCK_MANIFEST);
      const validOverlay = makeSampleOverlay('http-retry');

      const fetchMock = vi
        .fn()
        .mockResolvedValueOnce(jsonResponse({}, false, 503, 'Service Unavailable'))
        .mockResolvedValueOnce(jsonResponse(validOverlay));
      vi.stubGlobal('fetch', fetchMock);

      await expect(loadIsmStructuresOverlay()).rejects.toThrow(/503/);
      expect(getCachedIsmStructuresOverlay()).toBeNull();

      await expect(loadIsmStructuresOverlay()).resolves.toEqual(validOverlay);
      expect(fetchMock).toHaveBeenCalledTimes(2);
    });

    it.each([
      { label: 'non-object payload', payload: ['not-an-object'] },
      { label: 'mismatched schema version', payload: { v: 2, structures: [] } },
      { label: 'missing structures array', payload: { v: 1 } },
      {
        label: 'invalid record kind',
        payload: {
          v: 1,
          structures: [
            {
              ...makeSampleOverlay().structures[0],
              kind: 'nebula',
            },
          ],
        },
      },
      {
        label: 'non-positive semiAxesPc',
        payload: {
          v: 1,
          structures: [
            {
              ...makeSampleOverlay().structures[0],
              semiAxesPc: [10, 0, 10],
            },
          ],
        },
      },
    ])('rejects invalid payload ($label) without caching failure', async ({ payload }) => {
      seedDataManifest(MOCK_MANIFEST);
      const validOverlay = makeSampleOverlay('recover');

      const fetchMock = vi
        .fn()
        .mockResolvedValueOnce(jsonResponse(payload))
        .mockResolvedValueOnce(jsonResponse(validOverlay));
      vi.stubGlobal('fetch', fetchMock);

      await expect(loadIsmStructuresOverlay()).rejects.toThrow(/Invalid ISM structures overlay/i);
      expect(getCachedIsmStructuresOverlay()).toBeNull();

      await expect(loadIsmStructuresOverlay()).resolves.toEqual(validOverlay);
    });
  });
});
