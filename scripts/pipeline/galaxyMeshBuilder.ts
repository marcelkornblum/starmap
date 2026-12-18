import {
  GALAXY_CONFIDENCE_CONFIRMED,
} from '../../src/utils/galaxyFieldCodec';
import {
  GALAXY_TILE_MIN_SEMI_AXIS_KPC,
  GalaxyHullKindCode,
  type GalaxyTileEllipsoidRecord,
  type GalaxyTileMeshBlock,
} from '../../src/utils/galaxyTileCodec';
import {
  galacticCartesianToHealpixNest,
  healpixNestToGalacticUnitVector,
  nsideToNpix,
} from './healpix';

const DEG_TO_RAD = Math.PI / 180;
const TWO_PI = 2 * Math.PI;
const PC_TO_KPC = 0.001;

const DEFAULT_TAUBIN_ITERATIONS = 8;
const DEFAULT_TAUBIN_LAMBDA = 0.5;
const DEFAULT_TAUBIN_MU = -0.53;

/** Indexed 3D triangle mesh with unit outward vertex normals. */
export interface IndexedTriangleMesh {
  readonly positions: Float32Array;
  readonly normals: Float32Array;
  readonly indices: Uint32Array;
}

/** Configuration options for volume-preserving Taubin lambda|mu smoothing. */
export interface TaubinSmoothOptions {
  readonly iterations?: number;
  readonly lambda?: number;
  readonly mu?: number;
  readonly interiorPoint?: readonly [number, number, number];
  readonly preserveBoundary?: boolean;
}

/** Configuration options for quadric edge-collapse mesh decimation. */
export interface DecimateMeshOptions {
  readonly interiorPoint?: readonly [number, number, number];
  readonly preserveBoundary?: boolean;
}

/** Axis-aligned 3D bounds of a scalar field grid. */
export interface ScalarFieldBounds3D {
  readonly xMin: number;
  readonly xMax: number;
  readonly yMin: number;
  readonly yMax: number;
  readonly zMin: number;
  readonly zMax: number;
}

