import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import React from 'react';
import { renderHook, act, waitFor } from '@testing-library/react';
import { useRouter, useSearch } from '@tanstack/react-router';
import { SpatialEntityProvider } from '../components/canvas/entity/SpatialEntityProvider';
import { createSpatialEntityStore } from '../components/canvas/entity/SpatialEntityStore';
import * as galaxyRepository from '../data/galaxyRepository';
import { useCameraStore } from '../stores/useCameraStore';
import { useUIStore } from '../stores/useUIStore';
import type { GalaxyRegionsCatalog } from '../types/galaxyField';
import {
  getPendingSpatialNavigationTarget,
  setPendingSpatialNavigationHref,
} from '../utils/spatialRoute';
import { useGalaxyViewModel } from './useGalaxyViewModel';

vi.mock('@tanstack/react-router', () => ({
  useParams: vi.fn(() => ({})),
  useSearch: vi.fn(() => ({})),
  useRouter: vi.fn(() => undefined),
}));

const MOCK_CATALOG: GalaxyRegionsCatalog = {
  v: 1,
  frameMeta: {
    originId: 'sol',
    galacticCenterKpc: [8.178, 0, 0],
    discOuterCutoffKpc: 16.5,
  },
  presets: {
    landing: {
      id: 'landing',
      label: 'Landing View',
      targetKpc: [8.178, 0, 0],
      distanceKpc: 52,
      azimuthDeg: 22,
      elevationDeg: 38,
    },
    solarQuadrant: {
      id: 'solarQuadrant',
      label: 'Quadrant View',
      targetKpc: [0.4, 0.2, 0],
      distanceKpc: 10.5,
      azimuthDeg: 24,
      elevationDeg: 34,
    },
  },
  regions: [
    {
      id: 'sol',
      slug: 'sol',
      name: 'Sol',
      kind: 'origin',
      positionKpc: [0, 0, 0.02],
      galactocentricRadiusKpc: 8.178,
      heliocentricDistanceKpc: 0,
      confidence: 'confirmed',
      regime: 'empirical',
      provenance: 'Gaia DR3',
      summary: 'Solar neighbourhood origin.',
      diveTargetRoute: '/neighbourhood?center=sol',
    },
    {
      id: 'sagittarius-a-star',
      slug: 'sagittarius-a-star',
      name: 'Sagittarius A*',
      kind: 'landmark',
      positionKpc: [8.178, 0, -0.35],
      galactocentricRadiusKpc: 0,
      heliocentricDistanceKpc: 8.178,
      confidence: 'confirmed',
      regime: 'empirical',
      provenance: 'GRAVITY',
      summary: 'Galactic centre SMBH.',
    },
    {
      id: 'orion-cloud',
      slug: 'orion-cloud',
      name: 'Orion Complex',
      kind: 'cloud',
      positionKpc: [0.4, -0.2, -0.1],
      galactocentricRadiusKpc: 8.5,
      heliocentricDistanceKpc: 0.45,
      confidence: 'candidate',
      regime: 'radio-kinematic',
      provenance: 'CO Survey',
      summary: 'Giant molecular cloud complex.',
      hulls: [
        {
          id: 'orion-hull',
          positionKpc: [0.4, -0.2, -0.1],
          semiAxesKpc: [0.6, 0.4, 0.2],
          yawDeg: 15,
          renderHull: true,
        },
      ],
    },
  ],
};

