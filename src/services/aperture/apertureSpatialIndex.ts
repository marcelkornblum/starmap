import { toUrlSlug } from '../../utils/datasetLayerSlugs';
import { UniformSpatialHashGrid, type SpatialHashItemAccessors } from '../../utils/spatialHash';
import type {
  ApertureCandidate,
  ApertureCandidateSource,
  ApertureCandidateSpatialIndex,
} from './apertureTypes';

const DEFAULT_CELL_SIZE = 2.0;

const CANDIDATE_ACCESSORS: SpatialHashItemAccessors<ApertureCandidate> = {
  getId: (item) => item.id,
  getName: (item) => item.name,
  getAabb: (item) => item.aabb,
};

/** Unit-agnostic uniform 3D spatial hash index supporting zero-allocation spherical queries. */
export class ApertureSpatialIndex implements ApertureCandidateSpatialIndex {
  private readonly grid: UniformSpatialHashGrid<ApertureCandidate>;

  constructor(items: readonly ApertureCandidate[], cellSize = DEFAULT_CELL_SIZE) {
    this.grid = new UniformSpatialHashGrid(items, CANDIDATE_ACCESSORS, cellSize);
  }

  get items(): readonly ApertureCandidate[] {
    return this.grid.items;
  }

  get cellSize(): number {
    return this.grid.cellSize;
  }

  get itemCount(): number {
    return this.grid.itemCount;
  }

  get cellCount(): number {
    return this.grid.cellCount;
  }

  getItemIndexById(entityId: string): number | undefined {
    return this.grid.getItemIndexById(entityId);
  }

  getItemIndexByIdOrSlug(idOrSlug: string): number | undefined {
    return this.grid.getItemIndexByIdOrSlug(idOrSlug);
  }

  resolveByIdOrSlug(idOrSlug: string): ApertureCandidate | undefined {
    return this.grid.resolveByIdOrSlug(idOrSlug);
  }

  queryAabbOverlappingSphereIndices(
    center: readonly [number, number, number],
    radius: number,
    outIndices: number[],
  ): number {
    return this.grid.queryAabbOverlappingSphereIndices(center, radius, outIndices);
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
