import { describe, it, expect, beforeEach } from 'vitest';
import * as THREE from 'three';
import { GALACTIC_FRAME, MACRO_GALAXY_FRAME, PLANETARY_FRAME, SYSTEM_FRAME } from '../../../config/referenceFrames';
import { useCameraStore } from '../../../stores/useCameraStore';
import {
  computeFrameCanonicalCamera,
  persistGalaxySavedPose,
  resolvePerspectivePresetPose,
  resolveScopeStandardDistance,
} from './cameraRigStoreSyncHelpers';

describe('cameraRigStoreSyncHelpers', () => {
  beforeEach(() => {
    useCameraStore.getState().reset();
  });

  it('resolves scope standard distances deriving galaxy distance from MACRO_GALAXY_FRAME', () => {
    expect(resolveScopeStandardDistance(MACRO_GALAXY_FRAME.id)).toBeCloseTo(28.0, 6);
    expect(resolveScopeStandardDistance(GALACTIC_FRAME.id)).toBe(28);
    expect(resolveScopeStandardDistance(SYSTEM_FRAME.id)).toBe(22);
    expect(resolveScopeStandardDistance(PLANETARY_FRAME.id)).toBe(120);
  });

  it('computes canonical MACRO_GALAXY_FRAME spherical direction around arbitrary target and persists savedGalaxyCamera', () => {
    const cam = new THREE.PerspectiveCamera(45, 16 / 9, 0.1, 400);
    cam.position.set(10, 5, 52);
    cam.up.set(0, 0, 1);
    const activeTarget = new THREE.Vector3(10, 5, 2);

    const radial = resolvePerspectivePresetPose('radial', MACRO_GALAXY_FRAME, cam, activeTarget, 45);
    expect(radial.target).toEqual([10, 5, 2]);
    expect(radial.position[0]).toBeCloseTo(10 + (-8 / 28) * 50, 4);
    expect(radial.position[1]).toBeCloseTo(5 + (-24 / 28) * 50, 4);
    expect(radial.position[2]).toBeCloseTo(2 + (12 / 28) * 50, 4);

    const resetPos = resolvePerspectivePresetPose('reset-position', MACRO_GALAXY_FRAME, cam, activeTarget, 45);
    expect(resetPos.target).toEqual([4.2, 0, 0]);
    expect(resetPos.position[0]).toBeCloseTo(-3.8, 5);
    expect(resetPos.position[1]).toBeCloseTo(-24, 5);
    expect(resetPos.position[2]).toBeCloseTo(12, 5);
    expect(resetPos.saveScopeMode).toBe('always');

    const canonical = computeFrameCanonicalCamera(MACRO_GALAXY_FRAME, 28, [4.2, 0, 0], 45);
    cam.position.set(...canonical.position);
    persistGalaxySavedPose(cam, [4.2, 0, 0], false, 28);
    expect(useCameraStore.getState().savedGalaxyCamera?.target).toEqual([4.2, 0, 0]);
    expect(useCameraStore.getState().savedGalaxyCamera?.focalDistance).toBe(28);
  });
});
