import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { createElement, type ReactNode } from 'react';
import { render, act } from '@testing-library/react';
import * as THREE from 'three';
import { MACRO_GALAXY_FRAME } from '../../../../config/referenceFrames';
import type { GalaxyCameraPreset } from '../../../../types/galaxyField';
import { ALL_CANVAS_CLAMP_EDGES, useCameraStore } from '../../../../stores/useCameraStore';
import { useUIStore } from '../../../../stores/useUIStore';
import { CameraTransitionController } from '../../instrument/cameraTransitionEngine';
import { CameraTransitionProvider } from '../../instrument/useCameraTransition';
import {
  clearPendingCrossScaleArrival,
  hasPendingCrossScaleArrival,
  setPendingCrossScaleArrival,
} from '../../instrument/crossScaleArrivalState';
import {
  getCrossScaleInstrumentFade,
  resetCrossScaleInstrumentFade,
} from '../../instrument/crossScaleFadeState';
import {
  clearCrossScalePlanePreview,
  resetCrossScaleSceneScale,
} from '../../instrument/crossScaleVisualState';
import { computeGalaxyCameraPosition } from './galaxyCameraHelpers';
import { GalaxyCameraController } from './GalaxyCameraController';

let mockCamera: THREE.PerspectiveCamera;
let mockControls: {
  target: THREE.Vector3;
  enabled: boolean;
  minDistance?: number;
  maxDistance?: number;
  update: ReturnType<typeof vi.fn>;
  addEventListener: ReturnType<typeof vi.fn>;
  removeEventListener: ReturnType<typeof vi.fn>;
  listeners: Record<string, Array<() => void>>;
};
let activeMockControls: typeof mockControls | undefined;
const mockInvalidate = vi.fn();
const frameCallbacks: Array<(state: unknown, delta: number) => void> = [];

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

const LANDING_PRESET: GalaxyCameraPreset = {
  id: 'landing',
  label: 'Galactic Overview',
  targetKpc: [8.178, 0, 0],
  distanceKpc: 52,
  azimuthDeg: 22,
  elevationDeg: 38,
};

const SOLAR_QUADRANT_PRESET: GalaxyCameraPreset = {
  id: 'solarQuadrant',
  label: 'Solar Quadrant',
  targetKpc: [0.4, 0.2, 0],
  distanceKpc: 10.5,
  azimuthDeg: 24,
  elevationDeg: 34,
};

