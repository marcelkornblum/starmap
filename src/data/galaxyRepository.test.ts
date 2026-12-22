import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  clearDataManifestCache,
  seedDataManifest,
} from './dataManifestRepository';
import {
  clearGalaxyRepositoryCache,
  fetchLocalGalaxyField,
  fetchMacroGalaxyField,
  getCachedLocalGalaxyField,
  getCachedMacroGalaxyField,
  getMacroGalaxyMidplaneSlice,
  LOCAL_GALAXY_FIELD_LOGICAL_PATH,
  MACRO_GALAXY_FIELD_LOGICAL_PATH,
  seedGalaxyFields,
} from './galaxyRepository';
import {
  encodeGalaxyField,
  GALAXY_FIELD_FLAG_EMPIRICAL_INNER,
  GALAXY_FIELD_FLAG_SYMMETRIC_MIDPLANE,
  GALAXY_SOURCE_BIT_EDENHOFER_1KPC,
  GALAXY_SOURCE_BIT_GAIA_DR3_STAR_GRID,
  type GalaxyFieldEncodeInput,
  type GalaxyFieldPayload,
} from '../utils/galaxyFieldCodec';

function makeFieldBytes(seedByte: number, dims = { nx: 2, ny: 2, nz: 3 }): Uint8Array {
  const voxels = new Uint8Array(dims.nx * dims.ny * dims.nz * 4);
  for (let i = 0; i < voxels.length; i += 4) {
    voxels[i] = (seedByte + i) & 0xff;
    voxels[i + 1] = (seedByte + i + 1) & 0xff;
    voxels[i + 2] = (seedByte + i + 2) & 0xff;
    voxels[i + 3] = 255;
  }
  const input: GalaxyFieldEncodeInput = {
    flags: GALAXY_FIELD_FLAG_SYMMETRIC_MIDPLANE | GALAXY_FIELD_FLAG_EMPIRICAL_INNER,
    dims,
    bounds: {
      xMin: -20_000,
      xMax: 20_000,
      yMin: -20_000,
      yMax: 20_000,
      zMin: -4_000,
      zMax: 4_000,
    },
    sourceDigestBitmask:
      GALAXY_SOURCE_BIT_GAIA_DR3_STAR_GRID | GALAXY_SOURCE_BIT_EDENHOFER_1KPC,
    voxels,
  };
  return encodeGalaxyField(input);
}

function makeFieldPayload(seedByte: number, dims = { nx: 2, ny: 2, nz: 3 }): GalaxyFieldPayload {
  const voxels = new Uint8Array(dims.nx * dims.ny * dims.nz * 4);
  voxels.fill(seedByte);
  return {
    version: 3,
    channels: 4,
    flags: GALAXY_FIELD_FLAG_SYMMETRIC_MIDPLANE,
    dims,
    bounds: {
      xMin: -16_000,
      xMax: 16_000,
      yMin: -16_000,
      yMax: 16_000,
      zMin: -2_000,
      zMax: 2_000,
    },
    sourceDigestBitmask: GALAXY_SOURCE_BIT_GAIA_DR3_STAR_GRID,
    payloadCrc32: 0x12345678,
    voxels,
  };
}

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  const buffer = new ArrayBuffer(bytes.byteLength);
  new Uint8Array(buffer).set(bytes);
  return buffer;
}

