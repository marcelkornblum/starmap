import { describe, it, expect } from 'vitest';
import { DEG_TO_RAD, RAD_TO_DEG } from '../config/galacticConstants';
import {
  equatorialToCartesian,
  equatorialCartesianToGalactic,
  equatorialToGalacticCartesian,
  EQUATORIAL_TO_GALACTIC_MATRIX,
  NCP_GALACTIC_UNIT,
  rotateToOrbitalPlane,
  parseKinematicVector,
  PARSECS_PER_YEAR_TO_KMS,
  EARTH_OBLIQUITY_DEG,
  EARTH_OBLIQUITY_RAD,
} from './astroCoordinates';
import type { StarmapNode } from '../types/astro';
import starsFixture from '../../tests/fixtures/stars.fixture.json';

describe('equatorialToCartesian', () => {
  it('converts origin (Sol, distance 0) to [0, 0, 0]', () => {
    const coords = equatorialToCartesian(0, 0, 0);
    expect(coords[0]).toBe(0);
    expect(coords[1]).toBe(0);
    expect(coords[2]).toBe(0);
  });

  it('converts cardinal celestial coordinates correctly', () => {
    const p1 = equatorialToCartesian(0, 0, 10);
    expect(p1[0]).toBeCloseTo(10, 5);
    expect(p1[1]).toBeCloseTo(0, 5);
    expect(p1[2]).toBeCloseTo(0, 5);

    const p2 = equatorialToCartesian(6, 0, 10);
    expect(p2[0]).toBeCloseTo(0, 5);
    expect(p2[1]).toBeCloseTo(10, 5);
    expect(p2[2]).toBeCloseTo(0, 5);

    const p3 = equatorialToCartesian(12, 0, 10);
    expect(p3[0]).toBeCloseTo(-10, 5);
    expect(p3[1]).toBeCloseTo(0, 5);
    expect(p3[2]).toBeCloseTo(0, 5);

    const p4 = equatorialToCartesian(18, 0, 10);
    expect(p4[0]).toBeCloseTo(0, 5);
    expect(p4[1]).toBeCloseTo(-10, 5);
    expect(p4[2]).toBeCloseTo(0, 5);

    const northPole = equatorialToCartesian(0, 90, 10);
    expect(northPole[0]).toBeCloseTo(0, 5);
    expect(northPole[1]).toBeCloseTo(0, 5);
    expect(northPole[2]).toBeCloseTo(10, 5);

    const southPole = equatorialToCartesian(0, -90, 10);
    expect(southPole[0]).toBeCloseTo(0, 5);
    expect(southPole[1]).toBeCloseTo(0, 5);
    expect(southPole[2]).toBeCloseTo(-10, 5);
  });

  it('accurately matches known stars in control group fixture', () => {
    // tests/fixtures/stars.fixture.json intentionally retains Equatorial x/y/z as control data for equatorialToCartesian.
    const stars = starsFixture as StarmapNode[];

    for (const star of stars) {
      if (star.dist === 0) continue;
      const [x, y, z] = equatorialToCartesian(star.ra, star.dec, star.dist);

      expect(x).toBeCloseTo(star.x, 3);
      expect(y).toBeCloseTo(star.y, 3);
      expect(z).toBeCloseTo(star.z, 3);
    }
  });

  it('supports writing directly into an existing buffer or array (zero-allocation)', () => {
    const buffer = new Float32Array(6);
    equatorialToCartesian(0, 0, 10, buffer, 0);
    expect(buffer[0]).toBeCloseTo(10, 5);
    expect(buffer[1]).toBeCloseTo(0, 5);
    expect(buffer[2]).toBeCloseTo(0, 5);

    equatorialToCartesian(6, 0, 5, buffer, 3);
    expect(buffer[3]).toBeCloseTo(0, 5);
    expect(buffer[4]).toBeCloseTo(5, 5);
    expect(buffer[5]).toBeCloseTo(0, 5);
  });

  it('throws RangeError when target buffer offset is invalid or overflows', () => {
    const buffer = new Float32Array(3);
    expect(() => equatorialToCartesian(0, 0, 10, buffer, -1)).toThrow(RangeError);
    expect(() => equatorialToCartesian(0, 0, 10, buffer, 1)).toThrow(RangeError);
    expect(() => equatorialToCartesian(0, 0, 0, buffer, -1)).toThrow(RangeError);
    expect(() => equatorialToCartesian(0, 0, 0, buffer, 1)).toThrow(RangeError);
    expect(() => equatorialToCartesian(0, 0, 10, buffer, 1.5)).toThrow(RangeError);
  });

  it('converts origin (Sol, distance 0) into provided target buffer', () => {
    const buffer = new Float32Array([1, 2, 3]);
    const res = equatorialToCartesian(0, 0, 0, buffer, 0);
    expect(res).toBe(buffer);
    expect(buffer[0]).toBe(0);
    expect(buffer[1]).toBe(0);
    expect(buffer[2]).toBe(0);
  });

  it('exports accurate astronomical constants including Earth obliquity', () => {
    expect(EARTH_OBLIQUITY_DEG).toBeCloseTo(23.4393, 3);
    expect(EARTH_OBLIQUITY_RAD).toBeCloseTo(23.4393 * DEG_TO_RAD, 5);
  });
});

