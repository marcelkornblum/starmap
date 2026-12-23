import { renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  GALAXY_CONTOUR_SLICE_HEIGHT,
  GALAXY_CONTOUR_SLICE_WIDTH,
} from '../config/galacticConstants';
import { clearDataManifestCache, seedDataManifest } from '../data/dataManifestRepository';
import {
  clearGalaxyRepositoryCache,
  LOCAL_GALAXY_FIELD_LOGICAL_PATH,
  MACRO_GALAXY_FIELD_LOGICAL_PATH,
  seedGalaxyFields,
} from '../data/galaxyRepository';
import {
  encodeGalaxyField,
  GALAXY_FIELD_FLAG_EMPIRICAL_INNER,
  GALAXY_FIELD_FLAG_SYMMETRIC_MIDPLANE,
  GALAXY_SOURCE_BIT_GAIA_DR3_STAR_GRID,
  type GalaxyFieldPayload,
} from '../utils/galaxyFieldCodec';
import { useGalaxyFieldData } from './useGalaxyFieldData';

function makeField(fillValue: number): GalaxyFieldPayload {
  return {
    version: 3,
    channels: 4,
    flags: GALAXY_FIELD_FLAG_SYMMETRIC_MIDPLANE,
    dims: { nx: 2, ny: 2, nz: 2 },
    bounds: { xMin: -10_000, xMax: 26_000, yMin: -18_000, yMax: 18_000, zMin: -1_500, zMax: 1_500 },
    sourceDigestBitmask: GALAXY_SOURCE_BIT_GAIA_DR3_STAR_GRID,
    payloadCrc32: 0x01020304,
    voxels: new Uint8Array(2 * 2 * 2 * 4).fill(fillValue),
  };
}

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  const buffer = new ArrayBuffer(bytes.byteLength);
  new Uint8Array(buffer).set(bytes);
  return buffer;
}

