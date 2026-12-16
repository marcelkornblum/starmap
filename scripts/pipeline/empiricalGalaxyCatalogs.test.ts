import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  EMPIRICAL_GALAXY_CATALOG_FILENAMES,
  galacticSphericalToCartesianKpc,
  loadEmpiricalGalaxyCatalogs,
  loadEmpiricalNearbyClouds,
  parseAnderson2014WiseHiiTsv,
  parseChen2020MolecularCloudsTsv,
  parseMivilleDeschenes2017CoTsv,
  parseReid2019MasersTsv,
  parseSexagesimalDegrees,
  parseSexagesimalHours,
  parseVizierAsuTsv,
  parseZucker2020HandbookCloudsTsv,
} from './empiricalGalaxyCatalogs';
import type { EmpiricalNearbyCloudRecord } from './empiricalGalaxyCatalogs';

const tempDirs: string[] = [];

function createTempDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'starmap-empirical-catalogs-'));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir && fs.existsSync(dir)) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }
});

describe('parseVizierAsuTsv', () => {
  it('parses VizieR ASU-TSV skipping comments, blank lines, units, and dashed separator with CRLF/LF', () => {
    const tsv = [
      '#TITLE=Test VizieR Table',
      '#INFO=Some metadata',
      '',
      'Name\tRAJ2000\tplx',
      '   \t"h:m:s"\tmas',
      '---\t---\t---',
      'G000.67-00.03\t17 47 20.00\t0.129',
      '',
      '# trailing comment',
      'G009.62+00.19\t18 06 14.66\t0.194',
    ].join('\r\n');

    const rows = parseVizierAsuTsv(tsv);
    expect(rows).toEqual([
      { Name: 'G000.67-00.03', RAJ2000: '17 47 20.00', plx: '0.129' },
      { Name: 'G009.62+00.19', RAJ2000: '18 06 14.66', plx: '0.194' },
    ]);
  });

  it('returns an empty array when fewer than three non-comment header lines exist', () => {
    expect(parseVizierAsuTsv('# only comments\n\n')).toEqual([]);
    expect(parseVizierAsuTsv('ColA\tColB\nunitA\tunitB\n')).toEqual([]);
  });

  it('preserves the first data row when the units row is blank/whitespace-only or omitted', () => {
    const tsvWithTabOnlyUnits = [
      '#TITLE=Blank Units Row',
      '',
      'Name\tRAJ2000\tplx',
      '\t\t',
      '---\t---\t---',
      'G001.00+00.00\t17 48 00.00\t0.150',
      'G002.00+00.00\t17 50 00.00\t0.200',
    ].join('\n');

    expect(parseVizierAsuTsv(tsvWithTabOnlyUnits)).toEqual([
      { Name: 'G001.00+00.00', RAJ2000: '17 48 00.00', plx: '0.150' },
      { Name: 'G002.00+00.00', RAJ2000: '17 50 00.00', plx: '0.200' },
    ]);

    const tsvWithEmptyUnits = [
      'Name\tRAJ2000\tplx',
      '',
      '---\t---\t---',
      'G003.00+00.00\t17 52 00.00\t0.250',
    ].join('\n');

    expect(parseVizierAsuTsv(tsvWithEmptyUnits)).toEqual([
      { Name: 'G003.00+00.00', RAJ2000: '17 52 00.00', plx: '0.250' },
    ]);

    const tsvWithoutUnitsRow = [
      'Name\tRAJ2000\tplx',
      '---\t---\t---',
      'G004.00+00.00\t17 54 00.00\t0.300',
    ].join('\n');

    expect(parseVizierAsuTsv(tsvWithoutUnitsRow)).toEqual([
      { Name: 'G004.00+00.00', RAJ2000: '17 54 00.00', plx: '0.300' },
    ]);
  });
});

