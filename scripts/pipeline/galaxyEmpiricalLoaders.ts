import fs from 'node:fs';
import { equatorialToGalacticCartesian } from '../../src/utils/astroCoordinates';
import {
  galacticSphericalToCartesian,
  parseSexagesimalDeg,
  parseSexagesimalHours,
  parseVizierAsuTsv,
} from './astroTextParsers';
import { parseCsvRowsSync } from './csvParser';
import { openFitsFile, type FitsCellValue, type FitsHduInfo } from './fitsReader';
import { solveKinematicDistanceFromVlsr } from './galacticKinematics';
import {
  angToPixRing,
  galacticCartesianToHealpixNest,
  galacticLbToHealpixNest,
  nsideToNpix,
  pixToAngNest,
  ringToNest,
} from './healpix';
import { parseRedfieldLinsky2008ClicFromTar, type RedfieldClicCloud } from './tarGzReader';
import { parseVotableFile, type VotableValue } from './votableReader';

export type { RedfieldClicCloud } from './tarGzReader';

const DEG_TO_RAD = Math.PI / 180;
const RAD_TO_DEG = 180 / Math.PI;
const FITS_BINTABLE_CHUNK_ROWS = 32_768;
const EDENHOFER_MAX_CACHED_SLABS = 8; // 8 * ~3.14 MiB = ~25.1 MiB (< 32 MiB)
const GAIA_NSIDE_FINE = 32;
const GAIA_NSIDE_COARSE = 16;
const GAIA_NPIX_FINE = 12 * GAIA_NSIDE_FINE * GAIA_NSIDE_FINE;
const GAIA_NPIX_COARSE = 12 * GAIA_NSIDE_COARSE * GAIA_NSIDE_COARSE;
const GAIA_OMEGA_HPX5 = (4 * Math.PI) / GAIA_NPIX_FINE;

export interface EmpiricalGalaxySourcePaths {
  readonly edenhofer1kpcPath: string;
  readonly edenhofer2kpcPath: string;
  readonly vergelyLallementVotPath: string;
  readonly oneillLocalBubblePath: string;
  readonly cahlonTable1Path: string;
  readonly cahlonPositionsPath: string;
  readonly konietzkaModelPath: string;
  readonly konietzkaCoPath: string;
  readonly zuckerHandbookPath: string;
  readonly redfieldClicTarPath: string;
  readonly gaiaStarGridCsvPath: string;
  readonly reidMasersTsvPath: string;
  readonly mivilleCoTsvPath: string;
  readonly andersonHiiTsvPath: string;
  readonly chenCloudsTsvPath: string;
}

export const DEFAULT_EMPIRICAL_GALAXY_SOURCE_PATHS: EmpiricalGalaxySourcePaths = {
  edenhofer1kpcPath: 'data/raw/edenhofer_2024_1kpc_healpix.fits',
  edenhofer2kpcPath: 'data/raw/edenhofer_2024_2kpc_healpix.fits',
  vergelyLallementVotPath: 'data/raw/lallement_2022_hpx7.vot',
  oneillLocalBubblePath: 'data/raw/oneill_2024_local_bubble_shell.fits',
  cahlonTable1Path: 'data/raw/cahlon_2023_table1.fits',
  cahlonPositionsPath: 'data/raw/cahlon_2023_galactic_positions.fits',
  konietzkaModelPath: 'data/raw/konietzka_2024_radcliffe_model.tab',
  konietzkaCoPath: 'data/raw/konietzka_2024_radcliffe_co.tab',
  zuckerHandbookPath: 'data/raw/zucker_2020_handbook_distances.dat',
  redfieldClicTarPath: 'data/raw/redfield_linsky_2008_arxiv.tar.gz',
  gaiaStarGridCsvPath: 'data/raw/gaia_dr3_3d_star_grid.csv',
  reidMasersTsvPath: 'data/raw/reid_2019_masers.tsv',
  mivilleCoTsvPath: 'data/raw/miville_deschenes_2017_co.tsv',
  andersonHiiTsvPath: 'data/raw/anderson_2014_wise_hii.tsv',
  chenCloudsTsvPath: 'data/raw/chen_2020_molecular_clouds.tsv',
};

export interface EdenhoferHealpixSampler {
  readonly nside: number;
  readonly npix: number;
  readonly ordering: 'NEST' | 'RING';
  readonly nShells: number;
  readonly radialCentersPc: Float64Array;
  readonly radialBoundariesPc: Float64Array | null;
  readonly minRadiusPc: number;
  readonly maxRadiusPc: number;
  cachedSlabCount(): number;
  diskReadCount(): number;
  sampleAtPc(xPc: number, yPc: number, zPc: number): number | null;
  sampleBatchPc(coordsPc: Float64Array): Float32Array;
}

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

export interface ONeillLocalBubbleShell {
  readonly nside: number;
  readonly npix: number;
  readonly dInnerPc: Float32Array;
  readonly dCenterPc: Float32Array;
  readonly dOuterPc: Float32Array;
  readonly thicknessPc: Float32Array;
  readonly nPeak: Float32Array;
  readonly aG: Float32Array;
  readonly xPc: Float32Array;
  readonly yPc: Float32Array;
  readonly zPc: Float32Array;
  readonly xInnerPc: Float32Array;
  readonly yInnerPc: Float32Array;
  readonly zInnerPc: Float32Array;
  readonly xOuterPc: Float32Array;
  readonly yOuterPc: Float32Array;
  readonly zOuterPc: Float32Array;
  readonly nx: Float32Array;
  readonly ny: Float32Array;
  readonly nz: Float32Array;
  readonly validPixelCount: number;
}

export interface CahlonCloudRecord {
  readonly componentId: number;
  readonly cloud: string;
  readonly complex: string;
  readonly xPc: number;
  readonly yPc: number;
  readonly zPc: number;
  readonly lDeg: number;
  readonly bDeg: number;
  readonly distancePc: number;
  readonly density: number;
  readonly peakDensity: number;
  readonly massSolar: number;
  readonly radiusPc: number;
  readonly surfaceAreaPc2: number;
  readonly volumeExactPc3: number;
}

export interface CahlonVoxelRecord {
  readonly componentId: number;
  readonly xPc: number;
  readonly yPc: number;
  readonly zPc: number;
  readonly lDeg: number;
  readonly bDeg: number;
  readonly distancePc: number;
}

export interface Cahlon2023Dataset {
  readonly clouds: readonly CahlonCloudRecord[];
  readonly voxels: readonly CahlonVoxelRecord[];
}

export interface RadcliffeModelPoint {
  readonly xPc: number;
  readonly yPc: number;
  readonly zPc: number;
  readonly vzKms: number;
}

export interface RadcliffeCoCloud {
  readonly name: string;
  readonly xPc: number;
  readonly yPc: number;
  readonly zPc: number;
  readonly xSpreadPc: number;
  readonly ySpreadPc: number;
  readonly zSpreadPc: number;
  readonly lDeg: number;
  readonly bDeg: number;
  readonly distancePc: number;
  readonly vrKms: number;
  readonly vr16Kms: number | null;
  readonly vr84Kms: number | null;
}

export interface Konietzka2024Dataset {
  readonly modelPoints: readonly RadcliffeModelPoint[];
  readonly coClouds: readonly RadcliffeCoCloud[];
}

export interface ZuckerSightlineRecord {
  readonly name: string;
  readonly lDeg: number;
  readonly bDeg: number;
  readonly d16Pc: number | null;
  readonly d50Pc: number;
  readonly d84Pc: number | null;
  readonly xPc: number;
  readonly yPc: number;
  readonly zPc: number;
}

export interface ZuckerCloudComplex {
  readonly name: string;
  readonly sightlineCount: number;
  readonly lDeg: number;
  readonly bDeg: number;
  readonly distancePc: number;
  readonly xPc: number;
  readonly yPc: number;
  readonly zPc: number;
  readonly radiusPc: number;
}

