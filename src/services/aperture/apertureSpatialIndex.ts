import { toUrlSlug } from '../../utils/datasetLayerSlugs';
import { intersectsSphereAabb } from './apertureGeometry';
import type {
  ApertureCandidate,
  ApertureCandidateSource,
  ApertureCandidateSpatialIndex,
} from './apertureTypes';

const DEFAULT_CELL_SIZE = 2.0;
const MAX_UINT32 = 0xffffffff;
const CELL_KEY_BIAS = 65_536;
const CELL_KEY_STRIDE = 131_072;
const CELL_KEY_MIN = -65_536;
const CELL_KEY_MAX = 65_535;

function packCellKey(ix: number, iy: number, iz: number): number | null {
  if (
    ix < CELL_KEY_MIN || ix > CELL_KEY_MAX ||
    iy < CELL_KEY_MIN || iy > CELL_KEY_MAX ||
    iz < CELL_KEY_MIN || iz > CELL_KEY_MAX
  ) {
    return null;
  }
  return ((ix + CELL_KEY_BIAS) * CELL_KEY_STRIDE + (iy + CELL_KEY_BIAS)) * CELL_KEY_STRIDE + (iz + CELL_KEY_BIAS);
}

/** Unit-agnostic uniform 3D spatial hash index supporting zero-allocation spherical queries. */
export class ApertureSpatialIndex implements ApertureCandidateSpatialIndex {
  readonly items: readonly ApertureCandidate[];
  readonly cellSize: number;
  private readonly buckets = new Map<number, number[]>();
  private overflowBuckets: Map<string, number[]> | null = null;
  private readonly indexById = new Map<string, number>();
  private slugMap: Map<string, ApertureCandidate> | null = null;
  private readonly seenStampByIndex: Uint32Array;
  private queryGeneration = 0;

  constructor(items: readonly ApertureCandidate[], cellSize = DEFAULT_CELL_SIZE) {
    this.items = items;
    this.cellSize = Number.isFinite(cellSize) && cellSize > 0 ? cellSize : DEFAULT_CELL_SIZE;
    this.seenStampByIndex = new Uint32Array(items.length);
    const invCell = 1 / this.cellSize;
    for (let i = 0; i < items.length; i++) {
      const item = items[i];
      if (!item) continue;
      if (!this.indexById.has(item.id)) {
        this.indexById.set(item.id, i);
      }
      const a = item.aabb;
      const minX = Math.floor(a[0] * invCell), minY = Math.floor(a[1] * invCell), minZ = Math.floor(a[2] * invCell);
      const maxX = Math.floor(a[3] * invCell), maxY = Math.floor(a[4] * invCell), maxZ = Math.floor(a[5] * invCell);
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

  getItemIndexById(entityId: string): number | undefined {
    return this.indexById.get(entityId);
  }

  resolveByIdOrSlug(idOrSlug: string): ApertureCandidate | undefined {
    const directIdx = this.indexById.get(idOrSlug);
    if (directIdx !== undefined) return this.items[directIdx];
    const targetSlug = toUrlSlug(idOrSlug);
    if (!targetSlug) return undefined;
    if (!this.slugMap) {
      const map = new Map<string, ApertureCandidate>();
      for (let i = 0; i < this.items.length; i++) {
        const item = this.items[i];
        if (!item) continue;
        const idSlug = toUrlSlug(item.id);
        if (idSlug && !map.has(idSlug)) map.set(idSlug, item);
        const nameSlug = toUrlSlug(item.name);
        if (nameSlug && !map.has(nameSlug)) map.set(nameSlug, item);
      }
      this.slugMap = map;
    }
    return this.slugMap.get(targetSlug);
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
    if (!Number.isFinite(cx) || !Number.isFinite(cy) || !Number.isFinite(cz) || !Number.isFinite(radius) || radius < 0) {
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
    const minX = Math.floor((cx - radius) * invCell), maxX = Math.floor((cx + radius) * invCell);
    const minY = Math.floor((cy - radius) * invCell), maxY = Math.floor((cy + radius) * invCell);
    const minZ = Math.floor((cz - radius) * invCell), maxZ = Math.floor((cz + radius) * invCell);
    let count = 0;
    for (let ix = minX; ix <= maxX; ix++) {
      for (let iy = minY; iy <= maxY; iy++) {
        for (let iz = minZ; iz <= maxZ; iz++) {
          const packed = packCellKey(ix, iy, iz);
          const bucket = packed !== null ? this.buckets.get(packed) : this.overflowBuckets?.get(`${ix},${iy},${iz}`);
          if (!bucket) continue;
          for (let b = 0; b < bucket.length; b++) {
            const idx = bucket[b];
            if (idx === undefined || this.seenStampByIndex[idx] === stamp) continue;
            this.seenStampByIndex[idx] = stamp;
            const item = this.items[idx];
            if (!item || !intersectsSphereAabb(cx, cy, cz, radiusSq, item.aabb)) continue;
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

/** Type guard distinguishing an indexed spatial hash from a flat candidate array. */
export function isApertureSpatialIndex(
  source: ApertureCandidateSource,
): source is ApertureCandidateSpatialIndex {
  return !Array.isArray(source);
}

/** Resolves a candidate array from either an `ApertureCandidateSpatialIndex` or a flat array. */
export function getCandidateItems(source: ApertureCandidateSource): readonly ApertureCandidate[] {
  return isApertureSpatialIndex(source) ? source.items : source;
}

/** Resolves a candidate by exact ID or URL slug from either an index or flat array. */
export function resolveCandidateFromSource(
  source: ApertureCandidateSource,
  idOrSlug: string,
): ApertureCandidate | undefined {
  if (!idOrSlug) return undefined;
  if (isApertureSpatialIndex(source)) {
    return source.resolveByIdOrSlug(idOrSlug);
  }
  const direct = source.find((item) => item.id === idOrSlug);
  if (direct) return direct;
  const targetSlug = toUrlSlug(idOrSlug);
  if (!targetSlug) return undefined;
  return source.find(
    (item) => toUrlSlug(item.id) === targetSlug || toUrlSlug(item.name) === targetSlug,
  );
}