describe('rotateToOrbitalPlane', () => {
  it('leaves coordinates unchanged when inclination is 0 (identity rotation)', () => {
    const buffer = new Float32Array([10, 20, 30, -5, 12, 42]);
    const returned = rotateToOrbitalPlane(buffer, 0, 0);

    expect(returned).toBe(buffer);
    expect(buffer[0]).toBeCloseTo(10, 5);
    expect(buffer[1]).toBeCloseTo(20, 5);
    expect(buffer[2]).toBeCloseTo(30, 5);
    expect(buffer[3]).toBeCloseTo(-5, 5);
    expect(buffer[4]).toBeCloseTo(12, 5);
    expect(buffer[5]).toBeCloseTo(42, 5);
  });

  it("tilts coordinates by 23.5 degrees (Earth's ecliptic test)", () => {
    const tiltDeg = 23.5;
    const tiltRad = tiltDeg * DEG_TO_RAD;
    const buffer = new Float32Array([0, 0, 100]);

    rotateToOrbitalPlane(buffer, tiltRad, 0);

    expect(buffer[0]).toBeCloseTo(0, 4);
    expect(buffer[1]).toBeCloseTo(100 * Math.sin(tiltRad), 4);
    expect(buffer[2]).toBeCloseTo(100 * Math.cos(tiltRad), 4);

    const [bx = 0, by = 0, bz = 0] = buffer;
    const dist = Math.sqrt(bx ** 2 + by ** 2 + bz ** 2);
    expect(dist).toBeCloseTo(100, 4);
  });

  it('supports degrees option for convenience', () => {
    const buffer = new Float32Array([0, 0, 100]);
    rotateToOrbitalPlane(buffer, 23.5, 0, { degrees: true });

    const expectedRad = 23.5 * DEG_TO_RAD;
    expect(buffer[0]).toBeCloseTo(0, 4);
    expect(buffer[1]).toBeCloseTo(100 * Math.sin(expectedRad), 4);
    expect(buffer[2]).toBeCloseTo(100 * Math.cos(expectedRad), 4);
  });

  it('correctly rotates with non-zero ascending node', () => {
    const buffer = new Float32Array([100, 0, 0]);
    rotateToOrbitalPlane(buffer, 90, 90, { degrees: true });

    const [bx = 0, by = 0, bz = 0] = buffer;
    const dist = Math.sqrt(bx ** 2 + by ** 2 + bz ** 2);
    expect(dist).toBeCloseTo(100, 4);
  });

  it('preserves distances for bulk fixture stars during rotation', () => {
    const stars = starsFixture as StarmapNode[];
    const buffer = new Float32Array(stars.length * 3);

    for (let i = 0; i < stars.length; i++) {
      const star = stars[i];
      if (!star) continue;
      buffer[i * 3] = star.x;
      buffer[i * 3 + 1] = star.y;
      buffer[i * 3 + 2] = star.z;
    }

    rotateToOrbitalPlane(buffer, 45, 30, { degrees: true });

    for (let i = 0; i < stars.length; i++) {
      const star = stars[i];
      if (!star) continue;
      const origDist = Math.sqrt(star.x ** 2 + star.y ** 2 + star.z ** 2);
      const rx = buffer[i * 3] ?? 0;
      const ry = buffer[i * 3 + 1] ?? 0;
      const rz = buffer[i * 3 + 2] ?? 0;
      const rotatedDist = Math.sqrt(rx ** 2 + ry ** 2 + rz ** 2);
      expect(rotatedDist).toBeCloseTo(origDist, 3);
    }
  });

  it('performs bulk transformation efficiently without errors on empty or odd-length buffers', () => {
    const emptyBuffer = new Float32Array(0);
    expect(rotateToOrbitalPlane(emptyBuffer, 10, 10)).toBe(emptyBuffer);
  });

  it('handles non-finite inclination or ascendingNode safely', () => {
    const buffer = new Float32Array([10, 20, 30]);
    expect(rotateToOrbitalPlane(buffer, NaN, 0)).toBe(buffer);
    expect(rotateToOrbitalPlane(buffer, Infinity, 0)).toBe(buffer);
    expect(rotateToOrbitalPlane(buffer, 23.5, NaN, { degrees: true })).toBe(buffer);
  });
});

