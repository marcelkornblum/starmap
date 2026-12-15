import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { DecodedGalaxyField, GalaxyRegionsCatalog } from '../types/galaxyField';
import {
  GALAXY_FIELD_CHANNELS,
  GALAXY_FIELD_MAGIC,
  GALAXY_FIELD_VERSION,
  encodeGalaxyField,
} from '../utils/galaxyFieldCodec';
import {
  clearDataManifestCache,
  seedDataManifest,
  type DataManifest,
} from './dataManifestRepository';
import {
  clearGalaxyRepositoryCache,
  getCachedGalaxyDiscField,
  getCachedGalaxyLocalCavityField,
  getCachedGalaxyRegionsCatalog,
  loadGalaxyDiscField,
  loadGalaxyLocalCavityField,
  loadGalaxyRegionsCatalog,
} from './galaxyRepository';

const makeSampleField = (fillValue = 42): DecodedGalaxyField => {
  const nx = 2;
  const ny = 2;
  const nz = 2;
  const data = new Uint8Array(nx * ny * nz * GALAXY_FIELD_CHANNELS).fill(fillValue);
  return {
    header: {
      magic: GALAXY_FIELD_MAGIC,
      version: GALAXY_FIELD_VERSION,
      channels: GALAXY_FIELD_CHANNELS,
      nx,
      ny,
      nz,
      flags: 0,
      boundsMin: [-10, -10, -2],
      boundsMax: [10, 10, 2],
      channelScales: [1, 1, 1, 1],
    },
    data,
  };
};

const makeSampleCatalog = (): GalaxyRegionsCatalog => ({
  v: 1,
  frameMeta: {
    originId: 'test-origin-01',
    galacticCenterKpc: [0, 0, 0],
    discOuterCutoffKpc: 16,
  },
  presets: {
    landing: {
      id: 'landing',
      label: 'Galactic Overview',
      targetKpc: [0, 0, 0],
      distanceKpc: 30,
      azimuthDeg: 35,
      elevationDeg: 45,
    },
    solarQuadrant: {
      id: 'solarQuadrant',
      label: 'Local Quadrant',
      targetKpc: [0, 8.2, 0],
      distanceKpc: 10,
      azimuthDeg: 10,
      elevationDeg: 30,
    },
  },
  regions: [
    {
      id: 'test-region-01',
      slug: 'test-origin',
      name: 'Test Origin',
      kind: 'origin',
      positionKpc: [0, 8.2, 0],
      galactocentricRadiusKpc: 8.2,
      heliocentricDistanceKpc: 0,
      confidence: 'confirmed',
      regime: 'empirical',
      provenance: 'Synthetic test provenance',
      summary: 'Synthetic test region record.',
    },
  ],
});

const MOCK_MANIFEST: DataManifest = {
  v: 1,
  generatedAt: '2026-01-01T00:00:00.000Z',
  files: {
    'galaxy/disc-density.bin': 'galaxy/disc-density.abc12345.bin',
    'galaxy/local-cavity-density.bin': 'galaxy/local-cavity-density.def67890.bin',
    'galaxy/regions.json': 'galaxy/regions.11223344.json',
  },
};

const binaryResponse = (buffer: ArrayBuffer, ok = true, status = 200, statusText = 'OK'): Response =>
  ({
    ok,
    status,
    statusText,
    arrayBuffer: async () => buffer,
  }) as unknown as Response;

const jsonResponse = (payload: unknown, ok = true, status = 200, statusText = 'OK'): Response =>
  ({
    ok,
    status,
    statusText,
    json: async () => payload,
  }) as unknown as Response;

