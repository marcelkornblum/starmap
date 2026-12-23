import {
  DEG_TO_RAD,
  GALAXY_CONFIDENCE_CONFIRMED,
} from '../../../src/config/galacticConstants';
import {
  GalaxyHullKindCode,
  type GalaxyTileMeshBlock,
} from '../../../src/utils/galaxyTileCodec';
import { openFitsFile } from '../fitsReader';
import { computeVertexCentroid } from '../geometry/meshTopology';
import { buildUnitIcosphere } from '../geometry/primitives';
import { decimateTriangleMesh } from '../geometry/qemDecimation';
import {
  DEFAULT_TAUBIN_ITERATIONS,
  taubinSmoothMesh,
} from '../geometry/taubinSmoothing';
import {
  galacticCartesianToHealpixNest,
  galacticLbToHealpixNest,
  healpixNestToGalacticUnitVector,
  nsideToNpix,
  ringToNest,
} from '../healpix';
import {
  FITS_BINTABLE_CHUNK_ROWS,
  assertNonEmptyFile,
  findColumnName,
  inferHealpixNsideFromCount,
  toFiniteNumber,
} from './surveyParserUtils';

const TWO_PI = 2 * Math.PI;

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

/** Input parameters for building the O'Neill et al. (2024) Local Bubble 3D shell mesh. */
export interface LocalBubbleMeshOptions {
  readonly shellDistancesPc: Float64Array | Float32Array;
  readonly nside?: number;
  readonly maxShellRadiusPc?: number;
  readonly minShellRadiusPc?: number;
  readonly subdivisions?: number;
  readonly kernelRadiusDeg?: number;
  readonly targetTriangles?: number;
  readonly smoothingIterations?: number;
  readonly entityId?: string;
  readonly name?: string;
  readonly confidenceCode?: number;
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

/**
 * Constructs the O'Neill et al. (2024) Local Bubble / Local Chimney 3D shell mesh from a
 * NEST-ordered HEALPix radial distance array via angular cone-kernel downsampling onto a
 * subdivided icosphere, open-chimney cap culling, Taubin smoothing, and QEM decimation.
 */
export function buildLocalBubbleMeshFromHealpixShell(
  options: LocalBubbleMeshOptions,
): GalaxyTileMeshBlock {
  const { shellDistancesPc } = options;
  const inferredNside = options.nside ?? inferHealpixNsideFromCount(shellDistancesPc.length);
  if (inferredNside === null) {
    throw new Error(`Invalid HEALPix pixel array length ${shellDistancesPc.length}: expected 12 * nside^2`);
  }
  const nside = inferredNside;
  const expectedNpix = nsideToNpix(nside);
  if (shellDistancesPc.length !== expectedNpix) {
    throw new Error(`Expected ${expectedNpix} HEALPix pixels for nside=${nside}, got ${shellDistancesPc.length}`);
  }

  const maxShellRadiusPc = options.maxShellRadiusPc ?? 600;
  const minShellRadiusPc = options.minShellRadiusPc ?? 1;
  const subdivisions = options.subdivisions ?? 4;
  const smoothingIterations = options.smoothingIterations ?? DEFAULT_TAUBIN_ITERATIONS;
  const pixelAngularRad = Math.sqrt((4 * Math.PI) / expectedNpix);
  const coneRad = Math.max((options.kernelRadiusDeg ?? 4.5) * DEG_TO_RAD, 1.75 * pixelAngularRad);
  const cosCone = Math.cos(Math.min(Math.PI, coneRad));

  const ico = buildUnitIcosphere(subdivisions);
  const vertexCount = ico.directions.length / 3;

  // Precompute spherical (theta, phi) cell bins covering all icosphere directions within coneRad
  const nTheta = 48;
  const nPhi = 64;
  const dTheta = Math.PI / nTheta;
  const dPhi = TWO_PI / nPhi;
  const cosCellBound = Math.cos(Math.min(Math.PI, coneRad + 0.5 * dTheta + 0.5 * dPhi + 1e-4));
  const cellCandidates: Array<Uint16Array> = new Array(nTheta * nPhi);

  for (let it = 0; it < nTheta; it++) {
    const thetaMid = (it + 0.5) * dTheta;
    const sinT = Math.sin(thetaMid);
    const cosT = Math.cos(thetaMid);
    for (let ip = 0; ip < nPhi; ip++) {
      const phiMid = (ip + 0.5) * dPhi;
      const cx = sinT * Math.cos(phiMid);
      const cy = sinT * Math.sin(phiMid);
      const cz = cosT;
      const matches: number[] = [];
      for (let v = 0; v < vertexCount; v++) {
        const off = v * 3;
        const dot = cx * (ico.directions[off] ?? 0) + cy * (ico.directions[off + 1] ?? 0) + cz * (ico.directions[off + 2] ?? 0);
        if (dot >= cosCellBound) {
          matches.push(v);
        }
      }
      cellCandidates[it * nPhi + ip] = new Uint16Array(matches);
    }
  }

  const totalWeight = new Float64Array(vertexCount);
  const validWeight = new Float64Array(vertexCount);
  const weightedDist = new Float64Array(vertexCount);

  const isPixelValid = (d: number): boolean =>
    Number.isFinite(d) && d > minShellRadiusPc && d <= maxShellRadiusPc;

  for (let p = 0; p < expectedNpix; p++) {
    const d = shellDistancesPc[p] ?? NaN;
    const valid = isPixelValid(d);
    const [ux, uy, uz] = healpixNestToGalacticUnitVector(nside, p);
    const theta = Math.acos(Math.min(1, Math.max(-1, uz)));
    let phi = Math.atan2(uy, ux);
    if (phi < 0) phi += TWO_PI;

    const it = Math.min(nTheta - 1, Math.max(0, Math.floor(theta / dTheta)));
    const ip = Math.min(nPhi - 1, Math.max(0, Math.floor(phi / dPhi)));
    const candidates = cellCandidates[it * nPhi + ip];
    if (!candidates) continue;

    for (let k = 0; k < candidates.length; k++) {
      const v = candidates[k] ?? 0;
      const off = v * 3;
      const dot =
        ux * (ico.directions[off] ?? 0) +
        uy * (ico.directions[off + 1] ?? 0) +
        uz * (ico.directions[off + 2] ?? 0);
      if (dot < cosCone) continue;

      const ang = Math.acos(Math.min(1, Math.max(-1, dot)));
      const w = 0.5 * (1 + Math.cos((Math.PI * ang) / coneRad));
      totalWeight[v] = (totalWeight[v] ?? 0) + w;
      if (valid) {
        validWeight[v] = (validWeight[v] ?? 0) + w;
        weightedDist[v] = (weightedDist[v] ?? 0) + w * d;
      }
    }
  }

  const isBoundVertex = new Uint8Array(vertexCount);
  const vertexRadiusPc = new Float64Array(vertexCount);

  for (let v = 0; v < vertexCount; v++) {
    const off = v * 3;
    const ux = ico.directions[off] ?? 0;
    const uy = ico.directions[off + 1] ?? 0;
    const uz = ico.directions[off + 2] ?? 0;
    const centerPix = galacticCartesianToHealpixNest(nside, ux, uy, uz);
    const centerDist = shellDistancesPc[centerPix] ?? NaN;
    const centerValid = isPixelValid(centerDist);
    const tw = totalWeight[v] ?? 0;
    const vw = validWeight[v] ?? 0;
    const ratio = tw > 0 ? vw / tw : 0;

    if (vw > 0 && (centerValid || ratio >= 0.5)) {
      isBoundVertex[v] = 1;
      vertexRadiusPc[v] = (weightedDist[v] ?? 0) / vw;
    } else if (centerValid && tw === 0) {
      isBoundVertex[v] = 1;
      vertexRadiusPc[v] = centerDist;
    }
  }

  // Filter out open Galactic chimney cap triangles and compact bound vertices
  const remap = new Int32Array(vertexCount).fill(-1);
  const boundPositionsList: number[] = [];
  const boundIndicesList: number[] = [];

  for (let i = 0; i < ico.indices.length; i += 3) {
    const a = ico.indices[i] ?? 0;
    const b = ico.indices[i + 1] ?? 0;
    const c = ico.indices[i + 2] ?? 0;
    if (isBoundVertex[a] === 0 || isBoundVertex[b] === 0 || isBoundVertex[c] === 0) {
      continue;
    }
    const triVerts = [a, b, c];
    for (const v of triVerts) {
      let mapped = remap[v] ?? -1;
      if (mapped === -1) {
        mapped = boundPositionsList.length / 3;
        remap[v] = mapped;
        const rPc = vertexRadiusPc[v] ?? 0;
        boundPositionsList.push(
          (ico.directions[v * 3] ?? 0) * rPc,
          (ico.directions[v * 3 + 1] ?? 0) * rPc,
          (ico.directions[v * 3 + 2] ?? 0) * rPc,
        );
      }
      boundIndicesList.push(mapped);
    }
  }

  if (boundIndicesList.length === 0) {
    throw new Error('No valid Local Bubble shell vertices found within shell radius bounds');
  }

  const originInterior: readonly [number, number, number] = [0, 0, 0];
  let mesh = taubinSmoothMesh(
    new Float32Array(boundPositionsList),
    new Uint32Array(boundIndicesList),
    {
      iterations: smoothingIterations,
      interiorPoint: originInterior,
      preserveBoundary: false,
    },
  );

  const rawTriCount = mesh.indices.length / 3;
  if (options.targetTriangles !== undefined) {
    const safeTarget = Math.max(1000, Math.floor(options.targetTriangles));
    if (rawTriCount > safeTarget) {
      mesh = decimateTriangleMesh(mesh.positions, mesh.indices, safeTarget, {
        interiorPoint: originInterior,
        preserveBoundary: true,
      });
    }
  }

  const finalVertCount = mesh.positions.length / 3;
  let radiusSumPc = 0;
  for (let v = 0; v < finalVertCount; v++) {
    const x = mesh.positions[v * 3] ?? 0;
    const y = mesh.positions[v * 3 + 1] ?? 0;
    const z = mesh.positions[v * 3 + 2] ?? 0;
    radiusSumPc += Math.hypot(x, y, z);
  }

  return {
    entityId: options.entityId ?? 'local-bubble',
    name: options.name ?? 'Local Bubble',
    kindCode: GalaxyHullKindCode.CavityBubble,
    confidenceCode: options.confidenceCode ?? GALAXY_CONFIDENCE_CONFIRMED,
    reticleType: 'ism',
    isLandmark: true,
    isRenderEligible: true,
    characteristicRadiusPc: finalVertCount > 0 ? radiusSumPc / finalVertCount : 0,
    center: computeVertexCentroid(mesh.positions),
    positions: mesh.positions,
    normals: mesh.normals,
    indices: mesh.indices,
  };
}