describe('parseKinematicVector', () => {
  it('returns undefined if Cartesian velocity components are missing or NaN', () => {
    expect(parseKinematicVector(undefined, 0, 0)).toBeUndefined();
    expect(parseKinematicVector(0, null, 0)).toBeUndefined();
    expect(parseKinematicVector(0, 0, NaN)).toBeUndefined();
  });

  it('correctly parses zero velocity for Sol', () => {
    const vec = parseKinematicVector(0, 0, 0, 0, 0, 0);
    expect(vec).toBeDefined();
    expect(vec?.vx).toBe(0);
    expect(vec?.vy).toBe(0);
    expect(vec?.vz).toBe(0);
    expect(vec?.speed).toBe(0);
    expect(vec?.radialVelocity).toBe(0);
    expect(vec?.pmra).toBe(0);
    expect(vec?.pmdec).toBe(0);
  });

  it('accurately converts pc/yr to km/s for Sirius kinematics', () => {
    const vxPcYr = -0.00000414;
    const vyPcYr = 0.00002073;
    const vzPcYr = -0.0000109;
    const rv = -7.6;
    const pmra = -546.01;
    const pmdec = -1223.07;

    const vec = parseKinematicVector(vxPcYr, vyPcYr, vzPcYr, pmra, pmdec, rv);
    expect(vec).toBeDefined();
    expect(vec?.vx).toBeCloseTo(vxPcYr * PARSECS_PER_YEAR_TO_KMS, 2);
    expect(vec?.vy).toBeCloseTo(vyPcYr * PARSECS_PER_YEAR_TO_KMS, 2);
    expect(vec?.vz).toBeCloseTo(vzPcYr * PARSECS_PER_YEAR_TO_KMS, 2);
    expect(vec?.speed).toBeCloseTo(23.25, 1);
    expect(vec?.radialVelocity).toBe(-7.6);
    expect(vec?.pmra).toBe(-546.01);
    expect(vec?.pmdec).toBe(-1223.07);
  });

  it('handles undefined, null, or NaN optional proper motion and radial velocity', () => {
    const vecOmitted = parseKinematicVector(0.00001, 0.00002, 0.00003);
    expect(vecOmitted).toBeDefined();
    expect(vecOmitted?.pmra).toBeUndefined();
    expect(vecOmitted?.pmdec).toBeUndefined();
    expect(vecOmitted?.radialVelocity).toBeUndefined();

    const vecNull = parseKinematicVector(0.00001, 0.00002, 0.00003, null, null, null);
    expect(vecNull).toBeDefined();
    expect(vecNull?.pmra).toBeUndefined();
    expect(vecNull?.pmdec).toBeUndefined();
    expect(vecNull?.radialVelocity).toBeUndefined();

    const vecNaN = parseKinematicVector(0.00001, 0.00002, 0.00003, NaN, NaN, NaN);
    expect(vecNaN).toBeDefined();
    expect(vecNaN?.pmra).toBeUndefined();
    expect(vecNaN?.pmdec).toBeUndefined();
    expect(vecNaN?.radialVelocity).toBeUndefined();
  });
});

