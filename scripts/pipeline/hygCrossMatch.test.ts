import { describe, it, expect } from 'vitest';
import { computeGaiaKinematics, parseHygRow } from './hygCrossMatch';
import {
  equatorialCartesianToGalactic,
  equatorialToGalacticCartesian,
  PARSECS_PER_YEAR_TO_KMS,
} from '../../src/utils/astroCoordinates';

describe('Data Pipeline - parseHygRow', () => {
  it('correctly maps Sol at origin', () => {
    const node = parseHygRow({
      id: '0',
      proper: 'Sol',
      ra: '0.0',
      dec: '0.0',
      dist: '0.0',
      mag: '-26.7',
      absmag: '4.85',
      spect: 'G2V',
      ci: '0.656',
      lum: '1',
    });
    expect(node?.name).toBe('Sol');
    expect(node?.dist).toBe(0);
    expect(node?.spect).toBe('G2V');
  });

  it('correctly maps Sirius with proper name and kinematics', () => {
    const node = parseHygRow({
      id: '32263',
      hip: '32349',
      proper: 'Sirius',
      ra: '6.752481',
      dec: '-16.716116',
      dist: '2.6371',
      mag: '-1.44',
      absmag: '1.454',
      spect: 'A0m',
      lum: '22.8',
      vx: '-0.00000414',
      vy: '0.00002073',
      vz: '-0.0000109',
      rv: '-7.6',
    });
    expect(node?.properName).toBe('Sirius');
    expect(node?.velocity?.speed).toBeCloseTo(23.25, 1);

    const [expectedX, expectedY, expectedZ] = equatorialToGalacticCartesian(
      6.752481,
      -16.716116,
      2.6371,
    );
    expect(node?.x).toBeCloseTo(expectedX, 6);
    expect(node?.y).toBeCloseTo(expectedY, 6);
    expect(node?.z).toBeCloseTo(expectedZ, 6);

    const [expectedVxPc, expectedVyPc, expectedVzPc] = equatorialCartesianToGalactic(
      -0.00000414,
      0.00002073,
      -0.0000109,
    );
    expect(node?.velocity?.vx).toBeCloseTo(expectedVxPc * PARSECS_PER_YEAR_TO_KMS, 4);
    expect(node?.velocity?.vy).toBeCloseTo(expectedVyPc * PARSECS_PER_YEAR_TO_KMS, 4);
    expect(node?.velocity?.vz).toBeCloseTo(expectedVzPc * PARSECS_PER_YEAR_TO_KMS, 4);
  });

  it('skips invalid rows and resolves naming fallbacks', () => {
    expect(parseHygRow({ id: 'abc', ra: '1', dec: '1', dist: '10' })).toBeNull();
    expect(parseHygRow({ id: '1', ra: 'NaN', dec: '1', dist: '10' })).toBeNull();
    const n = parseHygRow({ id: '2', ra: '0', dec: '0', dist: '10', bayer: 'Bet', con: 'Ori' });
    expect(n?.name).toBe('Bet Ori');
  });
});

describe('Data Pipeline - computeGaiaKinematics', () => {
  it('maps pure radial velocity at Sgr A* along Galactic +X', () => {
    const vec = computeGaiaKinematics(266.416837, -29.00781, 8178, 0, 0, 100);
    expect(vec.vx).toBeCloseTo(100, 1);
    expect(Math.abs(vec.vy)).toBeLessThan(0.2);
    expect(Math.abs(vec.vz)).toBeLessThan(0.2);
    expect(vec.speed).toBeCloseTo(100, 4);
    expect(vec.radialVelocity).toBe(100);
  });

  it('preserves speed identically for pure transverse motion after Galactic rotation', () => {
    const raDeg = 83.633;
    const decDeg = 22.0145;
    const distPc = 50;
    const pmra = 120;
    const pmdec = -85;
    const kConstant = 4.74047;
    const vAlpha = kConstant * (pmra / 1000) * distPc;
    const vDelta = kConstant * (pmdec / 1000) * distPc;
    const expectedSpeedSq = vAlpha * vAlpha + vDelta * vDelta;

    const raRad = (raDeg * Math.PI) / 180;
    const decRad = (decDeg * Math.PI) / 180;
    const eqVx = -vAlpha * Math.sin(raRad) - vDelta * Math.sin(decRad) * Math.cos(raRad);
    const eqVy = vAlpha * Math.cos(raRad) - vDelta * Math.sin(decRad) * Math.sin(raRad);
    const eqVz = vDelta * Math.cos(decRad);
    const [expectedVx, expectedVy, expectedVz] = equatorialCartesianToGalactic(eqVx, eqVy, eqVz);

    const vec = computeGaiaKinematics(raDeg, decDeg, distPc, pmra, pmdec, 0);
    const actualSpeedSq = vec.vx * vec.vx + vec.vy * vec.vy + vec.vz * vec.vz;
    expect(vec.vx).toBeCloseTo(expectedVx, 8);
    expect(vec.vy).toBeCloseTo(expectedVy, 8);
    expect(vec.vz).toBeCloseTo(expectedVz, 8);
    expect(actualSpeedSq).toBeCloseTo(expectedSpeedSq, 6);
    expect(vec.speed).toBeCloseTo(Math.sqrt(expectedSpeedSq), 8);
    expect(vec.radialVelocity).toBeUndefined();
  });
});
