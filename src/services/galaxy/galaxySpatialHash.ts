import { MAX_RENDERABLE_ELLIPSOID_SEMI_AXIS_PC, type StructureSymbolType } from '../../types/galaxyShards';
import { GalaxyHullKindCode, type GalaxyTileEllipsoidRecord, type GalaxyTileEntityMetadata, type GalaxyTileMeshBlock } from '../../utils/galaxyTileCodec';

export const DEFAULT_GALAXY_HASH_CELL_SIZE_PC = 2_000;
export const MAX_BULK_CLUSTER_RADIUS_PC = 50;

const MIN_ELLIPSOID_SEMI_AXIS_PC = 0.1;
const QUATERNION_NORM_EPSILON_SQ = 1e-12;
const QUATERNION_CROSS_SCALE = 2;
const ELLIPSOID_SOLVER_TOLERANCE = 1e-9;
const MAX_ELLIPSOID_NEWTON_ITERATIONS = 24;
const MAX_UINT32 = 0xffffffff;
const CELL_KEY_BIAS = 65_536;
const CELL_KEY_STRIDE = 131_072;
const CELL_KEY_MIN = -65_536;
const CELL_KEY_MAX = 65_535;
const MESH_AXIS_COMPONENTS = 3;
const HALF_EXTENT_SCALE = 0.5;
const ELLIPSOID_NEWTON_DERIVATIVE_FACTOR = -2;

/** 3D axis-aligned bounding box in parsecs `[minX, minY, minZ, maxX, maxY, maxZ]`. */
export type GalaxySpatialAabb = readonly [number, number, number, number, number, number];

/** Local oriented ellipsoid dimensions (pc) and unit rotation quaternion. */
export interface GalaxyEllipsoidBounds {
  readonly semiAxes: readonly [number, number, number];
  readonly quaternion: readonly [number, number, number, number];
}

/** Indexed galactic structure or landmark descriptor stored inside `GalaxySpatialHashGrid` (pc). */
export interface GalaxySpatialIndexItem {
  readonly entityId: string;
  readonly name: string;
  readonly kindCode: number;
  readonly reticleType: StructureSymbolType;
  readonly confidenceCode: number;
  readonly center: readonly [number, number, number];
  readonly characteristicRadius: number;
  readonly aabb: GalaxySpatialAabb;
  readonly ellipsoid?: GalaxyEllipsoidBounds;
  readonly meshPositions?: Float32Array;
  readonly meshIndices?: Uint16Array;
  readonly isLandmark: boolean;
}

type RotationMatrix3Tuple = readonly [number, number, number, number, number, number, number, number, number];
const sanitizeSemiAxisPc = (v: number): number => (Number.isFinite(v) ? Math.max(Math.abs(v), MIN_ELLIPSOID_SEMI_AXIS_PC) : MIN_ELLIPSOID_SEMI_AXIS_PC);

function computeRotationMatrixFromQuaternion(q: readonly [number, number, number, number]): RotationMatrix3Tuple {
  const normSq = q[0] * q[0] + q[1] * q[1] + q[2] * q[2] + q[3] * q[3];
  if (!Number.isFinite(normSq) || normSq < QUATERNION_NORM_EPSILON_SQ) return [1, 0, 0, 0, 1, 0, 0, 0, 1];
  const inv = 1 / Math.sqrt(normSq);
  const qx = q[0] * inv, qy = q[1] * inv, qz = q[2] * inv, qw = q[3] * inv;
  const x2 = qx + qx, y2 = qy + qy, z2 = qz + qz;
  const xx = qx * x2, xy = qx * y2, xz = qx * z2, yy = qy * y2, yz = qy * z2, zz = qz * z2;
  const wx = qw * x2, wy = qw * y2, wz = qw * z2;
  return [1 - (yy + zz), xy - wz, xz + wy, xy + wz, 1 - (xx + zz), yz - wx, xz - wy, yz + wx, 1 - (xx + yy)];
}