describe('useGalaxyFieldData', () => {
  beforeEach(() => {
    clearGalaxyRepositoryCache();
    clearDataManifestCache();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    clearGalaxyRepositoryCache();
    clearDataManifestCache();
  });

  it('returns cached macro/local fields and derived 256x256 midplaneSlice synchronously', () => {
    const macro = makeField(120);
    const local = makeField(180);
    seedGalaxyFields({ macro, local });

    const { result } = renderHook(() => useGalaxyFieldData());

    expect(result.current.macroField).toBe(macro);
    expect(result.current.localField).toBe(local);
    expect(result.current.midplaneSlice?.width).toBe(GALAXY_CONTOUR_SLICE_WIDTH);
    expect(result.current.midplaneSlice?.height).toBe(GALAXY_CONTOUR_SLICE_HEIGHT);
  });

  it('fetches uncached GALX fields asynchronously and extracts midplaneSlice', async () => {
    seedDataManifest({
      v: 1,
      generatedAt: '2026-01-01T00:00:00.000Z',
      files: {
        [MACRO_GALAXY_FIELD_LOGICAL_PATH]: 'galaxy/macro.test.bin',
        [LOCAL_GALAXY_FIELD_LOGICAL_PATH]: 'galaxy/local.test.bin',
      },
    });
    const macroBytes = encodeGalaxyField({
      flags: GALAXY_FIELD_FLAG_SYMMETRIC_MIDPLANE,
      dims: { nx: 2, ny: 2, nz: 2 },
      bounds: { xMin: -10_000, xMax: 26_000, yMin: -18_000, yMax: 18_000, zMin: -1_500, zMax: 1_500 },
      sourceDigestBitmask: GALAXY_SOURCE_BIT_GAIA_DR3_STAR_GRID,
      voxels: new Uint8Array(32).fill(90),
    });
    const localBytes = encodeGalaxyField({
      flags: GALAXY_FIELD_FLAG_EMPIRICAL_INNER,
      dims: { nx: 2, ny: 2, nz: 2 },
      bounds: { xMin: -3_000, xMax: 3_000, yMin: -3_000, yMax: 3_000, zMin: -750, zMax: 750 },
      sourceDigestBitmask: GALAXY_SOURCE_BIT_GAIA_DR3_STAR_GRID,
      voxels: new Uint8Array(32).fill(150),
    });

    vi.stubGlobal(
      'fetch',
      vi.fn<typeof fetch>(async (url) => {
        const u = String(url);
        if (u.includes('macro.test.bin')) return new Response(toArrayBuffer(macroBytes), { status: 200 });
        if (u.includes('local.test.bin')) return new Response(toArrayBuffer(localBytes), { status: 200 });
        return new Response('Not Found', { status: 404 });
      }),
    );

    const { result } = renderHook(() => useGalaxyFieldData());
    expect(result.current.macroField).toBeUndefined();

    await waitFor(() => {
      expect(result.current.macroField).toBeDefined();
      expect(result.current.localField).toBeDefined();
      expect(result.current.midplaneSlice?.width).toBe(GALAXY_CONTOUR_SLICE_WIDTH);
    });
  });

  it('keeps silent undefined fallback when GALX fetches fail', async () => {
    seedDataManifest({
      v: 1,
      generatedAt: '2026-01-01T00:00:00.000Z',
      files: {
        [MACRO_GALAXY_FIELD_LOGICAL_PATH]: 'galaxy/macro.fail.bin',
        [LOCAL_GALAXY_FIELD_LOGICAL_PATH]: 'galaxy/local.fail.bin',
      },
    });
    vi.stubGlobal(
      'fetch',
      vi.fn<typeof fetch>(async () => new Response('fail', { status: 500 })),
    );

    const { result } = renderHook(() => useGalaxyFieldData());
    await waitFor(() => {
      expect(globalThis.fetch).toHaveBeenCalledTimes(2);
    });
    expect(result.current.macroField).toBeUndefined();
    expect(result.current.localField).toBeUndefined();
    expect(result.current.midplaneSlice).toBeUndefined();
  });

  it('does not abort an in-flight local field fetch when macro resolves first', async () => {
    seedDataManifest({
      v: 1,
      generatedAt: '2026-01-01T00:00:00.000Z',
      files: {
        [MACRO_GALAXY_FIELD_LOGICAL_PATH]: 'galaxy/macro.race.bin',
        [LOCAL_GALAXY_FIELD_LOGICAL_PATH]: 'galaxy/local.race.bin',
      },
    });
    const macroBytes = encodeGalaxyField({
      flags: GALAXY_FIELD_FLAG_SYMMETRIC_MIDPLANE,
      dims: { nx: 2, ny: 2, nz: 2 },
      bounds: { xMin: -10_000, xMax: 26_000, yMin: -18_000, yMax: 18_000, zMin: -1_500, zMax: 1_500 },
      sourceDigestBitmask: GALAXY_SOURCE_BIT_GAIA_DR3_STAR_GRID,
      voxels: new Uint8Array(32).fill(90),
    });
    const localBytes = encodeGalaxyField({
      flags: GALAXY_FIELD_FLAG_EMPIRICAL_INNER,
      dims: { nx: 2, ny: 2, nz: 2 },
      bounds: { xMin: -3_000, xMax: 3_000, yMin: -3_000, yMax: 3_000, zMin: -750, zMax: 750 },
      sourceDigestBitmask: GALAXY_SOURCE_BIT_GAIA_DR3_STAR_GRID,
      voxels: new Uint8Array(32).fill(150),
    });

    let resolveLocal: ((res: Response) => void) | undefined;
    let localAborted = false;
    const fetchMock = vi.fn<typeof fetch>((url, init) => {
      const u = String(url);
      if (u.includes('macro.race.bin')) {
        return Promise.resolve(new Response(toArrayBuffer(macroBytes), { status: 200 }));
      }
      if (u.includes('local.race.bin')) {
        init?.signal?.addEventListener('abort', () => {
          localAborted = true;
        });
        return new Promise<Response>((resolve) => {
          resolveLocal = resolve;
        });
      }
      return Promise.resolve(new Response('Not Found', { status: 404 }));
    });
    vi.stubGlobal('fetch', fetchMock);

    const { result } = renderHook(() => useGalaxyFieldData());
    await waitFor(() => {
      expect(result.current.macroField).toBeDefined();
    });
    expect(localAborted).toBe(false);
    expect(fetchMock).toHaveBeenCalledTimes(2);

    resolveLocal?.(new Response(toArrayBuffer(localBytes), { status: 200 }));
    await waitFor(() => {
      expect(result.current.localField).toBeDefined();
    });
  });
});
