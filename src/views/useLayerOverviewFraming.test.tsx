import { describe, expect, it, beforeEach, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { SOL_REFERENCE_TARGET } from '../config/referenceTargets';
import type { AppRouterAdapter } from '../hooks/useSpaLocation';
import { resolveActiveLayerCard } from '../services/layerCardService';
import { useCameraStore } from '../stores/useCameraStore';
import { useUIStore } from '../stores/useUIStore';
import type { DatasetLayerManifest } from '../types/datasetLayers';
import type { CompactSearchEntry } from '../utils/compactDataTypes';
import {
  computeCeilingMaxCameraDistancePc,
  getDeviceTierBudget,
} from '../services/deviceTierService';
import { computeEarthSkyFraming } from '../utils/earthSkyFraming';
import { useLayerOverviewFraming, type UseLayerOverviewFramingParams } from './useLayerOverviewFraming';

const MULTI_STAR_LAYER: DatasetLayerManifest = {
  layerId: 'canon-project-hail-mary',
  title: 'Hail Mary',
  kind: 'fictional-canon',
  description: 'Multi-star tour',
  version: 1,
  entries: {
    'gaia-2452378776434477184': {
      targetId: 'gaia-2452378776434477184',
      targetType: 'system',
      systemId: 'gaia-2452378776434477184',
      text: 'Tau Ceti system',
      order: 1,
    },
    'gaia-5853498713190525696': {
      targetId: 'gaia-5853498713190525696',
      targetType: 'system',
      systemId: 'gaia-5853498713190525696',
      text: 'Alpha Centauri system',
      order: 2,
    },
    'gaia-5164707970261890560': {
      targetId: 'gaia-5164707970261890560',
      targetType: 'system',
      systemId: 'gaia-5164707970261890560',
      text: 'Epsilon Eridani system',
      order: 3,
    },
  },
};

const SOLAR_TOUR_LAYER: DatasetLayerManifest = {
  layerId: 'overlay-terrestrial-tour',
  title: 'Terrestrial Worlds',
  kind: 'scientific-overlay',
  description: 'Rocky worlds of Sol',
  version: 1,
  entries: {
    earth: {
      targetId: 'earth',
      targetType: 'planet',
      systemId: SOL_REFERENCE_TARGET.id,
      text: 'Home planet',
      order: 1,
    },
    mars: {
      targetId: 'mars',
      targetType: 'planet',
      systemId: SOL_REFERENCE_TARGET.id,
      text: 'Fourth planet',
      order: 2,
    },
  },
};

const MOON_TOUR_LAYER: DatasetLayerManifest = {
  layerId: 'overlay-galilean-moons',
  title: 'Galilean Moons',
  kind: 'scientific-overlay',
  description: 'Moons orbiting Jupiter',
  version: 1,
  entries: {
    io: {
      targetId: 'io',
      targetType: 'moon',
      systemId: SOL_REFERENCE_TARGET.id,
      parentBodyId: 'jupiter',
      text: 'Volcanic moon',
      order: 1,
    },
    europa: {
      targetId: 'europa',
      targetType: 'moon',
      systemId: SOL_REFERENCE_TARGET.id,
      parentBodyId: 'jupiter',
      text: 'Icy ocean moon',
      order: 2,
    },
  },
};

const BASE_CORPUS: readonly CompactSearchEntry[] = [
  { i: 'sol', k: 1, n: 'Sol', p: [0, 0, 0], z: 1 },
  { i: 'earth', k: 2, n: 'Earth', s: 'sol', z: 1 },
  { i: 'mars', k: 2, n: 'Mars', s: 'sol', z: 1 },
  { i: 'jupiter', k: 2, n: 'Jupiter', s: 'sol', z: 1 },
  { i: 'io', k: 3, n: 'Io', s: 'sol', z: 1 },
  { i: 'europa', k: 3, n: 'Europa', s: 'sol', z: 1 },
  { i: 'gaia-2452378776434477184', k: 1, n: 'Tau Ceti', p: [3.65, -0.5, 0.2] },
  { i: 'gaia-5853498713190525696', k: 1, n: 'Alpha Centauri', p: [-0.45, -1.1, -0.7] },
];

const EXPANDED_CORPUS: readonly CompactSearchEntry[] = [
  ...BASE_CORPUS,
  { i: 'gaia-5164707970261890560', k: 1, n: 'Epsilon Eridani', p: [12.5, 8.2, -9.4] },
];

const ALL_LAYERS: readonly DatasetLayerManifest[] = [
  MULTI_STAR_LAYER,
  SOLAR_TOUR_LAYER,
  MOON_TOUR_LAYER,
];

function buildParams(
  overrides: Partial<UseLayerOverviewFramingParams> = {},
): UseLayerOverviewFramingParams {
  const pathname = overrides.pathname ?? '/discover';
  const search = overrides.search ?? '?select=layer:project-hail-mary&layer=project-hail-mary';
  const corpus = overrides.corpus ?? BASE_CORPUS;
  const loadedLayers = overrides.loadedLayers ?? ALL_LAYERS;
  const layerParam = new URLSearchParams(search).get('layer');
  const activeLayerCard =
    overrides.activeLayerCard !== undefined
      ? overrides.activeLayerCard
      : resolveActiveLayerCard({
          layerParam,
          currentPathname: pathname,
          currentSearch: search,
          corpus,
          layers: loadedLayers,
        });

  return {
    isDiscover: overrides.isDiscover ?? true,
    activeLayerCard,
    loadedLayers,
    corpus,
    isCorpusLoading: overrides.isCorpusLoading,
    pathname,
    search,
    router: overrides.router,
  };
}

describe('useLayerOverviewFraming', () => {
  beforeEach(() => {
    useCameraStore.getState().reset();
    useUIStore.getState().resetUI();
    Object.defineProperty(window, 'innerWidth', { value: 1440, configurable: true });
    Object.defineProperty(window, 'innerHeight', { value: 900, configurable: true });
  });

  it('dispatches requestSearchFrame on Overview and honours viewportSafeRect', () => {
    const { unmount } = renderHook(
      (props: UseLayerOverviewFramingParams) => useLayerOverviewFraming(props),
      { initialProps: buildParams({ corpus: EXPANDED_CORPUS }) },
    );

    const fullViewportFrame = useCameraStore.getState().pendingSearchFrame;
    expect(fullViewportFrame).not.toBeNull();
    expect(fullViewportFrame?.target.every(Number.isFinite)).toBe(true);
    expect(fullViewportFrame?.distance).toBeGreaterThan(0);
    unmount();

    useCameraStore.getState().reset();
    useUIStore.getState().setViewportSafeRect({
      top: 72,
      right: 0,
      bottom: 0,
      left: 520,
      width: 920,
      height: 828,
      bypass: false,
    });

    renderHook(
      (props: UseLayerOverviewFramingParams) => useLayerOverviewFraming(props),
      { initialProps: buildParams({ corpus: EXPANDED_CORPUS }) },
    );

    const safeRectFrame = useCameraStore.getState().pendingSearchFrame;
    expect(safeRectFrame).not.toBeNull();
    expect(safeRectFrame?.distance).toBeGreaterThan(fullViewportFrame!.distance);
  });

  it('does not re-dispatch requestSearchFrame on rerender unless corpus hydration increases matchCount', () => {
    const requestSpy = vi.spyOn(useCameraStore.getState(), 'requestSearchFrame');

    const { rerender } = renderHook(
      (props: UseLayerOverviewFramingParams) => useLayerOverviewFraming(props),
      { initialProps: buildParams({ corpus: BASE_CORPUS }) },
    );

    expect(requestSpy).toHaveBeenCalledTimes(1);

    rerender(
      buildParams({
        corpus: BASE_CORPUS,
        search: '?select=layer:project-hail-mary&layer=project-hail-mary&extra=1',
      }),
    );
    expect(requestSpy).toHaveBeenCalledTimes(1);

    rerender(buildParams({ corpus: EXPANDED_CORPUS }));
    expect(requestSpy).toHaveBeenCalledTimes(2);
    requestSpy.mockRestore();
  });

  it('resets tracking on overview to item transition and re-frames when returning to overview', () => {
    const requestSpy = vi.spyOn(useCameraStore.getState(), 'requestSearchFrame');

    const { rerender } = renderHook(
      (props: UseLayerOverviewFramingParams) => useLayerOverviewFraming(props),
      { initialProps: buildParams() },
    );
    expect(requestSpy).toHaveBeenCalledTimes(1);

    rerender(
      buildParams({
        search: '?select=layer:project-hail-mary&layer=project-hail-mary:tau-ceti',
      }),
    );
    expect(requestSpy).toHaveBeenCalledTimes(1);

    rerender(buildParams());
    expect(requestSpy).toHaveBeenCalledTimes(2);
    requestSpy.mockRestore();
  });

  it('navigates with markSearchFocusForViewTransition when enter-scale resolves to system or planet discover route', () => {
    const navigateSpy = vi.fn().mockResolvedValue(undefined);
    const router = { navigate: navigateSpy } as unknown as AppRouterAdapter;

    const { rerender } = renderHook(
      (props: UseLayerOverviewFramingParams) => useLayerOverviewFraming(props),
      {
        initialProps: buildParams({
          search: '?select=layer:terrestrial-tour&layer=terrestrial-tour',
          router,
        }),
      },
    );

    expect(useCameraStore.getState().pendingViewTransitionFocus).toBe(true);
    expect(navigateSpy).toHaveBeenCalledWith({
      href: '/discover/system/sol?select=layer:terrestrial-tour&layer=terrestrial-tour',
    });

    useCameraStore.getState().reset();
    navigateSpy.mockClear();

    rerender(
      buildParams({
        search: '?select=layer:galilean-moons&layer=galilean-moons',
        router,
      }),
    );

    expect(useCameraStore.getState().pendingViewTransitionFocus).toBe(true);
    expect(navigateSpy).toHaveBeenCalledWith({
      href: '/discover/planet/jupiter?select=layer:galilean-moons&layer=galilean-moons',
    });

    navigateSpy.mockClear();
    rerender(
      buildParams({
        pathname: '/discover/planet/jupiter',
        search: '?select=layer:galilean-moons&layer=galilean-moons',
        router,
      }),
    );
    expect(navigateSpy).not.toHaveBeenCalled();
  });

  it('queues requestSearchFrame and navigates back to /discover when multi-star Overview resolves on /discover/system/tau-ceti', () => {
    const navigateSpy = vi.fn().mockResolvedValue(undefined);
    const router = { navigate: navigateSpy } as unknown as AppRouterAdapter;

    renderHook(
      (props: UseLayerOverviewFramingParams) => useLayerOverviewFraming(props),
      {
        initialProps: buildParams({
          pathname: '/discover/system/tau-ceti',
          search: '?select=layer:project-hail-mary&layer=project-hail-mary',
          router,
        }),
      },
    );

    expect(useCameraStore.getState().pendingSearchFrame).not.toBeNull();
    expect(useCameraStore.getState().pendingViewTransitionFocus).toBe(true);
    expect(navigateSpy).toHaveBeenCalledWith({
      href: '/discover?select=layer:project-hail-mary&layer=project-hail-mary',
    });
  });

  it('defers requestSearchFrame while isCameraTransitioning is true and cleans up on unmount', () => {
    useUIStore.setState({ isCameraTransitioning: true });

    const { unmount } = renderHook(
      (props: UseLayerOverviewFramingParams) => useLayerOverviewFraming(props),
      { initialProps: buildParams() },
    );

    expect(useCameraStore.getState().pendingSearchFrame).toBeNull();

    act(() => {
      useUIStore.setState({ isCameraTransitioning: false });
    });

    expect(useCameraStore.getState().pendingSearchFrame).not.toBeNull();
    unmount();

    useCameraStore.getState().reset();
    useUIStore.setState({ isCameraTransitioning: true });

    const second = renderHook(
      (props: UseLayerOverviewFramingParams) => useLayerOverviewFraming(props),
      { initialProps: buildParams() },
    );

    expect(useCameraStore.getState().pendingSearchFrame).toBeNull();
    second.unmount();

    act(() => {
      useUIStore.setState({ isCameraTransitioning: false });
    });

    expect(useCameraStore.getState().pendingSearchFrame).toBeNull();
  });

  it('forwards direction, up, and unlockOrthographic to requestSearchFrame for earth-sky layers', () => {
    const earthSkyLayer: DatasetLayerManifest = {
      ...MULTI_STAR_LAYER,
      layerId: 'overlay-earth-sky-tour',
      overviewCamera: { mode: 'earth-sky' },
    };
    const requestSpy = vi.spyOn(useCameraStore.getState(), 'requestSearchFrame');

    renderHook(
      (props: UseLayerOverviewFramingParams) => useLayerOverviewFraming(props),
      {
        initialProps: buildParams({
          loadedLayers: [...ALL_LAYERS, earthSkyLayer],
          corpus: EXPANDED_CORPUS,
          search: '?select=layer:earth-sky-tour&layer=earth-sky-tour',
        }),
      },
    );

    expect(requestSpy).toHaveBeenCalledTimes(1);
    const pending = useCameraStore.getState().pendingSearchFrame;
    expect(pending).not.toBeNull();
    expect(pending?.direction).toBeDefined();
    expect(pending?.up).toBeDefined();
    expect(pending?.unlockOrthographic).toBe(true);
    expect(requestSpy).toHaveBeenCalledWith(
      pending?.target,
      pending?.distance,
      {
        direction: pending?.direction,
        up: pending?.up,
        unlockOrthographic: true,
      },
    );
    requestSpy.mockRestore();
  });

  it('calls requestSearchFrame with two arguments when layer overviewCamera is omitted', () => {
    const requestSpy = vi.spyOn(useCameraStore.getState(), 'requestSearchFrame');

    renderHook(
      (props: UseLayerOverviewFramingParams) => useLayerOverviewFraming(props),
      {
        initialProps: buildParams({
          corpus: EXPANDED_CORPUS,
        }),
      },
    );

    expect(requestSpy).toHaveBeenCalledTimes(1);
    expect(requestSpy.mock.calls[0]).toHaveLength(2);
    expect(useCameraStore.getState().pendingSearchFrame?.direction).toBeUndefined();
    expect(useCameraStore.getState().pendingSearchFrame?.up).toBeUndefined();
    expect(useCameraStore.getState().pendingSearchFrame?.unlockOrthographic).toBeUndefined();
    requestSpy.mockRestore();
  });

  it('waits while isCorpusLoading is true with partial 2-star corpus and frames full 9-star earth-sky corpus once loaded', () => {
    const nineStars: readonly CompactSearchEntry[] = [
      { i: 'star-1', k: 1, n: 'Star 1', p: [40, -10, 5] },
      { i: 'star-2', k: 1, n: 'Star 2', p: [45, 12, -8] },
      { i: 'star-3', k: 1, n: 'Star 3', p: [60, 28, 18] },
      { i: 'star-4', k: 1, n: 'Star 4', p: [80, -32, -22] },
      { i: 'star-5', k: 1, n: 'Star 5', p: [110, 18, 25] },
      { i: 'star-6', k: 1, n: 'Star 6', p: [130, -24, 30] },
      { i: 'star-7', k: 1, n: 'Star 7', p: [160, 42, -35] },
      { i: 'star-8', k: 1, n: 'Star 8', p: [190, -50, 12] },
      { i: 'star-9', k: 1, n: 'Star 9', p: [220, 15, -45] },
    ];
    const nineStarEntries = Object.fromEntries(
      nineStars.map((star, index) => [
        star.i,
        {
          targetId: star.i,
          targetType: 'system' as const,
          systemId: star.i,
          text: `Star ${index + 1}`,
          order: index + 1,
        },
      ]),
    );
    const nineStarEarthSkyLayer: DatasetLayerManifest = {
      layerId: 'overlay-nine-star-sky',
      title: 'Nine Star Constellation',
      kind: 'scientific-overlay',
      description: 'Earth-sky constellation tour',
      version: 1,
      overviewCamera: { mode: 'earth-sky' },
      entries: nineStarEntries,
    };

    const partialCorpus = nineStars.slice(0, 2);
    const fullCorpus = nineStars;
    const maxDistance = computeCeilingMaxCameraDistancePc(getDeviceTierBudget());
    const partialExpected = computeEarthSkyFraming(
      partialCorpus.map((s) => s.p!),
      { viewportWidth: 1440, viewportHeight: 900, maxDistance },
    )!;
    const fullExpected = computeEarthSkyFraming(
      fullCorpus.map((s) => s.p!),
      { viewportWidth: 1440, viewportHeight: 900, maxDistance },
    )!;

    const requestSpy = vi.spyOn(useCameraStore.getState(), 'requestSearchFrame');

    const { rerender } = renderHook(
      (props: UseLayerOverviewFramingParams) => useLayerOverviewFraming(props),
      {
        initialProps: buildParams({
          loadedLayers: [...ALL_LAYERS, nineStarEarthSkyLayer],
          corpus: partialCorpus,
          isCorpusLoading: true,
          search: '?select=layer:nine-star-sky&layer=nine-star-sky',
        }),
      },
    );

    expect(requestSpy).not.toHaveBeenCalled();
    expect(useCameraStore.getState().pendingSearchFrame).toBeNull();

    rerender(
      buildParams({
        loadedLayers: [...ALL_LAYERS, nineStarEarthSkyLayer],
        corpus: fullCorpus,
        isCorpusLoading: false,
        search: '?select=layer:nine-star-sky&layer=nine-star-sky',
      }),
    );

    expect(requestSpy).toHaveBeenCalledTimes(1);
    const pending = useCameraStore.getState().pendingSearchFrame;
    expect(pending).not.toBeNull();
    expect(pending?.target).toEqual(fullExpected.target);
    expect(pending?.distance).toBeCloseTo(fullExpected.distance, 4);
    expect(pending?.direction).toEqual(fullExpected.direction);
    expect(pending?.up).toEqual(fullExpected.up);
    expect(pending?.unlockOrthographic).toBe(true);
    expect(pending?.distance).not.toBeCloseTo(partialExpected.distance, 1);
    requestSpy.mockRestore();
  });

  it('restores Galactic up = [0, 0, 1] when exiting an earth-sky layer via close or leaving Discover, but preserves tilted up across constellation stops', () => {
    const earthSkyLayer: DatasetLayerManifest = {
      ...MULTI_STAR_LAYER,
      layerId: 'overlay-earth-sky-tour',
      overviewCamera: { mode: 'earth-sky' },
    };

    const { rerender } = renderHook(
      (props: UseLayerOverviewFramingParams) => useLayerOverviewFraming(props),
      {
        initialProps: buildParams({
          loadedLayers: [...ALL_LAYERS, earthSkyLayer],
          corpus: EXPANDED_CORPUS,
          search: '?select=layer:earth-sky-tour&layer=earth-sky-tour',
        }),
      },
    );

    // Simulate camera settling to tilted earth-sky pose
    act(() => {
      useCameraStore.getState().clearSearchFrame();
      useCameraStore.getState().setCameraPose({
        position: [10, 20, 30],
        target: [15, 5, 2],
        up: [0.2, 0.8, 0.5],
        focalDistance: 25,
      });
    });

    // Stepping into stop mode must NOT reset up
    rerender(
      buildParams({
        loadedLayers: [...ALL_LAYERS, earthSkyLayer],
        corpus: EXPANDED_CORPUS,
        search: '?select=layer:earth-sky-tour&layer=earth-sky-tour:tau-ceti',
      }),
    );
    expect(useCameraStore.getState().pendingSearchFrame).toBeNull();

    // Closing LayerCard restores Galactic up = [0, 0, 1]
    rerender(
      buildParams({
        loadedLayers: [...ALL_LAYERS, earthSkyLayer],
        corpus: EXPANDED_CORPUS,
        search: '',
      }),
    );
    expect(useCameraStore.getState().pendingSearchFrame).toMatchObject({
      target: [15, 5, 2],
      distance: 25,
      up: [0, 0, 1],
    });
  });

  it('does not dispatch up reset when exiting an earth-sky layer while orthographic/locked, nor on cold mount without active layer', () => {
    // Cold mount on /neighbourhood with INITIAL_CAMERA_STATE.up = [0, 1, 0]
    renderHook(
      (props: UseLayerOverviewFramingParams) => useLayerOverviewFraming(props),
      {
        initialProps: buildParams({
          isDiscover: false,
          pathname: '/neighbourhood',
          search: '',
        }),
      },
    );
    expect(useCameraStore.getState().pendingSearchFrame).toBeNull();

    // Locked orthographic view stays untouched
    const earthSkyLayer: DatasetLayerManifest = {
      ...MULTI_STAR_LAYER,
      layerId: 'overlay-earth-sky-tour',
      overviewCamera: { mode: 'earth-sky' },
    };
    const { rerender } = renderHook(
      (props: UseLayerOverviewFramingParams) => useLayerOverviewFraming(props),
      {
        initialProps: buildParams({
          loadedLayers: [...ALL_LAYERS, earthSkyLayer],
          corpus: EXPANDED_CORPUS,
          search: '?select=layer:earth-sky-tour&layer=earth-sky-tour',
        }),
      },
    );

    act(() => {
      useCameraStore.getState().clearSearchFrame();
      useCameraStore.getState().setLocked(true);
      useCameraStore.getState().setCameraPose({
        position: [0, 0, 50],
        target: [0, 0, 0],
        up: [0, 1, 0],
        focalDistance: 50,
      });
    });

    rerender(
      buildParams({
        isDiscover: false,
        pathname: '/neighbourhood',
        loadedLayers: [...ALL_LAYERS, earthSkyLayer],
        corpus: EXPANDED_CORPUS,
        search: '',
      }),
    );
    expect(useCameraStore.getState().pendingSearchFrame).toBeNull();
  });
});