/** Computes the exact world-space AABB enclosing an oriented 3D ellipsoid in parsecs. */
export function computeOrientedEllipsoidAabb(
  center: readonly [number, number, number],
  semiAxes: readonly [number, number, number],
  quaternion: readonly [number, number, number, number],
): GalaxySpatialAabb {
  const r = computeRotationMatrixFromQuaternion(quaternion);
  const sx = sanitizeSemiAxisPc(semiAxes[0]);
  const sy = sanitizeSemiAxisPc(semiAxes[1]);
  const sz = sanitizeSemiAxisPc(semiAxes[2]);
  const hx = Math.hypot(r[0] * sx, r[1] * sy, r[2] * sz);
  const hy = Math.hypot(r[3] * sx, r[4] * sy, r[5] * sz);
  const hz = Math.hypot(r[6] * sx, r[7] * sy, r[8] * sz);
  return [center[0] - hx, center[1] - hy, center[2] - hz, center[0] + hx, center[1] + hy, center[2] + hz];
}

/** Tests exact sphere-AABB intersection using squared Euclidean distance to the nearest box point. */
export function intersectsSphereAabb(
  fx: number, fy: number, fz: number, radiusSq: number, aabb: GalaxySpatialAabb,
): boolean {
  const dx = fx - Math.min(Math.max(fx, aabb[0]), aabb[3]);
  const dy = fy - Math.min(Math.max(fy, aabb[1]), aabb[4]);
  const dz = fz - Math.min(Math.max(fz, aabb[2]), aabb[5]);
  return dx * dx + dy * dy + dz * dz <= radiusSq;
}

/** Tests exact sphere-oriented-ellipsoid intersection via inverse quaternion transform and safeguarded Newton root finding. */
export function intersectsSphereOrientedEllipsoid(
  fx: number, fy: number, fz: number, radiusPc: number,
  center: readonly [number, number, number], ellipsoid: GalaxyEllipsoidBounds,
): boolean {
  const q = ellipsoid.quaternion;
  const normSq = q[0] * q[0] + q[1] * q[1] + q[2] * q[2] + q[3] * q[3];
  const dx = fx - center[0], dy = fy - center[1], dz = fz - center[2];
  let lx = dx, ly = dy, lz = dz;
  if (Number.isFinite(normSq) && normSq >= QUATERNION_NORM_EPSILON_SQ) {
    const inv = 1 / Math.sqrt(normSq);
    const qx = q[0] * inv, qy = q[1] * inv, qz = q[2] * inv, qw = q[3] * inv;
    const tx = QUATERNION_CROSS_SCALE * (-qy * dz + qz * dy);
    const ty = QUATERNION_CROSS_SCALE * (-qz * dx + qx * dz);
    const tz = QUATERNION_CROSS_SCALE * (-qx * dy + qy * dx);
    lx = dx + qw * tx + (-qy * tz + qz * ty);
    ly = dy + qw * ty + (-qz * tx + qx * tz);
    lz = dz + qw * tz + (-qx * ty + qy * tx);
  }
  const px = Math.abs(lx), py = Math.abs(ly), pz = Math.abs(lz);
  const sx = sanitizeSemiAxisPc(ellipsoid.semiAxes[0]);
  const sy = sanitizeSemiAxisPc(ellipsoid.semiAxes[1]);
  const sz = sanitizeSemiAxisPc(ellipsoid.semiAxes[2]);
  const ux = px / sx, uy = py / sy, uz = pz / sz;
  if (ux * ux + uy * uy + uz * uz <= 1) return true;
  if (radiusPc <= 0) return false;

  const bx = sx * sx, by = sy * sy, bz = sz * sz;
  const ax = (sx * px) * (sx * px), ay = (sy * py) * (sy * py), az = (sz * pz) * (sz * pz);
  let lo = 0, hi = Math.sqrt(ax + ay + az), t = 0;

  for (let iter = 0; iter < MAX_ELLIPSOID_NEWTON_ITERATIONS; iter++) {
    const tx = t + bx, ty = t + by, tz = t + bz;
    const f = ax / (tx * tx) + ay / (ty * ty) + az / (tz * tz) - 1;
    if (Math.abs(f) <= ELLIPSOID_SOLVER_TOLERANCE) break;
    if (f > 0) lo = t;
    else hi = t;
    const df = ELLIPSOID_NEWTON_DERIVATIVE_FACTOR * (ax / (tx * tx * tx) + ay / (ty * ty * ty) + az / (tz * tz * tz));
    const nextT = df < 0 ? t - f / df : HALF_EXTENT_SCALE * (lo + hi);
    t = nextT > lo && nextT < hi ? nextT : HALF_EXTENT_SCALE * (lo + hi);
  }

  const distX = (t * px) / (t + bx), distY = (t * py) / (t + by), distZ = (t * pz) / (t + bz);
  return distX * distX + distY * distY + distZ * distZ <= radiusPc * radiusPc;
}

