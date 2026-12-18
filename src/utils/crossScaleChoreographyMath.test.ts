import { describe, it, expect } from 'vitest';
import { easeOutCubic } from './cameraEasing';
import {
  DEFAULT_CROSS_SCALE_CHOREOGRAPHY_CONFIG,
  computeCrossScaleArrivalFade,
  computeCrossScaleDepartureFade,
  computeCrossScaleOrbitAttenuation,
  computeCrossScalePreviewHandoffOpacity,
  computeCrossScaleSceneScale,
  computeCrossScaleStageDurations,
  computePlanePreviewMaxRadius,
  evaluateWindowedProgress,
  normaliseWindowProgress,
} from './crossScaleChoreographyMath';

describe('crossScaleChoreographyMath', () => {
  it('computes stage durations from config and clamps negative totals to 0', () => {
    const defaults = computeCrossScaleStageDurations();
    expect(defaults.totalSec).toBeCloseTo(2.4, 8);
    expect(defaults.previewSec).toBeCloseTo(0.4, 8);
    expect(defaults.departureSec).toBeCloseTo(1.0, 8);
    expect(defaults.arrivalSec).toBeCloseTo(1.0, 8);

    const zeroed = computeCrossScaleStageDurations({
      ...DEFAULT_CROSS_SCALE_CHOREOGRAPHY_CONFIG,
      totalDurationSec: -2,
    });
    expect(zeroed).toEqual({ totalSec: 0, previewSec: 0, departureSec: 0, arrivalSec: 0 });
  });

  it('normalises windowed progress and computes eased fades, scales, preview radii, and orbit attenuation', () => {
    expect(normaliseWindowProgress(0.5)).toBe(0.5);
    expect(normaliseWindowProgress(-1)).toBe(0);
    expect(normaliseWindowProgress(2)).toBe(1);
    expect(evaluateWindowedProgress(0.25, [0, 0.5])).toBeCloseTo(easeOutCubic(0.5), 8);
    expect(computeCrossScaleSceneScale(0.5, 'in')).toBeCloseTo(0.04 + 0.96 * easeOutCubic(0.5), 8);
    expect(computeCrossScaleDepartureFade(0.55)).toBeCloseTo(1 - easeOutCubic(0.5), 8);
    expect(computeCrossScaleArrivalFade(0.465)).toBeCloseTo(easeOutCubic(0.5), 8);
    expect(computeCrossScalePreviewHandoffOpacity(0.5)).toBeCloseTo(1 - easeOutCubic(0.5), 8);
    expect(computePlanePreviewMaxRadius(10)).toBeCloseTo(1.6, 8);
    expect(computeCrossScaleOrbitAttenuation(0.04)).toBe(0);
    expect(computeCrossScaleOrbitAttenuation(0.35)).toBe(1);
  });
});
