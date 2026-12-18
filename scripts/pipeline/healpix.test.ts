import { describe, expect, it } from 'vitest';
import {
  angToPixNest,
  angToPixRing,
  galacticCartesianToHealpixNest,
  galacticLbToHealpixNest,
  galacticLbToHealpixRing,
  healpixNestToGalacticLb,
  healpixNestToGalacticUnitVector,
  nestToRing,
  nsideToNpix,
  pixToAngNest,
  pixToAngRing,
  ringToNest,
} from './healpix';

describe('healpix', () => {
  it('computes npix and rejects non-power-of-two or invalid nside values', () => {
    expect(nsideToNpix(1)).toBe(12);
    expect(nsideToNpix(128)).toBe(196608);
    expect(nsideToNpix(256)).toBe(786432);
    expect(() => nsideToNpix(0)).toThrow(RangeError);
    expect(() => nsideToNpix(3)).toThrow(RangeError);
    expect(() => nsideToNpix(100)).toThrow(RangeError);
    expect(() => pixToAngRing(4, -1)).toThrow(RangeError);
    expect(() => pixToAngNest(4, 12 * 16)).toThrow(RangeError);
  });

  it('round-trips every pixel for nside = 1, 4, 32, and 128 across RING and NESTED with 100% bijection', () => {
    for (const nside of [1, 4, 32, 128]) {
      const npix = nsideToNpix(nside);
      let mismatches = 0;
      for (let ipix = 0; ipix < npix; ipix++) {
        const angR = pixToAngRing(nside, ipix);
        if (angToPixRing(nside, angR.thetaRad, angR.phiRad) !== ipix) mismatches++;

        const nest = ringToNest(nside, ipix);
        if (nestToRing(nside, nest) !== ipix) mismatches++;

        const angN = pixToAngNest(nside, ipix);
        if (angToPixNest(nside, angN.thetaRad, angN.phiRad) !== ipix) mismatches++;
        if (ringToNest(nside, angToPixRing(nside, angN.thetaRad, angN.phiRad)) !== ipix) mismatches++;
      }
      expect(mismatches).toBe(0);
    }
  });

  it('maps Galactic poles and Galactic Centre (l=0, b=0) to exact polar and equatorial HEALPix faces', () => {
    for (const nside of [1, 4, 128, 256]) {
      const npix = nsideToNpix(nside);
      const faceSize = nside * nside;

      // North Galactic Pole (l=0, b=+90) -> top pixel of face 0 (ring 0, nest faceSize - 1)
      expect(galacticLbToHealpixRing(nside, 0, 90)).toBe(0);
      expect(galacticLbToHealpixNest(nside, 0, 90)).toBe(faceSize - 1);

      // South Galactic Pole (l=0, b=-90) -> southmost pixel of face 8 (ring npix - 4, nest 8 * faceSize)
      expect(galacticLbToHealpixRing(nside, 0, -90)).toBe(npix - 4);
      expect(galacticLbToHealpixNest(nside, 0, -90)).toBe(8 * faceSize);

      // Galactic Centre (l=0, b=0) -> face 4 (equatorial straddling phi=0)
      const gcNest = galacticLbToHealpixNest(nside, 0, 0);
      expect(Math.floor(gcNest / faceSize)).toBe(4);
      expect(galacticCartesianToHealpixNest(nside, 1, 0, 0)).toBe(gcNest);

      // Galactic l=90, b=0 (+Y) -> face 5
      const orbNest = galacticCartesianToHealpixNest(nside, 0, 1, 0);
      expect(Math.floor(orbNest / faceSize)).toBe(5);
    }
  });

  it('converts between NESTED pixel indices, Galactic (l, b), and unit Cartesian vectors cleanly at nside = 256', () => {
    const nside = 256;
    const sampleL = 137.42;
    const sampleB = -24.18;
    const ipix = galacticLbToHealpixNest(nside, sampleL, sampleB);
    const { lDeg, bDeg } = healpixNestToGalacticLb(nside, ipix);

    // nside = 256 pixel scale ~ 0.23 deg
    expect(Math.abs(lDeg - sampleL)).toBeLessThan(0.35);
    expect(Math.abs(bDeg - sampleB)).toBeLessThan(0.35);

    const [ux, uy, uz] = healpixNestToGalacticUnitVector(nside, ipix);
    expect(Math.hypot(ux, uy, uz)).toBeCloseTo(1.0, 12);
    expect(galacticCartesianToHealpixNest(nside, ux, uy, uz)).toBe(ipix);
  });

  it('supports high-resolution nside = 8192 without integer overflow', () => {
    const nside = 8192;
    expect(nsideToNpix(nside)).toBe(12 * 8192 * 8192);
    const sampleRing = galacticLbToHealpixRing(nside, 45.1234, -12.5678);
    const nest = ringToNest(nside, sampleRing);
    expect(nestToRing(nside, nest)).toBe(sampleRing);
    const ang = pixToAngNest(nside, nest);
    expect(angToPixNest(nside, ang.thetaRad, ang.phiRad)).toBe(nest);
  });

  it('throws RangeError when non-finite angles or coordinates are provided', () => {
    expect(() => angToPixRing(4, Number.NaN, 0)).toThrow(RangeError);
    expect(() => angToPixRing(4, 0, Number.POSITIVE_INFINITY)).toThrow(RangeError);
    expect(() => angToPixNest(4, Number.NEGATIVE_INFINITY, 0)).toThrow(RangeError);
    expect(() => angToPixNest(4, 0, Number.NaN)).toThrow(RangeError);
    expect(() => galacticLbToHealpixRing(4, Number.NaN, 0)).toThrow(RangeError);
    expect(() => galacticLbToHealpixNest(4, 0, Number.POSITIVE_INFINITY)).toThrow(RangeError);
    expect(() => galacticCartesianToHealpixNest(4, Number.POSITIVE_INFINITY, 0, 0)).toThrow(RangeError);
    expect(() => galacticCartesianToHealpixNest(4, 0, Number.NaN, 0)).toThrow(RangeError);
  });
});
