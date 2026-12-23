import { openFitsFile, type FitsCellValue, type FitsHduInfo } from '../fitsReader';
import {
  angToPixRing,
  galacticCartesianToHealpixNest,
  nsideToNpix,
} from '../healpix';
import {
  assertNonEmptyFile,
  findColumnName,
  toFiniteNumber,
} from './surveyParserUtils';

const EDENHOFER_MAX_CACHED_SLABS = 8; // 8 * ~3.14 MiB = ~25.1 MiB (< 32 MiB)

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
