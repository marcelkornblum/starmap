import {
  GALAXY_CONFIDENCE_CONFIRMED,
} from '../../src/utils/galaxyFieldCodec';
import {
  GalaxyHullKindCode,
  type GalaxyTileMeshBlock,
} from '../../src/utils/galaxyTileCodec';
import {
  applySeparableGaussianBlur3D,
  extractMarchingCubesIsosurface,
} from './geometry/marchingCubes';
import {
  computeVertexCentroid,
  type GalacticPoint3DPc,
} from './geometry/meshTopology';
import { buildUnitIcosphere } from './geometry/primitives';
import { decimateTriangleMesh } from './geometry/qemDecimation';
import {
  DEFAULT_TAUBIN_ITERATIONS,
  taubinSmoothMesh,
} from './geometry/taubinSmoothing';
import {
  galacticCartesianToHealpixNest,
  healpixNestToGalacticUnitVector,
  nsideToNpix,
} from './healpix';

const DEG_TO_RAD = Math.PI / 180;
const TWO_PI = 2 * Math.PI;
const PC_TO_KPC = 0.001;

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

/** Cahlon et al. (2023) Table 1 cloud summary entry. */
export interface CahlonCloudSummary {
  readonly id: string;
  readonly name: string;
  readonly complex: string;
  readonly xPc: number;
  readonly yPc: number;
  readonly zPc: number;
  readonly radiusPc: number;
  readonly componentId?: number;
}

/** Cahlon et al. (2023) Galactic_Positions 3D parsec voxel coordinate. */
export interface CahlonVoxelPoint {
  readonly componentId: number;
  readonly xPc: number;
  readonly yPc: number;
  readonly zPc: number;
}

