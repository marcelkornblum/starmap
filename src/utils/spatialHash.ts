import { toUrlSlug } from './datasetLayerSlugs';

export const DEFAULT_MIN_ELLIPSOID_SEMI_AXIS = 1e-4;
export const QUATERNION_NORM_EPSILON_SQ = 1e-12;

const MAX_UINT32 = 0xffffffff;
const CELL_KEY_BIAS = 65_536;
const CELL_KEY_STRIDE = 131_072;
const CELL_KEY_MIN = -65_536;
const CELL_KEY_MAX = 65_535;
const DEFAULT_CELL_SIZE = 2.0;

/** 3D axis-aligned bounding box `[minX, minY, minZ, maxX, maxY, maxZ]`. */
export type SpatialAabb = readonly [number, number, number, number, number, number];

/** Row-major 3x3 rotation matrix tuple derived from a quaternion. */
export type RotationMatrix3Tuple = readonly [
  number, number, number,
  number, number, number,
  number, number, number,
];

/** Accessors allowing `UniformSpatialHashGrid` to remain unit- and domain-agnostic. */
export interface SpatialHashItemAccessors<T> {
  readonly getId: (item: T) => string;
  readonly getName: (item: T) => string;
  readonly getAabb: (item: T) => SpatialAabb;
}

/** Clamps a semi-axis magnitude to a finite positive minimum. */
export function sanitizeSemiAxis(
  value: number,
  minSemiAxis = DEFAULT_MIN_ELLIPSOID_SEMI_AXIS,
): number {
  return Number.isFinite(value)
    ? Math.max(Math.abs(value), minSemiAxis)
    : minSemiAxis;
}

/** Converts an arbitrary quaternion `[x, y, z, w]` into a row-major 3x3 rotation matrix. */
export function computeRotationMatrixFromQuaternion(
  q: readonly [number, number, number, number],
): RotationMatrix3Tuple {
  const normSq = q[0] * q[0] + q[1] * q[1] + q[2] * q[2] + q[3] * q[3];
  if (!Number.isFinite(normSq) || normSq < QUATERNION_NORM_EPSILON_SQ) {
    return [1, 0, 0, 0, 1, 0, 0, 0, 1];
  }
  const inv = 1 / Math.sqrt(normSq);
  const qx = q[0] * inv;
  const qy = q[1] * inv;
  const qz = q[2] * inv;
  const qw = q[3] * inv;
  const x2 = qx + qx;
  const y2 = qy + qy;
  const z2 = qz + qz;
  const xx = qx * x2;
  const xy = qx * y2;
  const xz = qx * z2;
  const yy = qy * y2;
  const yz = qy * z2;
  const zz = qz * z2;
  const wx = qw * x2;
  const wy = qw * y2;
  const wz = qw * z2;
  return [
    1 - (yy + zz), xy - wz, xz + wy,
    xy + wz, 1 - (xx + zz), yz - wx,
    xz - wy, yz + wx, 1 - (xx + yy),
  ];
}

/** Computes the exact axis-aligned bounding box enclosing an oriented 3D ellipsoid. */
export function computeOrientedEllipsoidAabb(
  center: readonly [number, number, number],
  semiAxes: readonly [number, number, number],
  quaternion: readonly [number, number, number, number],
  minSemiAxis = DEFAULT_MIN_ELLIPSOID_SEMI_AXIS,
): SpatialAabb {
  const r = computeRotationMatrixFromQuaternion(quaternion);
  const sx = sanitizeSemiAxis(semiAxes[0], minSemiAxis);
  const sy = sanitizeSemiAxis(semiAxes[1], minSemiAxis);
  const sz = sanitizeSemiAxis(semiAxes[2], minSemiAxis);
  const hx = Math.hypot(r[0] * sx, r[1] * sy, r[2] * sz);
  const hy = Math.hypot(r[3] * sx, r[4] * sy, r[5] * sz);
  const hz = Math.hypot(r[6] * sx, r[7] * sy, r[8] * sz);
  return [
    center[0] - hx, center[1] - hy, center[2] - hz,
    center[0] + hx, center[1] + hy, center[2] + hz,
  ];
}

/** Tests exact sphere-AABB intersection using squared Euclidean distance to the nearest box point. */
export function intersectsSphereAabb(
  fx: number,
  fy: number,
  fz: number,
  radiusSq: number,
  aabb: SpatialAabb,
): boolean {
  const dx = fx - Math.min(Math.max(fx, aabb[0]), aabb[3]);
  const dy = fy - Math.min(Math.max(fy, aabb[1]), aabb[4]);
  const dz = fz - Math.min(Math.max(fz, aabb[2]), aabb[5]);
  return dx * dx + dy * dy + dz * dz <= radiusSq;
}

function packCellKey(ix: number, iy: number, iz: number): number | null {
  if (
    ix < CELL_KEY_MIN || ix > CELL_KEY_MAX ||
    iy < CELL_KEY_MIN || iy > CELL_KEY_MAX ||
    iz < CELL_KEY_MIN || iz > CELL_KEY_MAX
  ) {
    return null;
  }
  return (
    ((ix + CELL_KEY_BIAS) * CELL_KEY_STRIDE + (iy + CELL_KEY_BIAS)) * CELL_KEY_STRIDE +
    (iz + CELL_KEY_BIAS)
  );
}

/**
 * Unit-agnostic uniform 3D spatial hash grid with eager O(1) ID and URL-slug lookup maps
 * and zero-allocation spherical broadphase AABB queries.
 */
