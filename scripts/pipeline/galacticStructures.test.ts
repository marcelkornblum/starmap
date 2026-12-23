import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { describe, it, expect, afterEach } from 'vitest';
import { equatorialToCartesian, equatorialToGalacticCartesian } from '../../src/utils/astroCoordinates';
import { loadAllGalacticStructures } from './galacticStructures';
import { FULL_GALACTIC_STRUCTURES } from './seedCatalogs';

describe('Galactic Structures & Distance Verification (AUD-044, AUD-051, DEC-R026)', () => {
  const tempDirs: string[] = [];

  afterEach(() => {
    for (const dir of tempDirs.splice(0)) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('produces real measured distances and populates reticleType without placeholder values', () => {
    const structures = loadAllGalacticStructures();
    expect(structures.length).toBeGreaterThan(0);
    for (const s of structures) {
      expect(s.dist).toBeGreaterThan(0);
      expect(s.reticleType).toBeDefined();
    }
    const bulkSnrPlaceholders = structures.filter((s) => s.id.startsWith('snr-') && s.dist === 1500);
    expect(bulkSnrPlaceholders.length).toBe(0);
    const bulkBarnardPlaceholders = structures.filter((s) => s.id.startsWith('barnard-') && s.dist === 300);
    expect(bulkBarnardPlaceholders.length).toBe(0);
  });

  it('ensures every entry in FULL_GALACTIC_STRUCTURES has Math.hypot(x, y, z) within 2% of dist', () => {
    expect(FULL_GALACTIC_STRUCTURES.length).toBe(45);
    for (const entry of FULL_GALACTIC_STRUCTURES) {
      const norm = Math.hypot(entry.x, entry.y, entry.z);
      const relDiff = Math.abs(norm - entry.dist) / entry.dist;
      expect(relDiff, `${entry.id}: norm=${norm}, dist=${entry.dist}`).toBeLessThanOrEqual(0.02);
    }
  });

  it('places Galactic landmarks in true Heliocentric Galactic J2000 coordinates', () => {
    const byId = new Map(FULL_GALACTIC_STRUCTURES.map((entry) => [entry.id, entry]));

    const sgrA = byId.get('sagittarius-a-star');
    expect(sgrA).toBeDefined();
    expect([sgrA?.x, sgrA?.y, sgrA?.z]).toEqual([8178, 0, 0]);
    expect(sgrA?.dist).toBe(8178);

    const localBubble = byId.get('local-bubble');
    expect(localBubble).toBeDefined();
    expect([localBubble?.x, localBubble?.y, localBubble?.z]).toEqual([20, 10, 20]);
    expect(localBubble?.dist).toBe(30);
    expect(localBubble?.radiusPc).toBe(165);
    expect(localBubble?.description).toContain('~300 pc');

    const antiCentreIds = [
      'orion-nebula',
      'taurus-molecular-cloud',
      'hyades',
      'pleiades',
      'crab-nebula',
      'crab-pulsar',
      'geminga',
      'alpha-persei-cluster',
      'praesepe',
    ];
    for (const id of antiCentreIds) {
      const entry = byId.get(id);
      expect(entry, `missing ${id}`).toBeDefined();
      expect(entry!.x, `${id} should be in -X (anti-centre)`).toBeLessThan(0);
    }

    const innerGalaxyIds = [
      'm4-globular',
      'ngc-6397',
      'lagoon-nebula',
      'eagle-nebula',
      'rho-ophiuchi-cloud',
      'pipe-nebula',
      'lupus-molecular-cloud',
      '47-tucanae',
      'omega-centauri',
      'm13-hercules',
    ];
    for (const id of innerGalaxyIds) {
      const entry = byId.get(id);
      expect(entry, `missing ${id}`).toBeDefined();
      expect(entry!.x, `${id} should be in +X (inner-Galaxy)`).toBeGreaterThan(0);
    }

    const coma = byId.get('coma-star-cluster');
    const uma = byId.get('ursa-major-moving-group');
    const psrJ0108 = byId.get('psr-j0108-1431');
    expect(coma?.z).toBeGreaterThan(0);
    expect(uma?.z).toBeGreaterThan(0);
    expect(psrJ0108?.z).toBeLessThan(0);
  });

  it('matches equatorialToGalacticCartesian within 2 pc for key catalogue entries', () => {
    const byId = new Map(FULL_GALACTIC_STRUCTURES.map((entry) => [entry.id, entry]));

    const expectedEntries: Array<{ id: string; raHours: number; decDeg: number; dist: number }> = [
      { id: 'pleiades', raHours: 56.601 / 15, decDeg: 24.114, dist: 135.5 },
      { id: 'taurus-molecular-cloud', raHours: 4.5, decDeg: 26.0, dist: 140 },
      { id: 'rho-ophiuchi-cloud', raHours: 16 + 28 / 60, decDeg: -24.5, dist: 138 },
      { id: 'orion-nebula', raHours: 5 + 35 / 60 + 16.48 / 3600, decDeg: -(5 + 23 / 60 + 22.8 / 3600), dist: 412 },
      { id: 'crab-nebula', raHours: 5 + 34 / 60 + 31.97 / 3600, decDeg: 22 + 52.1 / 3600, dist: 2000 },
    ];

    for (const spec of expectedEntries) {
      const entry = byId.get(spec.id);
      expect(entry, `missing ${spec.id}`).toBeDefined();
      const [gx, gy, gz] = equatorialToGalacticCartesian(spec.raHours, spec.decDeg, spec.dist);
      const sep = Math.hypot(entry!.x - gx, entry!.y - gy, entry!.z - gz);
      expect(sep, `${spec.id} separation from equatorialToGalacticCartesian`).toBeLessThanOrEqual(2);
    }
  });

  it('projects raw Cantat-Gaudin, Harris, ATNF, and OpenNGC rows through equatorialToGalacticCartesian', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'starmap-galactic-test-'));
    tempDirs.push(tmpDir);

    // 1. Cantat-Gaudin mock row (18+ whitespace-separated columns)
    const cgPath = path.join(tmpDir, 'cg.dat');
    const cgRaDeg = 83.818667;
    const cgDecDeg = -5.389667;
    const cgDist = 412;
    const cgTokens = [
      'Mock_CG_Cluster',
      cgRaDeg.toFixed(6),
      cgDecDeg.toFixed(6),
      '0', '0', '0', '120', '0', '0', '0', '0', '2.427', '0', '0', '7.5', '0', '0',
      cgDist.toFixed(1),
    ];
    fs.writeFileSync(cgPath, `${cgTokens.join(' ')}\n`, 'utf-8');

    // 2. Harris Globular mock row (fixed-width, gzipped)
    const harrisPath = path.join(tmpDir, 'harris.dat.gz');
    const harrisLine =
      ' NGC 9998  MockGlob    16 23 35.4 -26 31 32' +
      ' '.repeat(12) +
      '  1.90  0.00  0.00';
    fs.writeFileSync(harrisPath, zlib.gzipSync(`${harrisLine}\n`));

    const atnfPath = path.join(tmpDir, 'atnf.dat');
    const atnfLines = [
      'J0534+2209  0531+29    83.6332215000   82.8808541667  2.09e-05   22.0144613114   21.9817750000  1.67e-05     0       1.50    2.50    2.00 0 aa',
      'J2129-4753            322.4924344436  321.6900000000  3.75e-05  -47.8986509539  -48.1100000000  2.50e-05     0       0.00    0.00   12.72 0 aa',
    ];
    fs.writeFileSync(atnfPath, `${atnfLines.join('\n')}\n`, 'utf-8');

    // 4. OpenNGC mock row (semicolon-delimited CSV, 29+ columns)
    const openNgcPath = path.join(tmpDir, 'open_ngc.csv');
    const header = Array.from({ length: 29 }, (_, idx) => `col${idx}`).join(';');
    const rowCols = Array.from({ length: 29 }, () => '');
    rowCols[0] = 'NGC9997';
    rowCols[1] = 'OCl';
    rowCols[2] = '05:35:16.5';
    rowCols[3] = '-05:23:23';
    rowCols[15] = '2.5'; // distPc = 1000 / 2.5 = 400
    rowCols[28] = 'Mock NGC Cluster';
    fs.writeFileSync(openNgcPath, `${header}\n${rowCols.join(';')}\n`, 'utf-8');

    const loaded = loadAllGalacticStructures({
      cantatGaudinPath: cgPath,
      harrisGlobularsPath: harrisPath,
      atnfPulsarsPath: atnfPath,
      openNgcPath,
    });

    const assertGalacticProjection = (
      id: string,
      raHours: number,
      decDeg: number,
      dist: number,
    ) => {
      const record = loaded.find((item) => item.id === id);
      expect(record, `missing ${id}`).toBeDefined();
      const [gx, gy, gz] = equatorialToGalacticCartesian(raHours, decDeg, dist);
      const [ex, ey, ez] = equatorialToCartesian(raHours, decDeg, dist);
      expect(record!.x).toBeCloseTo(gx, 6);
      expect(record!.y).toBeCloseTo(gy, 6);
      expect(record!.z).toBeCloseTo(gz, 6);
      // Confirm it is NOT equatorial
      expect(Math.hypot(record!.x - ex, record!.y - ey, record!.z - ez)).toBeGreaterThan(10);
    };

    assertGalacticProjection('cluster-mock-cg-cluster', cgRaDeg / 15, cgDecDeg, cgDist);
    assertGalacticProjection(
      'globular-ngc-9998',
      16 + 23 / 60 + 35.4 / 3600,
      -(26 + 31 / 60 + 32 / 3600),
      1900,
    );
    assertGalacticProjection('pulsar-j0534-2209', 83.6332215 / 15, 22.0144613114, 2000);
    assertGalacticProjection('pulsar-j2129-4753', 322.4924344436 / 15, -47.8986509539, 12720);
    assertGalacticProjection(
      'ngc-ngc9997',
      5 + 35 / 60 + 16.5 / 3600,
      -(5 + 23 / 60 + 23 / 3600),
      400,
    );
  });

  it('parses VizieR ASU-TSV format for Cantat-Gaudin, Harris, and ATNF alongside OpenNGC', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'starmap-galactic-tsv-test-'));
    tempDirs.push(tmpDir);

    const cgRaDeg = 83.818667;
    const cgDecDeg = -5.389667;
    const cgDist = 412;
    const cgTsvPath = path.join(tmpDir, 'cantat_gaudin_clusters.dat');
    fs.writeFileSync(
      cgTsvPath,
      [
        '#',
        '#   VizieR Astronomical Server vizier.cfa.harvard.edu',
        '#Table\tJ_A+A_640_A1_table1:',
        'Cluster\tRA_ICRS\tDE_ICRS\tGLON\tGLAT\tr50\tN\tpmRA*\te_pmRA*\tpmDE\te_pmDE\tplx\te_plx\tFlag\tAgeNN\tAVNN\tDMNN\tDistPc',
        ' \tdeg\tdeg\tdeg\tdeg\tdeg\t \tmas/yr\tmas/yr\tmas/yr\tmas/yr\tmas\tmas\t \t[yr]\tmag\tmag\tpc',
        '---\t---\t---\t---\t---\t---\t---\t---\t---\t---\t---\t---\t---\t---\t---\t---\t---\t---',
        `Mock_CG_TSV\t${cgRaDeg.toFixed(6)}\t${cgDecDeg.toFixed(6)}\t209.0\t-19.3\t0.5\t95\t0\t0\t0\t0\t2.427\t0.1\tNN\t7.5\t0\t0\t${cgDist.toFixed(1)}`,
      ].join('\n'),
      'utf-8',
    );

    const harrisTsvPath = path.join(tmpDir, 'harris_globulars.dat.gz');
    fs.writeFileSync(
      harrisTsvPath,
      [
        '#   VizieR Astronomical Server vizier.cfa.harvard.edu',
        '#Table\tVII_195_catalog:',
        'ID\tName\tRAJ2000\tDEJ2000\tRsun\t_RA.icrs\t_DE.icrs',
        ' \t \t"h:m:s"\t"d:m:s"\tkpc\tdeg\tdeg',
        '---------\t-----------\t-----------\t---------\t-----\t--------\t--------',
        'NGC 9996\tMockGlobTSV\t16 23 35.4\t-26 31 32\t1.90\t245.8975\t-26.5256',
      ].join('\n'),
      'utf-8',
    );

    const atnfTsvPath = path.join(tmpDir, 'atnf_pulsars.dat');
    fs.writeFileSync(
      atnfTsvPath,
      [
        '#   VizieR Astronomical Server vizier.cfa.harvard.edu',
        '#Table\tVII_189_table1:',
        'PSR\tPSRB\tRAdeg\tDEdeg\tDist',
        ' \t \tdeg\tdeg\tkpc',
        '-----------\t---------\t---------\t---------\t-----',
        'J0534+2210\t0531+29\t83.6332215000\t22.0144613114\t2.00',
      ].join('\n'),
      'utf-8',
    );

    const loaded = loadAllGalacticStructures({
      cantatGaudinPath: cgTsvPath,
      harrisGlobularsPath: harrisTsvPath,
      atnfPulsarsPath: atnfTsvPath,
    });

    const cgRecord = loaded.find((item) => item.id === 'cluster-mock-cg-tsv');
    expect(cgRecord).toBeDefined();
    expect(cgRecord?.memberCount).toBe(95);
    const [cgX, cgY, cgZ] = equatorialToGalacticCartesian(cgRaDeg / 15, cgDecDeg, cgDist);
    expect(cgRecord?.x).toBeCloseTo(cgX, 6);
    expect(cgRecord?.y).toBeCloseTo(cgY, 6);
    expect(cgRecord?.z).toBeCloseTo(cgZ, 6);

    const harrisRecord = loaded.find((item) => item.id === 'globular-ngc-9996');
    expect(harrisRecord).toBeDefined();
    const [hX, hY, hZ] = equatorialToGalacticCartesian(
      16 + 23 / 60 + 35.4 / 3600,
      -(26 + 31 / 60 + 32 / 3600),
      1900,
    );
    expect(harrisRecord?.x).toBeCloseTo(hX, 6);
    expect(harrisRecord?.y).toBeCloseTo(hY, 6);
    expect(harrisRecord?.z).toBeCloseTo(hZ, 6);

    const atnfRecord = loaded.find((item) => item.id === 'pulsar-j0534-2210');
    expect(atnfRecord).toBeDefined();
    const [aX, aY, aZ] = equatorialToGalacticCartesian(83.6332215 / 15, 22.0144613114, 2000);
    expect(atnfRecord?.x).toBeCloseTo(aX, 6);
    expect(atnfRecord?.y).toBeCloseTo(aY, 6);
    expect(atnfRecord?.z).toBeCloseTo(aZ, 6);
  });

  it('derives physical radiusPc from Cantat-Gaudin r50, OpenNGC MajAx, and Harris tidal/half-light columns', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'starmap-galactic-radii-test-'));
    tempDirs.push(tmpDir);

    const degToRad = Math.PI / 180;
    const cgPath = path.join(tmpDir, 'cg_r50.dat');
    fs.writeFileSync(
      cgPath,
      [
        'Cluster\tRA_ICRS\tDE_ICRS\tr50\tN\tDistPc',
        ' \tdeg\tdeg\tdeg\t \tpc',
        '---\t---\t---\t---\t---\t---',
        'Mock_CG_Radius\t83.818667\t-5.389667\t0.5\t95\t412',
      ].join('\n'),
      'utf-8',
    );

    const harrisPath = path.join(tmpDir, 'harris_radii.dat.gz');
    fs.writeFileSync(
      harrisPath,
      [
        'ID\tName\tRAJ2000\tDEJ2000\tRsun\tc\trc\trh',
        ' \t \t"h:m:s"\t"d:m:s"\tkpc\t \tarcmin\tarcmin',
        '---\t---\t---\t---\t---\t---\t---\t---',
        'NGC 9991\tTidalGlob\t16 23 35.4\t-26 31 32\t4.0\t2.0\t0.3\t2.0',
        'NGC 9992\tHalfLightGlob\t16 25 35.4\t-26 31 32\t5.0\t\t\t1.5',
      ].join('\n'),
      'utf-8',
    );

    const openNgcPath = path.join(tmpDir, 'open_ngc_majax.csv');
    const ngcHeaders = Array.from({ length: 29 }, (_, idx) => `col${idx}`);
    ngcHeaders[0] = 'Name';
    ngcHeaders[1] = 'Type';
    ngcHeaders[2] = 'RA';
    ngcHeaders[3] = 'Dec';
    ngcHeaders[5] = 'MajAx';
    ngcHeaders[15] = 'Pax';
    ngcHeaders[28] = 'Common names';
    const ngcRow = Array.from({ length: 29 }, () => '');
    ngcRow[0] = 'NGC9993';
    ngcRow[1] = 'OCl';
    ngcRow[2] = '05:35:16.5';
    ngcRow[3] = '-05:23:23';
    ngcRow[5] = '30.0';
    ngcRow[15] = '2.5'; // distPc = 400
    ngcRow[28] = 'Mock NGC Sized';
    fs.writeFileSync(openNgcPath, `${ngcHeaders.join(';')}\n${ngcRow.join(';')}\n`, 'utf-8');

    const loaded = loadAllGalacticStructures({
      cantatGaudinPath: cgPath,
      harrisGlobularsPath: harrisPath,
      openNgcPath,
    });

    const cg = loaded.find((item) => item.id === 'cluster-mock-cg-radius');
    expect(cg?.radiusPc).toBeCloseTo(412 * Math.tan(0.5 * degToRad), 4);

    const harrisTidal = loaded.find((item) => item.id === 'globular-ngc-9991');
    expect(harrisTidal?.radiusPc).toBeCloseTo(4000 * Math.tan(((0.3 * 100) / 60) * degToRad), 3);

    const harrisHalfLight = loaded.find((item) => item.id === 'globular-ngc-9992');
    expect(harrisHalfLight?.radiusPc).toBeCloseTo(5000 * Math.tan((1.5 / 60) * degToRad), 3);

    const ngc = loaded.find((item) => item.id === 'ngc-ngc9993');
    expect(ngc?.radiusPc).toBeCloseTo(400 * Math.tan((30.0 / 120) * degToRad), 4);
  });
});
