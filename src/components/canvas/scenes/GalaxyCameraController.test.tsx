import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { createElement, useEffect, type ReactNode } from 'react';
import { render, act } from '@testing-library/react';
import * as THREE from 'three';
import { MACRO_GALAXY_FRAME } from '../../../config/referenceFrames';
import { CanvasRouterBridgeContext, type AppRouterAdapter } from '../../../hooks/useSpaLocation';
import { ALL_CANVAS_CLAMP_EDGES, useCameraStore } from '../../../stores/useCameraStore';
import { useSettingsStore } from '../../../stores/useSettingsStore';
import { useUIStore } from '../../../stores/useUIStore';
import { CameraTransitionController } from '../instrument/cameraTransitionEngine';
import { CameraTransitionProvider } from '../instrument/useCameraTransition';
import {
  clearPendingCrossScaleArrival,
  computeTiltedArrivalEntryPose,
  setPendingCrossScaleArrival,
  hasPendingCrossScaleArrival,
} from '../instrument/crossScaleArrivalState';
import {
  getCrossScaleInstrumentFade,
  resetCrossScaleInstrumentFade,
} from '../instrument/crossScaleFadeState';
import {
  clearCrossScalePlanePreview,
  resetCrossScaleSceneScale,
} from '../instrument/crossScaleVisualState';
import {
  GALAXY_LANDING_POSE,
  GALAXY_SOLAR_QUADRANT_POSE,
} from './galaxyLandingHelpers';
import { GalaxyCameraController } from './GalaxyCameraController';

let mockCamera: THREE.PerspectiveCamera;
let mockControls: {
  target: THREE.Vector3;
  enabled: boolean;
  minDistance: number;
  maxDistance: number;
  update: ReturnType<typeof vi.fn>;
  addEventListener: ReturnType<typeof vi.fn>;
  removeEventListener: ReturnType<typeof vi.fn>;
  listeners: Record<string, Array<() => void>>;
};
let activeMockControls: typeof mockControls | undefined;
const mockInvalidate = vi.fn();
const frameCallbacks: Array<(state: unknown, delta: number) => void> = [];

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

vi.mock('@react-three/fiber', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@react-three/fiber')>();
  return {
    ...actual,
    useFrame: (cb: (state: unknown, delta: number) => void) => {
      frameCallbacks.push(cb);
    },
    useThree: (selector?: (s: unknown) => unknown) => {
      const get = () => ({
        camera: mockCamera,
        controls: activeMockControls,
        size: { width: 1920, height: 1080 },
        invalidate: mockInvalidate,
      });
      const state = {
        camera: mockCamera,
        controls: activeMockControls,
        size: { width: 1920, height: 1080 },
        invalidate: mockInvalidate,
        get,
      };
      return selector ? selector(state) : state;
    },
  };
});

function advanceTransitionFrames(stepMs: number[], nowSpy: ReturnType<typeof vi.spyOn>) {
  for (const t of stepMs) {
    nowSpy.mockReturnValue(t);
    for (const cb of [...frameCallbacks]) {
      cb({ camera: mockCamera, controls: activeMockControls, invalidate: mockInvalidate }, 0.016);
    }
  }
}

const withTransitionProvider = (node: ReactNode) =>
  createElement(CameraTransitionProvider, null, node);