function isEllipsoidRecord(entity: GalaxyTileEntityMetadata): entity is GalaxyTileEllipsoidRecord {
  return 'semiAxes' in entity && Array.isArray(entity.semiAxes) && 'quaternion' in entity && Array.isArray(entity.quaternion);
}

function isMeshBlock(entity: GalaxyTileEntityMetadata): entity is GalaxyTileMeshBlock<Uint16Array | Uint32Array> {
  return 'positions' in entity && entity.positions instanceof Float32Array;
}

function computeMeshAabb(positions: Float32Array): GalaxySpatialAabb {
  let minX = positions[0] ?? 0, minY = positions[1] ?? 0, minZ = positions[2] ?? 0;
  let maxX = minX, maxY = minY, maxZ = minZ;
  for (let i = MESH_AXIS_COMPONENTS; i + 2 < positions.length; i += MESH_AXIS_COMPONENTS) {
    const x = positions[i] ?? 0, y = positions[i + 1] ?? 0, z = positions[i + 2] ?? 0;
    if (x < minX) minX = x; else if (x > maxX) maxX = x;
    if (y < minY) minY = y; else if (y > maxY) maxY = y;
    if (z < minZ) minZ = z; else if (z > maxZ) maxZ = z;
  }
  return [minX, minY, minZ, maxX, maxY, maxZ];
}

/** Converts GTIL v2 tile entities, ellipsoids, meshes, or point metadata into spatial-hash index items (pc). */
export function buildSpatialIndexItemsFromTileEntities(
  entities: readonly GalaxyTileEntityMetadata[],
): GalaxySpatialIndexItem[] {
  const items: GalaxySpatialIndexItem[] = [];
  for (let i = 0; i < entities.length; i++) {
    const entity = entities[i];
    if (!entity) continue;
    const isLandmark = entity.isLandmark;
    const bulkCap = entity.kindCode === GalaxyHullKindCode.StellarCluster ? MAX_BULK_CLUSTER_RADIUS_PC : MAX_RENDERABLE_ELLIPSOID_SEMI_AXIS_PC;
    const metaRadiusPc = Number.isFinite(entity.characteristicRadiusPc) && entity.characteristicRadiusPc > 0 ? entity.characteristicRadiusPc : 0;
    const base = {
      entityId: entity.entityId,
      name: entity.name,
      kindCode: entity.kindCode,
      reticleType: entity.reticleType,
      confidenceCode: entity.confidenceCode,
      center: entity.center,
      isLandmark,
    };

    if (isEllipsoidRecord(entity)) {
      const sx = sanitizeSemiAxisPc(entity.semiAxes[0]), sy = sanitizeSemiAxisPc(entity.semiAxes[1]), sz = sanitizeSemiAxisPc(entity.semiAxes[2]);
      const axes: readonly [number, number, number] = isLandmark ? [sx, sy, sz] : [Math.min(sx, bulkCap), Math.min(sy, bulkCap), Math.min(sz, bulkCap)];
      const rawRadius = metaRadiusPc > 0 ? metaRadiusPc : Math.max(axes[0], axes[1], axes[2]);
      items.push({ ...base, characteristicRadius: isLandmark ? rawRadius : Math.min(rawRadius, bulkCap), aabb: computeOrientedEllipsoidAabb(entity.center, axes, entity.quaternion), ellipsoid: { semiAxes: axes, quaternion: entity.quaternion } });
    } else if (isMeshBlock(entity) && entity.positions.length >= MESH_AXIS_COMPONENTS) {
      let aabb = computeMeshAabb(entity.positions);
      const halfDiag = HALF_EXTENT_SCALE * Math.hypot(aabb[3] - aabb[0], aabb[4] - aabb[1], aabb[5] - aabb[2]);
      const rawRadius = metaRadiusPc > 0 ? metaRadiusPc : halfDiag;
      const isBulkCluster = !isLandmark && entity.kindCode === GalaxyHullKindCode.StellarCluster;
      if (isBulkCluster) {
        const [cx, cy, cz] = entity.center;
        aabb = [Math.max(aabb[0], cx - bulkCap), Math.max(aabb[1], cy - bulkCap), Math.max(aabb[2], cz - bulkCap), Math.min(aabb[3], cx + bulkCap), Math.min(aabb[4], cy + bulkCap), Math.min(aabb[5], cz + bulkCap)];
      }
      items.push({ ...base, characteristicRadius: isBulkCluster ? Math.min(rawRadius, bulkCap) : rawRadius, aabb, meshPositions: entity.positions, ...(entity.indices instanceof Uint16Array ? { meshIndices: entity.indices } : {}) });
    } else {
      const [cx, cy, cz] = entity.center;
      const radius = isLandmark ? metaRadiusPc : Math.min(metaRadiusPc, bulkCap);
      items.push({ ...base, characteristicRadius: radius, aabb: [cx - radius, cy - radius, cz - radius, cx + radius, cy + radius, cz + radius] });
    }
  }
  return items;
}

