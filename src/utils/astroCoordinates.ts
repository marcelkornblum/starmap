import type { KinematicVector } from '../types/astro';
import type { CartesianTuple } from '../types/astroCoordinates';

/** Multiplier to convert Right Ascension decimal hours [0, 24) to radians: (2 * PI) / 24 */
export const HOURS_TO_RADIANS = Math.PI / 12;

/** Multiplier to convert degrees to radians: PI / 180 */
export const DEG_TO_RADIANS = Math.PI / 180;

/** Multiplier to convert radians to degrees: 180 / PI */
export const RADIANS_TO_DEG = 180 / Math.PI;

/** Obliquity of the Earth's ecliptic plane in degrees (epoch J2000) */
export const EARTH_OBLIQUITY_DEG = 23.4392911;

/** Obliquity of the Earth's ecliptic plane in radians (epoch J2000) */
export const EARTH_OBLIQUITY_RAD = EARTH_OBLIQUITY_DEG * DEG_TO_RADIANS;

/**
 * Orthogonal rotation matrix from Equatorial J2000 Cartesian to Heliocentric Galactic J2000
 * Cartesian coordinates (IAU 1958 / Hipparcos J2000 standard).
 * +X points towards the Galactic Centre, +Y towards Galactic rotation (l = 90 deg),
 * and +Z towards the North Galactic Pole (b = +90 deg).
 */
export const EQUATORIAL_TO_GALACTIC_MATRIX: readonly [
  readonly [number, number, number],
  readonly [number, number, number],
  readonly [number, number, number],
] = [
  [-0.0548755604, -0.8734370902, -0.4838350155],
  [0.4941094279, -0.4448296300, 0.7469822445],
  [-0.8676661490, -0.1980763734, 0.4559837762],
];

/**
 * Unit vector of the North Celestial Pole (RA = 0h, Dec = +90 deg) expressed in
 * Heliocentric Galactic J2000 Cartesian coordinates (third column of EQUATORIAL_TO_GALACTIC_MATRIX).
 */
export const NCP_GALACTIC_UNIT: readonly [number, number, number] = [
  EQUATORIAL_TO_GALACTIC_MATRIX[0][2],
  EQUATORIAL_TO_GALACTIC_MATRIX[1][2],
  EQUATORIAL_TO_GALACTIC_MATRIX[2][2],
];

/** Options for orbital plane rotation transformations. */
export interface PlaneRotationOptions {
  /** If true, angles are treated as degrees instead of radians. Default: false */
  degrees?: boolean;
}

type CoordinateBuffer = Float32Array | Float64Array | number[];

function validateTargetOffset(target: CoordinateBuffer | undefined, offset: number): void {
  if (target && (!Number.isInteger(offset) || offset < 0 || offset + 3 > target.length)) {
    throw new RangeError(
      `Target buffer offset out of bounds: offset=${offset}, length=${target.length}`,
    );
  }
}

function writeCoordinateOutput(
  x: number,
  y: number,
  z: number,
  target?: CoordinateBuffer,
  offset = 0,
): CartesianTuple | CoordinateBuffer {
  const safeX = x === 0 ? 0 : x;
  const safeY = y === 0 ? 0 : y;
  const safeZ = z === 0 ? 0 : z;

  if (!target) {
    return [safeX, safeY, safeZ];
  }

  target[offset] = safeX;
  target[offset + 1] = safeY;
  target[offset + 2] = safeZ;
  return target;
}

function projectEquatorialSpherical(
  ra: number,
  dec: number,
  dist: number,
  rotateToGalactic: boolean,
  target?: CoordinateBuffer,
  offset = 0,
): CartesianTuple | CoordinateBuffer {
  validateTargetOffset(target, offset);

  if (dist === 0) {
    return writeCoordinateOutput(0, 0, 0, target, offset);
  }

  const raRad = ra * HOURS_TO_RADIANS;
  const decRad = dec * DEG_TO_RADIANS;

  const cosDec = Math.cos(decRad);
  const sinDec = Math.sin(decRad);
  const cosRa = Math.cos(raRad);
  const sinRa = Math.sin(raRad);

  const x = dist * cosDec * cosRa;
  const y = dist * cosDec * sinRa;
  const z = dist * sinDec;

  return rotateToGalactic
    ? applyEquatorialToGalactic(x, y, z, target, offset)
    : writeCoordinateOutput(x, y, z, target, offset);
}

function applyEquatorialToGalactic(
  x: number,
  y: number,
  z: number,
  target?: CoordinateBuffer,
  offset = 0,
): CartesianTuple | CoordinateBuffer {
  if (x === 0 && y === 0 && z === 0) {
    return writeCoordinateOutput(0, 0, 0, target, offset);
  }

  const [r0, r1, r2] = EQUATORIAL_TO_GALACTIC_MATRIX;
  const gx = r0[0] * x + r0[1] * y + r0[2] * z;
  const gy = r1[0] * x + r1[1] * y + r1[2] * z;
  const gz = r2[0] * x + r2[1] * y + r2[2] * z;

  return writeCoordinateOutput(gx, gy, gz, target, offset);
}

/**
 * Converts celestial Equatorial coordinates (RA, Dec, Distance)
 * to 3D Cartesian coordinates [x, y, z] in parsecs (Equatorial frame, epoch J2000).
 */
export function equatorialToCartesian(
  ra: number,
  dec: number,
  dist: number,
): CartesianTuple;

export function equatorialToCartesian<T extends CoordinateBuffer>(
  ra: number,
  dec: number,
  dist: number,
  target: T,
  offset?: number,
): T;

