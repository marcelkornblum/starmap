import React from 'react';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { useNeighbourhoodViewModel } from './useNeighbourhoodViewModel';

vi.mock('@tanstack/react-router', () => ({
  useParams: vi.fn(() => ({})),
  useSearch: vi.fn(() => ({})),
  useRouter: vi.fn(() => undefined),
}));
import { useRouter } from '@tanstack/react-router';
import { createSpatialEntityStore } from '../components/canvas/entity/SpatialEntityStore';
import { SpatialEntityStoreContext } from '../components/canvas/entity/SpatialEntityContext';
import { useCameraStore } from '../stores/useCameraStore';
import { useUIStore } from '../stores/useUIStore';
import { useActiveStarsStore } from '../stores/useActiveStarsStore';
import type { StarmapSearchParams } from '../hooks/useSpaLocation';
import {
  clearSearchRepositoryCache,
  fetchSearchShard,
} from '../data/searchRepository';
import {
  resetLayerRuntime,
  seedLayerRuntime,
} from '../../tests/fixtures/layerFixtures';

describe('useNeighbourhoodViewModel', () => {
  let navigateSpy: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    useUIStore.setState({ detailsDetent: 'collapsed' });
    useCameraStore.setState({
      canvasFocusedSlugs: new Set(),
      pendingCenterSlug: null,
    });
    navigateSpy = vi.fn().mockResolvedValue(undefined);
    vi.mocked(useRouter).mockReturnValue({ navigate: navigateSpy } as never);
  });

  afterEach(() => {
    vi.mocked(useRouter).mockReturnValue(undefined as never);
  });

  const createWrapper = (store: ReturnType<typeof createSpatialEntityStore>) => {
    return ({ children }: { children: React.ReactNode }) => (
      <SpatialEntityStoreContext.Provider value={store}>
        {children}
      </SpatialEntityStoreContext.Provider>
    );
  };

  it('initializes neighbourhood view model with defaults and handles hover', async () => {
    const store = createSpatialEntityStore();
    let hookResult!: ReturnType<typeof renderHook<ReturnType<typeof useNeighbourhoodViewModel>, unknown>>;
    await act(async () => {
      hookResult = renderHook(
        () =>
          useNeighbourhoodViewModel({
            locationPathname: '/neighbourhood',
            locationSearch: '',
          }),
        { wrapper: createWrapper(store) },
      );
    });

    expect(hookResult.result.current.pathname).toBe('/neighbourhood');
    expect(hookResult.result.current.search).toBe('');
    expect(hookResult.result.current.focusedDetails).toBeNull();
    expect(hookResult.result.current.activeJourney).toBeNull();

    act(() => {
      hookResult.result.current.handleHoverEntity('star-1');
    });

    expect(store.getState().hoveredId).toBe('star-1');
  });

  it('handles focus change with canvas focus recording, UI detent elevation, and navigation', async () => {
    const store = createSpatialEntityStore();
    let hookResult!: ReturnType<typeof renderHook<ReturnType<typeof useNeighbourhoodViewModel>, unknown>>;
    await act(async () => {
      hookResult = renderHook(
        () =>
          useNeighbourhoodViewModel({
            locationPathname: '/neighbourhood',
            locationSearch: '',
          }),
        { wrapper: createWrapper(store) },
      );
    });

    await act(async () => {
      hookResult.result.current.handleFocusChange('sol');
    });

    expect(useCameraStore.getState().canvasFocusedSlugs.has('sol')).toBe(true);
    expect(useUIStore.getState().detailsDetent).toBe('peek');
    expect(navigateSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        to: '/neighbourhood',
        replace: true,
      }),
    );
  });

  it('handles focus clearance by navigating to remove focus', async () => {
    const store = createSpatialEntityStore();
    let hookResult!: ReturnType<typeof renderHook<ReturnType<typeof useNeighbourhoodViewModel>, unknown>>;
    await act(async () => {
      hookResult = renderHook(
        () =>
          useNeighbourhoodViewModel({
            locationPathname: '/neighbourhood',
            locationSearch: '?focus=sol',
          }),
        { wrapper: createWrapper(store) },
      );
    });

    await act(async () => {
      hookResult.result.current.handleFocusChange(null);
    });

    expect(navigateSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        to: '/neighbourhood',
        replace: true,
      }),
    );
  });

  it('does not select entities when ?layer=<slug> alone is present without select=', async () => {
    const store = createSpatialEntityStore();
    let hookResult!: ReturnType<typeof renderHook<ReturnType<typeof useNeighbourhoodViewModel>, unknown>>;
    await act(async () => {
      hookResult = renderHook(
        () =>
          useNeighbourhoodViewModel({
            locationPathname: '/neighbourhood',
            locationSearch: '?layer=project-hail-mary',
          }),
        { wrapper: createWrapper(store) },
      );
    });

    expect(hookResult.result.current.canvasEntities).toEqual([]);
    expect(store.getState().selectedIds.size).toBe(0);
  });

  it('preserves active search selectedIds when ?q=<query>&select=search sentinel is in the URL', async () => {
    const store = createSpatialEntityStore();
    store.getState().registerEntity({
      id: 'epsilon-indi',
      name: 'Epsilon Indi',
      position: [2.02, -1.86, -2.37],
      classification: 'star',
    });
    store.getState().setSelectedIds(['epsilon-indi']);

    let hookResult!: ReturnType<typeof renderHook<ReturnType<typeof useNeighbourhoodViewModel>, unknown>>;
    await act(async () => {
      hookResult = renderHook(
        () =>
          useNeighbourhoodViewModel({
            locationPathname: '/neighbourhood',
            locationSearch: '?q=epsilon&select=search',
          }),
        { wrapper: createWrapper(store) },
      );
    });

    expect(Array.from(store.getState().selectedIds)).toEqual(['epsilon-indi']);
    expect(hookResult.result.current.canvasEntities.map((e) => e.id)).toEqual(['epsilon-indi']);
  });

  it('navigates to "/neighbourhood" during focus change even if router.state.location.pathname is "/"', async () => {
    vi.mocked(useRouter).mockReturnValue({
      navigate: navigateSpy,
      state: { location: { pathname: '/' } },
    } as never);

    const store = createSpatialEntityStore();
    let hookResult!: ReturnType<typeof renderHook<ReturnType<typeof useNeighbourhoodViewModel>, unknown>>;
    await act(async () => {
      hookResult = renderHook(
        () =>
          useNeighbourhoodViewModel({
            locationPathname: '/',
            locationSearch: '',
          }),
        { wrapper: createWrapper(store) },
      );
    });

    await act(async () => {
      hookResult.result.current.handleFocusChange('sol');
    });

    expect(navigateSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        to: '/neighbourhood',
      }),
    );
  });

  it('centres on ?focus= on cold load, but does not force-re-centre when ?focus= changes subsequently without ?center=', async () => {
    const store = createSpatialEntityStore();
    const corpus = [
      { i: 'tau-ceti', n: 'Tau Ceti', p: [3.16, 1.54, -1.0] as [number, number, number] },
      { i: 'sol', n: 'Sol', p: [0, 0, 0] as [number, number, number] },
    ];
    let hookResult!: ReturnType<typeof renderHook<ReturnType<typeof useNeighbourhoodViewModel>, { search: string }>>;
    await act(async () => {
      hookResult = renderHook(
        ({ search }) =>
          useNeighbourhoodViewModel({
            initialCorpus: corpus,
            locationPathname: '/neighbourhood',
            locationSearch: search,
          }),
        { wrapper: createWrapper(store), initialProps: { search: '?focus=tau-ceti' } },
      );
    });

    expect(hookResult.result.current.resolvedCenterCoordinates).toEqual([3.16, 1.54, -1.0]);

    await act(async () => {
      hookResult.rerender({ search: '?focus=sol' });
    });

    expect(hookResult.result.current.resolvedCenterCoordinates).toBeUndefined();
  });

  it('does not mutate window.history.replaceState when router.navigate is undefined', async () => {
    vi.mocked(useRouter).mockReturnValue(undefined as never);
    const replaceStateSpy = vi.spyOn(window.history, 'replaceState');

    const store = createSpatialEntityStore();
    let hookResult!: ReturnType<typeof renderHook<ReturnType<typeof useNeighbourhoodViewModel>, unknown>>;
    await act(async () => {
      hookResult = renderHook(
        () =>
          useNeighbourhoodViewModel({
            locationPathname: '/neighbourhood',
            locationSearch: '',
          }),
        { wrapper: createWrapper(store) },
      );
    });

    await act(async () => {
      hookResult.result.current.handleFocusChange('sol');
    });

    expect(replaceStateSpy).not.toHaveBeenCalled();
    expect(useCameraStore.getState().inFlightFocusSlug).toBeUndefined();
    replaceStateSpy.mockRestore();
  });

  it('prefers cached all corpus over startup corpus when initialCorpus is omitted', async () => {
    clearSearchRepositoryCache();
    const mockFetch = vi.fn(async (url: string) => {
      const d = url.includes('core.json')
        ? [{ i: 'epsilon-indi', n: 'Epsilon Indi', p: [2.5, -1.2, 0.8] }]
        : url.includes('startup.json')
          ? [{ i: 'sol', n: 'Sol', p: [0, 0, 0] }]
          : [];
      return {
        ok: true,
        status: 200,
        statusText: 'OK',
        json: async () => ({
          v: 1,
          i: url,
          n: url,
          c: d.length,
          t: '2026-10-17T00:00:00Z',
          d,
        }),
      } as unknown as Response;
    });

    await fetchSearchShard('startup', mockFetch as unknown as typeof fetch);
    await fetchSearchShard('core', mockFetch as unknown as typeof fetch);
    await fetchSearchShard('structures', mockFetch as unknown as typeof fetch);
    await fetchSearchShard('minor-bodies', mockFetch as unknown as typeof fetch);

    const store = createSpatialEntityStore();
    let hookResult!: ReturnType<typeof renderHook<ReturnType<typeof useNeighbourhoodViewModel>, unknown>>;
    await act(async () => {
      hookResult = renderHook(
        () =>
          useNeighbourhoodViewModel({
            locationPathname: '/neighbourhood',
            locationSearch: '?focus=epsilon-indi',
          }),
        { wrapper: createWrapper(store) },
      );
    });

    expect(hookResult.result.current.resolvedCenterCoordinates).toEqual([2.5, -1.2, 0.8]);
    await act(async () => {
      hookResult.unmount();
      clearSearchRepositoryCache();
    });
  });

  it('escalates search background warmup immediately and resolves cold deep-link coordinates via routing summary fallback', async () => {
    clearSearchRepositoryCache();
    const { clearDetailsRepositoryCache } = await import('../data/detailsRepository');
    const { clearDataManifestCache, seedDataManifest } = await import('../data/dataManifestRepository');
    const warmupModule = await import('../data/searchBackgroundWarmup');
    warmupModule.resetSearchBackgroundWarmup();
    clearDetailsRepositoryCache();
    clearDataManifestCache();

    seedDataManifest({
      v: 1,
      generatedAt: '2026-01-01T00:00:00.000Z',
      files: {
        'search/startup.json': 'search/startup.json',
        'details/routing.json': 'details/routing.json',
        'summaries/sector_+050_-150_+075.json': 'summaries/sector_+050_-150_+075.json',
      },
    });

    const escalateSpy = vi.spyOn(warmupModule, 'escalateSearchBackgroundWarmup');
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = typeof input === 'string' ? input : input instanceof Request ? input.url : String(input);
      if (url.includes('search/startup.json')) {
        return new Response(
          JSON.stringify({
            v: 1,
            i: 'search-startup',
            n: 'Startup',
            c: 1,
            t: '2026-01-01T00:00:00.000Z',
            d: [{ i: 'sol', n: 'Sol', h: 1 }],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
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
                e: 5,
                h: 1,
              },
            },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      return new Response(
        JSON.stringify({ v: 1, i: url, n: url, c: 0, t: '2026-01-01T00:00:00.000Z', d: [] }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    });

    const store = createSpatialEntityStore();
    const { waitFor } = await import('@testing-library/react');
    const hookResult = renderHook(
      () =>
        useNeighbourhoodViewModel({
          locationPathname: '/neighbourhood',
          locationSearch: '?center=exo-kepler-186',
        }),
      { wrapper: createWrapper(store) },
    );

    await waitFor(() => {
      expect(hookResult.result.current.resolvedCenterCoordinates).toEqual([61.5, -112.4, 123.7]);
    });
    expect(escalateSpy).toHaveBeenCalled();

    await act(async () => {
      hookResult.unmount();
      escalateSpy.mockRestore();
      fetchSpy.mockRestore();
      clearSearchRepositoryCache();
      clearDetailsRepositoryCache();
      clearDataManifestCache();
      warmupModule.resetSearchBackgroundWarmup();
    });
  });

  it('exits /discover to /neighbourhood stripping layer context on entity click, and preserves /discover on empty-canvas tap', async () => {
    vi.mocked(useRouter).mockReturnValue({
      navigate: navigateSpy,
      state: { location: { pathname: '/discover' } },
    } as never);

    const store = createSpatialEntityStore();
    let hookResult!: ReturnType<typeof renderHook<ReturnType<typeof useNeighbourhoodViewModel>, unknown>>;
    await act(async () => {
      hookResult = renderHook(
        () =>
          useNeighbourhoodViewModel({
            locationPathname: '/discover',
            locationSearch: '?layer=project-hail-mary&select=layer:project-hail-mary',
          }),
        { wrapper: createWrapper(store) },
      );
    });

    await act(async () => {
      hookResult.result.current.handleFocusChange('sol');
    });

    expect(navigateSpy).toHaveBeenCalledTimes(1);
    const focusCall = navigateSpy.mock.calls[0][0];
    expect(focusCall.to).toBe('/neighbourhood');
    expect(focusCall.replace).toBe(false);
    const focusSearchUpdater = focusCall.search as (prev: StarmapSearchParams) => StarmapSearchParams;
    expect(
      focusSearchUpdater({
        layer: 'project-hail-mary',
        select: 'layer:project-hail-mary,sol',
      }),
    ).toEqual({
      focus: 'sol',
      select: 'sol',
    });

    navigateSpy.mockClear();

    await act(async () => {
      hookResult.result.current.handleFocusChange(null);
    });

    expect(navigateSpy).toHaveBeenCalledTimes(1);
    const clearCall = navigateSpy.mock.calls[0][0];
    expect(clearCall.to).toBe('/discover');
    expect(clearCall.replace).toBe(true);
    const clearSearchUpdater = clearCall.search as (prev: StarmapSearchParams) => StarmapSearchParams;
    expect(
      clearSearchUpdater({
        focus: 'sol',
        layer: 'project-hail-mary',
        select: 'layer:project-hail-mary',
      }),
    ).toEqual({
      layer: 'project-hail-mary',
      select: 'layer:project-hail-mary',
    });
  });

  it('queues pendingSearchFrame when opening /discover?select=layer:project-hail-mary&layer=project-hail-mary', async () => {
    useCameraStore.getState().reset();
    useUIStore.getState().resetUI();
    await seedLayerRuntime({ manifestIds: ['canon-project-hail-mary'] });
    const store = createSpatialEntityStore();
    try {
      await act(async () => {
        renderHook(
          () =>
            useNeighbourhoodViewModel({
              initialCorpus: [
                {
                  i: 'gaia-2452378776434477184',
                  k: 1,
                  n: 'Tau Ceti',
                  p: [3.65, -0.5, 0.2],
                },
                {
                  i: 'gaia-3195919528989223040',
                  k: 1,
                  n: '40 Eridani',
                  p: [3.85, -2.1, -2.5],
                },
              ],
              locationPathname: '/discover',
              locationSearch: '?select=layer:project-hail-mary&layer=project-hail-mary',
            }),
          { wrapper: createWrapper(store) },
        );
      });

      const pendingFrame = useCameraStore.getState().pendingSearchFrame;
      expect(pendingFrame).not.toBeNull();
      expect(pendingFrame?.target.every(Number.isFinite)).toBe(true);
      expect(pendingFrame?.distance).toBeGreaterThan(0);
    } finally {
      resetLayerRuntime();
    }
  });

  it('reconciles store selectedIds with urlSelectedEntities when returning from a tour stop to overview', async () => {
    useCameraStore.getState().reset();
    useUIStore.getState().resetUI();
    await seedLayerRuntime({ manifestIds: ['canon-project-hail-mary'] });
    const store = createSpatialEntityStore();
    const corpus = [
      {
        i: 'gaia-2452378776434477184',
        k: 1,
        n: 'Tau Ceti',
        p: [3.65, -0.5, 0.2] as [number, number, number],
      },
      {
        i: 'gaia-3195919528989223040',
        k: 1,
        n: '40 Eridani',
        p: [3.85, -2.1, -2.5] as [number, number, number],
      },
    ];
    try {
      let hookResult!: ReturnType<typeof renderHook<ReturnType<typeof useNeighbourhoodViewModel>, { search: string }>>;
      await act(async () => {
        hookResult = renderHook(
          ({ search }) =>
            useNeighbourhoodViewModel({
              initialCorpus: corpus,
              locationPathname: '/discover',
              locationSearch: search,
            }),
          {
            wrapper: createWrapper(store),
            initialProps: {
              search: '?select=layer:project-hail-mary&layer=project-hail-mary',
            },
          },
        );
      });

      expect(store.getState().selectedIds).toEqual(
        new Set(['gaia-2452378776434477184', 'gaia-3195919528989223040']),
      );

      await act(async () => {
        hookResult.rerender({
          search:
            '?center=tau-ceti&focus=tau-ceti&select=layer:project-hail-mary&layer=project-hail-mary',
        });
      });

      await act(async () => {
        store.getState().setSelectedIds(['gaia-2452378776434477184']);
      });
      expect(store.getState().selectedIds).toEqual(new Set(['gaia-2452378776434477184']));

      await act(async () => {
        hookResult.rerender({
          search: '?select=layer:project-hail-mary&layer=project-hail-mary',
        });
      });

      expect(store.getState().selectedIds).toEqual(
        new Set(['gaia-2452378776434477184', 'gaia-3195919528989223040']),
      );
    } finally {
      resetLayerRuntime();
    }
  });

  it('retains all 5 habitable-worlds layer entities in canvasEntities and registers them when outerStore initially has only 1 registered star', async () => {
    useCameraStore.getState().reset();
    useUIStore.getState().resetUI();
    await seedLayerRuntime({ manifestIds: ['overlay-habitable-worlds'] });
    const store = createSpatialEntityStore();
    store.getState().registerEntity({
      id: 'gaia-2452378776434477184',
      name: 'Tau Ceti',
      classification: 'star',
      position: [3.15, 1.54, -1.0],
      spectralType: 'G8V',
    });
    store.getState().setSelectedIds([
      'gaia-2452378776434477184',
      'gaia-5164707970261890560',
      'gaia-6427464123776727168',
      'gaia-4847957293278177024',
      'gaia-3195919528989223040',
    ]);
    const corpus = [
      { i: 'gaia-2452378776434477184', k: 1, n: 'Tau Ceti', p: [3.15, 1.54, -1.0] as [number, number, number] },
      { i: 'gaia-5164707970261890560', k: 1, n: 'Epsilon Eridani', p: [1.9, -2.5, -0.7] as [number, number, number] },
      { i: 'gaia-6427464123776727168', k: 1, n: 'Delta Pavonis', p: [2.1, -3.5, -4.4] as [number, number, number] },
      { i: 'gaia-4847957293278177024', k: 1, n: '82 G. Eridani', p: [1.2, -4.8, -3.5] as [number, number, number] },
      { i: 'gaia-3195919528989223040', k: 1, n: '40 Eridani', p: [3.85, -2.1, -2.5] as [number, number, number] },
    ];
    try {
      let hookResult!: ReturnType<typeof renderHook<ReturnType<typeof useNeighbourhoodViewModel>, unknown>>;
      await act(async () => {
        hookResult = renderHook(
          () =>
            useNeighbourhoodViewModel({
              initialCorpus: corpus,
              locationPathname: '/discover',
              locationSearch: '?select=layer:habitable-worlds&layer=habitable-worlds',
            }),
          { wrapper: createWrapper(store) },
        );
      });

      expect(hookResult.result.current.canvasEntities.map((e) => e.id)).toEqual([
        'gaia-2452378776434477184',
        'gaia-5164707970261890560',
        'gaia-6427464123776727168',
        'gaia-4847957293278177024',
        'gaia-3195919528989223040',
      ]);
      expect(Object.keys(store.getState().entities)).toHaveLength(5);
    } finally {
      resetLayerRuntime();
    }
  });

  it('resolves urlSelectedEntities from apertureCorpus including streamed activeStars when activeCorpus is empty', async () => {
    useCameraStore.getState().reset();
    useUIStore.getState().resetUI();
    useActiveStarsStore.getState().setSummaries([
      {
        id: 'gaia-2452378776434477184',
        name: 'Tau Ceti',
        x: 3.15,
        y: 1.54,
        z: -1.0,
        dist: 3.65,
        mag: 3.5,
        absmag: 5.68,
        spect: 'G8V',
        starCount: 1,
        planetCount: 4,
        hasHabitableCandidate: true,
        sectorId: 'sector_+000_+000_-025',
      },
      {
        id: 'gaia-5164707970261890560',
        name: 'Epsilon Eridani',
        x: 1.9,
        y: -2.5,
        z: -0.7,
        dist: 3.22,
        mag: 3.7,
        absmag: 6.19,
        spect: 'K2V',
        starCount: 1,
        planetCount: 1,
        hasHabitableCandidate: false,
        sectorId: 'sector_+000_-025_-025',
      },
      {
        id: 'gaia-6427464123776727168',
        name: 'Delta Pavonis',
        x: 2.1,
        y: -3.5,
        z: -4.4,
        dist: 6.1,
        mag: 3.6,
        absmag: 4.6,
        spect: 'G8IV',
        starCount: 1,
        planetCount: 0,
        hasHabitableCandidate: false,
        sectorId: 'sector_+000_-025_-025',
      },
      {
        id: 'gaia-4847957293278177024',
        name: '82 G. Eridani',
        x: 1.2,
        y: -4.8,
        z: -3.5,
        dist: 6.0,
        mag: 4.3,
        absmag: 5.3,
        spect: 'G8V',
        starCount: 1,
        planetCount: 4,
        hasHabitableCandidate: false,
        sectorId: 'sector_+000_-025_-025',
      },
      {
        id: 'gaia-3195919528989223040',
        name: '40 Eridani',
        x: 3.85,
        y: -2.1,
        z: -2.5,
        dist: 5.0,
        mag: 4.4,
        absmag: 5.9,
        spect: 'K1V',
        starCount: 3,
        planetCount: 1,
        hasHabitableCandidate: false,
        sectorId: 'sector_+000_-025_-025',
      },
    ]);
    await seedLayerRuntime({ manifestIds: ['overlay-habitable-worlds'] });
    const store = createSpatialEntityStore();
    try {
      let hookResult!: ReturnType<typeof renderHook<ReturnType<typeof useNeighbourhoodViewModel>, unknown>>;
      await act(async () => {
        hookResult = renderHook(
          () =>
            useNeighbourhoodViewModel({
              initialCorpus: [],
              locationPathname: '/discover',
              locationSearch: '?select=layer:habitable-worlds&layer=habitable-worlds',
            }),
          { wrapper: createWrapper(store) },
        );
      });

      const deltaPavonis = hookResult.result.current.canvasEntities.find(
        (e) => e.id === 'gaia-6427464123776727168',
      );
      expect(hookResult.result.current.canvasEntities).toHaveLength(5);
      expect(deltaPavonis?.name).toBe('Delta Pavonis');
      expect(deltaPavonis?.position).toEqual([2.1, -3.5, -4.4]);
    } finally {
      useActiveStarsStore.getState().clear();
      resetLayerRuntime();
    }
  });

  it('updates ?center preserving ?focus on handlePanCommit and toggles suppressCenterTransition on matching URL echo', async () => {
    const store = createSpatialEntityStore();
    let hookResult!: ReturnType<typeof renderHook<ReturnType<typeof useNeighbourhoodViewModel>, { search: string }>>;
    await act(async () => {
      hookResult = renderHook(
        ({ search }: { search: string }) =>
          useNeighbourhoodViewModel({
            initialCorpus: [],
            locationPathname: '/neighbourhood',
            locationSearch: search,
          }),
        {
          initialProps: { search: '?focus=tau-ceti&center=sol' },
          wrapper: createWrapper(store),
        },
      );
    });

    expect(hookResult.result.current.suppressCenterTransition).toBe(false);

    await act(async () => {
      hookResult.result.current.handlePanCommit([5.24, 1.51, -1.03]);
    });

    expect(navigateSpy).toHaveBeenCalledTimes(1);
    const navCall = navigateSpy.mock.calls[0]?.[0] as {
      to: string;
      replace: boolean;
      search: (prev: StarmapSearchParams) => StarmapSearchParams;
    };
    expect(navCall.to).toBe('.');
    expect(navCall.replace).toBe(true);
    expect(navCall.search({ focus: 'tau-ceti', center: 'sol' })).toEqual({
      focus: 'tau-ceti',
      center: '5.2,1.5,-1.0',
    });

    await act(async () => {
      hookResult.rerender({ search: '?focus=tau-ceti&center=5.2,1.5,-1.0' });
    });
    expect(hookResult.result.current.suppressCenterTransition).toBe(true);
  });
});
