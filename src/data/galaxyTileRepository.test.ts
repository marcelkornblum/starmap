import { beforeEach, describe, expect, it, vi } from 'vitest';
import { GALAXY_CONFIDENCE_CONFIRMED } from '../config/galacticConstants';
import {
  clearDataManifestCache,
  seedDataManifest,
} from './dataManifestRepository';
import {
  clearGalaxyTileRepositoryCache,
  DEFAULT_GALAXY_TILE_CACHE_LIMIT,
  fetchGalaxyShardsIndex,
  fetchGalaxyTile,
  GALAXY_SHARDS_INDEX_LOGICAL_PATH,
  getCachedGalaxyShardsIndex,
  getCachedGalaxyTile,
  getGalaxyTileCacheCapacity,
  prefetchGalaxyTiles,
  seedGalaxyShardsIndex,
  seedGalaxyTile,
  setGalaxyTileCacheCapacity,
} from './galaxyTileRepository';
import {
  GALAXY_SOURCE_BIT_MIVILLE_2017_CO,
} from '../utils/galaxyFieldCodec';
import {
  encodeGalaxyTile,
  GalaxyHullKindCode,
  type GalaxyTileEncodeInput,
  type GalaxyTilePayload,
} from '../utils/galaxyTileCodec';
import {
  GALAXY_SHARDS_INDEX_VERSION,
  type GalaxyShardsIndexManifest,
} from '../types/galaxyShards';

function makeTileBytes(entityId: string): Uint8Array {
  const input: GalaxyTileEncodeInput = {
    lod: 1,
    flags: 0,
    sourceDigestBitmask: GALAXY_SOURCE_BIT_MIVILLE_2017_CO,
    meshes: [
      {
        entityId,
        name: `Cloud ${entityId}`,
        kindCode: GalaxyHullKindCode.MolecularCloud,
        confidenceCode: GALAXY_CONFIDENCE_CONFIRMED,
        reticleType: 'ism',
        isLandmark: false,
        isRenderEligible: true,
        characteristicRadiusPc: 45,
        center: [1200, -400, 50],
        positions: new Float32Array([0, 0, 0, 100, 0, 0, 0, 100, 0]),
        normals: new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1]),
        indices: new Uint32Array([0, 1, 2]),
      },
    ],
    ellipsoids: [
      {
        entityId: `${entityId}-ell`,
        name: `Ellipsoid ${entityId}`,
        kindCode: GalaxyHullKindCode.HiiRegion,
        confidenceCode: GALAXY_CONFIDENCE_CONFIRMED,
        reticleType: 'nebula',
        isLandmark: false,
        isRenderEligible: true,
        characteristicRadiusPc: 18,
        center: [-500, 800, 20],
        semiAxes: [20, 15, 10],
        quaternion: [0, 0, 0, 1],
      },
    ],
  };
  return encodeGalaxyTile(input);
}

function makeTilePayload(entityId: string): GalaxyTilePayload {
  return {
    version: 2,
    lod: 1,
    flags: 0,
    sourceDigestBitmask: GALAXY_SOURCE_BIT_MIVILLE_2017_CO,
    payloadCrc32: 0xdeadbeef,
    meshes: [],
    ellipsoids: [
      {
        entityId,
        name: `Ellipsoid ${entityId}`,
        kindCode: GalaxyHullKindCode.MolecularCloud,
        confidenceCode: GALAXY_CONFIDENCE_CONFIRMED,
        reticleType: 'ism',
        isLandmark: false,
        isRenderEligible: true,
        characteristicRadiusPc: 20,
        center: [0, 0, 0],
        semiAxes: [20, 20, 10],
        quaternion: [0, 0, 0, 1],
      },
    ],
  };
}

function makeIndexManifest(logicalPath = 'galaxy/shards/lod1_0_0_0.bin'): GalaxyShardsIndexManifest {
  return {
    v: GALAXY_SHARDS_INDEX_VERSION,
    generatedAt: '2026-01-01T00:00:00.000Z',
    sourceDigestBitmask: GALAXY_SOURCE_BIT_MIVILLE_2017_CO,
    totalEntities: 2,
    totalMeshes: 1,
    totalEllipsoids: 1,
    tiles: [
      {
        tileId: 'lod1_0_0_0',
        lod: 1,
        logicalPath,
        bounds: [-2000, -2000, -1000, 2000, 2000, 1000],
        meshCount: 1,
        ellipsoidCount: 1,
        byteLength: 256,
      },
    ],
  };
}

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  const buffer = new ArrayBuffer(bytes.byteLength);
  new Uint8Array(buffer).set(bytes);
  return buffer;
}

