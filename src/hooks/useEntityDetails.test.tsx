import { renderHook, waitFor, act } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useEntityDetails } from './useEntityDetails';
import {
  clearDetailsRepositoryCache,
  seedDetailRecord,
  seedSummaryNode,
  type DecodedDetailRecord,
} from '../data/detailsRepository';
import type { SystemSummaryNode } from '../types/astro';

const makeSummaryNode = (id: string): SystemSummaryNode => ({
  id,
  name: `Star ${id}`,
  x: 1,
  y: 2,
  z: 3,
  dist: 3.74,
  mag: 5.5,
  absmag: 4.2,
  spect: 'G2V',
  ci: 0.65,
  starCount: 1,
  planetCount: 0,
  hasHabitableCandidate: false,
  sectorId: 'sector_0_0_0',
});

const makeDetailRecord = (id: string): DecodedDetailRecord => ({
  kind: 'system',
  record: {
    id,
    name: `System ${id}`,
    x: 1,
    y: 2,
    z: 3,
    dist: 3.74,
    sectorId: 'sector_0_0_0',
    stars: [
      {
        id,
        name: `Star ${id}`,
        componentDesignation: 'A',
        spectralType: 'G2V',
        mag: 5.5,
        absmag: 4.2,
      },
    ],
    planets: [],
  },
});

describe('useEntityDetails (AUD-087 & DEC-R042)', () => {
  beforeEach(() => {
    clearDetailsRepositoryCache();
    vi.restoreAllMocks();
  });

  it('returns undefined detail and summary with isLoading: false when entityId is omitted', () => {
    const { result } = renderHook(() => useEntityDetails(null));

    expect(result.current.detail).toBeUndefined();
    expect(result.current.summary).toBeUndefined();
    expect(result.current.isLoading).toBe(false);
  });

  it('resolves synchronously on initial render when data is already cached', () => {
    seedSummaryNode('sol', makeSummaryNode('sol'));
    seedDetailRecord('sol', makeDetailRecord('sol'));

    const { result } = renderHook(() => useEntityDetails('sol'));

    expect(result.current.summary?.id).toBe('sol');
    expect(result.current.detail?.record.id).toBe('sol');
    expect(result.current.isLoading).toBe(false);
  });

  it('initiates fetch and updates reactively when data arrives', async () => {
    const fetchMock = vi.fn(async (url: string | URL | Request) => {
      const urlStr = String(url);
      if (urlStr.includes('/data/manifest.json')) {
        return { ok: false, status: 404, statusText: 'Not Found', json: async () => ({}) } as unknown as Response;
      }
      if (urlStr.includes('/data/details/routing.json')) {
        return {
          ok: true,
          status: 200,
          statusText: 'OK',
          json: async () => ({
            v: 1,
            k: ['sector_+000_+000_+000'],
            s: { 'sys-1': 0 },
            d: { 'sys-1': 0 },
          }),
        } as unknown as Response;
      }
      if (urlStr.includes('/data/summaries/')) {
        return {
          ok: true,
          status: 200,
          statusText: 'OK',
          json: async () => ({
            v: 1,
            i: 'sector_+000_+000_+000',
            c: 1,
            d: {
              'sys-1': {
                n: 'Star sys-1',
                p: [1, 2, 3],
                m: 5.5,
                M: 4.2,
                s: 'G',
                c: 0.65,
              },
            },
          }),
        } as unknown as Response;
      }
      return {
        ok: true,
        status: 200,
        statusText: 'OK',
        json: async () => ({
          v: 1,
          i: 'sector_+000_+000_+000',
          c: 1,
          d: {
            'sys-1': {
              t: 'sys',
              n: 'System sys-1',
              p: [1, 2, 3],
              S: [{ i: 'sys-1', n: 'Star sys-1', c: 'A', s: 'G2V', m: 5.5, M: 4.2, rt: 'stellar-system' }],
              E: [],
            },
          },
        }),
      } as unknown as Response;
    });

    vi.stubGlobal('fetch', fetchMock);

    const { result } = renderHook(() => useEntityDetails('sys-1'));

    expect(result.current.isLoading).toBe(true);

    await waitFor(() => {
      expect(result.current.isLoading).toBe(false);
      expect(result.current.summary?.id).toBe('sys-1');
      expect(result.current.detail?.record.id).toBe('sys-1');
    });
  });

  it('updates reactively when cache is seeded externally while mounted', () => {
    vi.stubGlobal('fetch', vi.fn(() => new Promise(() => {})));
    const { result } = renderHook(() => useEntityDetails('sys-external'));

    expect(result.current.detail).toBeUndefined();

    act(() => {
      seedSummaryNode('sys-external', makeSummaryNode('sys-external'));
      seedDetailRecord('sys-external', makeDetailRecord('sys-external'));
    });

    expect(result.current.summary?.id).toBe('sys-external');
    expect(result.current.detail?.record.id).toBe('sys-external');
  });

  it('aborts in-flight request when unmounted', () => {
    let capturedSignal: AbortSignal | undefined;
    const fetchMock = vi.fn(async (_url: string | URL | Request, init?: RequestInit) => {
      capturedSignal = init?.signal ?? undefined;
      return new Promise<Response>(() => {});
    });

    vi.stubGlobal('fetch', fetchMock);

    const { unmount } = renderHook(() => useEntityDetails('sys-abort'));

    expect(capturedSignal).toBeDefined();
    expect(capturedSignal?.aborted).toBe(false);

    unmount();

    expect(capturedSignal?.aborted).toBe(true);
  });

  it('clears isLoading to false when fetch completes with 404 / empty data', async () => {
    const fetchMock = vi.fn(async () => ({
      ok: false,
      status: 404,
      statusText: 'Not Found',
      json: async () => ({}),
    } as unknown as Response));

    vi.stubGlobal('fetch', fetchMock);

    const { result } = renderHook(() => useEntityDetails('unknown-sys'));

    expect(result.current.isLoading).toBe(true);

    await waitFor(() => {
      expect(result.current.isLoading).toBe(false);
    });

    expect(result.current.detail).toBeUndefined();
    expect(result.current.summary).toBeUndefined();
  });

  it('forwards explicit non-system kind to fetchDetailRecord and skips fetchSummaryNode', async () => {
    const fetchMock = vi.fn(async (url: string | URL | Request) => {
      const urlStr = String(url);
      if (urlStr.includes('/data/summaries/')) {
        throw new Error(`Unexpected summary fetch: ${urlStr}`);
      }
      if (urlStr.includes('/data/details/routing.json')) {
        throw new Error(`Unexpected routing fetch: ${urlStr}`);
      }
      if (urlStr.includes('/data/details/structures/')) {
        return new Response(
          JSON.stringify({
            v: 1,
            i: 'o',
            c: 1,
            d: {
              'orion-nebula': {
                t: 'str',
                n: 'Orion Nebula',
                k: 2,
                p: [-190, -350, -135],
                rt: 'nebula',
              },
            },
          }),
          { status: 200 },
        );
      }
      return new Response('Not Found', { status: 404 });
    });

    vi.stubGlobal('fetch', fetchMock);

    const { result } = renderHook(() => useEntityDetails('orion-nebula', 'structure'));

    await waitFor(() => {
      expect(result.current.isLoading).toBe(false);
      expect(result.current.detail?.kind).toBe('structure');
    });
    expect(result.current.detail?.record.id).toBe('orion-nebula');
    expect(result.current.summary).toBeUndefined();
  });
});
