import { beforeEach, describe, expect, it } from 'vitest';
import {
  GALAXY_SOLAR_QUADRANT_AZIMUTH_FROM_NEG_Y_DEG,
  GALAXY_SOLAR_QUADRANT_DISTANCE_KPC,
  GALAXY_SOLAR_QUADRANT_ELEVATION_DEG,
  GALAXY_SOLAR_QUADRANT_TARGET_KPC,
} from '../../../config/galaxyPoseConstants';
import { GALACTIC_FRAME, MACRO_GALAXY_FRAME } from '../../../config/referenceFrames';
import {
  useCameraStore,
  type SavedGalaxyCameraPose,
  type SavedNeighbourhoodCameraPose,
} from '../../../stores/useCameraStore';
import { useSettingsStore } from '../../../stores/useSettingsStore';
import { STANDARD_CAMERA_DISTANCES } from '../cartography';
import {
  GALAXY_LANDING_POSE,
  GALAXY_SOLAR_QUADRANT_POSE,
  resolveGalaxyLandingPose,
  resolveNeighbourhoodLandingPose,
} from './mapLandingPoses';

describe('mapLandingPoses', () => {
  beforeEach(() => {
    useCameraStore.getState().reset();
    useSettingsStore.getState().resetSettings();
  });

  describe('galaxy landing poses', () => {
    it('defines canonical GALAXY_LANDING_POSE at 28.0 kpc framing Milky Way disc and Core', () => {
      expect(GALAXY_LANDING_POSE.target).toEqual([4.2, 0.0, 0.0]);
      expect(GALAXY_LANDING_POSE.position).toEqual(MACRO_GALAXY_FRAME.camera.defaultPosition);
      expect(GALAXY_LANDING_POSE.up).toEqual([0, 0, 1]);
      expect(GALAXY_LANDING_POSE.fov).toBe(MACRO_GALAXY_FRAME.camera.baseFov);
      expect(GALAXY_LANDING_POSE.distance).toBeCloseTo(28.0, 6);

      const actualDistance = Math.hypot(
        GALAXY_LANDING_POSE.position[0] - GALAXY_LANDING_POSE.target[0],
        GALAXY_LANDING_POSE.position[1] - GALAXY_LANDING_POSE.target[1],
        GALAXY_LANDING_POSE.position[2] - GALAXY_LANDING_POSE.target[2],
      );
      expect(actualDistance).toBeCloseTo(28.0, 6);
    });

    it('defines canonical GALAXY_SOLAR_QUADRANT_POSE at 10.5 kpc, azimuth 24 deg, elevation 34 deg', () => {
      expect(GALAXY_SOLAR_QUADRANT_POSE.target).toEqual(GALAXY_SOLAR_QUADRANT_TARGET_KPC);
      expect(GALAXY_SOLAR_QUADRANT_POSE.up).toEqual([0, 0, 1]);
      expect(GALAXY_SOLAR_QUADRANT_POSE.fov).toBe(MACRO_GALAXY_FRAME.camera.baseFov);
      expect(GALAXY_SOLAR_QUADRANT_POSE.distance).toBeCloseTo(GALAXY_SOLAR_QUADRANT_DISTANCE_KPC, 6);

      const dx = GALAXY_SOLAR_QUADRANT_POSE.position[0] - GALAXY_SOLAR_QUADRANT_POSE.target[0];
      const dy = GALAXY_SOLAR_QUADRANT_POSE.position[1] - GALAXY_SOLAR_QUADRANT_POSE.target[1];
      const dz = GALAXY_SOLAR_QUADRANT_POSE.position[2] - GALAXY_SOLAR_QUADRANT_POSE.target[2];
      const actualDistance = Math.hypot(dx, dy, dz);
      const rXy = Math.hypot(dx, dy);
      const elevationDeg = (Math.asin(dz / actualDistance) * 180) / Math.PI;
      const azimuthDeg = (Math.acos(-dy / rXy) * 180) / Math.PI;

      expect(actualDistance).toBeCloseTo(GALAXY_SOLAR_QUADRANT_DISTANCE_KPC, 5);
      expect(elevationDeg).toBeCloseTo(GALAXY_SOLAR_QUADRANT_ELEVATION_DEG, 5);
      expect(azimuthDeg).toBeCloseTo(GALAXY_SOLAR_QUADRANT_AZIMUTH_FROM_NEG_Y_DEG, 5);
      expect(dx).toBeLessThan(0);
      expect(dy).toBeLessThan(0);
      expect(dz).toBeGreaterThan(0);
    });

    it('resolves landing and solar-quadrant poses by poseMode', () => {
      expect(resolveGalaxyLandingPose()).toEqual(GALAXY_LANDING_POSE);
      expect(resolveGalaxyLandingPose({ poseMode: 'landing' })).toEqual(GALAXY_LANDING_POSE);
      expect(resolveGalaxyLandingPose({ poseMode: 'solar-quadrant' })).toEqual(GALAXY_SOLAR_QUADRANT_POSE);
    });

    it('restores savedGalaxyCamera when in landing mode without overriding target or distance', () => {
      const savedGalaxy: SavedGalaxyCameraPose = {
        position: [-6, -15, 9],
        target: [2, 1, 0.5],
        up: [0, 0, 1],
        zoom: 1.25,
        focalDistance: 19.62,
      };
      useCameraStore.getState().setSavedGalaxyCamera(savedGalaxy);

      const restored = resolveGalaxyLandingPose({ saved: savedGalaxy });
      expect(restored.position).toEqual(savedGalaxy.position);
      expect(restored.target).toEqual(savedGalaxy.target);
      expect(restored.up).toEqual(savedGalaxy.up);
      expect(restored.zoom).toBe(1.25);
      expect(restored.distance).toBeCloseTo(Math.hypot(-6 - 2, -15 - 1, 9 - 0.5), 4);

      expect(resolveGalaxyLandingPose({ saved: savedGalaxy, poseMode: 'solar-quadrant' })).toEqual(
        GALAXY_SOLAR_QUADRANT_POSE,
      );
    });

    it('supports explicit target and distance overrides with zero-axis safety', () => {
      const withOverrides = resolveGalaxyLandingPose({
        poseMode: 'landing',
        target: [1, -2, 0.5],
        distance: 16,
      });
      expect(withOverrides.target).toEqual([1, -2, 0.5]);
      expect(withOverrides.distance).toBe(16);
      expect(
        Math.hypot(
          withOverrides.position[0] - 1,
          withOverrides.position[1] + 2,
          withOverrides.position[2] - 0.5,
        ),
      ).toBeCloseTo(16, 5);
    });

    it('is completely pure when computing a pendingSearchFrame pose without mutating stores', () => {
      useSettingsStore.getState().setProjection('top-down');
      useCameraStore.getState().setLocked(true);
      useCameraStore.getState().requestSearchFrame([8.178, 0, 0], 14, {
        direction: [0, 0, 0],
        up: [0, 0, 0],
        unlockOrthographic: true,
      });
      const pendingFrame = useCameraStore.getState().pendingSearchFrame;

      const pose = resolveGalaxyLandingPose({ pendingSearchFrame: pendingFrame });
      expect(pose.target).toEqual([8.178, 0, 0]);
      expect(pose.up).toEqual([0, 0, 1]);
      expect(pose.distance).toBe(14);
      expect(useCameraStore.getState().pendingSearchFrame).toBe(pendingFrame);
      expect(useSettingsStore.getState().projection).toBe('top-down');
      expect(useCameraStore.getState().isLocked).toBe(true);
      expect(useCameraStore.getState().mode).toBe('orthographic');
    });
  });

  describe('neighbourhood landing poses', () => {
    it('consumes pendingSearchFrame only when consumePendingSearchFrame is true', () => {
      useCameraStore.getState().requestSearchFrame([6, -4, 2], 40);

      const skipped = resolveNeighbourhoodLandingPose({
        saved: null,
        target: [0, 0, 0],
        hasExplicitCenter: false,
        consumePendingSearchFrame: false,
      });
      expect(skipped.target).toEqual([0, 0, 0]);
      expect(useCameraStore.getState().pendingSearchFrame).not.toBeNull();

      const consumed = resolveNeighbourhoodLandingPose({
        saved: null,
        target: [0, 0, 0],
        hasExplicitCenter: false,
        consumePendingSearchFrame: true,
      });
      expect(consumed.target).toEqual([6, -4, 2]);
      expect(consumed.fov).toBe(GALACTIC_FRAME.camera.baseFov);
      expect(consumed.isTransientZero).toBe(false);
      expect(useCameraStore.getState().pendingSearchFrame).toBeNull();
      expect(
        Math.hypot(consumed.position[0] - 6, consumed.position[1] + 4, consumed.position[2] - 2),
      ).toBeCloseTo(40, 4);
    });

    it('resolves directed pendingSearchFrame with normalized direction and up and unlocks orthographic when requested', () => {
      useSettingsStore.getState().setProjection('top-down');
      useCameraStore.getState().setLocked(true);
      useCameraStore.getState().requestSearchFrame([10, -5, 2], 20, {
        direction: [0, 3, 4],
        up: [0, -4, 3],
        unlockOrthographic: true,
      });

      const landing = resolveNeighbourhoodLandingPose({
        saved: null,
        target: [0, 0, 0],
        hasExplicitCenter: false,
        consumePendingSearchFrame: true,
      });
      expect(landing.position[0]).toBeCloseTo(10, 5);
      expect(landing.position[1]).toBeCloseTo(-5 + 12, 5);
      expect(landing.position[2]).toBeCloseTo(2 + 16, 5);
      expect(landing.up[1]).toBeCloseTo(-0.8, 5);
      expect(landing.up[2]).toBeCloseTo(0.6, 5);
      expect(useSettingsStore.getState().projection).toBe('3d');
      expect(useCameraStore.getState().isLocked).toBe(false);
      expect(useCameraStore.getState().mode).toBe('perspective');
    });

    it('keeps top-down projection when unlockOrthographic is omitted and falls back on zero-length vectors', () => {
      useSettingsStore.getState().setProjection('top-down');
      useCameraStore.getState().setLocked(true);
      useCameraStore.getState().requestSearchFrame([2, 3, 4], 15, {
        direction: [0, 0, 0],
        up: [0, 0, 0],
      });

      const landing = resolveNeighbourhoodLandingPose({
        saved: null,
        target: [0, 0, 0],
        hasExplicitCenter: false,
        consumePendingSearchFrame: true,
      });
      expect(landing.up).toEqual([0, 0, 1]);
      expect(useSettingsStore.getState().projection).toBe('top-down');
      expect(useCameraStore.getState().isLocked).toBe(true);
      expect(
        Math.hypot(landing.position[0] - 2, landing.position[1] - 3, landing.position[2] - 4),
      ).toBeCloseTo(15, 4);
    });

    it('restores savedNeighbourhoodCamera on target match or transient zero when distance is omitted', () => {
      const saved: SavedNeighbourhoodCameraPose = {
        position: [10, -25, 15],
        target: [10, 5, 0],
        up: [0, 0, 1],
        zoom: 1.4,
        focalDistance: 30,
        centerKey: '10,5,0',
      };

      const matched = resolveNeighbourhoodLandingPose({
        saved,
        target: [10.01, 5, 0],
        hasExplicitCenter: true,
      });
      expect(matched.position).toEqual(saved.position);
      expect(matched.zoom).toBe(1.4);
      expect(matched.isTransientZero).toBe(false);

      const transientZero = resolveNeighbourhoodLandingPose({
        saved,
        target: [0, 0, 0],
        hasExplicitCenter: false,
      });
      expect(transientZero.target).toEqual(saved.target);
      expect(transientZero.isTransientZero).toBe(true);

      const explicitZero = resolveNeighbourhoodLandingPose({
        saved,
        target: [0, 0, 0],
        hasExplicitCenter: true,
      });
      expect(explicitZero.target).toEqual([0, 0, 0]);
      expect(explicitZero.isTransientZero).toBe(false);

      const defaultDist = resolveNeighbourhoodLandingPose({
        saved: null,
        target: [0, 0, 0],
        distance: -5,
        hasExplicitCenter: true,
      });
      expect(
        Math.hypot(defaultDist.position[0], defaultDist.position[1], defaultDist.position[2]),
      ).toBeCloseTo(STANDARD_CAMERA_DISTANCES.galactic, 4);
    });
  });
});