export interface Zucker2020Dataset {
  readonly sightlines: readonly ZuckerSightlineRecord[];
  readonly complexes: readonly ZuckerCloudComplex[];
}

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

export interface ReidMaserRecord {
  readonly name: string;
  readonly otherName: string;
  readonly raHours: number;
  readonly decDeg: number;
  readonly parallaxMas: number;
  readonly parallaxErrMas: number | null;
  readonly distanceKpc: number;
  readonly xKpc: number;
  readonly yKpc: number;
  readonly zKpc: number;
  readonly vlsrKms: number | null;
  readonly arm: string;
  readonly confidence: 'confirmed' | 'candidate';
}

export interface MivilleCoCloudRecord {
  readonly cloudId: string;
  readonly lDeg: number;
  readonly bDeg: number;
  readonly thetaDeg: number;
  readonly vCentKms: number | null;
  readonly rMaxDeg: number;
  readonly rMinDeg: number;
  readonly rAngDeg: number;
  readonly rGalKpc: number | null;
  readonly infFlag: 0 | 1;
  readonly distanceKpc: number;
  readonly radiusPc: number;
  readonly massSolar: number;
  readonly xKpc: number;
  readonly yKpc: number;
  readonly zKpc: number;
  readonly confidence: 'candidate';
}

export interface AndersonHiiRecord {
  readonly wiseName: string;
  readonly catalogClass: string;
  readonly hiiName: string;
  readonly commonName: string;
  readonly lDeg: number;
  readonly bDeg: number;
  readonly radiusArcsec: number;
  readonly distanceKpc: number;
  readonly distanceErrKpc: number | null;
  readonly distanceMethod: string;
  readonly vlsrKms: number | null;
  readonly radiusPc: number;
  readonly xKpc: number;
  readonly yKpc: number;
  readonly zKpc: number;
  readonly confidence: 'confirmed' | 'candidate';
}

export interface ChenCloudRecord {
  readonly id: string;
  readonly lDeg: number;
  readonly bDeg: number;
  readonly radiusPc: number;
  readonly distancePc: number;
  readonly distanceErrPc: number | null;
  readonly depthPc: number | null;
  readonly massSolar: number;
  readonly xKpc: number;
  readonly yKpc: number;
  readonly zKpc: number;
  readonly confidence: 'confirmed';
}

function assertNonEmptyFile(filePath: string, sourceLabel: string): void {
  if (!filePath || !fs.existsSync(filePath)) {
    throw new Error(`Missing required ${sourceLabel} source file: ${filePath}`);
  }
  const stats = fs.statSync(filePath);
  if (!stats.isFile() || stats.size === 0) {
    throw new Error(`Invalid or empty ${sourceLabel} source file: ${filePath}`);
  }
}