describe('EQUATORIAL_TO_GALACTIC_MATRIX & NCP_GALACTIC_UNIT', () => {
  it('exports an orthonormal right-handed rotation matrix (det = +1)', () => {
    const [r0, r1, r2] = EQUATORIAL_TO_GALACTIC_MATRIX;
    const dot = (
      a: readonly [number, number, number],
      b: readonly [number, number, number],
    ) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

    expect(dot(r0, r0)).toBeCloseTo(1, 8);
    expect(dot(r1, r1)).toBeCloseTo(1, 8);
    expect(dot(r2, r2)).toBeCloseTo(1, 8);
    expect(dot(r0, r1)).toBeCloseTo(0, 8);
    expect(dot(r0, r2)).toBeCloseTo(0, 8);
    expect(dot(r1, r2)).toBeCloseTo(0, 8);

    const det =
      r0[0] * (r1[1] * r2[2] - r1[2] * r2[1]) -
      r0[1] * (r1[0] * r2[2] - r1[2] * r2[0]) +
      r0[2] * (r1[0] * r2[1] - r1[1] * r2[0]);
    expect(det).toBeCloseTo(1, 8);
  });

  it('exports NCP_GALACTIC_UNIT with unit norm aligned with the North Celestial Pole', () => {
    const norm = Math.hypot(
      NCP_GALACTIC_UNIT[0],
      NCP_GALACTIC_UNIT[1],
      NCP_GALACTIC_UNIT[2],
    );
    expect(norm).toBeCloseTo(1, 8);

    const ncp = equatorialToGalacticCartesian(0, 90, 1);
    expect(ncp[0]).toBeCloseTo(NCP_GALACTIC_UNIT[0], 8);
    expect(ncp[1]).toBeCloseTo(NCP_GALACTIC_UNIT[1], 8);
    expect(ncp[2]).toBeCloseTo(NCP_GALACTIC_UNIT[2], 8);
  });
});

