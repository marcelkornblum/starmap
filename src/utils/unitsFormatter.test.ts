import { describe, expect, it } from 'vitest';
import {
  DISTANCE_KPC_DISPLAY_THRESHOLD_PC,
  RADIUS_KPC_DISPLAY_THRESHOLD_PC,
  formatCoordinatesPc,
  formatDimensionsPc,
  formatDistancePairPc,
  formatDistancePc,
} from './unitsFormatter';

describe('unitsFormatter', () => {
  it('formats distances across the pc/kpc display threshold', () => {
    expect(DISTANCE_KPC_DISPLAY_THRESHOLD_PC).toBe(500);
    expect(RADIUS_KPC_DISPLAY_THRESHOLD_PC).toBe(1_000);

    expect(formatDistancePc(0, { zeroUnit: 'kpc' })).toEqual({ value: 0, unit: 'kpc' });
    expect(formatDistancePc(125.4, { decimals: 0 })).toEqual({ value: 125, unit: 'pc' });
    expect(formatDistancePc(499, { decimals: 0 })).toEqual({ value: 499, unit: 'pc' });
    expect(formatDistancePc(500)).toEqual({ value: 0.5, unit: 'kpc' });
    expect(formatDistancePc(8_178)).toEqual({ value: 8.18, unit: 'kpc' });
    expect(formatDistancePc(900, { thresholdPc: RADIUS_KPC_DISPLAY_THRESHOLD_PC, decimals: 0 })).toEqual({
      value: 900,
      unit: 'pc',
    });
    expect(formatDistancePc(1_234, { thresholdPc: RADIUS_KPC_DISPLAY_THRESHOLD_PC })).toEqual({
      value: 1.23,
      unit: 'kpc',
    });
  });

  it('formats distance pairs in a shared unit', () => {
    expect(formatDistancePairPc(undefined, 10)).toEqual({});
    expect(formatDistancePairPc(350, 25)).toEqual({
      distance: { value: 350, unit: 'pc' },
      distanceUncertainty: { value: 25, unit: 'pc' },
    });
    expect(formatDistancePairPc(8_178, 120)).toEqual({
      distance: { value: 8.18, unit: 'kpc' },
      distanceUncertainty: { value: 0.12, unit: 'kpc' },
    });
    expect(formatDistancePairPc(8_178, 0)).toEqual({
      distance: { value: 8.18, unit: 'kpc' },
    });
  });

  it('formats 3D semi-axes dimensions and coordinates cleanly', () => {
    expect(formatDimensionsPc(undefined)).toBeUndefined();
    expect(formatDimensionsPc([400, 200, 100])).toEqual({
      value: '400 × 200 × 100',
      semiAxes: [400, 200, 100],
      unit: 'pc',
    });
    expect(formatDimensionsPc([1_250, 600, 300])).toEqual({
      value: '1.25 × 0.6 × 0.3',
      semiAxes: [1.25, 0.6, 0.3],
      unit: 'kpc',
    });
    expect(formatCoordinatesPc([8_178, -50, 12])).toEqual({
      label: 'Coordinates (Galactic kpc)',
      value: '8.178, -0.05, 0.012',
      unit: 'kpc',
    });
    expect(formatCoordinatesPc([10, 20, -5])).toEqual({
      label: 'Coordinates (Galactic pc)',
      value: '10, 20, -5',
      unit: 'pc',
    });
    expect(formatCoordinatesPc([8_178, 0, 0], { forcePc: true })).toEqual({
      label: 'Coordinates (Galactic pc)',
      value: '8178, 0, 0',
      unit: 'pc',
    });
    expect(formatDistancePc(-0.001, { decimals: 2 }).value).toBe(0);
    expect(Object.is(formatDistancePc(-0.001, { decimals: 2 }).value, -0)).toBe(false);
    expect(formatDistancePairPc(0, 500, { zeroUnit: 'kpc' })).toEqual({
      distance: { value: 0, unit: 'kpc' },
      distanceUncertainty: { value: 0.5, unit: 'kpc' },
    });
    expect(formatCoordinatesPc([10.1234, 20.5678, -5.0001], { decimals: 1 })).toEqual({
      label: 'Coordinates (Galactic pc)',
      value: '10.1, 20.6, -5',
      unit: 'pc',
    });
  });
});
