import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { MACRO_GALAXY_FRAME } from '../../../config/referenceFrames';
import { useCameraStore } from '../../../stores/useCameraStore';
import type { MapControlsLike } from './cameraControllerUtils';
import {
  clampGalaxyCameraDistance,
  clampGalaxyPanAndDistance,
  DEFAULT_GALAXY_MAX_PAN_RADIUS_KPC,
  DEFAULT_GALAXY_PAN_CENTER_KPC,
  GALAXY_MAX_DISTANCE_KPC,
  GALAXY_MIN_DISTANCE_KPC,
  syncGalaxyControlsConstraints,
} from './galaxyCameraClamp';

describe('galaxyCameraClamp', () => {
  beforeEach(() => {
    useCameraStore.getState().reset();
  });

  afterEach(() => {
    useCameraStore.getState().reset();
  });

  it('exposes canonical MACRO_GALAXY_FRAME bounds and clamps distances strictly inside [0.55, 95] kpc', () => {
    expect(GALAXY_MIN_DISTANCE_KPC).toBe(0.55);
    expect(GALAXY_MAX_DISTANCE_KPC).toBe(95);
    expect(GALAXY_MIN_DISTANCE_KPC).toBe(MACRO_GALAXY_FRAME.camera.minDistance);
    expect(GALAXY_MAX_DISTANCE_KPC).toBe(MACRO_GALAXY_FRAME.camera.maxDistance);

    expect(clampGalaxyCameraDistance(undefined)).toBeUndefined();
    expect(clampGalaxyCameraDistance(0)).toBeUndefined();
    expect(clampGalaxyCameraDistance(-4)).toBeUndefined();
    expect(clampGalaxyCameraDistance(Number.NaN)).toBeUndefined();
    expect(clampGalaxyCameraDistance(0.2)).toBe(0.55);
    expect(clampGalaxyCameraDistance(12)).toBe(12);
    expect(clampGalaxyCameraDistance(150)).toBe(95);
  });

  it('synchronises OrbitControls minDistance and maxDistance', () => {
    const controls: MapControlsLike = {
      target: new THREE.Vector3(0, 0, 0),
      minDistance: 0.2,
      maxDistance: 50,
    };
    syncGalaxyControlsConstraints(controls);
    expect(controls.minDistance).toBe(0.55);
    expect(controls.maxDistance).toBe(95);
    syncGalaxyControlsConstraints(undefined);
  });

  it('clamps pan target beyond maxPanRadiusKpc while translating camera and emitting pan bump', () => {
    const camera = new THREE.PerspectiveCamera(45, 1, 0.1, 400);
    const [cx, cy, cz] = DEFAULT_GALAXY_PAN_CENTER_KPC;
    const controls: MapControlsLike = {
      target: new THREE.Vector3(cx + 35, cy, cz),
    };
    camera.position.set(cx + 35, cy - 10, cz + 5);

    const clamped = clampGalaxyPanAndDistance(camera, controls, DEFAULT_GALAXY_MAX_PAN_RADIUS_KPC);
    expect(clamped).toBe(true);
    expect(controls.target.x).toBeCloseTo(cx + 28, 5);
    expect(controls.target.y).toBeCloseTo(cy, 5);
    expect(controls.target.z).toBeCloseTo(cz, 5);
    expect(camera.position.x).toBeCloseTo(cx + 28, 5);
    expect(camera.position.y).toBeCloseTo(cy - 10, 5);
    expect(camera.position.z).toBeCloseTo(cz + 5, 5);
    expect(useCameraStore.getState().clampBump?.reason).toBe('pan');
  });

  it('clamps zoom-out beyond 95 kpc and zoom-in below 0.55 kpc including zero-vector fallback', () => {
    const camera = new THREE.PerspectiveCamera(45, 1, 0.1, 400);
    const [cx, cy, cz] = DEFAULT_GALAXY_PAN_CENTER_KPC;
    const controls: MapControlsLike = {
      target: new THREE.Vector3(cx, cy, cz),
    };

    camera.position.set(cx, cy, cz + 120);
    expect(clampGalaxyPanAndDistance(camera, controls, DEFAULT_GALAXY_MAX_PAN_RADIUS_KPC)).toBe(true);
    expect(camera.position.z).toBeCloseTo(cz + 95, 5);
    expect(useCameraStore.getState().clampBump?.reason).toBe('zoom-out');

    camera.position.set(cx + 0.2, cy, cz);
    expect(clampGalaxyPanAndDistance(camera, controls, DEFAULT_GALAXY_MAX_PAN_RADIUS_KPC)).toBe(true);
    expect(camera.position.x).toBeCloseTo(cx + 0.55, 5);

    camera.position.set(cx, cy, cz);
    expect(clampGalaxyPanAndDistance(camera, controls, DEFAULT_GALAXY_MAX_PAN_RADIUS_KPC)).toBe(true);
    expect(camera.position.y).toBeCloseTo(cy - 0.55, 5);
  });
});
