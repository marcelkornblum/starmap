import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import {
  EQUATORIAL_TO_GALACTIC_MATRIX,
  equatorialToGalacticCartesian,
} from '../../src/utils/astroCoordinates';
import {
  GALAXY_CONFIDENCE_CANDIDATE,
  GALAXY_CONFIDENCE_CONFIRMED,
  GALAXY_CONFIDENCE_EMPTY,
  GALAXY_CONFIDENCE_PROJECTED,
} from '../../src/config/galacticConstants';
import {
  ALL_EMPIRICAL_GALAXY_SOURCES_MASK,
  GALAXY_FIELD_FLAG_EMPIRICAL_INNER,
  GALAXY_FIELD_FLAG_SYMMETRIC_MIDPLANE,
  decodeGalaxyField,
  extractMidplaneSlice,
  sampleGalaxyFieldTrilinear,
} from '../../src/utils/galaxyFieldCodec';
import type { EmpiricalGalaxySourcePaths } from './surveys/surveyPaths';
import {
  LOCAL_FIELD_BOUNDS_KPC,
  LOCAL_FIELD_DIMS,
  MACRO_FIELD_BOUNDS_KPC,
  MACRO_FIELD_DIMS,
  buildEmpiricalGalaxyFields,
  type EmpiricalGalaxyFieldsResult,
} from './galaxyField';
import {
  angToPixNest,
  galacticLbToHealpixNest,
  healpixNestToGalacticLb,
  nsideToNpix,
  pixToAngNest,
} from './healpix';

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

