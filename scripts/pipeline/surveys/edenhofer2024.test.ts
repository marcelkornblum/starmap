import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  galacticLbToHealpixNest,
  healpixNestToGalacticLb,
  nsideToNpix,
} from '../healpix';
import { withEdenhoferHealpixSampler } from './edenhofer2024';
import {
  buildFitsHeader,
  createSurveyTempDirTracker,
  padFitsData,
} from './surveyTestHelpers';

describe('edenhofer2024', () => {
  const dirs = createSurveyTempDirTracker();

  afterEach(() => {
    dirs.cleanup();
  });

  it('hard-fails loudly on missing source files', () => {
    const dir = dirs.makeTempDir();
    const missing = path.join(dir, 'does-not-exist.fits');
    expect(() => withEdenhoferHealpixSampler(missing, () => null)).toThrow();
  });

  it('streams Edenhofer 2024 HEALPix FITS via FD slabs (< 32 MiB RAM, single sequential pass)', () => {
    const dir = dirs.makeTempDir();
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
    const dir = dirs.makeTempDir();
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
});