describe('galaxyTileRepository', () => {
  beforeEach(() => {
    setGalaxyTileCacheCapacity(DEFAULT_GALAXY_TILE_CACHE_LIMIT);
    clearGalaxyTileRepositoryCache();
    clearDataManifestCache();
    vi.restoreAllMocks();
  });

  it('exposes the canonical shards index logical path and default LRU capacity of 64', () => {
    expect(GALAXY_SHARDS_INDEX_LOGICAL_PATH).toBe('galaxy/shards/index.json');
    expect(DEFAULT_GALAXY_TILE_CACHE_LIMIT).toBe(64);
    expect(getGalaxyTileCacheCapacity()).toBe(64);
  });

  it('fetches, validates, caches, and deduplicates galaxy/shards/index.json', async () => {
    const manifest = makeIndexManifest();
    seedDataManifest({
      v: 1,
      generatedAt: '2026-01-01T00:00:00.000Z',
      files: {
        [GALAXY_SHARDS_INDEX_LOGICAL_PATH]: 'galaxy/shards/index.12345678.json',
      },
    });

    const fetchMock = vi.fn<typeof fetch>(async (url) => {
      expect(String(url)).toBe('/data/galaxy/shards/index.12345678.json');
      return new Response(JSON.stringify(manifest), { status: 200 });
    });

    expect(getCachedGalaxyShardsIndex()).toBeUndefined();

    const [a, b] = await Promise.all([
      fetchGalaxyShardsIndex(fetchMock),
      fetchGalaxyShardsIndex(fetchMock),
    ]);

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(a).toEqual(manifest);
    expect(b).toBe(a);
    expect(getCachedGalaxyShardsIndex()).toBe(a);

    const cached = await fetchGalaxyShardsIndex(fetchMock);
    expect(cached).toBe(a);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('rejects shards index with invalid schema version or missing tiles array and allows retry', async () => {
    let step = 0;
    const validIndex = makeIndexManifest();
    const fetchMock = vi.fn<typeof fetch>(async () => {
      step++;
      if (step === 1) {
        return new Response(JSON.stringify({ v: 1, tiles: [] }), { status: 200 });
      }
      if (step === 2) {
        return new Response(JSON.stringify({ v: GALAXY_SHARDS_INDEX_VERSION, tiles: 'not-an-array' }), { status: 200 });
      }
      if (step === 3) {
        return new Response('Server Error', { status: 500, statusText: 'Internal Server Error' });
      }
      return new Response(JSON.stringify(validIndex), { status: 200 });
    });

    await expect(fetchGalaxyShardsIndex(fetchMock)).rejects.toThrow(
      /unsupported schema version/i,
    );
    await expect(fetchGalaxyShardsIndex(fetchMock)).rejects.toThrow(/tiles/i);
    await expect(fetchGalaxyShardsIndex(fetchMock)).rejects.toThrow(/500/);

    const recovered = await fetchGalaxyShardsIndex(fetchMock);
    expect(recovered).toEqual(validIndex);
    expect(fetchMock).toHaveBeenCalledTimes(4);
  });

  it('isolates caller AbortSignal cancellation on fetchGalaxyShardsIndex via ref-counted internal AbortController', async () => {
    const validIndex = makeIndexManifest();
    let resolveFetch: ((res: Response) => void) | undefined;
    let internalSignal: AbortSignal | undefined;
    const fetchMock = vi.fn<typeof fetch>((_url, init) => {
      internalSignal = init?.signal ?? undefined;
      return new Promise<Response>((resolve, reject) => {
        resolveFetch = resolve;
        init?.signal?.addEventListener(
          'abort',
          () => reject(new DOMException('The operation was aborted.', 'AbortError')),
          { once: true },
        );
      });
    });

    const controller1 = new AbortController();
    const p1 = fetchGalaxyShardsIndex(fetchMock, controller1.signal);
    const p2 = fetchGalaxyShardsIndex(fetchMock);
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    controller1.abort();

    await expect(p1).rejects.toThrow(/aborted/i);
    expect(internalSignal?.aborted).toBe(false);

    resolveFetch?.(new Response(JSON.stringify(validIndex), { status: 200 }));
    await expect(p2).resolves.toEqual(validIndex);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('resolves manifest URLs, decodes GTIL tiles, caches, and deduplicates concurrent requests', async () => {
    const logicalPath = 'galaxy/shards/lod1_0_0_0.bin';
    seedDataManifest({
      v: 1,
      generatedAt: '2026-01-01T00:00:00.000Z',
      files: {
        [logicalPath]: 'galaxy/shards/lod1_0_0_0.feedface.bin',
      },
    });

    const tileBytes = makeTileBytes('co-miville-1');
    const fetchMock = vi.fn<typeof fetch>(async (url) => {
      expect(String(url)).toBe('/data/galaxy/shards/lod1_0_0_0.feedface.bin');
      return new Response(toArrayBuffer(tileBytes), { status: 200 });
    });

    expect(getCachedGalaxyTile(logicalPath)).toBeUndefined();

    const [a, b] = await Promise.all([
      fetchGalaxyTile(logicalPath, fetchMock),
      fetchGalaxyTile(logicalPath, fetchMock),
    ]);

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(a).toBe(b);
    expect(a.meshes[0]?.entityId).toBe('co-miville-1');
    expect(a.ellipsoids[0]?.entityId).toBe('co-miville-1-ell');
    expect(getCachedGalaxyTile(logicalPath)).toBe(a);
  });

  it('clears pending tile promises on HTTP error, CRC32 failure, and sole-subscriber abort while isolating concurrent caller aborts', async () => {
    const logicalPath = 'galaxy/shards/lod1_1_0_0.bin';
    const validBytes = makeTileBytes('hii-wise-1');
    const badBytes = new Uint8Array(validBytes);
    const lastIdx = badBytes.length - 1;
    badBytes[lastIdx] = (badBytes[lastIdx] ?? 0) ^ 0xff;

    let attempt = 0;
    let resolveConcurrent: ((res: Response) => void) | undefined;
    let concurrentSignal: AbortSignal | undefined;
    const fetchMock = vi.fn<typeof fetch>(async (_url, init) => {
      attempt++;
      if (attempt === 1) {
        return new Response('Missing', { status: 404, statusText: 'Not Found' });
      }
      if (attempt === 2) {
        return new Response(toArrayBuffer(badBytes), { status: 200 });
      }
      if (attempt === 3) {
        return new Promise<Response>((_resolve, reject) => {
          const rejectAbort = () => {
            reject(new DOMException('The operation was aborted.', 'AbortError'));
          };
          if (init?.signal?.aborted) {
            rejectAbort();
            return;
          }
          init?.signal?.addEventListener('abort', rejectAbort, { once: true });
        });
      }
      concurrentSignal = init?.signal ?? undefined;
      return new Promise<Response>((resolve, reject) => {
        resolveConcurrent = resolve;
        init?.signal?.addEventListener(
          'abort',
          () => reject(new DOMException('The operation was aborted.', 'AbortError')),
          { once: true },
        );
      });
    });

    await expect(fetchGalaxyTile(logicalPath, fetchMock)).rejects.toThrow(/404 Not Found/);
    await expect(fetchGalaxyTile(logicalPath, fetchMock)).rejects.toThrow(/CRC32 mismatch/i);

    const soleController = new AbortController();
    const soleAbortedCall = fetchGalaxyTile(logicalPath, fetchMock, soleController.signal);
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(3));
    soleController.abort();
    await expect(soleAbortedCall).rejects.toThrow(/aborted/i);

    const callerController = new AbortController();
    const abortedCall = fetchGalaxyTile(logicalPath, fetchMock, callerController.signal);
    const concurrentCaller = fetchGalaxyTile(logicalPath, fetchMock);
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(4));
    callerController.abort();

    await expect(abortedCall).rejects.toThrow(/aborted/i);
    expect(concurrentSignal?.aborted).toBe(false);
    resolveConcurrent?.(new Response(toArrayBuffer(validBytes), { status: 200 }));

    const resolved = await concurrentCaller;
    expect(resolved.meshes[0]?.entityId).toBe('hii-wise-1');
    expect(fetchMock).toHaveBeenCalledTimes(4);
  });

  it('bounds cached tiles in an LRU cache with configurable capacity', () => {
    setGalaxyTileCacheCapacity(2);
    expect(getGalaxyTileCacheCapacity()).toBe(2);

    const tileA = makeTilePayload('tile-a');
    const tileB = makeTilePayload('tile-b');
    const tileC = makeTilePayload('tile-c');

    seedGalaxyTile('galaxy/shards/a.bin', tileA);
    seedGalaxyTile('galaxy/shards/b.bin', tileB);
    expect(getCachedGalaxyTile('galaxy/shards/a.bin')).toBe(tileA);

    seedGalaxyTile('galaxy/shards/c.bin', tileC);
    expect(getCachedGalaxyTile('galaxy/shards/b.bin')).toBeUndefined();
    expect(getCachedGalaxyTile('galaxy/shards/a.bin')).toBe(tileA);
    expect(getCachedGalaxyTile('galaxy/shards/c.bin')).toBe(tileC);
  });

  it('prefetches multiple galaxy tiles concurrently while deduplicating paths', async () => {
    const pathA = 'galaxy/shards/lod0_a.bin';
    const pathB = 'galaxy/shards/lod0_b.bin';
    const bytesA = makeTileBytes('co-miville-a');
    const bytesB = makeTileBytes('co-miville-b');

    const fetchMock = vi.fn<typeof fetch>(async (url) => {
      const u = String(url);
      if (u.endsWith(pathA)) {
        return new Response(toArrayBuffer(bytesA), { status: 200 });
      }
      if (u.endsWith(pathB)) {
        return new Response(toArrayBuffer(bytesB), { status: 200 });
      }
      return new Response('Not Found', { status: 404 });
    });

    expect(await prefetchGalaxyTiles([], fetchMock)).toEqual([]);
    expect(fetchMock).not.toHaveBeenCalled();

    const results = await prefetchGalaxyTiles([pathA, pathB, pathA], fetchMock);
    expect(results).toHaveLength(3);
    expect(results[0]?.meshes[0]?.entityId).toBe('co-miville-a');
    expect(results[1]?.meshes[0]?.entityId).toBe('co-miville-b');
    expect(results[2]).toBe(results[0]);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('does not evict active in-flight pending tile promises when prefetch batches exceed resolved LRU capacity', async () => {
    setGalaxyTileCacheCapacity(2);
    const paths = [0, 1, 2, 3, 4].map((i) => `galaxy/shards/batch_${i}.bin`);
    const resolvers = new Map<string, (res: Response) => void>();

    const fetchMock = vi.fn<typeof fetch>(
      (url) =>
        new Promise<Response>((resolve) => {
          resolvers.set(String(url), resolve);
        }),
    );

    const batchPromise = prefetchGalaxyTiles(paths, fetchMock);
    const duplicateFirstPromise = fetchGalaxyTile(paths[0]!, fetchMock);

    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(5));

    paths.forEach((p, idx) => {
      const resolver = resolvers.get(`/data/${p}`);
      resolver?.(new Response(toArrayBuffer(makeTileBytes(`tile-${idx}`)), { status: 200 }));
    });

    const [batchResults, duplicateResult] = await Promise.all([
      batchPromise,
      duplicateFirstPromise,
    ]);
    expect(batchResults).toHaveLength(5);
    expect(duplicateResult).toBe(batchResults[0]);
    expect(fetchMock).toHaveBeenCalledTimes(5);
    expect(getCachedGalaxyTile(paths[0]!)).toBeUndefined();
    expect(getCachedGalaxyTile(paths[4]!)).toBeDefined();
  });

  it('supports seeding and clearing index and tile caches', () => {
    const index = makeIndexManifest();
    const tile = makeTilePayload('seeded-1');

    seedGalaxyShardsIndex(index);
    seedGalaxyTile('galaxy/shards/seeded.bin', tile);

    expect(getCachedGalaxyShardsIndex()).toBe(index);
    expect(getCachedGalaxyTile('galaxy/shards/seeded.bin')).toBe(tile);

    clearGalaxyTileRepositoryCache();
    expect(getCachedGalaxyShardsIndex()).toBeUndefined();
    expect(getCachedGalaxyTile('galaxy/shards/seeded.bin')).toBeUndefined();
  });
});
