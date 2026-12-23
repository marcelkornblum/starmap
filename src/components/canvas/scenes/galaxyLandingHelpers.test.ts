import { beforeEach, describe, expect, it } from 'vitest';
import {
  GALAXY_SOLAR_QUADRANT_AZIMUTH_FROM_NEG_Y_DEG,
  GALAXY_SOLAR_QUADRANT_DISTANCE_KPC,
  GALAXY_SOLAR_QUADRANT_ELEVATION_DEG,
  GALAXY_SOLAR_QUADRANT_TARGET_KPC,
} from '../../../config/galaxyPoseConstants';
import { MACRO_GALAXY_FRAME } from '../../../config/referenceFrames';
import { useCameraStore, type SavedGalaxyCameraPose } from '../../../stores/useCameraStore';
import { useSettingsStore } from '../../../stores/useSettingsStore';
import {
  GALAXY_LANDING_POSE,
  GALAXY_SOLAR_QUADRANT_POSE,
  resolveGalaxyLandingPose,
} from './galaxyLandingHelpers';

describe('galaxyLandingHelpers', () => {
  beforeEach(() => {
    useCameraStore.getState().reset();
    useSettingsStore.getState().resetSettings();
  });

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
    const defaultLanding = resolveGalaxyLandingPose();
    expect(defaultLanding).toEqual(GALAXY_LANDING_POSE);

    const explicitLanding = resolveGalaxyLandingPose({ poseMode: 'landing' });
    expect(explicitLanding).toEqual(GALAXY_LANDING_POSE);

    const solarQuadrant = resolveGalaxyLandingPose({ poseMode: 'solar-quadrant' });
    expect(solarQuadrant).toEqual(GALAXY_SOLAR_QUADRANT_POSE);
  });

  it('restores savedGalaxyCamera when in landing mode without overriding target or distance', () => {
    const savedGalaxy: SavedGalaxyCameraPose = {
      position: [-6, -15, 9],
      target: [2, 1, 0.5],
      up: [0, 0, 1],
      zoom: 1.25,
      focalDistance: 19.62,
    };
    useCameraStore.getState().setSavedNeighbourhoodCamera({
      position: [99, 99, 99],
      target: [10, 10, 10],
      up: [0, 1, 0],
      zoom: 2,
      focalDistance: 50,
      centerKey: '10,10,10',
    });
    useCameraStore.getState().setSavedGalaxyCamera(savedGalaxy);

    const restoredFromStore = resolveGalaxyLandingPose({ saved: savedGalaxy });
    expect(restoredFromStore.position).toEqual(savedGalaxy.position);
    expect(restoredFromStore.target).toEqual(savedGalaxy.target);
    expect(restoredFromStore.up).toEqual(savedGalaxy.up);
    expect(restoredFromStore.zoom).toBe(1.25);
    expect(restoredFromStore.distance).toBeCloseTo(
      Math.hypot(-6 - 2, -15 - 1, 9 - 0.5),
      4,
    );

    const solarQuadrantOverride = resolveGalaxyLandingPose({ saved: savedGalaxy, poseMode: 'solar-quadrant' });
    expect(solarQuadrantOverride).toEqual(GALAXY_SOLAR_QUADRANT_POSE);
    expect(useCameraStore.getState().savedNeighbourhoodCamera?.target).toEqual([10, 10, 10]);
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

  it('is completely pure when computing a pendingSearchFrame pose without mutating camera or settings stores', () => {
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
    expect(
      Math.hypot(
        pose.position[0] - 8.178,
        pose.position[1],
        pose.position[2],
      ),
    ).toBeCloseTo(14, 5);
    // Pure resolver leaves stores completely untouched
    expect(useCameraStore.getState().pendingSearchFrame).toBe(pendingFrame);
    expect(useSettingsStore.getState().projection).toBe('top-down');
    expect(useCameraStore.getState().isLocked).toBe(true);
    expect(useCameraStore.getState().mode).toBe('orthographic');
  });
});