describe('sexagesimal coordinate parsers', () => {
  it('parses sexagesimal hours in space- and colon-delimited formats', () => {
    expect(parseSexagesimalHours('00 00 00.0')).toBe(0);
    expect(parseSexagesimalHours('17:45:40.04')).toBeCloseTo(17 + 45 / 60 + 40.04 / 3600, 8);
    expect(parseSexagesimalHours(' 12 30 00 ')).toBeCloseTo(12.5, 8);
  });

  it('rejects invalid or out-of-range sexagesimal hours', () => {
    expect(parseSexagesimalHours('')).toBeNull();
    expect(parseSexagesimalHours('-01 00 00')).toBeNull();
    expect(parseSexagesimalHours('24 00 00')).toBeNull();
    expect(parseSexagesimalHours('12 60 00')).toBeNull();
    expect(parseSexagesimalHours('12 00 60')).toBeNull();
    expect(parseSexagesimalHours('12 ab 00')).toBeNull();
  });

  it('parses sexagesimal degrees including negative zero-degree values', () => {
    expect(parseSexagesimalDegrees('+29 00 28.1')).toBeCloseTo(29 + 28.1 / 3600, 8);
    expect(parseSexagesimalDegrees('-29:00:28.1')).toBeCloseTo(-(29 + 28.1 / 3600), 8);
    expect(parseSexagesimalDegrees('-00 15 30')).toBeCloseTo(-(15 / 60 + 30 / 3600), 8);
    expect(parseSexagesimalDegrees('-00:00:00')).toBe(0);
    expect(Object.is(parseSexagesimalDegrees('-00:00:00'), 0)).toBe(true);
  });

  it('rejects invalid or out-of-range sexagesimal degrees', () => {
    expect(parseSexagesimalDegrees('')).toBeNull();
    expect(parseSexagesimalDegrees('+91 00 00')).toBeNull();
    expect(parseSexagesimalDegrees('-90 01 00')).toBeNull();
    expect(parseSexagesimalDegrees('+12 60 00')).toBeNull();
    expect(parseSexagesimalDegrees('-12 00 60')).toBeNull();
  });
});

describe('galacticSphericalToCartesianKpc', () => {
  it('maps cardinal Galactic directions to Heliocentric Galactic Cartesian kpc', () => {
    const [cx, cy, cz] = galacticSphericalToCartesianKpc(0, 0, 8.18);
    expect(cx).toBeCloseTo(8.18, 6);
    expect(cy).toBeCloseTo(0, 6);
    expect(cz).toBeCloseTo(0, 6);

    const [rx, ry, rz] = galacticSphericalToCartesianKpc(90, 0, 5);
    expect(rx).toBeCloseTo(0, 6);
    expect(ry).toBeCloseTo(5, 6);
    expect(rz).toBeCloseTo(0, 6);

    const [nx, ny, nz] = galacticSphericalToCartesianKpc(0, 90, 3);
    expect(nx).toBeCloseTo(0, 6);
    expect(ny).toBeCloseTo(0, 6);
    expect(nz).toBeCloseTo(3, 6);
  });
});

