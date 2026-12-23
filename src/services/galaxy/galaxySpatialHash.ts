import { MAX_RENDERABLE_ELLIPSOID_SEMI_AXIS_PC, type StructureSymbolType } from '../../types/galaxyShards';
import { GalaxyHullKindCode, type GalaxyTileEllipsoidRecord, type GalaxyTileEntityMetadata, type GalaxyTileMeshBlock } from '../../utils/galaxyTileCodec';
import {
  UniformSpatialHashGrid,
  computeOrientedEllipsoidAabb,
  sanitizeSemiAxis,
  type SpatialAabb,
  type SpatialHashItemAccessors,
} from '../../utils/spatialHash';

export const DEFAULT_GALAXY_HASH_CELL_SIZE_PC = 2_000;
export const MAX_BULK_CLUSTER_RADIUS_PC = 50;

const MIN_ELLIPSOID_SEMI_AXIS_PC = 0.1;
const MESH_AXIS_COMPONENTS = 3;
const HALF_EXTENT_SCALE = 0.5;

/** 3D axis-aligned bounding box in parsecs `[minX, minY, minZ, maxX, maxY, maxZ]`. */
export type GalaxySpatialAabb = SpatialAabb;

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

const GALAXY_INDEX_ACCESSORS: SpatialHashItemAccessors<GalaxySpatialIndexItem> = {
  getId: (item) => item.entityId,
  getName: (item) => item.name,
  getAabb: (item) => item.aabb,
};

function isEllipsoidRecord(entity: GalaxyTileEntityMetadata): entity is GalaxyTileEllipsoidRecord {
  return 'semiAxes' in entity && Array.isArray(entity.semiAxes) && 'quaternion' in entity && Array.isArray(entity.quaternion);
}

function isMeshBlock(entity: GalaxyTileEntityMetadata): entity is GalaxyTileMeshBlock<Uint16Array | Uint32Array> {
  return 'positions' in entity && entity.positions instanceof Float32Array;
}

function computeMeshAabb(positions: Float32Array): GalaxySpatialAabb {
  let minX = positions[0] ?? 0;
  let minY = positions[1] ?? 0;
  let minZ = positions[2] ?? 0;
  let maxX = minX;
  let maxY = minY;
  let maxZ = minZ;
  for (let i = MESH_AXIS_COMPONENTS; i + 2 < positions.length; i += MESH_AXIS_COMPONENTS) {
    const x = positions[i] ?? 0;
    const y = positions[i + 1] ?? 0;
    const z = positions[i + 2] ?? 0;
    if (x < minX) minX = x; else if (x > maxX) maxX = x;
    if (y < minY) minY = y; else if (y > maxY) maxY = y;
    if (z < minZ) minZ = z; else if (z > maxZ) maxZ = z;
  }
  return [minX, minY, minZ, maxX, maxY, maxZ];
}

/** Converts GTIL v3 tile entities, ellipsoids, meshes, or point metadata into spatial-hash index items (pc). */
export function buildSpatialIndexItemsFromTileEntities(
  entities: readonly GalaxyTileEntityMetadata[],
): GalaxySpatialIndexItem[] {
  const items: GalaxySpatialIndexItem[] = [];
  for (let i = 0; i < entities.length; i++) {
    const entity = entities[i];
    if (!entity) continue;
    const isLandmark = entity.isLandmark;
    const bulkCap =
      entity.kindCode === GalaxyHullKindCode.StellarCluster
        ? MAX_BULK_CLUSTER_RADIUS_PC
        : MAX_RENDERABLE_ELLIPSOID_SEMI_AXIS_PC;
    const metaRadiusPc =
      Number.isFinite(entity.characteristicRadiusPc) && entity.characteristicRadiusPc > 0
        ? entity.characteristicRadiusPc
        : 0;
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
      const sx = sanitizeSemiAxis(entity.semiAxes[0], MIN_ELLIPSOID_SEMI_AXIS_PC);
      const sy = sanitizeSemiAxis(entity.semiAxes[1], MIN_ELLIPSOID_SEMI_AXIS_PC);
      const sz = sanitizeSemiAxis(entity.semiAxes[2], MIN_ELLIPSOID_SEMI_AXIS_PC);
      const axes: readonly [number, number, number] = isLandmark
        ? [sx, sy, sz]
        : [Math.min(sx, bulkCap), Math.min(sy, bulkCap), Math.min(sz, bulkCap)];
      const rawRadius = metaRadiusPc > 0 ? metaRadiusPc : Math.max(axes[0], axes[1], axes[2]);
      items.push({
        ...base,
        characteristicRadius: isLandmark ? rawRadius : Math.min(rawRadius, bulkCap),
        aabb: computeOrientedEllipsoidAabb(
          entity.center,
          axes,
          entity.quaternion,
          MIN_ELLIPSOID_SEMI_AXIS_PC,
        ),
        ellipsoid: { semiAxes: axes, quaternion: entity.quaternion },
      });
    } else if (isMeshBlock(entity) && entity.positions.length >= MESH_AXIS_COMPONENTS) {
      let aabb = computeMeshAabb(entity.positions);
      const halfDiag = HALF_EXTENT_SCALE * Math.hypot(aabb[3] - aabb[0], aabb[4] - aabb[1], aabb[5] - aabb[2]);
      const rawRadius = metaRadiusPc > 0 ? metaRadiusPc : halfDiag;
      const isBulkCluster = !isLandmark && entity.kindCode === GalaxyHullKindCode.StellarCluster;
      if (isBulkCluster) {
        const [cx, cy, cz] = entity.center;
        aabb = [
          Math.max(aabb[0], cx - bulkCap), Math.max(aabb[1], cy - bulkCap), Math.max(aabb[2], cz - bulkCap),
          Math.min(aabb[3], cx + bulkCap), Math.min(aabb[4], cy + bulkCap), Math.min(aabb[5], cz + bulkCap),
        ];
      }
      items.push({
        ...base,
        characteristicRadius: isBulkCluster ? Math.min(rawRadius, bulkCap) : rawRadius,
        aabb,
        meshPositions: entity.positions,
        ...(entity.indices instanceof Uint16Array ? { meshIndices: entity.indices } : {}),
      });
    } else {
      const [cx, cy, cz] = entity.center;
      const radius = isLandmark ? metaRadiusPc : Math.min(metaRadiusPc, bulkCap);
      items.push({
        ...base,
        characteristicRadius: radius,
        aabb: [cx - radius, cy - radius, cz - radius, cx + radius, cy + radius, cz + radius],
      });
    }
  }
  return items;
}

/** Uniform 3D spatial-hash index in parsecs with eager O(1) ID and URL-slug lookup. */
export class GalaxySpatialHashGrid {
  private readonly grid: UniformSpatialHashGrid<GalaxySpatialIndexItem>;

  constructor(
    items: readonly GalaxySpatialIndexItem[],
    cellSize = DEFAULT_GALAXY_HASH_CELL_SIZE_PC,
  ) {
    this.grid = new UniformSpatialHashGrid(items, GALAXY_INDEX_ACCESSORS, cellSize);
  }

  get items(): readonly GalaxySpatialIndexItem[] {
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

  resolveByIdOrSlug(idOrSlug: string): GalaxySpatialIndexItem | undefined {
    return this.grid.resolveByIdOrSlug(idOrSlug);
  }
}