export class UniformSpatialHashGrid<T> {
  readonly items: readonly T[];
  readonly cellSize: number;
  private readonly getAabb: (item: T) => SpatialAabb;
  private readonly buckets = new Map<number, number[]>();
  private overflowBuckets: Map<string, number[]> | null = null;
  private readonly indexById = new Map<string, number>();
  private readonly indexBySlug = new Map<string, number>();
  private readonly seenStampByIndex: Uint32Array;
  private queryGeneration = 0;

  constructor(
    items: readonly T[],
    accessors: SpatialHashItemAccessors<T>,
    cellSize = DEFAULT_CELL_SIZE,
  ) {
    this.items = items;
    this.getAabb = accessors.getAabb;
    this.cellSize = Number.isFinite(cellSize) && cellSize > 0 ? cellSize : DEFAULT_CELL_SIZE;
    this.seenStampByIndex = new Uint32Array(items.length);
    const invCell = 1 / this.cellSize;

    for (let i = 0; i < items.length; i++) {
      const item = items[i];
      if (item === undefined) continue;
      const id = accessors.getId(item);
      if (!this.indexById.has(id)) this.indexById.set(id, i);
      const idSlug = toUrlSlug(id);
      if (idSlug && !this.indexBySlug.has(idSlug)) this.indexBySlug.set(idSlug, i);
      const nameSlug = toUrlSlug(accessors.getName(item));
      if (nameSlug && !this.indexBySlug.has(nameSlug)) this.indexBySlug.set(nameSlug, i);

      const a = accessors.getAabb(item);
      const minX = Math.floor(a[0] * invCell);
      const minY = Math.floor(a[1] * invCell);
      const minZ = Math.floor(a[2] * invCell);
      const maxX = Math.floor(a[3] * invCell);
      const maxY = Math.floor(a[4] * invCell);
      const maxZ = Math.floor(a[5] * invCell);
      for (let ix = minX; ix <= maxX; ix++) {
        for (let iy = minY; iy <= maxY; iy++) {
          for (let iz = minZ; iz <= maxZ; iz++) {
            this.insertIntoCell(ix, iy, iz, i);
          }
        }
      }
    }
  }

  get itemCount(): number {
    return this.items.length;
  }

  get cellCount(): number {
    return this.buckets.size + (this.overflowBuckets?.size ?? 0);
  }

  getItemIndexById(id: string): number | undefined {
    return this.indexById.get(id);
  }

  getItemIndexByIdOrSlug(idOrSlug: string): number | undefined {
    if (!idOrSlug) return undefined;
    const direct = this.indexById.get(idOrSlug);
    if (direct !== undefined) return direct;
    const targetSlug = toUrlSlug(idOrSlug);
    if (!targetSlug) return undefined;
    return this.indexBySlug.get(targetSlug);
  }

  resolveByIdOrSlug(idOrSlug: string): T | undefined {
    const idx = this.getItemIndexByIdOrSlug(idOrSlug);
    return idx !== undefined ? this.items[idx] : undefined;
  }

  private insertIntoCell(ix: number, iy: number, iz: number, itemIndex: number): void {
    const packed = packCellKey(ix, iy, iz);
    if (packed !== null) {
      let bucket = this.buckets.get(packed);
      if (!bucket) {
        bucket = [];
        this.buckets.set(packed, bucket);
      }
      bucket.push(itemIndex);
      return;
    }
    if (!this.overflowBuckets) this.overflowBuckets = new Map<string, number[]>();
    const strKey = `${ix},${iy},${iz}`;
    let bucket = this.overflowBuckets.get(strKey);
    if (!bucket) {
      bucket = [];
      this.overflowBuckets.set(strKey, bucket);
    }
    bucket.push(itemIndex);
  }

  queryAabbOverlappingSphereIndices(
    center: readonly [number, number, number],
    radius: number,
    outIndices: number[],
  ): number {
    const [cx, cy, cz] = center;
    if (
      !Number.isFinite(cx) ||
      !Number.isFinite(cy) ||
      !Number.isFinite(cz) ||
      !Number.isFinite(radius) ||
      radius < 0
    ) {
      outIndices.length = 0;
      return 0;
    }
    if (this.queryGeneration === MAX_UINT32) {
      this.seenStampByIndex.fill(0);
      this.queryGeneration = 1;
    } else {
      this.queryGeneration += 1;
    }
    const stamp = this.queryGeneration;
    const invCell = 1 / this.cellSize;
    const radiusSq = radius * radius;
    const minX = Math.floor((cx - radius) * invCell);
    const maxX = Math.floor((cx + radius) * invCell);
    const minY = Math.floor((cy - radius) * invCell);
    const maxY = Math.floor((cy + radius) * invCell);
    const minZ = Math.floor((cz - radius) * invCell);
    const maxZ = Math.floor((cz + radius) * invCell);
    let count = 0;

    for (let ix = minX; ix <= maxX; ix++) {
      for (let iy = minY; iy <= maxY; iy++) {
        for (let iz = minZ; iz <= maxZ; iz++) {
          const packed = packCellKey(ix, iy, iz);
          const bucket =
            packed !== null
              ? this.buckets.get(packed)
              : this.overflowBuckets?.get(`${ix},${iy},${iz}`);
          if (!bucket) continue;
          for (let b = 0; b < bucket.length; b++) {
            const idx = bucket[b];
            if (idx === undefined || this.seenStampByIndex[idx] === stamp) continue;
            this.seenStampByIndex[idx] = stamp;
            const item = this.items[idx];
            if (item === undefined || !intersectsSphereAabb(cx, cy, cz, radiusSq, this.getAabb(item))) {
              continue;
            }
            outIndices[count] = idx;
            count += 1;
          }
        }
      }
    }
    outIndices.length = count;
    return count;
  }
}
