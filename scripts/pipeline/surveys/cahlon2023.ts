import {
  GALAXY_CONFIDENCE_CONFIRMED,
  KPC_PER_PC,
} from '../../../src/config/galacticConstants';
import {
  GalaxyHullKindCode,
  type GalaxyTileMeshBlock,
} from '../../../src/utils/galaxyTileCodec';
import { openFitsFile } from '../fitsReader';
import {
  applySeparableGaussianBlur3D,
  extractMarchingCubesIsosurface,
} from '../geometry/marchingCubes';
import { decimateTriangleMesh } from '../geometry/qemDecimation';
import {
  DEFAULT_TAUBIN_ITERATIONS,
  taubinSmoothMesh,
} from '../geometry/taubinSmoothing';
import {
  FITS_BINTABLE_CHUNK_ROWS,
  assertNonEmptyFile,
  findColumnName,
  toCleanString,
  toFiniteNumber,
} from './surveyParserUtils';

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
          xMin: xMin * KPC_PER_PC,
          xMax: xMax * KPC_PER_PC,
          yMin: yMin * KPC_PER_PC,
          yMax: yMax * KPC_PER_PC,
          zMin: zMin * KPC_PER_PC,
          zMax: zMax * KPC_PER_PC,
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
      ? cloudMeta.xPc * KPC_PER_PC
      : (sumX / pts.length) * KPC_PER_PC;
    const cyKpc = cloudMeta && Number.isFinite(cloudMeta.yPc)
      ? cloudMeta.yPc * KPC_PER_PC
      : (sumY / pts.length) * KPC_PER_PC;
    const czKpc = cloudMeta && Number.isFinite(cloudMeta.zPc)
      ? cloudMeta.zPc * KPC_PER_PC
      : (sumZ / pts.length) * KPC_PER_PC;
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
