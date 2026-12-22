import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { createElement } from 'react';
import { render, screen, act } from '@testing-library/react';
import * as THREE from 'three';
import { CrossScaleStageHost } from './CanvasLayerStageContent';
import * as crossScaleStageHelpers from './crossScaleStageHelpers';
const { resolveTargetPlaneMetadata } = crossScaleStageHelpers;
import {
  preloadSystemData,
  preloadTargetScaleEntry,
  registerSpatialViewPreloader,
} from '../../../services/navigation/scalePreloader';
import {
  getPendingSpatialNavigationTarget,
  setPendingSpatialNavigationHref,
} from '../../../utils/spatialRoute';
import { CameraTransitionProvider } from '../../canvas/instrument/useCameraTransition';
import { CameraTransitionController } from '../../canvas/instrument/cameraTransitionEngine';
import {
  clearPendingCrossScaleArrival,
  consumePendingCrossScaleArrival,
  hasPendingCrossScaleArrival,
} from '../../canvas/instrument/crossScaleArrivalState';
import {
  getCrossScaleInstrumentFade,
  resetCrossScaleInstrumentFade,
} from '../../canvas/instrument/crossScaleFadeState';
import {
  clearCrossScalePlanePreview,
  getCrossScalePlanePreviewState,
  getCrossScaleSceneScale,
  resetCrossScaleSceneScale,
} from '../../canvas/instrument/crossScaleVisualState';
import {
  SpatialEntityStoreContext,
} from '../../canvas/entity/SpatialEntityContext';
import { createSpatialEntityStore } from '../../canvas/entity/SpatialEntityStore';
import {
  CanvasRouterBridgeContext,
  type AppRouterAdapter,
} from '../../../hooks/useSpaLocation';
import { useCameraStore } from '../../../stores/useCameraStore';
import { useUIStore } from '../../../stores/useUIStore';
import { DEG_TO_RAD } from '../../../config/galacticConstants';
import * as detailsRepo from '../../../data/detailsRepository';
import {
  DEFAULT_CROSS_SCALE_CHOREOGRAPHY_CONFIG,
  GALACTIC_TO_ECLIPTIC_TILT_DEG,
  computeCrossScaleDepartureFade,
  computeCrossScaleSceneScale,
  computeCrossScaleStageDurations,
  getReferenceFrameRadius,
  resolveTargetReferencePlane,
} from '../../../utils/referenceFrameOrientation';
import { easeInQuad } from '../../../utils/cameraEasing';
import * as scalePreloader from '../../../services/navigation/scalePreloader';

let mockCamera: THREE.PerspectiveCamera;
let mockControls: {
  target: THREE.Vector3;
  enabled: boolean;
  enableDamping: boolean;
  update: ReturnType<typeof vi.fn>;
  addEventListener: ReturnType<typeof vi.fn>;
  removeEventListener: ReturnType<typeof vi.fn>;
  listeners: Record<string, Array<() => void>>;
};
const mockInvalidate = vi.fn();
const galacticSceneRenderCenters: Array<string | undefined> = [];
const frameCallbacks: Array<{ cb: (state: unknown, delta: number) => void; priority?: number }> = [];

function setMockReducedMotion(reduced: boolean) {
  Object.defineProperty(window, 'matchMedia', {
    writable: true,
    configurable: true,
    value: vi.fn().mockImplementation((query: string) => ({
      matches: reduced && query === '(prefers-reduced-motion: reduce)',
      media: query,
      onchange: null,
      addListener: vi.fn(),
      removeListener: vi.fn(),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      dispatchEvent: vi.fn(),
    })),
  });
}

vi.mock('../../canvas/scenes/GalaxySceneEntry', () => ({
  default: (props: { poseMode?: string; centerId?: string }) =>
    createElement('div', {
      'data-testid': 'mock-galaxy-scene',
      'data-pose-mode': props.poseMode,
      'data-center-id': props.centerId,
    }),
  GalaxySceneContent: (props: { poseMode?: string; centerId?: string }) =>
    createElement('div', {
      'data-testid': 'mock-galaxy-scene',
      'data-pose-mode': props.poseMode,
      'data-center-id': props.centerId,
    }),
}));

vi.mock('../../canvas/scenes/GalacticSceneEntry', () => ({
  default: (props: { centerId?: string }) => {
    galacticSceneRenderCenters.push(props.centerId);
    return createElement('div', {
      'data-testid': 'mock-galactic-scene',
      'data-center-id': props.centerId,
    });
  },
  GalacticSceneContent: (props: { centerId?: string }) => {
    galacticSceneRenderCenters.push(props.centerId);
    return createElement('div', {
      'data-testid': 'mock-galactic-scene',
      'data-center-id': props.centerId,
    });
  },
}));

vi.mock('../../canvas/scenes/SystemSceneEntry', () => ({
  default: (props: { systemId?: string; centerId?: string }) =>
    createElement('div', {
      'data-testid': 'mock-system-scene',
      'data-system-id': props.systemId,
      'data-center-id': props.centerId,
    }),
  SystemSceneContent: (props: { systemId?: string; centerId?: string }) =>
    createElement('div', {
      'data-testid': 'mock-system-scene',
      'data-system-id': props.systemId,
      'data-center-id': props.centerId,
    }),
}));

vi.mock('../../canvas/scenes/PlanetarySceneEntry', () => ({
  default: (props: { planetId?: string }) =>
    createElement('div', {
      'data-testid': 'mock-planetary-scene',
      'data-planet-id': props.planetId,
    }),
  PlanetarySceneContent: (props: { planetId?: string }) =>
    createElement('div', {
      'data-testid': 'mock-planetary-scene',
      'data-planet-id': props.planetId,
    }),
}));

vi.mock('@react-three/fiber', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@react-three/fiber')>();
  return {
    ...actual,
    useFrame: (cb: (state: unknown, delta: number) => void, priority?: number) => {
      frameCallbacks.push({ cb, priority });
    },
    useThree: (selector?: (s: unknown) => unknown) => {
      const state = {
        camera: mockCamera,
        controls: mockControls,
        invalidate: mockInvalidate,
        get: () => ({ camera: mockCamera, controls: mockControls }),
      };
      return selector ? selector(state) : state;
    },
  };
});

function advanceTransitionFrames(
  stepMs: number[],
  nowSpy: ReturnType<typeof vi.spyOn>,
  deltaSec = 0.05,
) {
  for (const t of stepMs) {
    nowSpy.mockReturnValue(t);
    for (const entry of [...frameCallbacks]) {
      entry.cb({ camera: mockCamera, controls: mockControls, invalidate: mockInvalidate }, deltaSec);
    }
  }
}

function advanceDuration(
  startMs: number,
  durationMs: number,
  nowSpy: ReturnType<typeof vi.spyOn>,
  stepMs = 50,
): number {
  const steps: number[] = [];
  for (let elapsed = 0; elapsed <= durationMs; elapsed += stepMs) {
    steps.push(startMs + elapsed);
  }
  if (steps[steps.length - 1] !== startMs + durationMs) {
    steps.push(startMs + durationMs);
  }
  advanceTransitionFrames(steps, nowSpy, stepMs / 1000);
  return startMs + durationMs;
}