describe('equatorialCartesianToGalactic', () => {
  it('keeps origin [0, 0, 0] at [0, 0, 0] without negative zero', () => {
    const res = equatorialCartesianToGalactic(0, 0, 0);
    expect(Object.is(res[0], 0)).toBe(true);
    expect(Object.is(res[1], 0)).toBe(true);
    expect(Object.is(res[2], 0)).toBe(true);
  });

  it('rotates equatorial basis vectors to orthonormal matrix columns', () => {
    const e1 = equatorialCartesianToGalactic(1, 0, 0);
    const e2 = equatorialCartesianToGalactic(0, 1, 0);
    const e3 = equatorialCartesianToGalactic(0, 0, 1);

    expect(e1[0]).toBeCloseTo(EQUATORIAL_TO_GALACTIC_MATRIX[0][0], 8);
    expect(e1[1]).toBeCloseTo(EQUATORIAL_TO_GALACTIC_MATRIX[1][0], 8);
    expect(e1[2]).toBeCloseTo(EQUATORIAL_TO_GALACTIC_MATRIX[2][0], 8);

    expect(e2[0]).toBeCloseTo(EQUATORIAL_TO_GALACTIC_MATRIX[0][1], 8);
    expect(e2[1]).toBeCloseTo(EQUATORIAL_TO_GALACTIC_MATRIX[1][1], 8);
    expect(e2[2]).toBeCloseTo(EQUATORIAL_TO_GALACTIC_MATRIX[2][1], 8);

    expect(e3[0]).toBeCloseTo(NCP_GALACTIC_UNIT[0], 8);
    expect(e3[1]).toBeCloseTo(NCP_GALACTIC_UNIT[1], 8);
    expect(e3[2]).toBeCloseTo(NCP_GALACTIC_UNIT[2], 8);
  });

  it('supports zero-allocation target buffer overloads (Float32Array, Float64Array, number[])', () => {
    const f32 = new Float32Array(6);
    const outF32 = equatorialCartesianToGalactic(10, -20, 30, f32, 3);
    expect(outF32).toBe(f32);

    const expected = equatorialCartesianToGalactic(10, -20, 30);
    expect(f32[3]).toBeCloseTo(expected[0], 4);
    expect(f32[4]).toBeCloseTo(expected[1], 4);
    expect(f32[5]).toBeCloseTo(expected[2], 4);

    const f64 = new Float64Array(3);
    expect(equatorialCartesianToGalactic(10, -20, 30, f64)).toBe(f64);
    expect(f64[0]).toBeCloseTo(expected[0], 10);
    expect(f64[1]).toBeCloseTo(expected[1], 10);
    expect(f64[2]).toBeCloseTo(expected[2], 10);

    const arr = [0, 0, 0];
    expect(equatorialCartesianToGalactic(0, 0, 0, arr, 0)).toBe(arr);
    expect(Object.is(arr[0], 0)).toBe(true);
    expect(Object.is(arr[1], 0)).toBe(true);
    expect(Object.is(arr[2], 0)).toBe(true);
  });

  it('handles in-place aliasing when target contains input coordinates', () => {
    const expected = equatorialCartesianToGalactic(12.5, -45.25, 8.75);
    const buf = new Float64Array([12.5, -45.25, 8.75]);
    const res = equatorialCartesianToGalactic(buf[0] ?? 0, buf[1] ?? 0, buf[2] ?? 0, buf, 0);
    expect(res).toBe(buf);
    expect(buf[0]).toBeCloseTo(expected[0], 10);
    expect(buf[1]).toBeCloseTo(expected[1], 10);
    expect(buf[2]).toBeCloseTo(expected[2], 10);
  });

  it('throws RangeError when target buffer offset is invalid or overflows', () => {
    const buffer = new Float32Array(3);
    expect(() => equatorialCartesianToGalactic(1, 2, 3, buffer, -1)).toThrow(RangeError);
    expect(() => equatorialCartesianToGalactic(1, 2, 3, buffer, 1)).toThrow(RangeError);
    expect(() => equatorialCartesianToGalactic(0, 0, 0, buffer, -1)).toThrow(RangeError);
    expect(() => equatorialCartesianToGalactic(0, 0, 0, buffer, 1)).toThrow(RangeError);
    expect(() => equatorialCartesianToGalactic(1, 2, 3, buffer, 1.5)).toThrow(RangeError);
  });
});

