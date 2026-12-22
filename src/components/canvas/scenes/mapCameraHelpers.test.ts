import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { GALACTIC_UP } from '../../../config/galacticConstants';
import { useCameraStore } from '../../../stores/useCameraStore';
import { useUIStore } from '../../../stores/useUIStore';
import {
  clearPendingCrossScaleArrival,
  setPendingCrossScaleArrival,
} from '../instrument/crossScaleArrivalState';
import { getStandardInitialCamera } from '../cartography';
import {
  applyImmediateCameraPose,
  computeCameraPoseSnapshot,
} from './cameraControllerUtils';
import {
  GALAXY_MAP_CAMERA_CONFIG,
  NEIGHBOURHOOD_MAP_CAMERA_CONFIG,
} from './mapCameraConfig';
import {
  bindMapControlsListeners,
  dispatchMapSearchFrame,
  isCameraTiltedOffGalacticUp,
  persistMapPoseToStore,
  resolveGalacticRestorePose,
  syncAndPersistMapPose,
  syncCameraPoseSnapshotToStore,
} from './mapCameraHelpers';

describe('mapCameraHelpers', () => {
  beforeEach(() => {
    useCameraStore.getState().reset();
    useUIStore.getState().resetUI();
    clearPendingCrossScaleArrival();
  });

  afterEach(() => {
    clearPendingCrossScaleArrival();
    vi.restoreAllMocks();
  });

  it('computes camera pose snapshot using controls target or fallback target', () => {
    const camera = new THREE.PerspectiveCamera(45, 16 / 9, 0.1, 1000);
    camera.position.set(0, 0, 10);
    camera.up.set(0, 1, 0);
    camera.zoom = 1.5;
    const controls = { target: new THREE.Vector3(0, 0, 2) };

    expect(computeCameraPoseSnapshot(camera, controls, [9, 9, 9])).toEqual({
      position: [0, 0, 10],
      target: [0, 0, 2],
      up: [0, 1, 0],
      zoom: 1.5,
      focalDistance: 8,
    });

    const withoutControls = computeCameraPoseSnapshot(camera, undefined, [0, 0, 4]);
    expect(withoutControls.target).toEqual([0, 0, 4]);
    expect(withoutControls.focalDistance).toBe(6);
  });

  it('persists camera pose only when enabled and delta exceeds threshold or force is true', () => {
    const baseSnapshot = {
      position: [0, -35, 20] as [number, number, number],
      target: [0, 0, 0] as [number, number, number],
      up: [0, 0, 1] as [number, number, number],
      zoom: 1,
      focalDistance: 40,
    };

    persistMapPoseToStore(baseSnapshot, false, true, NEIGHBOURHOOD_MAP_CAMERA_CONFIG.writeSavedPose);
    expect(useCameraStore.getState().savedNeighbourhoodCamera).toBeNull();

    persistMapPoseToStore(baseSnapshot, true, true, NEIGHBOURHOOD_MAP_CAMERA_CONFIG.writeSavedPose);
    expect(useCameraStore.getState().savedNeighbourhoodCamera?.centerKey).toBe('0,0,0');

    persistMapPoseToStore(
      { ...baseSnapshot, position: [0.0001, -35, 20] },
      true,
      false,
      NEIGHBOURHOOD_MAP_CAMERA_CONFIG.writeSavedPose,
    );
    expect(useCameraStore.getState().position).toEqual([0, -35, 20]);

    persistMapPoseToStore(
      { ...baseSnapshot, position: [1, -35, 20] },
      true,
      false,
      NEIGHBOURHOOD_MAP_CAMERA_CONFIG.writeSavedPose,
    );
    expect(useCameraStore.getState().position).toEqual([1, -35, 20]);
  });

  it('applies immediate camera pose with or without controls', () => {
    const camera = new THREE.PerspectiveCamera(45, 16 / 9, 0.1, 1000);
    const controls = { target: new THREE.Vector3(), update: vi.fn() };

    expect(
      applyImmediateCameraPose(camera, controls, [5, 6, 7], [1, 2, 3], [0, 0, 1], 2, 35),
    ).toBe(true);
    expect(camera.position.toArray()).toEqual([5, 6, 7]);
    expect(camera.fov).toBe(35);
    expect(camera.zoom).toBe(2);
    expect(controls.target.toArray()).toEqual([1, 2, 3]);
    expect(controls.update).toHaveBeenCalledTimes(1);

    const lookAtSpy = vi.spyOn(camera, 'lookAt');
    expect(applyImmediateCameraPose(camera, undefined, [8, 9, 10], [0, 0, 0], [0, 1, 0])).toBe(false);
    expect(lookAtSpy).toHaveBeenCalledWith(0, 0, 0);
  });

  it('syncs and optionally persists camera pose snapshot to the configured scale store slot', () => {
    const camera = new THREE.PerspectiveCamera(45, 16 / 9, 0.1, 1000);
    camera.position.set(1, 2, 3);
    const controls = { target: new THREE.Vector3(4, 5, 6) };

    syncCameraPoseSnapshotToStore(camera, controls, [0, 0, 0]);
    expect(useCameraStore.getState().target).toEqual([4, 5, 6]);
    expect(useCameraStore.getState().savedNeighbourhoodCamera).toBeNull();

    syncAndPersistMapPose(camera, controls, [0, 0, 0], true, NEIGHBOURHOOD_MAP_CAMERA_CONFIG.writeSavedPose);
    expect(useCameraStore.getState().savedNeighbourhoodCamera?.target).toEqual([4, 5, 6]);

    syncAndPersistMapPose(camera, controls, [0, 0, 0], true, GALAXY_MAP_CAMERA_CONFIG.writeSavedPose);
    expect(useCameraStore.getState().savedGalaxyCamera?.target).toEqual([4, 5, 6]);
  });

  it('binds controls listeners, emits onPanCommit only beyond threshold, and skips unmount persist during arrival', () => {
    const camera = new THREE.PerspectiveCamera(45, 16 / 9, 0.1, 1000);
    const listeners: Record<string, Array<(event: unknown) => void>> = {};
    const controls = {
      target: new THREE.Vector3(0.01, 0, 0),
      addEventListener: vi.fn((type: string, cb: (event: unknown) => void) => {
        (listeners[type] ??= []).push(cb);
      }),
      removeEventListener: vi.fn((type: string, cb: (event: unknown) => void) => {
        listeners[type] = (listeners[type] ?? []).filter((fn) => fn !== cb);
      }),
    };
    const saveCurrentPose = vi.fn();
    const onPanCommit = vi.fn();
    const targetPosRef = { current: { x: 0, y: 0, z: 0 } };
    const cleanup = bindMapControlsListeners({
      config: NEIGHBOURHOOD_MAP_CAMERA_CONFIG,
      camera,
      controls,
      persistPose: true,
      isClampingRef: { current: false },
      hasRestoredRef: { current: true },
      targetPosRef,
      onPanCommit,
      saveCurrentPose,
    });

    for (const cb of listeners['change'] ?? []) cb({});
    expect(saveCurrentPose).toHaveBeenCalledWith(false);

    // Below 0.05 threshold -> no pan commit emitted
    for (const cb of listeners['end'] ?? []) cb({});
    expect(saveCurrentPose).toHaveBeenCalledWith(true);
    expect(onPanCommit).not.toHaveBeenCalled();

    // Beyond 0.05 threshold -> emits target tuple
    controls.target.set(2.5, -1.5, 0.5);
    for (const cb of listeners['end'] ?? []) cb({});
    expect(onPanCommit).toHaveBeenCalledTimes(1);
    expect(onPanCommit).toHaveBeenCalledWith([2.5, -1.5, 0.5]);
    expect(targetPosRef.current).toEqual({ x: 2.5, y: -1.5, z: 0.5 });

    // Suppressed while transitioning
    onPanCommit.mockClear();
    useUIStore.getState().setCameraTransitioning(true);
    controls.target.set(8, 0, 0);
    for (const cb of listeners['end'] ?? []) cb({});
    expect(onPanCommit).not.toHaveBeenCalled();
    useUIStore.getState().setCameraTransitioning(false);

    saveCurrentPose.mockClear();
    setPendingCrossScaleArrival({ direction: 'in', targetScope: 'system', durationSec: 0.9 });
    cleanup?.();
    expect(saveCurrentPose).not.toHaveBeenCalled();
  });

  it('dispatches pending search frames and settles store, callbacks, and Galactic up restoration', () => {
    const camera = new THREE.PerspectiveCamera(45, 16 / 9, 0.1, 1000);
    camera.position.set(0, -10, 5);
    camera.up.set(0, 0, 1);
    const controls = { target: new THREE.Vector3(0, 0, 0) };
    const saveCurrentPose = vi.fn();
    const invalidate = vi.fn();
    const onSettled = vi.fn();
    const prevTargetRef = { current: [0, 0, 0] as [number, number, number] };
    const transitionTo = vi.fn(
      (_target: THREE.Vector3 | [number, number, number], opts?: { onComplete?: () => void }) => {
        controls.target.set(8, 9, 10);
        opts?.onComplete?.();
      },
    );
    const transitionToPose = vi.fn();

    dispatchMapSearchFrame({
      config: NEIGHBOURHOOD_MAP_CAMERA_CONFIG,
      request: { target: [8, 9, 10], distance: 25, tick: 1 },
      camera, controls, transitionTo, transitionToPose, saveCurrentPose, invalidate, onSettled, prevTargetRef,
    });
    expect(transitionToPose).not.toHaveBeenCalled();
    expect(prevTargetRef.current).toEqual([8, 9, 10]);
    expect(onSettled).toHaveBeenCalledWith([8, 9, 10]);
    expect(saveCurrentPose).toHaveBeenCalledWith(true);
    expect(invalidate).toHaveBeenCalledTimes(1);
    expect(useCameraStore.getState().target).toEqual([8, 9, 10]);

    // Tilted perspective camera without explicit up restores Galactic up via transitionToPose
    camera.up.set(0.2, 0.8, 0.5);
    transitionTo.mockClear();
    dispatchMapSearchFrame({
      config: NEIGHBOURHOOD_MAP_CAMERA_CONFIG,
      request: { target: [4, 5, 6], distance: 20, tick: 2 },
      camera, controls, transitionTo, transitionToPose, saveCurrentPose, invalidate, onSettled, prevTargetRef,
    });
    expect(transitionTo).not.toHaveBeenCalled();
    expect(transitionToPose).toHaveBeenCalledWith(
      { target: [4, 5, 6], distance: 20, up: [0, 0, 1] },
      expect.objectContaining({ onComplete: expect.any(Function) }),
    );

    // Orthographic camera keeps transitionTo without altering up
    const ortho = new THREE.OrthographicCamera(-10, 10, 10, -10, 0.1, 1000);
    ortho.up.set(0, 1, 0);
    transitionTo.mockClear();
    transitionToPose.mockClear();
    dispatchMapSearchFrame({
      config: NEIGHBOURHOOD_MAP_CAMERA_CONFIG,
      request: { target: [7, 8, 9], distance: 25, tick: 3 },
      camera: ortho, controls, transitionTo, transitionToPose, saveCurrentPose, invalidate, onSettled, prevTargetRef,
    });
    expect(transitionToPose).not.toHaveBeenCalled();
    expect(transitionTo).toHaveBeenCalledWith(
      [7, 8, 9],
      expect.objectContaining({ targetDistance: 25, onComplete: expect.any(Function) }),
    );
  });

  it('detects tilted perspective cameras and resolves non-polar fallback when polar-aligned', () => {
    expect(GALACTIC_UP).toEqual([0, 0, 1]);
    const persp = new THREE.PerspectiveCamera(45, 16 / 9, 0.1, 1000);
    persp.up.set(0, 0, 1);
    expect(isCameraTiltedOffGalacticUp(persp)).toBe(false);
    persp.up.set(0.2, 0.8, 0.5);
    expect(isCameraTiltedOffGalacticUp(persp)).toBe(true);
    persp.up.set(0, 0, 0);
    expect(isCameraTiltedOffGalacticUp(persp)).toBe(true);
    const ortho = new THREE.OrthographicCamera(-10, 10, 10, -10, 0.1, 1000);
    ortho.up.set(0, 1, 0);
    expect(isCameraTiltedOffGalacticUp(ortho)).toBe(false);

    persp.position.set(0, -10, 5);
    expect(resolveGalacticRestorePose(persp, [0, 0, 0])).toEqual({ up: [0, 0, 1] });

    persp.position.set(2, 3, 52);
    const polarFallback = resolveGalacticRestorePose(persp, [2, 3, 2]);
    const initialCam = getStandardInitialCamera(1, [2, 3, 2]);
    const expectedDir = new THREE.Vector3(
      initialCam.position[0] - 2,
      initialCam.position[1] - 3,
      initialCam.position[2] - 2,
    ).normalize();
    expect(polarFallback.up).toEqual([0, 0, 1]);
    expect(polarFallback.direction?.[0]).toBeCloseTo(expectedDir.x, 6);
    expect(polarFallback.direction?.[1]).toBeCloseTo(expectedDir.y, 6);
    expect(polarFallback.direction?.[2]).toBeCloseTo(expectedDir.z, 6);
  });
});
