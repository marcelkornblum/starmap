import {
  GALAXY_CONFIDENCE_CONFIRMED,
  KPC_PER_PC,
} from '../../../src/config/galacticConstants';
import {
  GalaxyHullKindCode,
  type GalaxyTileMeshBlock,
} from '../../../src/utils/galaxyTileCodec';
import {
  computeVertexCentroid,
  type GalacticPoint3DPc,
} from '../geometry/meshTopology';
import {
  DEFAULT_TAUBIN_ITERATIONS,
  taubinSmoothMesh,
} from '../geometry/taubinSmoothing';
import {
  parseTabTable,
  toCleanString,
  toFiniteNumber,
} from './surveyParserUtils';

const TWO_PI = 2 * Math.PI;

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

/** Input parameters for sweeping the Konietzka et al. (2024) Radcliffe Wave spine mesh. */
export interface RadcliffeSpineMeshOptions {
  readonly spinePointsPc: readonly GalacticPoint3DPc[];
  readonly stations?: number;
  readonly radialSegments?: number;
  readonly radiusPc?: number;
  readonly smoothingIterations?: number;
  readonly entityId?: string;
  readonly name?: string;
  readonly confidenceCode?: number;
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

/**
 * Resamples the Konietzka et al. (2024) Radcliffe Wave 3D polyline onto uniform arc-length
 * stations, sweeps a parallel-transport cross-section with tapered closed pole caps, converts
 * coordinates to kiloparsecs, and applies volume-preserving Taubin smoothing.
 */
export function buildRadcliffeWaveSpineMesh(
  options: RadcliffeSpineMeshOptions,
): GalaxyTileMeshBlock {
  const cleanPoints = options.spinePointsPc.filter(
    (p, idx, arr) => {
      if (!Number.isFinite(p.xPc) || !Number.isFinite(p.yPc) || !Number.isFinite(p.zPc)) {
        return false;
      }
      if (idx === 0) return true;
      const prev = arr[idx - 1];
      if (!prev) return true;
      return Math.hypot(p.xPc - prev.xPc, p.yPc - prev.yPc, p.zPc - prev.zPc) > 1e-6;
    },
  );
  if (cleanPoints.length < 2) {
    throw new Error(`Radcliffe Wave spine requires at least 2 distinct finite points, got ${cleanPoints.length}`);
  }

  const stations = Math.max(4, Math.floor(options.stations ?? 48));
  const radialSegments = Math.max(6, Math.floor(options.radialSegments ?? 10));
  const baseRadiusPc = options.radiusPc ?? 45;
  if (!Number.isFinite(baseRadiusPc) || baseRadiusPc <= 0) {
    throw new Error(`Invalid Radcliffe Wave tube radiusPc: ${baseRadiusPc}`);
  }

  const cumLen = new Float64Array(cleanPoints.length);
  for (let i = 1; i < cleanPoints.length; i++) {
    const a = cleanPoints[i - 1];
    const b = cleanPoints[i];
    if (!a || !b) continue;
    cumLen[i] = (cumLen[i - 1] ?? 0) + Math.hypot(b.xPc - a.xPc, b.yPc - a.yPc, b.zPc - a.zPc);
  }
  const totalLengthPc = cumLen[cleanPoints.length - 1] ?? 0;
  if (totalLengthPc <= 1e-6) {
    throw new Error('Radcliffe Wave spine polyline has zero total arc length');
  }

  // Resample onto uniform arc-length stations
  const resampled = new Float64Array(stations * 3);
  let segIdx = 0;
  for (let s = 0; s < stations; s++) {
    const targetLen = (s / (stations - 1)) * totalLengthPc;
    while (segIdx < cleanPoints.length - 2 && (cumLen[segIdx + 1] ?? 0) < targetLen) {
      segIdx++;
    }
    const s0 = cumLen[segIdx] ?? 0;
    const s1 = cumLen[segIdx + 1] ?? totalLengthPc;
    const t = s1 > s0 ? Math.min(1, Math.max(0, (targetLen - s0) / (s1 - s0))) : 0;
    const p0 = cleanPoints[segIdx];
    const p1 = cleanPoints[segIdx + 1] ?? p0;
    if (!p0 || !p1) continue;
    resampled[s * 3] = p0.xPc + t * (p1.xPc - p0.xPc);
    resampled[s * 3 + 1] = p0.yPc + t * (p1.yPc - p0.yPc);
    resampled[s * 3 + 2] = p0.zPc + t * (p1.zPc - p0.zPc);
  }

  // Compute unit tangents and parallel-transport (Bishop) frames
  const tangents = new Float64Array(stations * 3);
  for (let s = 0; s < stations; s++) {
    const iPrev = Math.max(0, s - 1);
    const iNext = Math.min(stations - 1, s + 1);
    const tx = (resampled[iNext * 3] ?? 0) - (resampled[iPrev * 3] ?? 0);
    const ty = (resampled[iNext * 3 + 1] ?? 0) - (resampled[iPrev * 3 + 1] ?? 0);
    const tz = (resampled[iNext * 3 + 2] ?? 0) - (resampled[iPrev * 3 + 2] ?? 0);
    const len = Math.hypot(tx, ty, tz) || 1;
    tangents[s * 3] = tx / len;
    tangents[s * 3 + 1] = ty / len;
    tangents[s * 3 + 2] = tz / len;
  }

  const normalsFrame = new Float64Array(stations * 3);
  const binormalsFrame = new Float64Array(stations * 3);

  {
    const t0x = tangents[0] ?? 0;
    const t0y = tangents[1] ?? 0;
    const t0z = tangents[2] ?? 1;
    const refX = Math.abs(t0z) < 0.9 ? 0 : 1;
    const refY = 0;
    const refZ = Math.abs(t0z) < 0.9 ? 1 : 0;

    let bx = t0y * refZ - t0z * refY;
    let by = t0z * refX - t0x * refZ;
    let bz = t0x * refY - t0y * refX;
    const bLen = Math.hypot(bx, by, bz) || 1;
    bx /= bLen;
    by /= bLen;
    bz /= bLen;

    const nx = by * t0z - bz * t0y;
    const ny = bz * t0x - bx * t0z;
    const nz = bx * t0y - by * t0x;
    normalsFrame[0] = nx;
    normalsFrame[1] = ny;
    normalsFrame[2] = nz;
    binormalsFrame[0] = bx;
    binormalsFrame[1] = by;
    binormalsFrame[2] = bz;
  }

  for (let s = 1; s < stations; s++) {
    const pOff = (s - 1) * 3;
    const cOff = s * 3;
    const tPrevX = tangents[pOff] ?? 0;
    const tPrevY = tangents[pOff + 1] ?? 0;
    const tPrevZ = tangents[pOff + 2] ?? 0;
    const tCurrX = tangents[cOff] ?? 0;
    const tCurrY = tangents[cOff + 1] ?? 0;
    const tCurrZ = tangents[cOff + 2] ?? 0;

    let nx = normalsFrame[pOff] ?? 1;
    let ny = normalsFrame[pOff + 1] ?? 0;
    let nz = normalsFrame[pOff + 2] ?? 0;

    const ax = tPrevY * tCurrZ - tPrevZ * tCurrY;
    const ay = tPrevZ * tCurrX - tPrevX * tCurrZ;
    const az = tPrevX * tCurrY - tPrevY * tCurrX;
    const sinTheta = Math.hypot(ax, ay, az);
    if (sinTheta > 1e-8) {
      const kx = ax / sinTheta;
      const ky = ay / sinTheta;
      const kz = az / sinTheta;
      const cosTheta = Math.min(1, Math.max(-1, tPrevX * tCurrX + tPrevY * tCurrY + tPrevZ * tCurrZ));
      const oneMinusCos = 1 - cosTheta;
      const kDotN = kx * nx + ky * ny + kz * nz;
      const kCrossNX = ky * nz - kz * ny;
      const kCrossNY = kz * nx - kx * nz;
      const kCrossNZ = kx * ny - ky * nx;

      nx = nx * cosTheta + kCrossNX * sinTheta + kx * kDotN * oneMinusCos;
      ny = ny * cosTheta + kCrossNY * sinTheta + ky * kDotN * oneMinusCos;
      nz = nz * cosTheta + kCrossNZ * sinTheta + kz * kDotN * oneMinusCos;
    }

    // Re-orthogonalise against current tangent
    const dotT = nx * tCurrX + ny * tCurrY + nz * tCurrZ;
    nx -= dotT * tCurrX;
    ny -= dotT * tCurrY;
    nz -= dotT * tCurrZ;
    const nLen = Math.hypot(nx, ny, nz) || 1;
    nx /= nLen;
    ny /= nLen;
    nz /= nLen;

    const bx = tCurrY * nz - tCurrZ * ny;
    const by = tCurrZ * nx - tCurrX * nz;
    const bz = tCurrX * ny - tCurrY * nx;

    normalsFrame[cOff] = nx;
    normalsFrame[cOff + 1] = ny;
    normalsFrame[cOff + 2] = nz;
    binormalsFrame[cOff] = bx;
    binormalsFrame[cOff + 1] = by;
    binormalsFrame[cOff + 2] = bz;
  }

  // Sweep cross-section rings + start/end pole cap vertices
  const ringVertCount = stations * radialSegments;
  const startPoleIdx = ringVertCount;
  const endPoleIdx = ringVertCount + 1;
  const positionsKpc = new Float32Array((ringVertCount + 2) * 3);

  for (let s = 0; s < stations; s++) {
    const u = s / (stations - 1);
    const edgeDist = Math.min(u, 1 - u);
    const taper = edgeDist >= 0.08 ? 1 : 0.35 + 0.65 * Math.sin((edgeDist / 0.08) * Math.PI * 0.5);
    const rKpc = baseRadiusPc * taper * KPC_PER_PC;

    const cx = (resampled[s * 3] ?? 0) * KPC_PER_PC;
    const cy = (resampled[s * 3 + 1] ?? 0) * KPC_PER_PC;
    const cz = (resampled[s * 3 + 2] ?? 0) * KPC_PER_PC;
    const nx = normalsFrame[s * 3] ?? 1;
    const ny = normalsFrame[s * 3 + 1] ?? 0;
    const nz = normalsFrame[s * 3 + 2] ?? 0;
    const bx = binormalsFrame[s * 3] ?? 0;
    const by = binormalsFrame[s * 3 + 1] ?? 1;
    const bz = binormalsFrame[s * 3 + 2] ?? 0;

    for (let j = 0; j < radialSegments; j++) {
      const phi = (j / radialSegments) * TWO_PI;
      const cosPhi = Math.cos(phi);
      const sinPhi = Math.sin(phi);
      const vOff = (s * radialSegments + j) * 3;
      positionsKpc[vOff] = cx + rKpc * (cosPhi * nx + sinPhi * bx);
      positionsKpc[vOff + 1] = cy + rKpc * (cosPhi * ny + sinPhi * by);
      positionsKpc[vOff + 2] = cz + rKpc * (cosPhi * nz + sinPhi * bz);
    }
  }

  const capOffsetKpc = baseRadiusPc * 0.35 * KPC_PER_PC;
  positionsKpc[startPoleIdx * 3] = (resampled[0] ?? 0) * KPC_PER_PC - (tangents[0] ?? 0) * capOffsetKpc;
  positionsKpc[startPoleIdx * 3 + 1] = (resampled[1] ?? 0) * KPC_PER_PC - (tangents[1] ?? 0) * capOffsetKpc;
  positionsKpc[startPoleIdx * 3 + 2] = (resampled[2] ?? 0) * KPC_PER_PC - (tangents[2] ?? 0) * capOffsetKpc;

  const lastOff = (stations - 1) * 3;
  positionsKpc[endPoleIdx * 3] = (resampled[lastOff] ?? 0) * KPC_PER_PC + (tangents[lastOff] ?? 0) * capOffsetKpc;
  positionsKpc[endPoleIdx * 3 + 1] = (resampled[lastOff + 1] ?? 0) * KPC_PER_PC + (tangents[lastOff + 1] ?? 0) * capOffsetKpc;
  positionsKpc[endPoleIdx * 3 + 2] = (resampled[lastOff + 2] ?? 0) * KPC_PER_PC + (tangents[lastOff + 2] ?? 0) * capOffsetKpc;

  const indicesList: number[] = [];
  for (let s = 0; s < stations - 1; s++) {
    const r0 = s * radialSegments;
    const r1 = (s + 1) * radialSegments;
    for (let j = 0; j < radialSegments; j++) {
      const jNext = (j + 1) % radialSegments;
      const a = r0 + j;
      const b = r1 + j;
      const c = r1 + jNext;
      const d = r0 + jNext;
      indicesList.push(a, c, b, a, d, c);
    }
  }

  for (let j = 0; j < radialSegments; j++) {
    const jNext = (j + 1) % radialSegments;
    indicesList.push(startPoleIdx, jNext, j);
    const lastRing = (stations - 1) * radialSegments;
    indicesList.push(endPoleIdx, lastRing + j, lastRing + jNext);
  }

  const smoothed = taubinSmoothMesh(positionsKpc, new Uint32Array(indicesList), {
    iterations: options.smoothingIterations ?? DEFAULT_TAUBIN_ITERATIONS,
  });

  return {
    entityId: options.entityId ?? 'radcliffe-wave',
    name: options.name ?? 'Radcliffe Wave',
    kindCode: GalaxyHullKindCode.RadcliffeSpine,
    confidenceCode: options.confidenceCode ?? GALAXY_CONFIDENCE_CONFIRMED,
    characteristicRadiusPc: Math.max(baseRadiusPc, 0.5 * totalLengthPc),
    centerKpc: computeVertexCentroid(smoothed.positions),
    positionsKpc: smoothed.positions,
    normals: smoothed.normals,
    indices: smoothed.indices,
  };
}