describe('galaxyRepository', () => {
  beforeEach(() => {
    clearGalaxyRepositoryCache();
    clearDataManifestCache();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  describe('manifest URL resolution, decoding, and caching', () => {
    it('resolves hashed URLs from manifest and decodes disc field, local cavity field, and regions catalogue', async () => {
      const discField = makeSampleField(17);
      const cavityField = makeSampleField(99);
      const catalog = makeSampleCatalog();
      const discBuffer = encodeGalaxyField(discField);
      const cavityBuffer = encodeGalaxyField(cavityField);

      seedDataManifest(MOCK_MANIFEST);

      const fetchMock = vi.fn(async (url: string) => {
        if (url === '/data/galaxy/disc-density.abc12345.bin') {
          return binaryResponse(discBuffer);
        }
        if (url === '/data/galaxy/local-cavity-density.def67890.bin') {
          return binaryResponse(cavityBuffer);
        }
        if (url === '/data/galaxy/regions.11223344.json') {
          return jsonResponse(catalog);
        }
        return jsonResponse({}, false, 404, 'Not Found');
      });
      vi.stubGlobal('fetch', fetchMock);

      expect(getCachedGalaxyDiscField()).toBeNull();
      expect(getCachedGalaxyLocalCavityField()).toBeNull();
      expect(getCachedGalaxyRegionsCatalog()).toBeNull();

      const loadedDisc = await loadGalaxyDiscField();
      const loadedCavity = await loadGalaxyLocalCavityField();
      const loadedCatalog = await loadGalaxyRegionsCatalog();

      expect(loadedDisc).toEqual(discField);
      expect(loadedCavity).toEqual(cavityField);
      expect(loadedCatalog).toEqual(catalog);

      expect(getCachedGalaxyDiscField()).toBe(loadedDisc);
      expect(getCachedGalaxyLocalCavityField()).toBe(loadedCavity);
      expect(getCachedGalaxyRegionsCatalog()).toBe(loadedCatalog);

      // Second calls hit module-level cache without issuing extra fetches
      expect(await loadGalaxyDiscField()).toBe(loadedDisc);
      expect(await loadGalaxyLocalCavityField()).toBe(loadedCavity);
      expect(await loadGalaxyRegionsCatalog()).toBe(loadedCatalog);
      expect(fetchMock).toHaveBeenCalledTimes(3);
    });

    it('falls back to unhashed paths when manifest.json returns 404', async () => {
      const discField = makeSampleField(11);
      const discBuffer = encodeGalaxyField(discField);

      const fetchMock = vi.fn(async (url: string) => {
        if (url === '/data/manifest.json') {
          return jsonResponse({}, false, 404, 'Not Found');
        }
        if (url === '/data/galaxy/disc-density.bin') {
          return binaryResponse(discBuffer);
        }
        return jsonResponse({}, false, 404, 'Not Found');
      });
      vi.stubGlobal('fetch', fetchMock);

      const loaded = await loadGalaxyDiscField();
      expect(loaded).toEqual(discField);
      expect(fetchMock).toHaveBeenCalledWith('/data/galaxy/disc-density.bin', expect.anything());
    });

    it('clears all cached resources and in-flight entries via clearGalaxyRepositoryCache', async () => {
      seedDataManifest(MOCK_MANIFEST);
      const discBuffer = encodeGalaxyField(makeSampleField(5));
      const cavityBuffer = encodeGalaxyField(makeSampleField(6));
      const catalog = makeSampleCatalog();

      const fetchMock = vi.fn(async (url: string) => {
        if (url.includes('disc-density')) return binaryResponse(discBuffer);
        if (url.includes('local-cavity-density')) return binaryResponse(cavityBuffer);
        return jsonResponse(catalog);
      });
      vi.stubGlobal('fetch', fetchMock);

      await loadGalaxyDiscField();
      await loadGalaxyLocalCavityField();
      await loadGalaxyRegionsCatalog();

      expect(getCachedGalaxyDiscField()).not.toBeNull();
      expect(getCachedGalaxyLocalCavityField()).not.toBeNull();
      expect(getCachedGalaxyRegionsCatalog()).not.toBeNull();

      clearGalaxyRepositoryCache();

      expect(getCachedGalaxyDiscField()).toBeNull();
      expect(getCachedGalaxyLocalCavityField()).toBeNull();
      expect(getCachedGalaxyRegionsCatalog()).toBeNull();

      await loadGalaxyDiscField();
      expect(fetchMock).toHaveBeenCalledTimes(4);
    });

    it('prevents a pre-clear in-flight fetch from populating cache after clearGalaxyRepositoryCache', async () => {
      seedDataManifest(MOCK_MANIFEST);
      const staleField = makeSampleField(1);
      const freshField = makeSampleField(2);
      let resolveFirst!: (r: Response) => void;
      let callCount = 0;

      const fetchMock = vi.fn(() => {
        callCount++;
        if (callCount === 1) {
          return new Promise<Response>((resolve) => {
            resolveFirst = resolve;
          });
        }
        return Promise.resolve(binaryResponse(encodeGalaxyField(freshField)));
      });
      vi.stubGlobal('fetch', fetchMock);

      const firstPromise = loadGalaxyDiscField();
      await Promise.resolve();

      clearGalaxyRepositoryCache();
      resolveFirst(binaryResponse(encodeGalaxyField(staleField)));
      await expect(firstPromise).rejects.toMatchObject({ name: 'AbortError' });

      expect(getCachedGalaxyDiscField()).toBeNull();
      await expect(loadGalaxyDiscField()).resolves.toEqual(freshField);
      expect(fetchMock).toHaveBeenCalledTimes(2);
    });

    it('supports optional fetchImpl injection for disc field, local cavity field, and regions catalogue', async () => {
      const discField = makeSampleField(64);
      const cavityField = makeSampleField(65);
      const catalog: GalaxyRegionsCatalog = {
        ...makeSampleCatalog(),
        regions: [
          {
            ...makeSampleCatalog().regions[0],
            diveTargetRoute: '/system/test-origin',
            hulls: [
              {
                id: 'test-hull-01',
                positionKpc: [0, 8.2, 0],
                semiAxesKpc: [0.5, 0.4, 0.2],
                yawDeg: 15,
                renderHull: true,
              },
            ],
          },
        ],
      };
      const discBuffer = encodeGalaxyField(discField);
      const cavityBuffer = encodeGalaxyField(cavityField);

      const globalFetch = vi.fn(() => Promise.reject(new Error('Global fetch should not be called')));
      vi.stubGlobal('fetch', globalFetch);

      const customFetch = vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url === '/data/galaxy/disc-density.bin') return binaryResponse(discBuffer);
        if (url === '/data/galaxy/local-cavity-density.bin') return binaryResponse(cavityBuffer);
        if (url === '/data/galaxy/regions.json') return jsonResponse(catalog);
        return jsonResponse({}, false, 404, 'Not Found');
      }) as unknown as typeof fetch;

      await expect(loadGalaxyDiscField(undefined, customFetch)).resolves.toEqual(discField);
      await expect(loadGalaxyLocalCavityField(undefined, customFetch)).resolves.toEqual(cavityField);
      await expect(loadGalaxyRegionsCatalog(undefined, customFetch)).resolves.toEqual(catalog);
      expect(globalFetch).not.toHaveBeenCalled();
      expect(customFetch).toHaveBeenCalledTimes(3);
    });
  });

  describe('concurrent in-flight deduplication', () => {
    it('deduplicates parallel requests for each galaxy resource', async () => {
      seedDataManifest(MOCK_MANIFEST);
      const discBuffer = encodeGalaxyField(makeSampleField(21));
      const cavityBuffer = encodeGalaxyField(makeSampleField(22));
      const catalog = makeSampleCatalog();

      let resolveDisc!: (r: Response) => void;
      let resolveCavity!: (r: Response) => void;
      let resolveCatalog!: (r: Response) => void;

      const fetchMock = vi.fn((url: string) => {
        if (url.includes('disc-density')) {
          return new Promise<Response>((resolve) => {
            resolveDisc = resolve;
          });
        }
        if (url.includes('local-cavity-density')) {
          return new Promise<Response>((resolve) => {
            resolveCavity = resolve;
          });
        }
        return new Promise<Response>((resolve) => {
          resolveCatalog = resolve;
        });
      });
      vi.stubGlobal('fetch', fetchMock);

      const discP1 = loadGalaxyDiscField();
      const discP2 = loadGalaxyDiscField();
      const cavityP1 = loadGalaxyLocalCavityField();
      const cavityP2 = loadGalaxyLocalCavityField();
      const catP1 = loadGalaxyRegionsCatalog();
      const catP2 = loadGalaxyRegionsCatalog();

      // Allow manifest resolution microtasks to flush
      await Promise.resolve();
      expect(fetchMock).toHaveBeenCalledTimes(3);

      resolveDisc(binaryResponse(discBuffer));
      resolveCavity(binaryResponse(cavityBuffer));
      resolveCatalog(jsonResponse(catalog));

      const [d1, d2, c1, c2, r1, r2] = await Promise.all([
        discP1,
        discP2,
        cavityP1,
        cavityP2,
        catP1,
        catP2,
      ]);

      expect(d1).toBe(d2);
      expect(c1).toBe(c2);
      expect(r1).toBe(r2);
      expect(fetchMock).toHaveBeenCalledTimes(3);
    });
  });

  describe('AbortSignal handling and isolation', () => {
    it('rejects immediately when passed a pre-aborted signal without calling fetch', async () => {
      seedDataManifest(MOCK_MANIFEST);
      const fetchMock = vi.fn();
      vi.stubGlobal('fetch', fetchMock);

      const controller = new AbortController();
      controller.abort();

      await expect(loadGalaxyDiscField(controller.signal)).rejects.toMatchObject({
        name: 'AbortError',
      });
      await expect(loadGalaxyLocalCavityField(controller.signal)).rejects.toMatchObject({
        name: 'AbortError',
      });
      await expect(loadGalaxyRegionsCatalog(controller.signal)).rejects.toMatchObject({
        name: 'AbortError',
      });
      expect(fetchMock).not.toHaveBeenCalled();
    });

    it('rejects immediately on pre-aborted signal even when caches are already warm', async () => {
      seedDataManifest(MOCK_MANIFEST);
      const discBuffer = encodeGalaxyField(makeSampleField(13));
      const cavityBuffer = encodeGalaxyField(makeSampleField(14));
      const catalog = makeSampleCatalog();

      const fetchMock = vi.fn(async (url: string) => {
        if (url.includes('disc-density')) return binaryResponse(discBuffer);
        if (url.includes('local-cavity-density')) return binaryResponse(cavityBuffer);
        return jsonResponse(catalog);
      });
      vi.stubGlobal('fetch', fetchMock);

      await loadGalaxyDiscField();
      await loadGalaxyLocalCavityField();
      await loadGalaxyRegionsCatalog();

      const controller = new AbortController();
      controller.abort();

      await expect(loadGalaxyDiscField(controller.signal)).rejects.toMatchObject({
        name: 'AbortError',
      });
      await expect(loadGalaxyLocalCavityField(controller.signal)).rejects.toMatchObject({
        name: 'AbortError',
      });
      await expect(loadGalaxyRegionsCatalog(controller.signal)).rejects.toMatchObject({
        name: 'AbortError',
      });
      expect(fetchMock).toHaveBeenCalledTimes(3);
    });

    it('aborts all in-flight request signals cleanly when clearGalaxyRepositoryCache is called', async () => {
      seedDataManifest(MOCK_MANIFEST);
      const capturedSignals: AbortSignal[] = [];
      let resolveIgnoredFetch!: (r: Response) => void;

      const fetchMock = vi.fn((url: string, init?: RequestInit) => {
        if (init?.signal) {
          capturedSignals.push(init.signal);
        }
        if (url.includes('local-cavity-density')) {
          return new Promise<Response>((resolve) => {
            resolveIgnoredFetch = resolve;
          });
        }
        return new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => {
            reject(new DOMException('The operation was aborted.', 'AbortError'));
          });
        });
      });
      vi.stubGlobal('fetch', fetchMock);

      const discPromise = loadGalaxyDiscField();
      const cavityPromise = loadGalaxyLocalCavityField();
      const catalogPromise = loadGalaxyRegionsCatalog();

      await Promise.resolve();
      expect(capturedSignals).toHaveLength(3);
      expect(capturedSignals.every((s) => !s.aborted)).toBe(true);

      clearGalaxyRepositoryCache();

      expect(capturedSignals.every((s) => s.aborted)).toBe(true);
      await expect(discPromise).rejects.toMatchObject({ name: 'AbortError' });
      await expect(catalogPromise).rejects.toMatchObject({ name: 'AbortError' });

      // Even if a fetch ignores abort and resolves later, post-await guard rejects before decoding/caching
      resolveIgnoredFetch(binaryResponse(encodeGalaxyField(makeSampleField(55))));
      await expect(cavityPromise).rejects.toMatchObject({ name: 'AbortError' });
      expect(getCachedGalaxyLocalCavityField()).toBeNull();
    });

    it('isolates an aborted caller from a concurrent live caller without poisoning or leaking in-flight state', async () => {
      seedDataManifest(MOCK_MANIFEST);
      const discField = makeSampleField(33);
      const discBuffer = encodeGalaxyField(discField);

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
      const promiseA = loadGalaxyDiscField(controllerA.signal);
      const promiseB = loadGalaxyDiscField();

      await Promise.resolve();
      expect(fetchMock).toHaveBeenCalledTimes(1);

      // Abort caller A while caller B is still awaiting
      controllerA.abort();
      await expect(promiseA).rejects.toMatchObject({ name: 'AbortError' });

      // Underlying fetch was not aborted because caller B is still live
      resolveFetch(binaryResponse(discBuffer));
      await expect(promiseB).resolves.toEqual(discField);
      expect(getCachedGalaxyDiscField()).toEqual(discField);
    });

    it('isolates a late aborted caller when first caller has no signal', async () => {
      seedDataManifest(MOCK_MANIFEST);
      const catalog = makeSampleCatalog();

      let resolveFetch!: (r: Response) => void;
      const fetchMock = vi.fn(
        () =>
          new Promise<Response>((resolve) => {
            resolveFetch = resolve;
          }),
      );
      vi.stubGlobal('fetch', fetchMock);

      const controllerB = new AbortController();
      const promiseA = loadGalaxyRegionsCatalog();
      const promiseB = loadGalaxyRegionsCatalog(controllerB.signal);

      await Promise.resolve();
      controllerB.abort();

      await expect(promiseB).rejects.toMatchObject({ name: 'AbortError' });

      resolveFetch(jsonResponse(catalog));
      await expect(promiseA).resolves.toEqual(catalog);
    });

    it('aborts the underlying request when the sole caller aborts and allows clean retry afterwards', async () => {
      seedDataManifest(MOCK_MANIFEST);
      const cavityField = makeSampleField(77);
      const cavityBuffer = encodeGalaxyField(cavityField);
      let attempt = 0;

      const fetchMock = vi.fn((_url: string, init?: RequestInit) => {
        attempt++;
        if (attempt === 1) {
          return new Promise<Response>((_resolve, reject) => {
            init?.signal?.addEventListener('abort', () => {
              reject(new DOMException('The operation was aborted.', 'AbortError'));
            });
          });
        }
        return Promise.resolve(binaryResponse(cavityBuffer));
      });
      vi.stubGlobal('fetch', fetchMock);

      const controller = new AbortController();
      const firstPromise = loadGalaxyLocalCavityField(controller.signal);
      await Promise.resolve();
      controller.abort();

      await expect(firstPromise).rejects.toMatchObject({ name: 'AbortError' });
      expect(getCachedGalaxyLocalCavityField()).toBeNull();

      const retried = await loadGalaxyLocalCavityField();
      expect(retried).toEqual(cavityField);
      expect(fetchMock).toHaveBeenCalledTimes(2);
    });
  });

  describe('error propagation and recovery', () => {
    it('propagates HTTP error status and retries cleanly on subsequent call', async () => {
      seedDataManifest(MOCK_MANIFEST);
      const discField = makeSampleField(12);
      const discBuffer = encodeGalaxyField(discField);

      const fetchMock = vi
        .fn()
        .mockResolvedValueOnce(binaryResponse(new ArrayBuffer(0), false, 404, 'Not Found'))
        .mockResolvedValueOnce(binaryResponse(discBuffer));
      vi.stubGlobal('fetch', fetchMock);

      await expect(loadGalaxyDiscField()).rejects.toThrow(/404/);
      expect(getCachedGalaxyDiscField()).toBeNull();

      await expect(loadGalaxyDiscField()).resolves.toEqual(discField);
      expect(fetchMock).toHaveBeenCalledTimes(2);
    });

    it('propagates network errors without caching failure', async () => {
      seedDataManifest(MOCK_MANIFEST);
      const catalog = makeSampleCatalog();

      const fetchMock = vi
        .fn()
        .mockRejectedValueOnce(new Error('Network offline'))
        .mockResolvedValueOnce(jsonResponse(catalog));
      vi.stubGlobal('fetch', fetchMock);

      await expect(loadGalaxyRegionsCatalog()).rejects.toThrow(/Network offline/);
      expect(getCachedGalaxyRegionsCatalog()).toBeNull();

      await expect(loadGalaxyRegionsCatalog()).resolves.toEqual(catalog);
    });

    it('propagates corrupt binary decode errors without caching failure', async () => {
      seedDataManifest(MOCK_MANIFEST);
      const cavityField = makeSampleField(88);
      const validBuffer = encodeGalaxyField(cavityField);
      const corruptBuffer = new ArrayBuffer(16);

      const fetchMock = vi
        .fn()
        .mockResolvedValueOnce(binaryResponse(corruptBuffer))
        .mockResolvedValueOnce(binaryResponse(validBuffer));
      vi.stubGlobal('fetch', fetchMock);

      await expect(loadGalaxyLocalCavityField()).rejects.toThrow(/Invalid galaxy field buffer/);
      expect(getCachedGalaxyLocalCavityField()).toBeNull();

      await expect(loadGalaxyLocalCavityField()).resolves.toEqual(cavityField);
    });

    it.each([
      { label: 'non-object payload', payload: ['not-an-object'], pattern: /expected object/i },
      { label: 'mismatched schema version', payload: { ...makeSampleCatalog(), v: 2 }, pattern: /schema version/i },
      { label: 'missing schema version', payload: { frameMeta: makeSampleCatalog().frameMeta, presets: makeSampleCatalog().presets, regions: [] }, pattern: /schema version/i },
      { label: 'missing frameMeta', payload: { v: 1, presets: makeSampleCatalog().presets, regions: [] }, pattern: /frameMeta/i },
      { label: 'missing presets', payload: { v: 1, frameMeta: makeSampleCatalog().frameMeta, regions: [] }, pattern: /presets/i },
      { label: 'missing required camera preset', payload: { v: 1, frameMeta: makeSampleCatalog().frameMeta, presets: { landing: makeSampleCatalog().presets.landing }, regions: [] }, pattern: /solarQuadrant/ },
      { label: 'missing regions array', payload: { v: 1, frameMeta: makeSampleCatalog().frameMeta, presets: makeSampleCatalog().presets }, pattern: /regions/i },
      { label: 'empty frameMeta.originId', payload: { ...makeSampleCatalog(), frameMeta: { ...makeSampleCatalog().frameMeta, originId: '' } }, pattern: /originId/i },
      { label: 'non-finite frameMeta.galacticCenterKpc', payload: { ...makeSampleCatalog(), frameMeta: { ...makeSampleCatalog().frameMeta, galacticCenterKpc: [0, null, 0] } }, pattern: /galacticCenterKpc/i },
      { label: 'non-positive frameMeta.discOuterCutoffKpc', payload: { ...makeSampleCatalog(), frameMeta: { ...makeSampleCatalog().frameMeta, discOuterCutoffKpc: 0 } }, pattern: /discOuterCutoffKpc/i },
      { label: 'mismatched preset id', payload: { ...makeSampleCatalog(), presets: { ...makeSampleCatalog().presets, landing: { ...makeSampleCatalog().presets.landing, id: 'solarQuadrant' } } }, pattern: /landing/i },
      { label: 'non-positive preset distanceKpc', payload: { ...makeSampleCatalog(), presets: { ...makeSampleCatalog().presets, solarQuadrant: { ...makeSampleCatalog().presets.solarQuadrant, distanceKpc: -2 } } }, pattern: /distanceKpc/i },
      { label: 'non-finite preset elevationDeg', payload: { ...makeSampleCatalog(), presets: { ...makeSampleCatalog().presets, landing: { ...makeSampleCatalog().presets.landing, elevationDeg: null } } }, pattern: /elevationDeg/i },
      { label: 'invalid region kind', payload: { ...makeSampleCatalog(), regions: [{ ...makeSampleCatalog().regions[0], kind: 'nebula' }] }, pattern: /kind/i },
      { label: 'invalid region confidence', payload: { ...makeSampleCatalog(), regions: [{ ...makeSampleCatalog().regions[0], confidence: 'guess' }] }, pattern: /confidence/i },
      { label: 'invalid region regime', payload: { ...makeSampleCatalog(), regions: [{ ...makeSampleCatalog().regions[0], regime: 'optical' }] }, pattern: /regime/i },
      { label: 'non-finite region positionKpc', payload: { ...makeSampleCatalog(), regions: [{ ...makeSampleCatalog().regions[0], positionKpc: [0, 1] }] }, pattern: /positionKpc/i },
      { label: 'negative region galactocentricRadiusKpc', payload: { ...makeSampleCatalog(), regions: [{ ...makeSampleCatalog().regions[0], galactocentricRadiusKpc: -1 }] }, pattern: /galactocentricRadiusKpc/i },
      { label: 'non-string region diveTargetRoute', payload: { ...makeSampleCatalog(), regions: [{ ...makeSampleCatalog().regions[0], diveTargetRoute: 42 }] }, pattern: /diveTargetRoute/i },
      { label: 'malformed region hulls non-array', payload: { ...makeSampleCatalog(), regions: [{ ...makeSampleCatalog().regions[0], hulls: {} }] }, pattern: /hulls/i },
      { label: 'malformed hull semiAxesKpc', payload: { ...makeSampleCatalog(), regions: [{ ...makeSampleCatalog().regions[0], hulls: [{ id: 'h-1', positionKpc: [0, 0, 0], semiAxesKpc: [1, 0, 1], yawDeg: 0, renderHull: true }] }] }, pattern: /semiAxesKpc/i },
      { label: 'malformed hull renderHull', payload: { ...makeSampleCatalog(), regions: [{ ...makeSampleCatalog().regions[0], hulls: [{ id: 'h-1', positionKpc: [0, 0, 0], semiAxesKpc: [1, 1, 1], yawDeg: 0, renderHull: 'yes' }] }] }, pattern: /renderHull/i },
    ])('rejects invalid regions.json schema ($label) without caching failure', async ({ payload, pattern }) => {
      seedDataManifest(MOCK_MANIFEST);
      const validCatalog = makeSampleCatalog();

      const fetchMock = vi
        .fn()
        .mockResolvedValueOnce(jsonResponse(payload))
        .mockResolvedValueOnce(jsonResponse(validCatalog));
      vi.stubGlobal('fetch', fetchMock);

      await expect(loadGalaxyRegionsCatalog()).rejects.toThrow(pattern);
      expect(getCachedGalaxyRegionsCatalog()).toBeNull();

      await expect(loadGalaxyRegionsCatalog()).resolves.toEqual(validCatalog);
    });
  });
});
