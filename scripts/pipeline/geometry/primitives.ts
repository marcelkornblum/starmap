import { GALAXY_CONFIDENCE_CONFIRMED } from '../../../src/utils/galaxyFieldCodec';
import {
  GALAXY_TILE_MIN_SEMI_AXIS_KPC,
  type GalaxyHullKindCode,
  type GalaxyTileEllipsoidRecord,
} from '../../../src/utils/galaxyTileCodec';

const DEG_TO_RAD = Math.PI / 180;

export interface UnitIcosphere {
  readonly directions: Float64Array;
  readonly indices: Uint32Array;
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

export function buildUnitIcosphere(subdivisions: number): UnitIcosphere {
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