describe('GalaxyCameraController', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    frameCallbacks.length = 0;
    clearPendingCrossScaleArrival();
    resetCrossScaleInstrumentFade();
    clearCrossScalePlanePreview();
    resetCrossScaleSceneScale();
    useCameraStore.getState().reset();
    useUIStore.getState().resetUI();

    mockCamera = new THREE.PerspectiveCamera(45, 16 / 9, 0.02, 600);
    mockCamera.position.set(0, -35, 20);
    mockCamera.up.set(0, 0, 1);
    mockCamera.lookAt(0, 0, 0);

    const listeners: Record<string, Array<() => void>> = {};
    mockControls = {
      target: new THREE.Vector3(0, 0, 0),
      enabled: true,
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
  });

  it('applies MACRO_GALAXY_FRAME defaults on mount, enforces min/maxDistance on controls, and syncs store', () => {
    render(withTransitionProvider(createElement(GalaxyCameraController)));

    expect(mockControls.minDistance).toBe(0.55);
    expect(mockControls.maxDistance).toBe(95);
    expect(mockControls.target.toArray()).toEqual(MACRO_GALAXY_FRAME.camera.defaultTarget);
    expect(mockCamera.position.toArray()).toEqual(MACRO_GALAXY_FRAME.camera.defaultPosition);
    expect(mockCamera.up.toArray()).toEqual([0, 0, 1]);
    expect(useCameraStore.getState().target).toEqual(MACRO_GALAXY_FRAME.camera.defaultTarget);
    expect(mockInvalidate).toHaveBeenCalled();
  });

  it('transitions smoothly when switching to a different initialPreset or incrementing recenterTick', () => {
    const nowSpy = vi.spyOn(performance, 'now').mockReturnValue(1000);
    const { rerender } = render(
      withTransitionProvider(
        createElement(GalaxyCameraController, { initialPreset: LANDING_PRESET }),
      ),
    );

    expect(mockControls.target.x).toBeCloseTo(8.178, 3);

    rerender(
      withTransitionProvider(
        createElement(GalaxyCameraController, { initialPreset: SOLAR_QUADRANT_PRESET }),
      ),
    );

    expect(useUIStore.getState().isCameraTransitioning).toBe(true);
    act(() => {
      advanceTransitionFrames([1000, 2200], nowSpy);
    });

    const sqPos = computeGalaxyCameraPosition(SOLAR_QUADRANT_PRESET);
    expect(useUIStore.getState().isCameraTransitioning).toBe(false);
    expect(mockControls.target.x).toBeCloseTo(0.4, 3);
    expect(mockControls.target.y).toBeCloseTo(0.2, 3);
    expect(mockCamera.position.x).toBeCloseTo(sqPos[0], 3);
    expect(mockCamera.position.y).toBeCloseTo(sqPos[1], 3);
    expect(mockCamera.position.z).toBeCloseTo(sqPos[2], 3);
  });

  it('consumes pending galaxy arrival, glides to solarQuadrant, and survives late controls attach and landing preset prop', () => {
    const nowSpy = vi.spyOn(performance, 'now').mockReturnValue(4000);
    const transitionSpy = vi.spyOn(CameraTransitionController.prototype, 'startPose');
    activeMockControls = undefined;

    setPendingCrossScaleArrival({
      direction: 'out',
      targetScope: 'galaxy',
      durationSec: 1.0,
    });

    const { rerender } = render(withTransitionProvider(createElement(GalaxyCameraController)));

    expect(hasPendingCrossScaleArrival()).toBe(false);
    expect(getCrossScaleInstrumentFade()).toBe(0);
    expect(useUIStore.getState().isCameraTransitioning).toBe(true);
    expect(transitionSpy).toHaveBeenCalledTimes(1);

    // Controls attach on render 2 and catalog loads with default landing preset -> must NOT stomp arrival!
    activeMockControls = mockControls;
    rerender(
      withTransitionProvider(
        createElement(GalaxyCameraController, {
          initialPreset: LANDING_PRESET,
          arrivalPreset: SOLAR_QUADRANT_PRESET,
        }),
      ),
    );
    expect(transitionSpy).toHaveBeenCalledTimes(1);

    act(() => {
      advanceTransitionFrames([4000, 5000], nowSpy);
    });

    const sqPos = computeGalaxyCameraPosition(SOLAR_QUADRANT_PRESET);
    expect(useUIStore.getState().isCameraTransitioning).toBe(false);
    expect(getCrossScaleInstrumentFade()).toBe(1);
    expect(mockControls.target.x).toBeCloseTo(0.4, 3);
    expect(mockControls.target.y).toBeCloseTo(0.2, 3);
    expect(mockCamera.position.x).toBeCloseTo(sqPos[0], 3);
    expect(mockCamera.position.y).toBeCloseTo(sqPos[1], 3);
    expect(mockCamera.position.z).toBeCloseTo(sqPos[2], 3);
  });

  it('enforces pan clamp (extent/2 = 60 kpc) and maxDistance clamp (95 kpc) on OrbitControls change with CanvasClampGlow bumps', () => {
    render(withTransitionProvider(createElement(GalaxyCameraController)));

    // Push target beyond pan half-extent (60 kpc)
    mockControls.target.set(72, 0, 0);
    mockCamera.position.set(72, -10, 10);
    for (const cb of mockControls.listeners['change'] ?? []) cb();

    expect(mockControls.target.x).toBe(60);
    expect(mockCamera.position.x).toBeCloseTo(60, 5);
    expect(useCameraStore.getState().clampBump?.reason).toBe('pan');

    // Push camera beyond maxDistance (95 kpc)
    useCameraStore.getState().reset();
    mockControls.target.set(0, 0, 0);
    mockCamera.position.set(0, -105, 0);
    for (const cb of mockControls.listeners['change'] ?? []) cb();

    expect(mockCamera.position.distanceTo(mockControls.target)).toBeCloseTo(95, 4);
    expect(useCameraStore.getState().clampBump?.reason).toBe('zoom-out');
    expect(useCameraStore.getState().clampBump?.edges).toEqual(ALL_CANVAS_CLAMP_EDGES);

    // Suppresses clamp while isCameraTransitioning is true
    useCameraStore.getState().reset();
    useUIStore.getState().setCameraTransitioning(true);
    mockControls.target.set(80, 0, 0);
    for (const cb of mockControls.listeners['change'] ?? []) cb();
    expect(mockControls.target.x).toBe(80);
    expect(useCameraStore.getState().clampBump).toBeNull();
  });

  it('attaches change and end listeners and syncs live galaxy pose to useCameraStore when idle', () => {
    render(withTransitionProvider(createElement(GalaxyCameraController)));

    expect(mockControls.listeners['change']).toHaveLength(1);
    expect(mockControls.listeners['end']).toHaveLength(1);

    mockControls.target.set(10, 5, 0);
    mockCamera.position.set(10, -20, 15);
    for (const cb of mockControls.listeners['change'] ?? []) cb();

    expect(useCameraStore.getState().target).toEqual([10, 5, 0]);
    expect(useCameraStore.getState().position).toEqual([10, -20, 15]);
    expect(useCameraStore.getState().focalDistance).toBeCloseTo(Math.hypot(0, -25, 15), 5);

    mockControls.target.set(12, 6, 1);
    mockCamera.position.set(12, -18, 16);
    for (const cb of mockControls.listeners['end'] ?? []) cb();

    expect(useCameraStore.getState().target).toEqual([12, 6, 1]);
    expect(useCameraStore.getState().position).toEqual([12, -18, 16]);

    // Suppresses pose sync while isCameraTransitioning is true
    const setPoseSpy = vi.spyOn(useCameraStore.getState(), 'setCameraPose');
    useUIStore.getState().setCameraTransitioning(true);
    mockControls.target.set(15, 0, 0);
    for (const cb of mockControls.listeners['change'] ?? []) cb();
    for (const cb of mockControls.listeners['end'] ?? []) cb();
    expect(setPoseSpy).not.toHaveBeenCalled();
  });

  it('consumes pendingSearchFrame with scope galaxy via transitionToPose, clamps distance to 0.55–95 kpc, and ignores non-galaxy frames', () => {
    const nowSpy = vi.spyOn(performance, 'now').mockReturnValue(9000);
    render(withTransitionProvider(createElement(GalaxyCameraController)));

    // Neighbourhood-scoped frame must be ignored
    act(() => {
      useCameraStore.getState().requestSearchFrame([12, -6, 3], 32, { scope: 'neighbourhood' });
    });
    expect(useCameraStore.getState().pendingSearchFrame).not.toBeNull();
    expect(useUIStore.getState().isCameraTransitioning).toBe(false);

    // Galaxy-scoped frame below minDistance (0.1 < 0.55 kpc) clamps to 0.55 kpc
    act(() => {
      useCameraStore.getState().requestSearchFrame([4, -2, 0.5], 0.1, { scope: 'galaxy' });
    });

    expect(useCameraStore.getState().pendingSearchFrame).toBeNull();
    expect(useUIStore.getState().isCameraTransitioning).toBe(true);

    act(() => {
      advanceTransitionFrames([9000, 10500], nowSpy);
    });

    expect(useUIStore.getState().isCameraTransitioning).toBe(false);
    expect(mockControls.target.x).toBeCloseTo(4, 3);
    expect(mockControls.target.y).toBeCloseTo(-2, 3);
    expect(mockControls.target.z).toBeCloseTo(0.5, 3);
    expect(mockCamera.position.distanceTo(mockControls.target)).toBeCloseTo(0.55, 3);
    expect(useCameraStore.getState().target[0]).toBeCloseTo(4, 3);

    // Galaxy-scoped frame above maxDistance (150 > 95 kpc) clamps to 95 kpc
    act(() => {
      useCameraStore.getState().requestSearchFrame([0, 0, 0], 150, { scope: 'galaxy' });
    });
    act(() => {
      advanceTransitionFrames([10500, 12000], nowSpy);
    });
    expect(mockCamera.position.distanceTo(mockControls.target)).toBeCloseTo(95, 2);
  });

  it('lands directly on galaxy-scoped pendingSearchFrame during Stage 2 cross-scale arrival', () => {
    const nowSpy = vi.spyOn(performance, 'now').mockReturnValue(13000);
    useCameraStore.getState().requestSearchFrame([6, -3, 0.2], 14, {
      scope: 'galaxy',
      up: [0, 0, 1],
    });
    setPendingCrossScaleArrival({
      direction: 'out',
      targetScope: 'galaxy',
      durationSec: 1.0,
    });

    render(withTransitionProvider(createElement(GalaxyCameraController)));

    expect(useCameraStore.getState().pendingSearchFrame).toBeNull();
    expect(useUIStore.getState().isCameraTransitioning).toBe(true);

    act(() => {
      advanceTransitionFrames([13000, 14000], nowSpy);
    });

    expect(useUIStore.getState().isCameraTransitioning).toBe(false);
    expect(mockControls.target.x).toBeCloseTo(6, 3);
    expect(mockControls.target.y).toBeCloseTo(-3, 3);
    expect(mockControls.target.z).toBeCloseTo(0.2, 3);
    expect(mockCamera.position.distanceTo(mockControls.target)).toBeCloseTo(14, 2);
  });

  it('smoothly frames centerCoordinates via transitionToPose when focusEntityId/centerCoordinates change, preserving azimuth/elevation and zooming to comfortable distance from overview', () => {
    const nowSpy = vi.spyOn(performance, 'now').mockReturnValue(1000);
    const { rerender } = render(
      withTransitionProvider(
        createElement(GalaxyCameraController, { initialPreset: LANDING_PRESET }),
      ),
    );

    // At landing preset (distance = 52 kpc, azimuth = 22 deg, elevation = 38 deg)
    const initialOffset = mockCamera.position.clone().sub(mockControls.target);
    const initialDir = initialOffset.clone().normalize();
    expect(initialOffset.length()).toBeCloseTo(52, 2);

    rerender(
      withTransitionProvider(
        createElement(GalaxyCameraController, {
          initialPreset: LANDING_PRESET,
          centerCoordinates: [3.2, -1.1, 0.12],
          focusEntityId: 'perseus-arm',
        }),
      ),
    );

    expect(useUIStore.getState().isCameraTransitioning).toBe(true);
    act(() => {
      advanceTransitionFrames([1000, 2500], nowSpy);
    });

    expect(useUIStore.getState().isCameraTransitioning).toBe(false);
    expect(mockControls.target.x).toBeCloseTo(3.2, 3);
    expect(mockControls.target.y).toBeCloseTo(-1.1, 3);
    expect(mockControls.target.z).toBeCloseTo(0.12, 3);

    const settledOffset = mockCamera.position.clone().sub(mockControls.target);
    const settledDir = settledOffset.clone().normalize();
    // Preserves viewing direction (azimuth/elevation) and zooms to comfortable viewing distance (10.5 kpc)
    expect(settledDir.x).toBeCloseTo(initialDir.x, 3);
    expect(settledDir.y).toBeCloseTo(initialDir.y, 3);
    expect(settledDir.z).toBeCloseTo(initialDir.z, 3);
    expect(settledOffset.length()).toBeCloseTo(10.5, 2);
  });

  it('frames deep-linked centerCoordinates on initial mount and preserves close zoom distance on subsequent region switches', () => {
    const nowSpy = vi.spyOn(performance, 'now').mockReturnValue(2000);
    const { rerender } = render(
      withTransitionProvider(
        createElement(GalaxyCameraController, {
          initialPreset: LANDING_PRESET,
          centerCoordinates: [1.5, 2.5, 0.1],
          focusEntityId: 'orion-cloud',
        }),
      ),
    );

    expect(mockControls.target.x).toBeCloseTo(1.5, 3);
    expect(mockControls.target.y).toBeCloseTo(2.5, 3);
    expect(mockControls.target.z).toBeCloseTo(0.1, 3);
    expect(mockCamera.position.distanceTo(mockControls.target)).toBeCloseTo(10.5, 2);

    // Zoom user closer manually (6 kpc <= 16 kpc threshold), then switch to another region
    mockCamera.position.set(1.5, 2.5 - 6, 0.1);
    rerender(
      withTransitionProvider(
        createElement(GalaxyCameraController, {
          initialPreset: LANDING_PRESET,
          centerCoordinates: [-0.5, 0.8, -0.05],
          focusEntityId: 'local-bubble',
        }),
      ),
    );

    act(() => {
      advanceTransitionFrames([2000, 3500], nowSpy);
    });

    expect(mockControls.target.x).toBeCloseTo(-0.5, 3);
    expect(mockControls.target.y).toBeCloseTo(0.8, 3);
    expect(mockControls.target.z).toBeCloseTo(-0.05, 3);
    expect(mockCamera.position.distanceTo(mockControls.target)).toBeCloseTo(6, 2);
  });

  it('frames centerCoordinates even if regionsCatalog hydrates after mount or after a cross-scale arrival', () => {
    const nowSpy = vi.spyOn(performance, 'now').mockReturnValue(5000);
    setPendingCrossScaleArrival({
      direction: 'out',
      targetScope: 'galaxy',
      durationSec: 1.0,
    });

    const { rerender } = render(
      withTransitionProvider(createElement(GalaxyCameraController)),
    );

    act(() => {
      advanceTransitionFrames([5000, 6200], nowSpy);
    });

    // User clicks a region after arrival completed -> must frame despite prior arrival consumption
    rerender(
      withTransitionProvider(
        createElement(GalaxyCameraController, {
          initialPreset: LANDING_PRESET,
          arrivalPreset: SOLAR_QUADRANT_PRESET,
          centerCoordinates: [8.178, 0, -0.35],
          focusEntityId: 'sagittarius-a-star',
        }),
      ),
    );

    expect(useUIStore.getState().isCameraTransitioning).toBe(true);
    act(() => {
      advanceTransitionFrames([6200, 8000], nowSpy);
    });

    expect(mockControls.target.x).toBeCloseTo(8.178, 3);
    expect(mockControls.target.y).toBeCloseTo(0, 3);
    expect(mockControls.target.z).toBeCloseTo(-0.35, 3);
  });
});