describe('parseReid2019MasersTsv', () => {
  it('transforms valid parallax masers into Heliocentric Galactic kpc and filters invalid rows', () => {
    // Sgr A* direction: RA ~ 17h 45m 40.04s, Dec ~ -29d 00m 28.1s, plx = 0.1222 mas (~8.18 kpc)
    const tsv = [
      '# Reid 2019 synthetic fixture',
      'Name\tOName\tRAJ2000\tDEJ2000\tplx\tArm',
      ' \t \th:m:s\td:m:s\tmas\t ',
      '---\t---\t---\t---\t---\t---',
      'G000.00-00.00\tSgr A* tracer\t17 45 40.04\t-29 00 28.1\t0.1222\tGalacticCenter',
      'G010.00+00.00\t\t18 07 49.00\t-20 17 00.0\t-0.050\tSct',
      'G020.00+00.00\tTooFar\t18 27 30.00\t-11 30 00.0\t0.020\tOut',
      'G030.00+00.00\tZeroPlx\t18 46 00.00\t-02 35 00.0\t0.000\tSag',
      'G133.94+01.06\tW3OH\t02 27 03.82\t+61 52 25.2\t0.512\tPer',
    ].join('\n');

    const records = parseReid2019MasersTsv(tsv);
    expect(records).toHaveLength(2);

    const sgr = records[0];
    expect(sgr).toBeDefined();
    expect(sgr?.name).toBe('Sgr A* tracer');
    expect(sgr?.arm).toBe('GalacticCenter');
    expect(sgr?.distKpc).toBeCloseTo(1 / 0.1222, 5);
    expect(sgr?.xKpc).toBeGreaterThan(8.0);
    expect(Math.abs(sgr?.yKpc ?? 99)).toBeLessThan(0.2);
    expect(Math.abs(sgr?.zKpc ?? 99)).toBeLessThan(0.2);
    expect(sgr?.weight).toBeGreaterThan(0);
    expect(sgr?.weight).toBeLessThanOrEqual(1);

    const w3oh = records[1];
    expect(w3oh?.name).toBe('W3OH');
    expect(w3oh?.arm).toBe('Per');
    expect(w3oh?.distKpc).toBeCloseTo(1 / 0.512, 5);
    expect(w3oh?.xKpc).toBeLessThan(0);
    expect(w3oh?.yKpc).toBeGreaterThan(0);
  });
});

describe('parseMivilleDeschenes2017CoTsv', () => {
  it('selects near vs far kinematic distances via INF, converts pc to kpc, and weights by mass', () => {
    const tsv = [
      'Cloud\tGLON\tGLAT\tWCO\tINF\tDnear\tDfar\tRnear\tRfar\tMnear\tMfar',
      ' \tdeg\tdeg\tK.km/s\t \tkpc\tkpc\tpc\tpc\tsolMass\tsolMass',
      '---\t---\t---\t---\t---\t---\t---\t---\t---\t---\t---',
      '101\t0.0\t0.0\t12.5\t0\t2.5\t14.0\t45\t210\t1.0e5\t3.2e6',
      '102\t90.0\t0.0\t25.0\t1\t1.2\t6.0\t10\t150\t2.0e3\t5.0e6',
      '103\t180.0\t0.0\t5.0\t0\t0.5\t10.0\t2\t50\t100\t1.0e4',
      '104\t45.0\t0.0\t8.0\t1\t2.0\t35.0\t20\t100\t1.0e4\t1.0e6',
      '105\t45.0\t0.0\t8.0\t0\t-1.0\t8.0\t20\t100\t1.0e4\t1.0e6',
    ].join('\n');

    const clouds = parseMivilleDeschenes2017CoTsv(tsv);
    expect(clouds).toHaveLength(3);

    const nearCloud = clouds[0];
    expect(nearCloud?.distKpc).toBeCloseTo(2.5, 6);
    expect(nearCloud?.xKpc).toBeCloseTo(2.5, 6);
    expect(nearCloud?.yKpc).toBeCloseTo(0, 6);
    expect(nearCloud?.radiusKpc).toBeCloseTo(0.045, 6);
    expect(nearCloud?.massSolar).toBeCloseTo(1e5, 6);

    const farCloud = clouds[1];
    expect(farCloud?.distKpc).toBeCloseTo(6.0, 6);
    expect(farCloud?.xKpc).toBeCloseTo(0, 6);
    expect(farCloud?.yKpc).toBeCloseTo(6.0, 6);
    expect(farCloud?.radiusKpc).toBeCloseTo(0.15, 6);
    expect(farCloud?.massSolar).toBeCloseTo(5e6, 6);
    expect(farCloud?.weight).toBeGreaterThan(nearCloud?.weight ?? 0);
    expect(farCloud?.weight).toBeLessThanOrEqual(1);

    const tinyCloud = clouds[2];
    expect(tinyCloud?.radiusKpc).toBe(0.015);
    expect(tinyCloud?.weight).toBeGreaterThan(0);
  });

  it('falls back to WCO weighting when cloud mass is missing or zero', () => {
    const tsv = [
      'Cloud\tGLON\tGLAT\tWCO\tINF\tDnear\tDfar\tRnear\tRfar\tMnear\tMfar',
      ' \tdeg\tdeg\tK.km/s\t \tkpc\tkpc\tpc\tpc\tsolMass\tsolMass',
      '---\t---\t---\t---\t---\t---\t---\t---\t---\t---\t---',
      '201\t30.0\t0.0\t40.0\t0\t4.0\t10.0\t\t\t\t',
      '202\t35.0\t0.0\t\t0\t4.0\t10.0\t20\t\t0\t',
    ].join('\n');

    const clouds = parseMivilleDeschenes2017CoTsv(tsv);
    expect(clouds).toHaveLength(2);
    expect(clouds[0]?.massSolar).toBe(0);
    expect(clouds[0]?.radiusKpc).toBe(0.015);
    expect(clouds[0]?.weight).toBeGreaterThan(clouds[1]?.weight ?? 0);
    expect(clouds[1]?.weight).toBe(0.1);
  });
});

