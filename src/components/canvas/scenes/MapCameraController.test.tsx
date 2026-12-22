import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createElement, useEffect, type ReactNode } from 'react';
import { act, render } from '@testing-library/react';
import * as THREE from 'three';
import { GALACTIC_FRAME, MACRO_GALAXY_FRAME } from '../../../config/referenceFrames';
import { ALL_CANVAS_CLAMP_EDGES, useCameraStore } from '../../../stores/useCameraStore';
import { useSettingsStore } from '../../../stores/useSettingsStore';
import { useUIStore } from '../../../stores/useUIStore';
import {
  DEFAULT_CROSS_SCALE_CHOREOGRAPHY_CONFIG,
  computeCrossScaleArrivalFade,
  computeCrossScaleStageDurations,
} from '../../../utils/referenceFrameOrientation';
import { SpatialEntityStoreContext } from '../entity/SpatialEntityContext';
import { createSpatialEntityStore } from '../entity/SpatialEntityStore';
import { CameraTransitionController } from '../instrument/cameraTransitionEngine';
import { CameraTransitionProvider } from '../instrument/useCameraTransition';
import {
  clearPendingCrossScaleArrival,
  computeTiltedArrivalEntryPose,
  hasPendingCrossScaleArrival,
  setPendingCrossScaleArrival,
} from '../instrument/crossScaleArrivalState';
import {
  getCrossScaleInstrumentFade,
  resetCrossScaleInstrumentFade,
} from '../instrument/crossScaleFadeState';
import {
  clearCrossScalePlanePreview,
  getCrossScalePlanePreviewState,
  getCrossScaleSceneScale,
  resetCrossScaleSceneScale,
} from '../instrument/crossScaleVisualState';
import { MapCameraController } from './MapCameraController';
import { GALAXY_LANDING_POSE, GALAXY_SOLAR_QUADRANT_POSE } from './mapLandingPoses';

let mockCamera: THREE.PerspectiveCamera;
let activeMockCamera: THREE.Camera;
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
      media: query, onchange: null, addListener: vi.fn(), removeListener: vi.fn(),
      addEventListener: vi.fn(), removeEventListener: vi.fn(), dispatchEvent: vi.fn(),
    })),
  });
}

