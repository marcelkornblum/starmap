import type { GalaxyTileLod } from '../../types/galaxyShards';
import type {
  GalaxyTileEllipsoidRecord,
  GalaxyTileEntityMetadata,
  GalaxyTileMeshBlock,
  GalaxyTilePayload,
} from '../../utils/galaxyTileCodec';
import {
  DEFAULT_GALAXY_HASH_CELL_SIZE_PC,
  GalaxySpatialHashGrid,
  buildSpatialIndexItemsFromTileEntities,
} from './galaxySpatialHash';
import {
  classifyHullPatternMode,
  isRenderableVolumetricEllipsoid,
  packLodBatches,
  type GalaxyEllipsoidInstanceBatch,
  type GalaxyMergedMeshChunk,
} from './galaxyTileMeshPacker';

export const MAX_GALAXY_HULL_DRAW_CALLS = 24;
export const MIN_LOD0_ELLIPSOID_SEMI_AXIS_PC = 100;
export const MIN_LOD1_ELLIPSOID_SEMI_AXIS_PC = 20;
const MIN_LOD1_BULK_ELLIPSOID_AXIS_PC = 25;
const LOD_LEVELS: readonly GalaxyTileLod[] = [0, 1, 2];

export interface ActiveTileEntityContext {
  readonly lod: GalaxyTileLod;
  readonly geometryKind: 'mesh' | 'ellipsoid';
  readonly entity: GalaxyTileEntityMetadata;
  readonly isRenderEligible: boolean;
  readonly maxAxisPc: number;
  readonly hasLod1Tiles: boolean;
  readonly hasLod2Tiles: boolean;
}

export type ActiveTileEntityPredicate = (context: ActiveTileEntityContext) => boolean;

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

interface CollectedLodEntities {
  readonly cloudMeshes: GalaxyTileMeshBlock<Uint16Array>[];
  readonly cavityMeshes: GalaxyTileMeshBlock<Uint16Array>[];
  readonly cloudEllipsoids: GalaxyTileEllipsoidRecord[];
  readonly cavityEllipsoids: GalaxyTileEllipsoidRecord[];
  readonly activeEntities: GalaxyTileEntityMetadata[];
  readonly ownedMeshIds: string[];
  readonly ownedEllipsoidIds: string[];
}

function collectLodEntities(
  lod: GalaxyTileLod,
  tiles: readonly GalaxyTilePayload[],
  seenMeshes: Set<string>,
  seenEllipsoids: Set<string>,
  hasLod1Tiles: boolean,
  hasLod2Tiles: boolean,
  includeActiveEntity: ActiveTileEntityPredicate,
): CollectedLodEntities {
  const cloudMeshes: GalaxyTileMeshBlock<Uint16Array>[] = [];
  const cavityMeshes: GalaxyTileMeshBlock<Uint16Array>[] = [];
  const cloudEllipsoids: GalaxyTileEllipsoidRecord[] = [];
  const cavityEllipsoids: GalaxyTileEllipsoidRecord[] = [];
  const activeEntities: GalaxyTileEntityMetadata[] = [];
  const seenLodEntities = new Set<string>();
  const ownedMeshIds: string[] = [];
  const ownedEllipsoidIds: string[] = [];

  for (let t = 0; t < tiles.length; t++) {
    const payload = tiles[t];
    if (!payload) continue;
    for (let m = 0; m < payload.meshes.length; m++) {
      const mesh = payload.meshes[m];
      if (!mesh || seenMeshes.has(mesh.entityId)) continue;
      seenMeshes.add(mesh.entityId);
      const includeMesh = includeActiveEntity({
        lod,
        geometryKind: 'mesh',
        entity: mesh,
        isRenderEligible: mesh.isRenderEligible,
        maxAxisPc: mesh.characteristicRadiusPc,
        hasLod1Tiles,
        hasLod2Tiles,
      });
      if (includeMesh && !seenLodEntities.has(mesh.entityId)) {
        seenLodEntities.add(mesh.entityId);
        activeEntities.push(mesh);
      }
      if (!mesh.isRenderEligible) continue;
      ownedMeshIds.push(mesh.entityId);
      (classifyHullPatternMode(mesh.kindCode) === 'cavity-hatch' ? cavityMeshes : cloudMeshes).push(mesh);
    }
    for (let e = 0; e < payload.ellipsoids.length; e++) {
      const ell = payload.ellipsoids[e];
      if (!ell || seenEllipsoids.has(ell.entityId)) continue;
      const maxAxis = Math.max(ell.semiAxes[0], ell.semiAxes[1], ell.semiAxes[2]);
      const renderableEll = isRenderableVolumetricEllipsoid(ell);
      const includeActive = includeActiveEntity({
        lod,
        geometryKind: 'ellipsoid',
        entity: ell,
        isRenderEligible: renderableEll,
        maxAxisPc: maxAxis,
        hasLod1Tiles,
        hasLod2Tiles,
      });
      if (includeActive && !seenLodEntities.has(ell.entityId)) {
        seenLodEntities.add(ell.entityId);
        activeEntities.push(ell);
      }
      if (!renderableEll) { seenEllipsoids.add(ell.entityId); continue; }
      const minAxis = lod === 0 ? MIN_LOD0_ELLIPSOID_SEMI_AXIS_PC : lod === 1 ? MIN_LOD1_ELLIPSOID_SEMI_AXIS_PC : 0;
      if (minAxis > 0 && maxAxis < minAxis) continue;
      seenEllipsoids.add(ell.entityId);
      ownedEllipsoidIds.push(ell.entityId);
      (classifyHullPatternMode(ell.kindCode) === 'cavity-hatch' ? cavityEllipsoids : cloudEllipsoids).push(ell);
    }
  }
  return { cloudMeshes, cavityMeshes, cloudEllipsoids, cavityEllipsoids, activeEntities, ownedMeshIds, ownedEllipsoidIds };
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

  const perLodCap = maxDrawCalls >= 12 ? Math.floor(maxDrawCalls / 3) : maxDrawCalls;
  const lodBuckets: [GalaxyLodHullBucket, GalaxyLodHullBucket, GalaxyLodHullBucket] = [
    createEmptyLodBucket(0, revision), createEmptyLodBucket(1, revision), createEmptyLodBucket(2, revision),
  ];
  const dirtyLods: GalaxyTileLod[] = [];

  for (const lod of LOD_LEVELS) {
    const forceDirty = !prevSnapshot || Boolean(options?.dirtyLods?.has(lod));
    const res = buildSingleLodBucket(lod, collectedByLod[lod], revision, prevSnapshot?.lodBuckets[lod], forceDirty, perLodCap);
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
    const allCloudMeshes = collectedByLod.flatMap((c) => c.cloudMeshes);
    const allCavityMeshes = collectedByLod.flatMap((c) => c.cavityMeshes);
    const allCloudEll = collectedByLod.flatMap((c) => c.cloudEllipsoids);
    const allCavityEll = collectedByLod.flatMap((c) => c.cavityEllipsoids);
    const packed = packLodBatches(allCloudMeshes, allCavityMeshes, allCloudEll, allCavityEll, maxDrawCalls);
    lodBuckets[0] = {
      lod: 0, revision, drawCalls: packed.meshChunks.length + packed.ellipsoidBatches.length,
      meshChunks: packed.meshChunks, ellipsoidBatches: packed.ellipsoidBatches, activeEntities,
      ownedMeshIds: collectedByLod.flatMap((c) => c.ownedMeshIds), ownedEllipsoidIds: collectedByLod.flatMap((c) => c.ownedEllipsoidIds),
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
