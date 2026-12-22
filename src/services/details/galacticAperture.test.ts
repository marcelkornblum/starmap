import { describe, expect, it } from 'vitest';
import { GALACTIC_FRAME, MACRO_GALAXY_FRAME } from '../../config/referenceFrames';
import { resolveGalacticApertureCenterMetadata } from './galacticAperture';
import type { CompactSearchEntry } from '../../utils/compactDataTypes';

const SAMPLE_NEIGHBOURHOOD_CORPUS: readonly CompactSearchEntry[] = [
  { i: 'sol', n: 'Sol', p: [0, 0, 0], m: [-26.74, 'G2V', 8, 1], h: 1, c: 'stars' },
  { i: 'alpha-centauri', n: 'Alpha Centauri', p: [0.95, -0.93, -0.02], m: [-0.27, 'G2V', 1, 1], c: 'stars' },
];

describe('galacticAperture', () => {
  describe('resolveGalacticApertureCenterMetadata', () => {
    it('computes apertureRadiusPc, apertureRadiusLy, and center metadata from cameraState', () => {
      const defaultMeta = resolveGalacticApertureCenterMetadata({
        corpus: SAMPLE_NEIGHBOURHOOD_CORPUS,
      });
      expect(defaultMeta.centerId).toBe('sol');
      expect(defaultMeta.centerName).toBe('Sol');
      expect(defaultMeta.centerCoordinatesPc).toEqual([0, 0, 0]);
      expect(defaultMeta.apertureRadiusPc).toBe(10);
      expect(defaultMeta.apertureRadiusLy).toBe(32.62);

      const zoomedMeta = resolveGalacticApertureCenterMetadata({
        cameraState: { dist: 17.45, zoom: 1 },
        corpus: SAMPLE_NEIGHBOURHOOD_CORPUS,
      });
      expect(zoomedMeta.apertureRadiusPc).toBe(5);

      const customOriginMeta = resolveGalacticApertureCenterMetadata({
        cameraState: { x: 10, y: 20, z: -5, center: 'Sector Hub' },
        corpus: SAMPLE_NEIGHBOURHOOD_CORPUS,
      });
      expect(customOriginMeta.centerCoordinatesPc).toEqual([10, 20, -5]);
      expect(customOriginMeta.centerId).toBe('sector-hub');
      expect(customOriginMeta.centerName).toBe('Sector Hub');
    });

    it('respects live aperture center and radius overrides', () => {
      const meta = resolveGalacticApertureCenterMetadata({
        corpus: SAMPLE_NEIGHBOURHOOD_CORPUS,
        liveApertureCenterPc: [5, 15, 25],
        liveApertureRadiusPc: 42.18,
      });
      expect(meta.centerCoordinatesPc).toEqual([5, 15, 25]);
      expect(meta.apertureRadiusPc).toBe(42.18);
    });

    it('uses frame minApertureClampDistance so MACRO_GALAXY_FRAME scales down to 0.08 kpc while GALACTIC_FRAME clamps at 3.5 pc', () => {
      const macroAtOne = resolveGalacticApertureCenterMetadata({
        frame: MACRO_GALAXY_FRAME,
        cameraState: { dist: 1.047, zoom: 1 },
      });
      expect(macroAtOne.apertureRadiusPc).toBe(0.3);

      const macroAtMin = resolveGalacticApertureCenterMetadata({
        frame: MACRO_GALAXY_FRAME,
        cameraState: { dist: 0.08, zoom: 1 },
      });
      expect(macroAtMin.apertureRadiusPc).toBe(0.02);

      const macroBelowMin = resolveGalacticApertureCenterMetadata({
        frame: MACRO_GALAXY_FRAME,
        cameraState: { dist: 0.02, zoom: 1 },
      });
      expect(macroBelowMin.apertureRadiusPc).toBe(0.02);

      const galacticClamped = resolveGalacticApertureCenterMetadata({
        frame: GALACTIC_FRAME,
        cameraState: { dist: 1.0, zoom: 1 },
      });
      const galacticAtClamp = resolveGalacticApertureCenterMetadata({
        frame: GALACTIC_FRAME,
        cameraState: { dist: 3.5, zoom: 1 },
      });
      expect(galacticClamped.apertureRadiusPc).toBe(1);
      expect(galacticAtClamp.apertureRadiusPc).toBe(1);
    });
  });
});
