import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import * as THREE from 'three';
import { MACRO_GALAXY_FRAME } from '../../../../config/referenceFrames';
import { ALL_CANVAS_CLAMP_EDGES, useCameraStore } from '../../../../stores/useCameraStore';
import type { GalaxyCameraPreset } from '../../../../types/galaxyField';
import {
  computeGalaxyCameraPosition,
  resolveGalaxyLandingPose,
  clampGalaxyControlsPose,
  syncGalaxyCameraPoseToStore,
  GALAXY_SOLAR_QUADRANT_FALLBACK_PRESET,
} from './galaxyCameraHelpers';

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

describe('galaxyCameraHelpers', () => {
  beforeEach(() => {
    useCameraStore.getState().reset();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('computes spherical camera position from azimuth, elevation, distance, and target', () => {
    const landingPos = computeGalaxyCameraPosition(LANDING_PRESET);
    expect(landingPos[0]).toBeCloseTo(MACRO_GALAXY_FRAME.camera.defaultPosition[0], 2);
    expect(landingPos[1]).toBeCloseTo(MACRO_GALAXY_FRAME.camera.defaultPosition[1], 2);
    expect(landingPos[2]).toBeCloseTo(MACRO_GALAXY_FRAME.camera.defaultPosition[2], 2);

    const sqPos = computeGalaxyCameraPosition(SOLAR_QUADRANT_PRESET);
    const el = (34 * Math.PI) / 180;
    const az = (24 * Math.PI) / 180;
    expect(sqPos[0]).toBeCloseTo(0.4 - 10.5 * Math.cos(el) * Math.cos(az), 6);
    expect(sqPos[1]).toBeCloseTo(0.2 - 10.5 * Math.cos(el) * Math.sin(az), 6);
    expect(sqPos[2]).toBeCloseTo(0 + 10.5 * Math.sin(el), 6);
  });

  it('resolves landing pose from MACRO_GALAXY_FRAME by default and solarQuadrant on cross-scale arrival', () => {
    const defaultLanding = resolveGalaxyLandingPose({ hasPendingArrival: false });
    expect(defaultLanding.position).toEqual(MACRO_GALAXY_FRAME.camera.defaultPosition);
    expect(defaultLanding.target).toEqual(MACRO_GALAXY_FRAME.camera.defaultTarget);
    expect(defaultLanding.up).toEqual([0, 0, 1]);
    expect(defaultLanding.fov).toBe(MACRO_GALAXY_FRAME.camera.baseFov);

    const explicitLanding = resolveGalaxyLandingPose({
      initialPreset: LANDING_PRESET,
      hasPendingArrival: false,
    });
    expect(explicitLanding.target).toEqual([8.178, 0, 0]);
    expect(explicitLanding.position[0]).toBeCloseTo(MACRO_GALAXY_FRAME.camera.defaultPosition[0], 2);

    const arrivalFallback = resolveGalaxyLandingPose({
      initialPreset: LANDING_PRESET,
      hasPendingArrival: true,
    });
    expect(arrivalFallback.target).toEqual(GALAXY_SOLAR_QUADRANT_FALLBACK_PRESET.targetKpc);
    expect(arrivalFallback.position).toEqual(
      computeGalaxyCameraPosition(GALAXY_SOLAR_QUADRANT_FALLBACK_PRESET),
    );

    const customArrival = resolveGalaxyLandingPose({
      initialPreset: LANDING_PRESET,
      arrivalPreset: SOLAR_QUADRANT_PRESET,
      hasPendingArrival: true,
    });
    expect(customArrival.target).toEqual([0.4, 0.2, 0]);
    expect(customArrival.position).toEqual(computeGalaxyCameraPosition(SOLAR_QUADRANT_PRESET));
  });

  it('clamps pan target within MACRO_GALAXY_FRAME extent/2, shifts camera equally, and triggers pan clamp bump', () => {
    const camera = new THREE.PerspectiveCamera(45, 16 / 9, 0.02, 600);
    camera.position.set(70, -10, 20);
    camera.up.set(0, 0, 1);
    camera.lookAt(75, 0, 0);
    camera.updateMatrixWorld();

    const controls = {
      target: new THREE.Vector3(75, 0, 0),
      update: vi.fn(),
    };

    const panHalfExtent = (MACRO_GALAXY_FRAME.extent ?? 120) / 2;
    const clamped = clampGalaxyControlsPose({
      camera,
      controls,
      panHalfExtent,
      minDistance: MACRO_GALAXY_FRAME.camera.minDistance,
      maxDistance: MACRO_GALAXY_FRAME.camera.maxDistance,
    });

    expect(clamped).toBe(true);
    expect(controls.target.x).toBe(panHalfExtent);
    // Camera shifts by -15 in X alongside target (75 -> 60)
    expect(camera.position.x).toBeCloseTo(55, 6);
    expect(controls.update).toHaveBeenCalledTimes(1);

    const bump = useCameraStore.getState().clampBump;
    expect(bump).not.toBeNull();
    expect(bump?.reason).toBe('pan');
    expect(bump?.edges.length).toBeGreaterThan(0);
  });

  it('clamps distance to [minDistance, maxDistance] and triggers zoom-out clamp bump when exceeding maxDistance', () => {
    const camera = new THREE.PerspectiveCamera(45, 16 / 9, 0.02, 600);
    camera.position.set(0, -110, 0);
    camera.up.set(0, 0, 1);
    const controls = {
      target: new THREE.Vector3(0, 0, 0),
      update: vi.fn(),
    };

    const clampedOut = clampGalaxyControlsPose({
      camera,
      controls,
      panHalfExtent: 60,
      minDistance: MACRO_GALAXY_FRAME.camera.minDistance,
      maxDistance: MACRO_GALAXY_FRAME.camera.maxDistance,
    });

    expect(clampedOut).toBe(true);
    expect(camera.position.distanceTo(controls.target)).toBeCloseTo(95, 5);
    expect(useCameraStore.getState().clampBump?.reason).toBe('zoom-out');
    expect(useCameraStore.getState().clampBump?.edges).toEqual(ALL_CANVAS_CLAMP_EDGES);

    useCameraStore.getState().reset();
    camera.position.set(0, -0.2, 0);
    const clampedIn = clampGalaxyControlsPose({
      camera,
      controls,
      panHalfExtent: 60,
      minDistance: MACRO_GALAXY_FRAME.camera.minDistance,
      maxDistance: MACRO_GALAXY_FRAME.camera.maxDistance,
    });
    expect(clampedIn).toBe(true);
    expect(camera.position.distanceTo(controls.target)).toBeCloseTo(0.55, 5);
    expect(useCameraStore.getState().clampBump).toBeNull();
  });

  it('returns false and performs no clamp bump when target and distance are within bounds', () => {
    const camera = new THREE.PerspectiveCamera(45, 16 / 9, 0.02, 600);
    camera.position.set(0, -20, 15);
    const controls = {
      target: new THREE.Vector3(8, 0, 0),
      update: vi.fn(),
    };

    const clamped = clampGalaxyControlsPose({
      camera,
      controls,
      panHalfExtent: 60,
      minDistance: 0.55,
      maxDistance: 95,
    });

    expect(clamped).toBe(false);
    expect(controls.update).not.toHaveBeenCalled();
    expect(useCameraStore.getState().clampBump).toBeNull();

    syncGalaxyCameraPoseToStore(camera, controls, [8, 0, 0]);
    expect(useCameraStore.getState().target).toEqual([8, 0, 0]);
    expect(useCameraStore.getState().position).toEqual([0, -20, 15]);
  });

  it('skips radial min/maxDistance clamping for OrthographicCamera while still clamping pan bounds', () => {
    const ortho = new THREE.OrthographicCamera(-20, 20, 20, -20, 0.02, 600);
    ortho.position.set(70, 0, 250);
    ortho.up.set(0, 1, 0);
    ortho.lookAt(75, 0, 0);
    ortho.updateMatrixWorld();

    const controls = {
      target: new THREE.Vector3(75, 0, 0),
      update: vi.fn(),
    };

    const clamped = clampGalaxyControlsPose({
      camera: ortho,
      controls,
      panHalfExtent: 60,
      minDistance: 0.55,
      maxDistance: 95,
    });

    expect(clamped).toBe(true);
    expect(controls.target.x).toBe(60);
    expect(ortho.position.x).toBeCloseTo(55, 6);
    expect(ortho.position.z).toBe(250);
    expect(useCameraStore.getState().clampBump?.reason).toBe('pan');
  });
});