function toFiniteNumber(value: FitsCellValue | VotableValue | string | undefined): number | null {
  if (typeof value === 'number') {
    return Number.isFinite(value) ? value : null;
  }
  if (typeof value === 'bigint') {
    const num = Number(value);
    return Number.isFinite(num) ? num : null;
  }
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (!trimmed) return null;
    const parsed = Number(trimmed);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

function toCleanString(value: FitsCellValue | VotableValue | string | undefined): string {
  if (typeof value === 'string') {
    return value.replace(/^"+|"+$/g, '').trim();
  }
  if (typeof value === 'number' || typeof value === 'bigint') {
    return String(value);
  }
  return '';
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

function extractNumericSeriesFromBinTable(
  rows: Array<Record<string, FitsCellValue>>,
  columnName: string,
  expectedLength: number,
  unit: string | undefined,
): Float64Array | null {
  const scale = unit?.toLowerCase() === 'kpc' ? 1000 : 1;
  const firstRow = rows[0];
  if (!firstRow) return null;
  const firstCell = firstRow[columnName];

  if (firstCell instanceof Float32Array || firstCell instanceof Float64Array) {
    if (firstCell.length < expectedLength) return null;
    const out = new Float64Array(firstCell.length);
    for (let i = 0; i < firstCell.length; i++) {
      out[i] = (firstCell[i] ?? Number.NaN) * scale;
    }
    return out;
  }

  if (rows.length >= expectedLength) {
    const out = new Float64Array(rows.length);
    for (let i = 0; i < rows.length; i++) {
      const val = toFiniteNumber(rows[i]?.[columnName]);
      out[i] = val !== null ? val * scale : Number.NaN;
    }
    return out;
  }

  return null;
}

function findColumnName(hdu: FitsHduInfo, candidates: readonly string[]): string | null {
  const cols = hdu.columns ?? [];
  for (const candidate of candidates) {
    const lowerCandidate = candidate.toLowerCase();
    const matched = cols.find((c) => c.name.trim().toLowerCase() === lowerCandidate);
    if (matched) return matched.name;
  }
  return null;
}

function galacticCartesianToHealpixIndex(
  nside: number,
  ordering: 'NEST' | 'RING',
  x: number,
  y: number,
  z: number,
): number {
  if (ordering === 'NEST') {
    return galacticCartesianToHealpixNest(nside, x, y, z);
  }
  const r = Math.hypot(x, y, z);
  if (r === 0) return 0;
  const cosTheta = Math.min(1, Math.max(-1, z / r));
  return angToPixRing(nside, Math.acos(cosTheta), Math.atan2(y, x));
}

function findRadialUpperShell(centersPc: Float64Array, rPc: number): number {
  let lo = 0;
  let hi = centersPc.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if ((centersPc[mid] ?? 0) < rPc) {
      lo = mid + 1;
    } else {
      hi = mid;
    }
  }
  return lo;
}

/**
 * Streams Edenhofer et al. (2024) 3D HEALPix x Distance FITS cubes via file-descriptor slabs
 * without loading the multi-gigabyte cube into memory (< 32 MiB bounded slab cache).
 */
export function withEdenhoferHealpixSampler<T>(
  fitsPath: string,
  callback: (sampler: EdenhoferHealpixSampler) => T,
): T {
  assertNonEmptyFile(fitsPath, 'Edenhofer 2024 3D dust FITS');
  const handle = openFitsFile(fitsPath);

  try {
    const meanHdu =
      handle.hdus.find(
        (h) =>
          (h.kind === 'IMAGE' || h.kind === 'PRIMARY') &&
          h.naxis >= 2 &&
          h.extname?.trim().toUpperCase() === 'MEAN',
      ) ?? handle.hdus.find((h) => h.kind === 'IMAGE' && h.naxis >= 2);

    if (!meanHdu) {
      throw new Error(`Edenhofer FITS lacks MEAN 2D IMAGE HDU: ${fitsPath}`);
    }

    const npix = meanHdu.naxes[0] ?? 0;
    const nShells = meanHdu.naxes[1] ?? 0;
    const meanHduIndex = meanHdu.index;
    if (npix <= 0 || nShells <= 0) {
      throw new Error(`Edenhofer FITS MEAN HDU has invalid dimensions [${npix}, ${nShells}]: ${fitsPath}`);
    }

    const nside = Math.round(Math.sqrt(npix / 12));
    if (12 * nside * nside !== npix || nsideToNpix(nside) !== npix) {
      throw new Error(`Edenhofer FITS NAXIS1=${npix} is not a valid 12 * nside^2 HEALPix count`);
    }

    const rawOrdering = meanHdu.headers.ORDERING;
    const ordering: 'NEST' | 'RING' =
      typeof rawOrdering === 'string' && rawOrdering.trim().toUpperCase().startsWith('RING')
        ? 'RING'
        : 'NEST';

    let centersColName: string | null = null;
    let boundariesColName: string | null = null;
    let radialHdu: FitsHduInfo | undefined;
    for (const hdu of handle.hdus) {
      if (hdu.kind !== 'BINTABLE') continue;
      const found = findColumnName(hdu, ['radial pixel centers', 'radial_pixel_centers']);
      if (found) {
        radialHdu = hdu;
        centersColName = found;
        boundariesColName = findColumnName(hdu, [
          'radial pixel boundaries',
          'radial_pixel_boundaries',
        ]);
        break;
      }
    }

    if (!radialHdu || !centersColName) {
      throw new Error(`Edenhofer FITS lacks BINTABLE 'radial pixel centers' column: ${fitsPath}`);
    }

    const binRows = handle.readBinTableRows(radialHdu.index);
    const centerColMeta = radialHdu.columns?.find((c) => c.name === centersColName);
    const radialCentersPc = extractNumericSeriesFromBinTable(
      binRows,
      centersColName,
      nShells,
      centerColMeta?.unit,
    );
    if (!radialCentersPc || radialCentersPc.length < nShells) {
      throw new Error(
        `Edenhofer FITS radial centers length mismatch (expected ${nShells}): ${fitsPath}`,
      );
    }

    const centersTruncated = radialCentersPc.slice(0, nShells);
    for (let i = 0; i < nShells; i++) {
      const val = centersTruncated[i] ?? Number.NaN;
      if (!Number.isFinite(val) || val <= 0 || (i > 0 && val <= (centersTruncated[i - 1] ?? 0))) {
        throw new Error(`Edenhofer FITS radial centers are non-monotonic at index ${i}: ${val}`);
      }
    }

    let radialBoundariesPc: Float64Array | null = null;
    if (boundariesColName) {
      const boundColMeta = radialHdu.columns?.find((c) => c.name === boundariesColName);
      radialBoundariesPc = extractNumericSeriesFromBinTable(
        binRows,
        boundariesColName,
        nShells + 1,
        boundColMeta?.unit,
      );
    }

    const minRadiusPc = centersTruncated[0] ?? 0;
    const maxRadiusPc = centersTruncated[nShells - 1] ?? 0;
    const slabCache = new Map<number, Float32Array>();
    let diskReads = 0;

    function readShellSlab(shellIdx: number): Float32Array {
      const cached = slabCache.get(shellIdx);
      if (cached) {
        slabCache.delete(shellIdx);
        slabCache.set(shellIdx, cached);
        return cached;
      }

      const slab64 = handle.readImageSlab(meanHduIndex, shellIdx * npix, npix);
      diskReads++;
      const slab32 = new Float32Array(npix);
      for (let i = 0; i < npix; i++) {
        slab32[i] = slab64[i] ?? 0;
      }

      if (slabCache.size >= EDENHOFER_MAX_CACHED_SLABS) {
        const oldestKey = slabCache.keys().next().value;
        if (oldestKey !== undefined) {
          slabCache.delete(oldestKey);
        }
      }
      slabCache.set(shellIdx, slab32);
      return slab32;
    }

    const sampler: EdenhoferHealpixSampler = {
      nside,
      npix,
      ordering,
      nShells,
      radialCentersPc: centersTruncated,
      radialBoundariesPc,
      minRadiusPc,
      maxRadiusPc,
      cachedSlabCount(): number {
        return slabCache.size;
      },
      diskReadCount(): number {
        return diskReads;
      },
      sampleAtPc(xPc: number, yPc: number, zPc: number): number | null {
        const rPc = Math.hypot(xPc, yPc, zPc);
        if (!Number.isFinite(rPc) || rPc < minRadiusPc || rPc > maxRadiusPc) {
          return null;
        }
        const ipix = galacticCartesianToHealpixIndex(nside, ordering, xPc, yPc, zPc);
        const hi = findRadialUpperShell(centersTruncated, rPc);
        if (hi === 0) {
          const val = readShellSlab(0)[ipix];
          return val !== undefined && Number.isFinite(val) ? val : null;
        }
        const lo = hi - 1;
        const r0 = centersTruncated[lo] ?? minRadiusPc;
        const r1 = centersTruncated[hi] ?? maxRadiusPc;
        const denom = r1 - r0;
        const t = denom > 0 ? Math.min(1, Math.max(0, (rPc - r0) / denom)) : 0;
        const v0 = readShellSlab(lo)[ipix];
        const v1 = readShellSlab(hi)[ipix];
        if (v0 === undefined || v1 === undefined || !Number.isFinite(v0) || !Number.isFinite(v1)) {
          return null;
        }
        return v0 + (v1 - v0) * t;
      },
      sampleBatchPc(coordsPc: Float64Array): Float32Array {
        if (coordsPc.length % 3 !== 0) {
          throw new RangeError(`coordsPc length must be divisible by 3, got ${coordsPc.length}`);
        }
        const count = coordsPc.length / 3;
        const out = new Float32Array(count);
        out.fill(Number.NaN);

        const shellHead = new Int32Array(nShells).fill(-1);
        const nextQuery = new Int32Array(count).fill(-1);
        const qPix = new Int32Array(count);
        const qFrac = new Float32Array(count);
        const shellHasQueries = new Uint8Array(nShells);

        for (let q = 0; q < count; q++) {
          const xPc = coordsPc[q * 3] ?? 0;
          const yPc = coordsPc[q * 3 + 1] ?? 0;
          const zPc = coordsPc[q * 3 + 2] ?? 0;
          const rPc = Math.hypot(xPc, yPc, zPc);
          if (!Number.isFinite(rPc) || rPc < minRadiusPc || rPc > maxRadiusPc) {
            continue;
          }
          const ipix = galacticCartesianToHealpixIndex(nside, ordering, xPc, yPc, zPc);
          const hi = findRadialUpperShell(centersTruncated, rPc);
          const lo = hi > 0 ? hi - 1 : 0;
          const r0 = centersTruncated[lo] ?? minRadiusPc;
          const r1 = centersTruncated[hi] ?? maxRadiusPc;
          const frac = hi > 0 && r1 > r0 ? Math.min(1, Math.max(0, (rPc - r0) / (r1 - r0))) : 0;
          qPix[q] = ipix;
          qFrac[q] = frac;
          nextQuery[q] = shellHead[hi] ?? -1;
          shellHead[hi] = q;
          shellHasQueries[hi] = 1;
        }

        let prevShellIdx = -1;
        let prevSlab: Float32Array | null = null;
        let currSlab: Float32Array | null = null;

        for (let s = 0; s < nShells; s++) {
          const hasCurrent = shellHasQueries[s] === 1;
          const hasNext = s + 1 < nShells && shellHasQueries[s + 1] === 1;
          if (!hasCurrent && !hasNext) {
            prevSlab = null;
            currSlab = null;
            prevShellIdx = -1;
            continue;
          }

          const loaded = readShellSlab(s);
          prevSlab = prevShellIdx === s - 1 ? currSlab : null;
          currSlab = loaded;
          prevShellIdx = s;

          let q = shellHead[s] ?? -1;
          while (q >= 0) {
            const ipix = qPix[q] ?? 0;
            const cVal = currSlab[ipix];
            if (cVal !== undefined && Number.isFinite(cVal)) {
              if (s === 0 || prevSlab === null) {
                out[q] = cVal;
              } else {
                const pVal = prevSlab[ipix];
                if (pVal !== undefined && Number.isFinite(pVal)) {
                  out[q] = pVal + (cVal - pVal) * (qFrac[q] ?? 0);
                }
              }
            }
            q = nextQuery[q] ?? -1;
          }
        }

        return out;
      },
    };

    return callback(sampler);
  } finally {
    handle.close();
  }
}

function inferHealpixNsideFromCount(count: number): number | null {
  for (let nside = 1; nside <= 2048; nside *= 2) {
    if (12 * nside * nside === count) {
      return nside;
    }
  }
  return null;
}

function inferMinimumHealpixNside(maxPix: number): number {
  for (let nside = 1; nside <= 2048; nside *= 2) {
    if (12 * nside * nside > maxPix) {
      return nside;
    }
  }
  throw new RangeError(`HEALPix index ${maxPix} exceeds supported NSIDE <= 2048`);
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

/** Loads O'Neill et al. (2024) 22-column Local Bubble shell FITS BINTABLE in bounded chunks. */
export function loadONeill2024LocalBubble(fitsPath: string): ONeillLocalBubbleShell {
  assertNonEmptyFile(fitsPath, "O'Neill 2024 Local Bubble FITS");
  const handle = openFitsFile(fitsPath);

  try {
    const hdu = handle.hdus.find((h) => h.kind === 'BINTABLE');
    if (!hdu) {
      throw new Error(`O'Neill Local Bubble FITS lacks BINTABLE HDU: ${fitsPath}`);
    }

    const totalRows = hdu.naxes[1] ?? 0;
    if (totalRows <= 0) {
      throw new Error(`O'Neill Local Bubble FITS has 0 rows: ${fitsPath}`);
    }

    const xCol = findColumnName(hdu, ['x']);
    const yCol = findColumnName(hdu, ['y']);
    const zCol = findColumnName(hdu, ['z']);
    const lCol = findColumnName(hdu, ['l']);
    const bCol = findColumnName(hdu, ['b']);
    const dCol = findColumnName(hdu, ['d']);
    const dInnerCol = findColumnName(hdu, ['d_inner']);
    const dOuterCol = findColumnName(hdu, ['d_outer']);
    const requiredResolved: Array<[string, string | null]> = [
      ['x', xCol],
      ['y', yCol],
      ['z', zCol],
      ['l', lCol],
      ['b', bCol],
      ['d', dCol],
      ['d_inner', dInnerCol],
      ['d_outer', dOuterCol],
    ];
    for (const [colName, resolved] of requiredResolved) {
      if (!resolved) {
        throw new Error(`O'Neill Local Bubble FITS lacks required column '${colName}': ${fitsPath}`);
      }
    }

    const thickCol = findColumnName(hdu, ['thick']);
    const nPeakCol = findColumnName(hdu, ['npeak']);
    const aGCol = findColumnName(hdu, ['ag']);
    const xInnerCol = findColumnName(hdu, ['x_inner']);
    const yInnerCol = findColumnName(hdu, ['y_inner']);
    const zInnerCol = findColumnName(hdu, ['z_inner']);
    const xOuterCol = findColumnName(hdu, ['x_outer']);
    const yOuterCol = findColumnName(hdu, ['y_outer']);
    const zOuterCol = findColumnName(hdu, ['z_outer']);
    const nxCol = findColumnName(hdu, ['nx']);
    const nyCol = findColumnName(hdu, ['ny']);
    const nzCol = findColumnName(hdu, ['nz']);

    const nside = inferHealpixNsideFromCount(totalRows) ?? 256;
    const npix = nsideToNpix(nside);
    const rawOrdering = hdu.headers.ORDERING;
    const isRing =
      typeof rawOrdering === 'string' && rawOrdering.trim().toUpperCase().startsWith('RING');

    const dInnerPc = new Float32Array(npix).fill(Number.NaN);
    const dCenterPc = new Float32Array(npix).fill(Number.NaN);
    const dOuterPc = new Float32Array(npix).fill(Number.NaN);
    const thicknessPc = new Float32Array(npix).fill(Number.NaN);
    const nPeak = new Float32Array(npix).fill(Number.NaN);
    const aG = new Float32Array(npix).fill(Number.NaN);
    const xPc = new Float32Array(npix).fill(Number.NaN);
    const yPc = new Float32Array(npix).fill(Number.NaN);
    const zPc = new Float32Array(npix).fill(Number.NaN);
    const xInnerPc = new Float32Array(npix).fill(Number.NaN);
    const yInnerPc = new Float32Array(npix).fill(Number.NaN);
    const zInnerPc = new Float32Array(npix).fill(Number.NaN);
    const xOuterPc = new Float32Array(npix).fill(Number.NaN);
    const yOuterPc = new Float32Array(npix).fill(Number.NaN);
    const zOuterPc = new Float32Array(npix).fill(Number.NaN);
    const nx = new Float32Array(npix).fill(Number.NaN);
    const ny = new Float32Array(npix).fill(Number.NaN);
    const nz = new Float32Array(npix).fill(Number.NaN);

    let validPixelCount = 0;

    for (let startRow = 0; startRow < totalRows; startRow += FITS_BINTABLE_CHUNK_ROWS) {
      const chunkCount = Math.min(FITS_BINTABLE_CHUNK_ROWS, totalRows - startRow);
      const rows = handle.readBinTableRows(hdu.index, startRow, chunkCount);

      for (let i = 0; i < rows.length; i++) {
        const row = rows[i];
        if (!row) continue;

        const lDeg = lCol ? toFiniteNumber(row[lCol]) : null;
        const bDeg = bCol ? toFiniteNumber(row[bCol]) : null;
        const rowIndex = startRow + i;
        const ipix =
          lDeg !== null && bDeg !== null
            ? galacticLbToHealpixNest(nside, lDeg, bDeg)
            : isRing && rowIndex < npix
              ? ringToNest(nside, rowIndex)
              : rowIndex;

        if (ipix < 0 || ipix >= npix) continue;

        const dIn = dInnerCol ? toFiniteNumber(row[dInnerCol]) : null;
        const dMid = dCol ? toFiniteNumber(row[dCol]) : null;
        const dOut = dOuterCol ? toFiniteNumber(row[dOuterCol]) : null;
        if (dIn !== null || dMid !== null || dOut !== null) {
          validPixelCount++;
        }

        if (dIn !== null) dInnerPc[ipix] = dIn;
        if (dMid !== null) dCenterPc[ipix] = dMid;
        if (dOut !== null) dOuterPc[ipix] = dOut;

        const thick = thickCol ? toFiniteNumber(row[thickCol]) : null;
        const peak = nPeakCol ? toFiniteNumber(row[nPeakCol]) : null;
        const ag = aGCol ? toFiniteNumber(row[aGCol]) : null;
        if (thick !== null) thicknessPc[ipix] = thick;
        if (peak !== null) nPeak[ipix] = peak;
        if (ag !== null) aG[ipix] = ag;

        const xVal = xCol ? toFiniteNumber(row[xCol]) : null;
        const yVal = yCol ? toFiniteNumber(row[yCol]) : null;
        const zVal = zCol ? toFiniteNumber(row[zCol]) : null;
        if (xVal !== null) xPc[ipix] = xVal;
        if (yVal !== null) yPc[ipix] = yVal;
        if (zVal !== null) zPc[ipix] = zVal;

        const xi = xInnerCol ? toFiniteNumber(row[xInnerCol]) : null;
        const yi = yInnerCol ? toFiniteNumber(row[yInnerCol]) : null;
        const zi = zInnerCol ? toFiniteNumber(row[zInnerCol]) : null;
        if (xi !== null) xInnerPc[ipix] = xi;
        if (yi !== null) yInnerPc[ipix] = yi;
        if (zi !== null) zInnerPc[ipix] = zi;

        const xo = xOuterCol ? toFiniteNumber(row[xOuterCol]) : null;
        const yo = yOuterCol ? toFiniteNumber(row[yOuterCol]) : null;
        const zo = zOuterCol ? toFiniteNumber(row[zOuterCol]) : null;
        if (xo !== null) xOuterPc[ipix] = xo;
        if (yo !== null) yOuterPc[ipix] = yo;
        if (zo !== null) zOuterPc[ipix] = zo;

        const nxVal = nxCol ? toFiniteNumber(row[nxCol]) : null;
        const nyVal = nyCol ? toFiniteNumber(row[nyCol]) : null;
        const nzVal = nzCol ? toFiniteNumber(row[nzCol]) : null;
        if (nxVal !== null) nx[ipix] = nxVal;
        if (nyVal !== null) ny[ipix] = nyVal;
        if (nzVal !== null) nz[ipix] = nzVal;
      }
    }

    if (validPixelCount === 0) {
      throw new Error(`O'Neill Local Bubble FITS yielded 0 valid shell pixels: ${fitsPath}`);
    }

    return {
      nside,
      npix,
      dInnerPc,
      dCenterPc,
      dOuterPc,
      thicknessPc,
      nPeak,
      aG,
      xPc,
      yPc,
      zPc,
      xInnerPc,
      yInnerPc,
      zInnerPc,
      xOuterPc,
      yOuterPc,
      zOuterPc,
      nx,
      ny,
      nz,
      validPixelCount,
    };
  } finally {
    handle.close();
  }
}

/** Tests whether a 3D Galactic point (in pc) lies inside O'Neill et al. (2024) Local Bubble wall. */
export function isInsideONeillLocalBubble(
  shell: ONeillLocalBubbleShell,
  xPc: number,
  yPc: number,
  zPc: number,
): { inside: boolean; dInnerPc: number | null; dOuterPc: number | null; nPeak: number | null } {
  const rPc = Math.hypot(xPc, yPc, zPc);
  const ipix = galacticCartesianToHealpixNest(shell.nside, xPc, yPc, zPc);
  const rawInner = shell.dInnerPc[ipix];
  const rawCenter = shell.dCenterPc[ipix];
  const rawOuter = shell.dOuterPc[ipix];
  const rawPeak = shell.nPeak[ipix];

  const dInner = rawInner !== undefined && Number.isFinite(rawInner) ? rawInner : null;
  const dCenter = rawCenter !== undefined && Number.isFinite(rawCenter) ? rawCenter : null;
  const dOuter = rawOuter !== undefined && Number.isFinite(rawOuter) ? rawOuter : null;
  const peak = rawPeak !== undefined && Number.isFinite(rawPeak) ? rawPeak : null;

  if (rPc < 1e-6) {
    return { inside: true, dInnerPc: dInner, dOuterPc: dOuter, nPeak: peak };
  }

  const boundaryPc = dInner !== null && dInner > 0 ? dInner : dCenter;
  return {
    inside: boundaryPc !== null && boundaryPc > 0 ? rPc < boundaryPc : false,
    dInnerPc: dInner,
    dOuterPc: dOuter,
    nPeak: peak,
  };
}

/** Loads Cahlon et al. (2023) 3D local molecular cloud catalogue and voxel geometry FITS files. */
export function loadCahlon2023Clouds(
  table1FitsPath: string,
  positionsFitsPath: string,
): Cahlon2023Dataset {
  assertNonEmptyFile(table1FitsPath, 'Cahlon 2023 Table1 FITS');
  assertNonEmptyFile(positionsFitsPath, 'Cahlon 2023 Galactic Positions FITS');

  const clouds: CahlonCloudRecord[] = [];
  const t1Handle = openFitsFile(table1FitsPath);
  try {
    const t1Hdu = t1Handle.hdus.find((h) => h.kind === 'BINTABLE');
    if (!t1Hdu) {
      throw new Error(`Cahlon Table1 FITS lacks BINTABLE HDU: ${table1FitsPath}`);
    }
    const cloudCol = findColumnName(t1Hdu, ['cloud']);
    const complexCol = findColumnName(t1Hdu, ['complex']);
    const xCol = findColumnName(t1Hdu, ['x_pc', 'x']);
    const yCol = findColumnName(t1Hdu, ['y_pc', 'y']);
    const zCol = findColumnName(t1Hdu, ['z_pc', 'z']);
    const lonCol = findColumnName(t1Hdu, ['longtitude l', 'longitude l']);
    const latCol = findColumnName(t1Hdu, ['latitude b']);
    const distCol = findColumnName(t1Hdu, ['distance', 'dist']);
    if (!cloudCol || !xCol || !yCol || !zCol || !lonCol || !latCol || !distCol) {
      throw new Error(`Cahlon Table1 FITS lacks required cloud/coordinate columns: ${table1FitsPath}`);
    }
    const densityCol = findColumnName(t1Hdu, ['density']);
    const peakDensityCol = findColumnName(t1Hdu, ['peak_density']);
    const massCol = findColumnName(t1Hdu, ['mass']);
    const radiusCol = findColumnName(t1Hdu, ['radius']);
    const surfaceAreaCol = findColumnName(t1Hdu, ['surface_area']);
    const volumeExactCol = findColumnName(t1Hdu, ['volume_exact']);

    const rows = t1Handle.readBinTableRows(t1Hdu.index);
    for (let idx = 0; idx < rows.length; idx++) {
      const row = rows[idx];
      if (!row) continue;

      const cloudStr = toCleanString(row[cloudCol]);
      const complexStr = (complexCol ? toCleanString(row[complexCol]) : '') || cloudStr;
      const xPc = toFiniteNumber(row[xCol]);
      const yPc = toFiniteNumber(row[yCol]);
      const zPc = toFiniteNumber(row[zCol]);
      const lDeg = toFiniteNumber(row[lonCol]);
      const bDeg = toFiniteNumber(row[latCol]);
      const distancePc = toFiniteNumber(row[distCol]);
      if (
        !cloudStr ||
        xPc === null ||
        yPc === null ||
        zPc === null ||
        lDeg === null ||
        bDeg === null ||
        distancePc === null
      ) {
        continue;
      }

      const parsedId = Number.parseInt(cloudStr, 10);
      const componentId = Number.isInteger(parsedId) && String(parsedId) === cloudStr ? parsedId : idx;

      clouds.push({
        componentId,
        cloud: cloudStr,
        complex: complexStr,
        xPc,
        yPc,
        zPc,
        lDeg,
        bDeg,
        distancePc,
        density: (densityCol ? toFiniteNumber(row[densityCol]) : null) ?? 0,
        peakDensity: (peakDensityCol ? toFiniteNumber(row[peakDensityCol]) : null) ?? 0,
        massSolar: (massCol ? toFiniteNumber(row[massCol]) : null) ?? 0,
        radiusPc: Math.max(1.0, (radiusCol ? toFiniteNumber(row[radiusCol]) : null) ?? 5.0),
        surfaceAreaPc2: (surfaceAreaCol ? toFiniteNumber(row[surfaceAreaCol]) : null) ?? 0,
        volumeExactPc3: (volumeExactCol ? toFiniteNumber(row[volumeExactCol]) : null) ?? 0,
      });
    }
  } finally {
    t1Handle.close();
  }

  if (clouds.length === 0) {
    throw new Error(`Cahlon Table1 FITS yielded 0 valid cloud records: ${table1FitsPath}`);
  }

  const voxels: CahlonVoxelRecord[] = [];
  const posHandle = openFitsFile(positionsFitsPath);
  try {
    const posHdu = posHandle.hdus.find((h) => h.kind === 'BINTABLE');
    if (!posHdu) {
      throw new Error(`Cahlon Positions FITS lacks BINTABLE HDU: ${positionsFitsPath}`);
    }

    const compCol = posHdu.columns?.find((c) => c.name.trim().toLowerCase() === 'componentid');
    const xPosCol = findColumnName(posHdu, ['x', 'x_pc']);
    const yPosCol = findColumnName(posHdu, ['y', 'y_pc']);
    const zPosCol = findColumnName(posHdu, ['z', 'z_pc']);
    const lPosCol = findColumnName(posHdu, ['l', 'lon', 'glon']);
    const bPosCol = findColumnName(posHdu, ['b', 'lat', 'glat']);
    const dPosCol = findColumnName(posHdu, ['d', 'dist', 'distance']);
    if (!compCol || !xPosCol || !yPosCol || !zPosCol || !lPosCol || !bPosCol || !dPosCol) {
      throw new Error(`Cahlon Positions FITS lacks required columns: ${positionsFitsPath}`);
    }

    const tnullRaw = posHdu.headers[`TNULL${compCol.index}`];
    const tnullValue = typeof tnullRaw === 'number' && Number.isFinite(tnullRaw) ? tnullRaw : 999999;
    const totalRows = posHdu.naxes[1] ?? 0;

    for (let startRow = 0; startRow < totalRows; startRow += FITS_BINTABLE_CHUNK_ROWS) {
      const chunkCount = Math.min(FITS_BINTABLE_CHUNK_ROWS, totalRows - startRow);
      const rows = posHandle.readBinTableRows(posHdu.index, startRow, chunkCount);
      for (const row of rows) {
        const componentId = toFiniteNumber(row[compCol.name]);
        if (componentId === null || componentId === tnullValue || !Number.isInteger(componentId)) {
          continue;
        }
        const xPc = toFiniteNumber(row[xPosCol]);
        const yPc = toFiniteNumber(row[yPosCol]);
        const zPc = toFiniteNumber(row[zPosCol]);
        const lDeg = toFiniteNumber(row[lPosCol]);
        const bDeg = toFiniteNumber(row[bPosCol]);
        const distancePc = toFiniteNumber(row[dPosCol]);
        if (
          xPc === null ||
          yPc === null ||
          zPc === null ||
          lDeg === null ||
          bDeg === null ||
          distancePc === null
        ) {
          continue;
        }
        voxels.push({ componentId, xPc, yPc, zPc, lDeg, bDeg, distancePc });
      }
    }
  } finally {
    posHandle.close();
  }

  if (voxels.length === 0) {
    throw new Error(`Cahlon Positions FITS yielded 0 valid cloud voxels: ${positionsFitsPath}`);
  }

  return { clouds, voxels };
}

function parseTabTable(filePath: string, sourceLabel: string): Array<Record<string, string>> {
  assertNonEmptyFile(filePath, sourceLabel);
  const lines = fs.readFileSync(filePath, 'utf8').split(/\r?\n/);
  let headers: string[] | null = null;
  const rows: Array<Record<string, string>> = [];

  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const cells = line.split('\t').map((c) => toCleanString(c));
    if (!headers) {
      headers = cells;
      continue;
    }
    if (cells.length === headers.length && cells.every((c) => /^-+$/.test(c))) {
      continue;
    }
    const row: Record<string, string> = {};
    for (let i = 0; i < headers.length; i++) {
      const key = headers[i];
      if (key) row[key] = cells[i] ?? '';
    }
    rows.push(row);
  }
  return rows;
}

/** Loads Konietzka et al. (2024) Radcliffe Wave 3D oscillation spine and CO cloud kinematics. */
export function loadKonietzka2024RadcliffeWave(
  modelPath: string,
  coPath: string,
): Konietzka2024Dataset {
  const modelRows = parseTabTable(modelPath, 'Konietzka 2024 Radcliffe Wave model');
  const modelPoints: RadcliffeModelPoint[] = [];
  for (const row of modelRows) {
    const xPc = toFiniteNumber(row.x);
    const yPc = toFiniteNumber(row.y);
    const zPc = toFiniteNumber(row.z);
    const vzKms = toFiniteNumber(row.vz);
    if (xPc === null || yPc === null || zPc === null || vzKms === null) continue;
    modelPoints.push({ xPc, yPc, zPc, vzKms });
  }
  if (modelPoints.length === 0) {
    throw new Error(`Konietzka Radcliffe model file yielded 0 valid points: ${modelPath}`);
  }

  const coRows = parseTabTable(coPath, 'Konietzka 2024 Radcliffe Wave CO clouds');
  const coClouds: RadcliffeCoCloud[] = [];
  for (const row of coRows) {
    const name = toCleanString(row.name);
    const xPc = toFiniteNumber(row.x);
    const yPc = toFiniteNumber(row.y);
    const zPc = toFiniteNumber(row.z);
    const xSpreadPc = toFiniteNumber(row.xspread) ?? 15;
    const ySpreadPc = toFiniteNumber(row.yspread) ?? 15;
    const zSpreadPc = toFiniteNumber(row.zspread) ?? 10;
    const lDeg = toFiniteNumber(row.l);
    const bDeg = toFiniteNumber(row.b);
    const distancePc = toFiniteNumber(row.d);
    const vrKms = toFiniteNumber(row.vr) ?? 0;
    if (
      !name ||
      xPc === null ||
      yPc === null ||
      zPc === null ||
      lDeg === null ||
      bDeg === null ||
      distancePc === null
    ) {
      continue;
    }
    coClouds.push({
      name,
      xPc,
      yPc,
      zPc,
      xSpreadPc: Math.max(5, Math.abs(xSpreadPc)),
      ySpreadPc: Math.max(5, Math.abs(ySpreadPc)),
      zSpreadPc: Math.max(5, Math.abs(zSpreadPc)),
      lDeg,
      bDeg,
      distancePc,
      vrKms,
      vr16Kms: toFiniteNumber(row.vr16),
      vr84Kms: toFiniteNumber(row.vr84),
    });
  }
  if (coClouds.length === 0) {
    throw new Error(`Konietzka Radcliffe CO file yielded 0 valid clouds: ${coPath}`);
  }

  return { modelPoints, coClouds };
}

/** Loads Zucker et al. (2020) Star Formation Handbook sightlines and aggregated cloud complexes. */
export function loadZucker2020Handbook(filePath: string): Zucker2020Dataset {
  assertNonEmptyFile(filePath, 'Zucker 2020 Star Formation Handbook');
  const content = fs.readFileSync(filePath, 'utf8');
  const sightlines: ZuckerSightlineRecord[] = [];

  const vizierRows = parseVizierAsuTsv(content);
  if (vizierRows) {
    for (const row of vizierRows) {
      const name = toCleanString(row.Name ?? row.name ?? row.Cloud);
      const lDeg = toFiniteNumber(row.GLON ?? row.l);
      const bDeg = toFiniteNumber(row.GLAT ?? row.b);
      const d50Pc = toFiniteNumber(row.d50 ?? row.Dist ?? row.dist);
      if (!name || lDeg === null || bDeg === null || d50Pc === null || d50Pc <= 0) continue;

      const xCol = toFiniteNumber(row.x);
      const yCol = toFiniteNumber(row.y);
      const zCol = toFiniteNumber(row.z);
      const [xPc, yPc, zPc] =
        xCol !== null && yCol !== null && zCol !== null
          ? [xCol, yCol, zCol]
          : galacticSphericalToCartesian(lDeg, bDeg, d50Pc);

      sightlines.push({
        name,
        lDeg,
        bDeg,
        d16Pc: toFiniteNumber(row.d16),
        d50Pc,
        d84Pc: toFiniteNumber(row.d84),
        xPc,
        yPc,
        zPc,
      });
    }
  } else {
    const lines = content.split(/\r?\n/);
    let headers: string[] | null = null;
    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#')) continue;
      const tokens = trimmed.split(/\s+/);
      if (!headers) {
        headers = tokens.map((t) => t.toLowerCase());
        continue;
      }
      const rowMap: Record<string, string> = {};
      for (let i = 0; i < headers.length; i++) {
        const key = headers[i];
        if (key) rowMap[key] = tokens[i] ?? '';
      }

      const name = toCleanString(rowMap.name ?? rowMap.cloud);
      const lDeg = toFiniteNumber(rowMap.l ?? rowMap.glon);
      const bDeg = toFiniteNumber(rowMap.b ?? rowMap.glat);
      const d50Pc = toFiniteNumber(rowMap.d50 ?? rowMap.dist);
      if (!name || lDeg === null || bDeg === null || d50Pc === null || d50Pc <= 0) continue;

      const xCol = toFiniteNumber(rowMap.x);
      const yCol = toFiniteNumber(rowMap.y);
      const zCol = toFiniteNumber(rowMap.z);
      const [xPc, yPc, zPc] =
        xCol !== null && yCol !== null && zCol !== null
          ? [xCol, yCol, zCol]
          : galacticSphericalToCartesian(lDeg, bDeg, d50Pc);

      sightlines.push({
        name,
        lDeg,
        bDeg,
        d16Pc: toFiniteNumber(rowMap.d16),
        d50Pc,
        d84Pc: toFiniteNumber(rowMap.d84),
        xPc,
        yPc,
        zPc,
      });
    }
  }

  if (sightlines.length === 0) {
    throw new Error(`Zucker 2020 Handbook yielded 0 valid sightlines: ${filePath}`);
  }

  const byName = new Map<string, ZuckerSightlineRecord[]>();
  for (const sightline of sightlines) {
    const existing = byName.get(sightline.name);
    if (existing) {
      existing.push(sightline);
    } else {
      byName.set(sightline.name, [sightline]);
    }
  }

  const complexes: ZuckerCloudComplex[] = [];
  for (const [name, list] of byName.entries()) {
    const n = list.length;
    let sumX = 0;
    let sumY = 0;
    let sumZ = 0;
    let sumDist = 0;
    for (const item of list) {
      sumX += item.xPc;
      sumY += item.yPc;
      sumZ += item.zPc;
      sumDist += item.d50Pc;
    }
    const xPc = sumX / n;
    const yPc = sumY / n;
    const zPc = sumZ / n;
    const distancePc = sumDist / n;
    const lDeg = ((Math.atan2(yPc, xPc) / DEG_TO_RAD) + 360) % 360;
    const rTotal = Math.hypot(xPc, yPc, zPc);
    const bDeg = rTotal > 0 ? Math.asin(Math.min(1, Math.max(-1, zPc / rTotal))) / DEG_TO_RAD : 0;

    let sumSqSpread = 0;
    for (const item of list) {
      const dx = item.xPc - xPc;
      const dy = item.yPc - yPc;
      const dz = item.zPc - zPc;
      sumSqSpread += dx * dx + dy * dy + dz * dz;
    }
    const rmsSpreadPc = Math.sqrt(sumSqSpread / n);

    complexes.push({
      name,
      sightlineCount: n,
      lDeg,
      bDeg,
      distancePc,
      xPc,
      yPc,
      zPc,
      radiusPc: Math.max(12, rmsSpreadPc),
    });
  }

  return { sightlines, complexes };
}

