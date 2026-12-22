import type { GalaxyTileLod } from '../../types/galaxyShards';
import type {
  GalaxyTileEntityMetadata,
  GalaxyTilePayload,
} from '../../utils/galaxyTileCodec';
import {
  DEFAULT_GALAXY_HASH_CELL_SIZE_PC,
  GalaxySpatialHashGrid,
  buildSpatialIndexItemsFromTileEntities,
} from './galaxySpatialHash';
import {
  EMPTY_COLLECTED_LOD,
  MIN_LOD0_ELLIPSOID_SEMI_AXIS_PC,
  MIN_LOD1_ELLIPSOID_SEMI_AXIS_PC,
  collectLodEntities,
  mergeCollectedLodEntities,
  type ActiveTileEntityContext,
  type ActiveTileEntityPredicate,
  type CollectedLodEntities,
} from './galaxyTileBatchCollection';
import {
  packLodBatches,
  type GalaxyEllipsoidInstanceBatch,
  type GalaxyMergedMeshChunk,
} from './galaxyTileMeshPacker';

export const MAX_GALAXY_HULL_DRAW_CALLS = 24;
export { MIN_LOD0_ELLIPSOID_SEMI_AXIS_PC, MIN_LOD1_ELLIPSOID_SEMI_AXIS_PC };
export type { ActiveTileEntityContext, ActiveTileEntityPredicate };
const MIN_LOD1_BULK_ELLIPSOID_AXIS_PC = 25;
const LOD_LEVELS: readonly GalaxyTileLod[] = [0, 1, 2];

/** Default `/galaxy` active-entity gating preserving landmarks and LOD-backed sub-scale entities. */
export function isGalaxyActiveTileEntity(ctx: ActiveTileEntityContext): boolean {
  if (ctx.geometryKind === 'mesh') return true;
  return (
    ctx.lod !== 0 ||
    ctx.maxAxisPc >= MIN_LOD0_ELLIPSOID_SEMI_AXIS_PC ||
    ctx.entity.isLandmark ||
    (ctx.maxAxisPc < MIN_LOD1_BULK_ELLIPSOID_AXIS_PC ? ctx.hasLod2Tiles : ctx.hasLod1Tiles)
  );
}

export interface GalaxyLodHullBucket {
  readonly lod: GalaxyTileLod;
  readonly revision: number;
  readonly drawCalls: number;
  readonly meshChunks: readonly GalaxyMergedMeshChunk[];
  readonly ellipsoidBatches: readonly GalaxyEllipsoidInstanceBatch[];
  readonly activeEntities: readonly GalaxyTileEntityMetadata[];
  readonly ownedMeshIds: readonly string[];
  readonly ownedEllipsoidIds: readonly string[];
}

export interface GalaxyHullBatchSnapshot {
  readonly revision: number;
  readonly totalDrawCalls: number;
  readonly lodBuckets: readonly [GalaxyLodHullBucket, GalaxyLodHullBucket, GalaxyLodHullBucket];
  readonly dirtyLods: readonly GalaxyTileLod[];
  readonly meshChunks: readonly GalaxyMergedMeshChunk[];
  readonly ellipsoidBatches: readonly GalaxyEllipsoidInstanceBatch[];
  readonly activeEntities: readonly GalaxyTileEntityMetadata[];
  readonly spatialGrid: GalaxySpatialHashGrid;
}

export interface GalaxyHullBatchBuildOptions {
  readonly previousSnapshot?: GalaxyHullBatchSnapshot;
  readonly dirtyLods?: ReadonlySet<GalaxyTileLod>;
  readonly maxDrawCalls?: number;
  readonly spatialHashCellSizePc?: number;
  readonly includeActiveEntity?: ActiveTileEntityPredicate;
}

const EMPTY_SPATIAL_GRID = new GalaxySpatialHashGrid([], DEFAULT_GALAXY_HASH_CELL_SIZE_PC);

function createEmptyLodBucket(lod: GalaxyTileLod, revision = 0): GalaxyLodHullBucket {
  return { lod, revision, drawCalls: 0, meshChunks: [], ellipsoidBatches: [], activeEntities: [], ownedMeshIds: [], ownedEllipsoidIds: [] };
}