vi.mock('@react-three/fiber', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@react-three/fiber')>();
  return {
    ...actual,
    useFrame: (cb: (state: unknown, delta: number) => void) => { frameCallbacks.push(cb); },
    useThree: (selector?: (s: unknown) => unknown) => {
      const get = () => ({
        camera: activeMockCamera,
        controls: activeMockControls,
        size: { width: 1920, height: 1080 },
        invalidate: mockInvalidate,
      });
      const state = {
        camera: activeMockCamera,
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
      cb({ camera: activeMockCamera, controls: activeMockControls, invalidate: mockInvalidate }, 0.016);
    }
  }
}

const withTransitionProvider = (node: ReactNode) =>
  createElement(CameraTransitionProvider, null, node);

describe('MapCameraController', () => {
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

    mockCamera = new THREE.PerspectiveCamera(35, 16 / 9, 0.1, 1000);
    activeMockCamera = mockCamera;
    mockCamera.position.set(0, -35, 20);
    mockCamera.up.set(0, 0, 1);
    mockCamera.lookAt(0, 0, 0);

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

  describe('galaxy scale', () => {
    it('applies canonical landing pose, enforces 0.08–95 kpc limits, restores baseFov 45, and isolates savedGalaxyCamera', () => {
      const sentinelNeighbourhood = {
        position: [12, -30, 18] as [number, number, number],
        target: [3, 4, -1] as [number, number, number],
        up: [0, 0, 1] as [number, number, number],
        zoom: 1.5,
        focalDistance: 36,
        centerKey: '3,4,-1',
      };
      useCameraStore.getState().setSavedNeighbourhoodCamera(sentinelNeighbourhood);

      render(withTransitionProvider(createElement(MapCameraController, { scale: 'galaxy' })));

      expect(mockControls.minDistance).toBe(0.08);
      expect(mockControls.maxDistance).toBe(95.0);
      expect(mockCamera.fov).toBe(MACRO_GALAXY_FRAME.camera.baseFov);
      expect(mockControls.target.x).toBeCloseTo(GALAXY_LANDING_POSE.target[0], 5);
      expect(mockCamera.position.x).toBeCloseTo(GALAXY_LANDING_POSE.position[0], 5);
      expect(useCameraStore.getState().savedGalaxyCamera?.target).toEqual(GALAXY_LANDING_POSE.target);
      expect(useCameraStore.getState().savedNeighbourhoodCamera).toEqual(sentinelNeighbourhood);
    });

    it('supports solar-quadrant poseMode and overrides stale savedGalaxyCamera on direct mount and arrival glide', () => {
      const stale = {
        position: [-12, -40, 18] as [number, number, number],
        target: [8.178, 0, 0] as [number, number, number],
        up: [0, 0, 1] as [number, number, number],
        zoom: 1.4,
        focalDistance: 44.6,
      };
      useCameraStore.getState().setSavedGalaxyCamera(stale);

      const { unmount } = render(
        withTransitionProvider(createElement(MapCameraController, { scale: 'galaxy', poseMode: 'solar-quadrant' })),
      );
      expect(mockControls.target.x).toBeCloseTo(GALAXY_SOLAR_QUADRANT_POSE.target[0], 5);
      expect(mockCamera.position.distanceTo(mockControls.target)).toBeCloseTo(10.5, 4);
      unmount();

      useCameraStore.getState().setSavedGalaxyCamera({
        position: [-5, -12, 8], target: [6, 1, -0.5], up: [0, 0, 1], zoom: 1.1, focalDistance: 17.18,
      });
      const { unmount: unmount2 } = render(
        withTransitionProvider(createElement(MapCameraController, { scale: 'galaxy' })),
      );
      expect(mockControls.target.toArray()).toEqual([6, 1, -0.5]);
      expect(mockCamera.position.toArray()).toEqual([-5, -12, 8]);
      unmount2();

      const nowSpy = vi.spyOn(performance, 'now').mockReturnValue(12000);
      useCameraStore.getState().setSavedGalaxyCamera(stale);
      setPendingCrossScaleArrival({
        direction: 'out', targetScope: 'galaxy', durationSec: 0.9, frameTiltRad: 0, tiltAxis: [1, 0, 0],
      });
      render(
        withTransitionProvider(createElement(MapCameraController, { scale: 'galaxy', poseMode: 'solar-quadrant' })),
      );
      act(() => {
        advanceTransitionFrames([12000, 12900], nowSpy);
      });
      expect(mockControls.target.x).toBeCloseTo(GALAXY_SOLAR_QUADRANT_POSE.target[0], 4);
      expect(mockCamera.position.x).toBeCloseTo(GALAXY_SOLAR_QUADRANT_POSE.position[0], 4);
    });

    it('clamps pan target at 28 kpc and distance bounds [0.08, 95] while emitting clamp bumps', () => {
      const triggerSpy = vi.spyOn(useCameraStore.getState(), 'triggerClampBump');
      render(withTransitionProvider(createElement(MapCameraController, { scale: 'galaxy' })));

      mockControls.target.set(4.2 + 34.0, 0, 0);
      mockCamera.position.set(4.2 + 34.0, -20, 10);
      for (const cb of mockControls.listeners['change'] ?? []) cb();
      expect(Math.hypot(mockControls.target.x - 4.2, mockControls.target.y, mockControls.target.z)).toBeCloseTo(28.0, 4);
      expect(triggerSpy).toHaveBeenCalledWith(ALL_CANVAS_CLAMP_EDGES, 'pan', expect.any(Number));

      triggerSpy.mockClear();
      for (const cb of mockControls.listeners['change'] ?? []) cb();
      expect(triggerSpy).not.toHaveBeenCalled();

      mockControls.target.set(4.2, 0, 0);
      mockCamera.position.set(4.2, -120, 0);
      for (const cb of mockControls.listeners['change'] ?? []) cb();
      expect(mockCamera.position.distanceTo(mockControls.target)).toBeCloseTo(95.0, 4);
      expect(triggerSpy).toHaveBeenCalledWith(ALL_CANVAS_CLAMP_EDGES, 'zoom-out', expect.any(Number));

      mockCamera.position.set(4.2, -0.02, 0);
      for (const cb of mockControls.listeners['change'] ?? []) cb();
      expect(mockCamera.position.distanceTo(mockControls.target)).toBeCloseTo(0.08, 4);
    });

    it('glides smoothly on pendingSearchFrame and persists savedGalaxyCamera without altering savedNeighbourhoodCamera', () => {
      const nowSpy = vi.spyOn(performance, 'now').mockReturnValue(1000);
      useCameraStore.getState().setSavedNeighbourhoodCamera({
        position: [1, 2, 3], target: [0, 0, 0], up: [0, 0, 1], zoom: 1, focalDistance: 3.74, centerKey: '0,0,0',
      });
      render(withTransitionProvider(createElement(MapCameraController, { scale: 'galaxy' })));

      act(() => {
        useCameraStore.getState().requestSearchFrame([8.178, 0, 0], 12);
      });
      expect(useCameraStore.getState().pendingSearchFrame).toBeNull();
      expect(useUIStore.getState().isCameraTransitioning).toBe(true);

      act(() => {
        advanceTransitionFrames([1000, 2500], nowSpy);
      });
      expect(mockControls.target.x).toBeCloseTo(8.178, 3);
      expect(mockCamera.position.distanceTo(mockControls.target)).toBeCloseTo(12, 3);
      expect(useCameraStore.getState().savedGalaxyCamera?.target[0]).toBeCloseTo(8.178, 3);
      expect(useCameraStore.getState().savedNeighbourhoodCamera?.position).toEqual([1, 2, 3]);
    });

    it('protects Stage 2 arrival glide when OrbitControls attaches on render 2 and fades instruments in', () => {
      const nowSpy = vi.spyOn(performance, 'now').mockReturnValue(4000);
      const startSpy = vi.spyOn(CameraTransitionController.prototype, 'start');
      activeMockControls = undefined;
      setPendingCrossScaleArrival({
        direction: 'out', targetScope: 'galaxy', durationSec: 0.9, frameTiltRad: -Math.PI / 4, tiltAxis: [1, 0, 0],
      });

      let cameraPosAtPassive: [number, number, number] | null = null;
      const Probe = () => {
        useEffect(() => {
          cameraPosAtPassive = [mockCamera.position.x, mockCamera.position.y, mockCamera.position.z];
        }, []);
        return null;
      };

      const { rerender } = render(
        withTransitionProvider(
          createElement('div', null, createElement(Probe), createElement(MapCameraController, { scale: 'galaxy', poseMode: 'solar-quadrant' })),
        ),
      );
      expect(hasPendingCrossScaleArrival()).toBe(false);
      expect(getCrossScaleInstrumentFade()).toBe(0);

      const expectedEntry = computeTiltedArrivalEntryPose(
        GALAXY_SOLAR_QUADRANT_POSE.position, GALAXY_SOLAR_QUADRANT_POSE.target, GALAXY_SOLAR_QUADRANT_POSE.up,
        'out', Math.PI / 4, [1, 0, 0],
      );
      expect(cameraPosAtPassive?.[0]).toBeCloseTo(expectedEntry.position[0], 4);

      activeMockControls = mockControls;
      rerender(withTransitionProvider(createElement(MapCameraController, { scale: 'galaxy', poseMode: 'solar-quadrant' })));
      expect(startSpy).not.toHaveBeenCalled();

      act(() => {
        advanceTransitionFrames([4000, 4900], nowSpy);
      });
      expect(getCrossScaleInstrumentFade()).toBe(1);
      expect(mockControls.target.x).toBeCloseTo(GALAXY_SOLAR_QUADRANT_POSE.target[0], 4);
    });

    it('flushes a pendingSearchFrame queued during Stage 2 arrival once the arrival glide settles', () => {
      const nowSpy = vi.spyOn(performance, 'now').mockReturnValue(5000);
      setPendingCrossScaleArrival({
        direction: 'out', targetScope: 'galaxy', durationSec: 0.9, frameTiltRad: -Math.PI / 4, tiltAxis: [1, 0, 0],
      });
      render(withTransitionProvider(createElement(MapCameraController, { scale: 'galaxy', poseMode: 'solar-quadrant' })));

      act(() => {
        useCameraStore.getState().requestSearchFrame([8.178, 0, 0], 10);
      });
      expect(useCameraStore.getState().pendingSearchFrame).not.toBeNull();

      act(() => {
        advanceTransitionFrames([5000, 5900], nowSpy);
      });
      expect(useCameraStore.getState().pendingSearchFrame).toBeNull();
      act(() => {
        advanceTransitionFrames([5900, 7500], nowSpy);
      });
      expect(mockControls.target.x).toBeCloseTo(8.178, 3);
      expect(mockCamera.position.distanceTo(mockControls.target)).toBeCloseTo(10, 3);
    });

    it('emits onPanCommit on end and bypasses transitionTo when suppressCenterTransition is true for matching echo', () => {
      const onPanCommit = vi.fn();
      const { rerender } = render(
        withTransitionProvider(
          createElement(MapCameraController, {
            scale: 'galaxy', target: [0, 0, 0], hasExplicitCenter: true, onPanCommit,
          }),
        ),
      );

      mockControls.target.set(1.24, -0.51, 0.12);
      mockCamera.position.set(1.24, -20.51, 10.12);
      for (const cb of mockControls.listeners['end'] ?? []) cb();

      expect(onPanCommit).toHaveBeenCalledTimes(1);
      expect(onPanCommit).toHaveBeenCalledWith([1.24, -0.51, 0.12]);

      const startSpy = vi.spyOn(CameraTransitionController.prototype, 'start');
      rerender(
        withTransitionProvider(
          createElement(MapCameraController, {
            scale: 'galaxy', target: [1.2, -0.5, 0.1], hasExplicitCenter: true, suppressCenterTransition: true, onPanCommit,
          }),
        ),
      );
      expect(startSpy).not.toHaveBeenCalled();
      expect(useUIStore.getState().isCameraTransitioning).toBe(false);
    });

    it('handles late controls attach, StrictMode controls replace, recenter, poseMode switch, and unmount guard', () => {
      activeMockControls = undefined;
      const { rerender, unmount } = render(
        withTransitionProvider(createElement(MapCameraController, { scale: 'galaxy' })),
      );
      expect(useCameraStore.getState().savedGalaxyCamera).toBeNull();

      activeMockControls = mockControls;
      rerender(withTransitionProvider(createElement(MapCameraController, { scale: 'galaxy' })));
      expect(mockControls.target.x).toBeCloseTo(GALAXY_LANDING_POSE.target[0], 5);
      expect(useCameraStore.getState().focalDistance).toBeCloseTo(28.0, 4);

      const freshControls = {
        ...mockControls,
        target: new THREE.Vector3(0, 0, 0),
        update: vi.fn(),
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
        listeners: {},
      };
      activeMockControls = freshControls;
      rerender(withTransitionProvider(createElement(MapCameraController, { scale: 'galaxy' })));
      expect(freshControls.target.x).toBeCloseTo(GALAXY_LANDING_POSE.target[0], 4);
      expect(mockCamera.position.distanceTo(freshControls.target)).toBeCloseTo(28.0, 2);

      useUIStore.getState().setCameraTransitioning(true);
      freshControls.target.set(10, 10, 2);
      unmount();
      expect(useCameraStore.getState().savedGalaxyCamera?.target).toEqual(GALAXY_LANDING_POSE.target);

      useUIStore.getState().setCameraTransitioning(false);
      activeMockControls = mockControls;
      const nowSpy = vi.spyOn(performance, 'now').mockReturnValue(15000);
      const { rerender: rerender2 } = render(
        withTransitionProvider(createElement(MapCameraController, { scale: 'galaxy', poseMode: 'landing' })),
      );
      mockControls.target.set(12, -4, 1);
      act(() => {
        useCameraStore.getState().triggerRecenter();
      });
      act(() => {
        advanceTransitionFrames([15000, 16500], nowSpy);
      });
      expect(mockControls.target.x).toBeCloseTo(GALAXY_LANDING_POSE.target[0], 4);

      rerender2(withTransitionProvider(createElement(MapCameraController, { scale: 'galaxy', poseMode: 'solar-quadrant' })));
      act(() => {
        advanceTransitionFrames([16500, 18000], nowSpy);
      });
      expect(mockControls.target.x).toBeCloseTo(GALAXY_SOLAR_QUADRANT_POSE.target[0], 4);
    });
  });

  describe('neighbourhood scale', () => {
    it('glides on target change, honours reduced motion, emits onPanCommit on end, and suppresses during transitions', () => {
      const nowSpy = vi.spyOn(performance, 'now').mockReturnValue(1000);
      const onPanCommit = vi.fn();
      const { rerender } = render(
        withTransitionProvider(createElement(MapCameraController, { scale: 'neighbourhood', target: [0, 0, 0], onPanCommit })),
      );

      rerender(
        withTransitionProvider(createElement(MapCameraController, { scale: 'neighbourhood', target: [10, -5, 2], onPanCommit })),
      );
      expect(useUIStore.getState().isCameraTransitioning).toBe(true);
      act(() => {
        advanceTransitionFrames([1000, 1400], nowSpy);
      });
      expect(mockControls.target.x).toBeGreaterThan(0);
      expect(mockControls.target.x).toBeLessThan(10);
      act(() => {
        advanceTransitionFrames([2500], nowSpy);
      });
      expect(mockControls.target.x).toBeCloseTo(10, 4);
      expect(useCameraStore.getState().savedNeighbourhoodCamera?.target[0]).toBeCloseTo(10, 4);

      useUIStore.getState().setCameraTransitioning(true);
      mockControls.target.set(6, 2, 1);
      for (const cb of mockControls.listeners['end'] ?? []) cb();
      expect(onPanCommit).not.toHaveBeenCalled();

      useUIStore.getState().setCameraTransitioning(false);
      mockControls.target.set(5.24, 1.51, -1.03);
      for (const cb of mockControls.listeners['end'] ?? []) cb();
      expect(onPanCommit).toHaveBeenCalledWith([5.24, 1.51, -1.03]);

      setMockReducedMotion(true);
      rerender(
        withTransitionProvider(createElement(MapCameraController, { scale: 'neighbourhood', target: [14, -2, 3], onPanCommit })),
      );
      expect(useUIStore.getState().isCameraTransitioning).toBe(false);
      expect(mockControls.target.x).toBeCloseTo(14, 4);
    });

    it('keeps focusFromSearch from gliding to [0,0,0] when hasExplicitCenter is false and restricts isTransientZero', () => {
      const { rerender, unmount } = render(
        withTransitionProvider(createElement(MapCameraController, { scale: 'neighbourhood', target: [12, 4, -3], hasExplicitCenter: true })),
      );
      rerender(
        withTransitionProvider(createElement(MapCameraController, { scale: 'neighbourhood', target: [0, 0, 0], hasExplicitCenter: false })),
      );
      act(() => {
        useCameraStore.getState().focusFromSearch('sirius');
      });
      expect(useUIStore.getState().isCameraTransitioning).toBe(false);
      expect(mockControls.target.toArray()).toEqual([12, 4, -3]);
      unmount();

      useCameraStore.getState().setSavedNeighbourhoodCamera({
        position: [10, -25, 15], target: [10, 5, 0], up: [0, 0, 1], zoom: 1.4, focalDistance: 30, centerKey: '10,5,0',
      });
      render(
        withTransitionProvider(createElement(MapCameraController, { scale: 'neighbourhood', target: [0, 0, 0], hasExplicitCenter: true })),
      );
      expect(mockControls.target.toArray()).toEqual([0, 0, 0]);
    });

    it('restores baseFov (45), protects saved pose on unmount during arrival/transition, and runs Stage 2 zoom-out preview choreography', () => {
      mockCamera.fov = 35;
      const updateProjSpy = vi.spyOn(mockCamera, 'updateProjectionMatrix');
      const { unmount } = render(
        withTransitionProvider(createElement(MapCameraController, { scale: 'neighbourhood', target: [0, 0, 0] })),
      );
      expect(mockCamera.fov).toBe(GALACTIC_FRAME.camera.baseFov);
      expect(updateProjSpy).toHaveBeenCalled();

      setPendingCrossScaleArrival({ direction: 'in', targetScope: 'system', durationSec: 0.9 });
      mockControls.target.set(7, 8, 9);
      unmount();
      expect(useCameraStore.getState().savedNeighbourhoodCamera?.target).toEqual([0, 0, 0]);

      const nowSpy = vi.spyOn(performance, 'now').mockReturnValue(6000);
      const outerStore = createSpatialEntityStore();
      outerStore.getState().registerEntity({
        id: 'alpha-centauri', name: 'Alpha Centauri', position: [1.3, 0.2, -0.1], classification: 'star',
      });
      const config = DEFAULT_CROSS_SCALE_CHOREOGRAPHY_CONFIG;
      const durations = computeCrossScaleStageDurations(config);
      setPendingCrossScaleArrival({
        direction: 'out', targetScope: 'neighbourhood', durationSec: durations.arrivalSec,
        frameTiltRad: -Math.PI / 3, tiltAxis: [Math.cos(0.4), Math.sin(0.4), 0],
        planePreviewTargetId: 'alpha-centauri', planePreviewInclinationRad: Math.PI / 3, planePreviewAscendingNodeRad: 0.4, config,
      });

      const { unmount: unmount2 } = render(
        withTransitionProvider(
          createElement(
            SpatialEntityStoreContext.Provider, { value: outerStore },
            createElement(MapCameraController, { scale: 'neighbourhood', target: [0, 0, 0], hasExplicitCenter: false }),
          ),
        ),
      );
      expect(getCrossScaleSceneScale()).toBe(1);
      expect(getCrossScalePlanePreviewState().mode).toBe('holding');
      act(() => {
        advanceTransitionFrames([6000, 6000 + durations.arrivalSec * 500], nowSpy);
      });
      expect(getCrossScaleInstrumentFade()).toBeCloseTo(computeCrossScaleArrivalFade(0.5), 4);
      act(() => {
        advanceTransitionFrames([6000 + durations.arrivalSec * 1000], nowSpy);
      });
      expect(getCrossScaleInstrumentFade()).toBe(1);
      expect(getCrossScalePlanePreviewState().mode).toBe('contracting');
      unmount2();
    });

    it('clears pendingCenterSlug on settle, defers unlockOrthographic and cold-load search frames until ready, and keeps directed search frames uncancelled', () => {
      const nowSpy = vi.spyOn(performance, 'now').mockReturnValue(12000);
      const { rerender, unmount } = render(
        withTransitionProvider(createElement(MapCameraController, { scale: 'neighbourhood', target: [0, 0, 0], hasExplicitCenter: false })),
      );
      act(() => {
        useCameraStore.getState().focusFromSearch('tau-ceti');
      });
      rerender(
        withTransitionProvider(createElement(MapCameraController, { scale: 'neighbourhood', target: [3.16, 1.54, -1.0], hasExplicitCenter: true })),
      );
      act(() => {
        advanceTransitionFrames([12000, 13500], nowSpy);
      });
      expect(useCameraStore.getState().pendingCenterSlug).toBeNull();
      unmount();

      // Defer pendingSearchFrame with unlockOrthographic until PerspectiveCamera attaches
      const orthoCam = new THREE.OrthographicCamera(-20, 20, 15, -15, 0.1, 1000);
      activeMockCamera = orthoCam;
      useSettingsStore.getState().setProjection('top-down');
      useCameraStore.getState().setLocked(true);
      const { rerender: rerenderOrtho, unmount: unmountOrtho } = render(
        withTransitionProvider(createElement(MapCameraController, { scale: 'neighbourhood', target: [0, 0, 0] })),
      );
      act(() => {
        useCameraStore.getState().requestSearchFrame([5, 5, 0], 30, { direction: [0, -1, 0], up: [0, 0, 1], unlockOrthographic: true });
      });
      expect(useSettingsStore.getState().projection).toBe('3d');
      expect(useCameraStore.getState().pendingSearchFrame).not.toBeNull();
      activeMockCamera = mockCamera;
      rerenderOrtho(withTransitionProvider(createElement(MapCameraController, { scale: 'neighbourhood', target: [0, 0, 0] })));
      expect(useCameraStore.getState().pendingSearchFrame).toBeNull();
      act(() => {
        advanceTransitionFrames([13500, 15000], nowSpy);
      });
      expect(mockControls.target.x).toBeCloseTo(5, 4);
      unmountOrtho();

      // Cold-load without controls preserves pendingSearchFrame until OrbitControls mounts
      activeMockControls = undefined;
      useCameraStore.getState().requestSearchFrame([10, 20, 30], 142, { direction: [0, 0, 1], up: [0, 1, 0] });
      const { rerender: rerenderCold } = render(
        withTransitionProvider(createElement(MapCameraController, { scale: 'neighbourhood', target: [0, 0, 0], hasExplicitCenter: false })),
      );
      expect(useCameraStore.getState().pendingSearchFrame).not.toBeNull();
      activeMockControls = mockControls;
      const startSpy = vi.spyOn(CameraTransitionController.prototype, 'start');
      rerenderCold(withTransitionProvider(createElement(MapCameraController, { scale: 'neighbourhood', target: [0, 0, 0], hasExplicitCenter: false })));
      expect(useCameraStore.getState().pendingSearchFrame).toBeNull();
      // Subsequent controls replacement must NOT cancel in-flight directed search frame
      activeMockControls = { ...mockControls };
      rerenderCold(withTransitionProvider(createElement(MapCameraController, { scale: 'neighbourhood', target: [0, 0, 0], hasExplicitCenter: false })));
      expect(startSpy).not.toHaveBeenCalled();
      act(() => {
        advanceTransitionFrames([15000, 16500], nowSpy);
      });
      expect(activeMockControls.target.x).toBeCloseTo(10, 4);
      expect(mockCamera.position.distanceTo(activeMockControls.target)).toBeCloseTo(142, 3);
    });

    it('lands directly on directed pendingSearchFrame during Stage 2 cross-scale arrival and restores Galactic up only for PerspectiveCamera', () => {
      const nowSpy = vi.spyOn(performance, 'now').mockReturnValue(18000);
      useCameraStore.getState().requestSearchFrame([4, 6, 8], 20, { direction: [0, 0, 1], up: [0, 1, 0] });
      setPendingCrossScaleArrival({ direction: 'out', targetScope: 'neighbourhood', durationSec: 0.9 });
      const { unmount } = render(
        withTransitionProvider(createElement(MapCameraController, { scale: 'neighbourhood', target: [0, 0, 0], hasExplicitCenter: false })),
      );
      expect(useCameraStore.getState().pendingSearchFrame).toBeNull();
      act(() => {
        advanceTransitionFrames([18000, 18900], nowSpy);
      });
      expect(mockControls.target.x).toBeCloseTo(4, 4);
      expect(mockCamera.position.z).toBeCloseTo(28, 3);
      unmount();

      // Tilted PerspectiveCamera restores Galactic up [0,0,1]; Orthographic keeps [0,1,0]
      mockCamera.position.set(0, 0, 50);
      mockCamera.up.set(0.2, 0.8, 0.5).normalize();
      const { rerender } = render(
        withTransitionProvider(createElement(MapCameraController, { scale: 'neighbourhood', target: [0, 0, 0] })),
      );
      rerender(withTransitionProvider(createElement(MapCameraController, { scale: 'neighbourhood', target: [8, -4, 2] })));
      act(() => {
        advanceTransitionFrames([18900, 20400], nowSpy);
      });
      expect(mockCamera.up.z).toBeCloseTo(1, 4);

      const orthoCam = new THREE.OrthographicCamera(-20, 20, 15, -15, 0.1, 1000);
      orthoCam.position.set(8, -4, 50);
      orthoCam.up.set(0, 1, 0);
      activeMockCamera = orthoCam;
      act(() => {
        useCameraStore.getState().setLocked(true);
      });
      rerender(withTransitionProvider(createElement(MapCameraController, { scale: 'neighbourhood', target: [12, 0, 0] })));
      act(() => {
        advanceTransitionFrames([20400, 21900], nowSpy);
      });
      expect(orthoCam.up.toArray()).toEqual([0, 1, 0]);
    });
  });
});