describe('CrossScaleStageHost', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    galacticSceneRenderCenters.length = 0;
    frameCallbacks.length = 0;
    setMockReducedMotion(false);
    clearPendingCrossScaleArrival();
    resetCrossScaleInstrumentFade();
    clearCrossScalePlanePreview();
    resetCrossScaleSceneScale();
    useCameraStore.getState().reset();
    useUIStore.getState().resetUI();

    mockCamera = new THREE.PerspectiveCamera(45, 16 / 9, 0.1, 1000);
    mockCamera.position.set(0, -35, 20);
    mockCamera.up.set(0, 0, 1);
    mockCamera.lookAt(0, 0, 0);

    const listeners: Record<string, Array<() => void>> = {};
    mockControls = {
      target: new THREE.Vector3(0, 0, 0),
      enabled: true,
      enableDamping: true,
      listeners,
      update: vi.fn(),
      addEventListener: vi.fn((type: string, cb: () => void) => {
        (listeners[type] ??= []).push(cb);
      }),
      removeEventListener: vi.fn((type: string, cb: () => void) => {
        listeners[type] = (listeners[type] ?? []).filter((fn) => fn !== cb);
      }),
    };
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.useRealTimers();
    setPendingSpatialNavigationHref(null);
    registerSpatialViewPreloader(null);
    clearPendingCrossScaleArrival();
    resetCrossScaleInstrumentFade();
    clearCrossScalePlanePreview();
    resetCrossScaleSceneScale();
    setMockReducedMotion(false);
  });

  it('commits same-scale updates on neighbourhood immediately without cross-scale transition or fade', async () => {
    const preloadSpy = vi.spyOn(scalePreloader, 'preloadTargetScaleEntry');
    const { rerender } = render(
      <CameraTransitionProvider>
        <CrossScaleStageHost scope="neighbourhood" centerId="sol" isSpatialSceneMounted />
      </CameraTransitionProvider>,
    );

    const initialScene = await screen.findByTestId('mock-galactic-scene');
    expect(initialScene.getAttribute('data-center-id')).toBe('sol');

    rerender(
      <CameraTransitionProvider>
        <CrossScaleStageHost scope="neighbourhood" centerId="sirius" isSpatialSceneMounted />
      </CameraTransitionProvider>,
    );

    expect(screen.getByTestId('mock-galactic-scene').getAttribute('data-center-id')).toBe('sirius');
    expect(useUIStore.getState().isCameraTransitioning).toBe(false);
    expect(getCrossScaleInstrumentFade()).toBe(1);
    expect(hasPendingCrossScaleArrival()).toBe(false);
    expect(preloadSpy).not.toHaveBeenCalled();
  });

  it('executes 3-beat zoom-in choreography (preview expand -> tilted departure -> minSceneScale swap) on neighbourhood -> system', async () => {
    const config = DEFAULT_CROSS_SCALE_CHOREOGRAPHY_CONFIG;
    const durations = computeCrossScaleStageDurations(config);
    const nowSpy = vi.spyOn(performance, 'now').mockReturnValue(1000);
    const preloadSpy = vi
      .spyOn(scalePreloader, 'preloadTargetScaleEntry')
      .mockResolvedValue(undefined);

    const outerStore = createSpatialEntityStore();
    outerStore.getState().registerEntity({
      id: 'alpha-centauri',
      name: 'Alpha Centauri',
      position: [1.3, 0.2, -0.1],
      classification: 'star',
    });

    const { rerender } = render(
      <SpatialEntityStoreContext.Provider value={outerStore}>
        <CameraTransitionProvider>
          <CrossScaleStageHost scope="neighbourhood" centerId="sol" isSpatialSceneMounted />
        </CameraTransitionProvider>
      </SpatialEntityStoreContext.Provider>,
    );

    expect(await screen.findByTestId('mock-galactic-scene')).toBeInTheDocument();
    expect(frameCallbacks.some((entry) => entry.priority === -1)).toBe(true);

    rerender(
      <SpatialEntityStoreContext.Provider value={outerStore}>
        <CameraTransitionProvider>
          <CrossScaleStageHost
            scope="system"
            targetId="alpha-centauri"
            centerId="alpha-centauri"
            isSpatialSceneMounted
          />
        </CameraTransitionProvider>
      </SpatialEntityStoreContext.Provider>,
    );

    // Preload kicked off immediately; Beat 1 expands preview disc before camera moves
    expect(preloadSpy).toHaveBeenCalledWith('system', 'alpha-centauri');
    expect(screen.getByTestId('mock-galactic-scene')).toBeInTheDocument();
    expect(screen.queryByTestId('mock-system-scene')).toBeNull();
    expect(useUIStore.getState().isCameraTransitioning).toBe(true);

    const preview = getCrossScalePlanePreviewState();
    expect(preview.active).toBe(true);
    expect(preview.mode).toBe('expanding');
    expect(preview.position).toEqual([1.3, 0.2, -0.1]);

    // Pre-dive neighbourhood camera pose was snapshotted before Stage 1 tilted/zoomed
    const saved = useCameraStore.getState().savedNeighbourhoodCamera;
    expect(saved).not.toBeNull();
    expect(saved?.position).toEqual([0, -35, 20]);
    expect(saved?.target).toEqual([0, 0, 0]);

    // Complete Beat 1 (previewSec = 400ms) -> transitions into Beat 2 camera flight
    let t = 1000;
    act(() => {
      t = advanceDuration(t, durations.previewSec * 1000, nowSpy);
    });
    expect(getCrossScalePlanePreviewState().mode).toBe('holding');

    // Advance halfway through Beat 2 (departureSec = 1000ms)
    const cameraStartDistIn = Math.hypot(0, -35, 20);
    const startDistIn = Math.hypot(0 - 1.3, -35 - 0.2, 20 + 0.1);
    const endDistIn = Math.max(0.8, startDistIn * config.departureInDistanceMultiplier);
    act(() => {
      t = advanceDuration(t, durations.departureSec * 500, nowSpy);
    });
    expect(getCrossScaleInstrumentFade()).toBeCloseTo(
      computeCrossScaleDepartureFade(0.5, config),
      3,
    );
    // Preview plane stays at full opacity through Beat 2; camera follows easeInQuad acceleration
    expect(getCrossScalePlanePreviewState().opacity).toBe(1);
    expect(mockControls.target.x).toBeCloseTo(1.3 * easeInQuad((0.5 - 0.15) / 0.85), 2);
    expect(mockCamera.position.distanceTo(mockControls.target)).toBeCloseTo(
      cameraStartDistIn * Math.pow(endDistIn / cameraStartDistIn, easeInQuad((0.5 - 0.15) / 0.85)),
      2,
    );

    // Complete Beat 2 after flushing preload microtask
    await act(async () => {
      await Promise.resolve();
      advanceDuration(t, durations.departureSec * 500, nowSpy);
    });

    const handoffPreview = getCrossScalePlanePreviewState();
    expect(handoffPreview.active).toBe(true);
    expect(handoffPreview.mode).toBe('holding');
    expect(handoffPreview.position).toEqual([0, 0, 0]);
    expect(handoffPreview.inclinationRad).toBe(0);
    expect(handoffPreview.ascendingNodeRad).toBe(0);
    expect(handoffPreview.maxRadius).toBeCloseTo(
      getReferenceFrameRadius('system') * config.minSceneScale,
      6,
    );
    expect(handoffPreview.radiusProgress).toBe(1);
    expect(handoffPreview.opacity).toBe(1);
    expect(getCrossScaleInstrumentFade()).toBe(0);
    expect(getCrossScaleSceneScale()).toBeCloseTo(config.minSceneScale, 6);
    expect(mockControls.target.x).toBeCloseTo(1.3, 4);
    expect(mockControls.target.y).toBeCloseTo(0.2, 4);
    expect(mockControls.target.z).toBeCloseTo(-0.1, 4);

    // Orbital plane tilt applied (~60.19 deg)
    const upAfterTilt = mockCamera.up.clone().normalize();
    const expectedAngle = GALACTIC_TO_ECLIPTIC_TILT_DEG * DEG_TO_RAD;
    expect(
      Math.acos(Math.min(1, Math.max(-1, upAfterTilt.dot(new THREE.Vector3(0, 0, 1))))),
    ).toBeCloseTo(expectedAngle, 3);

    const plane = resolveTargetReferencePlane('neighbourhood', 'system');
    expect(consumePendingCrossScaleArrival('system')).toEqual({
      direction: 'in',
      targetScope: 'system',
      durationSec: durations.arrivalSec,
      frameTiltRad: plane.inclinationRad,
      tiltAxis: plane.tiltAxis,
      config,
    });
    const sysScene = await screen.findByTestId('mock-system-scene');
    expect(sysScene.getAttribute('data-system-id')).toBe('alpha-centauri');
  });

  it('executes reverse zoom-out departure (no tilt yet, shrinks sceneScale, passes child plane preview) on system -> neighbourhood', async () => {
    const config = DEFAULT_CROSS_SCALE_CHOREOGRAPHY_CONFIG;
    const durations = computeCrossScaleStageDurations(config);
    const nowSpy = vi.spyOn(performance, 'now').mockReturnValue(2000);
    vi.spyOn(scalePreloader, 'preloadTargetScaleEntry').mockResolvedValue(undefined);
    mockCamera.position.set(0, -10, 6);
    mockControls.target.set(0, 0, 0);

    const { rerender } = render(
      <CameraTransitionProvider>
        <CrossScaleStageHost
          scope="system"
          targetId="sol"
          centerId="sol"
          isSpatialSceneMounted
        />
      </CameraTransitionProvider>,
    );

    expect(await screen.findByTestId('mock-system-scene')).toBeInTheDocument();

    rerender(
      <CameraTransitionProvider>
        <CrossScaleStageHost scope="neighbourhood" centerId="sol" isSpatialSceneMounted />
      </CameraTransitionProvider>,
    );

    expect(screen.getByTestId('mock-system-scene')).toBeInTheDocument();

    // Advance halfway through Beat 1 departureSec: scene shrinks, NO tilt yet, easeInQuad pull-out
    const startDistOut = Math.hypot(0, -10, 6);
    const endDistOut = Math.max(4, startDistOut * config.departureOutDistanceMultiplier);
    let t = 2000;
    act(() => {
      t = advanceDuration(t, durations.departureSec * 500, nowSpy);
    });
    expect(getCrossScaleSceneScale()).toBeCloseTo(
      computeCrossScaleSceneScale(0.5, 'out', config.minSceneScale),
      3,
    );
    expect(mockCamera.position.length()).toBeCloseTo(
      startDistOut * Math.pow(endDistOut / startDistOut, easeInQuad(0.5)),
      2,
    );
    expect(mockCamera.up.toArray()).toEqual([0, 0, 1]);

    await act(async () => {
      await Promise.resolve();
      advanceDuration(t, durations.departureSec * 500, nowSpy);
    });

    expect(getCrossScaleSceneScale()).toBe(1);
    expect(getCrossScaleInstrumentFade()).toBe(0);
    expect(mockCamera.position.length()).toBeCloseTo(
      Math.hypot(0, -10, 6) * config.departureOutDistanceMultiplier,
      2,
    );
    const plane = resolveTargetReferencePlane('system', 'neighbourhood');
    expect(consumePendingCrossScaleArrival('neighbourhood')).toEqual({
      direction: 'out',
      targetScope: 'neighbourhood',
      durationSec: durations.arrivalSec,
      frameTiltRad: plane.inclinationRad,
      tiltAxis: plane.tiltAxis,
      planePreviewTargetId: 'sol',
      planePreviewInclinationRad: Math.abs(plane.inclinationRad),
      planePreviewAscendingNodeRad: plane.ascendingNodeRad,
      config,
    });
    expect(await screen.findByTestId('mock-galactic-scene')).toBeInTheDocument();
  });

  it('triggers two-stage transition and remounts SystemScene when targetId changes across systems', async () => {
    const durations = computeCrossScaleStageDurations(DEFAULT_CROSS_SCALE_CHOREOGRAPHY_CONFIG);
    const nowSpy = vi.spyOn(performance, 'now').mockReturnValue(3000);
    vi.spyOn(scalePreloader, 'preloadTargetScaleEntry').mockResolvedValue(undefined);

    const { rerender } = render(
      <CameraTransitionProvider>
        <CrossScaleStageHost scope="system" targetId="sol" isSpatialSceneMounted />
      </CameraTransitionProvider>,
    );

    const solScene = await screen.findByTestId('mock-system-scene');
    expect(solScene.getAttribute('data-system-id')).toBe('sol');

    rerender(
      <CameraTransitionProvider>
        <CrossScaleStageHost scope="system" targetId="tau-ceti" isSpatialSceneMounted />
      </CameraTransitionProvider>,
    );

    expect(screen.getByTestId('mock-system-scene').getAttribute('data-system-id')).toBe('sol');

    await act(async () => {
      await Promise.resolve();
      advanceDuration(3000, durations.departureSec * 1000, nowSpy);
    });

    const tauScene = await screen.findByTestId('mock-system-scene');
    expect(tauScene.getAttribute('data-system-id')).toBe('tau-ceti');
    expect(tauScene).not.toBe(solScene);
  });

  it('aborts cleanly during Beat 1 or Beat 2 when interrupted via OrbitControls start', async () => {
    const durations = computeCrossScaleStageDurations(DEFAULT_CROSS_SCALE_CHOREOGRAPHY_CONFIG);
    const nowSpy = vi.spyOn(performance, 'now').mockReturnValue(4000);
    vi.spyOn(scalePreloader, 'preloadTargetScaleEntry').mockResolvedValue(undefined);

    // Subcase 1: Interrupt during Beat 1 (while plane preview expands)
    const { rerender, unmount } = render(
      <CameraTransitionProvider>
        <CrossScaleStageHost scope="neighbourhood" centerId="sol" isSpatialSceneMounted />
      </CameraTransitionProvider>,
    );
    await screen.findByTestId('mock-galactic-scene');

    rerender(
      <CameraTransitionProvider>
        <CrossScaleStageHost scope="system" targetId="sol" isSpatialSceneMounted />
      </CameraTransitionProvider>,
    );
    expect(getCrossScalePlanePreviewState().mode).toBe('expanding');

    act(() => {
      for (const listener of mockControls.listeners['start'] ?? []) {
        listener();
      }
    });
    expect(getCrossScalePlanePreviewState().active).toBe(false);
    expect(getCrossScaleSceneScale()).toBe(1);
    expect(getCrossScaleInstrumentFade()).toBe(1);
    expect(hasPendingCrossScaleArrival()).toBe(false);
    expect(await screen.findByTestId('mock-system-scene')).toBeInTheDocument();
    unmount();

    // Subcase 2: Interrupt during Beat 2
    const second = render(
      <CameraTransitionProvider>
        <CrossScaleStageHost scope="neighbourhood" centerId="sol" isSpatialSceneMounted />
      </CameraTransitionProvider>,
    );
    await screen.findByTestId('mock-galactic-scene');

    second.rerender(
      <CameraTransitionProvider>
        <CrossScaleStageHost scope="system" targetId="sol" isSpatialSceneMounted />
      </CameraTransitionProvider>,
    );

    let t = 4000;
    act(() => {
      t = advanceDuration(t, durations.previewSec * 1000, nowSpy);
      advanceDuration(t, durations.departureSec * 500, nowSpy);
    });
    expect(getCrossScaleInstrumentFade()).toBeLessThan(1);

    act(() => {
      for (const listener of mockControls.listeners['start'] ?? []) {
        listener();
      }
    });

    expect(hasPendingCrossScaleArrival()).toBe(false);
    expect(getCrossScaleInstrumentFade()).toBe(1);
    expect(getCrossScaleSceneScale()).toBe(1);
    expect(getCrossScalePlanePreviewState().active).toBe(false);
    expect(await screen.findByTestId('mock-system-scene')).toBeInTheDocument();
  });

  it('swaps immediately with reset visual state and no arrival glide when prefersReducedMotion is true', async () => {
    setMockReducedMotion(true);
    const preloadSpy = vi
      .spyOn(scalePreloader, 'preloadTargetScaleEntry')
      .mockResolvedValue(undefined);

    const { rerender } = render(
      <CameraTransitionProvider>
        <CrossScaleStageHost scope="neighbourhood" centerId="sol" isSpatialSceneMounted />
      </CameraTransitionProvider>,
    );
    await screen.findByTestId('mock-galactic-scene');

    rerender(
      <CameraTransitionProvider>
        <CrossScaleStageHost scope="system" targetId="sol" isSpatialSceneMounted />
      </CameraTransitionProvider>,
    );

    expect(preloadSpy).toHaveBeenCalledWith('system', 'sol');
    expect(useUIStore.getState().isCameraTransitioning).toBe(false);
    expect(hasPendingCrossScaleArrival()).toBe(false);
    expect(getCrossScaleInstrumentFade()).toBe(1);
    expect(getCrossScaleSceneScale()).toBe(1);
    expect(getCrossScalePlanePreviewState().active).toBe(false);
    expect(await screen.findByTestId('mock-system-scene')).toBeInTheDocument();
  });

  it('clears arrival, plane preview, scene scale, and instrument fade on unmount during Stage 1', async () => {
    const durations = computeCrossScaleStageDurations(DEFAULT_CROSS_SCALE_CHOREOGRAPHY_CONFIG);
    const nowSpy = vi.spyOn(performance, 'now').mockReturnValue(5000);
    vi.spyOn(scalePreloader, 'preloadTargetScaleEntry').mockResolvedValue(undefined);

    const { rerender, unmount } = render(
      <CameraTransitionProvider>
        <CrossScaleStageHost scope="neighbourhood" centerId="sol" isSpatialSceneMounted />
      </CameraTransitionProvider>,
    );
    await screen.findByTestId('mock-galactic-scene');

    rerender(
      <CameraTransitionProvider>
        <CrossScaleStageHost scope="system" targetId="sol" isSpatialSceneMounted />
      </CameraTransitionProvider>,
    );

    let t = 5000;
    act(() => {
      t = advanceDuration(t, durations.previewSec * 1000, nowSpy);
      advanceDuration(t, durations.departureSec * 500, nowSpy);
    });
    expect(getCrossScaleInstrumentFade()).toBeLessThan(1);

    unmount();

    expect(hasPendingCrossScaleArrival()).toBe(false);
    expect(getCrossScaleInstrumentFade()).toBe(1);
    expect(getCrossScaleSceneScale()).toBe(1);
    expect(getCrossScalePlanePreviewState().active).toBe(false);
  });

  it('triggers Stage 1 on frame 1 when router pathname changes before props catch up and synthesizes swap if needed', async () => {
    const durations = computeCrossScaleStageDurations(DEFAULT_CROSS_SCALE_CHOREOGRAPHY_CONFIG);
    const nowSpy = vi.spyOn(performance, 'now').mockReturnValue(6000);
    const preloadSpy = vi
      .spyOn(scalePreloader, 'preloadTargetScaleEntry')
      .mockResolvedValue(undefined);

    let currentPathname = '/neighbourhood';
    const historyListeners = new Set<() => void>();
    const mockRouter: AppRouterAdapter = {
      get state() {
        return { location: { pathname: currentPathname, searchStr: '' } };
      },
      history: {
        subscribe: (cb) => {
          historyListeners.add(cb);
          return () => historyListeners.delete(cb);
        },
      },
    };

    const { rerender } = render(
      <CanvasRouterBridgeContext.Provider value={mockRouter}>
        <CameraTransitionProvider>
          <CrossScaleStageHost scope="neighbourhood" centerId="sol" isSpatialSceneMounted />
        </CameraTransitionProvider>
      </CanvasRouterBridgeContext.Provider>,
    );
    await screen.findByTestId('mock-galactic-scene');

    // Route changes immediately to /system/alpha-centauri while props still have scope="neighbourhood"
    act(() => {
      currentPathname = '/system/alpha-centauri';
      for (const listener of historyListeners) listener();
    });

    expect(preloadSpy).toHaveBeenCalledWith('system', 'alpha-centauri');
    expect(getCrossScalePlanePreviewState().mode).toBe('expanding');
    expect(screen.getByTestId('mock-galactic-scene')).toBeInTheDocument();

    // Complete Beat 1 + Beat 2 (plus preloadMaxHoldSec safety ceiling) BEFORE props catch up -> synthesizes swap without stalling
    const config = DEFAULT_CROSS_SCALE_CHOREOGRAPHY_CONFIG;
    let t = 6000;
    await act(async () => {
      t = advanceDuration(t, durations.previewSec * 1000, nowSpy);
      advanceDuration(t, (config.preloadMaxHoldSec + durations.departureSec) * 1000, nowSpy);
      await Promise.resolve();
    });

    const sysScene = await screen.findByTestId('mock-system-scene');
    expect(sysScene.getAttribute('data-system-id')).toBe('alpha-centauri');
    expect(sysScene.getAttribute('data-center-id')).toBeNull();

    // When real props later catch up, same-target sync updates committedProps cleanly without re-departing
    rerender(
      <CanvasRouterBridgeContext.Provider value={mockRouter}>
        <CameraTransitionProvider>
          <CrossScaleStageHost
            scope="system"
            targetId="alpha-centauri"
            centerId="alpha-centauri-a"
            isSpatialSceneMounted
          />
        </CameraTransitionProvider>
      </CanvasRouterBridgeContext.Provider>,
    );
    expect(screen.getByTestId('mock-system-scene').getAttribute('data-center-id')).toBe(
      'alpha-centauri-a',
    );
    expect(getCrossScalePlanePreviewState().active).toBe(true);
    expect(getCrossScalePlanePreviewState().mode).toBe('holding');
    expect(getCrossScalePlanePreviewState().position).toEqual([0, 0, 0]);
  });

  it('extracts target plane metadata from outerStore and preloads system data in parallel', async () => {
    const outerStore = createSpatialEntityStore();
    outerStore.getState().registerEntity({
      id: 'planet-tilted',
      name: 'Tilted World',
      position: [4, 5, 6],
      orbit: {
        semiMajorAxis: 1.5,
        inclination: 12.5,
        ascendingNode: 45,
      },
      data: {
        axialTiltDeg: 97.77,
        obliquityDeg: 98.0,
      },
    });

    expect(resolveTargetPlaneMetadata(outerStore, 'tilted-world')).toEqual({
      inclinationDeg: 12.5,
      ascendingNodeDeg: 45,
      axialTiltDeg: 97.77,
      obliquityDeg: 98.0,
    });
    expect(resolveTargetPlaneMetadata(outerStore, 'missing')).toBeUndefined();

    vi.spyOn(detailsRepo, 'getCachedDetailRecord').mockReturnValue(undefined);
    vi.spyOn(detailsRepo, 'getCachedSummaryNode').mockReturnValue(undefined);
    const fetchDetailSpy = vi
      .spyOn(detailsRepo, 'fetchDetailRecord')
      .mockResolvedValue(undefined);
    const fetchSummarySpy = vi
      .spyOn(detailsRepo, 'fetchSummaryNode')
      .mockResolvedValue(undefined);

    await preloadSystemData('alpha-centauri', true);
    expect(fetchDetailSpy).toHaveBeenCalledWith({ id: 'alpha-centauri', kind: 'system' });
    expect(fetchSummarySpy).toHaveBeenCalledWith('alpha-centauri');
  });

  it('cancels Beat 1 cleanly and restarts choreography when a new navigation arrives mid-preview', async () => {
    const durations = computeCrossScaleStageDurations(DEFAULT_CROSS_SCALE_CHOREOGRAPHY_CONFIG);
    const nowSpy = vi.spyOn(performance, 'now').mockReturnValue(7000);
    vi.spyOn(scalePreloader, 'preloadTargetScaleEntry').mockResolvedValue(undefined);

    const outerStore = createSpatialEntityStore();
    outerStore.getState().registerEntity({
      id: 'alpha-centauri',
      name: 'Alpha Centauri',
      position: [1.3, 0.2, -0.1],
    });
    outerStore.getState().registerEntity({
      id: 'tau-ceti',
      name: 'Tau Ceti',
      position: [3.2, 1.5, -1.0],
    });

    const { rerender } = render(
      <SpatialEntityStoreContext.Provider value={outerStore}>
        <CameraTransitionProvider>
          <CrossScaleStageHost scope="neighbourhood" centerId="sol" isSpatialSceneMounted />
        </CameraTransitionProvider>
      </SpatialEntityStoreContext.Provider>,
    );
    await screen.findByTestId('mock-galactic-scene');

    rerender(
      <SpatialEntityStoreContext.Provider value={outerStore}>
        <CameraTransitionProvider>
          <CrossScaleStageHost scope="system" targetId="alpha-centauri" isSpatialSceneMounted />
        </CameraTransitionProvider>
      </SpatialEntityStoreContext.Provider>,
    );

    let t = 7000;
    act(() => {
      t = advanceDuration(t, durations.previewSec * 500, nowSpy);
    });
    expect(getCrossScalePlanePreviewState().mode).toBe('expanding');
    expect(getCrossScalePlanePreviewState().position).toEqual([1.3, 0.2, -0.1]);

    // Navigate to tau-ceti during Beat 1
    rerender(
      <SpatialEntityStoreContext.Provider value={outerStore}>
        <CameraTransitionProvider>
          <CrossScaleStageHost scope="system" targetId="tau-ceti" isSpatialSceneMounted />
        </CameraTransitionProvider>
      </SpatialEntityStoreContext.Provider>,
    );

    expect(getCrossScalePlanePreviewState().mode).toBe('expanding');
    expect(getCrossScalePlanePreviewState().position).toEqual([3.2, 1.5, -1.0]);

    await act(async () => {
      await Promise.resolve();
      t = advanceDuration(t, durations.previewSec * 1000, nowSpy);
      advanceDuration(t, durations.departureSec * 1000, nowSpy);
    });

    const tauScene = await screen.findByTestId('mock-system-scene');
    expect(tauScene.getAttribute('data-system-id')).toBe('tau-ceti');
    expect(mockControls.target.x).toBeCloseTo(3.2, 4);
  });

  it('starts Stage 1 at t=0ms from pending navigation intent and clears intent once router pathname catches up', async () => {
    const viewPreloader = vi.fn().mockResolvedValue(undefined);
    registerSpatialViewPreloader(viewPreloader);
    await preloadTargetScaleEntry('system', 'alpha-centauri', true);
    expect(viewPreloader).toHaveBeenCalledWith('system');

    vi.spyOn(scalePreloader, 'preloadTargetScaleEntry').mockResolvedValue(undefined);
    let currentPathname = '/neighbourhood';
    const historyListeners = new Set<() => void>();
    const mockRouter: AppRouterAdapter = {
      get state() {
        return { location: { pathname: currentPathname, searchStr: '' } };
      },
      history: {
        subscribe: (cb) => {
          historyListeners.add(cb);
          return () => historyListeners.delete(cb);
        },
      },
    };

    render(
      <CanvasRouterBridgeContext.Provider value={mockRouter}>
        <CameraTransitionProvider>
          <CrossScaleStageHost scope="neighbourhood" centerId="sol" isSpatialSceneMounted />
        </CameraTransitionProvider>
      </CanvasRouterBridgeContext.Provider>,
    );
    await screen.findByTestId('mock-galactic-scene');

    // Navigation intent fires while router.state.location.pathname is still '/neighbourhood'
    act(() => {
      setPendingSpatialNavigationHref('/system/alpha-centauri');
    });

    expect(getCrossScalePlanePreviewState().mode).toBe('expanding');
    expect(screen.getByTestId('mock-galactic-scene')).toBeInTheDocument();

    // Once router catches up to /system/alpha-centauri, pending intent is cleared
    act(() => {
      currentPathname = '/system/alpha-centauri';
      for (const listener of historyListeners) listener();
    });
    expect(getPendingSpatialNavigationTarget()).toBeNull();
  });

  it('starts Stage 1 at t=0ms from router.state.pendingLocation during Back/Forward navigation', async () => {
    vi.spyOn(scalePreloader, 'preloadTargetScaleEntry').mockResolvedValue(undefined);
    let currentPathname = '/neighbourhood';
    let pendingPathname: string | undefined;
    const historyListeners = new Set<() => void>();
    const mockRouter = {
      get state() {
        return {
          location: { pathname: currentPathname, searchStr: '' },
          ...(pendingPathname ? { pendingLocation: { pathname: pendingPathname } } : {}),
        };
      },
      history: {
        subscribe: (cb: () => void) => {
          historyListeners.add(cb);
          return () => historyListeners.delete(cb);
        },
      },
    } as unknown as AppRouterAdapter;

    render(
      <CanvasRouterBridgeContext.Provider value={mockRouter}>
        <CameraTransitionProvider>
          <CrossScaleStageHost scope="neighbourhood" centerId="sol" isSpatialSceneMounted />
        </CameraTransitionProvider>
      </CanvasRouterBridgeContext.Provider>,
    );
    await screen.findByTestId('mock-galactic-scene');

    act(() => {
      pendingPathname = '/system/alpha-centauri';
      for (const listener of historyListeners) listener();
    });

    expect(getCrossScalePlanePreviewState().mode).toBe('expanding');
    expect(screen.getByTestId('mock-galactic-scene')).toBeInTheDocument();
  });

  it('holds swap after Stage 1 until matching props arrive (single atomic swap) and falls back after 800ms if props stall', async () => {
    vi.useFakeTimers();
    const durations = computeCrossScaleStageDurations(DEFAULT_CROSS_SCALE_CHOREOGRAPHY_CONFIG);
    const nowSpy = vi.spyOn(performance, 'now').mockReturnValue(8000);
    vi.spyOn(scalePreloader, 'preloadTargetScaleEntry').mockResolvedValue(undefined);

    let currentPathname = '/neighbourhood';
    const historyListeners = new Set<() => void>();
    const mockRouter: AppRouterAdapter = {
      get state() {
        return { location: { pathname: currentPathname, searchStr: '' } };
      },
      history: {
        subscribe: (cb) => {
          historyListeners.add(cb);
          return () => historyListeners.delete(cb);
        },
      },
    };

    const { rerender, unmount } = render(
      <CanvasRouterBridgeContext.Provider value={mockRouter}>
        <CameraTransitionProvider>
          <CrossScaleStageHost scope="neighbourhood" centerId="sol" isSpatialSceneMounted />
        </CameraTransitionProvider>
      </CanvasRouterBridgeContext.Provider>,
    );
    expect(screen.getByTestId('mock-galactic-scene')).toBeInTheDocument();

    act(() => {
      currentPathname = '/system/alpha-centauri';
      for (const listener of historyListeners) listener();
    });

    // Complete Stage 1 initial duration while props still have scope="neighbourhood": still creeping, not swapped
    const config = DEFAULT_CROSS_SCALE_CHOREOGRAPHY_CONFIG;
    let t = 8000;
    await act(async () => {
      t = advanceDuration(t, durations.previewSec * 1000, nowSpy);
      t = advanceDuration(t, durations.departureSec * 1000, nowSpy);
      await Promise.resolve();
    });

    // Must NOT swap yet while waiting for matching props
    expect(screen.getByTestId('mock-galactic-scene')).toBeInTheDocument();
    expect(screen.queryByTestId('mock-system-scene')).toBeNull();

    // Matching props arrive 120ms later -> Stage 1 finishes seamlessly and swaps atomically with real centerId
    act(() => {
      vi.advanceTimersByTime(120);
      rerender(
        <CanvasRouterBridgeContext.Provider value={mockRouter}>
          <CameraTransitionProvider>
            <CrossScaleStageHost
              scope="system"
              targetId="alpha-centauri"
              centerId="alpha-centauri-b"
              isSpatialSceneMounted
            />
          </CameraTransitionProvider>
        </CanvasRouterBridgeContext.Provider>,
      );
    });
    act(() => {
      t = advanceDuration(t, durations.departureSec * 1000, nowSpy);
    });

    const sysScene = screen.getByTestId('mock-system-scene');
    expect(sysScene.getAttribute('data-system-id')).toBe('alpha-centauri');
    expect(sysScene.getAttribute('data-center-id')).toBe('alpha-centauri-b');
    unmount();

    // Subcase 2: exceeds preloadMaxHoldSec safety ceiling, then falls back after 800ms if matching props never arrive
    currentPathname = '/neighbourhood';
    const second = render(
      <CanvasRouterBridgeContext.Provider value={mockRouter}>
        <CameraTransitionProvider>
          <CrossScaleStageHost scope="neighbourhood" centerId="sol" isSpatialSceneMounted />
        </CameraTransitionProvider>
      </CanvasRouterBridgeContext.Provider>,
    );
    expect(screen.getByTestId('mock-galactic-scene')).toBeInTheDocument();

    act(() => {
      currentPathname = '/system/tau-ceti';
      for (const listener of historyListeners) listener();
    });

    t = 12000;
    await act(async () => {
      t = advanceDuration(t, durations.previewSec * 1000, nowSpy);
      advanceDuration(t, (config.preloadMaxHoldSec + durations.departureSec) * 1000, nowSpy);
      await Promise.resolve();
    });

    expect(screen.queryByTestId('mock-system-scene')).toBeNull();

    act(() => {
      vi.advanceTimersByTime(799);
    });
    expect(screen.queryByTestId('mock-system-scene')).toBeNull();

    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(screen.getByTestId('mock-system-scene').getAttribute('data-system-id')).toBe('tau-ceti');
    second.unmount();
  });

  it('passes dynamic preload readiness and config hold parameters to Stage 1 for zoom-in and zoom-out, holding until preload resolves or preloadMaxHoldSec elapses', async () => {
    const config = DEFAULT_CROSS_SCALE_CHOREOGRAPHY_CONFIG;
    const durations = computeCrossScaleStageDurations(config);
    const nowSpy = vi.spyOn(performance, 'now').mockReturnValue(10000);
    const startPoseSpy = vi.spyOn(CameraTransitionController.prototype, 'startPose');

    let resolveInPreload: (() => void) | undefined;
    const inPreloadPromise = new Promise<void>((resolve) => {
      resolveInPreload = resolve;
    });
    const preloadSpy = vi
      .spyOn(scalePreloader, 'preloadTargetScaleEntry')
      .mockReturnValueOnce(inPreloadPromise);

    const { rerender, unmount } = render(
      <CameraTransitionProvider>
        <CrossScaleStageHost scope="neighbourhood" centerId="sol" isSpatialSceneMounted />
      </CameraTransitionProvider>,
    );
    await screen.findByTestId('mock-galactic-scene');

    rerender(
      <CameraTransitionProvider>
        <CrossScaleStageHost scope="system" targetId="alpha-centauri" isSpatialSceneMounted />
      </CameraTransitionProvider>,
    );

    let t = 10000;
    act(() => {
      t = advanceDuration(t, durations.previewSec * 1000, nowSpy);
    });

    expect(startPoseSpy).toHaveBeenCalledTimes(1);
    const beat2Options = startPoseSpy.mock.calls[0][3];
    expect(typeof beat2Options?.isReadyToComplete).toBe('function');
    expect(beat2Options?.holdThreshold).toBe(config.preloadHoldThreshold);
    expect(beat2Options?.holdCeiling).toBe(config.preloadHoldCeiling);
    expect(beat2Options?.holdCreepTimeConstantSec).toBe(config.preloadCreepTimeConstantSec);
    expect(beat2Options?.isReadyToComplete?.()).toBe(false);

    // Advance past departureSec while preload is still pending -> Stage 1 creeps, does NOT swap
    act(() => {
      t = advanceDuration(t, (durations.departureSec + 0.5) * 1000, nowSpy);
    });
    expect(screen.getByTestId('mock-galactic-scene')).toBeInTheDocument();
    expect(screen.queryByTestId('mock-system-scene')).toBeNull();

    // Resolve preload -> isReadyToComplete flips to true -> Stage 1 finishes seamlessly and swaps
    await act(async () => {
      resolveInPreload?.();
      await Promise.resolve();
    });
    expect(beat2Options?.isReadyToComplete?.()).toBe(true);

    act(() => {
      t = advanceDuration(t, durations.departureSec * 1000, nowSpy);
    });
    expect(await screen.findByTestId('mock-system-scene')).toBeInTheDocument();

    // Zoom-out Stage 1 also passes hold parameters and respects preloadMaxHoldSec safety ceiling
    const neverSettlingPreload = new Promise<void>(() => {});
    preloadSpy.mockReturnValueOnce(neverSettlingPreload);
    startPoseSpy.mockClear();

    rerender(
      <CameraTransitionProvider>
        <CrossScaleStageHost scope="neighbourhood" centerId="sol" isSpatialSceneMounted />
      </CameraTransitionProvider>,
    );

    expect(startPoseSpy).toHaveBeenCalledTimes(1);
    const zoomOutOptions = startPoseSpy.mock.calls[0][3];
    expect(typeof zoomOutOptions?.isReadyToComplete).toBe('function');
    expect(zoomOutOptions?.holdThreshold).toBe(config.preloadHoldThreshold);
    expect(zoomOutOptions?.holdCeiling).toBe(config.preloadHoldCeiling);
    expect(zoomOutOptions?.holdCreepTimeConstantSec).toBe(config.preloadCreepTimeConstantSec);
    expect(zoomOutOptions?.isReadyToComplete?.()).toBe(false);

    // Still held at 1.5s
    act(() => {
      t = advanceDuration(t, (durations.departureSec + 0.5) * 1000, nowSpy);
    });
    expect(screen.queryByTestId('mock-galactic-scene')).toBeNull();

    // Safety ceiling preloadMaxHoldSec trips even though preload never settled
    act(() => {
      advanceDuration(t, config.preloadMaxHoldSec * 1000, nowSpy);
    });
    expect(await screen.findByTestId('mock-galactic-scene')).toBeInTheDocument();
    unmount();
  });

  it('mirrors same-scale live props in a single render pass without stale centerCoordinates on subsequent departure', async () => {
    const durations = computeCrossScaleStageDurations(DEFAULT_CROSS_SCALE_CHOREOGRAPHY_CONFIG);
    const nowSpy = vi.spyOn(performance, 'now').mockReturnValue(15000);
    vi.spyOn(scalePreloader, 'preloadTargetScaleEntry').mockResolvedValue(undefined);

    const { rerender, unmount } = render(
      <CameraTransitionProvider>
        <CrossScaleStageHost
          scope="neighbourhood"
          centerId="sol"
          centerCoordinates={[0, 0, 0]}
          isSpatialSceneMounted
        />
      </CameraTransitionProvider>,
    );
    await screen.findByTestId('mock-galactic-scene');
    galacticSceneRenderCenters.length = 0;
    const renderSceneSpy = vi.spyOn(crossScaleStageHelpers, 'renderCommittedSpatialScene');

    rerender(
      <CameraTransitionProvider>
        <CrossScaleStageHost
          scope="neighbourhood"
          centerId="sirius"
          centerCoordinates={[7, 8, 9]}
          isSpatialSceneMounted
        />
      </CameraTransitionProvider>,
    );

    expect(renderSceneSpy).toHaveBeenCalledTimes(1);
    expect(galacticSceneRenderCenters).toEqual(['sirius']);

    rerender(
      <CameraTransitionProvider>
        <CrossScaleStageHost
          scope="system"
          targetId="unknown-system"
          isSpatialSceneMounted
        />
      </CameraTransitionProvider>,
    );

    expect(getCrossScalePlanePreviewState().position).toEqual([7, 8, 9]);

    let t = 15000;
    await act(async () => {
      await Promise.resolve();
      t = advanceDuration(t, durations.previewSec * 1000, nowSpy);
      advanceDuration(t, durations.departureSec * 1000, nowSpy);
    });
    expect(await screen.findByTestId('mock-system-scene')).toBeInTheDocument();
    unmount();
  });

  it('bypasses 3-beat choreography and snaps immediately when crossing workspaces (Map <-> Discover)', async () => {
    const preloadSpy = vi
      .spyOn(scalePreloader, 'preloadTargetScaleEntry')
      .mockResolvedValue(undefined);
    let currentPathname = '/neighbourhood';
    let pendingPathname: string | undefined;
    const historyListeners = new Set<() => void>();
    const mockRouter = {
      get state() {
        return {
          location: { pathname: currentPathname, searchStr: '' },
          ...(pendingPathname ? { pendingLocation: { pathname: pendingPathname } } : {}),
        };
      },
      history: {
        subscribe: (cb: () => void) => {
          historyListeners.add(cb);
          return () => historyListeners.delete(cb);
        },
      },
    } as unknown as AppRouterAdapter;

    const { rerender, unmount } = render(
      <CanvasRouterBridgeContext.Provider value={mockRouter}>
        <CameraTransitionProvider>
          <CrossScaleStageHost scope="neighbourhood" centerId="sol" isSpatialSceneMounted />
        </CameraTransitionProvider>
      </CanvasRouterBridgeContext.Provider>,
    );
    await screen.findByTestId('mock-galactic-scene');

    // Switch Map (/neighbourhood) -> Discover (/discover/system/tau-ceti) via pending navigation intent
    act(() => {
      setPendingSpatialNavigationHref('/discover/system/tau-ceti');
    });

    expect(preloadSpy).toHaveBeenCalledWith('system', 'tau-ceti');
    expect(useUIStore.getState().isCameraTransitioning).toBe(false);
    expect(hasPendingCrossScaleArrival()).toBe(false);
    expect(getCrossScaleInstrumentFade()).toBe(1);
    expect(getCrossScaleSceneScale()).toBe(1);
    expect(getCrossScalePlanePreviewState().active).toBe(false);
    const tauScene = await screen.findByTestId('mock-system-scene');
    expect(tauScene.getAttribute('data-system-id')).toBe('tau-ceti');

    // Router & props catch up to /discover/system/tau-ceti without triggering a second transition
    act(() => {
      currentPathname = '/discover/system/tau-ceti';
      for (const listener of historyListeners) listener();
    });
    rerender(
      <CanvasRouterBridgeContext.Provider value={mockRouter}>
        <CameraTransitionProvider>
          <CrossScaleStageHost
            scope="system"
            targetId="tau-ceti"
            centerId="tau-ceti"
            isSpatialSceneMounted
          />
        </CameraTransitionProvider>
      </CanvasRouterBridgeContext.Provider>,
    );
    expect(getPendingSpatialNavigationTarget()).toBeNull();
    expect(screen.getByTestId('mock-system-scene').getAttribute('data-center-id')).toBe('tau-ceti');

    // Switch Discover (/discover/system/tau-ceti) -> Map (/neighbourhood) via Back/Forward pendingLocation
    act(() => {
      pendingPathname = '/neighbourhood';
      for (const listener of historyListeners) listener();
    });

    expect(useUIStore.getState().isCameraTransitioning).toBe(false);
    expect(hasPendingCrossScaleArrival()).toBe(false);
    expect(getCrossScaleInstrumentFade()).toBe(1);
    expect(getCrossScaleSceneScale()).toBe(1);
    expect(getCrossScalePlanePreviewState().active).toBe(false);
    expect(await screen.findByTestId('mock-galactic-scene')).toBeInTheDocument();
    unmount();
  });

  it('keeps committed workspace in sync on same-scale workspace switch and still runs 3-beat choreography within Discover', async () => {
    vi.spyOn(scalePreloader, 'preloadTargetScaleEntry').mockResolvedValue(undefined);
    let currentPathname = '/neighbourhood';
    const historyListeners = new Set<() => void>();
    const mockRouter: AppRouterAdapter = {
      get state() {
        return { location: { pathname: currentPathname, searchStr: '' } };
      },
      history: {
        subscribe: (cb) => {
          historyListeners.add(cb);
          return () => historyListeners.delete(cb);
        },
      },
    };

    const { rerender, unmount } = render(
      <CanvasRouterBridgeContext.Provider value={mockRouter}>
        <CameraTransitionProvider>
          <CrossScaleStageHost scope="neighbourhood" centerId="sol" isSpatialSceneMounted />
        </CameraTransitionProvider>
      </CanvasRouterBridgeContext.Provider>,
    );
    await screen.findByTestId('mock-galactic-scene');

    // Same-scale switch /neighbourhood (map) -> /discover (discover)
    act(() => {
      currentPathname = '/discover';
      for (const listener of historyListeners) listener();
    });
    rerender(
      <CanvasRouterBridgeContext.Provider value={mockRouter}>
        <CameraTransitionProvider>
          <CrossScaleStageHost scope="neighbourhood" centerId="sol" isSpatialSceneMounted />
        </CameraTransitionProvider>
      </CanvasRouterBridgeContext.Provider>,
    );
    expect(useUIStore.getState().isCameraTransitioning).toBe(false);
    expect(getCrossScalePlanePreviewState().active).toBe(false);

    // In-workspace transition inside Discover (/discover -> /discover/system/tau-ceti) MUST still run 3-beat choreography
    act(() => {
      currentPathname = '/discover/system/tau-ceti';
      for (const listener of historyListeners) listener();
    });
    expect(useUIStore.getState().isCameraTransitioning).toBe(true);
    expect(getCrossScalePlanePreviewState().mode).toBe('expanding');
    expect(screen.getByTestId('mock-galactic-scene')).toBeInTheDocument();
    unmount();
  });

  it('aborts an active in-workspace departure immediately when a workspace switch arrives mid-choreography', async () => {
    vi.spyOn(scalePreloader, 'preloadTargetScaleEntry').mockResolvedValue(undefined);
    let currentPathname = '/neighbourhood';
    const historyListeners = new Set<() => void>();
    const mockRouter: AppRouterAdapter = {
      get state() {
        return { location: { pathname: currentPathname, searchStr: '' } };
      },
      history: {
        subscribe: (cb) => {
          historyListeners.add(cb);
          return () => historyListeners.delete(cb);
        },
      },
    };

    const { unmount } = render(
      <CanvasRouterBridgeContext.Provider value={mockRouter}>
        <CameraTransitionProvider>
          <CrossScaleStageHost scope="neighbourhood" centerId="sol" isSpatialSceneMounted />
        </CameraTransitionProvider>
      </CanvasRouterBridgeContext.Provider>,
    );
    await screen.findByTestId('mock-galactic-scene');

    // Start in-workspace 3-beat departure: /neighbourhood -> /system/alpha-centauri
    act(() => {
      currentPathname = '/system/alpha-centauri';
      for (const listener of historyListeners) listener();
    });
    expect(useUIStore.getState().isCameraTransitioning).toBe(true);
    expect(getCrossScalePlanePreviewState().mode).toBe('expanding');
    expect(screen.getByTestId('mock-galactic-scene')).toBeInTheDocument();

    // Workspace switch arrives mid-departure for the same target in Discover: /discover/system/alpha-centauri
    act(() => {
      setPendingSpatialNavigationHref('/discover/system/alpha-centauri');
    });

    expect(useUIStore.getState().isCameraTransitioning).toBe(false);
    expect(hasPendingCrossScaleArrival()).toBe(false);
    expect(getCrossScaleInstrumentFade()).toBe(1);
    expect(getCrossScaleSceneScale()).toBe(1);
    expect(getCrossScalePlanePreviewState().active).toBe(false);
    const sysScene = await screen.findByTestId('mock-system-scene');
    expect(sysScene.getAttribute('data-system-id')).toBe('alpha-centauri');
    unmount();
  });

  it('commits requested neighbourhood target on /system/sol -> /guide -> /discover remount when stale system props arrive first', async () => {
    vi.spyOn(scalePreloader, 'preloadTargetScaleEntry').mockResolvedValue(undefined);
    let currentPathname = '/system/sol';
    const historyListeners = new Set<() => void>();
    const mockRouter: AppRouterAdapter = {
      get state() {
        return { location: { pathname: currentPathname, searchStr: '' } };
      },
      history: {
        subscribe: (cb) => {
          historyListeners.add(cb);
          return () => historyListeners.delete(cb);
        },
      },
    };

    const { rerender, unmount } = render(
      <CanvasRouterBridgeContext.Provider value={mockRouter}>
        <CameraTransitionProvider>
          <CrossScaleStageHost
            scope="system"
            targetId="sol"
            centerId="sol"
            isSpatialSceneMounted
          />
        </CameraTransitionProvider>
      </CanvasRouterBridgeContext.Provider>,
    );
    expect(await screen.findByTestId('mock-system-scene')).toBeInTheDocument();

    // Navigate to non-spatial route (/guide): spatial scene unmounts
    act(() => {
      currentPathname = '/guide';
      for (const listener of historyListeners) listener();
    });
    rerender(
      <CanvasRouterBridgeContext.Provider value={mockRouter}>
        <CameraTransitionProvider>
          <CrossScaleStageHost
            scope="system"
            targetId="sol"
            centerId="sol"
            isSpatialSceneMounted={false}
          />
        </CameraTransitionProvider>
      </CanvasRouterBridgeContext.Provider>,
    );
    expect(screen.queryByTestId('mock-system-scene')).toBeNull();
    expect(screen.queryByTestId('mock-galactic-scene')).toBeNull();

    // Navigate from /guide to /discover while stale system props arrive before neighbourhood props
    act(() => {
      currentPathname = '/discover';
      for (const listener of historyListeners) listener();
    });
    rerender(
      <CanvasRouterBridgeContext.Provider value={mockRouter}>
        <CameraTransitionProvider>
          <CrossScaleStageHost
            scope="system"
            targetId="sol"
            centerId="sol"
            isSpatialSceneMounted
          />
        </CameraTransitionProvider>
      </CanvasRouterBridgeContext.Provider>,
    );

    expect(screen.getByTestId('mock-galactic-scene')).toBeInTheDocument();
    expect(screen.queryByTestId('mock-system-scene')).toBeNull();
    expect(useUIStore.getState().isCameraTransitioning).toBe(false);

    // Fresh neighbourhood props catch up cleanly without triggering a transition
    rerender(
      <CanvasRouterBridgeContext.Provider value={mockRouter}>
        <CameraTransitionProvider>
          <CrossScaleStageHost
            scope="neighbourhood"
            centerId="sol"
            isSpatialSceneMounted
          />
        </CameraTransitionProvider>
      </CanvasRouterBridgeContext.Provider>,
    );
    expect(screen.getByTestId('mock-galactic-scene').getAttribute('data-center-id')).toBe('sol');
    expect(useUIStore.getState().isCameraTransitioning).toBe(false);
    unmount();
  });

  it('executes symmetrical 3-beat choreography for galaxy <-> neighbourhood, isolating savedGalaxyCamera, honouring solar-quadrant breadcrumb return, and bypassing stale savedNeighbourhoodCamera on Sol dive', async () => {
    const config = DEFAULT_CROSS_SCALE_CHOREOGRAPHY_CONFIG;
    const durations = computeCrossScaleStageDurations(config);
    const nowSpy = vi.spyOn(performance, 'now').mockReturnValue(20000);
    const preloadSpy = vi
      .spyOn(scalePreloader, 'preloadTargetScaleEntry')
      .mockResolvedValue(undefined);

    let currentPathname = '/galaxy';
    let currentSearchStr = '';
    const historyListeners = new Set<() => void>();
    const mockRouter: AppRouterAdapter = {
      get state() {
        return { location: { pathname: currentPathname, searchStr: currentSearchStr } };
      },
      history: {
        subscribe: (cb) => {
          historyListeners.add(cb);
          return () => historyListeners.delete(cb);
        },
      },
    };

    // 1. Seed stale savedNeighbourhoodCamera before diving into Sol from /galaxy
    useCameraStore.getState().setSavedNeighbourhoodCamera({
      position: [12, -18, 9],
      target: [5, 5, 1],
      up: [0, 0, 1],
      zoom: 1,
      focalDistance: 23,
      centerKey: '5,5,1',
    });

    mockCamera.position.set(-3.8, -24, 12);
    mockControls.target.set(4.2, 0, 0);

    const { rerender, unmount } = render(
      <CanvasRouterBridgeContext.Provider value={mockRouter}>
        <CameraTransitionProvider>
          <CrossScaleStageHost scope="galaxy" poseMode="landing" isSpatialSceneMounted />
        </CameraTransitionProvider>
      </CanvasRouterBridgeContext.Provider>,
    );
    expect(await screen.findByTestId('mock-galaxy-scene')).toBeInTheDocument();

    // Sol inspect clears savedNeighbourhoodCamera via CrossScaleStageHost when transitioning galaxy -> /neighbourhood?center=sol
    act(() => {
      currentPathname = '/neighbourhood';
      currentSearchStr = '?center=sol';
      setPendingSpatialNavigationHref('/neighbourhood?center=sol');
    });

    expect(preloadSpy).toHaveBeenCalledWith('neighbourhood', undefined);
    expect(getCrossScalePlanePreviewState().mode).toBe('expanding');
    expect(getCrossScalePlanePreviewState().position).toEqual([0, 0, 0]);
    expect(useCameraStore.getState().savedGalaxyCamera?.target).toEqual([4.2, 0, 0]);
    expect(useCameraStore.getState().savedNeighbourhoodCamera).toBeNull();

    let t = 20000;
    act(() => {
      t = advanceDuration(t, durations.previewSec * 1000, nowSpy);
    });
    await act(async () => {
      await Promise.resolve();
      t = advanceDuration(t, durations.departureSec * 1000, nowSpy);
    });
    act(() => {
      currentPathname = '/neighbourhood';
      currentSearchStr = '?center=sol';
      for (const listener of historyListeners) listener();
    });
    rerender(
      <CanvasRouterBridgeContext.Provider value={mockRouter}>
        <CameraTransitionProvider>
          <CrossScaleStageHost
            scope="neighbourhood"
            centerId="sol"
            centerCoordinates={[0, 0, 0]}
            isSpatialSceneMounted
          />
        </CameraTransitionProvider>
      </CanvasRouterBridgeContext.Provider>,
    );
    act(() => {
      t = advanceDuration(t, durations.departureSec * 1000, nowSpy);
    });

    const galacticScene = await screen.findByTestId('mock-galactic-scene');
    expect(galacticScene.getAttribute('data-center-id')).toBe('sol');
    expect(useCameraStore.getState().savedNeighbourhoodCamera).toBeNull();
    expect(consumePendingCrossScaleArrival('neighbourhood')).toMatchObject({
      direction: 'in',
      targetScope: 'neighbourhood',
    });

    // 2. Reverse: Galaxy breadcrumb from /neighbourhood to /galaxy?pose=solar-quadrant
    preloadSpy.mockClear();
    mockCamera.position.set(0, -35, 20);
    mockControls.target.set(0, 0, 0);

    act(() => {
      setPendingSpatialNavigationHref('/galaxy?pose=solar-quadrant');
    });

    expect(preloadSpy).toHaveBeenCalledWith('galaxy', undefined);
    expect(screen.getByTestId('mock-galactic-scene')).toBeInTheDocument();

    await act(async () => {
      await Promise.resolve();
      t = advanceDuration(t, durations.departureSec * 1000, nowSpy);
    });
    act(() => {
      currentPathname = '/galaxy';
      currentSearchStr = '?pose=solar-quadrant';
      for (const listener of historyListeners) listener();
    });
    rerender(
      <CanvasRouterBridgeContext.Provider value={mockRouter}>
        <CameraTransitionProvider>
          <CrossScaleStageHost scope="galaxy" poseMode="solar-quadrant" isSpatialSceneMounted />
        </CameraTransitionProvider>
      </CanvasRouterBridgeContext.Provider>,
    );
    act(() => {
      t = advanceDuration(t, durations.departureSec * 1000, nowSpy);
    });

    const returnedGalaxy = await screen.findByTestId('mock-galaxy-scene');
    expect(returnedGalaxy.getAttribute('data-pose-mode')).toBe('solar-quadrant');
    expect(consumePendingCrossScaleArrival('galaxy')).toMatchObject({
      direction: 'out',
      targetScope: 'galaxy',
    });

    // 3. Reduced motion breadcrumb return also forwards solar-quadrant immediately before view props catch up
    setMockReducedMotion(true);
    act(() => {
      currentPathname = '/neighbourhood';
      currentSearchStr = '';
      for (const listener of historyListeners) listener();
    });
    rerender(
      <CanvasRouterBridgeContext.Provider value={mockRouter}>
        <CameraTransitionProvider>
          <CrossScaleStageHost scope="neighbourhood" centerId="sol" isSpatialSceneMounted />
        </CameraTransitionProvider>
      </CanvasRouterBridgeContext.Provider>,
    );
    expect(await screen.findByTestId('mock-galactic-scene')).toBeInTheDocument();

    act(() => {
      setPendingSpatialNavigationHref('/galaxy?pose=solar-quadrant');
    });
    const immediateGalaxy = await screen.findByTestId('mock-galaxy-scene');
    expect(immediateGalaxy.getAttribute('data-pose-mode')).toBe('solar-quadrant');

    unmount();
  });

  it('clears savedNeighbourhoodCamera when navigating galaxy -> /neighbourhood?center=sol via Minimap link while preserving it for non-Sol targets', async () => {
    setMockReducedMotion(true);
    vi.spyOn(scalePreloader, 'preloadTargetScaleEntry').mockResolvedValue(undefined);

    const stalePose = {
      position: [12, -18, 9] as [number, number, number],
      target: [5, 5, 1] as [number, number, number],
      up: [0, 0, 1] as [number, number, number],
      zoom: 1,
      focalDistance: 23,
      centerKey: '5,5,1',
    };
    useCameraStore.getState().setSavedNeighbourhoodCamera(stalePose);

    let currentPathname = '/galaxy';
    let currentSearchStr = '';
    const historyListeners = new Set<() => void>();
    const mockRouter: AppRouterAdapter = {
      get state() {
        return { location: { pathname: currentPathname, searchStr: currentSearchStr } };
      },
      history: {
        subscribe: (cb) => {
          historyListeners.add(cb);
          return () => historyListeners.delete(cb);
        },
      },
    };

    const { rerender, unmount } = render(
      <CanvasRouterBridgeContext.Provider value={mockRouter}>
        <CameraTransitionProvider>
          <CrossScaleStageHost scope="galaxy" poseMode="landing" isSpatialSceneMounted />
        </CameraTransitionProvider>
      </CanvasRouterBridgeContext.Provider>,
    );
    expect(await screen.findByTestId('mock-galaxy-scene')).toBeInTheDocument();

    // Non-Sol galaxy -> neighbourhood preserves savedNeighbourhoodCamera
    act(() => {
      currentPathname = '/neighbourhood';
      currentSearchStr = '?center=sirius';
      for (const listener of historyListeners) listener();
    });
    rerender(
      <CanvasRouterBridgeContext.Provider value={mockRouter}>
        <CameraTransitionProvider>
          <CrossScaleStageHost scope="neighbourhood" centerId="sirius" isSpatialSceneMounted />
        </CameraTransitionProvider>
      </CanvasRouterBridgeContext.Provider>,
    );
    expect(await screen.findByTestId('mock-galactic-scene')).toBeInTheDocument();
    expect(useCameraStore.getState().savedNeighbourhoodCamera).toEqual(stalePose);

    // Return to galaxy, then click Minimap Sol link (/neighbourhood?center=sol) before props catch up
    act(() => {
      currentPathname = '/galaxy';
      currentSearchStr = '';
      for (const listener of historyListeners) listener();
    });
    rerender(
      <CanvasRouterBridgeContext.Provider value={mockRouter}>
        <CameraTransitionProvider>
          <CrossScaleStageHost scope="galaxy" poseMode="landing" isSpatialSceneMounted />
        </CameraTransitionProvider>
      </CanvasRouterBridgeContext.Provider>,
    );
    expect(await screen.findByTestId('mock-galaxy-scene')).toBeInTheDocument();

    act(() => {
      currentPathname = '/neighbourhood';
      currentSearchStr = '?center=sol';
      for (const listener of historyListeners) listener();
    });
    expect(await screen.findByTestId('mock-galactic-scene')).toBeInTheDocument();
    expect(useCameraStore.getState().savedNeighbourhoodCamera).toBeNull();
    unmount();
  });
});