/** Options controlling 3D cloud isosurface extraction, smoothing, and decimation. */
export interface CahlonMeshBuildOptions {
  readonly maxTrianglesPerCloud?: number;
  readonly minVoxelsPerCloud?: number;
  readonly isoFraction?: number;
  readonly gaussianSigmaCells?: number;
  readonly smoothingIterations?: number;
  readonly confidenceCode?: number;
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

function inferHealpixNside(pixelCount: number): number {
  const nside = Math.round(Math.sqrt(pixelCount / 12));
  if (nside < 1 || 12 * nside * nside !== pixelCount || (nside & (nside - 1)) !== 0) {
    throw new Error(`Invalid HEALPix pixel array length ${pixelCount}: expected 12 * nside^2`);
  }
  return nside;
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
  const nside = options.nside ?? inferHealpixNside(shellDistancesPc.length);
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
        const rKpc = (vertexRadiusPc[v] ?? 0) * PC_TO_KPC;
        boundPositionsList.push(
          (ico.directions[v * 3] ?? 0) * rKpc,
          (ico.directions[v * 3 + 1] ?? 0) * rKpc,
          (ico.directions[v * 3 + 2] ?? 0) * rKpc,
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
    radiusSumPc += Math.hypot(x, y, z) * 1000;
  }

  return {
    entityId: options.entityId ?? 'local-bubble',
    name: options.name ?? 'Local Bubble',
    kindCode: GalaxyHullKindCode.CavityBubble,
    confidenceCode: options.confidenceCode ?? GALAXY_CONFIDENCE_CONFIRMED,
    characteristicRadiusPc: finalVertCount > 0 ? radiusSumPc / finalVertCount : 0,
    centerKpc: computeVertexCentroid(mesh.positions),
    positionsKpc: mesh.positions,
    normals: mesh.normals,
    indices: mesh.indices,
  };
}

function parseLeadingOrTrailingInt(value: string): number | null {
  const trimmed = value.trim();
  if (/^\d+$/.test(trimmed)) return Number.parseInt(trimmed, 10);
  const match = trimmed.match(/(\d+)$/);
  if (match && match[1]) return Number.parseInt(match[1], 10);
  return null;
}

function resolveCahlonCloudMetaMap(
  cloudsMeta: readonly CahlonCloudSummary[],
  voxelComponentIds: ReadonlySet<number>,
): Map<number, CahlonCloudSummary> {
  const byDirectId = new Map<number, CahlonCloudSummary>();
  for (const cloud of cloudsMeta) {
    if (cloud.componentId !== undefined && Number.isInteger(cloud.componentId)) {
      byDirectId.set(cloud.componentId, cloud);
    } else {
      const parsed = parseLeadingOrTrailingInt(cloud.id);
      if (parsed !== null && !byDirectId.has(parsed)) {
        byDirectId.set(parsed, cloud);
      }
    }
  }

  let directHits = 0;
  let shiftedMinusOneHits = 0;
  let shiftedPlusOneHits = 0;
  for (const cid of voxelComponentIds) {
    if (byDirectId.has(cid)) directHits++;
    if (byDirectId.has(cid - 1)) shiftedMinusOneHits++;
    if (byDirectId.has(cid + 1)) shiftedPlusOneHits++;
  }

  const resolved = new Map<number, CahlonCloudSummary>();
  if (directHits >= shiftedMinusOneHits && directHits >= shiftedPlusOneHits && directHits > 0) {
    for (const cid of voxelComponentIds) {
      const meta = byDirectId.get(cid);
      if (meta) resolved.set(cid, meta);
    }
    return resolved;
  }

  if (shiftedMinusOneHits > directHits && shiftedMinusOneHits >= shiftedPlusOneHits) {
    for (const cid of voxelComponentIds) {
      const meta = byDirectId.get(cid - 1);
      if (meta) resolved.set(cid, meta);
    }
    return resolved;
  }

  if (shiftedPlusOneHits > directHits && shiftedPlusOneHits > shiftedMinusOneHits) {
    for (const cid of voxelComponentIds) {
      const meta = byDirectId.get(cid + 1);
      if (meta) resolved.set(cid, meta);
    }
    return resolved;
  }

  // Fallback to positional index mapping supporting 0..N-1 or 1..N component IDs
  const hasZero = voxelComponentIds.has(0);
  for (const cid of voxelComponentIds) {
    const idx = hasZero ? cid : cid - 1;
    const meta = cloudsMeta[idx];
    if (meta) resolved.set(cid, meta);
  }
  return resolved;
}

/**
 * Extracts Taubin-smoothed, QEM-decimated 3D molecular cloud meshes in kiloparsec units
 * from Cahlon et al. (2023) Table 1 metadata and Galactic_Positions voxel coordinates.
 */
export function buildCahlon3dCloudMeshes(
  cloudsMeta: readonly CahlonCloudSummary[],
  voxelPoints: readonly CahlonVoxelPoint[],
  options?: CahlonMeshBuildOptions,
): GalaxyTileMeshBlock[] {
  const maxTrianglesPerCloud = Math.max(16, Math.floor(options?.maxTrianglesPerCloud ?? 320));
  const minVoxelsPerCloud = Math.max(4, Math.floor(options?.minVoxelsPerCloud ?? 4));
  const isoFraction = options?.isoFraction ?? 0.35;
  const sigmaCells = options?.gaussianSigmaCells ?? 1.25;
  const smoothingIterations = options?.smoothingIterations ?? DEFAULT_TAUBIN_ITERATIONS;
  const confidenceCode = options?.confidenceCode ?? GALAXY_CONFIDENCE_CONFIRMED;

  const grouped = new Map<number, CahlonVoxelPoint[]>();
  for (const pt of voxelPoints) {
    if (
      !Number.isInteger(pt.componentId) ||
      pt.componentId < 0 ||
      pt.componentId >= 999999 ||
      !Number.isFinite(pt.xPc) ||
      !Number.isFinite(pt.yPc) ||
      !Number.isFinite(pt.zPc)
    ) {
      continue;
    }
    let list = grouped.get(pt.componentId);
    if (!list) {
      list = [];
      grouped.set(pt.componentId, list);
    }
    list.push(pt);
  }

  const componentIds = Array.from(grouped.keys()).sort((a, b) => a - b);
  const metaMap = resolveCahlonCloudMetaMap(cloudsMeta, new Set(componentIds));
  const padCells = 4;
  const meshes: GalaxyTileMeshBlock[] = [];

  for (const componentId of componentIds) {
    const pts = grouped.get(componentId);
    if (!pts || pts.length < minVoxelsPerCloud) continue;

    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    let minZ = Infinity;
    let maxZ = -Infinity;
    let sumX = 0;
    let sumY = 0;
    let sumZ = 0;

    for (const p of pts) {
      minX = Math.min(minX, p.xPc);
      maxX = Math.max(maxX, p.xPc);
      minY = Math.min(minY, p.yPc);
      maxY = Math.max(maxY, p.yPc);
      minZ = Math.min(minZ, p.zPc);
      maxZ = Math.max(maxZ, p.zPc);
      sumX += p.xPc;
      sumY += p.yPc;
      sumZ += p.zPc;
    }

    const spanPc = Math.max(maxX - minX, maxY - minY, maxZ - minZ, 1);
    const stepPc = Math.max(2.0, spanPc / 28);

    const xMin = minX - padCells * stepPc;
    const yMin = minY - padCells * stepPc;
    const zMin = minZ - padCells * stepPc;

    const nx = Math.max(10, Math.ceil((maxX - minX) / stepPc) + 1 + 2 * padCells);
    const ny = Math.max(10, Math.ceil((maxY - minY) / stepPc) + 1 + 2 * padCells);
    const nz = Math.max(10, Math.ceil((maxZ - minZ) / stepPc) + 1 + 2 * padCells);

    const xMax = xMin + (nx - 1) * stepPc;
    const yMax = yMin + (ny - 1) * stepPc;
    const zMax = zMin + (nz - 1) * stepPc;

    const rawGrid = new Float32Array(nx * ny * nz);
    for (const p of pts) {
      const fx = Math.min(nx - 2, Math.max(1, (p.xPc - xMin) / stepPc));
      const fy = Math.min(ny - 2, Math.max(1, (p.yPc - yMin) / stepPc));
      const fz = Math.min(nz - 2, Math.max(1, (p.zPc - zMin) / stepPc));
      const ix0 = Math.floor(fx);
      const iy0 = Math.floor(fy);
      const iz0 = Math.floor(fz);
      const tx = fx - ix0;
      const ty = fy - iy0;
      const tz = fz - iz0;

      for (let dz = 0; dz <= 1; dz++) {
        const wz = dz === 0 ? 1 - tz : tz;
        for (let dy = 0; dy <= 1; dy++) {
          const wy = dy === 0 ? 1 - ty : ty;
          for (let dx = 0; dx <= 1; dx++) {
            const wx = dx === 0 ? 1 - tx : tx;
            const idx = ix0 + dx + nx * (iy0 + dy + ny * (iz0 + dz));
            rawGrid[idx] = (rawGrid[idx] ?? 0) + wx * wy * wz;
          }
        }
      }
    }

    const blurred = applySeparableGaussianBlur3D(rawGrid, nx, ny, nz, sigmaCells);
    let peak = 0;
    for (let i = 0; i < blurred.length; i++) {
      const v = blurred[i] ?? 0;
      if (v > peak) peak = v;
    }
    if (peak <= 0) continue;
    for (let i = 0; i < blurred.length; i++) {
      blurred[i] = (blurred[i] ?? 0) / peak;
    }

    const rawSurface = extractMarchingCubesIsosurface(
      {
        nx,
        ny,
        nz,
        values: blurred,
        bounds: {
          xMin: xMin * PC_TO_KPC,
          xMax: xMax * PC_TO_KPC,
          yMin: yMin * PC_TO_KPC,
          yMax: yMax * PC_TO_KPC,
          zMin: zMin * PC_TO_KPC,
          zMax: zMax * PC_TO_KPC,
        },
      },
      isoFraction,
    );
    if (rawSurface.indices.length === 0) continue;

    let mesh = taubinSmoothMesh(rawSurface.positions, rawSurface.indices, {
      iterations: smoothingIterations,
    });
    if (mesh.indices.length / 3 > maxTrianglesPerCloud) {
      mesh = decimateTriangleMesh(mesh.positions, mesh.indices, maxTrianglesPerCloud);
    }

    const cloudMeta = metaMap.get(componentId);
    const entityId = cloudMeta && cloudMeta.id.trim().length > 0 ? cloudMeta.id : `cloud-cahlon-${componentId}`;
    const name = cloudMeta && (cloudMeta.name.trim().length > 0 || cloudMeta.complex.trim().length > 0)
      ? (cloudMeta.name.trim() || cloudMeta.complex.trim())
      : entityId;
    const cxKpc = cloudMeta && Number.isFinite(cloudMeta.xPc)
      ? cloudMeta.xPc * PC_TO_KPC
      : (sumX / pts.length) * PC_TO_KPC;
    const cyKpc = cloudMeta && Number.isFinite(cloudMeta.yPc)
      ? cloudMeta.yPc * PC_TO_KPC
      : (sumY / pts.length) * PC_TO_KPC;
    const czKpc = cloudMeta && Number.isFinite(cloudMeta.zPc)
      ? cloudMeta.zPc * PC_TO_KPC
      : (sumZ / pts.length) * PC_TO_KPC;
    const characteristicRadiusPc =
      cloudMeta && Number.isFinite(cloudMeta.radiusPc) && cloudMeta.radiusPc > 0
        ? cloudMeta.radiusPc
        : 0.5 * spanPc;

    meshes.push({
      entityId,
      name,
      kindCode: GalaxyHullKindCode.MolecularCloud,
      confidenceCode,
      characteristicRadiusPc,
      centerKpc: [cxKpc, cyKpc, czKpc],
      positionsKpc: mesh.positions,
      normals: mesh.normals,
      indices: mesh.indices,
    });
  }

  return meshes;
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
    const rKpc = baseRadiusPc * taper * PC_TO_KPC;

    const cx = (resampled[s * 3] ?? 0) * PC_TO_KPC;
    const cy = (resampled[s * 3 + 1] ?? 0) * PC_TO_KPC;
    const cz = (resampled[s * 3 + 2] ?? 0) * PC_TO_KPC;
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

  const capOffsetKpc = baseRadiusPc * 0.35 * PC_TO_KPC;
  positionsKpc[startPoleIdx * 3] = (resampled[0] ?? 0) * PC_TO_KPC - (tangents[0] ?? 0) * capOffsetKpc;
  positionsKpc[startPoleIdx * 3 + 1] = (resampled[1] ?? 0) * PC_TO_KPC - (tangents[1] ?? 0) * capOffsetKpc;
  positionsKpc[startPoleIdx * 3 + 2] = (resampled[2] ?? 0) * PC_TO_KPC - (tangents[2] ?? 0) * capOffsetKpc;

  const lastOff = (stations - 1) * 3;
  positionsKpc[endPoleIdx * 3] = (resampled[lastOff] ?? 0) * PC_TO_KPC + (tangents[lastOff] ?? 0) * capOffsetKpc;
  positionsKpc[endPoleIdx * 3 + 1] = (resampled[lastOff + 1] ?? 0) * PC_TO_KPC + (tangents[lastOff + 1] ?? 0) * capOffsetKpc;
  positionsKpc[endPoleIdx * 3 + 2] = (resampled[lastOff + 2] ?? 0) * PC_TO_KPC + (tangents[lastOff + 2] ?? 0) * capOffsetKpc;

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