describe('parseAnderson2014WiseHiiTsv', () => {
  it('computes physical radius from angular arcsec, assigns classification weights, and skips invalid Dist', () => {
    const tsv = [
      'WISE\tCl\tGLON\tGLAT\tRad\tDist\tName',
      ' \t \tdeg\tdeg\tarcsec\tkpc\t ',
      '---\t---\t---\t---\t---\t---\t---',
      'G010.16-00.35\tK\t10.16\t-0.35\t1800\t3.5\tW31',
      'G049.49-00.39\tG\t49.49\t-0.39\t\t5.4\tW51',
      'G111.54+00.78\tC\t111.54\t0.78\t600\t2.6\tNGC 7538',
      'G200.00+00.00\tQ\t200.00\t0.00\t120\t1.5\t',
      'G205.00+00.00\tX\t205.00\t0.00\t120000\t10.0\tUnclassified',
      'G210.00+00.00\tK\t210.00\t0.00\t300\t\tMissingDist',
      'G220.00+00.00\tK\t220.00\t0.00\t300\t45.0\tTooFarDist',
    ].join('\n');

    const regions = parseAnderson2014WiseHiiTsv(tsv);
    expect(regions).toHaveLength(5);

    const expectedRadiusW31 = (3.5 * 1800 * Math.PI) / (180 * 3600);
    expect(regions[0]?.name).toBe('W31');
    expect(regions[0]?.classification).toBe('K');
    expect(regions[0]?.weight).toBe(1.0);
    expect(regions[0]?.radiusKpc).toBeCloseTo(expectedRadiusW31, 6);

    expect(regions[1]?.classification).toBe('G');
    expect(regions[1]?.weight).toBe(0.85);
    expect(regions[1]?.radiusKpc).toBe(0.04);

    expect(regions[2]?.classification).toBe('C');
    expect(regions[2]?.weight).toBe(0.6);

    expect(regions[3]?.classification).toBe('Q');
    expect(regions[3]?.name).toBe('G200.00+00.00');
    expect(regions[3]?.weight).toBe(0.45);
    expect(regions[3]?.radiusKpc).toBe(0.015);

    expect(regions[4]?.classification).toBe('X');
    expect(regions[4]?.weight).toBe(0.5);
    expect(regions[4]?.radiusKpc).toBe(0.4);
  });
});