export function equatorialToCartesian(
  ra: number,
  dec: number,
  dist: number,
  target?: CoordinateBuffer,
  offset = 0,
): CartesianTuple | CoordinateBuffer {
  return projectEquatorialSpherical(ra, dec, dist, false, target, offset);
}

/**
 * Rotates an Equatorial J2000 Cartesian vector [x, y, z] into
 * Heliocentric Galactic J2000 Cartesian coordinates.
 */
export function equatorialCartesianToGalactic(
  x: number,
  y: number,
  z: number,
): CartesianTuple;

export function equatorialCartesianToGalactic<T extends CoordinateBuffer>(
  x: number,
  y: number,
  z: number,
  target: T,
  offset?: number,
): T;

export function equatorialCartesianToGalactic(
  x: number,
  y: number,
  z: number,
  target?: CoordinateBuffer,
  offset = 0,
): CartesianTuple | CoordinateBuffer {
  validateTargetOffset(target, offset);
  return applyEquatorialToGalactic(x, y, z, target, offset);
}

/**
 * Converts celestial Equatorial coordinates (RA in decimal hours, Dec in degrees, Distance in pc)
 * directly to Heliocentric Galactic J2000 Cartesian coordinates [x, y, z] in parsecs.
 */
export function equatorialToGalacticCartesian(
  ra: number,
  dec: number,
  dist: number,
): CartesianTuple;

export function equatorialToGalacticCartesian<T extends CoordinateBuffer>(
  ra: number,
  dec: number,
  dist: number,
  target: T,
  offset?: number,
): T;

export function equatorialToGalacticCartesian(
  ra: number,
  dec: number,
  dist: number,
  target?: CoordinateBuffer,
  offset = 0,
): CartesianTuple | CoordinateBuffer {
  return projectEquatorialSpherical(ra, dec, dist, true, target, offset);
}

/**
 * Reorients 3D Cartesian coordinates in a Float32Array buffer to an arbitrary orbital plane
 * defined by inclination and longitude of the ascending node.
 * Mutates the buffer in-place with zero heap allocations during vertex processing.
 */
export function rotateToOrbitalPlane(
  buffer: Float32Array,
  inclination: number,
  ascendingNode = 0,
  options?: PlaneRotationOptions,
): Float32Array {
  if (!Number.isFinite(inclination) || inclination === 0) {
    return buffer;
  }

  const safeAscendingNode = Number.isFinite(ascendingNode) ? ascendingNode : 0;
  const isDegrees = options?.degrees === true;
  const incRad = isDegrees ? inclination * DEG_TO_RADIANS : inclination;
  const nodeRad = isDegrees ? safeAscendingNode * DEG_TO_RADIANS : safeAscendingNode;

  const cosInc = Math.cos(incRad);
  const sinInc = Math.sin(incRad);
  const k = 1 - cosInc;

  const ux = Math.cos(nodeRad);
  const uy = Math.sin(nodeRad);

  const m00 = cosInc + k * ux * ux;
  const m01 = k * ux * uy;
  const m02 = -sinInc * uy;

  const m10 = k * ux * uy;
  const m11 = cosInc + k * uy * uy;
  const m12 = sinInc * ux;

  const m20 = sinInc * uy;
  const m21 = -sinInc * ux;
  const m22 = cosInc;

  const length = buffer.length - (buffer.length % 3);

  for (let i = 0; i < length; i += 3) {
    const x = buffer[i];
    const y = buffer[i + 1];
    const z = buffer[i + 2];
    if (x === undefined || y === undefined || z === undefined) continue;

    buffer[i] = m00 * x + m01 * y + m02 * z;
    buffer[i + 1] = m10 * x + m11 * y + m12 * z;
    buffer[i + 2] = m20 * x + m21 * y + m22 * z;
  }

  return buffer;
}

/** Conversion factor from parsecs per Julian year (pc/yr) to km/s. */
export const PARSECS_PER_YEAR_TO_KMS = 977792.22168;

/**
 * Parses and converts Cartesian velocity components from parsecs per year into a formal
 * KinematicVector in km/s.
 */
export function parseKinematicVector(
  vxPcPerYear?: number | null,
  vyPcPerYear?: number | null,
  vzPcPerYear?: number | null,
  pmra?: number | null,
  pmdec?: number | null,
  radialVelocity?: number | null,
): KinematicVector | undefined {
  if (
    vxPcPerYear === undefined ||
    vxPcPerYear === null ||
    vyPcPerYear === undefined ||
    vyPcPerYear === null ||
    vzPcPerYear === undefined ||
    vzPcPerYear === null ||
    Number.isNaN(vxPcPerYear) ||
    Number.isNaN(vyPcPerYear) ||
    Number.isNaN(vzPcPerYear)
  ) {
    return undefined;
  }

  const vx = vxPcPerYear * PARSECS_PER_YEAR_TO_KMS;
  const vy = vyPcPerYear * PARSECS_PER_YEAR_TO_KMS;
  const vz = vzPcPerYear * PARSECS_PER_YEAR_TO_KMS;
  const speed = Math.sqrt(vx * vx + vy * vy + vz * vz);

  return {
    vx,
    vy,
    vz,
    speed,
    pmra: pmra != null && !Number.isNaN(pmra) ? pmra : undefined,
    pmdec: pmdec != null && !Number.isNaN(pmdec) ? pmdec : undefined,
    radialVelocity:
      radialVelocity != null && !Number.isNaN(radialVelocity) ? radialVelocity : undefined,
  };
}