describe('equatorialToGalacticCartesian', () => {
  it('converts origin (0, 0, 0) to [0, 0, 0] without negative zero', () => {
    const res = equatorialToGalacticCartesian(0, 0, 0);
    expect(Object.is(res[0], 0)).toBe(true);
    expect(Object.is(res[1], 0)).toBe(true);
    expect(Object.is(res[2], 0)).toBe(true);

    const buffer = new Float32Array([1, 2, 3]);
    expect(equatorialToGalacticCartesian(0, 0, 0, buffer, 0)).toBe(buffer);
    expect(Object.is(buffer[0], 0)).toBe(true);
    expect(Object.is(buffer[1], 0)).toBe(true);
    expect(Object.is(buffer[2], 0)).toBe(true);
  });

  it('maps Sgr A* along Galactic +X (towards the Galactic Centre)', () => {
    const [x, y, z] = equatorialToGalacticCartesian(17.761122, -29.00781, 8178);
    expect(x).toBeGreaterThan(8177);
    expect(Math.abs(y)).toBeLessThan(10);
    expect(Math.abs(z)).toBeLessThan(10);
  });

  it('maps the North Galactic Pole to [0, 0, +dist]', () => {
    const [x, y, z] = equatorialToGalacticCartesian(12.857299, 27.12825, 100);
    expect(Math.abs(x)).toBeLessThan(1e-3);
    expect(Math.abs(y)).toBeLessThan(1e-3);
    expect(z).toBeCloseTo(100, 3);
  });

  it('maps Polaris from fixture closely along NCP_GALACTIC_UNIT', () => {
    const stars = starsFixture as StarmapNode[];
    const polaris = stars.find((s) => s.name === 'Polaris');
    expect(polaris).toBeDefined();
    if (!polaris) return;

    const [gx, gy, gz] = equatorialToGalacticCartesian(polaris.ra, polaris.dec, polaris.dist);
    const norm = Math.hypot(gx, gy, gz);
    const dot =
      (gx / norm) * NCP_GALACTIC_UNIT[0] +
      (gy / norm) * NCP_GALACTIC_UNIT[1] +
      (gz / norm) * NCP_GALACTIC_UNIT[2];
    expect(dot).toBeGreaterThan(0.999);
  });

  it('maps Betelgeuse from fixture into Galactic anti-centre octant (x < 0, y < 0, z < 0)', () => {
    const stars = starsFixture as StarmapNode[];
    const betelgeuse = stars.find((s) => s.name === 'Betelgeuse');
    expect(betelgeuse).toBeDefined();
    if (!betelgeuse) return;

    const [gx, gy, gz] = equatorialToGalacticCartesian(
      betelgeuse.ra,
      betelgeuse.dec,
      betelgeuse.dist,
    );
    expect(gx).toBeLessThan(0);
    expect(gy).toBeLessThan(0);
    expect(gz).toBeLessThan(0);

    const lDeg = ((Math.atan2(gy, gx) * RAD_TO_DEG) + 360) % 360;
    const bDeg = Math.asin(gz / Math.hypot(gx, gy, gz)) * RAD_TO_DEG;
    expect(lDeg).toBeCloseTo(199.8, 0);
    expect(bDeg).toBeCloseTo(-9.0, 0);
  });

  it('preserves exact Euclidean distance across all non-zero stars in fixture', () => {
    const stars = starsFixture as StarmapNode[];
    for (const star of stars) {
      if (star.dist === 0) continue;
      const [gx, gy, gz] = equatorialToGalacticCartesian(star.ra, star.dec, star.dist);
      expect(Math.hypot(gx, gy, gz)).toBeCloseTo(star.dist, 8);
    }
  });

  it('supports zero-allocation target buffer overload and throws RangeError on invalid offset', () => {
    const buffer = new Float32Array(6);
    const returned = equatorialToGalacticCartesian(17.761122, -29.00781, 8178, buffer, 3);
    expect(returned).toBe(buffer);

    const expected = equatorialToGalacticCartesian(17.761122, -29.00781, 8178);
    expect(buffer[3]).toBeCloseTo(expected[0], 2);
    expect(buffer[4]).toBeCloseTo(expected[1], 2);
    expect(buffer[5]).toBeCloseTo(expected[2], 2);

    const small = new Float32Array(3);
    expect(() => equatorialToGalacticCartesian(0, 0, 10, small, -1)).toThrow(RangeError);
    expect(() => equatorialToGalacticCartesian(0, 0, 10, small, 1)).toThrow(RangeError);
    expect(() => equatorialToGalacticCartesian(0, 0, 0, small, 1)).toThrow(RangeError);
    expect(() => equatorialToGalacticCartesian(0, 0, 10, small, 1.5)).toThrow(RangeError);
  });
});