describe('loadEmpiricalGalaxyCatalogs', () => {
  it('uses the exact filenames configured in scripts/sources.config.ts', () => {
    expect(EMPIRICAL_GALAXY_CATALOG_FILENAMES.masers).toBe('reid_2019_masers.tsv');
    expect(EMPIRICAL_GALAXY_CATALOG_FILENAMES.molecularClouds).toBe('miville_deschenes_2017_co.tsv');
    expect(EMPIRICAL_GALAXY_CATALOG_FILENAMES.hiiRegions).toBe('anderson_2014_wise_hii.tsv');
  });

  it('returns empty arrays immediately for empty or whitespace rawDir without touching process.cwd()', () => {
    const existsSpy = vi.spyOn(fs, 'existsSync');
    const statSpy = vi.spyOn(fs, 'statSync');
    try {
      expect(loadEmpiricalGalaxyCatalogs('')).toEqual({
        masers: [],
        molecularClouds: [],
        hiiRegions: [],
        availableSources: [],
      });
      expect(loadEmpiricalGalaxyCatalogs('   ')).toEqual({
        masers: [],
        molecularClouds: [],
        hiiRegions: [],
        availableSources: [],
      });
      expect(existsSpy).not.toHaveBeenCalled();
      expect(statSpy).not.toHaveBeenCalled();
    } finally {
      existsSpy.mockRestore();
      statSpy.mockRestore();
    }
  });

  it('loads all available catalogues from a directory and tolerates missing files or directories', () => {
    const missing = loadEmpiricalGalaxyCatalogs(path.join(os.tmpdir(), 'starmap-nonexistent-empirical-dir'));
    expect(missing).toEqual({
      masers: [],
      molecularClouds: [],
      hiiRegions: [],
      availableSources: [],
    });

    const emptyDir = createTempDir();
    expect(loadEmpiricalGalaxyCatalogs(emptyDir)).toEqual({
      masers: [],
      molecularClouds: [],
      hiiRegions: [],
      availableSources: [],
    });

    const populatedDir = createTempDir();
    fs.writeFileSync(
      path.join(populatedDir, EMPIRICAL_GALAXY_CATALOG_FILENAMES.masers),
      [
        'Name\tOName\tRAJ2000\tDEJ2000\tplx\tArm',
        ' \t \th:m:s\td:m:s\tmas\t ',
        '---\t---\t---\t---\t---\t---',
        'G000.67-00.03\tSgr B2\t17 47 20.00\t-28 23 04.0\t0.129\tGalacticCenter',
      ].join('\n'),
      'utf8',
    );
    fs.writeFileSync(
      path.join(populatedDir, EMPIRICAL_GALAXY_CATALOG_FILENAMES.molecularClouds),
      [
        'Cloud\tGLON\tGLAT\tWCO\tINF\tDnear\tDfar\tRnear\tRfar\tMnear\tMfar',
        ' \tdeg\tdeg\tK.km/s\t \tkpc\tkpc\tpc\tpc\tsolMass\tsolMass',
        '---\t---\t---\t---\t---\t---\t---\t---\t---\t---\t---',
        '1\t10.0\t0.0\t10.0\t0\t3.0\t12.0\t40\t120\t5.0e4\t8.0e5',
      ].join('\n'),
      'utf8',
    );
    fs.writeFileSync(
      path.join(populatedDir, EMPIRICAL_GALAXY_CATALOG_FILENAMES.hiiRegions),
      [
        'WISE\tCl\tGLON\tGLAT\tRad\tDist\tName',
        ' \t \tdeg\tdeg\tarcsec\tkpc\t ',
        '---\t---\t---\t---\t---\t---\t---',
        'G049.49-00.39\tK\t49.49\t-0.39\t900\t5.4\tW51',
      ].join('\n'),
      'utf8',
    );

    const loaded = loadEmpiricalGalaxyCatalogs(populatedDir);
    expect(loaded.masers).toHaveLength(1);
    expect(loaded.molecularClouds).toHaveLength(1);
    expect(loaded.hiiRegions).toHaveLength(1);
    expect(loaded.availableSources).toEqual([
      'galactic-reid-2019-masers',
      'galactic-miville-deschenes-2017-co',
      'galactic-anderson-2014-wise-hii',
    ]);
  });
});

