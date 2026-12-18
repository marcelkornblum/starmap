import React from 'react';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { useSystemViewModel } from './useSystemViewModel';

vi.mock('@tanstack/react-router', () => ({
  useParams: vi.fn(() => ({})),
  useSearch: vi.fn(() => ({})),
  useRouter: vi.fn(() => undefined),
}));
import { useParams, useRouter, useSearch } from '@tanstack/react-router';
import { createSpatialEntityStore } from '../components/canvas/entity/SpatialEntityStore';
import { SpatialEntityStoreContext } from '../components/canvas/entity/SpatialEntityContext';
import {
  clearDetailsRepositoryCache,
  seedDetailRecord,
  seedSummaryNode,
} from '../data/detailsRepository';
import { useCameraStore } from '../stores/useCameraStore';
import { useUIStore } from '../stores/useUIStore';
import type { SystemManifest, SystemSummaryNode } from '../types/astro';
import {
  resetLayerRuntime,
  seedLayerRuntime,
} from '../../tests/fixtures/layerFixtures';

const SOL_FIXTURE: SystemManifest = {
  id: 'sol',
  name: 'Sol',
  x: 0,
  y: 0,
  z: 0,
  dist: 0,
  sectorId: 'sector_0_0_0',
  stars: [
    {
      id: 'sol-star',
      name: 'Sol',
      componentDesignation: 'A',
      spectralType: 'G2V',
      mag: -26.7,
      absmag: 4.83,
    },
  ],
  planets: [
    {
      id: 'earth',
      name: 'Earth',
      letter: 'd',
      composition: 'terrestrial',
    },
  ],
};

const SOL_SUMMARY: SystemSummaryNode = {
  id: 'sol',
  name: 'Sol',
  x: 0,
  y: 0,
  z: 0,
  dist: 0,
  mag: -26.7,
  absmag: 4.83,
  spect: 'G2V',
  starCount: 1,
  planetCount: 1,
  hasHabitableCandidate: true,
  sectorId: 'sector_0_0_0',
};

