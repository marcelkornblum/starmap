import { describe, expect, it } from 'vitest';
import {
  DEG_TO_RAD,
  GALACTIC_CENTRE_DISTANCE_PC,
  GALACTIC_CONTOUR_QUAD_EXTENT_PC,
  GALACTIC_CONTOUR_QUAD_MARGIN_PC,
  GALACTIC_DISC_RADIUS_PC,
  GALACTIC_UP,
  GALACTIC_UP_DOT_THRESHOLD,
  GALACTIC_VOLUMETRIC_CUTOFF_RADIUS_PC,
  GALACTIC_VOLUMETRIC_DISC_MARGIN_PC,
  GALAXY_CONFIDENCE_CANDIDATE,
  GALAXY_CONFIDENCE_CONFIRMED,
  GALAXY_CONFIDENCE_EMPTY,
  GALAXY_CONFIDENCE_FLOAT_CANDIDATE,
  GALAXY_CONFIDENCE_FLOAT_CONFIRMED,
  GALAXY_CONFIDENCE_FLOAT_PROJECTED,
  GALAXY_CONFIDENCE_PROJECTED,
  GALAXY_CONFIDENCE_SOLID_THRESHOLD,
  KPC_PER_PC,
  PC_PER_KPC,
  RAD_TO_DEG,
  isGalacticUpVector,
} from './galacticConstants';

describe('galacticConstants', () => {
  it('defines canonical Galactic Centre distance, disc radius, and derived per-layer margins in pc', () => {
    expect(GALACTIC_CENTRE_DISTANCE_PC).toBe(8178);
    expect(GALACTIC_DISC_RADIUS_PC).toBe(17_800);
    expect(GALACTIC_CONTOUR_QUAD_MARGIN_PC).toBe(50);
    expect(GALACTIC_VOLUMETRIC_DISC_MARGIN_PC).toBe(700);
    expect(GALACTIC_CONTOUR_QUAD_EXTENT_PC).toBe(17_850);
    expect(GALACTIC_VOLUMETRIC_CUTOFF_RADIUS_PC).toBe(18_500);
  });

  it('defines unit and angle conversion factors consistently', () => {
    expect(PC_PER_KPC).toBe(1000);
    expect(KPC_PER_PC).toBeCloseTo(0.001, 12);
    expect(PC_PER_KPC * KPC_PER_PC).toBe(1);
    expect(DEG_TO_RAD).toBeCloseTo(Math.PI / 180, 15);
    expect(RAD_TO_DEG).toBeCloseTo(180 / Math.PI, 12);
    expect(DEG_TO_RAD * RAD_TO_DEG).toBeCloseTo(1, 12);
  });

  it('defines GALACTIC_UP and evaluates isGalacticUpVector with strict +Z threshold and zero-length guard', () => {
    expect(GALACTIC_UP).toEqual([0, 0, 1]);
    expect(GALACTIC_UP_DOT_THRESHOLD).toBe(0.9999);

    expect(isGalacticUpVector([0, 0, 1])).toBe(true);
    expect(isGalacticUpVector([0, 0, 2])).toBe(true);
    expect(isGalacticUpVector([0.01, 0, Math.sqrt(1 - 0.01 * 0.01)])).toBe(true);
    expect(isGalacticUpVector([0.02, 0, Math.sqrt(1 - 0.02 * 0.02)])).toBe(false);
    expect(isGalacticUpVector([0, 0, -1])).toBe(false);
    expect(isGalacticUpVector([0, 1, 0])).toBe(false);
    expect(isGalacticUpVector([0, 0, 0])).toBe(false);
  });

  it('defines confidence byte codes, float weights, and derived solid-stroke threshold', () => {
    expect(GALAXY_CONFIDENCE_EMPTY).toBe(0);
    expect(GALAXY_CONFIDENCE_PROJECTED).toBe(85);
    expect(GALAXY_CONFIDENCE_CANDIDATE).toBe(170);
    expect(GALAXY_CONFIDENCE_CONFIRMED).toBe(255);

    expect(GALAXY_CONFIDENCE_FLOAT_PROJECTED).toBe(0.33);
    expect(GALAXY_CONFIDENCE_FLOAT_CANDIDATE).toBe(0.67);
    expect(GALAXY_CONFIDENCE_FLOAT_CONFIRMED).toBe(1.0);
    expect(GALAXY_CONFIDENCE_SOLID_THRESHOLD).toBeCloseTo(0.835, 6);
    expect(GALAXY_CONFIDENCE_SOLID_THRESHOLD).toBeGreaterThan(GALAXY_CONFIDENCE_FLOAT_CANDIDATE);
    expect(GALAXY_CONFIDENCE_SOLID_THRESHOLD).toBeLessThan(GALAXY_CONFIDENCE_FLOAT_CONFIRMED);
  });
});