/** Regular 3D scalar density grid indexed by ix + nx * (iy + ny * iz). */
export interface ScalarField3D {
  readonly nx: number;
  readonly ny: number;
  readonly nz: number;
  readonly values: Float32Array | Float64Array;
  readonly bounds: ScalarFieldBounds3D;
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

/** 3D point in Heliocentric Galactic J2000 parsec coordinates. */
export interface GalacticPoint3DPc {
  readonly xPc: number;
  readonly yPc: number;
  readonly zPc: number;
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

/** Input parameters for constructing an oriented 3D Galactic analytical ellipsoid. */
export interface GalacticOrientedEllipsoidInput {
  readonly entityId: string;
  readonly name: string;
  readonly kindCode: GalaxyHullKindCode;
  readonly confidenceCode?: number;
  readonly characteristicRadiusPc?: number;
  readonly lDeg: number;
  readonly bDeg: number;
  readonly distKpc: number;
  readonly radialSemiAxisKpc: number;
  readonly majorTransverseSemiAxisKpc: number;
  readonly minorTransverseSemiAxisKpc: number;
  readonly positionAngleDeg?: number;
}

const MC_EDGE_CORNERS: readonly (readonly [number, number])[] = [
  [0, 1],
  [1, 2],
  [2, 3],
  [3, 0],
  [4, 5],
  [5, 6],
  [6, 7],
  [7, 4],
  [0, 4],
  [1, 5],
  [2, 6],
  [3, 7],
];

const MC_EDGE_TABLE = buildMcEdgeTable();

function buildMcEdgeTable(): Int32Array {
  const table = new Int32Array(256);
  for (let mask = 0; mask < 256; mask++) {
    let bits = 0;
    for (let e = 0; e < 12; e++) {
      const pair = MC_EDGE_CORNERS[e];
      if (!pair) continue;
      const bitA = (mask >> pair[0]) & 1;
      const bitB = (mask >> pair[1]) & 1;
      if (bitA !== bitB) {
        bits |= 1 << e;
      }
    }
    table[mask] = bits;
  }
  return table;
}

// Paul Bourke / Cory Gene Bloyd 256-case Marching Cubes triangulation table (16 ints per case).
const MC_TRI_TABLE = new Int32Array([
  -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1,
  0, 8, 3, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1,
  0, 1, 9, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1,
  1, 8, 3, 9, 8, 1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1,
  1, 2, 10, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1,
  0, 8, 3, 1, 2, 10, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1,
  9, 2, 10, 0, 2, 9, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1,
  2, 8, 3, 2, 10, 8, 10, 9, 8, -1, -1, -1, -1, -1, -1, -1,
  3, 11, 2, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1,
  0, 11, 2, 8, 11, 0, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1,
  1, 9, 0, 2, 3, 11, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1,
  1, 11, 2, 1, 9, 11, 9, 8, 11, -1, -1, -1, -1, -1, -1, -1,
  3, 10, 1, 11, 10, 3, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1,
  0, 10, 1, 0, 8, 10, 8, 11, 10, -1, -1, -1, -1, -1, -1, -1,
  3, 9, 0, 3, 11, 9, 11, 10, 9, -1, -1, -1, -1, -1, -1, -1,
  9, 8, 10, 10, 8, 11, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1,
  4, 7, 8, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1,
  4, 3, 0, 7, 3, 4, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1,
  0, 1, 9, 8, 4, 7, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1,
  4, 1, 9, 4, 7, 1, 7, 3, 1, -1, -1, -1, -1, -1, -1, -1,
  1, 2, 10, 8, 4, 7, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1,
  3, 4, 7, 3, 0, 4, 1, 2, 10, -1, -1, -1, -1, -1, -1, -1,
  9, 2, 10, 9, 0, 2, 8, 4, 7, -1, -1, -1, -1, -1, -1, -1,
  2, 10, 9, 2, 9, 7, 2, 7, 3, 7, 9, 4, -1, -1, -1, -1,
  8, 4, 7, 3, 11, 2, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1,
  11, 4, 7, 11, 2, 4, 2, 0, 4, -1, -1, -1, -1, -1, -1, -1,
  9, 0, 1, 8, 4, 7, 2, 3, 11, -1, -1, -1, -1, -1, -1, -1,
  4, 7, 11, 9, 4, 11, 9, 11, 2, 9, 2, 1, -1, -1, -1, -1,
  3, 10, 1, 3, 11, 10, 7, 8, 4, -1, -1, -1, -1, -1, -1, -1,
  1, 11, 10, 1, 4, 11, 1, 0, 4, 7, 11, 4, -1, -1, -1, -1,
  4, 7, 8, 9, 0, 11, 9, 11, 10, 11, 0, 3, -1, -1, -1, -1,
  4, 7, 11, 4, 11, 9, 9, 11, 10, -1, -1, -1, -1, -1, -1, -1,
  9, 5, 4, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1,
  9, 5, 4, 0, 8, 3, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1,
  0, 5, 4, 1, 5, 0, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1,
  8, 5, 4, 8, 3, 5, 3, 1, 5, -1, -1, -1, -1, -1, -1, -1,
  1, 2, 10, 9, 5, 4, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1,
  3, 0, 8, 1, 2, 10, 4, 9, 5, -1, -1, -1, -1, -1, -1, -1,
  5, 2, 10, 5, 4, 2, 4, 0, 2, -1, -1, -1, -1, -1, -1, -1,
  2, 10, 5, 3, 2, 5, 3, 5, 4, 3, 4, 8, -1, -1, -1, -1,
  9, 5, 4, 2, 3, 11, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1,
  0, 11, 2, 0, 8, 11, 4, 9, 5, -1, -1, -1, -1, -1, -1, -1,
  0, 5, 4, 0, 1, 5, 2, 3, 11, -1, -1, -1, -1, -1, -1, -1,
  2, 1, 5, 2, 5, 8, 2, 8, 11, 4, 8, 5, -1, -1, -1, -1,
  10, 3, 11, 10, 1, 3, 9, 5, 4, -1, -1, -1, -1, -1, -1, -1,
  4, 9, 5, 0, 8, 1, 8, 10, 1, 8, 11, 10, -1, -1, -1, -1,
  5, 4, 0, 5, 0, 11, 5, 11, 10, 11, 0, 3, -1, -1, -1, -1,
  5, 4, 8, 5, 8, 10, 10, 8, 11, -1, -1, -1, -1, -1, -1, -1,
  9, 7, 8, 5, 7, 9, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1,
  9, 3, 0, 9, 5, 3, 5, 7, 3, -1, -1, -1, -1, -1, -1, -1,
  0, 7, 8, 0, 1, 7, 1, 5, 7, -1, -1, -1, -1, -1, -1, -1,
  1, 5, 3, 3, 5, 7, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1,
  9, 7, 8, 9, 5, 7, 10, 1, 2, -1, -1, -1, -1, -1, -1, -1,
  10, 1, 2, 9, 5, 0, 5, 3, 0, 5, 7, 3, -1, -1, -1, -1,
  8, 0, 2, 8, 2, 5, 8, 5, 7, 10, 5, 2, -1, -1, -1, -1,
  2, 10, 5, 2, 5, 3, 3, 5, 7, -1, -1, -1, -1, -1, -1, -1,
  7, 9, 5, 7, 8, 9, 3, 11, 2, -1, -1, -1, -1, -1, -1, -1,
  9, 5, 7, 9, 7, 2, 9, 2, 0, 2, 7, 11, -1, -1, -1, -1,
  2, 3, 11, 0, 1, 8, 1, 7, 8, 1, 5, 7, -1, -1, -1, -1,
  11, 2, 1, 11, 1, 7, 7, 1, 5, -1, -1, -1, -1, -1, -1, -1,
  9, 5, 8, 8, 5, 7, 10, 1, 3, 10, 3, 11, -1, -1, -1, -1,
  5, 7, 0, 5, 0, 9, 7, 11, 0, 1, 0, 10, 11, 10, 0, -1,
  11, 10, 0, 11, 0, 3, 10, 5, 0, 8, 0, 7, 5, 7, 0, -1,
  11, 10, 5, 7, 11, 5, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1,
  10, 6, 5, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1,
  0, 8, 3, 5, 10, 6, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1,
  9, 0, 1, 5, 10, 6, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1,
  1, 8, 3, 1, 9, 8, 5, 10, 6, -1, -1, -1, -1, -1, -1, -1,
  1, 6, 5, 2, 6, 1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1,
  1, 6, 5, 1, 2, 6, 3, 0, 8, -1, -1, -1, -1, -1, -1, -1,
  9, 6, 5, 9, 0, 6, 0, 2, 6, -1, -1, -1, -1, -1, -1, -1,
  5, 9, 8, 5, 8, 2, 5, 2, 6, 3, 2, 8, -1, -1, -1, -1,
  2, 3, 11, 10, 6, 5, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1,
  11, 0, 8, 11, 2, 0, 10, 6, 5, -1, -1, -1, -1, -1, -1, -1,
  0, 1, 9, 2, 3, 11, 5, 10, 6, -1, -1, -1, -1, -1, -1, -1,
  5, 10, 6, 1, 9, 2, 9, 11, 2, 9, 8, 11, -1, -1, -1, -1,
  6, 3, 11, 6, 5, 3, 5, 1, 3, -1, -1, -1, -1, -1, -1, -1,
  0, 8, 11, 0, 11, 5, 0, 5, 1, 5, 11, 6, -1, -1, -1, -1,
  3, 11, 6, 0, 3, 6, 0, 6, 5, 0, 5, 9, -1, -1, -1, -1,
  6, 5, 9, 6, 9, 11, 11, 9, 8, -1, -1, -1, -1, -1, -1, -1,
  5, 10, 6, 4, 7, 8, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1,
  4, 3, 0, 4, 7, 3, 6, 5, 10, -1, -1, -1, -1, -1, -1, -1,
  1, 9, 0, 5, 10, 6, 8, 4, 7, -1, -1, -1, -1, -1, -1, -1,
  10, 6, 5, 1, 9, 7, 1, 7, 3, 7, 9, 4, -1, -1, -1, -1,
  6, 1, 2, 6, 5, 1, 4, 7, 8, -1, -1, -1, -1, -1, -1, -1,
  1, 2, 5, 5, 2, 6, 3, 0, 4, 3, 4, 7, -1, -1, -1, -1,
  8, 4, 7, 9, 0, 5, 0, 6, 5, 0, 2, 6, -1, -1, -1, -1,
  7, 3, 9, 7, 9, 4, 3, 2, 9, 5, 9, 6, 2, 6, 9, -1,
  3, 11, 2, 7, 8, 4, 10, 6, 5, -1, -1, -1, -1, -1, -1, -1,
  5, 10, 6, 4, 7, 2, 4, 2, 0, 2, 7, 11, -1, -1, -1, -1,
  0, 1, 9, 4, 7, 8, 2, 3, 11, 5, 10, 6, -1, -1, -1, -1,
  9, 2, 1, 9, 11, 2, 9, 4, 11, 7, 11, 4, 5, 10, 6, -1,
  8, 4, 7, 3, 11, 5, 3, 5, 1, 5, 11, 6, -1, -1, -1, -1,
  5, 1, 11, 5, 11, 6, 1, 0, 11, 7, 11, 4, 0, 4, 11, -1,
  0, 5, 9, 0, 6, 5, 0, 3, 6, 11, 6, 3, 8, 4, 7, -1,
  6, 5, 9, 6, 9, 11, 4, 7, 9, 7, 11, 9, -1, -1, -1, -1,
  10, 4, 9, 6, 4, 10, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1,
  4, 10, 6, 4, 9, 10, 0, 8, 3, -1, -1, -1, -1, -1, -1, -1,
  10, 0, 1, 10, 6, 0, 6, 4, 0, -1, -1, -1, -1, -1, -1, -1,
  8, 3, 1, 8, 1, 6, 8, 6, 4, 6, 1, 10, -1, -1, -1, -1,
  1, 4, 9, 1, 2, 4, 2, 6, 4, -1, -1, -1, -1, -1, -1, -1,
  3, 0, 8, 1, 2, 9, 2, 4, 9, 2, 6, 4, -1, -1, -1, -1,
  0, 2, 4, 4, 2, 6, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1,
  8, 3, 2, 8, 2, 4, 4, 2, 6, -1, -1, -1, -1, -1, -1, -1,
  10, 4, 9, 10, 6, 4, 11, 2, 3, -1, -1, -1, -1, -1, -1, -1,
  0, 8, 2, 2, 8, 11, 4, 9, 10, 4, 10, 6, -1, -1, -1, -1,
  3, 11, 2, 0, 1, 6, 0, 6, 4, 6, 1, 10, -1, -1, -1, -1,
  6, 4, 1, 6, 1, 10, 4, 8, 1, 2, 1, 11, 8, 11, 1, -1,
  9, 6, 4, 9, 3, 6, 9, 1, 3, 11, 6, 3, -1, -1, -1, -1,
  8, 11, 1, 8, 1, 0, 11, 6, 1, 9, 1, 4, 6, 4, 1, -1,
  3, 11, 6, 3, 6, 0, 0, 6, 4, -1, -1, -1, -1, -1, -1, -1,
  6, 4, 8, 11, 6, 8, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1,
  7, 10, 6, 7, 8, 10, 8, 9, 10, -1, -1, -1, -1, -1, -1, -1,
  0, 7, 3, 0, 10, 7, 0, 9, 10, 6, 7, 10, -1, -1, -1, -1,
  10, 6, 7, 1, 10, 7, 1, 7, 8, 1, 8, 0, -1, -1, -1, -1,
  10, 6, 7, 10, 7, 1, 1, 7, 3, -1, -1, -1, -1, -1, -1, -1,
  1, 2, 6, 1, 6, 8, 1, 8, 9, 8, 6, 7, -1, -1, -1, -1,
  2, 6, 9, 2, 9, 1, 6, 7, 9, 0, 9, 3, 7, 3, 9, -1,
  7, 8, 0, 7, 0, 6, 6, 0, 2, -1, -1, -1, -1, -1, -1, -1,
  7, 3, 2, 6, 7, 2, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1,
  2, 3, 11, 10, 6, 8, 10, 8, 9, 8, 6, 7, -1, -1, -1, -1,
  2, 0, 7, 2, 7, 11, 0, 9, 7, 6, 7, 10, 9, 10, 7, -1,
  1, 8, 0, 1, 7, 8, 1, 10, 7, 6, 7, 10, 2, 3, 11, -1,
  11, 2, 1, 11, 1, 7, 10, 6, 1, 6, 7, 1, -1, -1, -1, -1,
  8, 9, 6, 8, 6, 7, 9, 1, 6, 11, 6, 3, 1, 3, 6, -1,
  0, 9, 1, 11, 6, 7, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1,
  7, 8, 0, 7, 0, 6, 3, 11, 0, 11, 6, 0, -1, -1, -1, -1,
  7, 11, 6, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1,
  7, 6, 11, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1,
  3, 0, 8, 11, 7, 6, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1,
  0, 1, 9, 11, 7, 6, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1,
  8, 1, 9, 8, 3, 1, 11, 7, 6, -1, -1, -1, -1, -1, -1, -1,
  10, 1, 2, 6, 11, 7, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1,
  1, 2, 10, 3, 0, 8, 6, 11, 7, -1, -1, -1, -1, -1, -1, -1,
  2, 9, 0, 2, 10, 9, 6, 11, 7, -1, -1, -1, -1, -1, -1, -1,
  6, 11, 7, 2, 10, 3, 10, 8, 3, 10, 9, 8, -1, -1, -1, -1,
  7, 2, 3, 6, 2, 7, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1,
  7, 0, 8, 7, 6, 0, 6, 2, 0, -1, -1, -1, -1, -1, -1, -1,
  2, 7, 6, 2, 3, 7, 0, 1, 9, -1, -1, -1, -1, -1, -1, -1,
  1, 6, 2, 1, 8, 6, 1, 9, 8, 8, 7, 6, -1, -1, -1, -1,
  10, 7, 6, 10, 1, 7, 1, 3, 7, -1, -1, -1, -1, -1, -1, -1,
  10, 7, 6, 1, 7, 10, 1, 8, 7, 1, 0, 8, -1, -1, -1, -1,
  0, 3, 7, 0, 7, 10, 0, 10, 9, 6, 10, 7, -1, -1, -1, -1,
  7, 6, 10, 7, 10, 8, 8, 10, 9, -1, -1, -1, -1, -1, -1, -1,
  6, 8, 4, 11, 8, 6, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1,
  3, 6, 11, 3, 0, 6, 0, 4, 6, -1, -1, -1, -1, -1, -1, -1,
  8, 6, 11, 8, 4, 6, 9, 0, 1, -1, -1, -1, -1, -1, -1, -1,
  9, 4, 6, 9, 6, 3, 9, 3, 1, 11, 3, 6, -1, -1, -1, -1,
  6, 8, 4, 6, 11, 8, 2, 10, 1, -1, -1, -1, -1, -1, -1, -1,
  1, 2, 10, 3, 0, 11, 0, 6, 11, 0, 4, 6, -1, -1, -1, -1,
  4, 11, 8, 4, 6, 11, 0, 2, 9, 2, 10, 9, -1, -1, -1, -1,
  10, 9, 3, 10, 3, 2, 9, 4, 3, 11, 3, 6, 4, 6, 3, -1,
  8, 2, 3, 8, 4, 2, 4, 6, 2, -1, -1, -1, -1, -1, -1, -1,
  0, 4, 2, 4, 6, 2, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1,
  1, 9, 0, 2, 3, 4, 2, 4, 6, 4, 3, 8, -1, -1, -1, -1,
  1, 9, 4, 1, 4, 2, 2, 4, 6, -1, -1, -1, -1, -1, -1, -1,
  8, 1, 3, 8, 6, 1, 8, 4, 6, 6, 10, 1, -1, -1, -1, -1,
  10, 1, 0, 10, 0, 6, 6, 0, 4, -1, -1, -1, -1, -1, -1, -1,
  4, 6, 3, 4, 3, 8, 6, 10, 3, 0, 3, 9, 10, 9, 3, -1,
  10, 9, 4, 6, 10, 4, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1,
  4, 9, 5, 7, 6, 11, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1,
  0, 8, 3, 4, 9, 5, 11, 7, 6, -1, -1, -1, -1, -1, -1, -1,
  5, 0, 1, 5, 4, 0, 7, 6, 11, -1, -1, -1, -1, -1, -1, -1,
  11, 7, 6, 8, 3, 4, 3, 5, 4, 3, 1, 5, -1, -1, -1, -1,
  9, 5, 4, 10, 1, 2, 7, 6, 11, -1, -1, -1, -1, -1, -1, -1,
  6, 11, 7, 1, 2, 10, 0, 8, 3, 4, 9, 5, -1, -1, -1, -1,
  7, 6, 11, 5, 4, 10, 4, 2, 10, 4, 0, 2, -1, -1, -1, -1,
  3, 4, 8, 3, 5, 4, 3, 2, 5, 10, 5, 2, 11, 7, 6, -1,
  7, 2, 3, 7, 6, 2, 5, 4, 9, -1, -1, -1, -1, -1, -1, -1,
  9, 5, 4, 0, 8, 6, 0, 6, 2, 6, 8, 7, -1, -1, -1, -1,
  3, 6, 2, 3, 7, 6, 1, 5, 0, 5, 4, 0, -1, -1, -1, -1,
  6, 2, 8, 6, 8, 7, 2, 1, 8, 4, 8, 5, 1, 5, 8, -1,
  9, 5, 4, 10, 1, 6, 1, 7, 6, 1, 3, 7, -1, -1, -1, -1,
  1, 6, 10, 1, 7, 6, 1, 0, 7, 8, 7, 0, 9, 5, 4, -1,
  4, 0, 10, 4, 10, 5, 0, 3, 10, 6, 10, 7, 3, 7, 10, -1,
  7, 6, 10, 7, 10, 8, 5, 4, 10, 4, 8, 10, -1, -1, -1, -1,
  6, 9, 5, 6, 11, 9, 11, 8, 9, -1, -1, -1, -1, -1, -1, -1,
  3, 6, 11, 0, 6, 3, 0, 5, 6, 0, 9, 5, -1, -1, -1, -1,
  0, 11, 8, 0, 5, 11, 0, 1, 5, 5, 6, 11, -1, -1, -1, -1,
  6, 11, 3, 6, 3, 5, 5, 3, 1, -1, -1, -1, -1, -1, -1, -1,
  1, 2, 10, 9, 5, 11, 9, 11, 8, 11, 5, 6, -1, -1, -1, -1,
  0, 11, 3, 0, 6, 11, 0, 9, 6, 5, 6, 9, 1, 2, 10, -1,
  11, 8, 5, 11, 5, 6, 8, 0, 5, 10, 5, 2, 0, 2, 5, -1,
  6, 11, 3, 6, 3, 5, 2, 10, 3, 10, 5, 3, -1, -1, -1, -1,
  5, 8, 9, 5, 2, 8, 5, 6, 2, 3, 8, 2, -1, -1, -1, -1,
  9, 5, 6, 9, 6, 0, 0, 6, 2, -1, -1, -1, -1, -1, -1, -1,
  1, 5, 8, 1, 8, 0, 5, 6, 8, 3, 8, 2, 6, 2, 8, -1,
  1, 5, 6, 2, 1, 6, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1,
  1, 3, 6, 1, 6, 10, 3, 8, 6, 5, 6, 9, 8, 9, 6, -1,
  10, 1, 0, 10, 0, 6, 9, 5, 0, 5, 6, 0, -1, -1, -1, -1,
  0, 3, 8, 5, 6, 10, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1,
  10, 5, 6, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1,
  11, 5, 10, 7, 5, 11, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1,
  11, 5, 10, 11, 7, 5, 8, 3, 0, -1, -1, -1, -1, -1, -1, -1,
  5, 11, 7, 5, 10, 11, 1, 9, 0, -1, -1, -1, -1, -1, -1, -1,
  10, 7, 5, 10, 11, 7, 9, 8, 1, 8, 3, 1, -1, -1, -1, -1,
  11, 1, 2, 11, 7, 1, 7, 5, 1, -1, -1, -1, -1, -1, -1, -1,
  0, 8, 3, 1, 2, 7, 1, 7, 5, 7, 2, 11, -1, -1, -1, -1,
  9, 7, 5, 9, 2, 7, 9, 0, 2, 2, 11, 7, -1, -1, -1, -1,
  7, 5, 2, 7, 2, 11, 5, 9, 2, 3, 2, 8, 9, 8, 2, -1,
  2, 5, 10, 2, 3, 5, 3, 7, 5, -1, -1, -1, -1, -1, -1, -1,
  8, 2, 0, 8, 5, 2, 8, 7, 5, 10, 2, 5, -1, -1, -1, -1,
  9, 0, 1, 5, 10, 3, 5, 3, 7, 3, 10, 2, -1, -1, -1, -1,
  9, 8, 2, 9, 2, 1, 8, 7, 2, 10, 2, 5, 7, 5, 2, -1,
  1, 3, 5, 3, 7, 5, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1,
  0, 8, 7, 0, 7, 1, 1, 7, 5, -1, -1, -1, -1, -1, -1, -1,
  9, 0, 3, 9, 3, 5, 5, 3, 7, -1, -1, -1, -1, -1, -1, -1,
  9, 8, 7, 5, 9, 7, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1,
  5, 8, 4, 5, 10, 8, 10, 11, 8, -1, -1, -1, -1, -1, -1, -1,
  5, 0, 4, 5, 11, 0, 5, 10, 11, 11, 3, 0, -1, -1, -1, -1,
  0, 1, 9, 8, 4, 10, 8, 10, 11, 10, 4, 5, -1, -1, -1, -1,
  10, 11, 4, 10, 4, 5, 11, 3, 4, 9, 4, 1, 3, 1, 4, -1,
  2, 5, 1, 2, 8, 5, 2, 11, 8, 4, 5, 8, -1, -1, -1, -1,
  0, 4, 11, 0, 11, 3, 4, 5, 11, 2, 11, 1, 5, 1, 11, -1,
  0, 2, 5, 0, 5, 9, 2, 11, 5, 4, 5, 8, 11, 8, 5, -1,
  9, 4, 5, 2, 11, 3, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1,
  2, 5, 10, 3, 5, 2, 3, 4, 5, 3, 8, 4, -1, -1, -1, -1,
  5, 10, 2, 5, 2, 4, 4, 2, 0, -1, -1, -1, -1, -1, -1, -1,
  3, 10, 2, 3, 5, 10, 3, 8, 5, 4, 5, 8, 0, 1, 9, -1,
  5, 10, 2, 5, 2, 4, 1, 9, 2, 9, 4, 2, -1, -1, -1, -1,
  8, 4, 5, 8, 5, 3, 3, 5, 1, -1, -1, -1, -1, -1, -1, -1,
  0, 4, 5, 1, 0, 5, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1,
  8, 4, 5, 8, 5, 3, 9, 0, 5, 0, 3, 5, -1, -1, -1, -1,
  9, 4, 5, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1,
  4, 11, 7, 4, 9, 11, 9, 10, 11, -1, -1, -1, -1, -1, -1, -1,
  0, 8, 3, 4, 9, 7, 9, 11, 7, 9, 10, 11, -1, -1, -1, -1,
  1, 10, 11, 1, 11, 4, 1, 4, 0, 7, 4, 11, -1, -1, -1, -1,
  3, 1, 4, 3, 4, 8, 1, 10, 4, 7, 4, 11, 10, 11, 4, -1,
  4, 11, 7, 9, 11, 4, 9, 2, 11, 9, 1, 2, -1, -1, -1, -1,
  9, 7, 4, 9, 11, 7, 9, 1, 11, 2, 11, 1, 0, 8, 3, -1,
  11, 7, 4, 11, 4, 2, 2, 4, 0, -1, -1, -1, -1, -1, -1, -1,
  11, 7, 4, 11, 4, 2, 8, 3, 4, 3, 2, 4, -1, -1, -1, -1,
  2, 9, 10, 2, 7, 9, 2, 3, 7, 7, 4, 9, -1, -1, -1, -1,
  9, 10, 7, 9, 7, 4, 10, 2, 7, 8, 7, 0, 2, 0, 7, -1,
  3, 7, 10, 3, 10, 2, 7, 4, 10, 1, 10, 0, 4, 0, 10, -1,
  1, 10, 2, 8, 7, 4, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1,
  4, 9, 1, 4, 1, 7, 7, 1, 3, -1, -1, -1, -1, -1, -1, -1,
  4, 9, 1, 4, 1, 7, 0, 8, 1, 8, 7, 1, -1, -1, -1, -1,
  4, 0, 3, 7, 4, 3, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1,
  4, 8, 7, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1,
  9, 10, 8, 10, 11, 8, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1,
  3, 0, 9, 3, 9, 11, 11, 9, 10, -1, -1, -1, -1, -1, -1, -1,
  0, 1, 10, 0, 10, 8, 8, 10, 11, -1, -1, -1, -1, -1, -1, -1,
  3, 1, 10, 11, 3, 10, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1,
  1, 2, 11, 1, 11, 9, 9, 11, 8, -1, -1, -1, -1, -1, -1, -1,
  3, 0, 9, 3, 9, 11, 1, 2, 9, 2, 11, 9, -1, -1, -1, -1,
  0, 2, 11, 8, 0, 11, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1,
  3, 2, 11, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1,
  2, 3, 8, 2, 8, 10, 10, 8, 9, -1, -1, -1, -1, -1, -1, -1,
  9, 10, 2, 0, 9, 2, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1,
  2, 3, 8, 2, 8, 10, 0, 1, 8, 1, 10, 8, -1, -1, -1, -1,
  1, 10, 2, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1,
  1, 3, 8, 9, 1, 8, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1,
  0, 9, 1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1,
  0, 3, 8, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1,
  -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1,
]);

function validateMeshBuffers(positions: Float32Array, indices: Uint32Array): number {
  if (positions.length % 3 !== 0) {
    throw new Error(`Invalid mesh positions buffer length ${positions.length}: must be divisible by 3`);
  }
  if (indices.length % 3 !== 0) {
    throw new Error(`Invalid mesh indices buffer length ${indices.length}: must be divisible by 3`);
  }
  const vertexCount = positions.length / 3;
  for (let i = 0; i < positions.length; i++) {
    const val = positions[i] ?? NaN;
    if (!Number.isFinite(val)) {
      throw new Error(`Non-finite vertex coordinate at offset ${i}`);
    }
  }
  for (let i = 0; i < indices.length; i++) {
    const idx = indices[i] ?? vertexCount;
    if (idx >= vertexCount) {
      throw new Error(`Mesh index ${idx} out of bounds for vertexCount=${vertexCount}`);
    }
  }
  return vertexCount;
}

function computeVertexCentroid(positions: Float32Array): [number, number, number] {
  const vertexCount = Math.floor(positions.length / 3);
  if (vertexCount === 0) return [0, 0, 0];
  let sx = 0;
  let sy = 0;
  let sz = 0;
  for (let v = 0; v < vertexCount; v++) {
    sx += positions[v * 3] ?? 0;
    sy += positions[v * 3 + 1] ?? 0;
    sz += positions[v * 3 + 2] ?? 0;
  }
  return [sx / vertexCount, sy / vertexCount, sz / vertexCount];
}

function undirectedEdgeKey(u: number, v: number, vertexCount: number): number {
  return u < v ? u * vertexCount + v : v * vertexCount + u;
}

/**
 * Computes the signed volume of an indexed triangle mesh relative to an interior
 * reference point (defaulting to the vertex centroid). Positive values indicate outward
 * counter-clockwise winding.
 */
export function computeMeshSignedVolume(
  positions: Float32Array,
  indices: Uint32Array,
  interiorPoint?: readonly [number, number, number],
): number {
  validateMeshBuffers(positions, indices);
  if (indices.length === 0) return 0;
  const ref = interiorPoint ?? computeVertexCentroid(positions);
  const rx = ref[0];
  const ry = ref[1];
  const rz = ref[2];

  let sum6 = 0;
  for (let i = 0; i < indices.length; i += 3) {
    const ia = (indices[i] ?? 0) * 3;
    const ib = (indices[i + 1] ?? 0) * 3;
    const ic = (indices[i + 2] ?? 0) * 3;

    const ax = (positions[ia] ?? 0) - rx;
    const ay = (positions[ia + 1] ?? 0) - ry;
    const az = (positions[ia + 2] ?? 0) - rz;
    const bx = (positions[ib] ?? 0) - rx;
    const by = (positions[ib + 1] ?? 0) - ry;
    const bz = (positions[ib + 2] ?? 0) - rz;
    const cx = (positions[ic] ?? 0) - rx;
    const cy = (positions[ic + 1] ?? 0) - ry;
    const cz = (positions[ic + 2] ?? 0) - rz;

    const crossX = ay * bz - az * by;
    const crossY = az * bx - ax * bz;
    const crossZ = ax * by - ay * bx;
    sum6 += crossX * cx + crossY * cy + crossZ * cz;
  }
  return sum6 / 6;
}

/**
 * Ensures triangle winding is counter-clockwise outward relative to the mesh centroid or
 * supplied interior reference point, returning an oriented Uint32Array index buffer.
 */
export function orientMeshOutward(
  positions: Float32Array,
  indices: Uint32Array,
  interiorPoint?: readonly [number, number, number],
): Uint32Array {
  const signedVol = computeMeshSignedVolume(positions, indices, interiorPoint);
  const oriented = new Uint32Array(indices);
  if (signedVol < 0) {
    for (let i = 0; i < oriented.length; i += 3) {
      const b = oriented[i + 1] ?? 0;
      const c = oriented[i + 2] ?? 0;
      oriented[i + 1] = c;
      oriented[i + 2] = b;
    }
  }
  return oriented;
}

/**
 * Computes area-weighted smooth unit vertex normals oriented outward relative to the
 * mesh centroid or supplied interior reference point.
 */
export function computeSmoothVertexNormals(
  positions: Float32Array,
  indices: Uint32Array,
  interiorPoint?: readonly [number, number, number],
): Float32Array {
  const vertexCount = validateMeshBuffers(positions, indices);
  const normals = new Float32Array(vertexCount * 3);
  if (vertexCount === 0) return normals;

  const ref = interiorPoint ?? computeVertexCentroid(positions);
  const sign = computeMeshSignedVolume(positions, indices, ref) < 0 ? -1 : 1;
  const accum = new Float64Array(vertexCount * 3);

  for (let i = 0; i < indices.length; i += 3) {
    const a = indices[i] ?? 0;
    const b = indices[i + 1] ?? 0;
    const c = indices[i + 2] ?? 0;
    const ia = a * 3;
    const ib = b * 3;
    const ic = c * 3;

    const ax = positions[ia] ?? 0;
    const ay = positions[ia + 1] ?? 0;
    const az = positions[ia + 2] ?? 0;
    const e1x = (positions[ib] ?? 0) - ax;
    const e1y = (positions[ib + 1] ?? 0) - ay;
    const e1z = (positions[ib + 2] ?? 0) - az;
    const e2x = (positions[ic] ?? 0) - ax;
    const e2y = (positions[ic + 1] ?? 0) - ay;
    const e2z = (positions[ic + 2] ?? 0) - az;

    // Cross product magnitude equals 2 * triangle area, providing area weighting directly
    const nx = (e1y * e2z - e1z * e2y) * sign;
    const ny = (e1z * e2x - e1x * e2z) * sign;
    const nz = (e1x * e2y - e1y * e2x) * sign;

    accum[ia] = (accum[ia] ?? 0) + nx;
    accum[ia + 1] = (accum[ia + 1] ?? 0) + ny;
    accum[ia + 2] = (accum[ia + 2] ?? 0) + nz;
    accum[ib] = (accum[ib] ?? 0) + nx;
    accum[ib + 1] = (accum[ib + 1] ?? 0) + ny;
    accum[ib + 2] = (accum[ib + 2] ?? 0) + nz;
    accum[ic] = (accum[ic] ?? 0) + nx;
    accum[ic + 1] = (accum[ic + 1] ?? 0) + ny;
    accum[ic + 2] = (accum[ic + 2] ?? 0) + nz;
  }

  for (let v = 0; v < vertexCount; v++) {
    const off = v * 3;
    let nx = accum[off] ?? 0;
    let ny = accum[off + 1] ?? 0;
    let nz = accum[off + 2] ?? 0;
    let len = Math.hypot(nx, ny, nz);

    if (len <= 1e-12) {
      nx = (positions[off] ?? 0) - ref[0];
      ny = (positions[off + 1] ?? 0) - ref[1];
      nz = (positions[off + 2] ?? 0) - ref[2];
      len = Math.hypot(nx, ny, nz);
    }
    if (len <= 1e-12) {
      normals[off] = 0;
      normals[off + 1] = 0;
      normals[off + 2] = 1;
    } else {
      normals[off] = nx / len;
      normals[off + 1] = ny / len;
      normals[off + 2] = nz / len;
    }
  }
  return normals;
}

/**
 * Applies two-step volume-preserving Taubin lambda|mu Laplacian smoothing across vertex
 * 1-ring neighbourhoods, preserves open boundary rim curves, ensures outward winding, and
 * recomputes area-weighted unit vertex normals.
 */
export function taubinSmoothMesh(
  positions: Float32Array,
  indices: Uint32Array,
  options?: TaubinSmoothOptions,
): IndexedTriangleMesh {
  const vertexCount = validateMeshBuffers(positions, indices);
  const orientedIndices = orientMeshOutward(positions, indices, options?.interiorPoint);
  if (vertexCount === 0 || orientedIndices.length === 0) {
    return {
      positions: new Float32Array(positions),
      normals: computeSmoothVertexNormals(positions, orientedIndices, options?.interiorPoint),
      indices: orientedIndices,
    };
  }

  const iterations = Math.max(0, Math.floor(options?.iterations ?? DEFAULT_TAUBIN_ITERATIONS));
  const lambda = options?.lambda ?? DEFAULT_TAUBIN_LAMBDA;
  const mu = options?.mu ?? DEFAULT_TAUBIN_MU;
  const preserveBoundary = options?.preserveBoundary ?? false;

  const edgeCounts = new Map<number, number>();
  const allNeighbors: Array<Set<number>> = Array.from({ length: vertexCount }, () => new Set<number>());

  for (let i = 0; i < orientedIndices.length; i += 3) {
    const a = orientedIndices[i] ?? 0;
    const b = orientedIndices[i + 1] ?? 0;
    const c = orientedIndices[i + 2] ?? 0;
    const edges: readonly (readonly [number, number])[] = [
      [a, b],
      [b, c],
      [c, a],
    ];
    for (const [u, v] of edges) {
      if (u === v) continue;
      allNeighbors[u]?.add(v);
      allNeighbors[v]?.add(u);
      const key = undirectedEdgeKey(u, v, vertexCount);
      edgeCounts.set(key, (edgeCounts.get(key) ?? 0) + 1);
    }
  }

  const isBoundary = new Uint8Array(vertexCount);
  const boundaryNeighbors: Array<number[]> = Array.from({ length: vertexCount }, () => []);
  for (const [key, count] of edgeCounts.entries()) {
    if (count === 1) {
      const u = Math.floor(key / vertexCount);
      const v = key - u * vertexCount;
      isBoundary[u] = 1;
      isBoundary[v] = 1;
      boundaryNeighbors[u]?.push(v);
      boundaryNeighbors[v]?.push(u);
    }
  }

  const smoothingAdjacency: Array<readonly number[]> = new Array(vertexCount);
  for (let v = 0; v < vertexCount; v++) {
    if (isBoundary[v] === 1) {
      if (preserveBoundary) {
        smoothingAdjacency[v] = [];
      } else {
        const bList = boundaryNeighbors[v] ?? [];
        smoothingAdjacency[v] = bList.length >= 2 ? bList : Array.from(allNeighbors[v] ?? []);
      }
    } else {
      smoothingAdjacency[v] = Array.from(allNeighbors[v] ?? []);
    }
  }

  const work = new Float64Array(positions.length);
  for (let i = 0; i < positions.length; i++) {
    work[i] = positions[i] ?? 0;
  }
  const next = new Float64Array(positions.length);

  const stepLaplacian = (factor: number): void => {
    if (factor === 0) return;
    for (let v = 0; v < vertexCount; v++) {
      const off = v * 3;
      const vx = work[off] ?? 0;
      const vy = work[off + 1] ?? 0;
      const vz = work[off + 2] ?? 0;
      const neigh = smoothingAdjacency[v] ?? [];
      if (neigh.length === 0) {
        next[off] = vx;
        next[off + 1] = vy;
        next[off + 2] = vz;
        continue;
      }
      let sx = 0;
      let sy = 0;
      let sz = 0;
      for (const n of neigh) {
        const noff = n * 3;
        sx += (work[noff] ?? 0) - vx;
        sy += (work[noff + 1] ?? 0) - vy;
        sz += (work[noff + 2] ?? 0) - vz;
      }
      const inv = factor / neigh.length;
      next[off] = vx + sx * inv;
      next[off + 1] = vy + sy * inv;
      next[off + 2] = vz + sz * inv;
    }
    work.set(next);
  };

  for (let it = 0; it < iterations; it++) {
    stepLaplacian(lambda);
    stepLaplacian(mu);
  }

  const smoothedPositions = new Float32Array(work);
  const finalIndices = orientMeshOutward(smoothedPositions, orientedIndices, options?.interiorPoint);
  const normals = computeSmoothVertexNormals(smoothedPositions, finalIndices, options?.interiorPoint);
  return { positions: smoothedPositions, normals, indices: finalIndices };
}

interface EdgeCollapseCandidate {
  readonly cost: number;
  readonly u: number;
  readonly v: number;
  readonly verU: number;
  readonly verV: number;
  readonly px: number;
  readonly py: number;
  readonly pz: number;
}

class MinCollapseHeap {
  private readonly items: EdgeCollapseCandidate[] = [];