export const EMPTY_GALAXY_BATCH_SNAPSHOT: GalaxyHullBatchSnapshot = {
  revision: 0,
  totalDrawCalls: 0,
  lodBuckets: [createEmptyLodBucket(0), createEmptyLodBucket(1), createEmptyLodBucket(2)],
  dirtyLods: [],
  meshChunks: [],
  ellipsoidBatches: [],
  activeEntities: [],
  spatialGrid: EMPTY_SPATIAL_GRID,
};

function stringArraysEqual(a: readonly string[], b: readonly string[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}

function entityMetadataIdsEqual(a: readonly GalaxyTileEntityMetadata[], b: readonly GalaxyTileEntityMetadata[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i]?.entityId !== b[i]?.entityId) return false;
  return true;
}

function buildSingleLodBucket(
  lod: GalaxyTileLod,
  collected: CollectedLodEntities,
  revision: number,
  prevBucket: GalaxyLodHullBucket | undefined,
  forceDirty: boolean,
  perLodMaxDrawCalls: number,
): { readonly bucket: GalaxyLodHullBucket; readonly rebuilt: boolean } {
  const { cloudMeshes, cavityMeshes, cloudEllipsoids, cavityEllipsoids, activeEntities, ownedMeshIds, ownedEllipsoidIds } = collected;
  if (
    prevBucket && !forceDirty &&
    stringArraysEqual(ownedMeshIds, prevBucket.ownedMeshIds) &&
    stringArraysEqual(ownedEllipsoidIds, prevBucket.ownedEllipsoidIds)
  ) {
    if (entityMetadataIdsEqual(activeEntities, prevBucket.activeEntities)) return { bucket: prevBucket, rebuilt: false };
    return { bucket: { ...prevBucket, activeEntities }, rebuilt: false };
  }
  if (ownedMeshIds.length === 0 && ownedEllipsoidIds.length === 0) {
    return { bucket: { ...createEmptyLodBucket(lod, revision), activeEntities }, rebuilt: true };
  }
  const packed = packLodBatches(cloudMeshes, cavityMeshes, cloudEllipsoids, cavityEllipsoids, perLodMaxDrawCalls);
  return {
    bucket: {
      lod,
      revision,
      drawCalls: packed.meshChunks.length + packed.ellipsoidBatches.length,
      meshChunks: packed.meshChunks,
      ellipsoidBatches: packed.ellipsoidBatches,
      activeEntities,
      ownedMeshIds,
      ownedEllipsoidIds,
    },
    rebuilt: true,
  };
}

/**
 * Partitions resident tiles into per-LOD buckets with cross-LOD entity deduplication
 * (`LOD 0 -> LOD 1 -> LOD 2`), draw-call-capped packing, and a pc spatial hash grid.
 */