describe('useSystemViewModel', () => {
  let navigateSpy: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    clearDetailsRepositoryCache();
    seedDetailRecord('sol', { kind: 'system', record: SOL_FIXTURE });
    seedSummaryNode('sol', SOL_SUMMARY);
    useUIStore.setState({ detailsDetent: 'collapsed' });
    useCameraStore.getState().reset();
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

  it('initializes system view model and resolves breadcrumbs', async () => {
    const store = createSpatialEntityStore();
    let hookResult!: ReturnType<typeof renderHook<ReturnType<typeof useSystemViewModel>, unknown>>;
    await act(async () => {
      hookResult = renderHook(
        () =>
          useSystemViewModel({
            systemId: 'sol',
            locationPathname: '/system/sol',
            locationSearch: '',
          }),
        { wrapper: createWrapper(store) },
      );
    });

    expect(hookResult.result.current.targetId).toBe('sol');
    expect(hookResult.result.current.pathname).toBe('/system/sol');
    expect(hookResult.result.current.resolvedBreadcrumbs.length).toBeGreaterThan(0);
    expect(hookResult.result.current.resolvedBreadcrumbs[0]).toEqual({
      label: 'Galaxy',
      href: '/galaxy?pose=solar-quadrant&focus=sol',
    });
    expect(hookResult.result.current.resolvedBreadcrumbs[1]?.label).toBe('Neighbourhood');
  });

  it('updates neighbourhood breadcrumb link when lastNeighbourhoodSearch is in camera store', async () => {
    useCameraStore.setState({ lastNeighbourhoodSearch: '?focus=proxima-centauri' });
    const store = createSpatialEntityStore();
    let hookResult!: ReturnType<typeof renderHook<ReturnType<typeof useSystemViewModel>, unknown>>;
    await act(async () => {
      hookResult = renderHook(
        () =>
          useSystemViewModel({
            systemId: 'sol',
            locationPathname: '/system/sol',
            locationSearch: '',
          }),
        { wrapper: createWrapper(store) },
      );
    });

    const neighbourhoodCrumb = hookResult.result.current.resolvedBreadcrumbs.find(
      (b) => b.label === 'Neighbourhood',
    );
    expect(neighbourhoodCrumb?.href).toBe('/neighbourhood?focus=proxima-centauri');
  });

  it('handles handleSelectEntity by navigating with new focus', async () => {
    const store = createSpatialEntityStore();
    let hookResult!: ReturnType<typeof renderHook<ReturnType<typeof useSystemViewModel>, unknown>>;
    await act(async () => {
      hookResult = renderHook(
        () =>
          useSystemViewModel({
            systemId: 'sol',
            locationPathname: '/system/sol',
            locationSearch: '',
          }),
        { wrapper: createWrapper(store) },
      );
    });

    act(() => {
      hookResult.result.current.handleSelectEntity('earth');
    });

    expect(navigateSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        to: '/system/$systemId',
        params: { systemId: 'sol' },
        replace: true,
      }),
    );
  });

  it('preserves reference stability for memoised view properties across renders when state is unchanged', async () => {
    const store = createSpatialEntityStore();
    let hookResult!: ReturnType<typeof renderHook<ReturnType<typeof useSystemViewModel>, { search: string }>>;
    await act(async () => {
      hookResult = renderHook(
        ({ search }) =>
          useSystemViewModel({
            systemId: 'sol',
            locationPathname: '/system/sol',
            locationSearch: search,
          }),
        {
          wrapper: createWrapper(store),
          initialProps: { search: '' },
        },
      );
    });

    const initialCameraState = hookResult.result.current.cameraState;
    const initialSystemBodies = hookResult.result.current.systemBodies;
    const initialSchematic = hookResult.result.current.orbitalSchematic;
    const initialPreview = hookResult.result.current.focusedPreview;
    const initialMinimap = hookResult.result.current.minimapOrientation;

    await act(async () => {
      hookResult.rerender({ search: '' });
    });

    expect(hookResult.result.current.cameraState).toBe(initialCameraState);
    expect(hookResult.result.current.systemBodies).toBe(initialSystemBodies);
    expect(hookResult.result.current.orbitalSchematic).toBe(initialSchematic);
    expect(hookResult.result.current.focusedPreview).toBe(initialPreview);
    expect(hookResult.result.current.minimapOrientation).toBe(initialMinimap);
  });

  it('centres on ?focus= on cold load, but clears effectiveCenterId when ?focus= changes subsequently without ?center=', async () => {
    const store = createSpatialEntityStore();
    let hookResult!: ReturnType<typeof renderHook<ReturnType<typeof useSystemViewModel>, { search: string }>>;
    await act(async () => {
      hookResult = renderHook(
        ({ search }) =>
          useSystemViewModel({
            systemId: 'sol',
            locationPathname: '/system/sol',
            locationSearch: search,
          }),
        {
          wrapper: createWrapper(store),
          initialProps: { search: '?focus=earth' },
        },
      );
    });

    expect(hookResult.result.current.effectiveCenterId).toBe('earth');

    await act(async () => {
      hookResult.rerender({ search: '?focus=sol' });
    });

    expect(hookResult.result.current.effectiveCenterId).toBeUndefined();
  });

  it('sets effectiveCenterId on intra-view focusFromSearch and records canvas focus without setting effectiveCenterId on handleSelectEntity', async () => {
    useCameraStore.getState().reset();
    const store = createSpatialEntityStore();
    let hookResult!: ReturnType<typeof renderHook<ReturnType<typeof useSystemViewModel>, unknown>>;
    await act(async () => {
      hookResult = renderHook(
        () =>
          useSystemViewModel({
            systemId: 'sol',
            locationPathname: '/system/sol',
            locationSearch: '',
          }),
        { wrapper: createWrapper(store) },
      );
    });

    expect(hookResult.result.current.effectiveCenterId).toBeUndefined();

    act(() => {
      useCameraStore.getState().focusFromSearch('titan');
    });
    expect(hookResult.result.current.effectiveCenterId).toBe('titan');

    act(() => {
      hookResult.result.current.handleSelectEntity('mars');
    });
    expect(useCameraStore.getState().canvasFocusedSlugs.has('mars')).toBe(true);
    expect(useCameraStore.getState().pendingCenterSlug).toBeNull();
    expect(hookResult.result.current.effectiveCenterId).toBeUndefined();
  });

  it('does not allow live router state to override explicit locationPathname and locationSearch props', async () => {
    vi.mocked(useParams).mockReturnValue({ systemId: 'sirius' });
    vi.mocked(useSearch).mockReturnValue({ focus: 'sirius-b', center: 'sirius', route: 'sirius,vega' });
    const store = createSpatialEntityStore();
    try {
      let hookResult!: ReturnType<typeof renderHook<ReturnType<typeof useSystemViewModel>, unknown>>;
      await act(async () => {
        hookResult = renderHook(
          () =>
            useSystemViewModel({
              systemId: 'sol',
              locationPathname: '/system/sol',
              locationSearch: '?focus=earth&center=earth',
            }),
          { wrapper: createWrapper(store) },
        );
      });

      expect(hookResult.result.current.targetId).toBe('sol');
      expect(hookResult.result.current.effectiveCenterId).toBe('earth');
      expect(hookResult.result.current.routeStops).toBeNull();
    } finally {
      vi.mocked(useParams).mockReturnValue({});
      vi.mocked(useSearch).mockReturnValue({});
    }
  });

  it('resolves activeLayerCard exclusively on /discover/system/* and exits to /system/$systemId on entity selection while preserving /discover on empty-canvas tap', async () => {
    await seedLayerRuntime({ manifestIds: ['canon-project-hail-mary'] });
    const store = createSpatialEntityStore();
    try {
      let mapHook!: ReturnType<typeof renderHook<ReturnType<typeof useSystemViewModel>, unknown>>;
      await act(async () => {
        mapHook = renderHook(
          () =>
            useSystemViewModel({
              systemId: 'sol',
              locationPathname: '/system/sol',
              locationSearch: '?layer=project-hail-mary',
            }),
          { wrapper: createWrapper(store) },
        );
      });
      expect(mapHook.result.current.activeLayerCard).toBeNull();

      let discoverHook!: ReturnType<typeof renderHook<ReturnType<typeof useSystemViewModel>, unknown>>;
      await act(async () => {
        discoverHook = renderHook(
          () =>
            useSystemViewModel({
              systemId: 'sol',
              locationPathname: '/discover/system/sol',
              locationSearch: '?layer=project-hail-mary',
            }),
          { wrapper: createWrapper(store) },
        );
      });
      expect(discoverHook.result.current.activeLayerCard).not.toBeNull();
      expect(discoverHook.result.current.activeLayerCard?.layerId).toBe('canon-project-hail-mary');

      act(() => {
        discoverHook.result.current.handleSelectEntity('earth');
      });
      expect(navigateSpy).toHaveBeenCalledTimes(1);
      const selectCall = navigateSpy.mock.calls[0][0];
      expect(selectCall.to).toBe('/system/$systemId');
      expect(selectCall.params).toEqual({ systemId: 'sol' });
      expect(selectCall.replace).toBe(false);
      expect(
        selectCall.search({
          layer: 'project-hail-mary',
          select: 'layer:project-hail-mary,mars',
        }),
      ).toEqual({ focus: 'earth', select: 'mars' });

      navigateSpy.mockClear();

      act(() => {
        discoverHook.result.current.handleSelectEntity(null);
      });
      expect(navigateSpy).toHaveBeenCalledTimes(1);
      const clearCall = navigateSpy.mock.calls[0][0];
      expect(clearCall.to).toBe('/discover/system/$systemId');
      expect(clearCall.params).toEqual({ systemId: 'sol' });
      expect(clearCall.replace).toBe(true);
      expect(
        clearCall.search({
          focus: 'earth',
          layer: 'project-hail-mary',
          select: 'layer:project-hail-mary',
        }),
      ).toEqual({
        layer: 'project-hail-mary',
        select: 'layer:project-hail-mary',
      });
    } finally {
      resetLayerRuntime();
    }
  });
});