describe('GalaxyCameraController', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    frameCallbacks.length = 0;
    setMockReducedMotion(false);
    clearPendingCrossScaleArrival();
    resetCrossScaleInstrumentFade();
    clearCrossScalePlanePreview();
    resetCrossScaleSceneScale();
    useCameraStore.getState().reset();
    useSettingsStore.getState().resetSettings();
    useUIStore.getState().resetUI();

    mockCamera = new THREE.PerspectiveCamera(35, 16 / 9, 0.1, 400);
    mockCamera.position.set(0, -10, 5);
    mockCamera.up.set(0, 1, 0);

    const listeners: Record<string, Array<() => void>> = {};
    mockControls = {
      target: new THREE.Vector3(0, 0, 0),
      enabled: true,
      minDistance: 0,
      maxDistance: Infinity,
      listeners,
      update: vi.fn(),
      addEventListener: vi.fn((type: string, cb: () => void) => {
        (listeners[type] ??= []).push(cb);
      }),
      removeEventListener: vi.fn((type: string, cb: () => void) => {
        listeners[type] = (listeners[type] ?? []).filter((fn) => fn !== cb);
      }),
    };
    activeMockControls = mockControls;
  });

  afterEach(() => {
    vi.restoreAllMocks();
    clearPendingCrossScaleArrival();
    resetCrossScaleInstrumentFade();
    clearCrossScalePlanePreview();
    resetCrossScaleSceneScale();
    setMockReducedMotion(false);
  });

  it('applies canonical landing pose, enforces 0.08–95 kpc limits, restores baseFov 45, and never reads or overwrites savedNeighbourhoodCamera', () => {
    const sentinelNeighbourhood = {
      position: [12, -30, 18] as [number, number, number],
      target: [3, 4, -1] as [number, number, number],
      up: [0, 0, 1] as [number, number, number],
      zoom: 1.5,
      focalDistance: 36,
      centerKey: '3,4,-1',
    };
    useCameraStore.getState().setSavedNeighbourhoodCamera(sentinelNeighbourhood);

    render(withTransitionProvider(createElement(GalaxyCameraController)));

    expect(mockControls.minDistance).toBe(0.08);
    expect(mockControls.maxDistance).toBe(95.0);
    expect(mockCamera.fov).toBe(MACRO_GALAXY_FRAME.camera.baseFov);
    expect(mockControls.target.x).toBeCloseTo(GALAXY_LANDING_POSE.target[0], 5);
    expect(mockControls.target.y).toBeCloseTo(GALAXY_LANDING_POSE.target[1], 5);
    expect(mockControls.target.z).toBeCloseTo(GALAXY_LANDING_POSE.target[2], 5);
    expect(mockCamera.position.x).toBeCloseTo(GALAXY_LANDING_POSE.position[0], 5);
    expect(mockCamera.position.y).toBeCloseTo(GALAXY_LANDING_POSE.position[1], 5);
    expect(mockCamera.position.z).toBeCloseTo(GALAXY_LANDING_POSE.position[2], 5);

    expect(useCameraStore.getState().savedGalaxyCamera?.target).toEqual(GALAXY_LANDING_POSE.target);
    expect(useCameraStore.getState().savedNeighbourhoodCamera).toEqual(sentinelNeighbourhood);
  });

  it('supports solar-quadrant poseMode and restores savedGalaxyCamera on landing mount', () => {
    const { unmount } = render(
      withTransitionProvider(
        createElement(GalaxyCameraController, { poseMode: 'solar-quadrant' }),
      ),
    );

    expect(mockControls.target.x).toBeCloseTo(GALAXY_SOLAR_QUADRANT_POSE.target[0], 5);
    expect(mockControls.target.y).toBeCloseTo(GALAXY_SOLAR_QUADRANT_POSE.target[1], 5);
    expect(mockControls.target.z).toBeCloseTo(GALAXY_SOLAR_QUADRANT_POSE.target[2], 5);
    expect(mockCamera.position.x).toBeCloseTo(GALAXY_SOLAR_QUADRANT_POSE.position[0], 5);
    unmount();

    useCameraStore.getState().setSavedGalaxyCamera({
      position: [-5, -12, 8],
      target: [6, 1, -0.5],
      up: [0, 0, 1],
      zoom: 1.1,
      focalDistance: 17.18,
    });

    render(withTransitionProvider(createElement(GalaxyCameraController)));
    expect(mockControls.target.toArray()).toEqual([6, 1, -0.5]);
    expect(mockCamera.position.toArray()).toEqual([-5, -12, 8]);
  });

  it('clamps pan target radially at maxPanRadiusKpc (28 kpc) and emits pan clamp bump', () => {
    const triggerSpy = vi.spyOn(useCameraStore.getState(), 'triggerClampBump');

    render(withTransitionProvider(createElement(GalaxyCameraController)));

    // Pan well beyond 28 kpc from [4.2, 0, 0]
    mockControls.target.set(4.2 + 34.0, 0, 0);
    mockCamera.position.set(4.2 + 34.0, -20, 10);

    for (const cb of mockControls.listeners['change'] ?? []) cb();

    const dx = mockControls.target.x - 4.2;
    const dy = mockControls.target.y;
    const dz = mockControls.target.z;
    expect(Math.hypot(dx, dy, dz)).toBeCloseTo(28.0, 4);
    expect(mockCamera.position.x).toBeCloseTo(4.2 + 28.0, 4);
    expect(triggerSpy).toHaveBeenCalledWith(ALL_CANVAS_CLAMP_EDGES, 'pan', expect.any(Number));
    expect(useCameraStore.getState().clampBump?.reason).toBe('pan');

    // Subsequent change right on boundary must not re-fire spuriously
    triggerSpy.mockClear();
    for (const cb of mockControls.listeners['change'] ?? []) cb();
    expect(triggerSpy).not.toHaveBeenCalled();
  });

  it('clamps distance bounds [0.08, 95] when controls drift outside range and emits zoom-out clamp bump', () => {
    const triggerSpy = vi.spyOn(useCameraStore.getState(), 'triggerClampBump');

    render(withTransitionProvider(createElement(GalaxyCameraController)));

    mockControls.target.set(4.2, 0, 0);
    mockCamera.position.set(4.2, -120, 0);
    for (const cb of mockControls.listeners['change'] ?? []) cb();

    expect(mockCamera.position.distanceTo(mockControls.target)).toBeCloseTo(95.0, 4);
    expect(triggerSpy).toHaveBeenCalledWith(ALL_CANVAS_CLAMP_EDGES, 'zoom-out', expect.any(Number));

    mockCamera.position.set(4.2, -0.02, 0);
    for (const cb of mockControls.listeners['change'] ?? []) cb();
    expect(mockCamera.position.distanceTo(mockControls.target)).toBeCloseTo(0.08, 4);
  });

  it('glides smoothly on pendingSearchFrame and saves savedGalaxyCamera without altering savedNeighbourhoodCamera', () => {
    const nowSpy = vi.spyOn(performance, 'now').mockReturnValue(1000);
    useCameraStore.getState().setSavedNeighbourhoodCamera({
      position: [1, 2, 3],
      target: [0, 0, 0],
      up: [0, 0, 1],
      zoom: 1,
      focalDistance: 3.74,
      centerKey: '0,0,0',
    });

    render(withTransitionProvider(createElement(GalaxyCameraController)));

    act(() => {
      useCameraStore.getState().requestSearchFrame([8.178, 0, 0], 12);
    });

    expect(useCameraStore.getState().pendingSearchFrame).toBeNull();
    expect(useUIStore.getState().isCameraTransitioning).toBe(true);

    act(() => {
      advanceTransitionFrames([1000, 2500], nowSpy);
    });

    expect(useUIStore.getState().isCameraTransitioning).toBe(false);
    expect(mockControls.target.x).toBeCloseTo(8.178, 3);
    expect(mockCamera.position.distanceTo(mockControls.target)).toBeCloseTo(12, 3);
    expect(useCameraStore.getState().savedGalaxyCamera?.target[0]).toBeCloseTo(8.178, 3);
    expect(useCameraStore.getState().savedNeighbourhoodCamera?.position).toEqual([1, 2, 3]);
  });

  it('consumes pending cross-scale arrival for galaxy, protects Stage 2 glide when OrbitControls attaches, and fades instruments in', () => {
    const nowSpy = vi.spyOn(performance, 'now').mockReturnValue(4000);
    const transitionStartSpy = vi.spyOn(CameraTransitionController.prototype, 'start');

    activeMockControls = undefined;
    setPendingCrossScaleArrival({
      direction: 'out',
      targetScope: 'galaxy',
      durationSec: 0.9,
      frameTiltRad: -Math.PI / 4,
      tiltAxis: [1, 0, 0],
      planePreviewInclinationRad: Math.PI / 4,
      planePreviewAscendingNodeRad: 0,
    });

    let cameraPosAtPassiveEffect: [number, number, number] | null = null;
    const PassiveProbe = () => {
      useEffect(() => {
        cameraPosAtPassiveEffect = [
          mockCamera.position.x,
          mockCamera.position.y,
          mockCamera.position.z,
        ];
      }, []);
      return null;
    };

    const { rerender } = render(
      withTransitionProvider(
        createElement(
          'div',
          null,
          createElement(PassiveProbe),
          createElement(GalaxyCameraController, { poseMode: 'solar-quadrant' }),
        ),
      ),
    );

    expect(hasPendingCrossScaleArrival()).toBe(false);
    expect(getCrossScaleInstrumentFade()).toBe(0);
    expect(useUIStore.getState().isCameraTransitioning).toBe(true);

    const expectedEntry = computeTiltedArrivalEntryPose(
      GALAXY_SOLAR_QUADRANT_POSE.position,
      GALAXY_SOLAR_QUADRANT_POSE.target,
      GALAXY_SOLAR_QUADRANT_POSE.up,
      'out',
      Math.PI / 4,
      [1, 0, 0],
    );
    expect(cameraPosAtPassiveEffect).not.toBeNull();
    expect(cameraPosAtPassiveEffect![0]).toBeCloseTo(expectedEntry.position[0], 4);
    expect(cameraPosAtPassiveEffect![1]).toBeCloseTo(expectedEntry.position[1], 4);
    expect(cameraPosAtPassiveEffect![2]).toBeCloseTo(expectedEntry.position[2], 4);

    // OrbitControls attaches on render 2 -> must NOT cancel or stomp arrival glide
    activeMockControls = mockControls;
    rerender(
      withTransitionProvider(createElement(GalaxyCameraController, { poseMode: 'solar-quadrant' })),
    );

    expect(transitionStartSpy).not.toHaveBeenCalled();
    expect(useUIStore.getState().isCameraTransitioning).toBe(true);

    act(() => {
      advanceTransitionFrames([4000, 4900], nowSpy);
    });

    expect(useUIStore.getState().isCameraTransitioning).toBe(false);
    expect(getCrossScaleInstrumentFade()).toBe(1);
    expect(mockControls.target.x).toBeCloseTo(GALAXY_SOLAR_QUADRANT_POSE.target[0], 4);
    expect(mockCamera.position.x).toBeCloseTo(GALAXY_SOLAR_QUADRANT_POSE.position[0], 4);
    expect(mockCamera.position.y).toBeCloseTo(GALAXY_SOLAR_QUADRANT_POSE.position[1], 4);
    expect(mockCamera.position.z).toBeCloseTo(GALAXY_SOLAR_QUADRANT_POSE.position[2], 4);
  });

  it('does not overwrite savedGalaxyCamera on unmount when isCameraTransitioning or arrival is pending', () => {
    const initialSaved = {
      position: [-3.8, -24, 12] as [number, number, number],
      target: [4.2, 0, 0] as [number, number, number],
      up: [0, 0, 1] as [number, number, number],
      zoom: 1,
      focalDistance: 28,
    };
    useCameraStore.getState().setSavedGalaxyCamera(initialSaved);

    const { unmount } = render(withTransitionProvider(createElement(GalaxyCameraController)));
    useUIStore.getState().setCameraTransitioning(true);
    mockControls.target.set(10, 10, 2);
    unmount();

    expect(useCameraStore.getState().savedGalaxyCamera?.target).toEqual([4.2, 0, 0]);
  });

  it('glides smoothly when switching poseMode between landing and solar-quadrant and preserves target when hasExplicitCenter is false', () => {
    const nowSpy = vi.spyOn(performance, 'now').mockReturnValue(8000);
    const { rerender } = render(
      withTransitionProvider(createElement(GalaxyCameraController, { poseMode: 'landing' })),
    );

    rerender(
      withTransitionProvider(createElement(GalaxyCameraController, { poseMode: 'solar-quadrant' })),
    );

    expect(useUIStore.getState().isCameraTransitioning).toBe(true);
    act(() => {
      advanceTransitionFrames([8000, 9500], nowSpy);
    });

    expect(useUIStore.getState().isCameraTransitioning).toBe(false);
    expect(mockControls.target.x).toBeCloseTo(GALAXY_SOLAR_QUADRANT_POSE.target[0], 4);
    expect(mockControls.target.y).toBeCloseTo(GALAXY_SOLAR_QUADRANT_POSE.target[1], 4);
    expect(mockCamera.position.x).toBeCloseTo(GALAXY_SOLAR_QUADRANT_POSE.position[0], 4);

    act(() => {
      useCameraStore.getState().focusFromSearch('sol');
    });
    expect(useUIStore.getState().isCameraTransitioning).toBe(false);
    expect(mockControls.target.x).toBeCloseTo(GALAXY_SOLAR_QUADRANT_POSE.target[0], 4);
  });

  it('explicitly overrides stale savedGalaxyCamera when mounting with poseMode="solar-quadrant" (both direct mount and arrival glide)', () => {
    const staleGalaxyPose = {
      position: [-12, -40, 18] as [number, number, number],
      target: [8.178, 0, 0] as [number, number, number],
      up: [0, 0, 1] as [number, number, number],
      zoom: 1.4,
      focalDistance: 44.6,
    };
    useCameraStore.getState().setSavedGalaxyCamera(staleGalaxyPose);

    const { unmount } = render(
      withTransitionProvider(createElement(GalaxyCameraController, { poseMode: 'solar-quadrant' })),
    );

    expect(mockControls.target.x).toBeCloseTo(GALAXY_SOLAR_QUADRANT_POSE.target[0], 5);
    expect(mockControls.target.y).toBeCloseTo(GALAXY_SOLAR_QUADRANT_POSE.target[1], 5);
    expect(mockControls.target.z).toBeCloseTo(GALAXY_SOLAR_QUADRANT_POSE.target[2], 5);
    expect(mockCamera.position.x).toBeCloseTo(GALAXY_SOLAR_QUADRANT_POSE.position[0], 5);
    expect(mockCamera.position.y).toBeCloseTo(GALAXY_SOLAR_QUADRANT_POSE.position[1], 5);
    expect(mockCamera.position.z).toBeCloseTo(GALAXY_SOLAR_QUADRANT_POSE.position[2], 5);
    expect(mockCamera.position.distanceTo(mockControls.target)).toBeCloseTo(10.5, 4);
    unmount();

    // Arrival glide with stale savedGalaxyCamera must also glide into GALAXY_SOLAR_QUADRANT_POSE
    const nowSpy = vi.spyOn(performance, 'now').mockReturnValue(12000);
    useCameraStore.getState().setSavedGalaxyCamera(staleGalaxyPose);
    setPendingCrossScaleArrival({
      direction: 'out',
      targetScope: 'galaxy',
      durationSec: 0.9,
      frameTiltRad: 0,
      tiltAxis: [1, 0, 0],
    });

    render(
      withTransitionProvider(createElement(GalaxyCameraController, { poseMode: 'solar-quadrant' })),
    );
    act(() => {
      advanceTransitionFrames([12000, 12900], nowSpy);
    });

    expect(mockControls.target.x).toBeCloseTo(GALAXY_SOLAR_QUADRANT_POSE.target[0], 4);
    expect(mockControls.target.y).toBeCloseTo(GALAXY_SOLAR_QUADRANT_POSE.target[1], 4);
    expect(mockCamera.position.x).toBeCloseTo(GALAXY_SOLAR_QUADRANT_POSE.position[0], 4);
    expect(mockCamera.position.y).toBeCloseTo(GALAXY_SOLAR_QUADRANT_POSE.position[1], 4);
    expect(mockCamera.position.z).toBeCloseTo(GALAXY_SOLAR_QUADRANT_POSE.position[2], 4);
  });

  it('clamps pan/distance, syncs useCameraStore target [4.2, 0, 0] (28.0 kpc), and populates savedGalaxyCamera when OrbitControls attaches on Render 2', () => {
    activeMockControls = undefined;

    const { rerender } = render(
      withTransitionProvider(createElement(GalaxyCameraController)),
    );

    expect(useCameraStore.getState().savedGalaxyCamera).toBeNull();

    // Render 2: OrbitControls attaches with default [0,0,0] target and must immediately align, clamp, sync, and persist
    activeMockControls = mockControls;
    rerender(withTransitionProvider(createElement(GalaxyCameraController)));

    expect(mockControls.target.x).toBeCloseTo(GALAXY_LANDING_POSE.target[0], 5);
    expect(mockControls.target.y).toBeCloseTo(GALAXY_LANDING_POSE.target[1], 5);
    expect(mockControls.target.z).toBeCloseTo(GALAXY_LANDING_POSE.target[2], 5);
    expect(useCameraStore.getState().target).toEqual(GALAXY_LANDING_POSE.target);
    expect(useCameraStore.getState().focalDistance).toBeCloseTo(28.0, 4);
    expect(useCameraStore.getState().savedGalaxyCamera).toEqual({
      position: [...GALAXY_LANDING_POSE.position],
      target: [...GALAXY_LANDING_POSE.target],
      up: [...GALAXY_LANDING_POSE.up],
      zoom: 1,
      focalDistance: 28,
    });
  });

  it('does not poison savedGalaxyCamera with [0, 0, 0] (27.1 kpc) if unmounted before controls restoration completes', () => {
    activeMockControls = undefined;
    const { unmount } = render(
      withTransitionProvider(createElement(GalaxyCameraController)),
    );

    unmount();
    expect(useCameraStore.getState().savedGalaxyCamera).toBeNull();

    // Subsequent remount with controls present must still land on [4.2, 0, 0] at 28.0 kpc
    activeMockControls = mockControls;
    render(withTransitionProvider(createElement(GalaxyCameraController)));
    expect(mockControls.target.x).toBeCloseTo(GALAXY_LANDING_POSE.target[0], 5);
    expect(useCameraStore.getState().focalDistance).toBeCloseTo(28.0, 4);
  });

  it('recenters back to landing pose on triggerRecenter when hasExplicitCenter is false', () => {
    const nowSpy = vi.spyOn(performance, 'now').mockReturnValue(15000);
    render(withTransitionProvider(createElement(GalaxyCameraController)));

    // User pans away from [4.2, 0, 0] without URL explicit center
    mockControls.target.set(12, -4, 1);
    mockCamera.position.set(4, -28, 13);

    act(() => {
      useCameraStore.getState().triggerRecenter();
    });
    expect(useUIStore.getState().isCameraTransitioning).toBe(true);

    act(() => {
      advanceTransitionFrames([15000, 16500], nowSpy);
    });
    expect(useUIStore.getState().isCameraTransitioning).toBe(false);
    expect(mockControls.target.x).toBeCloseTo(GALAXY_LANDING_POSE.target[0], 4);
    expect(mockControls.target.y).toBeCloseTo(GALAXY_LANDING_POSE.target[1], 4);
    expect(mockControls.target.z).toBeCloseTo(GALAXY_LANDING_POSE.target[2], 4);
  });

  it('replaces URL ?center with numeric coordinates after right-button pan and skips redundant transitionTo on matching prop echo', () => {
    const navigate = vi.fn();
    const mockRouter: AppRouterAdapter = {
      navigate,
      state: { location: { pathname: '/galaxy', search: { center: 'sol' } } },
    };

    const { rerender } = render(
      createElement(
        CanvasRouterBridgeContext.Provider,
        { value: mockRouter },
        withTransitionProvider(
          createElement(GalaxyCameraController, {
            target: [0, 0, 0],
            hasExplicitCenter: true,
          }),
        ),
      ),
    );

    mockControls.target.set(1.24, -0.51, 0.12);
    mockCamera.position.set(1.24, -20.51, 10.12);
    for (const cb of mockControls.listeners['end'] ?? []) cb();

    expect(navigate).toHaveBeenCalledTimes(1);
    const navCall = navigate.mock.calls[0]?.[0];
    expect(navCall.to).toBe('.');
    expect(navCall.replace).toBe(true);
    expect(navCall.search({ center: 'sol' })).toEqual({ center: '1.2,-0.5,0.1' });

    const transitionSpy = vi.spyOn(CameraTransitionController.prototype, 'start');
    rerender(
      createElement(
        CanvasRouterBridgeContext.Provider,
        { value: mockRouter },
        withTransitionProvider(
          createElement(GalaxyCameraController, {
            target: [1.2, -0.5, 0.1],
            hasExplicitCenter: true,
          }),
        ),
      ),
    );
    expect(transitionSpy).not.toHaveBeenCalled();
    expect(useUIStore.getState().isCameraTransitioning).toBe(false);
  });

  it('re-snaps target and camera pose when OrbitControls instance is replaced under StrictMode after initial restore', () => {
    const { rerender } = render(
      withTransitionProvider(createElement(GalaxyCameraController, { poseMode: 'landing' })),
    );

    expect(mockControls.target.x).toBeCloseTo(GALAXY_LANDING_POSE.target[0], 4);
    expect(mockCamera.position.distanceTo(mockControls.target)).toBeCloseTo(28.0, 2);

    const freshControls = {
      ...mockControls,
      target: new THREE.Vector3(0, 0, 0),
      update: vi.fn(),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      listeners: {},
    };
    activeMockControls = freshControls;

    rerender(
      withTransitionProvider(createElement(GalaxyCameraController, { poseMode: 'landing' })),
    );

    expect(freshControls.target.x).toBeCloseTo(GALAXY_LANDING_POSE.target[0], 4);
    expect(freshControls.target.y).toBeCloseTo(GALAXY_LANDING_POSE.target[1], 4);
    expect(freshControls.target.z).toBeCloseTo(GALAXY_LANDING_POSE.target[2], 4);
    expect(mockCamera.position.distanceTo(freshControls.target)).toBeCloseTo(28.0, 2);
  });
});