describe('parseChen2020MolecularCloudsTsv', () => {
  it('parses valid Gaia DR2 3D molecular clouds, clamps radiusPc, rounds coordinates, and filters invalid rows', () => {
    const tsv = [
      '#TITLE=Chen et al. 2020 table1',
      'ID\tGLON\tGLAT\tr\td0',
      ' \tdeg\tdeg\tpc\tpc',
      '---\t---\t---\t---\t---',
      '1\t0.0\t0.0\t12.345\t400',
      '2\t90.0\t0.0\t0.5\t300.12',
      '3\t180.0\t0.0\t120.0\t5000',
      '4\t45.0\t0.0\t10.0\t5001',
      '5\t45.0\t0.0\t10.0\t0',
      '6\t45.0\t0.0\t-2.0\t200',
      '7\t45.0\t0.0\t0\t200',
      '8\t\t0.0\t10.0\t200',
    ].join('\n');

    const clouds: readonly EmpiricalNearbyCloudRecord[] = parseChen2020MolecularCloudsTsv(tsv);
    expect(clouds).toHaveLength(3);

    expect(clouds[0]).toEqual({
      id: 'chen-2020-cloud-1',
      slug: 'chen-2020-cloud-1',
      name: 'Molecular Cloud C1',
      positionPc: [400, 0, 0],
      distPc: 400,
      radiusPc: 12.35,
      semiAxesPc: [12.35, 12.35, 12.35],
      yawDeg: 0,
      source: 'chen-2020',
    });

    expect(clouds[1]).toEqual({
      id: 'chen-2020-cloud-2',
      slug: 'chen-2020-cloud-2',
      name: 'Molecular Cloud C2',
      positionPc: [0, 300.12, 0],
      distPc: 300.12,
      radiusPc: 1.5,
      semiAxesPc: [1.5, 1.5, 1.5],
      yawDeg: 0,
      source: 'chen-2020',
    });

    expect(clouds[2]).toEqual({
      id: 'chen-2020-cloud-3',
      slug: 'chen-2020-cloud-3',
      name: 'Molecular Cloud C3',
      positionPc: [-5000, 0, 0],
      distPc: 5000,
      radiusPc: 80,
      semiAxesPc: [80, 80, 80],
      yawDeg: 0,
      source: 'chen-2020',
    });
  });

  it('normalises negative zero in rounded coordinates and skips empty IDs', () => {
    const tsv = [
      'ID\tGLON\tGLAT\tr\td0',
      '---\t---\t---\t---\t---',
      '9\t180.0\t-0.0001\t10.0\t100',
      '\t0.0\t0.0\t10.0\t100',
    ].join('\n');

    const clouds = parseChen2020MolecularCloudsTsv(tsv);
    expect(clouds).toHaveLength(1);
    expect(Object.is(clouds[0]?.positionPc[2], 0)).toBe(true);
    expect(Object.is(clouds[0]?.positionPc[1], 0)).toBe(true);
  });
});

