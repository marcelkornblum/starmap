import { describe, it, expect, beforeEach, vi } from 'vitest';
import * as THREE from 'three';
import {
  applyOrthographicLock,
  releaseOrthographicLock,
  syncControlsDistance,
  syncOrthographicCameraFar,
  syncOrthographicCameraNear,
  syncOrthographicControlsZoom,
  syncPerspectiveCameraFar,
  syncPerspectiveCameraNear,
  resetPerspectiveCamera,
  orientRadialPerspectiveCamera,
  type OrbitControlsLike,
} from './cameraRigZoomAndPan';
import { useCameraStore } from '../../../stores/useCameraStore';

interface MockControls extends OrbitControlsLike {
  object: THREE.Camera;
  target: THREE.Vector3;
  enableRotate: boolean;
  mouseButtons: { LEFT: number; MIDDLE: number; RIGHT: number };
  touches: { ONE: number; TWO: number };
  screenSpacePanning?: boolean;
  update: ReturnType<typeof vi.fn<() => void>>;
}

describe('cameraRigZoomAndPan', () => {
  let camera: THREE.PerspectiveCamera;
  let target: THREE.Vector3;
  let mockControls: MockControls;

  beforeEach(() => {
    useCameraStore.getState().reset();
    camera = new THREE.PerspectiveCamera(45, 16 / 9, 0.1, 1000);
    camera.position.set(20, 20, 20);
    camera.up.set(0, 0, 1);
    camera.lookAt(0, 0, 0);

    target = new THREE.Vector3(0, 0, 0);

    mockControls = {
      object: camera,
      target,
      enableRotate: true,
      enableDamping: true,
      mouseButtons: {
        LEFT: THREE.MOUSE.ROTATE,
        MIDDLE: THREE.MOUSE.DOLLY,
        RIGHT: THREE.MOUSE.PAN,
      },
      touches: {
        ONE: THREE.TOUCH.ROTATE,
        TWO: THREE.TOUCH.DOLLY_PAN,
      },
      update: vi.fn<() => void>(),
    };
  });

  describe('applyOrthographicLock & releaseOrthographicLock (Dual-Camera)', () => {
    it('applies dual-camera orthographic lock switching controls to orthoCam and disabling rotation', () => {
      const orthoCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 1000);
      const aspect = 16 / 9;

      applyOrthographicLock(camera, orthoCam, target, aspect, mockControls);

      expect(mockControls.object).toBe(orthoCam);
      expect(mockControls.enableRotate).toBe(false);
      expect(mockControls.mouseButtons.LEFT).toBe(THREE.MOUSE.PAN);
      expect(mockControls.touches.ONE).toBe(THREE.TOUCH.PAN);
      expect(orthoCam.position).toEqual(camera.position);
      expect(orthoCam.quaternion.angleTo(camera.quaternion)).toBeCloseTo(0, 5);
      expect(mockControls.update).toHaveBeenCalled();
    });

    it('releases dual-camera orthographic lock cleanly restoring perspective camera and rotation', () => {
      const orthoCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 1000);
      const aspect = 16 / 9;
      const initialDistance = camera.position.distanceTo(target);

      applyOrthographicLock(camera, orthoCam, target, aspect, mockControls);
      releaseOrthographicLock(orthoCam, camera, target, 45, mockControls);

      expect(mockControls.object).toBe(camera);
      expect(mockControls.enableRotate).toBe(true);
      expect(mockControls.mouseButtons.LEFT).toBe(THREE.MOUSE.ROTATE);
      expect(mockControls.touches.ONE).toBe(THREE.TOUCH.ROTATE);
      expect(camera.fov).toBe(45);
      expect(camera.zoom).toBe(1.0);
      expect(camera.position.distanceTo(target)).toBeCloseTo(initialDistance, 4);
    });

    it('preserves camera orientation, up vector, and panned target when unlocking from top pole', () => {
      camera.position.set(0, 0, 50);
      camera.up.set(0, 1, 0);
      camera.lookAt(target);

      const orthoCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 1000);
      applyOrthographicLock(camera, orthoCam, target, 16 / 9, mockControls);

      const panDelta = new THREE.Vector3(15, 25, 0);
      target.add(panDelta);
      orthoCam.position.add(panDelta);

      releaseOrthographicLock(orthoCam, camera, target, 45, mockControls);

      expect(camera.position.x).toBeCloseTo(15, 4);
      expect(camera.position.y).toBeCloseTo(25, 4);
      expect(camera.position.z).toBeCloseTo(50, 4);
      expect(camera.up).toEqual(new THREE.Vector3(0, 1, 0));
      expect(camera.quaternion.angleTo(orthoCam.quaternion)).toBeCloseTo(0, 5);
      expect(mockControls.target.x).toBe(15);
      expect(mockControls.target.y).toBe(25);
      expect(mockControls.target.z).toBe(0);
      expect(mockControls.update).toHaveBeenCalled();
    });
  });

  describe('syncControlsDistance', () => {
    it('synchronises min and max distance on controls', () => {
      mockControls.minDistance = 1;
      mockControls.maxDistance = 100;
      syncControlsDistance(mockControls, 5, 250);
      expect(mockControls.minDistance).toBe(5);
      expect(mockControls.maxDistance).toBe(250);
    });

    it('handles undefined controls safely', () => {
      expect(() => syncControlsDistance(undefined, 5, 250)).not.toThrow();
    });
  });

  describe('syncOrthographicControlsZoom & releaseOrthographicLock zoom bounds reset', () => {
    it('computes controls.minZoom and controls.maxZoom from orthoCam.top, baseFov, and distance bounds, clamping zoom', () => {
      const orthoCam = new THREE.OrthographicCamera(-10, 10, 10, -10, 0.1, 1000);
      orthoCam.zoom = 0.05; // below minZoom
      const baseFov = 45;
      const halfFovTan = Math.tan((baseFov * Math.PI) / 360);

      syncOrthographicControlsZoom(orthoCam, mockControls, baseFov, 2.5, 100);

      const expectedMinZoom = 10 / (100 * halfFovTan);
      const expectedMaxZoom = 10 / (2.5 * halfFovTan);
      expect(mockControls.minZoom).toBeCloseTo(expectedMinZoom, 6);
      expect(mockControls.maxZoom).toBeCloseTo(expectedMaxZoom, 6);
      expect(orthoCam.zoom).toBeCloseTo(expectedMinZoom, 6);
      expect(mockControls.update).toHaveBeenCalledTimes(1);

      // Clamps above maxZoom
      mockControls.update.mockClear();
      orthoCam.zoom = expectedMaxZoom * 2;
      syncOrthographicControlsZoom(orthoCam, mockControls, baseFov, 2.5, 100);
      expect(orthoCam.zoom).toBeCloseTo(expectedMaxZoom, 6);
      expect(mockControls.update).toHaveBeenCalledTimes(1);

      // No update when zoom already in bounds
      mockControls.update.mockClear();
      syncOrthographicControlsZoom(orthoCam, mockControls, baseFov, 2.5, 100);
      expect(mockControls.update).not.toHaveBeenCalled();
    });

    it('resets controls.minZoom = 0 and controls.maxZoom = Infinity on releaseOrthographicLock', () => {
      const orthoCam = new THREE.OrthographicCamera(-10, 10, 10, -10, 0.1, 1000);
      applyOrthographicLock(camera, orthoCam, target, 16 / 9, mockControls);
      syncOrthographicControlsZoom(orthoCam, mockControls, 45, 2.5, 100);
      expect(mockControls.minZoom).toBeGreaterThan(0);
      expect(Number.isFinite(mockControls.maxZoom)).toBe(true);

      releaseOrthographicLock(orthoCam, camera, target, 45, mockControls);
      expect(mockControls.minZoom).toBe(0);
      expect(mockControls.maxZoom).toBe(Infinity);

      // Dual-camera release also resets minZoom/maxZoom when bounds were non-default
      mockControls.minZoom = 0.5;
      mockControls.maxZoom = 4;
      releaseOrthographicLock(orthoCam, camera, target, 45, mockControls);
      expect(mockControls.minZoom).toBe(0);
      expect(mockControls.maxZoom).toBe(Infinity);
    });
  });

  describe('syncPerspectiveCameraFar & syncOrthographicCameraFar', () => {
    it('syncs PerspectiveCamera.far bidirectionally and updates projection matrix only when changed', () => {
      const updateSpy = vi.spyOn(camera, 'updateProjectionMatrix');
      expect(camera.far).toBe(1000);

      syncPerspectiveCameraFar(camera, 25_000);
      expect(camera.far).toBe(25_000);
      expect(updateSpy).toHaveBeenCalledTimes(1);

      // No-op when equal
      updateSpy.mockClear();
      syncPerspectiveCameraFar(camera, 25_000);
      expect(updateSpy).not.toHaveBeenCalled();

      // Shrinks back down when switching to a shallower frame
      syncPerspectiveCameraFar(camera, 2_500);
      expect(camera.far).toBe(2_500);
      expect(updateSpy).toHaveBeenCalledTimes(1);

      // Ignores invalid values and non-PerspectiveCamera inputs
      updateSpy.mockClear();
      syncPerspectiveCameraFar(camera, undefined);
      syncPerspectiveCameraFar(camera, 0);
      syncPerspectiveCameraFar(camera, -100);
      syncPerspectiveCameraFar(camera, Number.NaN);
      syncPerspectiveCameraFar(null, 5000);
      expect(camera.far).toBe(2_500);
      expect(updateSpy).not.toHaveBeenCalled();
    });

    it('syncs OrthographicCamera.far bidirectionally and updates projection matrix only when changed', () => {
      const orthoCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 1000);
      const updateSpy = vi.spyOn(orthoCam, 'updateProjectionMatrix');

      syncOrthographicCameraFar(orthoCam, 25_000);
      expect(orthoCam.far).toBe(25_000);
      expect(updateSpy).toHaveBeenCalledTimes(1);

      updateSpy.mockClear();
      syncOrthographicCameraFar(orthoCam, 25_000);
      expect(updateSpy).not.toHaveBeenCalled();

      syncOrthographicCameraFar(orthoCam, 2_500);
      expect(orthoCam.far).toBe(2_500);
      expect(updateSpy).toHaveBeenCalledTimes(1);

      updateSpy.mockClear();
      syncOrthographicCameraFar(orthoCam, undefined);
      syncOrthographicCameraFar(orthoCam, 0);
      syncOrthographicCameraFar(orthoCam, -50);
      syncOrthographicCameraFar(orthoCam, Number.POSITIVE_INFINITY);
      syncOrthographicCameraFar(null, 5000);
      expect(orthoCam.far).toBe(2_500);
      expect(updateSpy).not.toHaveBeenCalled();
    });

    it('syncs PerspectiveCamera.near and OrthographicCamera.near bidirectionally', () => {
      const updatePersp = vi.spyOn(camera, 'updateProjectionMatrix');
      syncPerspectiveCameraNear(camera, 0.01);
      expect(camera.near).toBe(0.01);
      expect(updatePersp).toHaveBeenCalledTimes(1);
      syncPerspectiveCameraNear(camera, 0.01);
      expect(updatePersp).toHaveBeenCalledTimes(1);

      const orthoCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 1000);
      const updateOrtho = vi.spyOn(orthoCam, 'updateProjectionMatrix');
      syncOrthographicCameraNear(orthoCam, 0.01);
      expect(orthoCam.near).toBe(0.01);
      expect(updateOrtho).toHaveBeenCalledTimes(1);
      syncOrthographicCameraNear(orthoCam, 0.1);
      expect(orthoCam.near).toBe(0.1);
      expect(updateOrtho).toHaveBeenCalledTimes(2);
    });
  });

  describe('resetPerspectiveCamera & orientRadialPerspectiveCamera', () => {
    it('resets perspective camera position, target, and FOV cleanly', () => {
      resetPerspectiveCamera(camera, [0, -35, 20], [0, 0, 0], 45, mockControls);
      expect(camera.position.x).toBe(0);
      expect(camera.position.y).toBe(-35);
      expect(camera.position.z).toBe(20);
      expect(camera.fov).toBe(45);
      expect(camera.zoom).toBe(1.0);
      expect(mockControls.update).toHaveBeenCalled();
    });

    it('positions perspective camera at radial isometric viewpoint', () => {
      orientRadialPerspectiveCamera(camera, target, 32, mockControls);
      expect(camera.position.distanceTo(target)).toBeCloseTo(32, 2);
      expect(camera.up.z).toBe(1);
      expect(mockControls.update).toHaveBeenCalled();
    });
  });
});
