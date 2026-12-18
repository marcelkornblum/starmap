import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { afterEach, describe, expect, it } from 'vitest';
import { EQUATORIAL_TO_GALACTIC_MATRIX } from '../../src/utils/astroCoordinates';
import { angToPixNest, galacticLbToHealpixNest, healpixNestToGalacticLb, nsideToNpix } from './healpix';
import {
  isInsideONeillLocalBubble,
  loadAnderson2014WiseHii,
  loadCahlon2023Clouds,
  loadChen2020Clouds,
  loadGaiaDr3StarGrid,
  loadKonietzka2024RadcliffeWave,
  loadMiville2017CoClouds,
  loadONeill2024LocalBubble,
  loadRedfield2008Clic,
  loadReid2019Masers,
  loadVergelyLallement2022,
  loadZucker2020Handbook,
  sampleGaiaStarGridDensity,
  sampleVergelyLallementAtPc,
  withEdenhoferHealpixSampler,
} from './galaxyEmpiricalLoaders';

function padCard(card: string): string {
  return card.padEnd(80, ' ').slice(0, 80);
}

function buildFitsHeader(cards: string[]): Buffer {
  const joined = [...cards, 'END'].map(padCard).join('');
  const len = Math.ceil(joined.length / 2880) * 2880;
  const buf = Buffer.alloc(len, 0x20);
  buf.write(joined, 0, 'ascii');
  return buf;
}

function padFitsData(data: Buffer): Buffer {
  if (data.length === 0) return Buffer.alloc(0);
  const rem = data.length % 2880;
  return rem === 0 ? data : Buffer.concat([data, Buffer.alloc(2880 - rem, 0)]);
}

function buildTarGz(files: Array<{ name: string; content: string }>): Buffer {
  const chunks: Buffer[] = [];
  for (const file of files) {
    const data = Buffer.from(file.content, 'utf8');
    const header = Buffer.alloc(512, 0);
    header.write(file.name, 0, Math.min(100, file.name.length), 'utf8');
    header.write('0000644\0', 100, 8, 'ascii');
    header.write('0000000\0', 108, 8, 'ascii');
    header.write('0000000\0', 116, 8, 'ascii');
    header.write(data.length.toString(8).padStart(11, '0') + '\0', 124, 12, 'ascii');
    header.write('00000000000\0', 136, 12, 'ascii');
    header.fill(0x20, 148, 156);
    header.write('0', 156, 1, 'ascii');
    header.write('ustar\0', 257, 6, 'ascii');
    header.write('00', 263, 2, 'ascii');
    let sum = 0;
    for (let i = 0; i < 512; i++) sum += header[i]!;
    header.write(sum.toString(8).padStart(6, '0') + '\0 ', 148, 8, 'ascii');
    chunks.push(header);
    const padLen = Math.ceil(data.length / 512) * 512 - data.length;
    chunks.push(data);
    if (padLen > 0) chunks.push(Buffer.alloc(padLen, 0));
  }
  chunks.push(Buffer.alloc(1024, 0));
  return zlib.gzipSync(Buffer.concat(chunks));
}

function writeAsciiFixed(buf: Buffer, offset: number, value: string, width: number): void {
  const padded = value.padEnd(width, ' ').slice(0, width);
  buf.write(padded, offset, 'ascii');
}

function galacticLbToIcrsHpx5(lDeg: number, bDeg: number): number {
  const rad = Math.PI / 180;
  const lRad = lDeg * rad;
  const bRad = bDeg * rad;
  const gx = Math.cos(bRad) * Math.cos(lRad);
  const gy = Math.cos(bRad) * Math.sin(lRad);
  const gz = Math.sin(bRad);
  const m = EQUATORIAL_TO_GALACTIC_MATRIX;
  const ex = m[0][0] * gx + m[1][0] * gy + m[2][0] * gz;
  const ey = m[0][1] * gx + m[1][1] * gy + m[2][1] * gz;
  const ez = m[0][2] * gx + m[1][2] * gy + m[2][2] * gz;
  const theta = Math.acos(Math.min(1, Math.max(-1, ez)));
  const phi = Math.atan2(ey, ex);
  return angToPixNest(32, theta, phi);
}