describe('galaxyRepository', () => {
  beforeEach(() => {
    clearGalaxyRepositoryCache();
    clearDataManifestCache();
    vi.restoreAllMocks();
  });

  it('exposes the canonical logical manifest paths', () => {
    expect(MACRO_GALAXY_FIELD_LOGICAL_PATH).toBe('galaxy/macro-disc-density.bin');
    expect(LOCAL_GALAXY_FIELD_LOGICAL_PATH).toBe('galaxy/local-tomography-density.bin');
  });

  it('resolves manifest URLs, fetches, decodes, caches, and deduplicates concurrent macro and local field requests', async () => {
    seedDataManifest({
      v: 1,
      generatedAt: '2026-01-01T00:00:00.000Z',
      files: {
        [MACRO_GALAXY_FIELD_LOGICAL_PATH]: 'galaxy/macro-disc-density.aabbccdd.bin',
        [LOCAL_GALAXY_FIELD_LOGICAL_PATH]: 'galaxy/local-tomography-density.11223344.bin',
      },
    });

    const macroBytes = makeFieldBytes(17);
    const localBytes = makeFieldBytes(93);

    const fetchMock = vi.fn<typeof fetch>(async (url) => {
      const urlStr = String(url);
      if (urlStr === '/data/galaxy/macro-disc-density.aabbccdd.bin') {
        return new Response(toArrayBuffer(macroBytes), { status: 200 });
      }
      if (urlStr === '/data/galaxy/local-tomography-density.11223344.bin') {
        return new Response(toArrayBuffer(localBytes), { status: 200 });
      }
      return new Response('Not Found', { status: 404, statusText: 'Not Found' });
    });

    expect(getCachedMacroGalaxyField()).toBeUndefined();
    expect(getCachedLocalGalaxyField()).toBeUndefined();

    const [macroA, macroB, localA, localB] = await Promise.all([
      fetchMacroGalaxyField(fetchMock),
      fetchMacroGalaxyField(fetchMock),
      fetchLocalGalaxyField(fetchMock),
      fetchLocalGalaxyField(fetchMock),
    ]);

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(macroA).toBe(macroB);
    expect(localA).toBe(localB);
    expect(macroA.version).toBe(3);
    expect(localA.version).toBe(3);
    expect(getCachedMacroGalaxyField()).toBe(macroA);
    expect(getCachedLocalGalaxyField()).toBe(localA);

    const cachedMacroAgain = await fetchMacroGalaxyField(fetchMock);
    const cachedLocalAgain = await fetchLocalGalaxyField(fetchMock);
    expect(cachedMacroAgain).toBe(macroA);
    expect(cachedLocalAgain).toBe(localA);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('throws a descriptive error on non-200 HTTP responses and clears pending state for retries', async () => {
    const macroBytes = makeFieldBytes(42);
    let attempts = 0;

    const fetchMock = vi.fn<typeof fetch>(async () => {
      attempts++;
      if (attempts === 1) {
        return new Response('Unavailable', {
          status: 503,
          statusText: 'Service Unavailable',
        });
      }
      return new Response(toArrayBuffer(macroBytes), { status: 200 });
    });

    await expect(fetchMacroGalaxyField(fetchMock)).rejects.toThrow(
      /503 Service Unavailable/,
    );
    expect(getCachedMacroGalaxyField()).toBeUndefined();

    const retried = await fetchMacroGalaxyField(fetchMock);
    expect(retried.dims).toEqual({ nx: 2, ny: 2, nz: 3 });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('rejects corrupted GALX payloads (magic or CRC32 mismatch) and clears pending state for retries', async () => {
    const validBytes = makeFieldBytes(11);
    const corruptedCrcBytes = new Uint8Array(validBytes);
    const lastIdx = corruptedCrcBytes.length - 1;
    corruptedCrcBytes[lastIdx] = (corruptedCrcBytes[lastIdx] ?? 0) ^ 0xff;

    let attempts = 0;
    const fetchMock = vi.fn<typeof fetch>(async () => {
      attempts++;
      if (attempts === 1) {
        return new Response(toArrayBuffer(corruptedCrcBytes), { status: 200 });
      }
      return new Response(toArrayBuffer(validBytes), { status: 200 });
    });

    await expect(fetchLocalGalaxyField(fetchMock)).rejects.toThrow(/CRC32 mismatch/i);
    expect(getCachedLocalGalaxyField()).toBeUndefined();

    const recovered = await fetchLocalGalaxyField(fetchMock);
    expect(recovered.version).toBe(3);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('isolates caller AbortSignal cancellation via ref-counted internal AbortController', async () => {
    const macroBytes = makeFieldBytes(71);
    const preAborted = new AbortController();
    preAborted.abort();

    const idleFetch = vi.fn<typeof fetch>();
    await expect(fetchMacroGalaxyField(idleFetch, preAborted.signal)).rejects.toThrow(
      /aborted/i,
    );
    expect(idleFetch).not.toHaveBeenCalled();

    const controller1 = new AbortController();
    let resolveSharedFetch: ((res: Response) => void) | undefined;
    let internalSignalSeen: AbortSignal | undefined;
    const sharedFetch = vi.fn<typeof fetch>(async (_url, init) => {
      internalSignalSeen = init?.signal ?? undefined;
      return new Promise<Response>((resolve, reject) => {
        resolveSharedFetch = resolve;
        init?.signal?.addEventListener(
          'abort',
          () => reject(new DOMException('The operation was aborted.', 'AbortError')),
          { once: true },
        );
      });
    });

    const firstCall = fetchMacroGalaxyField(sharedFetch, controller1.signal);
    const secondCall = fetchMacroGalaxyField(sharedFetch);

    await vi.waitFor(() => expect(sharedFetch).toHaveBeenCalledTimes(1));
    controller1.abort();

    await expect(firstCall).rejects.toThrow(/aborted/i);
    expect(sharedFetch).toHaveBeenCalledTimes(1);
    expect(internalSignalSeen?.aborted).toBe(false);

    resolveSharedFetch?.(new Response(toArrayBuffer(macroBytes), { status: 200 }));
    const secondResult = await secondCall;
    expect(secondResult.version).toBe(3);
    expect(sharedFetch).toHaveBeenCalledTimes(1);

    clearGalaxyRepositoryCache();

    const soleController = new AbortController();
    let callCount = 0;
    const abortableSoleFetch = vi.fn<typeof fetch>(async (_url, init) => {
      callCount++;
      if (callCount === 1) {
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
      return new Response(toArrayBuffer(macroBytes), { status: 200 });
    });

    const soleCall = fetchMacroGalaxyField(abortableSoleFetch, soleController.signal);
    await vi.waitFor(() => expect(abortableSoleFetch).toHaveBeenCalledTimes(1));
    soleController.abort();
    await expect(soleCall).rejects.toThrow(/aborted/i);

    const recovered = await fetchMacroGalaxyField(abortableSoleFetch);
    expect(recovered.version).toBe(3);
    expect(abortableSoleFetch).toHaveBeenCalledTimes(2);
  });

  it('bounds midplaneSliceCache to 8 entries via LRU eviction', () => {
    const macro = makeFieldPayload(80, { nx: 4, ny: 3, nz: 3 });
    seedGalaxyFields({ macro });

    const slice1 = getMacroGalaxyMidplaneSlice(1, 1);
    const slice2 = getMacroGalaxyMidplaneSlice(2, 2);
    for (let i = 3; i <= 9; i++) {
      getMacroGalaxyMidplaneSlice(i, i);
    }

    expect(getMacroGalaxyMidplaneSlice(2, 2)).toBe(slice2);
    const recomputedSlice1 = getMacroGalaxyMidplaneSlice(1, 1);
    expect(recomputedSlice1).toBeDefined();
    expect(recomputedSlice1).not.toBe(slice1);
  });

  it('lazily computes and caches midplane slices per (width, height) once macro field is loaded', () => {
    expect(getMacroGalaxyMidplaneSlice()).toBeUndefined();

    const macroA = makeFieldPayload(80, { nx: 4, ny: 3, nz: 3 });
    seedGalaxyFields({ macro: macroA });

    const defaultSliceA = getMacroGalaxyMidplaneSlice();
    const defaultSliceB = getMacroGalaxyMidplaneSlice(4, 3);
    expect(defaultSliceA).toBeDefined();
    expect(defaultSliceA?.width).toBe(4);
    expect(defaultSliceA?.height).toBe(3);
    expect(defaultSliceB).toBe(defaultSliceA);

    const resizedSliceA = getMacroGalaxyMidplaneSlice(8, 6);
    const resizedSliceB = getMacroGalaxyMidplaneSlice(8, 6);
    expect(resizedSliceA).toBeDefined();
    expect(resizedSliceA?.width).toBe(8);
    expect(resizedSliceA?.height).toBe(6);
    expect(resizedSliceB).toBe(resizedSliceA);
    expect(resizedSliceA).not.toBe(defaultSliceA);

    const macroB = makeFieldPayload(120, { nx: 2, ny: 2, nz: 3 });
    seedGalaxyFields({ macro: macroB });
    const updatedSlice = getMacroGalaxyMidplaneSlice(4, 3);
    expect(updatedSlice).not.toBe(defaultSliceA);
    expect(updatedSlice?.rgba[0]).toBe(120);
  });

  it('supports selective seeding and complete cache clearing', () => {
    const macro = makeFieldPayload(10);
    const local = makeFieldPayload(20);

    seedGalaxyFields({ macro });
    expect(getCachedMacroGalaxyField()).toBe(macro);
    expect(getCachedLocalGalaxyField()).toBeUndefined();

    seedGalaxyFields({ local });
    expect(getCachedMacroGalaxyField()).toBe(macro);
    expect(getCachedLocalGalaxyField()).toBe(local);
    expect(getMacroGalaxyMidplaneSlice()).toBeDefined();

    clearGalaxyRepositoryCache();
    expect(getCachedMacroGalaxyField()).toBeUndefined();
    expect(getCachedLocalGalaxyField()).toBeUndefined();
    expect(getMacroGalaxyMidplaneSlice()).toBeUndefined();
  });
});
