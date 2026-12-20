import { isBulkGalacticStructureId, type GalaxyTileLod } from '../../types/galaxyShards';
import type {
  GalaxyTileEllipsoidRecord,
  GalaxyTileEntityMetadata,
  GalaxyTileMeshBlock,
  GalaxyTilePayload,
} from '../../utils/galaxyTileCodec';
import {
  classifyHullPatternMode,
  GALAXY_CONFIDENCE_FLOAT_CANDIDATE,
  GALAXY_CONFIDENCE_FLOAT_CONFIRMED,
  GALAXY_CONFIDENCE_FLOAT_PROJECTED,
  isRenderableVolumetricEllipsoid,
  isRenderableVolumetricHullKind,
  mapConfidenceCodeToFloat,
  MAX_RENDERABLE_ELLIPSOID_SEMI_AXIS_KPC,
  packLodBatches,
  type GalaxyConfidenceTier,
  type GalaxyEllipsoidInstanceBatch,
  type GalaxyHullPatternMode,
  type GalaxyMergedMeshChunk,
} from './galaxyTileMeshPacker';

export {
  classifyHullPatternMode,
  GALAXY_CONFIDENCE_FLOAT_CANDIDATE,
  GALAXY_CONFIDENCE_FLOAT_CONFIRMED,
  GALAXY_CONFIDENCE_FLOAT_PROJECTED,
  isRenderableVolumetricEllipsoid,
  isRenderableVolumetricHullKind,
  mapConfidenceCodeToFloat,
  MAX_RENDERABLE_ELLIPSOID_SEMI_AXIS_KPC,
  type GalaxyConfidenceTier,
  type GalaxyEllipsoidInstanceBatch,
  type GalaxyHullPatternMode,
  type GalaxyMergedMeshChunk,
};

export const MAX_GALAXY_HULL_DRAW_CALLS = 24;
export const MAX_DRAW_CALLS_PER_LOD = 8;
export const MIN_LOD0_ELLIPSOID_SEMI_AXIS_KPC = 0.10;
export const MIN_LOD1_ELLIPSOID_SEMI_AXIS_KPC = 0.02;
const MIN_LOD1_BULK_ELLIPSOID_AXIS_KPC = 0.025;

const LOD_LEVELS: readonly GalaxyTileLod[] = [0, 1, 2];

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
}

export interface GalaxyHullBatchBuildOptions {
  readonly previousSnapshot?: GalaxyHullBatchSnapshot;
  readonly dirtyLods?: ReadonlySet<GalaxyTileLod>;
}

function createEmptyLodBucket(lod: GalaxyTileLod, revision = 0): GalaxyLodHullBucket {
  return {
    lod,
    revision,
    drawCalls: 0,
    meshChunks: [],
    ellipsoidBatches: [],
    activeEntities: [],
    ownedMeshIds: [],
    ownedEllipsoidIds: [],
  };
}

export const EMPTY_GALAXY_BATCH_SNAPSHOT: GalaxyHullBatchSnapshot = {
  revision: 0,
  totalDrawCalls: 0,
  lodBuckets: [createEmptyLodBucket(0), createEmptyLodBucket(1), createEmptyLodBucket(2)],
  dirtyLods: [],
  meshChunks: [],
  ellipsoidBatches: [],
  activeEntities: [],
};

function stringArraysEqual(a: readonly string[], b: readonly string[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

function entityMetadataIdsEqual(a: readonly GalaxyTileEntityMetadata[], b: readonly GalaxyTileEntityMetadata[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i]?.entityId !== b[i]?.entityId) return false;
  return true;
}

function buildSingleLodBucket(
  lod: GalaxyTileLod, tiles: readonly GalaxyTilePayload[], revision: number,
  seenMeshes: Set<string>, seenEllipsoids: Set<string>, prevBucket: GalaxyLodHullBucket | undefined,
  forceDirty: boolean, hasLod1Tiles: boolean, hasLod2Tiles: boolean,
): { readonly bucket: GalaxyLodHullBucket; readonly rebuilt: boolean } {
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
      if (!seenLodEntities.has(mesh.entityId)) {
        seenLodEntities.add(mesh.entityId);
        activeEntities.push(mesh);
      }
      if (!isRenderableVolumetricHullKind(mesh.kindCode)) continue;
      ownedMeshIds.push(mesh.entityId);
      (classifyHullPatternMode(mesh.kindCode) === 'cavity-hatch' ? cavityMeshes : cloudMeshes).push(
        mesh,
      );
    }
    for (let e = 0; e < payload.ellipsoids.length; e++) {
      const ell = payload.ellipsoids[e];
      if (!ell || seenEllipsoids.has(ell.entityId)) continue;
      const maxAxis = Math.max(ell.semiAxesKpc[0], ell.semiAxesKpc[1], ell.semiAxesKpc[2]);
      const includeActive =
        lod !== 0 ||
        maxAxis >= MIN_LOD0_ELLIPSOID_SEMI_AXIS_KPC ||
        !isBulkGalacticStructureId(ell.entityId) ||
        (maxAxis < MIN_LOD1_BULK_ELLIPSOID_AXIS_KPC ? hasLod2Tiles : hasLod1Tiles);
      if (includeActive && !seenLodEntities.has(ell.entityId)) {
        seenLodEntities.add(ell.entityId);
        activeEntities.push(ell);
      }
      if (!isRenderableVolumetricEllipsoid(ell)) { seenEllipsoids.add(ell.entityId); continue; }
      const minAxis = lod === 0 ? MIN_LOD0_ELLIPSOID_SEMI_AXIS_KPC : lod === 1 ? MIN_LOD1_ELLIPSOID_SEMI_AXIS_KPC : 0;
      if (minAxis > 0 && maxAxis < minAxis) continue;
      seenEllipsoids.add(ell.entityId);
      ownedEllipsoidIds.push(ell.entityId);
      (classifyHullPatternMode(ell.kindCode) === 'cavity-hatch' ? cavityEllipsoids : cloudEllipsoids).push(ell);
    }
  }

  if (
    prevBucket && !forceDirty &&
    stringArraysEqual(ownedMeshIds, prevBucket.ownedMeshIds) &&
    stringArraysEqual(ownedEllipsoidIds, prevBucket.ownedEllipsoidIds)
  ) {
    if (entityMetadataIdsEqual(activeEntities, prevBucket.activeEntities)) return { bucket: prevBucket, rebuilt: false };
    return { bucket: { ...prevBucket, activeEntities }, rebuilt: false };
  }

  if (ownedMeshIds.length === 0 && ownedEllipsoidIds.length === 0) {
    return {
      bucket: { ...createEmptyLodBucket(lod, revision), activeEntities },
      rebuilt: true,
    };
  }

  const packed = packLodBatches(
    cloudMeshes,
    cavityMeshes,
    cloudEllipsoids,
    cavityEllipsoids,
    MAX_DRAW_CALLS_PER_LOD,
  );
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
 * (`LOD 0 -> LOD 1 -> LOD 2`) and draw-call-capped (`<= 24`) mesh and ellipsoid batches.
 */
