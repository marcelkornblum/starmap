import { describe, expect, it } from 'vitest';
import {
  galacticSphericalToCartesian,
  parseSexagesimalDeg,
  parseSexagesimalHours,
  parseVizierAsuTsv,
} from './astroTextParsers';

describe('astroTextParsers', () => {
  it('parses VizieR ASU-TSV tables with comments, units, and dashed separator lines', () => {
    const content = [
      '# VizieR header comment',
      '',
      'Name\tGLON\tGLAT',
      '\tdeg\tdeg',
      '----\t----\t----',
      'CloudA\t120.5\t-4.2',
      '# Trailing comment',
      'CloudB\t15.0\t+1.5',
    ].join('\n');

    const rows = parseVizierAsuTsv(content);
    expect(rows).toEqual([
      { Name: 'CloudA', GLON: '120.5', GLAT: '-4.2' },
      { Name: 'CloudB', GLON: '15.0', GLAT: '+1.5' },
    ]);

    expect(parseVizierAsuTsv('# only comments\n')).toBeNull();
    expect(parseVizierAsuTsv('space separated header\nno tabs here\n')).toBeNull();
    expect(parseVizierAsuTsv('A\tB\n1\t2\n')).toBeNull();
  });

  it('parses sexagesimal hours and degrees including negative zero-degree declinations', () => {
    expect(parseSexagesimalHours('06 30 36')).toBeCloseTo(6.51, 6);
    expect(parseSexagesimalHours('18:15:00')).toBeCloseTo(18.25, 6);
    expect(Number.isNaN(parseSexagesimalHours(''))).toBe(true);
    expect(Number.isNaN(parseSexagesimalHours('   '))).toBe(true);
    expect(Number.isNaN(parseSexagesimalHours('abc'))).toBe(true);

    expect(parseSexagesimalDeg('+24 30 00')).toBeCloseTo(24.5, 6);
    expect(parseSexagesimalDeg('-00 30 00')).toBeCloseTo(-0.5, 6);
    expect(parseSexagesimalDeg('-15:45:36')).toBeCloseTo(-15.76, 6);
    expect(Number.isNaN(parseSexagesimalDeg(''))).toBe(true);
    expect(Number.isNaN(parseSexagesimalDeg('bad'))).toBe(true);
  });

  it('projects Galactic spherical (l, b, dist) into Heliocentric Galactic J2000 Cartesian XYZ', () => {
    const [gx0, gy0, gz0] = galacticSphericalToCartesian(0, 0, 100);
    expect(gx0).toBeCloseTo(100, 6);
    expect(gy0).toBeCloseTo(0, 6);
    expect(gz0).toBeCloseTo(0, 6);

    const [gx90, gy90, gz90] = galacticSphericalToCartesian(90, 0, 50);
    expect(gx90).toBeCloseTo(0, 6);
    expect(gy90).toBeCloseTo(50, 6);
    expect(gz90).toBeCloseTo(0, 6);

    const [gxPole, gyPole, gzPole] = galacticSphericalToCartesian(123, -90, 25);
    expect(gxPole).toBeCloseTo(0, 6);
    expect(gyPole).toBeCloseTo(0, 6);
    expect(gzPole).toBeCloseTo(-25, 6);
  });
});
