import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { useRouter, useSearch } from '@tanstack/react-router';
import { SpatialEntityProvider } from '../components/canvas/entity/SpatialEntityProvider';
import { createSpatialEntityStore } from '../components/canvas/entity/SpatialEntityStore';
import { SOL_REFERENCE_TARGET } from '../config/referenceTargets';
import { clearDetailsRepositoryCache, seedDetailRecord } from '../data/detailsRepository';
import { useApertureStore } from '../stores/useApertureStore';
import { useCameraStore } from '../stores/useCameraStore';
import { useCanvasStageStore } from '../stores/useCanvasStageStore';
import { useUIStore } from '../stores/useUIStore';
import type { CompactSearchEntry } from '../utils/compactDataTypes';
import { useGalaxyViewModel } from './useGalaxyViewModel';

vi.mock('@tanstack/react-router', () => ({
  useSearch: vi.fn(() => ({})),
  useRouter: vi.fn(() => undefined),
}));

const corpus: CompactSearchEntry[] = [
  { i: SOL_REFERENCE_TARGET.id, n: 'Sol', p: [0, 0, 0], m: [-26.74, 'G2V', 8, 1] },
  { i: 'sys-alpha', n: 'Alpha Star', p: [120, -40, 20], m: [1.5, 'K1V', 2, 1] },
  { i: 'co-miville-99', n: 'Cloud 99', k: 5, p: [1400, 0, 0] },
];

describe('useGalaxyViewModel', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(useRouter).mockReturnValue(undefined as never);
    vi.mocked(useSearch).mockReturnValue({});
    clearDetailsRepositoryCache();
    useCameraStore.getState().reset();
    useCanvasStageStore.getState().resetCanvasStageStore();
    useApertureStore.getState().resetApertureStore();
    useUIStore.getState().resetUI();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    clearDetailsRepositoryCache();
    useCameraStore.getState().reset();
    useCanvasStageStore.getState().resetCanvasStageStore();
    useApertureStore.getState().resetApertureStore();
    useUIStore.getState().resetUI();
  });

  it('resolves poseMode, center coordinates unwrapping truePosition, and focused details across URL focus hydration', () => {
    const store = createSpatialEntityStore();
    store.getState().registerEntity({
      id: 'co-miville-99',
      name: 'Cloud 99',
      classification: 'nebula',
      position: [0.68, 0, 0],
      data: {
        isAnchorClamped: true,
        truePosition: [1.4, 0, 0],
      },
    });
    seedDetailRecord('co-miville-99', {
      kind: 'structure',
      record: {
        id: 'co-miville-99',
        name: 'Cloud 99',
        type: 'InterstellarMedium',
        x: 1400,
        y: 0,
        z: 0,
        dist: 1400,
        radiusPc: 120,
        designations: ['Cloud 99'],
        description: 'Molecular cloud',
      },
    });

    const { result, unmount } = renderHook(
      () =>
        useGalaxyViewModel({
          initialCorpus: corpus,
          locationPathname: '/galaxy',
          locationSearch: '?pose=solar-quadrant&focus=co-miville-99',
        }),
      {
        wrapper: ({ children }) => <SpatialEntityProvider store={store}>{children}</SpatialEntityProvider>,
      },
    );

    expect(result.current.poseMode).toBe('solar-quadrant');
    expect(result.current.focusedDetails?.id).toBe('co-miville-99');
    expect(result.current.resolvedCenterCoordinates).toBeUndefined();
    expect(useApertureStore.getState().focusedOverrideEntity?.id).toBe('co-miville-99');

    const sceneStore = createSpatialEntityStore();
    act(() => {
      useCanvasStageStore.getState().setActiveSceneStore(sceneStore);
    });

    act(() => {
      result.current.handleHoverEntity('co-miville-99');
    });
    expect(store.getState().hoveredId).toBe('co-miville-99');
    expect(sceneStore.getState().hoveredId).toBe('co-miville-99');

    unmount();
    expect(useApertureStore.getState().focusedOverrideEntity).toBeNull();
  });

  it('routes star-system inspections to /neighbourhood and structure inspections to /galaxy?focus=', () => {
    const navigate = vi.fn();
    vi.mocked(useRouter).mockReturnValue({ navigate } as never);
    const store = createSpatialEntityStore();

    const { result } = renderHook(
      () =>
        useGalaxyViewModel({
          initialCorpus: corpus,
          locationPathname: '/galaxy',
          locationSearch: '?center=co-miville-99',
        }),
      {
        wrapper: ({ children }) => <SpatialEntityProvider store={store}>{children}</SpatialEntityProvider>,
      },
    );

    expect(result.current.resolvedCenterCoordinates?.[0]).toBeCloseTo(1.4, 12);
    expect(result.current.resolvedCenterCoordinates?.[1]).toBe(0);
    expect(result.current.resolvedCenterCoordinates?.[2]).toBe(0);

    act(() => {
      result.current.handleInspectEntity('sys-alpha');
    });
    expect(navigate).toHaveBeenCalledWith({
      to: '/neighbourhood',
      search: { center: 'sys-alpha', focus: 'sys-alpha' },
    });

    act(() => {
      result.current.handleInspectEntity('co-miville-99');
    });
    expect(navigate).toHaveBeenCalledTimes(2);
    expect(useCameraStore.getState().canvasFocusedSlugs.has('co-miville-99')).toBe(true);
  });

  it('updates ?center with replace: true on handlePanCommit and toggles suppressCenterTransition on matching URL echo', () => {
    const navigate = vi.fn().mockResolvedValue(undefined);
    vi.mocked(useRouter).mockReturnValue({
      navigate,
      state: { location: { pathname: '/galaxy', search: { center: 'sol' } } },
    } as never);
    const store = createSpatialEntityStore();

    const { result, rerender } = renderHook(
      ({ search }: { search: string }) =>
        useGalaxyViewModel({
          initialCorpus: corpus,
          locationPathname: '/galaxy',
          locationSearch: search,
        }),
      {
        initialProps: { search: '?center=sol' },
        wrapper: ({ children }) => <SpatialEntityProvider store={store}>{children}</SpatialEntityProvider>,
      },
    );

    expect(result.current.suppressCenterTransition).toBe(false);

    act(() => {
      result.current.handlePanCommit([1.24, -0.51, 0.12]);
    });

    expect(navigate).toHaveBeenCalledTimes(1);
    const navCall = navigate.mock.calls[0]?.[0] as {
      to: string;
      replace: boolean;
      search: (prev: Record<string, string>) => Record<string, string>;
    };
    expect(navCall.to).toBe('.');
    expect(navCall.replace).toBe(true);
    expect(navCall.search({ center: 'sol', pose: 'landing' })).toEqual({
      center: '1.2,-0.5,0.1',
      pose: 'landing',
    });

    rerender({ search: '?center=1.2,-0.5,0.1' });
    expect(result.current.suppressCenterTransition).toBe(true);
  });
});