function packCellKey(ix: number, iy: number, iz: number): number | null {
  if (ix < CELL_KEY_MIN || ix > CELL_KEY_MAX || iy < CELL_KEY_MIN || iy > CELL_KEY_MAX || iz < CELL_KEY_MIN || iz > CELL_KEY_MAX) return null;
  return ((ix + CELL_KEY_BIAS) * CELL_KEY_STRIDE + (iy + CELL_KEY_BIAS)) * CELL_KEY_STRIDE + (iz + CELL_KEY_BIAS);
}

/** Uniform 3D spatial-hash grid in parsecs supporting zero-allocation spherical queries. */
export class GalaxySpatialHashGrid {
  readonly items: readonly GalaxySpatialIndexItem[];
  readonly cellSize: number;
  private readonly buckets = new Map<number, number[]>();
  private overflowBuckets: Map<string, number[]> | null = null;
  private readonly indexById = new Map<string, number>();
  private readonly seenStampByIndex: Uint32Array;
  private queryGeneration = 0;

  constructor(items: readonly GalaxySpatialIndexItem[], cellSize = DEFAULT_GALAXY_HASH_CELL_SIZE_PC) {
    this.items = items;
    this.cellSize = Number.isFinite(cellSize) && cellSize > 0 ? cellSize : DEFAULT_GALAXY_HASH_CELL_SIZE_PC;
    this.seenStampByIndex = new Uint32Array(items.length);
    const invCell = 1 / this.cellSize;
    for (let i = 0; i < items.length; i++) {
      const item = items[i];
      if (!item) continue;
      if (!this.indexById.has(item.entityId)) this.indexById.set(item.entityId, i);
      const a = item.aabb;
      const minX = Math.floor(a[0] * invCell), minY = Math.floor(a[1] * invCell), minZ = Math.floor(a[2] * invCell);
      const maxX = Math.floor(a[3] * invCell), maxY = Math.floor(a[4] * invCell), maxZ = Math.floor(a[5] * invCell);
      for (let ix = minX; ix <= maxX; ix++) for (let iy = minY; iy <= maxY; iy++) for (let iz = minZ; iz <= maxZ; iz++) this.insertIntoCell(ix, iy, iz, i);
    }
  }

  get itemCount(): number { return this.items.length; }
  get cellCount(): number { return this.buckets.size + (this.overflowBuckets?.size ?? 0); }
  getItemIndexById(entityId: string): number | undefined { return this.indexById.get(entityId); }

  private insertIntoCell(ix: number, iy: number, iz: number, itemIndex: number): void {
    const packed = packCellKey(ix, iy, iz);
    if (packed !== null) {
      let bucket = this.buckets.get(packed);
      if (!bucket) { bucket = []; this.buckets.set(packed, bucket); }
      bucket.push(itemIndex);
      return;
    }
    if (!this.overflowBuckets) this.overflowBuckets = new Map<string, number[]>();
    const strKey = `${ix},${iy},${iz}`;
    let bucket = this.overflowBuckets.get(strKey);
    if (!bucket) { bucket = []; this.overflowBuckets.set(strKey, bucket); }
    bucket.push(itemIndex);
  }

