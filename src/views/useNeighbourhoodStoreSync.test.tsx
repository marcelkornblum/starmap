import { describe, it, expect, beforeEach, vi } from 'vitest';
import { renderHook, act, render } from '@testing-library/react';
import { useNeighbourhoodStoreSync, type UseNeighbourhoodStoreSyncParams } from './useNeighbourhoodStoreSync';
import { createSpatialEntityStore } from '../components/canvas/entity/SpatialEntityStore';
import { useCameraStore } from '../stores/useCameraStore';
import { useUIStore } from '../stores/useUIStore';

describe('useNeighbourhoodStoreSync', () => {
  beforeEach(() => {
    useUIStore.setState({ detailsDetent: 'collapsed' });
    useCameraStore.setState({ lastNeighbourhoodSearch: '' });
  });

  const createParams = (storeApi: ReturnType<typeof createSpatialEntityStore>): UseNeighbourhoodStoreSyncParams => ({
    storeApi,
    urlFocusSlug: null,
    hasExplicitFocus: false,
    focusedEntity: null,
    urlSelectedEntities: [],
    hasExplicitSelection: false,
    apertureIds: new Set(),
    liveApertureRadius: null,
    pathname: '/neighbourhood',
    search: '?search=test',
    isExplicitLocation: false,
  });

  it('syncs lastNeighbourhoodSearch to cameraStore when on /neighbourhood pathname', () => {
    const store = createSpatialEntityStore();
    renderHook(() => useNeighbourhoodStoreSync(createParams(store)));

    expect(useCameraStore.getState().lastNeighbourhoodSearch).toBe('?search=test');
  });

  it('registers focusedEntity in store and elevates detailsDetent from collapsed to peek', () => {
    const store = createSpatialEntityStore();
    const entity = {
      id: 'sirius',
      name: 'Sirius',
      classification: 'star' as const,
      position: [8.6, 0, 0] as [number, number, number],
    };

    renderHook(() =>
      useNeighbourhoodStoreSync({
        ...createParams(store),
        urlFocusSlug: 'sirius',
        hasExplicitFocus: true,
        focusedEntity: entity,
      }),
    );

    expect(store.getState().entities['sirius']).toEqual(entity);
    expect(store.getState().focusedId).toBe('sirius');
    expect(useUIStore.getState().detailsDetent).toBe('peek');
  });

  it('sets focusedId directly to urlFocusSlug when focusedEntity definition is missing', () => {
    const store = createSpatialEntityStore();

    renderHook(() =>
      useNeighbourhoodStoreSync({
        ...createParams(store),
        urlFocusSlug: 'unregistered-target',
        hasExplicitFocus: true,
        focusedEntity: null,
      }),
    );

    expect(store.getState().focusedId).toBe('unregistered-target');
  });

  it('clears focus when transition from focused to null focus occurs', () => {
    const store = createSpatialEntityStore({ focusedId: 'initial-target' });

    const { rerender } = renderHook<void, UseNeighbourhoodStoreSyncParams>(
      (props) => useNeighbourhoodStoreSync(props),
      {
        initialProps: {
          ...createParams(store),
          urlFocusSlug: 'initial-target',
          hasExplicitFocus: true,
        },
      },
    );

    expect(store.getState().focusedId).toBe('initial-target');

    act(() => {
      rerender({
        ...createParams(store),
        urlFocusSlug: null,
        hasExplicitFocus: false,
      });
    });

    expect(store.getState().focusedId).toBeNull();
  });

  it('does NOT call setFocused during render execution, and clears focusedId to null in effect when isExplicitLocation is true without focus slug', () => {
    const store = createSpatialEntityStore({ focusedId: 'lingering-focus' });
    let focusedDuringRender: string | null = 'not-called';
    const originalSetFocused = store.getState().setFocused;
    const setFocusedSpy = vi.fn((id: string | null) => {
      originalSetFocused(id);
    });
    store.setState({ setFocused: setFocusedSpy });

    function TestComponent() {
      useNeighbourhoodStoreSync({
        ...createParams(store),
        isExplicitLocation: true,
        urlFocusSlug: null,
        hasExplicitFocus: false,
      });
      focusedDuringRender = store.getState().focusedId;
      expect(setFocusedSpy).not.toHaveBeenCalled();
      return null;
    }

    render(<TestComponent />);

    expect(focusedDuringRender).toBe('lingering-focus');
    expect(setFocusedSpy).toHaveBeenCalledWith(null);
    expect(store.getState().focusedId).toBeNull();
  });

  it('syncs selected IDs to store when urlSelectedEntities are provided', () => {
    const store = createSpatialEntityStore();
    const selected = [
      { id: 'alpha', name: 'Alpha', type: 'star' as const, position: [1, 1, 1] as [number, number, number] },
      { id: 'beta', name: 'Beta', type: 'star' as const, position: [2, 2, 2] as [number, number, number] },
    ];

    renderHook(() =>
      useNeighbourhoodStoreSync({
        ...createParams(store),
        urlSelectedEntities: selected,
        hasExplicitSelection: true,
      }),
    );

    expect(store.getState().selectedIds.has('alpha')).toBe(true);
    expect(store.getState().selectedIds.has('beta')).toBe(true);
  });

  it('registers every missing entity from urlSelectedEntities into store.entities before calling setSelectedIds', () => {
    const store = createSpatialEntityStore();
    const existingEntity = {
      id: 'gaia-2452378776434477184',
      name: 'Tau Ceti',
      classification: 'stellar-system' as const,
      position: [3.15, 1.54, -1.0] as [number, number, number],
    };
    store.getState().registerEntity(existingEntity);

    const callOrder: string[] = [];
    const origRegister = store.getState().registerEntity;
    const origSetSelectedIds = store.getState().setSelectedIds;
    store.setState({
      registerEntity: vi.fn((entity) => {
        callOrder.push(`register:${entity.id}`);
        origRegister(entity);
      }),
      setSelectedIds: vi.fn((ids) => {
        callOrder.push('setSelectedIds');
        origSetSelectedIds(ids);
      }),
    });

    const urlSelectedEntities = [
      existingEntity,
      {
        id: 'gaia-5164707970261890560',
        name: 'Epsilon Eridani',
        classification: 'stellar-system' as const,
        position: [1.9, -2.5, -0.7] as [number, number, number],
      },
      {
        id: 'gaia-6427464123776727168',
        name: 'Delta Pavonis',
        classification: 'stellar-system' as const,
        position: [2.1, -3.5, -4.4] as [number, number, number],
      },
      {
        id: 'gaia-4847957293278177024',
        name: '82 G. Eridani',
        classification: 'stellar-system' as const,
        position: [1.2, -4.8, -3.5] as [number, number, number],
      },
      {
        id: 'gaia-3195919528989223040',
        name: '40 Eridani',
        classification: 'stellar-system' as const,
        position: [3.85, -2.1, -2.5] as [number, number, number],
      },
    ];

    renderHook(() =>
      useNeighbourhoodStoreSync({
        ...createParams(store),
        urlSelectedEntities,
        hasExplicitSelection: true,
      }),
    );

    expect(Object.keys(store.getState().entities)).toHaveLength(5);
    for (const entity of urlSelectedEntities) {
      expect(store.getState().entities[entity.id]).toEqual(entity);
      expect(store.getState().selectedIds.has(entity.id)).toBe(true);
    }
    expect(callOrder).toEqual([
      'register:gaia-5164707970261890560',
      'register:gaia-6427464123776727168',
      'register:gaia-4847957293278177024',
      'register:gaia-3195919528989223040',
      'setSelectedIds',
    ]);
  });

  it('syncs apertureIds when liveApertureRadius is null', () => {
    const store = createSpatialEntityStore();
    const apertureIds = new Set(['entity-1', 'entity-2']);

    renderHook(() =>
      useNeighbourhoodStoreSync({
        ...createParams(store),
        apertureIds,
        liveApertureRadius: null,
      }),
    );

    expect(store.getState().apertureIds).toEqual(apertureIds);
  });

  it('preserves pendingCenterSlug across URL sync for GalacticCameraController, and clears it when focus clears from truthy to null', () => {
    const store = createSpatialEntityStore();
    useCameraStore.setState({ pendingCenterSlug: 'sirius' });

    const { rerender } = renderHook<void, UseNeighbourhoodStoreSyncParams>(
      (props) => useNeighbourhoodStoreSync(props),
      {
        initialProps: {
          ...createParams(store),
          actualUrlFocusSlug: null,
        },
      },
    );

    expect(useCameraStore.getState().pendingCenterSlug).toBe('sirius');

    act(() => {
      rerender({
        ...createParams(store),
        actualUrlFocusSlug: 'sirius',
      });
    });
    expect(useCameraStore.getState().pendingCenterSlug).toBe('sirius');

    act(() => {
      rerender({
        ...createParams(store),
        actualUrlFocusSlug: null,
      });
    });
    expect(useCameraStore.getState().pendingCenterSlug).toBeNull();
  });

  it('upgrades an existing non-sol [0, 0, 0] placeholder entity in store when urlSelectedEntities arrives with real coordinates', () => {
    const store = createSpatialEntityStore();
    store.getState().registerEntity({
      id: 'hip-24436',
      name: 'Rigel',
      classification: 'stellar-system',
      position: [0, 0, 0],
    });
    store.getState().registerEntity({
      id: 'sol',
      name: 'Sol',
      classification: 'star',
      position: [0, 0, 0],
    });

    const registerSpy = vi.fn(store.getState().registerEntity);
    store.setState({ registerEntity: registerSpy });

    const upgradedRigel = {
      id: 'hip-24436',
      name: 'Rigel',
      classification: 'stellar-system' as const,
      position: [220, -110, -80] as [number, number, number],
      spectralType: 'B8Ia',
    };
    const solEntity = {
      id: 'sol',
      name: 'Sol',
      classification: 'star' as const,
      position: [0, 0, 0] as [number, number, number],
    };

    renderHook(() =>
      useNeighbourhoodStoreSync({
        ...createParams(store),
        urlSelectedEntities: [upgradedRigel, solEntity],
        hasExplicitSelection: true,
      }),
    );

    expect(registerSpy).toHaveBeenCalledTimes(1);
    expect(registerSpy).toHaveBeenCalledWith(upgradedRigel);
    expect(store.getState().entities['hip-24436']).toEqual(upgradedRigel);
    expect(store.getState().entities['sol']?.position).toEqual([0, 0, 0]);
  });
});
