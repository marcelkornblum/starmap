import { describe, it, expect, vi, beforeEach } from 'vitest';
import * as THREE from 'three';
import { GALACTIC_FRAME } from '../../../config/referenceFrames';
import { useCameraStore, type SavedNeighbourhoodCameraPose } from '../../../stores/useCameraStore';
import { useSettingsStore } from '../../../stores/useSettingsStore';
import { STANDARD_CAMERA_DISTANCES } from '../cartography';
import {
  applyDefaultInitialGalacticPose,
  resolveGalacticLandingPose,
  tryRestoreSavedNeighbourhoodPose,
} from './galacticLandingHelpers';

describe('galacticLandingHelpers', () => {
  beforeEach(() => {
    useCameraStore.getState().reset();
    useSettingsStore.getState().resetSettings();
  });

  it('resolves landing pose from pendingSearchFrame and clears the search frame', () => {
    useCameraStore.getState().requestSearchFrame([6, -4, 2], 40);

    const landing = resolveGalacticLandingPose(null, 0, 0, 0, undefined, false);

    expect(landing.target).toEqual([6, -4, 2]);
    expect(landing.fov).toBe(GALACTIC_FRAME.camera.baseFov);
    expect(landing.isTransientZero).toBe(false);
    expect(useCameraStore.getState().pendingSearchFrame).toBeNull();
    const dist = Math.hypot(
      landing.position[0] - 6,
      landing.position[1] + 4,
      landing.position[2] - 2,
    );
    expect(dist).toBeCloseTo(40, 4);
  });

  it('resolves landing pose using normalized direction and up when provided on pendingSearchFrame', () => {
    useCameraStore.getState().requestSearchFrame([10, -5, 2], 20, {
      direction: [0, 3, 4],
      up: [0, -4, 3],
    });

    const landing = resolveGalacticLandingPose(null, 0, 0, 0, undefined, false);

    expect(landing.target).toEqual([10, -5, 2]);
    expect(landing.position[0]).toBeCloseTo(10, 5);
    expect(landing.position[1]).toBeCloseTo(-5 + 12, 5);
    expect(landing.position[2]).toBeCloseTo(2 + 16, 5);
    expect(landing.up[0]).toBeCloseTo(0, 5);
    expect(landing.up[1]).toBeCloseTo(-0.8, 5);
    expect(landing.up[2]).toBeCloseTo(0.6, 5);
    expect(landing.fov).toBe(GALACTIC_FRAME.camera.baseFov);
    expect(landing.isTransientZero).toBe(false);
    expect(useCameraStore.getState().pendingSearchFrame).toBeNull();
  });

  it('defaults up to [0, 0, 1] when pendingSearchFrame provides direction without up', () => {
    useCameraStore.getState().requestSearchFrame([2, 3, 4], 10, {
      direction: [2, 0, 0],
    });

    const landing = resolveGalacticLandingPose(null, 0, 0, 0, undefined, false);

    expect(landing.position[0]).toBeCloseTo(12, 5);
    expect(landing.position[1]).toBeCloseTo(3, 5);
    expect(landing.position[2]).toBeCloseTo(4, 5);
    expect(landing.up).toEqual([0, 0, 1]);
    expect(landing.fov).toBe(GALACTIC_FRAME.camera.baseFov);
  });

  it('unlocks orthographic lock and resets top-down projection when unlockOrthographic is true', () => {
    useSettingsStore.getState().setProjection('top-down');
    useCameraStore.getState().setLocked(true);
    useCameraStore.getState().requestSearchFrame([4, 5, 6], 30, {
      direction: [1, 0, 0],
      up: [0, 0, 1],
      unlockOrthographic: true,
    });

    const landing = resolveGalacticLandingPose(null, 0, 0, 0, undefined, false);

    expect(landing.target).toEqual([4, 5, 6]);
    expect(useSettingsStore.getState().projection).toBe('3d');
    expect(useCameraStore.getState().isLocked).toBe(false);
    expect(useCameraStore.getState().mode).toBe('perspective');
    expect(useCameraStore.getState().pendingSearchFrame).toBeNull();
  });

  it('does not reset top-down projection or orthographic lock when unlockOrthographic is omitted', () => {
    useSettingsStore.getState().setProjection('top-down');
    useCameraStore.getState().setLocked(true);
    useCameraStore.getState().requestSearchFrame([4, 5, 6], 30);

    resolveGalacticLandingPose(null, 0, 0, 0, undefined, false);

    expect(useSettingsStore.getState().projection).toBe('top-down');
    expect(useCameraStore.getState().isLocked).toBe(true);
    expect(useCameraStore.getState().mode).toBe('orthographic');
  });

  it('falls back to [0, 0, 1] when pendingSearchFrame.up has zero length', () => {
    useCameraStore.getState().requestSearchFrame([2, 3, 4], 10, {
      direction: [1, 0, 0],
      up: [0, 0, 0],
    });

    const landingWithDir = resolveGalacticLandingPose(null, 0, 0, 0, undefined, false);

    expect(landingWithDir.up).toEqual([0, 0, 1]);
    expect(landingWithDir.position).toEqual([12, 3, 4]);

    useCameraStore.getState().requestSearchFrame([2, 3, 4], 10, {
      up: [0, 0, 0],
    });

    const landingWithoutDir = resolveGalacticLandingPose(null, 0, 0, 0, undefined, false);

    expect(landingWithoutDir.up).toEqual([0, 0, 1]);
  });

  it('falls back to standard initial camera when pendingSearchFrame.direction has zero length', () => {
    useCameraStore.getState().requestSearchFrame([2, 3, 4], 15, {
      direction: [0, 0, 0],
      up: [0, 1, 0],
    });

    const landing = resolveGalacticLandingPose(null, 0, 0, 0, undefined, false);

    expect(landing.target).toEqual([2, 3, 4]);
    expect(landing.up).toEqual([0, 1, 0]);
    for (const coord of landing.position) {
      expect(Number.isFinite(coord)).toBe(true);
    }
    const dist = Math.hypot(
      landing.position[0] - 2,
      landing.position[1] - 3,
      landing.position[2] - 4,
    );
    expect(dist).toBeCloseTo(15, 4);
  });

  it('resolves landing pose from savedNeighbourhoodCamera on target match or transient zero when distance is omitted', () => {
    const saved: SavedNeighbourhoodCameraPose = {
      position: [10, -25, 15],
      target: [10, 5, 0],
      up: [0, 0, 1],
      zoom: 1.4,
      focalDistance: 30,
      centerKey: '10,5,0',
    };

    const matched = resolveGalacticLandingPose(saved, 10.01, 5, 0, undefined, true);
    expect(matched.position).toEqual(saved.position);
    expect(matched.zoom).toBe(1.4);
    expect(matched.isTransientZero).toBe(false);

    const transientZero = resolveGalacticLandingPose(saved, 0, 0, 0, undefined, false);
    expect(transientZero.target).toEqual(saved.target);
    expect(transientZero.isTransientZero).toBe(true);

    const explicitZero = resolveGalacticLandingPose(saved, 0, 0, 0, undefined, true);
    expect(explicitZero.target).toEqual([0, 0, 0]);
    expect(explicitZero.isTransientZero).toBe(false);
  });

  it('falls back to explicit or standard galactic distance when no saved pose matches', () => {
    const customDist = resolveGalacticLandingPose(null, 1, 2, 3, 50, true);
    expect(
      Math.hypot(
        customDist.position[0] - 1,
        customDist.position[1] - 2,
        customDist.position[2] - 3,
      ),
    ).toBeCloseTo(50, 4);

    const defaultDist = resolveGalacticLandingPose(null, 0, 0, 0, -5, true);
    expect(
      Math.hypot(
        defaultDist.position[0],
        defaultDist.position[1],
        defaultDist.position[2],
      ),
    ).toBeCloseTo(STANDARD_CAMERA_DISTANCES.galactic, 4);
  });

  it('restores saved neighbourhood pose immediately only when matching or transient zero', () => {
    const camera = new THREE.PerspectiveCamera(35, 16 / 9, 0.1, 1000);
    const controls = { target: new THREE.Vector3(), update: vi.fn() };
    const saveCurrentNeighbourhoodPose = vi.fn();
    const saved: SavedNeighbourhoodCameraPose = {
      position: [5, -20, 10],
      target: [5, 0, 0],
      up: [0, 0, 1],
      zoom: 1.2,
      focalDistance: 25,
      centerKey: '5,0,0',
    };

    const mismatch = tryRestoreSavedNeighbourhoodPose({
      camera,
      controls,
      saved,
      targetX: 20,
      targetY: 0,
      targetZ: 0,
      hasExplicitCenter: true,
      saveCurrentNeighbourhoodPose,
    });
    expect(mismatch).toBeNull();

    const transient = tryRestoreSavedNeighbourhoodPose({
      camera,
      controls,
      saved,
      targetX: 0,
      targetY: 0,
      targetZ: 0,
      hasExplicitCenter: false,
      saveCurrentNeighbourhoodPose,
    });
    expect(transient).toEqual({
      appliedControls: true,
      resolvedTarget: [5, 0, 0],
    });
    expect(camera.fov).toBe(GALACTIC_FRAME.camera.baseFov);
    expect(saveCurrentNeighbourhoodPose).not.toHaveBeenCalled();

    const matched = tryRestoreSavedNeighbourhoodPose({
      camera,
      controls,
      saved,
      targetX: 5,
      targetY: 0,
      targetZ: 0,
      hasExplicitCenter: true,
      saveCurrentNeighbourhoodPose,
    });
    expect(matched).toEqual({
      appliedControls: true,
      resolvedTarget: [5, 0, 0],
    });
    expect(saveCurrentNeighbourhoodPose).toHaveBeenCalledWith(true);
  });

  it('applies default initial galactic pose and persists when controls are present', () => {
    const camera = new THREE.PerspectiveCamera(30, 16 / 9, 0.1, 1000);
    const controls = { target: new THREE.Vector3(), update: vi.fn() };
    const saveCurrentNeighbourhoodPose = vi.fn();

    const applied = applyDefaultInitialGalacticPose({
      camera,
      controls,
      targetX: 2,
      targetY: 3,
      targetZ: 4,
      distance: 30,
      saveCurrentNeighbourhoodPose,
    });

    expect(applied).toBe(true);
    expect(camera.fov).toBe(GALACTIC_FRAME.camera.baseFov);
    expect(controls.target.toArray()).toEqual([2, 3, 4]);
    expect(useCameraStore.getState().target).toEqual([2, 3, 4]);
    expect(useCameraStore.getState().focalDistance).toBeCloseTo(30, 4);
    expect(saveCurrentNeighbourhoodPose).toHaveBeenCalledWith(true);
  });
});
