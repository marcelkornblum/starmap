import { describe, it, expect } from 'vitest';
import { DEG_TO_RADIANS, EARTH_OBLIQUITY_DEG } from '../utils/astroCoordinates';
import {
  MACRO_GALAXY_FRAME,
  GALACTIC_FRAME,
  SYSTEM_FRAME,
  PLANETARY_FRAME,
} from './referenceFrames';

describe('referenceFrames config', () => {
  it('defines MACRO_GALAXY_FRAME with kpc scale, Sgr A* defaults, and 0.55 kpc clamp', () => {
    expect(MACRO_GALAXY_FRAME.id).toBe('galaxy');
    expect(MACRO_GALAXY_FRAME.unit).toBe('kpc');
    expect(MACRO_GALAXY_FRAME.radius).toBe(4.5);
    expect(MACRO_GALAXY_FRAME.screenConstant).toBe(true);
    expect(MACRO_GALAXY_FRAME.referenceDistanceMultiplier).toBe(3.49);
    expect(MACRO_GALAXY_FRAME.minApertureClampDistance).toBe(0.55);
    expect(MACRO_GALAXY_FRAME.centerDistance).toBe(8.178);
    expect(MACRO_GALAXY_FRAME.extent).toBe(120);
    expect(MACRO_GALAXY_FRAME.planeInclinationDeg).toBe(0);
    expect(MACRO_GALAXY_FRAME.planeAscendingNodeDeg).toBe(0);
    expect(MACRO_GALAXY_FRAME.bearings.length).toBe(2);
    expect(MACRO_GALAXY_FRAME.bearings[0]?.id).toBe('core');
    expect(MACRO_GALAXY_FRAME.bearings[0]?.cueLabel).toBe('CORE 000°');
    expect(MACRO_GALAXY_FRAME.bearings[0]?.target).toEqual([8.178, 0, 0]);
    expect(MACRO_GALAXY_FRAME.bearings[1]?.id).toBe('orbital');
    expect(MACRO_GALAXY_FRAME.bearings[1]?.cueLabel).toBe('ORB 090°');

    expect(MACRO_GALAXY_FRAME.camera.baseFov).toBe(45);
    expect(MACRO_GALAXY_FRAME.camera.minDistance).toBe(0.55);
    expect(MACRO_GALAXY_FRAME.camera.maxDistance).toBe(95);
    expect(MACRO_GALAXY_FRAME.camera.near).toBe(0.02);
    expect(MACRO_GALAXY_FRAME.camera.far).toBe(600);
    expect(MACRO_GALAXY_FRAME.camera.defaultTarget).toEqual([8.178, 0, 0]);
    expect(MACRO_GALAXY_FRAME.camera.thresholdStart).toBe(0.94);
    expect(MACRO_GALAXY_FRAME.camera.thresholdEnd).toBe(0.985);

    const elRad = 38 * DEG_TO_RADIANS;
    const azRad = 22 * DEG_TO_RADIANS;
    const expectedPos = [
      8.178 - 52 * Math.cos(elRad) * Math.cos(azRad),
      -52 * Math.cos(elRad) * Math.sin(azRad),
      52 * Math.sin(elRad),
    ];
    expect(MACRO_GALAXY_FRAME.camera.defaultPosition[0]).toBeCloseTo(expectedPos[0]!, 2);
    expect(MACRO_GALAXY_FRAME.camera.defaultPosition[1]).toBeCloseTo(expectedPos[1]!, 2);
    expect(MACRO_GALAXY_FRAME.camera.defaultPosition[2]).toBeCloseTo(expectedPos[2]!, 2);
  });

  it('defines GALACTIC_FRAME with correct id, unit, radius, and camera bounds', () => {
    expect(GALACTIC_FRAME.id).toBe('galactic');
    expect(GALACTIC_FRAME.name).toBe('Galactic Frame');
    expect(GALACTIC_FRAME.unit).toBe('pc');
    expect(GALACTIC_FRAME.radius).toBe(10);
    expect(GALACTIC_FRAME.minApertureClampDistance).toBe(3.5);
    expect(GALACTIC_FRAME.camera.minDistance).toBe(5);
    expect(GALACTIC_FRAME.camera.maxDistance).toBe(500);
    expect(GALACTIC_FRAME.camera.near).toBe(0.1);
    expect(GALACTIC_FRAME.camera.far).toBe(25_000);
    expect(GALACTIC_FRAME.camera.baseFov).toBe(45);
    expect(GALACTIC_FRAME.screenConstant).toBe(true);
    expect(GALACTIC_FRAME.referenceDistanceMultiplier).toBe(3.49);
    expect(GALACTIC_FRAME.bearings.length).toBe(2);
    expect(GALACTIC_FRAME.planeInclinationDeg).toBe(0);
    expect(GALACTIC_FRAME.planeAscendingNodeDeg).toBe(0);
  });

  it('defines SYSTEM_FRAME with correct id, unit, radius, and camera bounds', () => {
    expect(SYSTEM_FRAME.id).toBe('system');
    expect(SYSTEM_FRAME.name).toBe('System Frame');
    expect(SYSTEM_FRAME.unit).toBe('AU');
    expect(SYSTEM_FRAME.radius).toBe(6);
    expect(SYSTEM_FRAME.minApertureClampDistance).toBe(3.5);
    expect(SYSTEM_FRAME.camera.minDistance).toBe(2);
    expect(SYSTEM_FRAME.camera.maxDistance).toBe(150);
    expect(SYSTEM_FRAME.camera.near).toBe(0.1);
    expect(SYSTEM_FRAME.camera.far).toBe(2_500);
    expect(SYSTEM_FRAME.camera.baseFov).toBe(35);
    expect(SYSTEM_FRAME.screenConstant).toBe(true);
    expect(SYSTEM_FRAME.referenceDistanceMultiplier).toBe(3.49);
    expect(SYSTEM_FRAME.bearings.length).toBe(1);
    expect(SYSTEM_FRAME.planeInclinationDeg).toBe(60.19);
    expect(SYSTEM_FRAME.planeAscendingNodeDeg).toBe(0);
  });

  it('defines PLANETARY_FRAME with correct id, unit, radius, and camera bounds', () => {
    expect(PLANETARY_FRAME.id).toBe('planetary');
    expect(PLANETARY_FRAME.name).toBe('Planetary Frame');
    expect(PLANETARY_FRAME.unit).toBe('km');
    expect(PLANETARY_FRAME.radius).toBe(65);
    expect(PLANETARY_FRAME.minApertureClampDistance).toBe(3.5);
    expect(PLANETARY_FRAME.camera.minDistance).toBe(1.5);
    expect(PLANETARY_FRAME.camera.maxDistance).toBe(350);
    expect(PLANETARY_FRAME.camera.near).toBe(0.1);
    expect(PLANETARY_FRAME.camera.far).toBe(2_500);
    expect(PLANETARY_FRAME.camera.baseFov).toBe(30);
    expect(PLANETARY_FRAME.screenConstant).toBe(true);
    expect(PLANETARY_FRAME.referenceDistanceMultiplier).toBe(3.49);
    expect(PLANETARY_FRAME.bearings.length).toBe(0);
    expect(PLANETARY_FRAME.planeInclinationDeg).toBe(EARTH_OBLIQUITY_DEG);
    expect(PLANETARY_FRAME.planeAscendingNodeDeg).toBe(0);
  });
});