describe('useGalaxyViewModel', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    setPendingSpatialNavigationHref(null);
    vi.mocked(useSearch).mockReturnValue({});
    vi.mocked(useRouter).mockReturnValue(undefined as never);
    vi.spyOn(galaxyRepository, 'getCachedGalaxyRegionsCatalog').mockReturnValue(MOCK_CATALOG);
    vi.spyOn(galaxyRepository, 'loadGalaxyRegionsCatalog').mockResolvedValue(MOCK_CATALOG);
    useCameraStore.getState().reset();
    useUIStore.getState().resetUI();
  });

  afterEach(() => {
    setPendingSpatialNavigationHref(null);
    vi.restoreAllMocks();
  });

  it('loads regionsCatalog lazily with AbortController when cache is empty and aborts on unmount', async () => {
    vi.spyOn(galaxyRepository, 'getCachedGalaxyRegionsCatalog').mockReturnValue(null);
    let capturedSignal: AbortSignal | undefined;
    const loadSpy = vi
      .spyOn(galaxyRepository, 'loadGalaxyRegionsCatalog')
      .mockImplementation((signal) => {
        capturedSignal = signal;
        return new Promise<GalaxyRegionsCatalog>(() => {});
      });

    const store = createSpatialEntityStore();
    const wrapper = ({ children }: { children: React.ReactNode }) => (
      <SpatialEntityProvider store={store}>{children}</SpatialEntityProvider>
    );

    const { unmount } = renderHook(() => useGalaxyViewModel({}), { wrapper });
    expect(loadSpy).toHaveBeenCalledTimes(1);
    expect(capturedSignal?.aborted).toBe(false);

    unmount();
    expect(capturedSignal?.aborted).toBe(true);

    loadSpy.mockResolvedValue(MOCK_CATALOG);
    const { result } = renderHook(
      () => useGalaxyViewModel({ locationSearch: '?focus=orion-cloud' }),
      { wrapper },
    );

    await waitFor(() => {
      expect(result.current.focusedDetails?.id).toBe('orion-cloud');
    });
    expect(result.current.centerCoordinates).toEqual([0.4, -0.2, -0.1]);
  });

  it('resolves ?focus= and ?center= regions, builds FocusedGalaxyRegionEntityDetails, and syncs outerStore', () => {
    const store = createSpatialEntityStore();
    const wrapper = ({ children }: { children: React.ReactNode }) => (
      <SpatialEntityProvider store={store}>{children}</SpatialEntityProvider>
    );

    const { result, rerender } = renderHook(
      ({ search }: { search: string }) => useGalaxyViewModel({ locationSearch: search }),
      {
        wrapper,
        initialProps: { search: '?focus=orion-cloud' },
      },
    );

    expect(result.current.focusedRegion?.id).toBe('orion-cloud');
    expect(result.current.centerId).toBe('orion-cloud');
    expect(result.current.centerCoordinates).toEqual([0.4, -0.2, -0.1]);
    expect(result.current.focusedDetails?.focusedKind).toBe('galaxy-region');
    expect(result.current.focusedDetails?.reticleType).toBe('nebula');
    expect(store.getState().focusedId).toBe('orion-cloud');

    // Explicit ?center= overrides camera centre target while preserving ?focus= dossier
    rerender({ search: '?focus=orion-cloud&center=sagittarius-a-star' });
    expect(result.current.focusedRegion?.id).toBe('orion-cloud');
    expect(result.current.centerId).toBe('sagittarius-a-star');
    expect(result.current.centerCoordinates).toEqual([8.178, 0, -0.35]);

    // Clearing ?focus= closes dossier and clears store focus
    rerender({ search: '' });
    expect(result.current.focusedRegion).toBeNull();
    expect(result.current.focusedDetails).toBeNull();
    expect(store.getState().focusedId).toBeNull();
  });

  it('triggers recenterTick when explicit ?center= is applied onto an already-focused region', () => {
    const store = createSpatialEntityStore();
    const wrapper = ({ children }: { children: React.ReactNode }) => (
      <SpatialEntityProvider store={store}>{children}</SpatialEntityProvider>
    );

    const { rerender } = renderHook(
      ({ search }: { search: string }) => useGalaxyViewModel({ locationSearch: search }),
      {
        wrapper,
        initialProps: { search: '?focus=orion-cloud' },
      },
    );

    const initialTick = useCameraStore.getState().recenterTick;
    rerender({ search: '?focus=orion-cloud&center=orion-cloud' });
    expect(useCameraStore.getState().recenterTick).toBe(initialTick + 1);
  });

  it('triggers recenterTick on a new location navigation when ?center= is already in URL and camera target is off-centre, without recentering on panning alone', () => {
    let onResolvedCallback: (() => void) | undefined;
    const mockRouter = {
      state: {
        location: {
          pathname: '/galaxy',
          searchStr: '?focus=orion-cloud&center=orion-cloud',
          key: 'loc-1',
        },
      },
      navigate: vi.fn(),
      subscribe: vi.fn((event: string, cb: () => void) => {
        if (event === 'onResolved') onResolvedCallback = cb;
        return () => {};
      }),
    };
    vi.mocked(useRouter).mockReturnValue(mockRouter as never);
    vi.mocked(useSearch).mockReturnValue({
      focus: 'orion-cloud',
      center: 'orion-cloud',
    } as never);

    const store = createSpatialEntityStore();
    const wrapper = ({ children }: { children: React.ReactNode }) => (
      <SpatialEntityProvider store={store}>{children}</SpatialEntityProvider>
    );

    renderHook(() => useGalaxyViewModel({}), { wrapper });

    // User pans away: apertureCenter updates and hook re-renders without a new location event.
    const initialTick = useCameraStore.getState().recenterTick;
    act(() => {
      useCameraStore.getState().setCameraTransform([5, 5, 10], [4.5, 4.5, 0]);
      store.getState().setApertureFrame([4.5, 4.5, 0], 5);
    });
    expect(useCameraStore.getState().recenterTick).toBe(initialTick);

    // Clicking "Centre on map" navigates to the same URL and fires router onResolved.
    act(() => {
      mockRouter.state.location.key = 'loc-2';
      onResolvedCallback?.();
    });
    expect(useCameraStore.getState().recenterTick).toBe(initialTick + 1);
  });

  it('subscribes to outer SpatialEntityStore apertureCenter, apertureRadius, and hoveredId to compute galaxyBodies', () => {
    const store = createSpatialEntityStore({
      apertureCenter: [0, 0, 0],
      apertureRadius: 2,
    });
    const wrapper = ({ children }: { children: React.ReactNode }) => (
      <SpatialEntityProvider store={store}>{children}</SpatialEntityProvider>
    );

    const { result } = renderHook(
      () => useGalaxyViewModel({ locationSearch: '?focus=orion-cloud' }),
      { wrapper },
    );

    expect(result.current.galaxyBodies.scope).toBe('galaxy');
    expect(result.current.galaxyBodies.regions.map((r) => r.id)).toEqual(['sol', 'orion-cloud']);

    act(() => {
      store.getState().setApertureFrame([8.178, 0, -0.35], 1.5);
    });

    expect(result.current.galaxyBodies.regions.map((r) => r.id)).toEqual(['sagittarius-a-star']);

    act(() => {
      result.current.handleHoverEntity('sagittarius-a-star');
    });
    expect(result.current.hoveredId).toBe('sagittarius-a-star');
    expect(store.getState().hoveredId).toBe('sagittarius-a-star');
    expect(result.current.galaxyBodies.hoveredEntityId).toBe('sagittarius-a-star');
  });

  it('navigates ?focus=<slug> via router in handleFocusChange and clears savedNeighbourhoodCamera in handleDiveToRoute', async () => {
    const navigateMock = vi.fn().mockResolvedValue(undefined);
    vi.mocked(useRouter).mockReturnValue({
      state: { location: { pathname: '/galaxy', searchStr: '?center=sol&focus=sol' } },
      navigate: navigateMock,
      subscribe: vi.fn(() => () => {}),
    } as never);

    const store = createSpatialEntityStore();
    const wrapper = ({ children }: { children: React.ReactNode }) => (
      <SpatialEntityProvider store={store}>{children}</SpatialEntityProvider>
    );

    const { result } = renderHook(() => useGalaxyViewModel({}), { wrapper });

    act(() => {
      result.current.handleFocusChange('orion-cloud');
    });

    expect(navigateMock).toHaveBeenCalledTimes(1);
    const firstCall = navigateMock.mock.calls[0]?.[0] as {
      to: string;
      search: (prev: Record<string, string>) => Record<string, string>;
      replace: boolean;
    };
    expect(firstCall.to).toBe('/galaxy');
    expect(firstCall.replace).toBe(true);
    expect(firstCall.search({ center: 'sol', focus: 'sol', q: 'orion' })).toEqual({
      focus: 'orion-cloud',
      q: 'orion',
    });

    act(() => {
      result.current.handleFocusChange(null);
    });
    const secondCall = navigateMock.mock.calls[1]?.[0] as {
      search: (prev: Record<string, string>) => Record<string, string>;
    };
    expect(secondCall.search({ focus: 'orion-cloud', q: 'orion' })).toEqual({
      q: 'orion',
    });

    useCameraStore.getState().setSavedNeighbourhoodCamera({
      position: [1, 2, 3],
      target: [4, 5, 6],
      up: [0, 0, 1],
      zoom: 1,
      focalDistance: 10,
      centerKey: 'stale',
    });

    act(() => {
      result.current.handleDiveToRoute('/neighbourhood?center=sol');
    });

    expect(useCameraStore.getState().savedNeighbourhoodCamera).toBeNull();
    expect(getPendingSpatialNavigationTarget()).toEqual({
      scope: 'neighbourhood',
      workspace: 'map',
    });
    await act(async () => {
      await Promise.resolve();
    });
  });
});