function writeAsciiFixed(buf: Buffer, offset: number, value: string, width: number): void {
  buf.write(value.padEnd(width, ' ').slice(0, width), offset, 'ascii');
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

function writeSyntheticEdenhoferFits(
  filePath: string,
  centersPc: number[],
  nside: number,
  densityForPixel: (shellIdx: number, ipix: number) => number,
): void {
  const npix = nsideToNpix(nside);
  const nShells = centersPc.length;
  const primary = buildFitsHeader([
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
      meanBuf.writeFloatBE(densityForPixel(s, p), (s * npix + p) * 4);
    }
  }
  const binHeader = buildFitsHeader([
    "XTENSION= 'BINTABLE'",
    'BITPIX  =                    8',
    'NAXIS   =                    2',
    'NAXIS1  =                    4',
    `NAXIS2  =                   ${nShells}`,
    'PCOUNT  =                    0',
    'GCOUNT  =                    1',
    'TFIELDS =                    1',
    "TTYPE1  = 'radial pixel centers'",
    "TFORM1  = 'E       '",
  ]);
  const binBuf = Buffer.alloc(nShells * 4);
  for (let s = 0; s < nShells; s++) {
    binBuf.writeFloatBE(centersPc[s]!, s * 4);
  }
  fs.writeFileSync(
    filePath,
    Buffer.concat([primary, meanHeader, padFitsData(meanBuf), binHeader, padFitsData(binBuf)]),
  );
}

function createSyntheticEmpiricalFixtures(dir: string): EmpiricalGalaxySourcePaths {
  const nsideSmall = 2;
  const npixSmall = nsideToNpix(nsideSmall); // 48

  // Edenhofer 1.25 kpc & 2.0 kpc: dense cloud wall everywhere except cavity at equatorial pixel centre (l=67.5, b=0)
  const cavityPix = galacticLbToHealpixNest(nsideSmall, 67.5, 0);
  const eden1Path = path.join(dir, 'edenhofer_1kpc.fits');
  writeSyntheticEdenhoferFits(eden1Path, [150, 500, 900, 1250], nsideSmall, (_s, p) =>
    p === cavityPix ? 0.00001 : 0.004,
  );
  const eden2Path = path.join(dir, 'edenhofer_2kpc.fits');
  writeSyntheticEdenhoferFits(eden2Path, [1100, 1500, 2000], nsideSmall, (_s, p) =>
    p === cavityPix ? 0.00001 : 0.003,
  );

  // Vergely/Lallement 2022 VOTable: deep dust-free sightline along l=135, b=0 (Perseus superbubble test)
  const deepCavityPix = galacticLbToHealpixNest(nsideSmall, 135, 0);
  const votRows: string[] = [];
  for (let p = 0; p < npixSmall; p++) {
    const { lDeg, bDeg } = healpixNestToGalacticLb(nsideSmall, p);
    const distCell = p === deepCavityPix ? '<TD/>' : '<TD>350.0</TD>';
    votRows.push(`<TR><TD>${lDeg.toFixed(3)}</TD><TD>${bDeg.toFixed(3)}</TD><TD>${p}</TD>${distCell}</TR>`);
  }
  const votPath = path.join(dir, 'lallement.vot');
  fs.writeFileSync(
    votPath,
    `<VOTABLE><RESOURCE><TABLE><FIELD name="l" datatype="double"/><FIELD name="b" datatype="double"/><FIELD name="hpx" datatype="long"/><FIELD name="dist" datatype="float"/><DATA><TABLEDATA>${votRows.join('')}</TABLEDATA></DATA></TABLE></RESOURCE></VOTABLE>`,
  );

  // O'Neill 2024 Local Bubble shell (d_inner = 160 pc all-sky)
  const oneillPath = path.join(dir, 'oneill.fits');
  const colNames = [
    'x', 'y', 'z', 'l', 'b', 'd', 'thick', 'npeak', 'Ag', 'mass', 'gamma',
    'nx', 'ny', 'nz', 'd_inner', 'd_outer', 'x_inner', 'y_inner', 'z_inner',
    'x_outer', 'y_outer', 'z_outer',
  ];
  const oneillCards = [
    "XTENSION= 'BINTABLE'",
    'BITPIX  =                    8',
    'NAXIS   =                    2',
    'NAXIS1  =                  176',
    `NAXIS2  =                   ${npixSmall}`,
    'PCOUNT  =                    0',
    'GCOUNT  =                    1',
    'TFIELDS =                   22',
  ];
  colNames.forEach((col, i) => {
    const n = i + 1;
    oneillCards.push(`${`TTYPE${n}`.padEnd(8, ' ')}= '${col}'`);
    oneillCards.push(`${`TFORM${n}`.padEnd(8, ' ')}= 'D'`);
  });
  const oneillData = Buffer.alloc(npixSmall * 176);
  for (let p = 0; p < npixSmall; p++) {
    const { lDeg, bDeg } = healpixNestToGalacticLb(nsideSmall, p);
    const rad = Math.PI / 180;
    const ux = Math.cos(bDeg * rad) * Math.cos(lDeg * rad);
    const uy = Math.cos(bDeg * rad) * Math.sin(lDeg * rad);
    const uz = Math.sin(bDeg * rad);
    const vals = [
      180 * ux, 180 * uy, 180 * uz, lDeg, bDeg, 180, 40, 2.0, 0.08, 1000, 1.0,
      ux, uy, uz, 160, 200, 160 * ux, 160 * uy, 160 * uz, 200 * ux, 200 * uy, 200 * uz,
    ];
    vals.forEach((v, idx) => oneillData.writeDoubleBE(v, p * 176 + idx * 8));
  }
  const primary = buildFitsHeader([
    'SIMPLE  =                    T',
    'BITPIX  =                    8',
    'NAXIS   =                    0',
  ]);
  fs.writeFileSync(oneillPath, Buffer.concat([primary, buildFitsHeader(oneillCards), padFitsData(oneillData)]));

  // Cahlon 2023 Table1 + Positions
  const cahlonT1Path = path.join(dir, 'cahlon_t1.fits');
  const cahlonPosPath = path.join(dir, 'cahlon_pos.fits');
  const t1Cards = [
    "XTENSION= 'BINTABLE'",
    'BITPIX  =                    8',
    'NAXIS   =                    2',
    'NAXIS1  =                   95',
    'NAXIS2  =                    1',
    'PCOUNT  =                    0',
    'GCOUNT  =                    1',
    'TFIELDS =                   14',
    "TTYPE1  = 'cloud'", "TFORM1  = '15A'",
    "TTYPE2  = 'complex'", "TFORM2  = '20A'",
    "TTYPE3  = 'x_pc'", "TFORM3  = 'J'",
    "TTYPE4  = 'y_pc'", "TFORM4  = 'J'",
    "TTYPE5  = 'z_pc'", "TFORM5  = 'J'",
    "TTYPE6  = 'longtitude l'", "TFORM6  = 'D'",
    "TTYPE7  = 'latitude b'", "TFORM7  = 'D'",
    "TTYPE8  = 'distance'", "TFORM8  = 'J'",
    "TTYPE9  = 'density'", "TFORM9  = 'J'",
    "TTYPE10 = 'peak_density'", "TFORM10 = 'J'",
    "TTYPE11 = 'mass'", "TFORM11 = 'J'",
    "TTYPE12 = 'radius'", "TFORM12 = 'D'",
    "TTYPE13 = 'surface_area'", "TFORM13 = 'J'",
    "TTYPE14 = 'volume_exact'", "TFORM14 = 'J'",
  ];
  const t1Data = Buffer.alloc(95);
  writeAsciiFixed(t1Data, 0, '0', 15);
  writeAsciiFixed(t1Data, 15, 'Taurus', 20);
  t1Data.writeInt32BE(-150, 35);
  t1Data.writeInt32BE(25, 39);
  t1Data.writeInt32BE(-30, 43);
  t1Data.writeDoubleBE(170.5, 47);
  t1Data.writeDoubleBE(-11.0, 55);
  t1Data.writeInt32BE(155, 63);
  t1Data.writeInt32BE(30, 67);
  t1Data.writeInt32BE(95, 71);
  t1Data.writeInt32BE(15000, 75);
  t1Data.writeDoubleBE(22.0, 79);
  t1Data.writeInt32BE(3000, 87);
  t1Data.writeInt32BE(18000, 91);
  fs.writeFileSync(cahlonT1Path, Buffer.concat([primary, buildFitsHeader(t1Cards), padFitsData(t1Data)]));

  const posCards = [
    "XTENSION= 'BINTABLE'",
    'BITPIX  =                    8',
    'NAXIS   =                    2',
    'NAXIS1  =                   40',
    'NAXIS2  =                    1',
    'PCOUNT  =                    0',
    'GCOUNT  =                    1',
    'TFIELDS =                    7',
    "TTYPE1  = 'ComponentId'", "TFORM1  = 'J'",
    "TTYPE2  = 'x'", "TFORM2  = 'J'",
    "TTYPE3  = 'y'", "TFORM3  = 'J'",
    "TTYPE4  = 'z'", "TFORM4  = 'J'",
    "TTYPE5  = 'l'", "TFORM5  = 'D'",
    "TTYPE6  = 'b'", "TFORM6  = 'D'",
    "TTYPE7  = 'd'", "TFORM7  = 'D'",
  ];
  const posData = Buffer.alloc(40);
  posData.writeInt32BE(0, 0);
  posData.writeInt32BE(-150, 4);
  posData.writeInt32BE(25, 8);
  posData.writeInt32BE(-30, 12);
  posData.writeDoubleBE(170.5, 16);
  posData.writeDoubleBE(-11.0, 24);
  posData.writeDoubleBE(155.0, 32);
  fs.writeFileSync(cahlonPosPath, Buffer.concat([primary, buildFitsHeader(posCards), padFitsData(posData)]));

  // Konietzka 2024 Radcliffe Wave
  const konietzkaModelPath = path.join(dir, 'rad_model.tab');
  const konietzkaCoPath = path.join(dir, 'rad_co.tab');
  fs.writeFileSync(konietzkaModelPath, 'x\ty\tz\tvz\n-200\t500\t-60\t2.0\n');
  fs.writeFileSync(
    konietzkaCoPath,
    'name\tx\ty\tz\txspread\tyspread\tzspread\tl\tb\td\tvr\tvr16\tvr84\n"Orion A"\t-340\t-210\t-130\t30\t30\t20\t211\t-19\t420\t8.0\t6.0\t10.0\n',
  );

  // Zucker 2020 Handbook
  const zuckerPath = path.join(dir, 'zucker.dat');
  fs.writeFileSync(
    zuckerPath,
    'name l b d16 d50 d84 x y z\nPerseusCloud 159.0 -20.0 280 295 310 -260 99 -101\n',
  );

  // Redfield 2008 CLIC
  const tarPath = path.join(dir, 'redfield.tar.gz');
  fs.writeFileSync(
    tarPath,
    buildTarGz([
      {
        name: 'ms.tex',
        content: `\\begin{deluxetable}{lcccc}\\tablecaption{Table 16}\\tablehead{\\colhead{Cloud}&\\colhead{V_0}&\\colhead{l_0}&\\colhead{b_0}&\\colhead{N}}\\startdata\nLIC & $23.8 \\pm 0.9$ & 187.0 & -16.4 & 79 \\\\\n\\enddata\\end{deluxetable}\n\\begin{deluxetable}{lcccc}\\tablecaption{Table 18}\\tablehead{\\colhead{Cloud}&\\colhead{l}&\\colhead{b}&\\colhead{d_max}&\\colhead{Area}}\\startdata\nLIC & 187.0 & -16.4 & 8.0 & 2500 \\\\\n\\enddata\\end{deluxetable}`,
      },
    ]),
  );

  // Gaia DR3 3D star grid (populated near [0.25, 0.25, 0] and [2.0, 0.5, 0])
  const gaiaPath = path.join(dir, 'gaia.csv');
  const hpx45 = galacticLbToIcrsHpx5(45.0, 0.0);
  const hpx14 = galacticLbToIcrsHpx5(14.0, 0.0);
  fs.writeFileSync(
    gaiaPath,
    [
      'hpx5,dist_bin,glon,glat,star_count',
      `${hpx45},3,45.0,0.0,320`,
      `${hpx14},20,14.0,0.0,180`,
    ].join('\n'),
  );

  // Reid 2019 maser (far disc W49/outer test at ~10 kpc toward l=45)
  const reidPath = path.join(dir, 'reid.tsv');
  fs.writeFileSync(
    reidPath,
    [
      'Name\tOName\tRAJ2000\tDEJ2000\tplx\te_plx\tVLSR\tArm',
      '----\t-----\t-------\t-------\t---\t-----\t----\t---',
      'G043.16+00.01\tW49N\t19 10 13.4\t+09 06 12\t0.090\t0.007\t10.0\tPer',
    ].join('\n'),
  );

  // Miville-Deschenes 2017 CO: one INNER cloud at (1.0, 1.0, 0) kpc (d=1.414 kpc, l=45, b=0) to verify zero inner suppression!
  const mivillePath = path.join(dir, 'miville.tsv');
  fs.writeFileSync(
    mivillePath,
    [
      'Cloud\tGLON\tGLAT\ttheta\tVcent\tRmax\tRmin\tRang\tRgal\tINF\tDnear\tDfar\tRnear\tRfar\tMnear\tMfar',
      '-----\t----\t----\t-----\t-----\t----\t----\t----\t----\t---\t-----\t----\t-----\t----\t-----\t----',
      '901\t45.0\t0.0\t0.0\t12.0\t1.0\t0.8\t0.9\t7.2\t0\t1.414\t10.0\t55.0\t200.0\t450000\t900000',
    ].join('\n'),
  );

  // Anderson 2014 WISE H II: one inner H II region at l=315, b=0, Dist=1.4 kpc (x=+0.99, y=-0.99, z=0)
  const andersonPath = path.join(dir, 'anderson.tsv');
  fs.writeFileSync(
    andersonPath,
    [
      'WISE\tCl\tGLON\tGLAT\tRad\tHIIName\tName\tVi1\tVm1\tDist\te_Dist\tMeth',
      '----\t--\t----\t----\t---\t-------\t----\t---\t---\t----\t------\t----',
      'G315.0+0.0\tK\t315.0\t0.0\t1800\tInnerHII\tInnerHII\t-20.0\t\t1.40\t0.10\tP',
    ].join('\n'),
  );

  // Chen 2020 molecular cloud at l=270, b=0, d0=800 pc (x=0, y=-0.8, z=0)
  const chenPath = path.join(dir, 'chen.tsv');
  fs.writeFileSync(
    chenPath,
    [
      'ID\tGLON\tGLAT\tr\td0\te_d0\tdeltad\tM',
      '--\t----\t----\t-\t--\t----\t------\t-',
      '55\t270.0\t0.0\t45.0\t800\t35\t40\t95000',
    ].join('\n'),
  );

  return {
    edenhofer1kpcPath: eden1Path,
    edenhofer2kpcPath: eden2Path,
    vergelyLallementVotPath: votPath,
    oneillLocalBubblePath: oneillPath,
    cahlonTable1Path: cahlonT1Path,
    cahlonPositionsPath: cahlonPosPath,
    konietzkaModelPath,
    konietzkaCoPath,
    zuckerHandbookPath: zuckerPath,
    redfieldClicTarPath: tarPath,
    gaiaStarGridCsvPath: gaiaPath,
    reidMasersTsvPath: reidPath,
    mivilleCoTsvPath: mivillePath,
    andersonHiiTsvPath: andersonPath,
    chenCloudsTsvPath: chenPath,
  };
}

describe('galaxyField (two-regime GALX v2 dual-LOD synthesis)', () => {
  const tempDirs: string[] = [];
  let sharedDir = '';
  let sharedResult: EmpiricalGalaxyFieldsResult | null = null;

  function makeTempDir(): string {
    const dir = fs.mkdtempSync(path.join('/tmp', 'starmap-test-field-'));
    tempDirs.push(dir);
    return dir;
  }

  beforeAll(() => {
    sharedDir = fs.mkdtempSync(path.join('/tmp', 'starmap-test-field-shared-'));
    const paths = createSyntheticEmpiricalFixtures(sharedDir);
    sharedResult = buildEmpiricalGalaxyFields(paths);
  }, 60_000);

  afterAll(() => {
    if (sharedDir && fs.existsSync(sharedDir)) {
      fs.rmSync(sharedDir, { recursive: true, force: true });
    }
  });

  afterEach(() => {
    for (const dir of tempDirs) {
      if (fs.existsSync(dir)) {
        fs.rmSync(dir, { recursive: true, force: true });
      }
    }
    tempDirs.length = 0;
  });

  it('hard-fails when any required empirical dataset is missing or empty', () => {
    const dir = makeTempDir();
    const paths = createSyntheticEmpiricalFixtures(dir);
    fs.unlinkSync(paths.chenCloudsTsvPath);
    expect(() => buildEmpiricalGalaxyFields(paths)).toThrow();
  });

  it('builds CRC32-verified dual-LOD GALX v2 binaries covering all 13 empirical sources', () => {
    const result = sharedResult!;

    expect(result.sourceDigestBitmask).toBe(ALL_EMPIRICAL_GALAXY_SOURCES_MASK);
    expect(result.sourceDigestBitmask).toBe(0x1fff);

    const decodedMacro = decodeGalaxyField(result.macroBuffer);
    const decodedLocal = decodeGalaxyField(result.localBuffer);

    expect(decodedMacro.dims).toEqual(MACRO_FIELD_DIMS);
    expect(decodedMacro.boundsKpc).toEqual(MACRO_FIELD_BOUNDS_KPC);
    expect(decodedMacro.sourceDigestBitmask).toBe(ALL_EMPIRICAL_GALAXY_SOURCES_MASK);
    expect(decodedMacro.flags).toBe(
      GALAXY_FIELD_FLAG_SYMMETRIC_MIDPLANE | GALAXY_FIELD_FLAG_EMPIRICAL_INNER,
    );

    expect(decodedLocal.dims).toEqual(LOCAL_FIELD_DIMS);
    expect(decodedLocal.boundsKpc).toEqual(LOCAL_FIELD_BOUNDS_KPC);
    expect(decodedLocal.sourceDigestBitmask).toBe(ALL_EMPIRICAL_GALAXY_SOURCES_MASK);

    // Every voxel alpha byte is strictly one of 0, 85, 170, 255 and zero iff RGB === 0
    let invalidAlphaCount = 0;
    let invalidZeroRuleCount = 0;
    for (const payload of [decodedMacro, decodedLocal]) {
      const voxels = payload.voxels;
      for (let i = 0; i < voxels.length; i += 4) {
        const r = voxels[i]!;
        const g = voxels[i + 1]!;
        const b = voxels[i + 2]!;
        const a = voxels[i + 3]!;
        if (
          a !== GALAXY_CONFIDENCE_EMPTY &&
          a !== GALAXY_CONFIDENCE_PROJECTED &&
          a !== GALAXY_CONFIDENCE_CANDIDATE &&
          a !== GALAXY_CONFIDENCE_CONFIRMED
        ) {
          invalidAlphaCount++;
        }
        const isRgbZero = r === 0 && g === 0 && b === 0;
        if ((isRgbZero && a !== GALAXY_CONFIDENCE_EMPTY) || (!isRgbZero && a === GALAXY_CONFIDENCE_EMPTY)) {
          invalidZeroRuleCount++;
        }
      }
    }
    expect(invalidAlphaCount).toBe(0);
    expect(invalidZeroRuleCount).toBe(0);

    // Extract midplane slice at Z = 0 without errors
    const slice = extractMidplaneSlice(decodedMacro, 128, 128);
    expect(slice.rgba).toHaveLength(128 * 128 * 4);
  });

  it('enforces O Neill Local Bubble evacuation at Sol, empirical cavities <= 3.5 kpc, and zero fake cavities > 3.5 kpc', () => {
    const { localField, macroField } = sharedResult!;

    // Sol [0, 0, 0] is inside O'Neill Local Bubble (d_inner = 160 pc) -> high B cavity, A = 255
    const solRgba = sampleGalaxyFieldTrilinear(localField, 0, 0, 0);
    expect(solRgba[2]!).toBeGreaterThan(0.7);
    expect(solRgba[3]!).toBeCloseTo(1.0, 2);

    // Deep dust-free Lallement sightline toward l=135, b=0 at r=2.3 kpc ([-1.626, 1.626, 0]) -> empirical cavity
    const deepCavityRgba = sampleGalaxyFieldTrilinear(localField, -1.626, 1.626, 0);
    expect(deepCavityRgba[2]!).toBeGreaterThan(0.15);

    // Inverted Edenhofer extinction cavity toward l=67.5, b=0 at r=0.5 kpc -> B > 0.3, A = 255
    const edenCavityRgba = sampleGalaxyFieldTrilinear(
      localField,
      0.5 * Math.cos(67.5 * (Math.PI / 180)),
      0.5 * Math.sin(67.5 * (Math.PI / 180)),
      0,
    );
    expect(edenCavityRgba[2]!).toBeGreaterThan(0.3);
    expect(edenCavityRgba[3]!).toBeCloseTo(1.0, 2);

    // Strictly zero cavities beyond rSol > 3.5 kpc in macroField
    const { dims, boundsKpc, voxels } = macroField;
    let outerCavityVoxels = 0;
    for (let iz = 0; iz < dims.nz; iz++) {
      const zKpc = boundsKpc.zMin + (iz / (dims.nz - 1)) * (boundsKpc.zMax - boundsKpc.zMin);
      for (let iy = 0; iy < dims.ny; iy++) {
        const yKpc = boundsKpc.yMin + (iy / (dims.ny - 1)) * (boundsKpc.yMax - boundsKpc.yMin);
        for (let ix = 0; ix < dims.nx; ix++) {
          const xKpc = boundsKpc.xMin + (ix / (dims.nx - 1)) * (boundsKpc.xMax - boundsKpc.xMin);
          if (Math.hypot(xKpc, yKpc, zKpc) > 3.5 && voxels[(ix + dims.nx * (iy + dims.ny * iz)) * 4 + 2]! !== 0) {
            outerCavityVoxels++;
          }
        }
      }
    }
    expect(outerCavityVoxels).toBe(0);
  });

  it('preserves full-disc empirical cloud splats inside 5 kpc (zero inner suppression) and tags un-splatted far disc as A = 85 projected', () => {
    const { localField, macroField } = sharedResult!;

    // Miville CO cloud placed at (1.0, 1.0, 0) kpc (rSol = 1.414 kpc) -> must appear strongly in G in BOTH grids
    const mivilleLocal = sampleGalaxyFieldTrilinear(localField, 1.0, 1.0, 0);
    const mivilleMacro = sampleGalaxyFieldTrilinear(macroField, 1.0, 1.0, 0);
    expect(mivilleLocal[1]!).toBeGreaterThan(0.35);
    expect(mivilleMacro[1]!).toBeGreaterThan(0.25);

    // Anderson H II placed at (0.99, -0.99, 0) kpc (rSol = 1.40 kpc) -> must appear in G with confirmed A = 255
    const andersonLocal = sampleGalaxyFieldTrilinear(localField, 0.99, -0.99, 0);
    expect(andersonLocal[1]!).toBeGreaterThan(0.3);

    // Sgr A* at [8.178, 0, 0] has no empirical splat in synthetic fixtures -> peak R stars, A = 85 (projected)
    const { dims, boundsKpc, voxels } = macroField;
    const ixSgr = Math.round(((8.178 - boundsKpc.xMin) / (boundsKpc.xMax - boundsKpc.xMin)) * (dims.nx - 1));
    const iySgr = Math.round(((0 - boundsKpc.yMin) / (boundsKpc.yMax - boundsKpc.yMin)) * (dims.ny - 1));
    const izMid = Math.floor(dims.nz / 2);
    const sgrOffset = (ixSgr + dims.nx * (iySgr + dims.ny * izMid)) * 4;
    expect(voxels[sgrOffset]!).toBeGreaterThan(180);
    expect(voxels[sgrOffset + 3]!).toBe(GALAXY_CONFIDENCE_PROJECTED);

    // Confirmed Reid 2019 maser W49N in far disc upgrades A to 255 (confirmed)
    const w49x = 11.111 * Math.cos(43.16 * (Math.PI / 180));
    const w49y = 11.111 * Math.sin(43.16 * (Math.PI / 180));
    const w49Rgba = sampleGalaxyFieldTrilinear(macroField, w49x, w49y, 0);
    expect(w49Rgba[0]!).toBeGreaterThan(0.15);
    expect(w49Rgba[1]!).toBeGreaterThan(0.2);
    expect(w49Rgba[3]!).toBeGreaterThan(0.65);

    expect(sharedResult!.empiricalCounts.reidMasers).toBe(1);
    expect(sharedResult!.empiricalCounts.mivilleCoClouds).toBe(1);
    expect(sharedResult!.empiricalCounts.andersonHiiRegions).toBe(1);
    expect(sharedResult!.empiricalCounts.chenClouds).toBe(1);
  });

  it('assigns empirical confidence to low-density inner Gaia voxels quantising to rByte = 1', () => {
    const dir = makeTempDir();
    const paths = createSyntheticEmpiricalFixtures(dir);
    writeSyntheticEdenhoferFits(paths.edenhofer1kpcPath, [150, 1250], 2, () => 0);
    writeSyntheticEdenhoferFits(paths.edenhofer2kpcPath, [1100, 2000], 2, () => 0);

    const hpxLocal = galacticLbToIcrsHpx5(0.0, 0.0);
    // Choose a voxel in localField inside rSol in [1.5, 1.6) with |b| > 18 deg (zero Vergely check) and z > 0.35 (zero Edenhofer cavity)
    const hpxTest = galacticLbToIcrsHpx5(0.0, 25.0);
    const { thetaRad: thetaEq, phiRad: phiEq } = pixToAngNest(32, hpxTest);
    const raHours = (phiEq * 12) / Math.PI;
    const decDeg = 90 - (thetaEq * 180) / Math.PI;
    const [gx, gy, gz] = equatorialToGalacticCartesian(raHours, decDeg, 1);
    const lIcrs = ((Math.atan2(gy, gx) * 180) / Math.PI + 360) % 360;
    const bIcrs = (Math.asin(Math.max(-1, Math.min(1, gz))) * 180) / Math.PI;
    const galHpx = galacticLbToHealpixNest(32, lIcrs, bIcrs);
    const { lDeg: lCenter, bDeg: bCenter } = healpixNestToGalacticLb(32, galHpx);
    const lRad = (lCenter * Math.PI) / 180;
    const bRad = (bCenter * Math.PI) / 180;
    const targetR = 1.55;
    const tx = targetR * Math.cos(bRad) * Math.cos(lRad);
    const ty = targetR * Math.cos(bRad) * Math.sin(lRad);
    const tz = targetR * Math.sin(bRad);
    const fastLocalDims = { nx: 41, ny: 41, nz: 17 } as const;
    const ix = Math.round(
      ((tx - LOCAL_FIELD_BOUNDS_KPC.xMin) / (LOCAL_FIELD_BOUNDS_KPC.xMax - LOCAL_FIELD_BOUNDS_KPC.xMin)) *
        (fastLocalDims.nx - 1),
    );
    const iy = Math.round(
      ((ty - LOCAL_FIELD_BOUNDS_KPC.yMin) / (LOCAL_FIELD_BOUNDS_KPC.yMax - LOCAL_FIELD_BOUNDS_KPC.yMin)) *
        (fastLocalDims.ny - 1),
    );
    const iz = Math.round(
      ((tz - LOCAL_FIELD_BOUNDS_KPC.zMin) / (LOCAL_FIELD_BOUNDS_KPC.zMax - LOCAL_FIELD_BOUNDS_KPC.zMin)) *
        (fastLocalDims.nz - 1),
    );
    const vx =
      LOCAL_FIELD_BOUNDS_KPC.xMin +
      (ix / (fastLocalDims.nx - 1)) * (LOCAL_FIELD_BOUNDS_KPC.xMax - LOCAL_FIELD_BOUNDS_KPC.xMin);
    const vy =
      LOCAL_FIELD_BOUNDS_KPC.yMin +
      (iy / (fastLocalDims.ny - 1)) * (LOCAL_FIELD_BOUNDS_KPC.yMax - LOCAL_FIELD_BOUNDS_KPC.yMin);
    const vz =
      LOCAL_FIELD_BOUNDS_KPC.zMin +
      (iz / (fastLocalDims.nz - 1)) * (LOCAL_FIELD_BOUNDS_KPC.zMax - LOCAL_FIELD_BOUNDS_KPC.zMin);
    const rTest = Math.hypot(vx, vy, vz);
    const distBinTest = Math.floor(rTest * 10);
    const dv3 = Math.pow(0.4, 3) - Math.pow(0.3, 3);
    const dvTest = Math.pow((distBinTest + 1) * 0.1, 3) - Math.pow(distBinTest * 0.1, 3);
    const starCount3 = 100_000;
    const starCountTest = Math.round((0.00392 / 1.09) * (dvTest / dv3) * starCount3);
    fs.writeFileSync(
      paths.gaiaStarGridCsvPath,
      [
        'hpx5,dist_bin,glon,glat,star_count',
        `${hpxLocal},3,0.0,0.0,${starCount3}`,
        `${hpxTest},${distBinTest},${lIcrs.toFixed(4)},${bIcrs.toFixed(4)},${starCountTest}`,
      ].join('\n'),
    );

    const res = buildEmpiricalGalaxyFields(paths, {
      macroDims: { nx: 9, ny: 9, nz: 5 },
      localDims: fastLocalDims,
    });
    const { dims, voxels } = res.localField;
    const off = (ix + dims.nx * (iy + dims.ny * iz)) * 4;
    expect(voxels[off]).toBe(1);
    expect(voxels[off + 1]).toBe(0);
    expect(voxels[off + 2]).toBe(0);
    expect(voxels[off + 3]).toBe(GALAXY_CONFIDENCE_CONFIRMED);
  });

  it('preserves PoC-calibrated spiral-arm contrast (>= 0.25) across both Solar Quadrant and far disc, Local Bubble hollow, and 3-regime confidence', { timeout: 15_000 }, () => {
    const dir = makeTempDir();
    const paths = createSyntheticEmpiricalFixtures(dir);
    writeSyntheticEdenhoferFits(paths.edenhofer1kpcPath, [150, 500, 900, 1250], 2, () => 0.00045);
    writeSyntheticEdenhoferFits(paths.edenhofer2kpcPath, [1100, 1500, 2000], 2, () => 0.00045);

    const nsideSmall = 2;
    const npixSmall = nsideToNpix(nsideSmall);
    const votRows: string[] = [];
    for (let p = 0; p < npixSmall; p++) {
      const { lDeg, bDeg } = healpixNestToGalacticLb(nsideSmall, p);
      votRows.push(`<TR><TD>${lDeg.toFixed(3)}</TD><TD>${bDeg.toFixed(3)}</TD><TD>${p}</TD><TD>350.0</TD></TR>`);
    }
    fs.writeFileSync(
      paths.vergelyLallementVotPath,
      `<VOTABLE><RESOURCE><TABLE><FIELD name="l" datatype="double"/><FIELD name="b" datatype="double"/><FIELD name="hpx" datatype="long"/><FIELD name="dist" datatype="float"/><DATA><TABLEDATA>${votRows.join('')}</TABLEDATA></DATA></TABLE></RESOURCE></VOTABLE>`,
    );

    const result = buildEmpiricalGalaxyFields(paths);
    const { macroField } = result;

    const sol = sampleGalaxyFieldTrilinear(macroField, 0, 0, 0);
    const sgrA = sampleGalaxyFieldTrilinear(macroField, 8.178, 0, 0);
    const barMajor = sampleGalaxyFieldTrilinear(macroField, 6.84, 0.68, 0);
    const barMinor = sampleGalaxyFieldTrilinear(macroField, 7.5, -1.34, 0);
    expect(sgrA[0]!).toBeGreaterThanOrEqual(0.9);
    expect(barMajor[0]! - barMinor[0]!).toBeGreaterThanOrEqual(0.5);

    const solarPerseus = sampleGalaxyFieldTrilinear(macroField, -1.5, 1.4, 0);
    const solarLocal = sampleGalaxyFieldTrilinear(macroField, 0.019, 1.292, 0);
    const solarSagCrest = sampleGalaxyFieldTrilinear(macroField, 1.0, -1.8, 0);
    const solarSagLandmark = sampleGalaxyFieldTrilinear(macroField, 1.4, -1.8, 0);
    const solarTroughInner = sampleGalaxyFieldTrilinear(macroField, 0.85, 1.15, 0);
    const solarTroughOuter = sampleGalaxyFieldTrilinear(macroField, -3.2, -0.5, 0);

    for (const crest of [solarPerseus, solarLocal, solarSagCrest, solarSagLandmark]) {
      expect(crest[0]!).toBeGreaterThanOrEqual(0.46);
      expect(crest[0]!).toBeLessThanOrEqual(0.84);
      expect(crest[3]!).toBeCloseTo(1.0, 2);
    }
    expect(solarTroughInner[0]!).toBeGreaterThanOrEqual(0.06);
    expect(solarTroughInner[0]!).toBeLessThanOrEqual(0.24);
    expect(solarTroughOuter[0]!).toBeGreaterThanOrEqual(0.06);
    expect(solarTroughOuter[0]!).toBeLessThanOrEqual(0.24);

    expect(solarPerseus[0]! - solarTroughInner[0]!).toBeGreaterThanOrEqual(0.28);
    expect(solarLocal[0]! - solarTroughInner[0]!).toBeGreaterThanOrEqual(0.28);
    expect(solarSagCrest[0]! - solarTroughInner[0]!).toBeGreaterThanOrEqual(0.28);
    expect(solarSagLandmark[0]! - solarTroughOuter[0]!).toBeGreaterThanOrEqual(0.28);
    expect(solarLocal[0]! - sol[0]!).toBeGreaterThanOrEqual(0.35);

    const midScutum = sampleGalaxyFieldTrilinear(macroField, 3.658, 1.918, 0);
    const midNorma = sampleGalaxyFieldTrilinear(macroField, 3.936, 1.378, 0);
    expect(midScutum[0]!).toBeGreaterThanOrEqual(0.46);
    expect(midScutum[0]!).toBeLessThanOrEqual(0.84);
    expect(midNorma[0]!).toBeGreaterThanOrEqual(0.46);
    expect(midNorma[0]!).toBeLessThanOrEqual(0.84);
    expect(midScutum[3]!).toBeCloseTo(GALAXY_CONFIDENCE_CANDIDATE / 255, 2);
    expect(midNorma[3]!).toBeCloseTo(GALAXY_CONFIDENCE_CANDIDATE / 255, 2);

    const farPerseus = sampleGalaxyFieldTrilinear(macroField, 2.09, -10.55, 0);
    const farScutum = sampleGalaxyFieldTrilinear(macroField, 12.77, -7.96, 0);
    const farScutumLine = sampleGalaxyFieldTrilinear(macroField, 20.16, 0, 0);
    const farTroughSouth = sampleGalaxyFieldTrilinear(macroField, 13.73, -9.61, 0);
    const farTroughNorth = sampleGalaxyFieldTrilinear(macroField, 12.28, 7.1, 0);

    for (const farCrest of [farPerseus, farScutum, farScutumLine]) {
      expect(farCrest[0]!).toBeGreaterThanOrEqual(0.46);
      expect(farCrest[0]!).toBeLessThanOrEqual(0.84);
      expect(farCrest[3]!).toBeCloseTo(GALAXY_CONFIDENCE_PROJECTED / 255, 2);
    }
    expect(farTroughSouth[0]!).toBeGreaterThanOrEqual(0.06);
    expect(farTroughSouth[0]!).toBeLessThanOrEqual(0.24);
    expect(farTroughNorth[0]!).toBeGreaterThanOrEqual(0.06);
    expect(farTroughNorth[0]!).toBeLessThanOrEqual(0.24);

    expect(farPerseus[0]! - farTroughSouth[0]!).toBeGreaterThanOrEqual(0.28);
    expect(farScutum[0]! - farTroughSouth[0]!).toBeGreaterThanOrEqual(0.28);
    expect(farScutumLine[0]! - farTroughNorth[0]!).toBeGreaterThanOrEqual(0.28);
    expect(sgrA[3]!).toBeCloseTo(GALAXY_CONFIDENCE_PROJECTED / 255, 2);
  });
});