export function buildHullBatchSnapshot(
  residentTiles: ReadonlyMap<string, GalaxyTilePayload>,
  revision: number,
  options?: GalaxyHullBatchBuildOptions,
): GalaxyHullBatchSnapshot {
  const prevSnapshot = options?.previousSnapshot;
  if (residentTiles.size === 0 && !prevSnapshot) {
    return {
      ...EMPTY_GALAXY_BATCH_SNAPSHOT,
      revision,
      lodBuckets: [
        createEmptyLodBucket(0, revision),
        createEmptyLodBucket(1, revision),
        createEmptyLodBucket(2, revision),
      ],
      dirtyLods: [0, 1, 2],
    };
  }

  const sortedTileIds = Array.from(residentTiles.keys()).sort();
  const tilesByLod: [GalaxyTilePayload[], GalaxyTilePayload[], GalaxyTilePayload[]] = [[], [], []];
  for (let i = 0; i < sortedTileIds.length; i++) {
    const id = sortedTileIds[i];
    if (!id) continue;
    const payload = residentTiles.get(id);
    if (payload) tilesByLod[payload.lod].push(payload);
  }

  const seenMeshes = new Set<string>();
  const seenEllipsoids = new Set<string>();
  const lodBuckets: [GalaxyLodHullBucket, GalaxyLodHullBucket, GalaxyLodHullBucket] = [
    createEmptyLodBucket(0, revision),
    createEmptyLodBucket(1, revision),
    createEmptyLodBucket(2, revision),
  ];
  const dirtyLods: GalaxyTileLod[] = [];

  const hasLod1Tiles = tilesByLod[1].length > 0;
  const hasLod2Tiles = tilesByLod[2].length > 0;

  for (const lod of LOD_LEVELS) {
    const forceDirty = !prevSnapshot || Boolean(options?.dirtyLods?.has(lod));
    const res = buildSingleLodBucket(
      lod,
      tilesByLod[lod],
      revision,
      seenMeshes,
      seenEllipsoids,
      prevSnapshot?.lodBuckets[lod],
      forceDirty,
      hasLod1Tiles,
      hasLod2Tiles,
    );
    lodBuckets[lod] = res.bucket;
    if (res.rebuilt) dirtyLods.push(lod);
  }

  const meshChunks: GalaxyMergedMeshChunk[] = [];
  const ellipsoidBatches: GalaxyEllipsoidInstanceBatch[] = [];
  const activeEntities: GalaxyTileEntityMetadata[] = [];
  const seenEntityIds = new Set<string>();

  for (const b of lodBuckets) {
    meshChunks.push(...b.meshChunks);
    ellipsoidBatches.push(...b.ellipsoidBatches);
    for (let j = 0; j < b.activeEntities.length; j++) {
      const entity = b.activeEntities[j];
      if (!entity || seenEntityIds.has(entity.entityId)) continue;
      seenEntityIds.add(entity.entityId);
      activeEntities.push(entity);
    }
  }

  const totalDrawCalls = meshChunks.length + ellipsoidBatches.length;
  if (totalDrawCalls > MAX_GALAXY_HULL_DRAW_CALLS) {
    throw new Error(`Galaxy hull draw call cap exceeded: ${totalDrawCalls} > ${MAX_GALAXY_HULL_DRAW_CALLS}`);
  }

  return {
    revision,
    totalDrawCalls,
    lodBuckets,
    dirtyLods,
    meshChunks,
    ellipsoidBatches,
    activeEntities,
  };
}
