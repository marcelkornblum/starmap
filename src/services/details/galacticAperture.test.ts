import { describe, expect, it } from 'vitest';
import { GALACTIC_FRAME, MACRO_GALAXY_FRAME } from '../../config/referenceFrames';
import { resolveGalacticInstrumentAperture } from './galacticAperture';
import type { CompactSearchEntry } from '../../utils/compactDataTypes';

const SAMPLE_NEIGHBOURHOOD_CORPUS: readonly CompactSearchEntry[] = [
  {
    i: 'sol',
    n: 'Sol',
    p: [0, 0, 0],
    m: [-26.74, 'G2V', 8, 1],
    h: 1,
    c: 'stars',
  },
  {
    i: 'alpha-centauri',
    n: 'Alpha Centauri',
    p: [0.95, -0.93, -0.02],
    m: [-0.27, 'G2V', 1, 1],
    c: 'stars',
  },
  {
    i: 'barnard-star',
    n: "Barnard's Star",
    p: [1.52, 0.92, 0.45],
    m: [9.54, 'M4V', 0],
    c: 'stars',
  },
  {
    i: 'tau-ceti',
    n: 'Tau Ceti',
    p: [-1.03, 0.13, -3.5],
    m: [3.5, 'G8V', 4, 1],
    c: 'stars',
  },
  {
    i: 'distant-star',
    n: 'Distant Star',
    p: [50, 0, 0],
    m: [6.0, 'K0V', 0],
    c: 'stars',
  },
];

describe('galacticAperture', () => {
  describe('resolveGalacticInstrumentAperture', () => {
    it('computes apertureRadiusPc and apertureRadiusLy from cameraState dist and zoom', () => {
      const defaultAperture = resolveGalacticInstrumentAperture({
        corpus: SAMPLE_NEIGHBOURHOOD_CORPUS,
      });
      expect(defaultAperture.centerId).toBe('sol');
      expect(defaultAperture.centerName).toBe('Sol');
      expect(defaultAperture.centerCoordinatesPc).toEqual([0, 0, 0]);
      expect(defaultAperture.apertureRadiusPc).toBe(10);
      expect(defaultAperture.apertureRadiusLy).toBe(32.62);

      const zoomedAperture = resolveGalacticInstrumentAperture({
        cameraState: { dist: 17.45, zoom: 1 },
        corpus: SAMPLE_NEIGHBOURHOOD_CORPUS,
      });
      expect(zoomedAperture.apertureRadiusPc).toBe(5);

      const customOriginAperture = resolveGalacticInstrumentAperture({
        cameraState: { x: 10, y: 20, z: -5, center: 'Sector Hub' },
        corpus: SAMPLE_NEIGHBOURHOOD_CORPUS,
      });
      expect(customOriginAperture.centerCoordinatesPc).toEqual([10, 20, -5]);
      expect(customOriginAperture.centerId).toBe('sector-hub');
      expect(customOriginAperture.centerName).toBe('Sector Hub');
    });

    it('identifies systems inside 3D instrument aperture sphere and excludes outer systems', () => {
      const aperture = resolveGalacticInstrumentAperture({
        corpus: SAMPLE_NEIGHBOURHOOD_CORPUS,
      });
      expect(aperture.apertureIds.has('sol')).toBe(true);
      expect(aperture.apertureIds.has('alpha-centauri')).toBe(true);
      expect(aperture.apertureIds.has('barnard-star')).toBe(true);
      expect(aperture.apertureIds.has('tau-ceti')).toBe(true);
      expect(aperture.apertureIds.has('distant-star')).toBe(false);
    });

    it('respects live aperture center and radius overrides', () => {
      const aperture = resolveGalacticInstrumentAperture({
        corpus: SAMPLE_NEIGHBOURHOOD_CORPUS,
        liveApertureCenterPc: [5, 15, 25],
        liveApertureRadiusPc: 42.18,
      });

      expect(aperture.centerCoordinatesPc).toEqual([5, 15, 25]);
      expect(aperture.apertureRadiusPc).toBe(42.18);
    });

    it('identifies identical aperture candidates via spatial grid lookup when cell count is small', () => {
      // Build 120 stars scattered across a 200pc box
      const syntheticCorpus: CompactSearchEntry[] = [
        { i: 'sol', n: 'Sol', p: [0, 0, 0], c: 'stars' },
      ];
      for (let i = 1; i <= 120; i++) {
        // Place some near origin and some far away
        const dist = i < 10 ? i * 0.5 : 20 + i;
        syntheticCorpus.push({
          i: `star-${i}`,
          n: `Star ${i}`,
          p: [dist, 0, 0],
          c: 'stars',
        });
      }

      const aperture = resolveGalacticInstrumentAperture({
        corpus: syntheticCorpus,
        liveApertureCenterPc: [0, 0, 0],
        liveApertureRadiusPc: 4.5,
      });

      // Stars within 4.5 pc: sol (0), star-1 (0.5), star-2 (1.0), star-3 (1.5), star-4 (2.0),
      // star-5 (2.5), star-6 (3.0), star-7 (3.5), star-8 (4.0), star-9 (4.5)
      expect(aperture.apertureIds.has('sol')).toBe(true);
      expect(aperture.apertureIds.has('star-1')).toBe(true);
      expect(aperture.apertureIds.has('star-9')).toBe(true);
      expect(aperture.apertureIds.has('star-10')).toBe(false);
      expect(aperture.apertureIds.size).toBe(10);
    });

    it('uses frame minApertureClampDistance so MACRO_GALAXY_FRAME scales down to 0.08 kpc while GALACTIC_FRAME clamps at 3.5 pc', () => {
      const macroAtOne = resolveGalacticInstrumentAperture({
        frame: MACRO_GALAXY_FRAME,
        cameraState: { dist: 1.047, zoom: 1 },
        corpus: SAMPLE_NEIGHBOURHOOD_CORPUS,
      });
      expect(macroAtOne.apertureRadiusPc).toBe(0.3);

      const macroAtMin = resolveGalacticInstrumentAperture({
        frame: MACRO_GALAXY_FRAME,
        cameraState: { dist: 0.08, zoom: 1 },
        corpus: SAMPLE_NEIGHBOURHOOD_CORPUS,
      });
      expect(macroAtMin.apertureRadiusPc).toBe(0.02);

      const macroBelowMin = resolveGalacticInstrumentAperture({
        frame: MACRO_GALAXY_FRAME,
        cameraState: { dist: 0.02, zoom: 1 },
        corpus: SAMPLE_NEIGHBOURHOOD_CORPUS,
      });
      expect(macroBelowMin.apertureRadiusPc).toBe(0.02);

      const galacticClamped = resolveGalacticInstrumentAperture({
        frame: GALACTIC_FRAME,
        cameraState: { dist: 1.0, zoom: 1 },
        corpus: SAMPLE_NEIGHBOURHOOD_CORPUS,
      });
      const galacticAtClamp = resolveGalacticInstrumentAperture({
        frame: GALACTIC_FRAME,
        cameraState: { dist: 3.5, zoom: 1 },
        corpus: SAMPLE_NEIGHBOURHOOD_CORPUS,
      });
      expect(galacticClamped.apertureRadiusPc).toBe(1);
      expect(galacticAtClamp.apertureRadiusPc).toBe(1);
    });
  });
});
