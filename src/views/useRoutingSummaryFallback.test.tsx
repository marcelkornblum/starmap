import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { renderHook, waitFor } from '@testing-library/react';
import {
  clearDetailsRepositoryCache,
  seedDetailRecord,
  seedSummaryNode,
} from '../data/detailsRepository';
import { clearDataManifestCache, seedDataManifest } from '../data/dataManifestRepository';
import {
  collectUnresolvedUrlSlugs,
  structureRecordToCompactSearchEntry,
  useRoutingSummaryFallback,
} from './useRoutingSummaryFallback';
import { getShardKey } from '../utils/compactDataCodec';
import type { GalacticStructureRecord } from '../types/astroStructures';

describe('useRoutingSummaryFallback', () => {
  beforeEach(() => {
    clearDetailsRepositoryCache();
    clearDataManifestCache();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    clearDetailsRepositoryCache();
    clearDataManifestCache();
  });

  it('returns an empty array when unresolvedSlugs is empty', () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    const { result } = renderHook(() => useRoutingSummaryFallback([]));
    expect(result.current).toEqual([]);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('resolves canonical prefixed slugs (exo-*, hip-*, gaia-*, hyg-*) via details/routing.json and summary shards', async () => {
    seedDataManifest({
      v: 1,
      generatedAt: '2026-01-01T00:00:00.000Z',
      files: {
        'details/routing.json': 'details/routing.json',
        'summaries/sector_+050_-150_+075.json': 'summaries/sector_+050_-150_+075.json',
      },
    });

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = typeof input === 'string' ? input : input instanceof Request ? input.url : String(input);
      if (url.includes('details/routing.json')) {
        return new Response(
          JSON.stringify({
            v: 1,
            k: ['sector_+050_-150_+075'],
            s: { 'exo-kepler-186': 0 },
            d: { 'exo-kepler-186': 0 },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (url.includes('summaries/sector_+050_-150_+075.json')) {
        return new Response(
          JSON.stringify({
            v: 1,
            i: 'sector_+050_-150_+075',
            c: 1,
            d: {
              'exo-kepler-186': {
                i: 'exo-kepler-186',
                n: 'Kepler-186',
                p: [61.5, -112.4, 123.7],
                m: 14.62,
                M: 8.36,
                s: 'M1V',
                c: 1,
                k: 5,
                b: [4, 1, 0, 0],
                h: 1,
              },
            },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      return new Response('Not Found', { status: 404 });
    });

    const { result } = renderHook(() => useRoutingSummaryFallback(['exo-kepler-186']));

    await waitFor(() => {
      expect(result.current).toHaveLength(1);
    });

    expect(result.current[0]).toMatchObject({
      i: 'exo-kepler-186',
      n: 'Kepler-186',
      p: [61.5, -112.4, 123.7],
      m: [14.62, 'M1V', 5, 1],
      c: 'stars',
    });
  });

  it('resolves non-prefixed canonical IDs present in details/routing.json and skips unknown slugs', async () => {
    seedDataManifest({
      v: 1,
      generatedAt: '2026-01-01T00:00:00.000Z',
      files: {
        'details/routing.json': 'details/routing.json',
      },
    });
    seedSummaryNode('proxima-centauri', {
      id: 'proxima-centauri',
      name: 'Proxima Centauri',
      x: -0.472,
      y: -0.361,
      z: -1.151,
      dist: 1.302,
      mag: 11.13,
      absmag: 15.6,
      spect: 'M5.5Ve',
      starCount: 1,
      planetCount: 2,
      hasHabitableCandidate: true,
      sectorId: 'sector_-001_-001_-001',
    });

    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = typeof input === 'string' ? input : input instanceof Request ? input.url : String(input);
      if (url.includes('details/routing.json')) {
        return new Response(
          JSON.stringify({
            v: 1,
            k: ['sector_-001_-001_-001'],
            s: { 'proxima-centauri': 0 },
            d: { 'proxima-centauri': 0 },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      return new Response('Not Found', { status: 404 });
    });

    const { result } = renderHook(() =>
      useRoutingSummaryFallback(['proxima-centauri', 'nonexistent-slug']),
    );

    await waitFor(() => {
      expect(result.current).toHaveLength(1);
    });

    expect(result.current[0]?.i).toBe('proxima-centauri');
    expect(result.current[0]?.p).toEqual([-0.472, -0.361, -1.151]);
    // routing.json + lazy galactic-catalog.n.json + lazy minor-bodies.json for unknown slug
    expect(fetchSpy).toHaveBeenCalledTimes(3);
  });

  it('normalizes centerId with toUrlSlug in collectUnresolvedUrlSlugs and ignores search', () => {
    expect(
      collectUnresolvedUrlSlugs({
        centerId: 'Alpha Centauri',
        optimisticFocusSlug: null,
        selectQuery: '',
        layerIndex: [],
        corpus: [],
      }),
    ).toEqual(['alpha-centauri']);

    expect(
      collectUnresolvedUrlSlugs({
        centerId: ' SEARCH ',
        optimisticFocusSlug: null,
        selectQuery: '',
        layerIndex: [],
        corpus: [],
      }),
    ).toEqual([]);
  });

  it('keeps returned entries referentially stable across re-renders when unresolvedSlugs has identical items in a new array', async () => {
    seedDataManifest({
      v: 1,
      generatedAt: '2026-01-01T00:00:00.000Z',
      files: {
        'details/routing.json': 'details/routing.json',
        'summaries/sector_+000_+000_+000.json': 'summaries/sector_+000_+000_+000.json',
      },
    });
    seedSummaryNode('hip-32349', {
      id: 'hip-32349',
      name: 'Sirius',
      x: -0.49,
      y: 2.58,
      z: -0.76,
      dist: 2.64,
      mag: -1.46,
      absmag: 1.43,
      spect: 'A1V',
      starCount: 1,
      planetCount: 0,
      hasHabitableCandidate: false,
      sectorId: 'sector_+000_+000_+000',
    });

    const { result, rerender } = renderHook(
      ({ slugs }: { readonly slugs: readonly string[] }) => useRoutingSummaryFallback(slugs),
      { initialProps: { slugs: ['hip-32349'] } },
    );

    await waitFor(() => {
      expect(result.current).toHaveLength(1);
    });
    const firstEntries = result.current;

    rerender({ slugs: ['hip-32349'] });
    expect(result.current).toBe(firstEntries);
  });

  it('checks routing.s rather than routing.d when deciding if an unprefixed slug has a summary node', async () => {
    seedDataManifest({
      v: 1,
      generatedAt: '2026-01-01T00:00:00.000Z',
      files: {
        'details/routing.json': 'details/routing.json',
        'summaries/sector_+000_+000_+000.json': 'summaries/sector_+000_+000_+000.json',
      },
    });

    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = typeof input === 'string' ? input : input instanceof Request ? input.url : String(input);
      if (url.includes('details/routing.json')) {
        return new Response(
          JSON.stringify({
            v: 1,
            k: ['sector_+000_+000_+000'],
            s: {},
            d: { 'detail-only-id': 0 },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      return new Response('Not Found', { status: 404 });
    });

    const { result } = renderHook(() => useRoutingSummaryFallback(['detail-only-id']));

    await waitFor(() => {
      expect(fetchSpy).toHaveBeenCalledTimes(1);
    });
    expect(result.current).toEqual([]);
    expect(fetchSpy).toHaveBeenCalledTimes(1);
  });

  it('converts GalacticStructureRecord into CompactSearchEntry via structureRecordToCompactSearchEntry', () => {
    const withRadius: GalacticStructureRecord = {
      id: 'local-bubble',
      name: 'Local Bubble',
      type: 'InterstellarMedium',
      reticleType: 'ism',
      x: -14.2,
      y: 22.8,
      z: 3.1,
      dist: 27.04,
      radiusPc: 145,
      designations: ['Local Cavity'],
      description: 'Local superbubble cavity.',
    };
    expect(structureRecordToCompactSearchEntry(withRadius)).toEqual({
      i: 'local-bubble',
      n: 'Local Bubble',
      k: 5,
      c: 'structures',
      p: [-14.2, 22.8, 3.1],
      r: 145,
      u: 'ism',
    });

    const withoutRadius: GalacticStructureRecord = {
      ...withRadius,
      id: 'radcliffe-wave',
      name: 'Radcliffe Wave',
      radiusPc: 0,
      reticleType: undefined,
    };
    expect(structureRecordToCompactSearchEntry(withoutRadius)).toEqual({
      i: 'radcliffe-wave',
      n: 'Radcliffe Wave',
      k: 5,
      c: 'structures',
      p: [-14.2, 22.8, 3.1],
    });
  });

  it('resolves unprefixed seed ISM structures when routing.d[slug] === -2 via structure detail shards', async () => {
    const shardPath = `details/structures/${getShardKey('local-bubble')}.json`;
    seedDataManifest({
      v: 1,
      generatedAt: '2026-01-01T00:00:00.000Z',
      files: {
        'details/routing.json': 'details/routing.json',
        [shardPath]: shardPath,
      },
    });

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = typeof input === 'string' ? input : input instanceof Request ? input.url : String(input);
      if (url.includes('details/routing.json')) {
        return new Response(
          JSON.stringify({
            v: 1,
            k: [],
            s: {},
            d: { 'local-bubble': -2 },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (url.includes(shardPath)) {
        return new Response(
          JSON.stringify({
            v: 1,
            i: shardPath,
            c: 1,
            d: {
              'local-bubble': {
                t: 'str',
                i: 'local-bubble',
                n: 'Local Bubble',
                k: 6,
                p: [-15.5, 24.0, 2.5],
                r: 145,
                rt: 'ism',
              },
            },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      return new Response('Not Found', { status: 404 });
    });

    const { result } = renderHook(() => useRoutingSummaryFallback(['local-bubble']));

    await waitFor(() => {
      expect(result.current).toHaveLength(1);
    });

    expect(result.current[0]).toEqual({
      i: 'local-bubble',
      n: 'Local Bubble',
      k: 5,
      c: 'structures',
      p: [-15.5, 24.0, 2.5],
      r: 145,
      u: 'ism',
    });
  });

  it('resolves bulk galactic structure IDs lazily via galactic-catalog.<bucket> without prefix lists and returns cached synchronously', async () => {
    const bulkId = 'clic-local-leo';
    const shardPath = `details/structures/${getShardKey(bulkId)}.json`;
    const catalogPath = 'search/galactic-catalog.c.json';
    seedDataManifest({
      v: 1,
      generatedAt: '2026-01-01T00:00:00.000Z',
      files: {
        'details/routing.json': 'details/routing.json',
        [catalogPath]: catalogPath,
        [shardPath]: shardPath,
      },
    });

    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = typeof input === 'string' ? input : input instanceof Request ? input.url : String(input);
      if (url.includes('details/routing.json')) {
        return new Response(
          JSON.stringify({ v: 1, k: [], s: {}, d: {} }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (url.includes(catalogPath)) {
        return new Response(
          JSON.stringify({
            v: 1,
            i: 'search-galactic-catalog-c',
            n: 'Galactic Structures Catalog (C)',
            c: 1,
            t: '2026-01-01T00:00:00.000Z',
            d: [{ i: bulkId, k: 5, n: 'Leo Cloud', p: [2.1, -3.4, 1.8], r: 4.5 }],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (url.includes(shardPath)) {
        return new Response(
          JSON.stringify({
            v: 1,
            i: shardPath,
            c: 1,
            d: {
              [bulkId]: {
                t: 'str',
                i: bulkId,
                n: 'Leo Cloud',
                k: 6,
                p: [2.1, -3.4, 1.8],
                r: 4.5,
                rt: 'ism',
              },
            },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      return new Response('Not Found', { status: 404 });
    });

    const { result, unmount } = renderHook(() => useRoutingSummaryFallback([bulkId]));

    await waitFor(() => {
      expect(result.current).toHaveLength(1);
    });

    expect(result.current[0]).toEqual({
      i: bulkId,
      n: 'Leo Cloud',
      k: 5,
      c: 'structures',
      p: [2.1, -3.4, 1.8],
      r: 4.5,
      u: 'ism',
    });
    expect(fetchSpy).toHaveBeenCalledTimes(3);

    unmount();
    fetchSpy.mockClear();

    const { result: cachedResult } = renderHook(() => useRoutingSummaryFallback([bulkId]));
    expect(cachedResult.current).toHaveLength(1);
    expect(cachedResult.current[0]?.p).toEqual([2.1, -3.4, 1.8]);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('resolves cached unprefixed structure detail synchronously with zero network calls and uses custom fetchImpl when uncached', async () => {
    seedDetailRecord('local-bubble', {
      kind: 'structure',
      record: {
        id: 'local-bubble',
        name: 'Local Bubble',
        type: 'InterstellarMedium',
        x: -14.2,
        y: 22.8,
        z: 3.1,
        dist: 27.04,
        radiusPc: 145,
        reticleType: 'ism',
        designations: ['Local Cavity'],
        description: 'Local superbubble cavity.',
      },
    });

    const customFetch = vi.fn<typeof fetch>();
    const globalFetchSpy = vi.spyOn(globalThis, 'fetch');

    const { result: cachedResult } = renderHook(() =>
      useRoutingSummaryFallback(['local-bubble'], customFetch),
    );

    expect(cachedResult.current).toEqual([
      {
        i: 'local-bubble',
        n: 'Local Bubble',
        k: 5,
        c: 'structures',
        p: [-14.2, 22.8, 3.1],
        r: 145,
        u: 'ism',
      },
    ]);
    expect(customFetch).not.toHaveBeenCalled();
    expect(globalFetchSpy).not.toHaveBeenCalled();

    clearDetailsRepositoryCache();
    const shardPath = `details/structures/${getShardKey('gum-nebula')}.json`;
    seedDataManifest({
      v: 1,
      generatedAt: '2026-01-01T00:00:00.000Z',
      files: {
        'details/routing.json': 'details/routing.json',
        [shardPath]: shardPath,
      },
    });

    customFetch.mockImplementation(async (input) => {
      const url = typeof input === 'string' ? input : input instanceof Request ? input.url : String(input);
      if (url.includes('details/routing.json')) {
        return new Response(
          JSON.stringify({ v: 1, k: [], s: {}, d: { 'gum-nebula': -2 } }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (url.includes(shardPath)) {
        return new Response(
          JSON.stringify({
            v: 1,
            i: shardPath,
            c: 1,
            d: {
              'gum-nebula': {
                t: 'str',
                i: 'gum-nebula',
                n: 'Gum Nebula',
                k: 6,
                p: [100, -200, 15],
                r: 120,
                rt: 'nebula',
              },
            },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      return new Response('Not Found', { status: 404 });
    });

    const { result: uncachedResult } = renderHook(() =>
      useRoutingSummaryFallback(['gum-nebula'], customFetch),
    );

    await waitFor(() => {
      expect(uncachedResult.current).toHaveLength(1);
    });

    expect(uncachedResult.current[0]).toEqual({
      i: 'gum-nebula',
      n: 'Gum Nebula',
      k: 5,
      c: 'structures',
      p: [100, -200, 15],
      r: 120,
      u: 'nebula',
    });
    expect(customFetch).toHaveBeenCalledTimes(2);
    expect(globalFetchSpy).not.toHaveBeenCalled();
  });
});
