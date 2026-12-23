import { describe, it, expect } from 'vitest';
import { EARTH_OBLIQUITY_DEG } from '../utils/astroCoordinates';
import {
  GALACTIC_FRAME,
  MACRO_GALAXY_FRAME,
  SYSTEM_FRAME,
  PLANETARY_FRAME,
} from './referenceFrames';

describe('referenceFrames config', () => {
  it('defines MACRO_GALAXY_FRAME with kpc scale, 0.08 kpc clamp, 0.01 near plane, and canonical Milky Way bounds', () => {
    expect(MACRO_GALAXY_FRAME.id).toBe('galaxy');
    expect(MACRO_GALAXY_FRAME.name).toBe('Milky Way Frame');
    expect(MACRO_GALAXY_FRAME.unit).toBe('kpc');
    expect(MACRO_GALAXY_FRAME.radius).toBe(3.0);
    expect(MACRO_GALAXY_FRAME.screenConstant).toBe(true);
    expect(MACRO_GALAXY_FRAME.referenceDistanceMultiplier).toBe(3.49);
    expect(MACRO_GALAXY_FRAME.minApertureClampDistance).toBe(0.08);
    expect(MACRO_GALAXY_FRAME.camera.baseFov).toBe(45);
    expect(MACRO_GALAXY_FRAME.camera.minDistance).toBe(0.08);
    expect(MACRO_GALAXY_FRAME.camera.maxDistance).toBe(95);
    expect(MACRO_GALAXY_FRAME.camera.near).toBe(0.01);
    expect(MACRO_GALAXY_FRAME.camera.far).toBe(400);
    expect(MACRO_GALAXY_FRAME.camera.defaultTarget).toEqual([4.2, 0.0, 0.0]);
    const dx = MACRO_GALAXY_FRAME.camera.defaultPosition[0] - MACRO_GALAXY_FRAME.camera.defaultTarget[0];
    const dy = MACRO_GALAXY_FRAME.camera.defaultPosition[1] - MACRO_GALAXY_FRAME.camera.defaultTarget[1];
    const dz = MACRO_GALAXY_FRAME.camera.defaultPosition[2] - MACRO_GALAXY_FRAME.camera.defaultTarget[2];
    expect(Math.hypot(dx, dy, dz)).toBeCloseTo(28.0, 6);
    expect(MACRO_GALAXY_FRAME.camera.thresholdStart).toBe(0.94);
    expect(MACRO_GALAXY_FRAME.camera.thresholdEnd).toBe(0.985);
    expect(MACRO_GALAXY_FRAME.lighting).toEqual({
      ambientIntensity: 0.4,
      directionalIntensity: 0.4,
      directionalPosition: [10, 20, 15],
    });
    expect(MACRO_GALAXY_FRAME.datumPlane).toEqual({
      enabled: true,
      fill: true,
      rings: true,
      planarGrid: true,
      planarGridGap: 0.75,
      footprints: true,
    });
    expect(MACRO_GALAXY_FRAME.coordinateFins).toEqual({
      enabled: true,
      planes: ['xy', 'xz', 'yz'],
      ticks: true,
      rangeArcs: true,
      polarDialExpansion: true,
    });
    expect(MACRO_GALAXY_FRAME.bearings).toEqual([
      {
        id: 'core',
        name: 'CORE',
        angle: 0,
        showEdgeCue: true,
        cueLabel: 'CORE 000°',
        extent: 30,
        target: [8.178, 0, 0],
        style: 'solid',
      },
      {
        id: 'orbital',
        name: 'ORB',
        angle: 90,
        showEdgeCue: true,
        cueLabel: 'ORB 090°',
        extent: 30,
        curvedDash: true,
        style: 'dashed',
      },
    ]);
    expect(MACRO_GALAXY_FRAME.rangeRings).toEqual({
      progression: '1-2-5',
      minDecade: 0.1,
      maxDecade: 100,
    });
    expect(MACRO_GALAXY_FRAME.centerDistance).toBe(8.178);
    expect(MACRO_GALAXY_FRAME.extent).toBe(30);
    expect(MACRO_GALAXY_FRAME.planeInclinationDeg).toBe(0);
    expect(MACRO_GALAXY_FRAME.planeAscendingNodeDeg).toBe(0);
  });

  it('defines GALACTIC_FRAME with correct id, unit, radius, and camera bounds', () => {
    expect(GALACTIC_FRAME.id).toBe('galactic');
    expect(GALACTIC_FRAME.name).toBe('Galactic Frame');
    expect(GALACTIC_FRAME.unit).toBe('pc');
    expect(GALACTIC_FRAME.radius).toBe(10);
    expect(GALACTIC_FRAME.minApertureClampDistance).toBe(3.5);
    expect(GALACTIC_FRAME.camera.minDistance).toBe(5);
    expect(GALACTIC_FRAME.camera.maxDistance).toBe(500);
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
    expect(PLANETARY_FRAME.camera.far).toBe(2_500);
    expect(PLANETARY_FRAME.camera.baseFov).toBe(30);
    expect(PLANETARY_FRAME.screenConstant).toBe(true);
    expect(PLANETARY_FRAME.referenceDistanceMultiplier).toBe(3.49);
    expect(PLANETARY_FRAME.bearings.length).toBe(0);
    expect(PLANETARY_FRAME.planeInclinationDeg).toBe(EARTH_OBLIQUITY_DEG);
    expect(PLANETARY_FRAME.planeAscendingNodeDeg).toBe(0);
  });
});