  private collectSphereHits(cx: number, cy: number, cz: number, radiusPc: number, mode: 'exact' | 'center' | 'aabb', outIndices: number[]): number {
    if (!Number.isFinite(cx) || !Number.isFinite(cy) || !Number.isFinite(cz) || !Number.isFinite(radiusPc) || radiusPc < 0) {
      outIndices.length = 0; return 0;
    }
    if (this.queryGeneration === MAX_UINT32) { this.seenStampByIndex.fill(0); this.queryGeneration = 1; } else { this.queryGeneration += 1; }
    const stamp = this.queryGeneration, invCell = 1 / this.cellSize, radiusSq = radiusPc * radiusPc;
    const minX = Math.floor((cx - radiusPc) * invCell), maxX = Math.floor((cx + radiusPc) * invCell);
    const minY = Math.floor((cy - radiusPc) * invCell), maxY = Math.floor((cy + radiusPc) * invCell);
    const minZ = Math.floor((cz - radiusPc) * invCell), maxZ = Math.floor((cz + radiusPc) * invCell);
    let count = 0;
    for (let ix = minX; ix <= maxX; ix++) for (let iy = minY; iy <= maxY; iy++) for (let iz = minZ; iz <= maxZ; iz++) {
      const packed = packCellKey(ix, iy, iz);
      const bucket = packed !== null ? this.buckets.get(packed) : this.overflowBuckets?.get(`${ix},${iy},${iz}`);
      if (!bucket) continue;
      for (let b = 0; b < bucket.length; b++) {
        const idx = bucket[b];
        if (idx === undefined || this.seenStampByIndex[idx] === stamp) continue;
        this.seenStampByIndex[idx] = stamp;
        const item = this.items[idx];
        if (!item) continue;
        if (mode === 'center') {
          const dx = item.center[0] - cx, dy = item.center[1] - cy, dz = item.center[2] - cz;
          if (dx * dx + dy * dy + dz * dz > radiusSq) continue;
        } else if (!intersectsSphereAabb(cx, cy, cz, radiusSq, item.aabb)) continue;
        else if (mode === 'exact' && item.ellipsoid && !intersectsSphereOrientedEllipsoid(cx, cy, cz, radiusPc, item.center, item.ellipsoid)) continue;
        outIndices[count] = idx; count += 1;
      }
    }
    outIndices.length = count;
    return count;
  }

  /** Visits overlapping cells and writes deduplicated exact-intersection item indices into `outIndices`. */
  querySphere(focusX: number, focusY: number, focusZ: number, apertureRadiusPc: number, outIndices: number[]): number {
    return this.collectSphereHits(focusX, focusY, focusZ, apertureRadiusPc, 'exact', outIndices);
  }

  /** Visits overlapping cells and writes deduplicated broadphase AABB-overlapping item indices into `outIndices`. */
  queryAabbOverlappingSphereIndices(center: readonly [number, number, number], radiusPc: number, outIndices: number[]): number {
    return this.collectSphereHits(center[0], center[1], center[2], radiusPc, 'aabb', outIndices);
  }

  /** Visits overlapping cells and writes deduplicated center-in-sphere item indices into `outIndices`. */
  queryCenterIndicesInSphere(center: readonly [number, number, number], radiusPc: number, outIndices: number[]): number {
    return this.collectSphereHits(center[0], center[1], center[2], radiusPc, 'center', outIndices);
  }

  /** Visits overlapping cells and returns deduplicated items whose `center` lies within `radiusPc`. */
  queryCentersInSphere(center: readonly [number, number, number], radiusPc: number): GalaxySpatialIndexItem[] {
    const indices: number[] = [];
    const count = this.queryCenterIndicesInSphere(center, radiusPc, indices);
    const hits: GalaxySpatialIndexItem[] = [];
    for (let i = 0; i < count; i++) {
      const item = this.items[indices[i] ?? -1];
      if (item) hits.push(item);
    }
    return hits;
  }
}
