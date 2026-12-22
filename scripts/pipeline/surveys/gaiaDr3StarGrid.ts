import { DEG_TO_RAD, RAD_TO_DEG } from '../../../src/config/galacticConstants';
import fs from 'node:fs';
import { equatorialToGalacticCartesian } from '../../../src/utils/astroCoordinates';
import { galacticSphericalToCartesian } from '../astroTextParsers';
import { parseCsvRowsSync } from '../csvParser';
import {
  galacticCartesianToHealpixNest,
  galacticLbToHealpixNest,
  pixToAngNest,
} from '../healpix';
import { assertNonEmptyFile, toFiniteNumber } from './surveyParserUtils';

const GAIA_NSIDE_FINE = 32;
const GAIA_NSIDE_COARSE = 16;
const GAIA_NPIX_FINE = 12 * GAIA_NSIDE_FINE * GAIA_NSIDE_FINE;
const GAIA_NPIX_COARSE = 12 * GAIA_NSIDE_COARSE * GAIA_NSIDE_COARSE;
const GAIA_OMEGA_HPX5 = (4 * Math.PI) / GAIA_NPIX_FINE;

export interface GaiaStarGridCell {
  readonly hpx5: number;
  readonly distBin: number;
  readonly rInnerKpc: number;
  readonly rOuterKpc: number;
  readonly rMidKpc: number;
  readonly glonDeg: number;
  readonly glatDeg: number;
  readonly xKpc: number;
  readonly yKpc: number;
  readonly zKpc: number;
  readonly starCount: number;
  readonly densityStarsPerKpc3: number;
}

export interface GaiaDr3StarGrid {
  readonly cells: readonly GaiaStarGridCell[];
  readonly maxDistBin: number;
  readonly nsideGrid: number;
  readonly nsideCoarse: number;
  readonly densityFine: Float32Array;
  readonly densityCoarse: Float32Array;
  readonly referenceLocalDensity: number;
  readonly maxDensity: number;
}

function icrsHealpixNestToGalacticLb(
  nside: number,
  ipix: number,
): { lDeg: number; bDeg: number } {
  const { thetaRad, phiRad } = pixToAngNest(nside, ipix);
  const decDeg = 90 - thetaRad * RAD_TO_DEG;
  let raDeg = phiRad * RAD_TO_DEG;
  if (raDeg < 0) raDeg += 360;
  const [gx, gy, gz] = equatorialToGalacticCartesian(raDeg / 15, decDeg, 1);
  let lDeg = Math.atan2(gy, gx) * RAD_TO_DEG;
  if (lDeg < 0) lDeg += 360;
  const rUnit = Math.hypot(gx, gy, gz);
  const bDeg = rUnit > 0 ? Math.asin(Math.min(1, Math.max(-1, gz / rUnit))) * RAD_TO_DEG : 0;
  return { lDeg, bDeg };
}

