import {
  galacticCartesianToHealpixNest,
  nsideToNpix,
} from '../healpix';
import { parseVotableFile } from '../votableReader';
import {
  assertNonEmptyFile,
  inferHealpixNsideFromCount,
  inferMinimumHealpixNside,
  toFiniteNumber,
} from './surveyParserUtils';

export interface VergelyLallementHorizonMap {
  readonly nside: number;
  readonly npix: number;
  readonly distPc: Float32Array;
  readonly lDeg: Float32Array;
  readonly bDeg: Float32Array;
  readonly validSightlineCount: number;
  readonly nullSightlineCount: number;
  readonly maxDistPc: number;
}

/** Parses Vergely / Lallement (2022) Level-7 HEALPix dust horizon VOTable (`lallement_2022_hpx7.vot`). */
export function loadVergelyLallement2022(votPath: string): VergelyLallementHorizonMap {
  assertNonEmptyFile(votPath, 'Vergely/Lallement 2022 VOTable');
  const doc = parseVotableFile(votPath);
  if (doc.rows.length === 0) {
    throw new Error(`Vergely/Lallement VOTable contains 0 rows: ${votPath}`);
  }

  const hpxField = doc.fields.find((f) => f.name.trim().toLowerCase() === 'hpx')?.name;
  const distField = doc.fields.find((f) => f.name.trim().toLowerCase() === 'dist')?.name;
  const lField = doc.fields.find((f) => f.name.trim().toLowerCase() === 'l')?.name;
  const bField = doc.fields.find((f) => f.name.trim().toLowerCase() === 'b')?.name;

  if (!hpxField || !distField) {
    throw new Error(`Vergely/Lallement VOTable lacks required hpx/dist fields: ${votPath}`);
  }

  let maxHpx = -1;
  for (const row of doc.rows) {
    const hpx = toFiniteNumber(row[hpxField]);
    if (hpx !== null && Number.isInteger(hpx) && hpx >= 0 && hpx > maxHpx) {
      maxHpx = hpx;
    }
  }
  if (maxHpx < 0) {
    throw new Error(`Vergely/Lallement VOTable contains no valid integer hpx indices: ${votPath}`);
  }

  const nside = inferHealpixNsideFromCount(doc.rows.length) ?? inferMinimumHealpixNside(maxHpx);
  const npix = nsideToNpix(nside);

  const distPc = new Float32Array(npix);
  distPc.fill(Number.NaN);
  const lDeg = new Float32Array(npix);
  lDeg.fill(Number.NaN);
  const bDeg = new Float32Array(npix);
  bDeg.fill(Number.NaN);

  let validSightlineCount = 0;
  let nullSightlineCount = 0;
  let maxDistPc = 0;

  for (const row of doc.rows) {
    const hpx = toFiniteNumber(row[hpxField]);
    if (hpx === null || !Number.isInteger(hpx) || hpx < 0 || hpx >= npix) {
      continue;
    }

    const lVal = lField ? toFiniteNumber(row[lField]) : null;
    const bVal = bField ? toFiniteNumber(row[bField]) : null;
    if (lVal !== null) lDeg[hpx] = lVal;
    if (bVal !== null) bDeg[hpx] = bVal;

    const dVal = toFiniteNumber(row[distField]);
    if (dVal !== null && dVal > 0) {
      distPc[hpx] = dVal;
      validSightlineCount++;
      if (dVal > maxDistPc) maxDistPc = dVal;
    } else {
      distPc[hpx] = Number.NaN;
      nullSightlineCount++;
    }
  }

  if (validSightlineCount + nullSightlineCount === 0) {
    throw new Error(`Vergely/Lallement VOTable yielded 0 indexed pixels: ${votPath}`);
  }

  return {
    nside,
    npix,
    distPc,
    lDeg,
    bDeg,
    validSightlineCount,
    nullSightlineCount,
    maxDistPc,
  };
}

/** Looks up the Vergely/Lallement (2022) cumulative A0 = 0.05 mag horizon distance for a 3D point. */
export function sampleVergelyLallementAtPc(
  map: VergelyLallementHorizonMap,
  xPc: number,
  yPc: number,
  zPc: number,
): { horizonDistPc: number | null; pixelIndex: number } {
  const pixelIndex = galacticCartesianToHealpixNest(map.nside, xPc, yPc, zPc);
  const raw = map.distPc[pixelIndex];
  return {
    horizonDistPc: raw !== undefined && Number.isFinite(raw) ? raw : null,
    pixelIndex,
  };
}
