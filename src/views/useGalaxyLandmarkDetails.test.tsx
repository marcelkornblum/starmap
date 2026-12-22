import { renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  GALACTIC_CENTRE_TARGET_ID,
  SOL_REFERENCE_TARGET,
} from '../config/referenceTargets';
import { clearDataManifestCache, seedDataManifest } from '../data/dataManifestRepository';
import { clearDetailsRepositoryCache } from '../data/detailsRepository';
import { useGalaxyLandmarkDetails } from './useGalaxyLandmarkDetails';

describe('useGalaxyLandmarkDetails', () => {
  beforeEach(() => {
    clearDetailsRepositoryCache();
    clearDataManifestCache();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    clearDetailsRepositoryCache();
    clearDataManifestCache();
  });

  it('hydrates Sol and Galactic Centre landmark records asynchronously', async () => {
    seedDataManifest({
      v: 1,
      generatedAt: '2026-01-01T00:00:00.000Z',
      files: {
        'details/routing.json': 'details/routing.test.json',
        'details/sol-primary.json': 'details/sol-primary.test.json',
        'details/sectors/sector_+000_+000_+000.json': 'details/sectors/sector_+000_+000_+000.test.json',
        'details/structures/y.json': 'details/structures/y.test.json',
      },
    });

    vi.stubGlobal(
      'fetch',
      vi.fn<typeof fetch>(async (url) => {
        const u = String(url);
        if (u.includes('routing.test.json')) {
          return new Response(
            JSON.stringify({
              v: 1,
              k: ['sector_+000_+000_+000'],
              s: {},
              d: {
                [SOL_REFERENCE_TARGET.id]: 0,
                [GALACTIC_CENTRE_TARGET_ID]: -2,
              },
            }),
            { status: 200 },
          );
        }
        if (u.includes('sector_+000_+000_+000')) {
          return new Response(
            JSON.stringify({
              v: 1,
              i: 'sector_+000_+000_+000',
              c: 1,
              d: {
                [SOL_REFERENCE_TARGET.id]: {
                  t: 'sys',
                  n: 'Sol',
                  p: [0, 0, 0],
                  S: [{ i: 'sol-A', n: 'Sol', s: 'G2V', m: -26.74, M: 4.83, rt: 'stellar-system' }],
                  E: [],
                },
              },
            }),
            { status: 200 },
          );
        }
        if (u.includes('sol-primary')) {
          return new Response(
            JSON.stringify({
              v: 1,
              i: 'sol-primary',
              c: 1,
              d: {
                [`${SOL_REFERENCE_TARGET.id}-A`]: { t: 'sol', n: 'Sol (Sun)', k: 1, r: 696340, rt: 'star' },
              },
            }),
            { status: 200 },
          );
        }
        if (u.includes('details/structures/y')) {
          return new Response(
            JSON.stringify({
              v: 1,
              i: 'y',
              c: 1,
              d: {
                [GALACTIC_CENTRE_TARGET_ID]: {
                  t: 'str',
                  n: 'Sagittarius A* (Galactic Center)',
                  k: 10,
                  p: [8178, 0, 0],
                  rt: 'stellar-cluster',
                },
              },
            }),
            { status: 200 },
          );
        }
        return new Response('Not Found', { status: 404 });
      }),
    );

    const { result } = renderHook(() => useGalaxyLandmarkDetails());
    expect(result.current.solDetail).toBeUndefined();
    expect(result.current.galacticCentreDetail).toBeUndefined();

    await waitFor(() => {
      expect(result.current.solDetail?.kind).toBe('system');
      expect(result.current.galacticCentreDetail?.kind).toBe('structure');
      expect(result.current.solPrimaryBodyDetail?.kind).toBe('solar-body');
    });
  });

  it('preserves silent fallback when landmark fetches fail', async () => {
    seedDataManifest({
      v: 1,
      generatedAt: '2026-01-01T00:00:00.000Z',
      files: {
        'details/routing.json': 'details/routing.fail.json',
        'details/sol-primary.json': 'details/sol-primary.fail.json',
      },
    });
    vi.stubGlobal(
      'fetch',
      vi.fn<typeof fetch>(async () => new Response('fail', { status: 500 })),
    );

    const { result } = renderHook(() => useGalaxyLandmarkDetails());
    await waitFor(() => {
      expect(globalThis.fetch).toHaveBeenCalled();
    });
    expect(result.current.solDetail).toBeUndefined();
    expect(result.current.galacticCentreDetail).toBeUndefined();
  });

  it('does not abort sibling landmark fetches when sol-primary resolves first', async () => {
    seedDataManifest({
      v: 1,
      generatedAt: '2026-01-01T00:00:00.000Z',
      files: {
        'details/routing.json': 'details/routing.race.json',
        'details/sol-primary.json': 'details/sol-primary.race.json',
        'details/structures/y.json': 'details/structures/y.race.json',
      },
    });
    let resolveRouting: ((res: Response) => void) | undefined;
    let routingAborted = false;
    const fetchMock = vi.fn<typeof fetch>((url, init) => {
      const u = String(url);
      if (u.includes('sol-primary.race.json')) {
        return Promise.resolve(
          new Response(
            JSON.stringify({
              v: 1,
              i: 'sol-primary',
              c: 1,
              d: { [`${SOL_REFERENCE_TARGET.id}-A`]: { t: 'sol', n: 'Sol (Sun)', k: 1, r: 696340, rt: 'star' } },
            }),
            { status: 200 },
          ),
        );
      }
      if (u.includes('routing.race.json')) {
        init?.signal?.addEventListener('abort', () => {
          routingAborted = true;
        });
        return new Promise<Response>((resolve) => {
          resolveRouting = resolve;
        });
      }
      if (u.includes('details/structures/y.race.json')) {
        return Promise.resolve(
          new Response(
            JSON.stringify({
              v: 1,
              i: 'y',
              c: 1,
              d: { [GALACTIC_CENTRE_TARGET_ID]: { t: 'str', n: 'Sgr A*', k: 10, p: [8178, 0, 0], rt: 'black-hole' } },
            }),
            { status: 200 },
          ),
        );
      }
      return Promise.resolve(new Response('Not Found', { status: 404 }));
    });
    vi.stubGlobal('fetch', fetchMock);

    const { result } = renderHook(() => useGalaxyLandmarkDetails());
    await waitFor(() => {
      expect(result.current.solPrimaryBodyDetail?.kind).toBe('solar-body');
    });
    expect(routingAborted).toBe(false);

    resolveRouting?.(
      new Response(
        JSON.stringify({ v: 1, k: [], s: {}, d: { [GALACTIC_CENTRE_TARGET_ID]: -2 } }),
        { status: 200 },
      ),
    );
    await waitFor(() => {
      expect(result.current.galacticCentreDetail?.kind).toBe('structure');
    });
  });
});