/** Loads Gaia DR3 3D star-count density grid CSV and normalises by shell volume Delta V. */
export function loadGaiaDr3StarGrid(csvPath: string): GaiaDr3StarGrid {
  assertNonEmptyFile(csvPath, 'Gaia DR3 3D Star-Count Grid CSV');
  const rows = parseCsvRowsSync(fs.readFileSync(csvPath, 'utf8'), ',');
  const headerRow = rows[0];
  if (!headerRow) {
    throw new Error(`Gaia DR3 star grid CSV is empty: ${csvPath}`);
  }

  const headers = headerRow.map((h) => h.trim().toLowerCase());
  const hpxIdx = headers.indexOf('hpx5');
  const binIdx = headers.indexOf('dist_bin');
  const lonIdx = headers.indexOf('glon');
  const latIdx = headers.indexOf('glat');
  const countIdx = headers.indexOf('star_count');

  const rawSourceIdx = headers.indexOf('source_id');
  const rawLIdx = headers.indexOf('l');
  const rawBIdx = headers.indexOf('b');
  const rawPlxIdx = headers.indexOf('parallax');
  const rawPlxErrIdx = headers.indexOf('parallax_error');

  const isPreBinned = hpxIdx >= 0 && binIdx >= 0 && lonIdx >= 0 && latIdx >= 0 && countIdx >= 0;
  const isRawSample =
    rawLIdx >= 0 && rawBIdx >= 0 && rawPlxIdx >= 0 && rawPlxErrIdx >= 0;

  if (!isPreBinned && !isRawSample) {
    throw new Error(
      `Gaia DR3 star grid CSV lacks required columns (hpx5/dist_bin/glon/glat/star_count or l/b/parallax/parallax_error): ${csvPath}`,
    );
  }

  const cells: GaiaStarGridCell[] = [];
  let maxDistBin = 0;

  if (isPreBinned) {
    for (let r = 1; r < rows.length; r++) {
      const row = rows[r];
      if (!row) continue;
      const hpx5 = toFiniteNumber(row[hpxIdx]);
      const distBin = toFiniteNumber(row[binIdx]);
      const rawGlonDeg = toFiniteNumber(row[lonIdx]);
      const rawGlatDeg = toFiniteNumber(row[latIdx]);
      const starCount = toFiniteNumber(row[countIdx]);

      if (
        hpx5 === null ||
        distBin === null ||
        rawGlonDeg === null ||
        rawGlatDeg === null ||
        starCount === null ||
        distBin < 0 ||
        starCount <= 0
      ) {
        continue;
      }

      // Derive exact Galactic centre from ICRS Nested Level-5 HEALPix pixel so linear SQL AVG(l) across l=0/360 never wraps
      const { lDeg: glonDeg, bDeg: glatDeg } =
        Number.isInteger(hpx5) && hpx5 >= 0 && hpx5 < GAIA_NPIX_FINE
          ? icrsHealpixNestToGalacticLb(GAIA_NSIDE_FINE, hpx5)
          : { lDeg: rawGlonDeg, bDeg: rawGlatDeg };

      const rInnerKpc = distBin * 0.1;
      const rOuterKpc = (distBin + 1) * 0.1;
      const rMidKpc = (distBin + 0.5) * 0.1;
      const deltaVKpc3 =
        (GAIA_OMEGA_HPX5 / 3) * (rOuterKpc * rOuterKpc * rOuterKpc - rInnerKpc * rInnerKpc * rInnerKpc);
      const densityStarsPerKpc3 = deltaVKpc3 > 0 ? starCount / deltaVKpc3 : 0;
      const [xKpc, yKpc, zKpc] = galacticSphericalToCartesian(glonDeg, glatDeg, rMidKpc);

      if (distBin > maxDistBin) maxDistBin = distBin;

      cells.push({
        hpx5,
        distBin,
        rInnerKpc,
        rOuterKpc,
        rMidKpc,
        glonDeg,
        glatDeg,
        xKpc,
        yKpc,
        zKpc,
        starCount,
        densityStarsPerKpc3,
      });
    }
  } else {
    const rawBins = new Map<
      string,
      { hpx5: number; distBin: number; sinLon: number; cosLon: number; sumLat: number; count: number }
    >();

    for (let r = 1; r < rows.length; r++) {
      const row = rows[r];
      if (!row) continue;
      const glon = toFiniteNumber(row[rawLIdx]);
      const glat = toFiniteNumber(row[rawBIdx]);
      const plx = toFiniteNumber(row[rawPlxIdx]);
      const plxErr = toFiniteNumber(row[rawPlxErrIdx]);

      if (
        glon === null ||
        glat === null ||
        plx === null ||
        plxErr === null ||
        plx < 0.2 ||
        plxErr <= 0 ||
        plx / plxErr < 5
      ) {
        continue;
      }

      const distKpc = 1.0 / plx;
      if (distKpc > 5.0) continue;
      const distBin = Math.floor(distKpc * 10.0);
      let hpx5: number;
      const rawSrc = rawSourceIdx >= 0 ? row[rawSourceIdx]?.trim() : undefined;
      if (rawSrc && /^\d+$/.test(rawSrc)) {
        hpx5 = Number(BigInt(rawSrc) >> 49n);
      } else {
        hpx5 = galacticLbToHealpixNest(32, glon, glat);
      }

      const key = `${hpx5}:${distBin}`;
      const lonRad = glon * DEG_TO_RAD;
      const existing = rawBins.get(key);
      if (existing) {
        existing.sinLon += Math.sin(lonRad);
        existing.cosLon += Math.cos(lonRad);
        existing.sumLat += glat;
        existing.count += 1;
      } else {
        rawBins.set(key, {
          hpx5,
          distBin,
          sinLon: Math.sin(lonRad),
          cosLon: Math.cos(lonRad),
          sumLat: glat,
          count: 1,
        });
      }
    }

    for (const acc of rawBins.values()) {
      let glonDeg = Math.atan2(acc.sinLon, acc.cosLon) * RAD_TO_DEG;
      if (glonDeg < 0) glonDeg += 360;
      const glatDeg = acc.sumLat / acc.count;
      const rInnerKpc = acc.distBin * 0.1;
      const rOuterKpc = (acc.distBin + 1) * 0.1;
      const rMidKpc = (acc.distBin + 0.5) * 0.1;
      const deltaVKpc3 =
        (GAIA_OMEGA_HPX5 / 3) * (rOuterKpc * rOuterKpc * rOuterKpc - rInnerKpc * rInnerKpc * rInnerKpc);
      const densityStarsPerKpc3 = deltaVKpc3 > 0 ? acc.count / deltaVKpc3 : 0;
      const [xKpc, yKpc, zKpc] = galacticSphericalToCartesian(glonDeg, glatDeg, rMidKpc);

      if (acc.distBin > maxDistBin) maxDistBin = acc.distBin;

      cells.push({
        hpx5: acc.hpx5,
        distBin: acc.distBin,
        rInnerKpc,
        rOuterKpc,
        rMidKpc,
        glonDeg,
        glatDeg,
        xKpc,
        yKpc,
        zKpc,
        starCount: acc.count,
        densityStarsPerKpc3,
      });
    }
  }

  if (cells.length === 0) {
    throw new Error(`Gaia DR3 star grid CSV yielded 0 valid spatial cells: ${csvPath}`);
  }

  const binCount = maxDistBin + 1;
  const fineCountSum = new Float32Array(binCount * GAIA_NPIX_FINE);
  const fineVolSum = new Float32Array(binCount * GAIA_NPIX_FINE);
  const coarseCountSum = new Float32Array(binCount * GAIA_NPIX_COARSE);
  const coarseVolSum = new Float32Array(binCount * GAIA_NPIX_COARSE);

  const localMidplaneDensities: number[] = [];
  let maxDensity = 0;

  for (const cell of cells) {
    const deltaVKpc3 =
      (GAIA_OMEGA_HPX5 / 3) *
      (Math.pow(cell.rOuterKpc, 3) - Math.pow(cell.rInnerKpc, 3));
    const finePix = galacticLbToHealpixNest(GAIA_NSIDE_FINE, cell.glonDeg, cell.glatDeg);
    const fineSlot = cell.distBin * GAIA_NPIX_FINE + finePix;
    fineCountSum[fineSlot] = (fineCountSum[fineSlot] ?? 0) + cell.starCount;
    fineVolSum[fineSlot] = (fineVolSum[fineSlot] ?? 0) + deltaVKpc3;

    const coarsePix = galacticLbToHealpixNest(GAIA_NSIDE_COARSE, cell.glonDeg, cell.glatDeg);
    const coarseSlot = cell.distBin * GAIA_NPIX_COARSE + coarsePix;
    coarseCountSum[coarseSlot] = (coarseCountSum[coarseSlot] ?? 0) + cell.starCount;
    coarseVolSum[coarseSlot] = (coarseVolSum[coarseSlot] ?? 0) + deltaVKpc3;

    if (cell.densityStarsPerKpc3 > maxDensity) {
      maxDensity = cell.densityStarsPerKpc3;
    }
    if (cell.rMidKpc <= 0.45 && Math.abs(cell.glatDeg) <= 20) {
      localMidplaneDensities.push(cell.densityStarsPerKpc3);
    }
  }

  const densityFine = new Float32Array(binCount * GAIA_NPIX_FINE);
  for (let i = 0; i < densityFine.length; i++) {
    const vol = fineVolSum[i] ?? 0;
    if (vol > 0) {
      densityFine[i] = (fineCountSum[i] ?? 0) / vol;
    }
  }

  const densityCoarse = new Float32Array(binCount * GAIA_NPIX_COARSE);
  for (let i = 0; i < densityCoarse.length; i++) {
    const vol = coarseVolSum[i] ?? 0;
    if (vol > 0) {
      densityCoarse[i] = (coarseCountSum[i] ?? 0) / vol;
    }
  }

  const refSample =
    localMidplaneDensities.length > 0
      ? localMidplaneDensities
      : cells.map((c) => c.densityStarsPerKpc3);
  refSample.sort((a, b) => a - b);
  const referenceLocalDensity = refSample[Math.floor(refSample.length * 0.5)] ?? maxDensity;

  return {
    cells,
    maxDistBin,
    nsideGrid: GAIA_NSIDE_FINE,
    nsideCoarse: GAIA_NSIDE_COARSE,
    densityFine,
    densityCoarse,
    referenceLocalDensity: Math.max(1e-6, referenceLocalDensity),
    maxDensity,
  };
}

/** Samples empirical Gaia DR3 3D stellar density (stars / kpc^3) at Heliocentric (x, y, z) in kpc. */
export function sampleGaiaStarGridDensity(
  grid: GaiaDr3StarGrid,
  xKpc: number,
  yKpc: number,
  zKpc: number,
): number {
  const rKpc = Math.hypot(xKpc, yKpc, zKpc);
  if (!Number.isFinite(rKpc)) return 0;
  const distBin = Math.floor(rKpc * 10);
  if (distBin < 0 || distBin > grid.maxDistBin) return 0;

  const finePix = galacticCartesianToHealpixNest(GAIA_NSIDE_FINE, xKpc, yKpc, zKpc);
  const fineVal = grid.densityFine[distBin * GAIA_NPIX_FINE + finePix] ?? 0;
  if (fineVal > 0) return fineVal;

  const coarsePix = finePix >>> 2;
  return grid.densityCoarse[distBin * GAIA_NPIX_COARSE + coarsePix] ?? 0;
}