  public get size(): number {
    return this.items.length;
  }

  public push(item: EdgeCollapseCandidate): void {
    this.items.push(item);
    let idx = this.items.length - 1;
    while (idx > 0) {
      const parent = (idx - 1) >> 1;
      const parentItem = this.items[parent];
      if (!parentItem || parentItem.cost <= item.cost) break;
      this.items[idx] = parentItem;
      this.items[parent] = item;
      idx = parent;
    }
  }

  public pop(): EdgeCollapseCandidate | undefined {
    const first = this.items[0];
    if (!first) return undefined;
    const last = this.items.pop();
    if (this.items.length > 0 && last) {
      this.items[0] = last;
      let idx = 0;
      const len = this.items.length;
      while (true) {
        const left = idx * 2 + 1;
        const right = left + 1;
        let smallest = idx;
        const leftItem = this.items[left];
        const rightItem = this.items[right];
        const smallestItem = this.items[smallest];
        if (left < len && leftItem && smallestItem && leftItem.cost < smallestItem.cost) {
          smallest = left;
        }
        const currSmallest = this.items[smallest];
        if (right < len && rightItem && currSmallest && rightItem.cost < currSmallest.cost) {
          smallest = right;
        }
        if (smallest === idx) break;
        const tmp = this.items[idx];
        const swapTarget = this.items[smallest];
        if (!tmp || !swapTarget) break;
        this.items[idx] = swapTarget;
        this.items[smallest] = tmp;
        idx = smallest;
      }
    }
    return first;
  }
}

function addPlaneQuadric(
  quadrics: Float64Array,
  vertexIndex: number,
  a: number,
  b: number,
  c: number,
  d: number,
  weight: number,
): void {
  const qOff = vertexIndex * 10;
  quadrics[qOff] = (quadrics[qOff] ?? 0) + weight * a * a;
  quadrics[qOff + 1] = (quadrics[qOff + 1] ?? 0) + weight * a * b;
  quadrics[qOff + 2] = (quadrics[qOff + 2] ?? 0) + weight * a * c;
  quadrics[qOff + 3] = (quadrics[qOff + 3] ?? 0) + weight * a * d;
  quadrics[qOff + 4] = (quadrics[qOff + 4] ?? 0) + weight * b * b;
  quadrics[qOff + 5] = (quadrics[qOff + 5] ?? 0) + weight * b * c;
  quadrics[qOff + 6] = (quadrics[qOff + 6] ?? 0) + weight * b * d;
  quadrics[qOff + 7] = (quadrics[qOff + 7] ?? 0) + weight * c * c;
  quadrics[qOff + 8] = (quadrics[qOff + 8] ?? 0) + weight * c * d;
  quadrics[qOff + 9] = (quadrics[qOff + 9] ?? 0) + weight * d * d;
}

function evaluateQuadric(q: readonly number[], x: number, y: number, z: number): number {
  const q00 = q[0] ?? 0;
  const q01 = q[1] ?? 0;
  const q02 = q[2] ?? 0;
  const q03 = q[3] ?? 0;
  const q11 = q[4] ?? 0;
  const q12 = q[5] ?? 0;
  const q13 = q[6] ?? 0;
  const q22 = q[7] ?? 0;
  const q23 = q[8] ?? 0;
  const q33 = q[9] ?? 0;
  return (
    q00 * x * x +
    2 * q01 * x * y +
    2 * q02 * x * z +
    2 * q03 * x +
    q11 * y * y +
    2 * q12 * y * z +
    2 * q13 * y +
    q22 * z * z +
    2 * q23 * z +
    q33
  );
}

function compactIndexedMesh(
  positions: Float64Array,
  triVerts: Uint32Array,
  deadTris: Uint8Array,
  triCount: number,
  interiorPoint?: readonly [number, number, number],
): IndexedTriangleMesh {
  const origVertexCount = Math.floor(positions.length / 3);
  const remap = new Int32Array(origVertexCount).fill(-1);
  const outIndicesList: number[] = [];
  const outPositionsList: number[] = [];

  for (let t = 0; t < triCount; t++) {
    if (deadTris[t] === 1) continue;
    const base = t * 3;
    const a = triVerts[base] ?? 0;
    const b = triVerts[base + 1] ?? 0;
    const c = triVerts[base + 2] ?? 0;
    if (a === b || b === c || c === a) continue;

    const ax = positions[a * 3] ?? 0;
    const ay = positions[a * 3 + 1] ?? 0;
    const az = positions[a * 3 + 2] ?? 0;
    const bx = positions[b * 3] ?? 0;
    const by = positions[b * 3 + 1] ?? 0;
    const bz = positions[b * 3 + 2] ?? 0;
    const cx = positions[c * 3] ?? 0;
    const cy = positions[c * 3 + 1] ?? 0;
    const cz = positions[c * 3 + 2] ?? 0;

    const crossX = (by - ay) * (cz - az) - (bz - az) * (cy - ay);
    const crossY = (bz - az) * (cx - ax) - (bx - ax) * (cz - az);
    const crossZ = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
    if (crossX * crossX + crossY * crossY + crossZ * crossZ <= 1e-24) continue;

    const triTuple = [a, b, c];
    for (const origIdx of triTuple) {
      let mapped = remap[origIdx] ?? -1;
      if (mapped === -1) {
        mapped = outPositionsList.length / 3;
        remap[origIdx] = mapped;
        outPositionsList.push(
          positions[origIdx * 3] ?? 0,
          positions[origIdx * 3 + 1] ?? 0,
          positions[origIdx * 3 + 2] ?? 0,
        );
      }
      outIndicesList.push(mapped);
    }
  }

  const outPositions = new Float32Array(outPositionsList);
  const orientedIndices = orientMeshOutward(outPositions, new Uint32Array(outIndicesList), interiorPoint);
  const normals = computeSmoothVertexNormals(outPositions, orientedIndices, interiorPoint);
  return { positions: outPositions, normals, indices: orientedIndices };
}

/**
 * Decimates an indexed triangle mesh toward targetTriangles using Garland-Heckbert
 * quadric error metrics (QEM) with manifold link-condition, boundary-wall, and
 * triangle-inversion guards, compacting unused vertices at completion.
 */
export function decimateTriangleMesh(
  positions: Float32Array,
  indices: Uint32Array,
  targetTriangles: number,
  options?: DecimateMeshOptions,
): IndexedTriangleMesh {
  if (!Number.isFinite(targetTriangles) || targetTriangles < 1) {
    throw new Error(`Invalid decimation targetTriangles: ${targetTriangles}`);
  }
  const vertexCount = validateMeshBuffers(positions, indices);
  const workPos = new Float64Array(positions.length);
  for (let i = 0; i < positions.length; i++) {
    workPos[i] = positions[i] ?? 0;
  }

  const initialTriCount = indices.length / 3;
  const triVerts = new Uint32Array(indices);
  const deadTris = new Uint8Array(initialTriCount);
  let activeTriangles = 0;

  const vertTris: Array<Set<number>> = Array.from({ length: vertexCount }, () => new Set<number>());
  const edgeTriCount = new Map<number, number>();
  const quadrics = new Float64Array(vertexCount * 10);

  for (let t = 0; t < initialTriCount; t++) {
    const base = t * 3;
    const a = triVerts[base] ?? 0;
    const b = triVerts[base + 1] ?? 0;
    const c = triVerts[base + 2] ?? 0;
    if (a === b || b === c || c === a) {
      deadTris[t] = 1;
      continue;
    }

    const ax = workPos[a * 3] ?? 0;
    const ay = workPos[a * 3 + 1] ?? 0;
    const az = workPos[a * 3 + 2] ?? 0;
    const e1x = (workPos[b * 3] ?? 0) - ax;
    const e1y = (workPos[b * 3 + 1] ?? 0) - ay;
    const e1z = (workPos[b * 3 + 2] ?? 0) - az;
    const e2x = (workPos[c * 3] ?? 0) - ax;
    const e2y = (workPos[c * 3 + 1] ?? 0) - ay;
    const e2z = (workPos[c * 3 + 2] ?? 0) - az;

    const crossX = e1y * e2z - e1z * e2y;
    const crossY = e1z * e2x - e1x * e2z;
    const crossZ = e1x * e2y - e1y * e2x;
    const norm = Math.hypot(crossX, crossY, crossZ);
    if (norm <= 1e-12) {
      deadTris[t] = 1;
      continue;
    }

    activeTriangles++;
    vertTris[a]?.add(t);
    vertTris[b]?.add(t);
    vertTris[c]?.add(t);

    const kAB = undirectedEdgeKey(a, b, vertexCount);
    const kBC = undirectedEdgeKey(b, c, vertexCount);
    const kCA = undirectedEdgeKey(c, a, vertexCount);
    edgeTriCount.set(kAB, (edgeTriCount.get(kAB) ?? 0) + 1);
    edgeTriCount.set(kBC, (edgeTriCount.get(kBC) ?? 0) + 1);
    edgeTriCount.set(kCA, (edgeTriCount.get(kCA) ?? 0) + 1);

    const nx = crossX / norm;
    const ny = crossY / norm;
    const nz = crossZ / norm;
    const d = -(nx * ax + ny * ay + nz * az);
    const weight = 0.5 * norm;
    addPlaneQuadric(quadrics, a, nx, ny, nz, d, weight);
    addPlaneQuadric(quadrics, b, nx, ny, nz, d, weight);
    addPlaneQuadric(quadrics, c, nx, ny, nz, d, weight);
  }

  if (activeTriangles <= targetTriangles) {
    return compactIndexedMesh(workPos, triVerts, deadTris, initialTriCount, options?.interiorPoint);
  }

  const preserveBoundary = options?.preserveBoundary ?? true;
  const isBoundary = new Uint8Array(vertexCount);
  const boundaryEdges = new Set<number>();

  for (let t = 0; t < initialTriCount; t++) {
    if (deadTris[t] === 1) continue;
    const base = t * 3;
    const a = triVerts[base] ?? 0;
    const b = triVerts[base + 1] ?? 0;
    const c = triVerts[base + 2] ?? 0;
    const ax = workPos[a * 3] ?? 0;
    const ay = workPos[a * 3 + 1] ?? 0;
    const az = workPos[a * 3 + 2] ?? 0;
    const e1x = (workPos[b * 3] ?? 0) - ax;
    const e1y = (workPos[b * 3 + 1] ?? 0) - ay;
    const e1z = (workPos[b * 3 + 2] ?? 0) - az;
    const e2x = (workPos[c * 3] ?? 0) - ax;
    const e2y = (workPos[c * 3 + 1] ?? 0) - ay;
    const e2z = (workPos[c * 3 + 2] ?? 0) - az;
    const fnx = e1y * e2z - e1z * e2y;
    const fny = e1z * e2x - e1x * e2z;
    const fnz = e1x * e2y - e1y * e2x;

    const pairs: readonly (readonly [number, number])[] = [
      [a, b],
      [b, c],
      [c, a],
    ];
    for (const [u, v] of pairs) {
      const key = undirectedEdgeKey(u, v, vertexCount);
      if (edgeTriCount.get(key) === 1) {
        isBoundary[u] = 1;
        isBoundary[v] = 1;
        boundaryEdges.add(key);

        const ex = (workPos[v * 3] ?? 0) - (workPos[u * 3] ?? 0);
        const ey = (workPos[v * 3 + 1] ?? 0) - (workPos[u * 3 + 1] ?? 0);
        const ez = (workPos[v * 3 + 2] ?? 0) - (workPos[u * 3 + 2] ?? 0);
        const wallX = ey * fnz - ez * fny;
        const wallY = ez * fnx - ex * fnz;
        const wallZ = ex * fny - ey * fnx;
        const wallLen = Math.hypot(wallX, wallY, wallZ);
        const edgeLen = Math.hypot(ex, ey, ez);
        if (wallLen > 1e-12) {
          const bnx = wallX / wallLen;
          const bny = wallY / wallLen;
          const bnz = wallZ / wallLen;
          const bd = -(bnx * (workPos[u * 3] ?? 0) + bny * (workPos[u * 3 + 1] ?? 0) + bnz * (workPos[u * 3 + 2] ?? 0));
          const wallWeight = 100 * edgeLen * edgeLen;
          addPlaneQuadric(quadrics, u, bnx, bny, bnz, bd, wallWeight);
          addPlaneQuadric(quadrics, v, bnx, bny, bnz, bd, wallWeight);
        }
      }
    }
  }

  const deadVerts = new Uint8Array(vertexCount);
  const vertVers = new Uint32Array(vertexCount);
  const heap = new MinCollapseHeap();

  const buildCandidate = (uRaw: number, vRaw: number): EdgeCollapseCandidate | null => {
    const u = uRaw < vRaw ? uRaw : vRaw;
    const v = uRaw < vRaw ? vRaw : uRaw;
    if (deadVerts[u] === 1 || deadVerts[v] === 1 || u === v) return null;

    const uBnd = isBoundary[u] === 1;
    const vBnd = isBoundary[v] === 1;
    if (preserveBoundary && uBnd && vBnd && !boundaryEdges.has(undirectedEdgeKey(u, v, vertexCount))) {
      return null;
    }

    const qSum = new Array<number>(10);
    const qU = u * 10;
    const qV = v * 10;
    for (let k = 0; k < 10; k++) {
      qSum[k] = (quadrics[qU + k] ?? 0) + (quadrics[qV + k] ?? 0);
    }

    const ux = workPos[u * 3] ?? 0;
    const uy = workPos[u * 3 + 1] ?? 0;
    const uz = workPos[u * 3 + 2] ?? 0;
    const vx = workPos[v * 3] ?? 0;
    const vy = workPos[v * 3 + 1] ?? 0;
    const vz = workPos[v * 3 + 2] ?? 0;
    const mx = 0.5 * (ux + vx);
    const my = 0.5 * (uy + vy);
    const mz = 0.5 * (uz + vz);
    const edgeLen = Math.hypot(vx - ux, vy - uy, vz - uz);

    let bestX = mx;
    let bestY = my;
    let bestZ = mz;
    let bestErr = evaluateQuadric(qSum, mx, my, mz);

    if (preserveBoundary && uBnd !== vBnd) {
      if (uBnd) {
        bestX = ux;
        bestY = uy;
        bestZ = uz;
      } else {
        bestX = vx;
        bestY = vy;
        bestZ = vz;
      }
      bestErr = evaluateQuadric(qSum, bestX, bestY, bestZ);
    } else {
      const a00 = qSum[0] ?? 0;
      const a01 = qSum[1] ?? 0;
      const a02 = qSum[2] ?? 0;
      const b0 = -(qSum[3] ?? 0);
      const a11 = qSum[4] ?? 0;
      const a12 = qSum[5] ?? 0;
      const b1 = -(qSum[6] ?? 0);
      const a22 = qSum[7] ?? 0;
      const b2 = -(qSum[8] ?? 0);

      const c00 = a11 * a22 - a12 * a12;
      const c01 = a02 * a12 - a01 * a22;
      const c02 = a01 * a12 - a02 * a11;
      const det = a00 * c00 + a01 * c01 + a02 * c02;
      const trace = Math.abs(a00) + Math.abs(a11) + Math.abs(a22);

      let solved = false;
      if (Math.abs(det) > 1e-10 * (trace * trace * trace + 1e-24)) {
        const c11 = a00 * a22 - a02 * a02;
        const c12 = a01 * a02 - a00 * a12;
        const c22 = a00 * a11 - a01 * a01;
        const sx = (c00 * b0 + c01 * b1 + c02 * b2) / det;
        const sy = (c01 * b0 + c11 * b1 + c12 * b2) / det;
        const sz = (c02 * b0 + c12 * b1 + c22 * b2) / det;
        if (
          Number.isFinite(sx) &&
          Number.isFinite(sy) &&
          Number.isFinite(sz) &&
          Math.hypot(sx - mx, sy - my, sz - mz) <= Math.max(edgeLen * 2, 1e-6)
        ) {
          bestX = sx;
          bestY = sy;
          bestZ = sz;
          bestErr = evaluateQuadric(qSum, sx, sy, sz);
          solved = true;
        }
      }

      if (!solved) {
        const errU = evaluateQuadric(qSum, ux, uy, uz);
        const errV = evaluateQuadric(qSum, vx, vy, vz);
        if (errU < bestErr) {
          bestErr = errU;
          bestX = ux;
          bestY = uy;
          bestZ = uz;
        }
        if (errV < bestErr) {
          bestErr = errV;
          bestX = vx;
          bestY = vy;
          bestZ = vz;
        }
      }
    }

    const cost = Math.max(0, bestErr) + 1e-12 * edgeLen * edgeLen;
    return {
      cost,
      u,
      v,
      verU: vertVers[u] ?? 0,
      verV: vertVers[v] ?? 0,
      px: bestX,
      py: bestY,
      pz: bestZ,
    };
  };

  for (const key of edgeTriCount.keys()) {
    const u = Math.floor(key / vertexCount);
    const v = key - u * vertexCount;
    const cand = buildCandidate(u, v);
    if (cand) heap.push(cand);
  }

  const getNeighbors = (vertex: number): Set<number> => {
    const neighbors = new Set<number>();
    const tris = vertTris[vertex];
    if (!tris) return neighbors;
    for (const t of tris) {
      if (deadTris[t] === 1) continue;
      const base = t * 3;
      const a = triVerts[base] ?? 0;
      const b = triVerts[base + 1] ?? 0;
      const c = triVerts[base + 2] ?? 0;
      if (a !== vertex) neighbors.add(a);
      if (b !== vertex) neighbors.add(b);
      if (c !== vertex) neighbors.add(c);
    }
    return neighbors;
  };

  const wouldFlipOrPinch = (
    u: number,
    v: number,
    px: number,
    py: number,
    pz: number,
    sharedTris: number[],
  ): boolean => {
    const sharedSet = new Set<number>(sharedTris);
    const neighU = getNeighbors(u);
    const neighV = getNeighbors(v);
    let commonCount = 0;
    for (const n of neighU) {
      if (n !== v && neighV.has(n)) commonCount++;
    }
    if (commonCount !== sharedTris.length) {
      return true;
    }

    const checkTris = (tris: Set<number> | undefined, replacedVert: number): boolean => {
      if (!tris) return false;
      for (const t of tris) {
        if (deadTris[t] === 1 || sharedSet.has(t)) continue;
        const base = t * 3;
        const a = triVerts[base] ?? 0;
        const b = triVerts[base + 1] ?? 0;
        const c = triVerts[base + 2] ?? 0;

        const ax = workPos[a * 3] ?? 0;
        const ay = workPos[a * 3 + 1] ?? 0;
        const az = workPos[a * 3 + 2] ?? 0;
        const bx = workPos[b * 3] ?? 0;
        const by = workPos[b * 3 + 1] ?? 0;
        const bz = workPos[b * 3 + 2] ?? 0;
        const cx = workPos[c * 3] ?? 0;
        const cy = workPos[c * 3 + 1] ?? 0;
        const cz = workPos[c * 3 + 2] ?? 0;

        const ox = (by - ay) * (cz - az) - (bz - az) * (cy - ay);
        const oy = (bz - az) * (cx - ax) - (bx - ax) * (cz - az);
        const oz = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
        const oldLen = Math.hypot(ox, oy, oz);
        if (oldLen <= 1e-14) return true;

        const nax = a === replacedVert ? px : ax;
        const nay = a === replacedVert ? py : ay;
        const naz = a === replacedVert ? pz : az;
        const nbx = b === replacedVert ? px : bx;
        const nby = b === replacedVert ? py : by;
        const nbz = b === replacedVert ? pz : bz;
        const ncx = c === replacedVert ? px : cx;
        const ncy = c === replacedVert ? py : cy;
        const ncz = c === replacedVert ? pz : cz;

        const nx = (nby - nay) * (ncz - naz) - (nbz - naz) * (ncy - nay);
        const ny = (nbz - naz) * (ncx - nax) - (nbx - nax) * (ncz - naz);
        const nz = (nbx - nax) * (ncy - nay) - (nby - nay) * (ncx - nax);
        const newLen = Math.hypot(nx, ny, nz);
        if (newLen <= 1e-14 || newLen < 0.04 * oldLen) return true;

        const cosAngle = (ox * nx + oy * ny + oz * nz) / (oldLen * newLen);
        if (cosAngle < 0.25) return true;
      }
      return false;
    };

    return checkTris(vertTris[u], u) || checkTris(vertTris[v], v);
  };

  while (activeTriangles > targetTriangles && heap.size > 0) {
    const cand = heap.pop();
    if (!cand) break;
    const { u, v, verU, verV, px, py, pz } = cand;
    if (deadVerts[u] === 1 || deadVerts[v] === 1) continue;
    if (verU !== (vertVers[u] ?? 0) || verV !== (vertVers[v] ?? 0)) continue;

    const uTris = vertTris[u];
    const vTris = vertTris[v];
    if (!uTris || !vTris) continue;

    const sharedTris: number[] = [];
    for (const t of uTris) {
      if (deadTris[t] === 0 && vTris.has(t)) sharedTris.push(t);
    }
    if (sharedTris.length === 0 || sharedTris.length > 2) continue;
    if (activeTriangles - sharedTris.length < 4 && boundaryEdges.size === 0) continue;
    if (wouldFlipOrPinch(u, v, px, py, pz, sharedTris)) continue;

    workPos[u * 3] = px;
    workPos[u * 3 + 1] = py;
    workPos[u * 3 + 2] = pz;
    deadVerts[v] = 1;
    isBoundary[u] = (isBoundary[u] ?? 0) | (isBoundary[v] ?? 0);
    vertVers[u] = (vertVers[u] ?? 0) + 1;

    const qU = u * 10;
    const qV = v * 10;
    for (let k = 0; k < 10; k++) {
      quadrics[qU + k] = (quadrics[qU + k] ?? 0) + (quadrics[qV + k] ?? 0);
    }

    for (const t of sharedTris) {
      deadTris[t] = 1;
      const base = t * 3;
      const a = triVerts[base] ?? 0;
      const b = triVerts[base + 1] ?? 0;
      const c = triVerts[base + 2] ?? 0;
      vertTris[a]?.delete(t);
      vertTris[b]?.delete(t);
      vertTris[c]?.delete(t);
      activeTriangles--;
    }

    const vList = Array.from(vTris);
    for (const t of vList) {
      vTris.delete(t);
      if (deadTris[t] === 1) continue;
      const base = t * 3;
      if (triVerts[base] === v) triVerts[base] = u;
      if (triVerts[base + 1] === v) triVerts[base + 1] = u;
      if (triVerts[base + 2] === v) triVerts[base + 2] = u;
      if (
        triVerts[base] === triVerts[base + 1] ||
        triVerts[base + 1] === triVerts[base + 2] ||
        triVerts[base + 2] === triVerts[base]
      ) {
        deadTris[t] = 1;
        vertTris[triVerts[base] ?? 0]?.delete(t);
        vertTris[triVerts[base + 1] ?? 0]?.delete(t);
        vertTris[triVerts[base + 2] ?? 0]?.delete(t);
        activeTriangles--;
        continue;
      }
      uTris.add(t);

      // Preserve boundary edge set tracking when vertex v is merged into u
      for (let e = 0; e < 3; e++) {
        const va = triVerts[base + e] ?? 0;
        const vb = triVerts[base + ((e + 1) % 3)] ?? 0;
        if (va === u || vb === u) {
          const other = va === u ? vb : va;
          if (boundaryEdges.has(undirectedEdgeKey(v, other, vertexCount))) {
            boundaryEdges.add(undirectedEdgeKey(u, other, vertexCount));
          }
        }
      }
    }

    const updatedNeighbors = getNeighbors(u);
    for (const w of updatedNeighbors) {
      const nextCand = buildCandidate(u, w);
      if (nextCand) heap.push(nextCand);
    }
  }

  return compactIndexedMesh(workPos, triVerts, deadTris, initialTriCount, options?.interiorPoint);
}

/**
 * Extracts a watertight, edge-welded indexed triangle isosurface from a 3D scalar field
 * using full 256-case Paul Bourke Marching Cubes.
 */
export function extractMarchingCubesIsosurface(
  field: ScalarField3D,
  isoLevel: number,
  interiorPoint?: readonly [number, number, number],
): IndexedTriangleMesh {
  const { nx, ny, nz, values, bounds } = field;
  if (!Number.isInteger(nx) || !Number.isInteger(ny) || !Number.isInteger(nz) || nx < 2 || ny < 2 || nz < 2) {
    throw new Error(`Invalid Marching Cubes grid dimensions: ${nx}x${ny}x${nz}`);
  }
  if (values.length !== nx * ny * nz) {
    throw new Error(`Invalid scalar field length ${values.length}: expected ${nx * ny * nz}`);
  }
  if (!Number.isFinite(isoLevel)) {
    throw new Error(`Invalid Marching Cubes isoLevel: ${isoLevel}`);
  }

  const dx = (bounds.xMax - bounds.xMin) / (nx - 1);
  const dy = (bounds.yMax - bounds.yMin) / (ny - 1);
  const dz = (bounds.zMax - bounds.zMin) / (nz - 1);

  // Perturb exact isoLevel grid matches slightly to eliminate degenerate zero-length edge crossings
  const eps = 1e-7;
  const sampleAt = (ix: number, iy: number, iz: number): number => {
    const val = values[ix + nx * (iy + ny * iz)] ?? 0;
    return Math.abs(val - isoLevel) < eps ? isoLevel - eps : val;
  };

  const edgeVertexMap = new Map<number, number>();
  const positionsList: number[] = [];
  const indicesList: number[] = [];
  const cornerVals = new Float64Array(8);
  const cornerCoordsX = new Float64Array(8);
  const cornerCoordsY = new Float64Array(8);
  const cornerCoordsZ = new Float64Array(8);
  const edgeVerts = new Int32Array(12);

  const getOrCreateEdgeVertex = (
    edgeIdx: number,
    ix: number,
    iy: number,
    iz: number,
  ): number => {
    let vx = ix;
    let vy = iy;
    let vz = iz;
    let dir = 0;

    switch (edgeIdx) {
      case 0: vx = ix; vy = iy; vz = iz; dir = 0; break;
      case 1: vx = ix + 1; vy = iy; vz = iz; dir = 1; break;
      case 2: vx = ix; vy = iy + 1; vz = iz; dir = 0; break;
      case 3: vx = ix; vy = iy; vz = iz; dir = 1; break;
      case 4: vx = ix; vy = iy; vz = iz + 1; dir = 0; break;
      case 5: vx = ix + 1; vy = iy; vz = iz + 1; dir = 1; break;
      case 6: vx = ix; vy = iy + 1; vz = iz + 1; dir = 0; break;
      case 7: vx = ix; vy = iy; vz = iz + 1; dir = 1; break;
      case 8: vx = ix; vy = iy; vz = iz; dir = 2; break;
      case 9: vx = ix + 1; vy = iy; vz = iz; dir = 2; break;
      case 10: vx = ix + 1; vy = iy + 1; vz = iz; dir = 2; break;
      case 11: vx = ix; vy = iy + 1; vz = iz; dir = 2; break;
      default: break;
    }

    const key = ((vz * ny + vy) * nx + vx) * 3 + dir;
    const existing = edgeVertexMap.get(key);
    if (existing !== undefined) return existing;

    const pair = MC_EDGE_CORNERS[edgeIdx] ?? [0, 1];
    const cA = pair[0];
    const cB = pair[1];
    const vA = cornerVals[cA] ?? 0;
    const vB = cornerVals[cB] ?? 0;
    const denom = vB - vA;
    const t = Math.abs(denom) < 1e-14 ? 0.5 : Math.min(1, Math.max(0, (isoLevel - vA) / denom));

    const px = (cornerCoordsX[cA] ?? 0) + t * ((cornerCoordsX[cB] ?? 0) - (cornerCoordsX[cA] ?? 0));
    const py = (cornerCoordsY[cA] ?? 0) + t * ((cornerCoordsY[cB] ?? 0) - (cornerCoordsY[cA] ?? 0));
    const pz = (cornerCoordsZ[cA] ?? 0) + t * ((cornerCoordsZ[cB] ?? 0) - (cornerCoordsZ[cA] ?? 0));

    const vertexIndex = positionsList.length / 3;
    positionsList.push(px, py, pz);
    edgeVertexMap.set(key, vertexIndex);
    return vertexIndex;
  };

  for (let iz = 0; iz < nz - 1; iz++) {
    const z0 = bounds.zMin + iz * dz;
    const z1 = z0 + dz;
    for (let iy = 0; iy < ny - 1; iy++) {
      const y0 = bounds.yMin + iy * dy;
      const y1 = y0 + dy;
      for (let ix = 0; ix < nx - 1; ix++) {
        const x0 = bounds.xMin + ix * dx;
        const x1 = x0 + dx;

        cornerVals[0] = sampleAt(ix, iy, iz);
        cornerVals[1] = sampleAt(ix + 1, iy, iz);
        cornerVals[2] = sampleAt(ix + 1, iy + 1, iz);
        cornerVals[3] = sampleAt(ix, iy + 1, iz);
        cornerVals[4] = sampleAt(ix, iy, iz + 1);
        cornerVals[5] = sampleAt(ix + 1, iy, iz + 1);
        cornerVals[6] = sampleAt(ix + 1, iy + 1, iz + 1);
        cornerVals[7] = sampleAt(ix, iy + 1, iz + 1);

        let cubeIndex = 0;
        for (let c = 0; c < 8; c++) {
          if ((cornerVals[c] ?? 0) < isoLevel) {
            cubeIndex |= 1 << c;
          }
        }
        const edgeMask = MC_EDGE_TABLE[cubeIndex] ?? 0;
        if (edgeMask === 0) continue;

        cornerCoordsX[0] = x0; cornerCoordsY[0] = y0; cornerCoordsZ[0] = z0;
        cornerCoordsX[1] = x1; cornerCoordsY[1] = y0; cornerCoordsZ[1] = z0;
        cornerCoordsX[2] = x1; cornerCoordsY[2] = y1; cornerCoordsZ[2] = z0;
        cornerCoordsX[3] = x0; cornerCoordsY[3] = y1; cornerCoordsZ[3] = z0;
        cornerCoordsX[4] = x0; cornerCoordsY[4] = y0; cornerCoordsZ[4] = z1;
        cornerCoordsX[5] = x1; cornerCoordsY[5] = y0; cornerCoordsZ[5] = z1;
        cornerCoordsX[6] = x1; cornerCoordsY[6] = y1; cornerCoordsZ[6] = z1;
        cornerCoordsX[7] = x0; cornerCoordsY[7] = y1; cornerCoordsZ[7] = z1;

        for (let e = 0; e < 12; e++) {
          if ((edgeMask & (1 << e)) !== 0) {
            edgeVerts[e] = getOrCreateEdgeVertex(e, ix, iy, iz);
          }
        }

        const triBase = cubeIndex * 16;
        for (let k = 0; k < 16; k += 3) {
          const e0 = MC_TRI_TABLE[triBase + k] ?? -1;
          if (e0 === -1) break;
          const e1 = MC_TRI_TABLE[triBase + k + 1] ?? -1;
          const e2 = MC_TRI_TABLE[triBase + k + 2] ?? -1;
          const v0 = edgeVerts[e0] ?? 0;
          const v1 = edgeVerts[e1] ?? 0;
          const v2 = edgeVerts[e2] ?? 0;
          if (v0 !== v1 && v1 !== v2 && v2 !== v0) {
            indicesList.push(v0, v1, v2);
          }
        }
      }
    }
  }

  const positions = new Float32Array(positionsList);
  const orientedIndices = orientMeshOutward(positions, new Uint32Array(indicesList), interiorPoint);
  const normals = computeSmoothVertexNormals(positions, orientedIndices, interiorPoint);
  return { positions, normals, indices: orientedIndices };
}

interface UnitIcosphere {
  readonly directions: Float64Array;
  readonly indices: Uint32Array;
}

function buildUnitIcosphere(subdivisions: number): UnitIcosphere {
  if (!Number.isInteger(subdivisions) || subdivisions < 0 || subdivisions > 6) {
    throw new Error(`Invalid icosphere subdivisions: ${subdivisions}`);
  }
  const t = (1 + Math.sqrt(5)) * 0.5;
  const rawVerts: Array<readonly [number, number, number]> = [
    [-1, t, 0], [1, t, 0], [-1, -t, 0], [1, -t, 0],
    [0, -1, t], [0, 1, t], [0, -1, -t], [0, 1, -t],
    [t, 0, -1], [t, 0, 1], [-t, 0, -1], [-t, 0, 1],
  ];

  const verts: number[] = [];
  for (const [x, y, z] of rawVerts) {
    const len = Math.hypot(x, y, z);
    verts.push(x / len, y / len, z / len);
  }

  let tris: number[] = [
    0, 11, 5, 0, 5, 1, 0, 1, 7, 0, 7, 10, 0, 10, 11,
    1, 5, 9, 5, 11, 4, 11, 10, 2, 10, 7, 6, 7, 1, 8,
    3, 9, 4, 3, 4, 2, 3, 2, 6, 3, 6, 8, 3, 8, 9,
    4, 9, 5, 2, 4, 11, 6, 2, 10, 8, 6, 7, 9, 8, 1,
  ];

  for (let s = 0; s < subdivisions; s++) {
    const midpointCache = new Map<number, number>();
    const maxExpectedVerts = verts.length / 3 + tris.length;
    const nextTris: number[] = [];

    const getMidpoint = (a: number, b: number): number => {
      const key = a < b ? a * maxExpectedVerts + b : b * maxExpectedVerts + a;
      const cached = midpointCache.get(key);
      if (cached !== undefined) return cached;

      const mx = 0.5 * ((verts[a * 3] ?? 0) + (verts[b * 3] ?? 0));
      const my = 0.5 * ((verts[a * 3 + 1] ?? 0) + (verts[b * 3 + 1] ?? 0));
      const mz = 0.5 * ((verts[a * 3 + 2] ?? 0) + (verts[b * 3 + 2] ?? 0));
      const len = Math.hypot(mx, my, mz);
      const idx = verts.length / 3;
      verts.push(mx / len, my / len, mz / len);
      midpointCache.set(key, idx);
      return idx;
    };

    for (let i = 0; i < tris.length; i += 3) {
      const i0 = tris[i] ?? 0;
      const i1 = tris[i + 1] ?? 0;
      const i2 = tris[i + 2] ?? 0;
      const m01 = getMidpoint(i0, i1);
      const m12 = getMidpoint(i1, i2);
      const m20 = getMidpoint(i2, i0);
      nextTris.push(i0, m01, m20, i1, m12, m01, i2, m20, m12, m01, m12, m20);
    }
    tris = nextTris;
  }

  return { directions: new Float64Array(verts), indices: new Uint32Array(tris) };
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

function buildGaussianKernel1D(sigma: number): Float64Array {
  const radius = Math.max(1, Math.ceil(3 * sigma));
  const len = radius * 2 + 1;
  const kernel = new Float64Array(len);
  const inv2s2 = 1 / (2 * sigma * sigma);
  let sum = 0;
  for (let i = -radius; i <= radius; i++) {
    const w = Math.exp(-i * i * inv2s2);
    kernel[i + radius] = w;
    sum += w;
  }
  for (let i = 0; i < len; i++) {
    kernel[i] = (kernel[i] ?? 0) / sum;
  }
  return kernel;
}

function applySeparableGaussianBlur3D(
  values: Float32Array,
  nx: number,
  ny: number,
  nz: number,
  sigma: number,
): Float32Array {
  const kernel = buildGaussianKernel1D(sigma);
  const radius = (kernel.length - 1) >> 1;
  const total = nx * ny * nz;
  const tmpA = new Float32Array(total);
  const tmpB = new Float32Array(total);
  const out = new Float32Array(total);

  // X pass
  for (let iz = 0; iz < nz; iz++) {
    const zOff = iz * nx * ny;
    for (let iy = 0; iy < ny; iy++) {
      const rowOff = zOff + iy * nx;
      for (let ix = 0; ix < nx; ix++) {
        let sum = 0;
        for (let k = -radius; k <= radius; k++) {
          const sx = ix + k;
          if (sx >= 0 && sx < nx) {
            sum += (values[rowOff + sx] ?? 0) * (kernel[k + radius] ?? 0);
          }
        }
        tmpA[rowOff + ix] = sum;
      }
    }
  }

  // Y pass
  for (let iz = 0; iz < nz; iz++) {
    const zOff = iz * nx * ny;
    for (let iy = 0; iy < ny; iy++) {
      for (let ix = 0; ix < nx; ix++) {
        let sum = 0;
        for (let k = -radius; k <= radius; k++) {
          const sy = iy + k;
          if (sy >= 0 && sy < ny) {
            sum += (tmpA[zOff + sy * nx + ix] ?? 0) * (kernel[k + radius] ?? 0);
          }
        }
        tmpB[zOff + iy * nx + ix] = sum;
      }
    }
  }

  // Z pass (preserve zero outer padding shell at border planes)
  for (let iz = 1; iz < nz - 1; iz++) {
    for (let iy = 1; iy < ny - 1; iy++) {
      for (let ix = 1; ix < nx - 1; ix++) {
        let sum = 0;
        for (let k = -radius; k <= radius; k++) {
          const sz = iz + k;
          if (sz >= 0 && sz < nz) {
            sum += (tmpB[(sz * ny + iy) * nx + ix] ?? 0) * (kernel[k + radius] ?? 0);
          }
        }
        out[(iz * ny + iy) * nx + ix] = sum;
      }
    }
  }

  return out;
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

function rotationMatrixToUnitQuaternion(
  m00: number, m01: number, m02: number,
  m10: number, m11: number, m12: number,
  m20: number, m21: number, m22: number,
): readonly [number, number, number, number] {
  const trace = m00 + m11 + m22;
  let qx: number;
  let qy: number;
  let qz: number;
  let qw: number;

  if (trace > 0) {
    const s = 0.5 / Math.sqrt(trace + 1);
    qw = 0.25 / s;
    qx = (m21 - m12) * s;
    qy = (m02 - m20) * s;
    qz = (m10 - m01) * s;
  } else if (m00 > m11 && m00 > m22) {
    const s = 2 * Math.sqrt(1 + m00 - m11 - m22);
    qw = (m21 - m12) / s;
    qx = 0.25 * s;
    qy = (m01 + m10) / s;
    qz = (m02 + m20) / s;
  } else if (m11 > m22) {
    const s = 2 * Math.sqrt(1 + m11 - m00 - m22);
    qw = (m02 - m20) / s;
    qx = (m01 + m10) / s;
    qy = 0.25 * s;
    qz = (m12 + m21) / s;
  } else {
    const s = 2 * Math.sqrt(1 + m22 - m00 - m11);
    qw = (m10 - m01) / s;
    qx = (m02 + m20) / s;
    qy = (m12 + m21) / s;
    qz = 0.25 * s;
  }

  const norm = Math.hypot(qx, qy, qz, qw);
  return norm <= 1e-12 ? [0, 0, 0, 1] : [qx / norm, qy / norm, qz / norm, qw / norm];
}

/**
 * Converts sky-projected or radial catalogue geometry into a GTIL-compatible oriented
 * analytical ellipsoid record in Heliocentric Galactic J2000 coordinates, aligning local
 * (X_radial, Y_major, Z_minor) onto the Galactic (e_r, e_l, e_b) triad rotated by
 * positionAngleDeg around e_r.
 */
export function buildGalacticOrientedEllipsoid(
  input: GalacticOrientedEllipsoidInput,
): GalaxyTileEllipsoidRecord {
  const {
    entityId,
    name,
    kindCode,
    lDeg,
    bDeg,
    distKpc,
    radialSemiAxisKpc,
    majorTransverseSemiAxisKpc,
    minorTransverseSemiAxisKpc,
  } = input;
  const positionAngleDeg = input.positionAngleDeg ?? 0;

  if (
    !Number.isFinite(lDeg) ||
    !Number.isFinite(bDeg) ||
    !Number.isFinite(distKpc) ||
    distKpc < 0 ||
    !Number.isFinite(radialSemiAxisKpc) ||
    !Number.isFinite(majorTransverseSemiAxisKpc) ||
    !Number.isFinite(minorTransverseSemiAxisKpc) ||
    !Number.isFinite(positionAngleDeg)
  ) {
    throw new Error(`Invalid Galactic ellipsoid parameters for entity "${entityId}"`);
  }

  const lRad = lDeg * DEG_TO_RAD;
  const bRad = bDeg * DEG_TO_RAD;
  const paRad = positionAngleDeg * DEG_TO_RAD;

  const cosB = Math.cos(bRad);
  const sinB = Math.sin(bRad);
  const cosL = Math.cos(lRad);
  const sinL = Math.sin(lRad);

  // Right-handed Galactic spherical triad: e_r x e_l = e_b
  const erX = cosB * cosL;
  const erY = cosB * sinL;
  const erZ = sinB;

  const elX = -sinL;
  const elY = cosL;
  const elZ = 0;

  const ebX = -sinB * cosL;
  const ebY = -sinB * sinL;
  const ebZ = cosB;

  const cosPa = Math.cos(paRad);
  const sinPa = Math.sin(paRad);

  const uYx = cosPa * elX + sinPa * ebX;
  const uYy = cosPa * elY + sinPa * ebY;
  const uYz = cosPa * elZ + sinPa * ebZ;

  const uZx = -sinPa * elX + cosPa * ebX;
  const uZy = -sinPa * elY + cosPa * ebY;
  const uZz = -sinPa * elZ + cosPa * ebZ;

  const minAxis = GALAXY_TILE_MIN_SEMI_AXIS_KPC;
  const semiAxesKpc: readonly [number, number, number] = [
    Math.max(radialSemiAxisKpc, minAxis),
    Math.max(majorTransverseSemiAxisKpc, minAxis),
    Math.max(minorTransverseSemiAxisKpc, minAxis),
  ];

  const quaternion = rotationMatrixToUnitQuaternion(
    erX, uYx, uZx,
    erY, uYy, uZy,
    erZ, uYz, uZz,
  );

  const characteristicRadiusPc =
    input.characteristicRadiusPc ??
    Math.max(semiAxesKpc[0], semiAxesKpc[1], semiAxesKpc[2]) * 1000;

  return {
    entityId,
    name,
    kindCode,
    confidenceCode: input.confidenceCode ?? GALAXY_CONFIDENCE_CONFIRMED,
    characteristicRadiusPc,
    centerKpc: [distKpc * erX, distKpc * erY, distKpc * erZ],
    semiAxesKpc,
    quaternion,
  };
}