describe('galaxyEmpiricalLoaders', () => {
  const tempDirs: string[] = [];

  function makeTempDir(): string {
    const dir = fs.mkdtempSync(path.join('/tmp', 'starmap-test-loaders-'));
    tempDirs.push(dir);
    return dir;
  }

  afterEach(() => {
    for (const dir of tempDirs) {
      if (fs.existsSync(dir)) {
        fs.rmSync(dir, { recursive: true, force: true });
      }
    }
    tempDirs.length = 0;
  });

  it('hard-fails loudly on missing, empty, or invalid source files across all loaders', () => {
    const dir = makeTempDir();
    const missing = path.join(dir, 'does-not-exist.dat');
    const empty = path.join(dir, 'empty.tsv');
    fs.writeFileSync(empty, '');

    expect(() => withEdenhoferHealpixSampler(missing, () => null)).toThrow();
    expect(() => loadVergelyLallement2022(missing)).toThrow();
    expect(() => loadONeill2024LocalBubble(missing)).toThrow();
    expect(() => loadCahlon2023Clouds(missing, missing)).toThrow();
    expect(() => loadKonietzka2024RadcliffeWave(missing, missing)).toThrow();
    expect(() => loadZucker2020Handbook(missing)).toThrow();
    expect(() => loadRedfield2008Clic(missing)).toThrow();
    expect(() => loadGaiaDr3StarGrid(empty)).toThrow();
    expect(() => loadReid2019Masers(empty)).toThrow();
    expect(() => loadMiville2017CoClouds(empty)).toThrow();
    expect(() => loadAnderson2014WiseHii(empty)).toThrow();
    expect(() => loadChen2020Clouds(empty)).toThrow();
  });

  it('streams Edenhofer 2024 HEALPix FITS via FD slabs (< 32 MiB RAM, single sequential pass)', () => {
    const dir = makeTempDir();
    const nside = 4;
    const npix = nsideToNpix(nside); // 192
    const nShells = 4;
    const centersPc = [100, 200, 300, 400];
    const boundariesPc = [50, 150, 250, 350, 450];

    const emptyPrimary = buildFitsHeader([
      'SIMPLE  =                    T',
      'BITPIX  =                    8',
      'NAXIS   =                    0',
    ]);
    const meanHeader = buildFitsHeader([
      "XTENSION= 'IMAGE   '",
      'BITPIX  =                  -32',
      'NAXIS   =                    2',
      `NAXIS1  =                 ${npix}`,
      `NAXIS2  =                   ${nShells}`,
      'PCOUNT  =                    0',
      'GCOUNT  =                    1',
      "EXTNAME = 'MEAN    '",
      "ORDERING= 'NEST    '",
    ]);
    const meanBuf = Buffer.alloc(npix * nShells * 4);
    for (let s = 0; s < nShells; s++) {
      for (let p = 0; p < npix; p++) {
        // Density rises linearly with shell index and differs by pixel
        const val = (s + 1) * 0.002 + p * 1e-5;
        meanBuf.writeFloatBE(val, (s * npix + p) * 4);
      }
    }

    const binHeader = buildFitsHeader([
      "XTENSION= 'BINTABLE'",
      'BITPIX  =                    8',
      'NAXIS   =                    2',
      'NAXIS1  =                    8',
      `NAXIS2  =                   ${nShells}`,
      'PCOUNT  =                    0',
      'GCOUNT  =                    1',
      'TFIELDS =                    2',
      "TTYPE1  = 'radial pixel centers'",
      "TFORM1  = 'E       '",
      "TUNIT1  = 'pc      '",
      "TTYPE2  = 'radial pixel boundaries'",
      "TFORM2  = 'E       '",
    ]);
    const binBuf = Buffer.alloc(nShells * 8);
    for (let s = 0; s < nShells; s++) {
      binBuf.writeFloatBE(centersPc[s]!, s * 8);
      binBuf.writeFloatBE(boundariesPc[s]!, s * 8 + 4);
    }

    const fitsPath = path.join(dir, 'edenhofer.fits');
    fs.writeFileSync(
      fitsPath,
      Buffer.concat([
        emptyPrimary,
        meanHeader,
        padFitsData(meanBuf),
        binHeader,
        padFitsData(binBuf),
      ]),
    );

    const targetDirPix = galacticLbToHealpixNest(nside, 45, 10);
    const { lDeg, bDeg } = healpixNestToGalacticLb(nside, targetDirPix);
    const rad = Math.PI / 180;
    const ux = Math.cos(bDeg * rad) * Math.cos(lDeg * rad);
    const uy = Math.cos(bDeg * rad) * Math.sin(lDeg * rad);
    const uz = Math.sin(bDeg * rad);

    withEdenhoferHealpixSampler(fitsPath, (sampler) => {
      expect(sampler.nside).toBe(nside);
      expect(sampler.nShells).toBe(nShells);
      expect(sampler.minRadiusPc).toBe(100);
      expect(sampler.maxRadiusPc).toBe(400);

      // Exact radial midpoint between shell 1 (200 pc) and shell 2 (300 pc)
      const val250 = sampler.sampleAtPc(250 * ux, 250 * uy, 250 * uz);
      const expected1 = 2 * 0.002 + targetDirPix * 1e-5;
      const expected2 = 3 * 0.002 + targetDirPix * 1e-5;
      expect(val250).not.toBeNull();
      expect(val250!).toBeCloseTo(0.5 * (expected1 + expected2), 5);
      expect(sampler.sampleAtPc(500 * ux, 500 * uy, 500 * uz)).toBeNull();
      expect(sampler.cachedSlabCount()).toBeLessThanOrEqual(8);

      // Batch sampling sweeps shells sequentially once per used shell
      const coords = new Float64Array([
        350 * ux, 350 * uy, 350 * uz,
        150 * ux, 150 * uy, 150 * uz,
        600 * ux, 600 * uy, 600 * uz,
      ]);
      const readsBefore = sampler.diskReadCount();
      const batch = sampler.sampleBatchPc(coords);
      expect(sampler.diskReadCount() - readsBefore).toBeLessThanOrEqual(nShells);
      expect(batch[0]).toBeCloseTo(0.5 * (3 * 0.002 + 4 * 0.002) + targetDirPix * 1e-5, 5);
      expect(batch[1]).toBeCloseTo(0.5 * (1 * 0.002 + 2 * 0.002) + targetDirPix * 1e-5, 5);
      expect(Number.isNaN(batch[2])).toBe(true);
    });
  });

  it('supports Edenhofer single-row vector BINTABLE (e.g. 4E) and RING HEALPix ordering', () => {
    const dir = makeTempDir();
    const nside = 2;
    const npix = nsideToNpix(nside); // 48
    const nShells = 2;
    const emptyPrimary = buildFitsHeader([
      'SIMPLE  =                    T',
      'BITPIX  =                    8',
      'NAXIS   =                    0',
    ]);
    const meanHeader = buildFitsHeader([
      "XTENSION= 'IMAGE   '",
      'BITPIX  =                  -32',
      'NAXIS   =                    2',
      `NAXIS1  =                   ${npix}`,
      `NAXIS2  =                    ${nShells}`,
      'PCOUNT  =                    0',
      'GCOUNT  =                    1',
      "EXTNAME = 'MEAN    '",
      "ORDERING= 'RING    '",
    ]);
    const meanBuf = Buffer.alloc(npix * nShells * 4);
    for (let s = 0; s < nShells; s++) {
      for (let p = 0; p < npix; p++) {
        meanBuf.writeFloatBE((s + 1) * 0.01, (s * npix + p) * 4);
      }
    }
    const binHeader = buildFitsHeader([
      "XTENSION= 'BINTABLE'",
      'BITPIX  =                    8',
      'NAXIS   =                    2',
      'NAXIS1  =                    8',
      'NAXIS2  =                    1',
      'PCOUNT  =                    0',
      'GCOUNT  =                    1',
      'TFIELDS =                    1',
      "TTYPE1  = 'radial pixel centers'",
      `TFORM1  = '${nShells}E'`,
      "TUNIT1  = 'kpc     '",
    ]);
    const binBuf = Buffer.alloc(8);
    binBuf.writeFloatBE(0.1, 0);
    binBuf.writeFloatBE(0.3, 4);

    const vecPath = path.join(dir, 'edenhofer_vec.fits');
    fs.writeFileSync(
      vecPath,
      Buffer.concat([emptyPrimary, meanHeader, padFitsData(meanBuf), binHeader, padFitsData(binBuf)]),
    );

    withEdenhoferHealpixSampler(vecPath, (sampler) => {
      expect(sampler.ordering).toBe('RING');
      expect(sampler.minRadiusPc).toBeCloseTo(100, 3);
      expect(sampler.maxRadiusPc).toBeCloseTo(300, 3);
      expect(sampler.sampleAtPc(200, 0, 0)).toBeCloseTo(0.015, 5);
    });
  });

  it('parses Lallement 2022 VOTable with null dust-free sightlines and samples by direction', () => {
    const dir = makeTempDir();
    const nside = 2;
    const npix = nsideToNpix(nside); // 48
    const rowsXml: string[] = [];
    const targetPix = galacticLbToHealpixNest(nside, 130, 0);
    for (let ipix = 0; ipix < npix; ipix++) {
      const { lDeg, bDeg } = healpixNestToGalacticLb(nside, ipix);
      const distCell = ipix === targetPix ? '<TD/>' : `<TD>${120 + ipix}</TD>`;
      rowsXml.push(`<TR><TD>${lDeg.toFixed(4)}</TD><TD>${bDeg.toFixed(4)}</TD><TD>${ipix}</TD>${distCell}</TR>`);
    }
    const vot = `<?xml version="1.0"?>
<VOTABLE version="1.4"><RESOURCE><TABLE>
<FIELD name="l" datatype="double"/>
<FIELD name="b" datatype="double"/>
<FIELD name="hpx" datatype="long"/>
<FIELD name="dist" datatype="float"/>
<DATA><TABLEDATA>${rowsXml.join('')}</TABLEDATA></DATA>
</TABLE></RESOURCE></VOTABLE>`;
    const votPath = path.join(dir, 'lallement.vot');
    fs.writeFileSync(votPath, vot);

    const map = loadVergelyLallement2022(votPath);
    expect(map.nside).toBe(nside);
    expect(map.npix).toBe(npix);
    expect(map.nullSightlineCount).toBe(1);
    expect(map.validSightlineCount).toBe(npix - 1);

    const nullSample = sampleVergelyLallementAtPc(map, -321, 383, 0); // l ~ 130 deg
    expect(nullSample.pixelIndex).toBe(targetPix);
    expect(nullSample.horizonDistPc).toBeNull();

    const wallSample = sampleVergelyLallementAtPc(map, 200, 0, 0);
    expect(wallSample.horizonDistPc).not.toBeNull();
    expect(wallSample.horizonDistPc!).toBeGreaterThanOrEqual(120);
  });

  it('loads O Neill 2024 22-column Local Bubble shell and tests interior containment', () => {
    const dir = makeTempDir();
    const nside = 2;
    const npix = nsideToNpix(nside); // 48
    const colNames = [
      'x', 'y', 'z', 'l', 'b', 'd', 'thick', 'npeak', 'Ag', 'mass', 'gamma',
      'nx', 'ny', 'nz', 'd_inner', 'd_outer', 'x_inner', 'y_inner', 'z_inner',
      'x_outer', 'y_outer', 'z_outer',
    ];
    const headerCards = [
      "XTENSION= 'BINTABLE'",
      'BITPIX  =                    8',
      'NAXIS   =                    2',
      'NAXIS1  =                  176',
      `NAXIS2  =                   ${npix}`,
      'PCOUNT  =                    0',
      'GCOUNT  =                    1',
      'TFIELDS =                   22',
      "ORDERING= 'NEST    '",
    ];
    colNames.forEach((col, i) => {
      const n = i + 1;
      headerCards.push(`${`TTYPE${n}`.padEnd(8, ' ')}= '${col.padEnd(8, ' ')}'`);
      headerCards.push(`${`TFORM${n}`.padEnd(8, ' ')}= 'D       '`);
    });

    const dataBuf = Buffer.alloc(npix * 176);
    for (let p = 0; p < npix; p++) {
      const { lDeg, bDeg } = healpixNestToGalacticLb(nside, p);
      const r = Math.PI / 180;
      const ux = Math.cos(bDeg * r) * Math.cos(lDeg * r);
      const uy = Math.cos(bDeg * r) * Math.sin(lDeg * r);
      const uz = Math.sin(bDeg * r);
      const dInner = 140;
      const d = 165;
      const dOuter = 190;
      const vals = [
        d * ux, d * uy, d * uz, lDeg, bDeg, d, 50, 2.5, 0.08, 1200, 1.0,
        ux, uy, uz, dInner, dOuter,
        dInner * ux, dInner * uy, dInner * uz,
        dOuter * ux, dOuter * uy, dOuter * uz,
      ];
      const base = p * 176;
      vals.forEach((v, idx) => dataBuf.writeDoubleBE(v, base + idx * 8));
    }

    const primary = buildFitsHeader([
      'SIMPLE  =                    T',
      'BITPIX  =                    8',
      'NAXIS   =                    0',
    ]);
    const fitsPath = path.join(dir, 'oneill.fits');
    fs.writeFileSync(fitsPath, Buffer.concat([primary, buildFitsHeader(headerCards), padFitsData(dataBuf)]));

    const shell = loadONeill2024LocalBubble(fitsPath);
    expect(shell.nside).toBe(nside);
    expect(shell.validPixelCount).toBe(npix);
    expect(isInsideONeillLocalBubble(shell, 0, 0, 0).inside).toBe(true);
    expect(isInsideONeillLocalBubble(shell, 80, 0, 0).inside).toBe(true);
    expect(isInsideONeillLocalBubble(shell, 220, 0, 0).inside).toBe(false);
  });

  it('loads Cahlon 2023 Table1 (longtitude typo) and Positions filtering TNULL=999999', () => {
    const dir = makeTempDir();
    const primary = buildFitsHeader([
      'SIMPLE  =                    T',
      'BITPIX  =                    8',
      'NAXIS   =                    0',
    ]);

    // Table1: 15A + 20A + 3J(12) + 2D(16) + 3J(12) + 1J(4) + 1D(8) + 2J(8) = 95 bytes
    const t1Cols: Array<[string, string]> = [
      ['cloud', '15A'],
      ['complex', '20A'],
      ['x_pc', 'J'],
      ['y_pc', 'J'],
      ['z_pc', 'J'],
      ['longtitude l', 'D'],
      ['latitude b', 'D'],
      ['distance', 'J'],
      ['density', 'J'],
      ['peak_density', 'J'],
      ['mass', 'J'],
      ['radius', 'D'],
      ['surface_area', 'J'],
      ['volume_exact', 'J'],
    ];
    const t1Cards = [
      "XTENSION= 'BINTABLE'",
      'BITPIX  =                    8',
      'NAXIS   =                    2',
      'NAXIS1  =                   95',
      'NAXIS2  =                    1',
      'PCOUNT  =                    0',
      'GCOUNT  =                    1',
      `TFIELDS =                   ${t1Cols.length}`,
    ];
    t1Cols.forEach(([name, fmt], i) => {
      const n = i + 1;
      t1Cards.push(`${`TTYPE${n}`.padEnd(8, ' ')}= '${name}'`);
      t1Cards.push(`${`TFORM${n}`.padEnd(8, ' ')}= '${fmt}'`);
    });
    const t1Data = Buffer.alloc(95);
    let o = 0;
    writeAsciiFixed(t1Data, o, '0', 15); o += 15;
    writeAsciiFixed(t1Data, o, 'Taurus', 20); o += 20;
    t1Data.writeInt32BE(-140, o); o += 4;
    t1Data.writeInt32BE(30, o); o += 4;
    t1Data.writeInt32BE(-35, o); o += 4;
    t1Data.writeDoubleBE(168.0, o); o += 8;
    t1Data.writeDoubleBE(-14.0, o); o += 8;
    t1Data.writeInt32BE(147, o); o += 4;
    t1Data.writeInt32BE(25, o); o += 4;
    t1Data.writeInt32BE(90, o); o += 4;
    t1Data.writeInt32BE(12000, o); o += 4;
    t1Data.writeDoubleBE(18.5, o); o += 8;
    t1Data.writeInt32BE(4200, o); o += 4;
    t1Data.writeInt32BE(25000, o);

    const posCols: Array<[string, string]> = [
      ['ComponentId', 'J'],
      ['x', 'J'],
      ['y', 'J'],
      ['z', 'J'],
      ['l', 'D'],
      ['b', 'D'],
      ['d', 'D'],
    ];
    const posCards = [
      "XTENSION= 'BINTABLE'",
      'BITPIX  =                    8',
      'NAXIS   =                    2',
      'NAXIS1  =                   40',
      'NAXIS2  =                    2',
      'PCOUNT  =                    0',
      'GCOUNT  =                    1',
      'TFIELDS =                    7',
      'TNULL1  =               999999',
    ];
    posCols.forEach(([name, fmt], i) => {
      const n = i + 1;
      posCards.push(`${`TTYPE${n}`.padEnd(8, ' ')}= '${name}'`);
      posCards.push(`${`TFORM${n}`.padEnd(8, ' ')}= '${fmt}'`);
    });
    const posData = Buffer.alloc(80);
    // Row 0 valid
    posData.writeInt32BE(0, 0);
    posData.writeInt32BE(-140, 4);
    posData.writeInt32BE(30, 8);
    posData.writeInt32BE(-35, 12);
    posData.writeDoubleBE(168.0, 16);
    posData.writeDoubleBE(-14.0, 24);
    posData.writeDoubleBE(147.0, 32);
    // Row 1 TNULL = 999999
    posData.writeInt32BE(999999, 40);
    posData.writeInt32BE(0, 44);
    posData.writeInt32BE(0, 48);
    posData.writeInt32BE(0, 52);
    posData.writeDoubleBE(0, 56);
    posData.writeDoubleBE(0, 64);
    posData.writeDoubleBE(0, 72);

    const t1Path = path.join(dir, 'cahlon_t1.fits');
    const posPath = path.join(dir, 'cahlon_pos.fits');
    fs.writeFileSync(t1Path, Buffer.concat([primary, buildFitsHeader(t1Cards), padFitsData(t1Data)]));
    fs.writeFileSync(posPath, Buffer.concat([primary, buildFitsHeader(posCards), padFitsData(posData)]));

    const dataset = loadCahlon2023Clouds(t1Path, posPath);
    expect(dataset.clouds).toHaveLength(1);
    expect(dataset.clouds[0]!.complex).toBe('Taurus');
    expect(dataset.clouds[0]!.lDeg).toBeCloseTo(168, 5);
    expect(dataset.voxels).toHaveLength(1);
    expect(dataset.voxels[0]!.componentId).toBe(0);
  });

  it('loads Konietzka Radcliffe Wave, Zucker Handbook (ASCII + VizieR), and Redfield CLIC tar.gz', () => {
    const dir = makeTempDir();
    const modelPath = path.join(dir, 'rad_model.tab');
    const coPath = path.join(dir, 'rad_co.tab');
    fs.writeFileSync(modelPath, 'x\ty\tz\tvz\n-150\t400\t-80\t2.4\n-200\t900\t65\t-1.8\n');
    fs.writeFileSync(
      coPath,
      'name\tx\ty\tz\txspread\tyspread\tzspread\tl\tb\td\tvr\tvr16\tvr84\n"Orion A"\t-320\t-190\t-135\t25\t22\t15\t210.7\t-19.3\t400\t7.5\t6.0\t9.0\n',
    );
    const rad = loadKonietzka2024RadcliffeWave(modelPath, coPath);
    expect(rad.modelPoints).toHaveLength(2);
    expect(rad.coClouds).toHaveLength(1);
    expect(rad.coClouds[0]!.name).toBe('Orion A');

    const zuckerAsciiPath = path.join(dir, 'zucker_ascii.dat');
    fs.writeFileSync(
      zuckerAsciiPath,
      [
        'name l b n16 n50 n84 f16 f50 f84 m16 m50 m84 d16 d50 d84 x y z',
        'CygnusX 78.5 1.2 1 2 3 0.1 0.2 0.3 0.1 0.2 0.3 1350 1400 1450 279 1372 29',
        'CygnusX 80.1 0.5 1 2 3 0.1 0.2 0.3 0.1 0.2 0.3 1380 1420 1460 244 1398 12',
      ].join('\n'),
    );
    const zucker = loadZucker2020Handbook(zuckerAsciiPath);
    expect(zucker.sightlines).toHaveLength(2);
    expect(zucker.complexes).toHaveLength(1);
    expect(zucker.complexes[0]!.name).toBe('CygnusX');
    expect(zucker.complexes[0]!.sightlineCount).toBe(2);

    const zuckerTsvPath = path.join(dir, 'zucker_vizier.tsv');
    fs.writeFileSync(
      zuckerTsvPath,
      '# VizieR fallback\nName\tGLON\tGLAT\td16\td50\td84\n\tdeg\tdeg\tpc\tpc\tpc\n----\t----\t----\t---\t---\t---\nMonR2\t213.7\t-12.6\t850\t880\t910\n',
    );
    const zuckerTsv = loadZucker2020Handbook(zuckerTsvPath);
    expect(zuckerTsv.complexes[0]!.name).toBe('MonR2');
    expect(zuckerTsv.complexes[0]!.xPc).toBeLessThan(0);

    const tarPath = path.join(dir, 'redfield.tar.gz');
    const tex = `
\\begin{deluxetable}{lcccc}
\\tablecaption{Table 16: Cloud Velocity Vectors}
\\tablehead{\\colhead{Cloud} & \\colhead{V_0} & \\colhead{l_0} & \\colhead{b_0} & \\colhead{N}}
\\startdata
LIC & $23.84 \\pm 0.90$ & 187.0 & -16.4 & 79 \\\\
G & $29.6 \\pm 1.1$ & 184.5 & -20.5 & 21 \\\\
\\enddata
\\end{deluxetable}
\\begin{deluxetable}{lcccc}
\\tablecaption{Table 18: Physical Properties}
\\tablehead{\\colhead{Cloud} & \\colhead{l} & \\colhead{b} & \\colhead{d_max} & \\colhead{Area}}
\\startdata
LIC & 187.0 & -16.4 & 8.0 & 2500 \\\\
G & 184.5 & -20.5 & 5.2 & 1200 \\\\
\\enddata
\\end{deluxetable}
`;
    fs.writeFileSync(tarPath, buildTarGz([{ name: 'ms.tex', content: tex }]));
    const clic = loadRedfield2008Clic(tarPath);
    expect(clic).toHaveLength(2);
    expect(clic[0]!.code).toBe('LIC');
  });

  it('loads Gaia DR3 star grid, Reid masers, Miville CO, Anderson WISE H II (Dist + VLSR), and Chen 2020 clouds', () => {
    const dir = makeTempDir();

    // 1. Gaia DR3 CSV
    const hpx45 = galacticLbToIcrsHpx5(45.0, 0.0);
    const gaiaPath = path.join(dir, 'gaia.csv');
    fs.writeFileSync(
      gaiaPath,
      [
        'hpx5,dist_bin,glon,glat,star_count',
        `${hpx45},2,45.0,0.0,150`,
        `${hpx45},15,45.0,0.0,150`,
      ].join('\n'),
    );
    const gaia = loadGaiaDr3StarGrid(gaiaPath);
    expect(gaia.cells).toHaveLength(2);
    const nearDensity = sampleGaiaStarGridDensity(gaia, gaia.cells[0]!.xKpc, gaia.cells[0]!.yKpc, gaia.cells[0]!.zKpc);
    const farDensity = sampleGaiaStarGridDensity(gaia, gaia.cells[1]!.xKpc, gaia.cells[1]!.yKpc, gaia.cells[1]!.zKpc);
    expect(nearDensity).toBeGreaterThan(farDensity);
    expect(galacticLbToHealpixNest(16, 45.0, 0.0)).toBe(galacticLbToHealpixNest(32, 45.0, 0.0) >>> 2);

    // 2. Reid 2019 masers
    const reidPath = path.join(dir, 'reid.tsv');
    fs.writeFileSync(
      reidPath,
      [
        '# Reid 2019',
        'Name\tOName\tRAJ2000\tDEJ2000\tplx\te_plx\tVLSR\tArm',
        '\t\t"h:m:s"\t"d:m:s"\tmas\tmas\tkm/s\t',
        '----\t-----\t-------\t-------\t---\t-----\t----\t---',
        'G049.48-00.36\tW51\t19 23 39.8\t+14 31 05\t0.185\t0.012\t58.0\tSgr',
        'G120.14+03.37\tOuter\t00 23 57.0\t+66 05 51\t0.100\t0.040\t-65.0\tOut',
      ].join('\n'),
    );
    const masers = loadReid2019Masers(reidPath);
    expect(masers).toHaveLength(2);
    expect(masers[0]!.confidence).toBe('confirmed');
    expect(masers[0]!.distanceKpc).toBeCloseTo(1 / 0.185, 4);
    expect(masers[1]!.confidence).toBe('candidate');

    // 3. Miville-Deschenes 2017 CO
    const mivillePath = path.join(dir, 'miville.tsv');
    fs.writeFileSync(
      mivillePath,
      [
        'Cloud\tGLON\tGLAT\ttheta\tVcent\tRmax\tRmin\tRang\tRgal\tINF\tDnear\tDfar\tRnear\tRfar\tMnear\tMfar',
        '-----\t----\t----\t-----\t-----\t----\t----\t----\t----\t---\t-----\t----\t-----\t----\t-----\t----',
        '1\t30.5\t0.2\t15.0\t85.0\t0.8\t0.4\t0.5\t4.6\t0\t5.1\t9.2\t42.0\t76.0\t120000\t390000',
        '2\t31.2\t-0.1\t-10.0\t90.0\t0.6\t0.3\t0.4\t4.5\t1\t5.3\t8.9\t35.0\t58.0\t95000\t270000',
      ].join('\n'),
    );
    const coClouds = loadMiville2017CoClouds(mivillePath);
    expect(coClouds).toHaveLength(2);
    expect(coClouds[0]!.distanceKpc).toBeCloseTo(5.1, 4);
    expect(coClouds[0]!.massSolar).toBe(120000);
    expect(coClouds[1]!.distanceKpc).toBeCloseTo(8.9, 4);
    expect(coClouds[1]!.massSolar).toBe(270000);
    expect(coClouds[0]!.confidence).toBe('candidate');

    // 4. Anderson 2014 WISE H II (both direct Dist and blank Dist -> VLSR solver)
    const andersonPath = path.join(dir, 'anderson.tsv');
    fs.writeFileSync(
      andersonPath,
      [
        'WISE\tCl\tGLON\tGLAT\tRad\tHIIName\tName\tVi1\tVm1\tDist\te_Dist\tMeth',
        '----\t--\t----\t----\t---\t-------\t----\t---\t---\t----\t------\t----',
        'G049.5-0.4\tK\t49.5\t-0.4\t120\tW51\tW51\t58.0\t\t5.4\t0.3\tP',
        'G133.7+1.2\tK\t133.7\t1.2\t90\tW3\tW3\t-42.0\t\t\t\tK',
      ].join('\n'),
    );
    const hii = loadAnderson2014WiseHii(andersonPath);
    expect(hii).toHaveLength(2);
    expect(hii[0]!.confidence).toBe('confirmed');
    expect(hii[0]!.distanceKpc).toBeCloseTo(5.4, 4);
    expect(hii[0]!.radiusPc).toBeCloseTo(5.4 * 1000 * Math.tan((120 / 3600) * (Math.PI / 180)), 3);
    expect(hii[1]!.confidence).toBe('candidate');
    expect(hii[1]!.distanceKpc).toBeGreaterThan(1.5);
    expect(hii[1]!.distanceKpc).toBeLessThan(6.0);

    // 5. Chen 2020 clouds
    const chenPath = path.join(dir, 'chen.tsv');
    fs.writeFileSync(
      chenPath,
      [
        'ID\tGLON\tGLAT\tr\td0\te_d0\tdeltad\tM',
        '--\t----\t----\t-\t--\t----\t------\t-',
        '101\t142.3\t1.5\t18.0\t950\t45\t60\t18500',
      ].join('\n'),
    );
    const chen = loadChen2020Clouds(chenPath);
    expect(chen).toHaveLength(1);
    expect(chen[0]!.distancePc).toBe(950);
    expect(chen[0]!.confidence).toBe('confirmed');
    expect(chen[0]!.xKpc).toBeLessThan(0);
  });

  it('bins raw Gaia TAP random-index samples and resolves WISE H II KDA/Dnear and Group associations', () => {
    const dir = makeTempDir();

    const rawGaiaPath = path.join(dir, 'gaia_raw.csv');
    fs.writeFileSync(
      rawGaiaPath,
      [
        'source_id,l,b,parallax,parallax_error',
        '412562021448131328,127.5,-5.8,2.0,0.1',
        '412562021448131329,127.6,-5.7,1.9,0.1',
        '411500580411905792,124.6,-7.4,0.3,0.2',
      ].join('\n'),
    );
    const binned = loadGaiaDr3StarGrid(rawGaiaPath);
    expect(binned.cells).toHaveLength(1);
    expect(binned.cells[0]!.starCount).toBe(2);

    const wiseGroupPath = path.join(dir, 'wise_group.tsv');
    fs.writeFileSync(
      wiseGroupPath,
      [
        'WISE\tCl\tGLON\tGLAT\tRad\tHIIName\tGroup\tName\tVi1\tVm1\tDnear\tDfar\tDtp\tKDA\tDist\te_Dist\tMeth',
        '----\t--\t----\t----\t---\t-------\t-----\t----\t---\t---\t-----\t----\t---\t---\t----\t------\t----',
        'G010.16-00.35\tK\t10.16\t-0.35\t240\tW31\tW31-Group\tW31\t13.0\t\t\t\t\t\t4.95\t0.4\tP',
        'G010.18-00.36\tG\t10.18\t-0.36\t65\t\tW31-Group\t\t\t\t\t\t\t\t\t\t',
        'G002.10+00.05\tC\t2.10\t0.05\t48\t\t\t\t\t\t3.2\t13.1\t\tN\t\t\t',
      ].join('\n'),
    );
    const wise = loadAnderson2014WiseHii(wiseGroupPath);
    expect(wise).toHaveLength(3);
    expect(wise[1]!.distanceKpc).toBeCloseTo(4.95, 3);
    expect(wise[1]!.confidence).toBe('candidate');
    expect(wise[2]!.distanceKpc).toBeCloseTo(3.2, 3);
  });

  it('resolves uppercase FITS TTYPEn headers in O Neill 2024 and Cahlon 2023 loaders', () => {
    const dir = makeTempDir();
    const nside = 2;
    const npix = nsideToNpix(nside);
    const primary = buildFitsHeader([
      'SIMPLE  =                    T',
      'BITPIX  =                    8',
      'NAXIS   =                    0',
    ]);

    const upperOneillCols = [
      'X', 'Y', 'Z', 'L', 'B', 'D', 'THICK', 'NPEAK', 'AG', 'MASS', 'GAMMA',
      'NX', 'NY', 'NZ', 'D_INNER', 'D_OUTER', 'X_INNER', 'Y_INNER', 'Z_INNER',
      'X_OUTER', 'Y_OUTER', 'Z_OUTER',
    ];
    const oneillCards = [
      "XTENSION= 'BINTABLE'",
      'BITPIX  =                    8',
      'NAXIS   =                    2',
      'NAXIS1  =                  176',
      `NAXIS2  =                   ${npix}`,
      'PCOUNT  =                    0',
      'GCOUNT  =                    1',
      'TFIELDS =                   22',
      "ORDERING= 'NEST    '",
    ];
    upperOneillCols.forEach((col, i) => {
      const n = i + 1;
      oneillCards.push(`${`TTYPE${n}`.padEnd(8, ' ')}= '${col}'`);
      oneillCards.push(`${`TFORM${n}`.padEnd(8, ' ')}= 'D'`);
    });
    const oneillBuf = Buffer.alloc(npix * 176);
    for (let p = 0; p < npix; p++) {
      const { lDeg, bDeg } = healpixNestToGalacticLb(nside, p);
      const r = Math.PI / 180;
      const ux = Math.cos(bDeg * r) * Math.cos(lDeg * r);
      const uy = Math.cos(bDeg * r) * Math.sin(lDeg * r);
      const uz = Math.sin(bDeg * r);
      const vals = [
        165 * ux, 165 * uy, 165 * uz, lDeg, bDeg, 165, 50, 2.5, 0.12, 1200, 1.0,
        ux, uy, uz, 140, 190,
        140 * ux, 140 * uy, 140 * uz,
        190 * ux, 190 * uy, 190 * uz,
      ];
      vals.forEach((v, idx) => oneillBuf.writeDoubleBE(v, p * 176 + idx * 8));
    }
    const oneillPath = path.join(dir, 'oneill_upper.fits');
    fs.writeFileSync(oneillPath, Buffer.concat([primary, buildFitsHeader(oneillCards), padFitsData(oneillBuf)]));

    const shell = loadONeill2024LocalBubble(oneillPath);
    expect(shell.validPixelCount).toBe(npix);
    expect(shell.aG[0]).toBeCloseTo(0.12, 4);
    expect(Number.isFinite(shell.xInnerPc[0])).toBe(true);
    expect(isInsideONeillLocalBubble(shell, 80, 0, 0).inside).toBe(true);

    const t1Cols: Array<[string, string]> = [
      ['CLOUD', '15A'],
      ['COMPLEX', '20A'],
      ['X_PC', 'J'],
      ['Y_PC', 'J'],
      ['Z_PC', 'J'],
      ['LONGTITUDE L', 'D'],
      ['LATITUDE B', 'D'],
      ['DISTANCE', 'J'],
      ['DENSITY', 'J'],
      ['PEAK_DENSITY', 'J'],
      ['MASS', 'J'],
      ['RADIUS', 'D'],
      ['SURFACE_AREA', 'J'],
      ['VOLUME_EXACT', 'J'],
    ];
    const t1Cards = [
      "XTENSION= 'BINTABLE'",
      'BITPIX  =                    8',
      'NAXIS   =                    2',
      'NAXIS1  =                   95',
      'NAXIS2  =                    1',
      'PCOUNT  =                    0',
      'GCOUNT  =                    1',
      `TFIELDS =                   ${t1Cols.length}`,
    ];
    t1Cols.forEach(([name, fmt], i) => {
      const n = i + 1;
      t1Cards.push(`${`TTYPE${n}`.padEnd(8, ' ')}= '${name}'`);
      t1Cards.push(`${`TFORM${n}`.padEnd(8, ' ')}= '${fmt}'`);
    });
    const t1Data = Buffer.alloc(95);
    let o = 0;
    writeAsciiFixed(t1Data, o, '7', 15); o += 15;
    writeAsciiFixed(t1Data, o, 'Perseus', 20); o += 20;
    t1Data.writeInt32BE(-250, o); o += 4;
    t1Data.writeInt32BE(90, o); o += 4;
    t1Data.writeInt32BE(-100, o); o += 4;
    t1Data.writeDoubleBE(160.0, o); o += 8;
    t1Data.writeDoubleBE(-20.0, o); o += 8;
    t1Data.writeInt32BE(290, o); o += 4;
    t1Data.writeInt32BE(30, o); o += 4;
    t1Data.writeInt32BE(85, o); o += 4;
    t1Data.writeInt32BE(14000, o); o += 4;
    t1Data.writeDoubleBE(21.5, o); o += 8;
    t1Data.writeInt32BE(3800, o); o += 4;
    t1Data.writeInt32BE(21000, o);

    const posCols: Array<[string, string]> = [
      ['COMPONENTID', 'J'],
      ['X', 'J'],
      ['Y', 'J'],
      ['Z', 'J'],
      ['L', 'D'],
      ['B', 'D'],
      ['D', 'D'],
    ];
    const posCards = [
      "XTENSION= 'BINTABLE'",
      'BITPIX  =                    8',
      'NAXIS   =                    2',
      'NAXIS1  =                   40',
      'NAXIS2  =                    1',
      'PCOUNT  =                    0',
      'GCOUNT  =                    1',
      'TFIELDS =                    7',
    ];
    posCols.forEach(([name, fmt], i) => {
      const n = i + 1;
      posCards.push(`${`TTYPE${n}`.padEnd(8, ' ')}= '${name}'`);
      posCards.push(`${`TFORM${n}`.padEnd(8, ' ')}= '${fmt}'`);
    });
    const posData = Buffer.alloc(40);
    posData.writeInt32BE(7, 0);
    posData.writeInt32BE(-250, 4);
    posData.writeInt32BE(90, 8);
    posData.writeInt32BE(-100, 12);
    posData.writeDoubleBE(160.0, 16);
    posData.writeDoubleBE(-20.0, 24);
    posData.writeDoubleBE(290.0, 32);

    const cahlonT1Upper = path.join(dir, 'cahlon_t1_upper.fits');
    const cahlonPosUpper = path.join(dir, 'cahlon_pos_upper.fits');
    fs.writeFileSync(cahlonT1Upper, Buffer.concat([primary, buildFitsHeader(t1Cards), padFitsData(t1Data)]));
    fs.writeFileSync(cahlonPosUpper, Buffer.concat([primary, buildFitsHeader(posCards), padFitsData(posData)]));

    const cahlonUpper = loadCahlon2023Clouds(cahlonT1Upper, cahlonPosUpper);
    expect(cahlonUpper.clouds).toHaveLength(1);
    expect(cahlonUpper.clouds[0]!.complex).toBe('Perseus');
    expect(cahlonUpper.clouds[0]!.xPc).toBe(-250);
    expect(cahlonUpper.voxels).toHaveLength(1);
    expect(cahlonUpper.voxels[0]!.xPc).toBe(-250);
  });

  it('recovers Galactic Centre meridian coordinates from ICRS hpx5 when pre-binned AVG(l) wraps to 180 deg', () => {
    const dir = makeTempDir();
    const gcHpx5 = galacticLbToIcrsHpx5(0.0, 0.0);
    const csvPath = path.join(dir, 'gaia_gc_wrap.csv');
    // Linear SQL AVG(l) across l=359.8 and l=0.2 collapses to 180.0 deg (-X anticentre)
    fs.writeFileSync(
      csvPath,
      [
        'hpx5,dist_bin,glon,glat,star_count',
        `${gcHpx5},10,180.0,0.0,500`,
      ].join('\n'),
    );

    const grid = loadGaiaDr3StarGrid(csvPath);
    expect(grid.cells).toHaveLength(1);
    const cell = grid.cells[0]!;
    // Must place the cell near l ~ 0 deg (+X toward Galactic Centre), not at l=180 deg (-X)
    expect(cell.xKpc).toBeGreaterThan(0.95);
    expect(Math.abs(cell.yKpc)).toBeLessThan(0.1);
    expect(cell.glonDeg < 5 || cell.glonDeg > 355).toBe(true);
    expect(sampleGaiaStarGridDensity(grid, cell.xKpc, cell.yKpc, cell.zKpc)).toBeGreaterThan(0);
    expect(sampleGaiaStarGridDensity(grid, -cell.xKpc, -cell.yKpc, -cell.zKpc)).toBe(0);
  });

  it('selects conservative near kinematic distance when WISE KDA is blank with both Dnear and Dfar present', () => {
    const dir = makeTempDir();
    const wisePath = path.join(dir, 'wise_blank_kda.tsv');
    fs.writeFileSync(
      wisePath,
      [
        'WISE\tCl\tGLON\tGLAT\tRad\tHIIName\tGroup\tName\tVi1\tVm1\tDnear\tDfar\tDtp\tKDA\tDist\te_Dist\tMeth',
        '----\t--\t----\t----\t---\t-------\t-----\t----\t---\t---\t-----\t----\t---\t---\t----\t------\t----',
        'G025.00+02.00\tK\t25.0\t2.0\t60\tHighZFar\t\t\t40.0\t\t2.8\t12.5\t\t\t\t\t',
        'G026.00+00.20\tK\t26.0\t0.2\t60\tThinZFar\t\t\t42.0\t\t3.1\t11.8\t\t\t\t\t',
      ].join('\n'),
    );
    const regions = loadAnderson2014WiseHii(wisePath);
    expect(regions).toHaveLength(2);
    expect(regions[0]!.distanceKpc).toBeCloseTo(2.8, 3);
    expect(regions[1]!.distanceKpc).toBeCloseTo(3.1, 3);
  });
});