export function buildHullBatchSnapshot(
  residentTiles: ReadonlyMap<string, GalaxyTilePayload>,
  revision: number,
  options?: GalaxyHullBatchBuildOptions,
): GalaxyHullBatchSnapshot {
  const maxDrawCalls = options?.maxDrawCalls ?? MAX_GALAXY_HULL_DRAW_CALLS;
  const cellSizePc = options?.spatialHashCellSizePc ?? DEFAULT_GALAXY_HASH_CELL_SIZE_PC;
  const includeActiveEntity = options?.includeActiveEntity ?? isGalaxyActiveTileEntity;
  const prevSnapshot = options?.previousSnapshot;
  if (residentTiles.size === 0 && !prevSnapshot) {
    return {
      ...EMPTY_GALAXY_BATCH_SNAPSHOT,
      revision,
      lodBuckets: [createEmptyLodBucket(0, revision), createEmptyLodBucket(1, revision), createEmptyLodBucket(2, revision)],
      dirtyLods: [0, 1, 2],
      spatialGrid: cellSizePc === DEFAULT_GALAXY_HASH_CELL_SIZE_PC ? EMPTY_SPATIAL_GRID : new GalaxySpatialHashGrid([], cellSizePc),
    };
  }

  const sortedTileIds = Array.from(residentTiles.keys()).sort();
  const tilesByLod: [GalaxyTilePayload[], GalaxyTilePayload[], GalaxyTilePayload[]] = [[], [], []];
  for (let i = 0; i < sortedTileIds.length; i++) {
    const id = sortedTileIds[i];
    const payload = id ? residentTiles.get(id) : undefined;
    if (payload) tilesByLod[payload.lod].push(payload);
  }

  const seenMeshes = new Set<string>();
  const seenEllipsoids = new Set<string>();
  const hasLod1Tiles = tilesByLod[1].length > 0;
  const hasLod2Tiles = tilesByLod[2].length > 0;
  const collectedByLod: [CollectedLodEntities, CollectedLodEntities, CollectedLodEntities] = [
    collectLodEntities(0, tilesByLod[0], seenMeshes, seenEllipsoids, hasLod1Tiles, hasLod2Tiles, includeActiveEntity),
    collectLodEntities(1, tilesByLod[1], seenMeshes, seenEllipsoids, hasLod1Tiles, hasLod2Tiles, includeActiveEntity),
    collectLodEntities(2, tilesByLod[2], seenMeshes, seenEllipsoids, hasLod1Tiles, hasLod2Tiles, includeActiveEntity),
  ];

  const useSingleBucket = maxDrawCalls < 12;
  const perLodCap = useSingleBucket ? maxDrawCalls : Math.floor(maxDrawCalls / 3);
  const effectiveCollected: readonly [CollectedLodEntities, CollectedLodEntities, CollectedLodEntities] =
    useSingleBucket
      ? [mergeCollectedLodEntities(collectedByLod), EMPTY_COLLECTED_LOD, EMPTY_COLLECTED_LOD]
      : collectedByLod;
  const lodBuckets: [GalaxyLodHullBucket, GalaxyLodHullBucket, GalaxyLodHullBucket] = [
    createEmptyLodBucket(0, revision), createEmptyLodBucket(1, revision), createEmptyLodBucket(2, revision),
  ];
  const dirtyLods: GalaxyTileLod[] = [];

  for (const lod of LOD_LEVELS) {
    const forceDirty =
      !prevSnapshot ||
      (useSingleBucket
        ? lod === 0 && Boolean(options?.dirtyLods && options.dirtyLods.size > 0)
        : Boolean(options?.dirtyLods?.has(lod)));
    const res = buildSingleLodBucket(
      lod,
      effectiveCollected[lod],
      revision,
      prevSnapshot?.lodBuckets[lod],
      forceDirty,
      perLodCap,
    );
    lodBuckets[lod] = res.bucket;
    if (res.rebuilt) dirtyLods.push(lod);
  }

  let totalDrawCalls = lodBuckets[0].drawCalls + lodBuckets[1].drawCalls + lodBuckets[2].drawCalls;
  const activeEntities: GalaxyTileEntityMetadata[] = [];
  const seenEntityIds = new Set<string>();
  for (const b of lodBuckets) {
    for (let j = 0; j < b.activeEntities.length; j++) {
      const entity = b.activeEntities[j];
      if (!entity || seenEntityIds.has(entity.entityId)) continue;
      seenEntityIds.add(entity.entityId);
      activeEntities.push(entity);
    }
  }

  if (totalDrawCalls > maxDrawCalls) {
    const merged = mergeCollectedLodEntities(collectedByLod);
    const packed = packLodBatches(
      merged.cloudMeshes,
      merged.cavityMeshes,
      merged.cloudEllipsoids,
      merged.cavityEllipsoids,
      maxDrawCalls,
    );
    lodBuckets[0] = {
      lod: 0, revision, drawCalls: packed.meshChunks.length + packed.ellipsoidBatches.length,
      meshChunks: packed.meshChunks, ellipsoidBatches: packed.ellipsoidBatches, activeEntities,
      ownedMeshIds: merged.ownedMeshIds, ownedEllipsoidIds: merged.ownedEllipsoidIds,
    };
    lodBuckets[1] = createEmptyLodBucket(1, revision);
    lodBuckets[2] = createEmptyLodBucket(2, revision);
    dirtyLods.length = 0;
    dirtyLods.push(0, 1, 2);
    totalDrawCalls = lodBuckets[0].drawCalls;
  }

  const meshChunks: GalaxyMergedMeshChunk[] = [];
  const ellipsoidBatches: GalaxyEllipsoidInstanceBatch[] = [];
  for (const b of lodBuckets) { meshChunks.push(...b.meshChunks); ellipsoidBatches.push(...b.ellipsoidBatches); }

  if (totalDrawCalls > maxDrawCalls) {
    throw new Error(`Galaxy hull draw call cap exceeded: ${totalDrawCalls} > ${maxDrawCalls}`);
  }
  const spatialGrid = new GalaxySpatialHashGrid(buildSpatialIndexItemsFromTileEntities(activeEntities), cellSizePc);
  return { revision, totalDrawCalls, lodBuckets, dirtyLods, meshChunks, ellipsoidBatches, activeEntities, spatialGrid };
}
