import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  createSyntheticFitsCube3D,
  loadFitsCube3D,
  parseFitsCube3D,
  parseFitsHeader,
  sampleFitsCube3D,
} from './fitsCubeReader';

const tempDirs: string[] = [];

function makeTempDir(prefix: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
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

describe('parseFitsHeader', () => {
  it('parses single-block and multi-block 2880-byte FITS headers until END', () => {
    const extraCards = Array.from({ length: 40 }, (_, i) =>
      `COMMENT Synthetic padding card ${i + 1}`.padEnd(80, ' '),
    );
    const fitsBuffer = createSyntheticFitsCube3D({
      nx: 2,
      ny: 2,
      nz: 2,
      bitpix: -32,
      crpix: [1, 1, 1],
      crval: [-0.5, -0.5, -0.2],
      cdelt: [0.5, 0.5, 0.2],
      cunit: ['kpc', 'kpc', 'kpc'],
      extraCards,
      valueAt: () => 1.0,
    });

    const parsed = parseFitsHeader(fitsBuffer);
    // >36 cards (header + 40 comments + END) must span 2 * 2880 bytes = 5760 bytes
    expect(parsed.dataOffset).toBe(5760);
    expect(parsed.cards.SIMPLE).toBe(true);
    expect(parsed.cards.BITPIX).toBe(-32);
    expect(parsed.cards.NAXIS).toBe(3);
    expect(parsed.cards.NAXIS1).toBe(2);
    expect(parsed.cards.NAXIS2).toBe(2);
    expect(parsed.cards.NAXIS3).toBe(2);
    expect(parsed.cards.CUNIT1).toBe('kpc');
  });

  it('parses string quotes, D-exponent numbers, booleans, and inline comments', () => {
    const cards = [
      "SIMPLE  =                    T / Standard FITS format",
      "BITPIX  =                  -64 / Double precision",
      "NAXIS   =                    3",
      "NAXIS1  =                    1",
      "NAXIS2  =                    1",
      "NAXIS3  =                    1",
      "CRVAL1  =     -5.0000000000D+0 / Fortran double exponent",
      "CUNIT1  = 'PC      '           / Case-preserved trimmed unit",
      "AUTHOR  = 'O''Neill et al.'   / Escaped FITS single quote",
      "FLAG    =                    F / Boolean false card",
      "COMMENT Ignore this commentary line",
      "HISTORY Ignore this history line",
      "END",
    ];
    const headerBlock = Buffer.alloc(2880, 0x20);
    cards.forEach((card, index) => {
      headerBlock.write(card.padEnd(80, ' ').slice(0, 80), index * 80, 80, 'ascii');
    });

    const parsed = parseFitsHeader(headerBlock);
    expect(parsed.dataOffset).toBe(2880);
    expect(parsed.cards.SIMPLE).toBe(true);
    expect(parsed.cards.BITPIX).toBe(-64);
    expect(parsed.cards.CRVAL1).toBe(-5);
    expect(parsed.cards.CUNIT1).toBe('PC');
    expect(parsed.cards.AUTHOR).toBe("O'Neill et al.");
    expect(parsed.cards.FLAG).toBe(false);
  });

  it('rejects truncated headers or headers missing END', () => {
    expect(() => parseFitsHeader(Buffer.alloc(1024, 0x20))).toThrow(/header/i);

    const noEnd = Buffer.alloc(2880, 0x20);
    noEnd.write('SIMPLE  =                    T'.padEnd(80, ' '), 0, 80, 'ascii');
    expect(() => parseFitsHeader(noEnd)).toThrow(/END/i);
  });
});

describe('parseFitsCube3D', () => {
  it('decodes BITPIX = -32 big-endian voxels in Fortran order and applies BSCALE/BZERO', () => {
    const buffer = createSyntheticFitsCube3D({
      nx: 3,
      ny: 2,
      nz: 2,
      bitpix: -32,
      bscale: 2.5,
      bzero: 1.0,
      crpix: [1, 1, 1],
      crval: [0, 0, 0],
      cdelt: [0.5, 0.5, 0.5],
      cunit: ['kpc', 'kpc', 'kpc'],
      valueAt: (ix, iy, iz) => ix + 10 * iy + 100 * iz,
    });

    const cube = parseFitsCube3D(buffer);
    expect(cube.nx).toBe(3);
    expect(cube.ny).toBe(2);
    expect(cube.nz).toBe(2);
    expect(cube.bitpix).toBe(-32);
    expect(cube.bscale).toBe(2.5);
    expect(cube.bzero).toBe(1.0);
    expect(cube.data).toBeInstanceOf(Float32Array);
    expect(cube.data.length).toBe(12);

    // Check Fortran index = ix + nx * (iy + ny * iz)
    const idx = 2 + 3 * (1 + 2 * 1); // raw = 2 + 10 + 100 = 112 -> 112 * 2.5 + 1 = 281
    expect(cube.data[idx]).toBeCloseTo(281, 5);
  });

  it('decodes BITPIX = -64 big-endian voxels and preserves NaN for missing voxels', () => {
    const buffer = createSyntheticFitsCube3D({
      nx: 2,
      ny: 2,
      nz: 1,
      bitpix: -64,
      bscale: 0.5,
      bzero: -2.0,
      crpix: [1, 1, 1],
      crval: [-1, -1, 0],
      cdelt: [2, 2, 1],
      cunit: ['kpc', 'kpc', 'kpc'],
      values: [10, Number.NaN, Number.POSITIVE_INFINITY, 20],
    });

    const cube = parseFitsCube3D(buffer);
    expect(cube.bitpix).toBe(-64);
    expect(cube.data[0]).toBeCloseTo(3.0, 5);
    expect(Number.isNaN(cube.data[1])).toBe(true);
    expect(Number.isNaN(cube.data[2])).toBe(true);
    expect(cube.data[3]).toBeCloseTo(8.0, 5);
  });

  it('converts pc WCS coordinates (explicit CUNIT="pc" or omitted |CDELT|>=1) to kpc', () => {
    const explicitPc = createSyntheticFitsCube3D({
      nx: 3,
      ny: 3,
      nz: 3,
      bitpix: -32,
      crpix: [2, 2, 2],
      crval: [0, 0, 0],
      cdelt: [50, 50, 20],
      cunit: ['PC', 'pc', 'Pc'],
      valueAt: () => 1,
    });
    const cubePc = parseFitsCube3D(explicitPc);
    expect(cubePc.boundsMinKpc[0]).toBeCloseTo(-0.05, 6);
    expect(cubePc.boundsMaxKpc[0]).toBeCloseTo(0.05, 6);
    expect(cubePc.boundsMinKpc[2]).toBeCloseTo(-0.02, 6);
    expect(cubePc.boundsMaxKpc[2]).toBeCloseTo(0.02, 6);

    const inferredPc = createSyntheticFitsCube3D({
      nx: 5,
      ny: 5,
      nz: 3,
      bitpix: -32,
      crpix: [3, 3, 2],
      crval: [0, 0, 0],
      cdelt: [20, 20, 10],
      valueAt: () => 1,
    });
    const cubeInferred = parseFitsCube3D(inferredPc);
    expect(cubeInferred.boundsMinKpc[0]).toBeCloseTo(-0.04, 6);
    expect(cubeInferred.boundsMaxKpc[0]).toBeCloseTo(0.04, 6);
    expect(cubeInferred.boundsMinKpc[2]).toBeCloseTo(-0.01, 6);
    expect(cubeInferred.boundsMaxKpc[2]).toBeCloseTo(0.01, 6);
  });

  it('keeps kpc WCS coordinates unscaled and applies fallbackBoundsKpc when WCS is omitted', () => {
    const kpcCube = parseFitsCube3D(
      createSyntheticFitsCube3D({
        nx: 3,
        ny: 3,
        nz: 3,
        bitpix: -32,
        crpix: [1, 1, 1],
        crval: [-1.0, -2.0, -0.4],
        cdelt: [1.0, 2.0, 0.4],
        cunit: ['kpc', 'KPC', 'kpc'],
        valueAt: () => 1,
      }),
    );
    expect(kpcCube.boundsMinKpc).toEqual([-1.0, -2.0, -0.4]);
    expect(kpcCube.boundsMaxKpc).toEqual([1.0, 2.0, 0.4]);

    const noWcsBuffer = createSyntheticFitsCube3D({
      nx: 11,
      ny: 11,
      nz: 5,
      bitpix: -32,
      omitWcs: true,
      valueAt: (ix, iy, iz) => ix + iy + iz,
    });
    expect(() => parseFitsCube3D(noWcsBuffer)).toThrow(/WCS|fallbackBoundsKpc/i);

    const fallbackCube = parseFitsCube3D(noWcsBuffer, {
      fallbackBoundsKpc: {
        min: [-5, -5, -0.4],
        max: [5, 5, 0.4],
      },
    });
    expect(fallbackCube.boundsMinKpc).toEqual([-5, -5, -0.4]);
    expect(fallbackCube.boundsMaxKpc).toEqual([5, 5, 0.4]);
    expect(fallbackCube.axes[0].cdeltKpc).toBeCloseTo(1.0, 6);
    expect(fallbackCube.axes[2].cdeltKpc).toBeCloseTo(0.2, 6);
  });

  it('rejects SIMPLE=F, non-3D NAXIS, unsupported BITPIX, unsupported CUNIT, and truncated payloads', () => {
    const notSimple = createSyntheticFitsCube3D({
      nx: 2,
      ny: 2,
      nz: 2,
      bitpix: -32,
      extraCards: ['SIMPLE  =                    F'.padEnd(80, ' ')],
      valueAt: () => 0,
    });
    expect(() => parseFitsCube3D(notSimple)).toThrow(/SIMPLE/i);

    const wrongAxis = createSyntheticFitsCube3D({
      nx: 2,
      ny: 2,
      nz: 2,
      bitpix: -32,
      extraCards: ['NAXIS   =                    2'.padEnd(80, ' ')],
      valueAt: () => 0,
    });
    expect(() => parseFitsCube3D(wrongAxis)).toThrow(/NAXIS/i);

    const badBitpix = createSyntheticFitsCube3D({
      nx: 2,
      ny: 2,
      nz: 2,
      bitpix: -32,
      extraCards: ['BITPIX  =                   16'.padEnd(80, ' ')],
      valueAt: () => 0,
    });
    expect(() => parseFitsCube3D(badBitpix)).toThrow(/BITPIX/i);

    const badUnit = createSyntheticFitsCube3D({
      nx: 2,
      ny: 2,
      nz: 2,
      bitpix: -32,
      cunit: ['deg', 'kpc', 'kpc'],
      valueAt: () => 0,
    });
    expect(() => parseFitsCube3D(badUnit)).toThrow(/CUNIT1/i);

    const valid = createSyntheticFitsCube3D({
      nx: 4,
      ny: 4,
      nz: 4,
      bitpix: -32,
      crpix: [1, 1, 1],
      crval: [0, 0, 0],
      cdelt: [0.1, 0.1, 0.1],
      cunit: ['kpc', 'kpc', 'kpc'],
      valueAt: () => 1,
    });
    const truncated = valid.subarray(0, 2880 + 16);
    expect(() => parseFitsCube3D(truncated)).toThrow(/truncated|payload/i);
  });

  it('decodes Uint8Array subarrays with non-zero byteOffset and supports negative CDELT & single-slice axes', () => {
    const rawBuf = createSyntheticFitsCube3D({
      nx: 3,
      ny: 2,
      nz: 1,
      bitpix: -64,
      crpix: [1, 1, 1],
      crval: [1, 0, 0.2],
      cdelt: [-1, 1, 0.1],
      cunit: ['kpc', 'kpc', 'kpc'],
      valueAt: (ix, iy) => (1 - ix) * 10 + iy * 5,
    });

    const padded = new Uint8Array(rawBuf.byteLength + 17);
    padded.set(rawBuf, 17);
    const sliced = padded.subarray(17);

    const cube = parseFitsCube3D(sliced);
    expect(cube.boundsMinKpc).toEqual([-1, 0, 0.2]);
    expect(cube.boundsMaxKpc).toEqual([1, 1, 0.2]);
    // At x = 0.5 (between ix=0 at x=1 -> 10 and ix=1 at x=0 -> 0), y = 0.5 (midway 0..5 -> +2.5), z = 0.2 -> 7.5
    expect(sampleFitsCube3D(cube, 0.5, 0.5, 0.2)).toBeCloseTo(7.5, 5);
  });
});

describe('sampleFitsCube3D', () => {
  it('samples exact voxel centres, linear midpoints, and out-of-bounds coordinates', () => {
    // Linear scalar field f(x, y, z) = 2x + 3y + 5z
    const cube = parseFitsCube3D(
      createSyntheticFitsCube3D({
        nx: 3,
        ny: 3,
        nz: 3,
        bitpix: -64,
        crpix: [2, 2, 2],
        crval: [0, 0, 0],
        cdelt: [1, 1, 1],
        cunit: ['kpc', 'kpc', 'kpc'],
        valueAt: (ix, iy, iz) => {
          const x = ix - 1;
          const y = iy - 1;
          const z = iz - 1;
          return 2 * x + 3 * y + 5 * z;
        },
      }),
    );

    // Exact voxel centres
    expect(sampleFitsCube3D(cube, -1, -1, -1)).toBeCloseTo(-10, 5);
    expect(sampleFitsCube3D(cube, 0, 0, 0)).toBeCloseTo(0, 5);
    expect(sampleFitsCube3D(cube, 1, 1, 1)).toBeCloseTo(10, 5);

    // Midpoint & arbitrary interior coordinate
    expect(sampleFitsCube3D(cube, 0.5, 0.5, 0.5)).toBeCloseTo(5.0, 5);
    expect(sampleFitsCube3D(cube, -0.25, 0.75, 0.5)).toBeCloseTo(
      2 * -0.25 + 3 * 0.75 + 5 * 0.5,
      5,
    );

    // Out-of-bounds & non-finite coordinates
    expect(sampleFitsCube3D(cube, -1.001, 0, 0)).toBeNull();
    expect(sampleFitsCube3D(cube, 0, 1.001, 0)).toBeNull();
    expect(sampleFitsCube3D(cube, 0, 0, 1.5)).toBeNull();
    expect(sampleFitsCube3D(cube, Number.NaN, 0, 0)).toBeNull();
  });

  it('ignores individual NaN corners via weighted average and returns null if all contributing corners are NaN', () => {
    const cube = parseFitsCube3D(
      createSyntheticFitsCube3D({
        nx: 2,
        ny: 2,
        nz: 2,
        bitpix: -32,
        crpix: [1, 1, 1],
        crval: [0, 0, 0],
        cdelt: [1, 1, 1],
        cunit: ['kpc', 'kpc', 'kpc'],
        // Fortran order: ix + 2 * (iy + 2 * iz)
        // (0,0,0)=10, (1,0,0)=NaN, (0,1,0)=20, (1,1,0)=20, z=1 all NaN
        values: [
          10,
          Number.NaN,
          20,
          20,
          Number.NaN,
          Number.NaN,
          Number.NaN,
          Number.NaN,
        ],
      }),
    );

    // At (0.5, 0, 0), weights: (0,0,0)=0.5, (1,0,0)=0.5 (NaN) -> 10
    expect(sampleFitsCube3D(cube, 0.5, 0, 0)).toBeCloseTo(10, 5);
    // At (0.5, 0.5, 0), weights on z=0: (0,0,0)=0.25*10, (1,0,0)=NaN, (0,1,0)=0.25*20, (1,1,0)=0.25*20
    // Valid sum = 2.5 + 5 + 5 = 12.5, valid weight = 0.75 -> 16.666667
    expect(sampleFitsCube3D(cube, 0.5, 0.5, 0)).toBeCloseTo(12.5 / 0.75, 5);
    // At z=1, all z=1 corners are NaN
    expect(sampleFitsCube3D(cube, 0.5, 0.5, 1)).toBeNull();
  });
});

describe('loadFitsCube3D', () => {
  it('returns null when the file does not exist and loads a valid FITS file from disk', () => {
    const dir = makeTempDir('fits-cube-reader-');
    expect(loadFitsCube3D(path.join(dir, 'missing.fits'))).toBeNull();

    const fitsPath = path.join(dir, 'sample.fits');
    const bytes = createSyntheticFitsCube3D({
      nx: 2,
      ny: 2,
      nz: 2,
      bitpix: -32,
      crpix: [1, 1, 1],
      crval: [-50, -50, -50],
      cdelt: [100, 100, 100],
      cunit: ['pc', 'pc', 'pc'],
      valueAt: (ix, iy, iz) => ix + iy * 2 + iz * 4,
    });
    fs.writeFileSync(fitsPath, bytes);

    const loaded = loadFitsCube3D(fitsPath);
    expect(loaded).not.toBeNull();
    expect(loaded?.boundsMinKpc).toEqual([-0.05, -0.05, -0.05]);
    expect(loaded?.boundsMaxKpc).toEqual([0.05, 0.05, 0.05]);
    expect(loaded ? sampleFitsCube3D(loaded, 0, 0, 0) : null).toBeCloseTo(3.5, 5);
  });
});