/** Loads Redfield & Linsky (2008) 15 Local Interstellar Clouds from the arXiv tar.gz archive. */
export function loadRedfield2008Clic(tarGzPath: string): RedfieldClicCloud[] {
  assertNonEmptyFile(tarGzPath, 'Redfield & Linsky 2008 CLIC tar.gz');
  const clouds = parseRedfieldLinsky2008ClicFromTar(fs.readFileSync(tarGzPath));
  if (clouds.length === 0) {
    throw new Error(`Redfield & Linsky 2008 tar.gz yielded 0 CLIC clouds: ${tarGzPath}`);
  }
  return clouds;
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

/** Loads Reid et al. (2019) VLBI maser trigonometric parallaxes into Heliocentric Galactic kpc. */
export function loadReid2019Masers(tsvPath: string): ReidMaserRecord[] {
  assertNonEmptyFile(tsvPath, 'Reid 2019 VLBI Masers TSV');
  const rows = parseVizierAsuTsv(fs.readFileSync(tsvPath, 'utf8'));
  if (!rows) {
    throw new Error(`Reid 2019 masers file is not a valid VizieR ASU-TSV table: ${tsvPath}`);
  }

  const masers: ReidMaserRecord[] = [];
  for (const row of rows) {
    const name = toCleanString(row.Name ?? row.Source);
    const otherName = toCleanString(row.OName);
    const plx = toFiniteNumber(row.plx);
    if (!name || plx === null || plx <= 0) continue;

    const raRaw = row.RAJ2000 ?? '';
    const decRaw = row.DEJ2000 ?? '';
    const raHours = /[\s:]/.test(raRaw.trim())
      ? parseSexagesimalHours(raRaw)
      : (toFiniteNumber(row._RA ?? row['_RA.icrs']) ?? Number.NaN) / 15;
    const decDeg = /[\s:]/.test(decRaw.trim())
      ? parseSexagesimalDeg(decRaw)
      : toFiniteNumber(row._DE ?? row['_DE.icrs']) ?? Number.NaN;
    if (!Number.isFinite(raHours) || !Number.isFinite(decDeg)) continue;

    const distanceKpc = 1.0 / plx;
    const parallaxErrMas = toFiniteNumber(row.e_plx);
    const [xKpc, yKpc, zKpc] = equatorialToGalacticCartesian(raHours, decDeg, distanceKpc);
    const confidence: 'confirmed' | 'candidate' =
      parallaxErrMas !== null && parallaxErrMas >= 0 && parallaxErrMas / plx <= 0.25
        ? 'confirmed'
        : 'candidate';

    masers.push({
      name,
      otherName,
      raHours,
      decDeg,
      parallaxMas: plx,
      parallaxErrMas,
      distanceKpc,
      xKpc,
      yKpc,
      zKpc,
      vlsrKms: toFiniteNumber(row.VLSR),
      arm: toCleanString(row.Arm),
      confidence,
    });
  }

  if (masers.length === 0) {
    throw new Error(`Reid 2019 masers TSV yielded 0 valid records: ${tsvPath}`);
  }
  return masers;
}

/** Loads Miville-Deschenes et al. (2017) 12CO molecular clouds selecting near/far distance via INF. */
export function loadMiville2017CoClouds(tsvPath: string): MivilleCoCloudRecord[] {
  assertNonEmptyFile(tsvPath, 'Miville-Deschenes 2017 12CO Clouds TSV');
  const rows = parseVizierAsuTsv(fs.readFileSync(tsvPath, 'utf8'));
  if (!rows) {
    throw new Error(`Miville-Deschenes CO file is not a valid VizieR ASU-TSV table: ${tsvPath}`);
  }

  const clouds: MivilleCoCloudRecord[] = [];
  for (const row of rows) {
    const cloudId = toCleanString(row.Cloud);
    const lDeg = toFiniteNumber(row.GLON);
    const bDeg = toFiniteNumber(row.GLAT);
    const infRaw = toFiniteNumber(row.INF);
    const dNear = toFiniteNumber(row.Dnear);
    const dFar = toFiniteNumber(row.Dfar);
    const rNear = toFiniteNumber(row.Rnear);
    const rFar = toFiniteNumber(row.Rfar);
    const mNear = toFiniteNumber(row.Mnear);
    const mFar = toFiniteNumber(row.Mfar);

    if (!cloudId || lDeg === null || bDeg === null) continue;
    const infFlag: 0 | 1 = infRaw === 1 ? 1 : 0;
    const distanceKpc = infFlag === 1 ? dFar : dNear;
    const radiusPc = infFlag === 1 ? rFar : rNear;
    const massSolar = infFlag === 1 ? mFar : mNear;

    if (distanceKpc === null || distanceKpc <= 0) continue;
    const [xKpc, yKpc, zKpc] = galacticSphericalToCartesian(lDeg, bDeg, distanceKpc);

    clouds.push({
      cloudId,
      lDeg,
      bDeg,
      thetaDeg: toFiniteNumber(row.theta) ?? 0,
      vCentKms: toFiniteNumber(row.Vcent),
      rMaxDeg: toFiniteNumber(row.Rmax) ?? 0.1,
      rMinDeg: toFiniteNumber(row.Rmin) ?? 0.1,
      rAngDeg: toFiniteNumber(row.Rang) ?? 0.1,
      rGalKpc: toFiniteNumber(row.Rgal),
      infFlag,
      distanceKpc,
      radiusPc: Math.max(1.0, radiusPc ?? 10.0),
      massSolar: Math.max(0, massSolar ?? 1000),
      xKpc,
      yKpc,
      zKpc,
      confidence: 'candidate',
    });
  }

  if (clouds.length === 0) {
    throw new Error(`Miville-Deschenes 2017 CO TSV yielded 0 valid clouds: ${tsvPath}`);
  }
  return clouds;
}

/** Loads Anderson et al. (2014) WISE H II regions, solving missing distances via Reid 2019 VLSR. */
export function loadAnderson2014WiseHii(tsvPath: string): AndersonHiiRecord[] {
  assertNonEmptyFile(tsvPath, 'Anderson 2014 WISE H II Regions TSV');
  const rows = parseVizierAsuTsv(fs.readFileSync(tsvPath, 'utf8'));
  if (!rows) {
    throw new Error(`Anderson 2014 WISE H II file is not a valid VizieR ASU-TSV table: ${tsvPath}`);
  }

  interface ResolvedWiseDistance {
    distanceKpc: number;
    distanceErrKpc: number | null;
    distanceMethod: string;
    vlsrKms: number | null;
    confidence: 'confirmed' | 'candidate';
  }

  const resolveDirectOrKinematic = (row: Record<string, string>): ResolvedWiseDistance | null => {
    const lDeg = toFiniteNumber(row.GLON);
    const bDeg = toFiniteNumber(row.GLAT);
    if (lDeg === null || bDeg === null) return null;

    const vlsrKms =
      toFiniteNumber(row.Vi1) ??
      toFiniteNumber(row.Vi2) ??
      toFiniteNumber(row.Vi3) ??
      toFiniteNumber(row.Vi4) ??
      toFiniteNumber(row.Vm1) ??
      toFiniteNumber(row.Vm2) ??
      toFiniteNumber(row.Vm3);
    const directDistKpc = toFiniteNumber(row.Dist);
    const eDistKpc = toFiniteNumber(row.e_Dist);
    const meth = toCleanString(row.Meth);

    if (directDistKpc !== null && directDistKpc > 0) {
      const isDirectMeth =
        /^(?:m|p|s)$/i.test(meth) || /par|plx|maser|spect|phot|trig/i.test(meth);
      const isTightErr =
        eDistKpc !== null && eDistKpc >= 0 && eDistKpc / directDistKpc <= 0.25;
      return {
        distanceKpc: directDistKpc,
        distanceErrKpc: eDistKpc,
        distanceMethod: meth,
        vlsrKms,
        confidence: isDirectMeth || isTightErr ? 'confirmed' : 'candidate',
      };
    }

    const dNear = toFiniteNumber(row.Dnear);
    const dFar = toFiniteNumber(row.Dfar);
    const dTp = toFiniteNumber(row.Dtp);
    const kda = toCleanString(row.KDA).toUpperCase();

    let catalogKinematicKpc: number | null = null;
    if (kda === 'F' && dFar !== null && dFar > 0) {
      catalogKinematicKpc = dFar;
    } else if (kda === 'N' && dNear !== null && dNear > 0) {
      catalogKinematicKpc = dNear;
    } else if (kda === 'T' && dTp !== null && dTp > 0) {
      catalogKinematicKpc = dTp;
    } else if (dNear !== null && dNear > 0) {
      // Without an explicit KDA flag, favour conservative near-kinematic placement over unverified far distances.
      catalogKinematicKpc = dNear;
    } else if (dTp !== null && dTp > 0) {
      catalogKinematicKpc = dTp;
    } else if (dFar !== null && dFar > 0) {
      catalogKinematicKpc = dFar;
    }

    if (catalogKinematicKpc !== null && catalogKinematicKpc > 0) {
      return {
        distanceKpc: catalogKinematicKpc,
        distanceErrKpc: eDistKpc,
        distanceMethod: meth || 'WISE catalog kinematic',
        vlsrKms,
        confidence: 'candidate',
      };
    }

    if (vlsrKms !== null) {
      const solution = solveKinematicDistanceFromVlsr({ lDeg, bDeg, vlsrKms });
      if (solution && solution.distanceKpc > 0) {
        return {
          distanceKpc: solution.distanceKpc,
          distanceErrKpc: null,
          distanceMethod: meth || 'Reid 2019 kinematic VLSR',
          vlsrKms,
          confidence: 'candidate',
        };
      }
    }

    return null;
  };

  const rowResolutions: Array<ResolvedWiseDistance | null> = [];
  const groupDistanceMap = new Map<string, ResolvedWiseDistance>();

  for (const row of rows) {
    const resolved = resolveDirectOrKinematic(row);
    rowResolutions.push(resolved);
    if (!resolved) continue;

    const groupKey = toCleanString(row.Group);
    const hiiKey = toCleanString(row.HIIName);
    const wiseKey = toCleanString(row.WISE);
    for (const key of [groupKey, hiiKey, wiseKey]) {
      if (!key) continue;
      const existing = groupDistanceMap.get(key);
      if (!existing || (resolved.confidence === 'confirmed' && existing.confidence !== 'confirmed')) {
        groupDistanceMap.set(key, resolved);
      }
    }
  }

  const regions: AndersonHiiRecord[] = [];
  for (let idx = 0; idx < rows.length; idx++) {
    const row = rows[idx];
    if (!row) continue;
    const wiseName = toCleanString(row.WISE);
    const lDeg = toFiniteNumber(row.GLON);
    const bDeg = toFiniteNumber(row.GLAT);
    if (!wiseName || lDeg === null || bDeg === null) continue;

    const radArcsec = toFiniteNumber(row.Rad) ?? 0;
    let resolved = rowResolutions[idx] ?? null;

    if (!resolved) {
      const groupKey = toCleanString(row.Group);
      if (groupKey) {
        const inherited = groupDistanceMap.get(groupKey);
        if (inherited) {
          resolved = {
            distanceKpc: inherited.distanceKpc,
            distanceErrKpc: inherited.distanceErrKpc,
            distanceMethod: 'WISE HII group association',
            vlsrKms: inherited.vlsrKms,
            confidence: 'candidate',
          };
        }
      }
    }

    if (!resolved || resolved.distanceKpc <= 0) continue;

    const { distanceKpc, distanceErrKpc, distanceMethod, vlsrKms, confidence } = resolved;
    const radiusPc =
      radArcsec > 0
        ? Math.max(0.5, distanceKpc * 1000 * Math.tan((radArcsec / 3600) * DEG_TO_RAD))
        : 0.5;
    const [xKpc, yKpc, zKpc] = galacticSphericalToCartesian(lDeg, bDeg, distanceKpc);

    regions.push({
      wiseName,
      catalogClass: toCleanString(row.Cl),
      hiiName: toCleanString(row.HIIName),
      commonName: toCleanString(row.Name),
      lDeg,
      bDeg,
      radiusArcsec: radArcsec,
      distanceKpc,
      distanceErrKpc,
      distanceMethod,
      vlsrKms,
      radiusPc,
      xKpc,
      yKpc,
      zKpc,
      confidence,
    });
  }

  if (regions.length === 0) {
    throw new Error(`Anderson 2014 WISE H II TSV yielded 0 valid records: ${tsvPath}`);
  }
  return regions;
}

/** Loads Chen et al. (2020) Gaia DR2 3D dust molecular clouds (`chen_2020_molecular_clouds.tsv`). */
export function loadChen2020Clouds(tsvPath: string): ChenCloudRecord[] {
  assertNonEmptyFile(tsvPath, 'Chen 2020 Molecular Clouds TSV');
  const rows = parseVizierAsuTsv(fs.readFileSync(tsvPath, 'utf8'));
  if (!rows) {
    throw new Error(`Chen 2020 clouds file is not a valid VizieR ASU-TSV table: ${tsvPath}`);
  }

  const clouds: ChenCloudRecord[] = [];
  for (const row of rows) {
    const id = toCleanString(row.ID);
    const lDeg = toFiniteNumber(row.GLON);
    const bDeg = toFiniteNumber(row.GLAT);
    const d0Pc = toFiniteNumber(row.d0);
    if (!id || lDeg === null || bDeg === null || d0Pc === null || d0Pc <= 0) continue;

    const radiusPc = Math.max(1.0, toFiniteNumber(row.r) ?? 5.0);
    const distKpc = d0Pc / 1000;
    const [xKpc, yKpc, zKpc] = galacticSphericalToCartesian(lDeg, bDeg, distKpc);

    clouds.push({
      id,
      lDeg,
      bDeg,
      radiusPc,
      distancePc: d0Pc,
      distanceErrPc: toFiniteNumber(row.e_d0),
      depthPc: toFiniteNumber(row.deltad),
      massSolar: Math.max(0, toFiniteNumber(row.M) ?? 0),
      xKpc,
      yKpc,
      zKpc,
      confidence: 'confirmed',
    });
  }

  if (clouds.length === 0) {
    throw new Error(`Chen 2020 clouds TSV yielded 0 valid records: ${tsvPath}`);
  }
  return clouds;
}