describe('parseZucker2020HandbookCloudsTsv', () => {
  it('groups sightlines by cloud name, computes centroid/distPc/radiusPc, and normalises names and slugs', () => {
    const tsv = [
      '#TITLE=Zucker et al. 2020 handbook',
      'Name\tGLON\tGLAT\td50',
      ' \tdeg\tdeg\tpc',
      '---\t---\t---\t---',
      'Orion_A\t0.0\t0.0\t400',
      'Orion_A\t0.0\t0.0\t440',
      'Taurus\t90.0\t0.0\t140',
      'Cygnus_X\t0.0\t0.0\t100',
      'Cygnus_X\t0.0\t0.0\t300',
      'Tiny_Pair\t0.0\t0.0\t100',
      'Tiny_Pair\t0.0\t0.0\t102',
      'Too_Far\t0.0\t0.0\t5001',
      'Zero_Dist\t0.0\t0.0\t0',
      '\t0.0\t0.0\t200',
    ].join('\n');

    const clouds: readonly EmpiricalNearbyCloudRecord[] = parseZucker2020HandbookCloudsTsv(tsv);
    expect(clouds).toHaveLength(4);

    // Orion_A: centroid at [420, 0, 0], maxDistFromCentroid = 20, radius = 20 * 0.75 = 15
    expect(clouds[0]).toEqual({
      id: 'zucker-2020-orion-a',
      slug: 'zucker-2020-orion-a',
      name: 'Orion A',
      positionPc: [420, 0, 0],
      distPc: 420,
      radiusPc: 15,
      semiAxesPc: [15, 15, 15],
      yawDeg: 0,
      source: 'zucker-2020',
    });

    // Taurus: single sightline -> default radiusPc = 12
    expect(clouds[1]).toEqual({
      id: 'zucker-2020-taurus',
      slug: 'zucker-2020-taurus',
      name: 'Taurus',
      positionPc: [0, 140, 0],
      distPc: 140,
      radiusPc: 12,
      semiAxesPc: [12, 12, 12],
      yawDeg: 0,
      source: 'zucker-2020',
    });

    // Cygnus_X: centroid at [200, 0, 0], maxDist = 100 -> 75 clamped to 45
    expect(clouds[2]).toEqual({
      id: 'zucker-2020-cygnus-x',
      slug: 'zucker-2020-cygnus-x',
      name: 'Cygnus X',
      positionPc: [200, 0, 0],
      distPc: 200,
      radiusPc: 45,
      semiAxesPc: [45, 45, 45],
      yawDeg: 0,
      source: 'zucker-2020',
    });

    // Tiny_Pair: centroid at [101, 0, 0], maxDist = 1 -> 0.75 clamped to 6
    expect(clouds[3]).toEqual({
      id: 'zucker-2020-tiny-pair',
      slug: 'zucker-2020-tiny-pair',
      name: 'Tiny Pair',
      positionPc: [101, 0, 0],
      distPc: 101,
      radiusPc: 6,
      semiAxesPc: [6, 6, 6],
      yawDeg: 0,
      source: 'zucker-2020',
    });
  });
});

describe('loadEmpiricalNearbyClouds', () => {
  it('returns empty arrays immediately for empty or whitespace rawDir without touching filesystem', () => {
    const existsSpy = vi.spyOn(fs, 'existsSync');
    const statSpy = vi.spyOn(fs, 'statSync');
    try {
      expect(loadEmpiricalNearbyClouds('')).toEqual({
        zuckerClouds: [],
        chenClouds: [],
      });
      expect(loadEmpiricalNearbyClouds('   ')).toEqual({
        zuckerClouds: [],
        chenClouds: [],
      });
      expect(existsSpy).not.toHaveBeenCalled();
      expect(statSpy).not.toHaveBeenCalled();
    } finally {
      existsSpy.mockRestore();
      statSpy.mockRestore();
    }
  });

  it('loads available nearby cloud catalogues from rawDir and tolerates missing files', () => {
    const emptyDir = createTempDir();
    expect(loadEmpiricalNearbyClouds(emptyDir)).toEqual({
      zuckerClouds: [],
      chenClouds: [],
    });

    const populatedDir = createTempDir();
    fs.writeFileSync(
      path.join(populatedDir, 'zucker_2020_handbook_clouds.tsv'),
      [
        'Name\tGLON\tGLAT\td50',
        ' \tdeg\tdeg\tpc',
        '---\t---\t---\t---',
        'Perseus\t160.0\t-20.0\t294',
      ].join('\n'),
      'utf8',
    );
    fs.writeFileSync(
      path.join(populatedDir, 'chen_2020_molecular_clouds.tsv'),
      [
        'ID\tGLON\tGLAT\tr\td0',
        ' \tdeg\tdeg\tpc\tpc',
        '---\t---\t---\t---\t---',
        '12\t120.0\t5.0\t8.5\t450',
      ].join('\n'),
      'utf8',
    );

    const loaded = loadEmpiricalNearbyClouds(populatedDir);
    expect(loaded.zuckerClouds).toHaveLength(1);
    expect(loaded.zuckerClouds[0]?.slug).toBe('zucker-2020-perseus');
    expect(loaded.chenClouds).toHaveLength(1);
    expect(loaded.chenClouds[0]?.slug).toBe('chen-2020-cloud-12');
  });
});
