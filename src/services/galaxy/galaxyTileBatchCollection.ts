import type { GalaxyTileLod } from '../../types/galaxyShards';
import type {
  GalaxyTileEllipsoidRecord,
  GalaxyTileEntityMetadata,
  GalaxyTileMeshBlock,
  GalaxyTilePayload,
} from '../../utils/galaxyTileCodec';
import {
  classifyHullPatternMode,
  isRenderableVolumetricEllipsoid,
} from './galaxyTileMeshPacker';

export const MIN_LOD0_ELLIPSOID_SEMI_AXIS_PC = 100;
export const MIN_LOD1_ELLIPSOID_SEMI_AXIS_PC = 20;
const MIN_LOD1_BULK_ELLIPSOID_AXIS_PC = 25;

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

export interface CollectedLodEntities {
  readonly cloudMeshes: GalaxyTileMeshBlock<Uint16Array>[];
  readonly cavityMeshes: GalaxyTileMeshBlock<Uint16Array>[];
  readonly cloudEllipsoids: GalaxyTileEllipsoidRecord[];
  readonly cavityEllipsoids: GalaxyTileEllipsoidRecord[];
  readonly activeEntities: GalaxyTileEntityMetadata[];
  readonly ownedMeshIds: string[];
  readonly ownedEllipsoidIds: string[];
}

export const EMPTY_COLLECTED_LOD: CollectedLodEntities = {
  cloudMeshes: [],
  cavityMeshes: [],
  cloudEllipsoids: [],
  cavityEllipsoids: [],
  activeEntities: [],
  ownedMeshIds: [],
  ownedEllipsoidIds: [],
};

export function collectLodEntities(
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

export function mergeCollectedLodEntities(
  collectedByLod: readonly [CollectedLodEntities, CollectedLodEntities, CollectedLodEntities],
): CollectedLodEntities {
  const activeEntities: GalaxyTileEntityMetadata[] = [];
  const seenEntityIds = new Set<string>();
  for (const c of collectedByLod) {
    for (let i = 0; i < c.activeEntities.length; i++) {
      const entity = c.activeEntities[i];
      if (!entity || seenEntityIds.has(entity.entityId)) continue;
      seenEntityIds.add(entity.entityId);
      activeEntities.push(entity);
    }
  }
  return {
    cloudMeshes: collectedByLod.flatMap((c) => c.cloudMeshes),
    cavityMeshes: collectedByLod.flatMap((c) => c.cavityMeshes),
    cloudEllipsoids: collectedByLod.flatMap((c) => c.cloudEllipsoids),
    cavityEllipsoids: collectedByLod.flatMap((c) => c.cavityEllipsoids),
    activeEntities,
    ownedMeshIds: collectedByLod.flatMap((c) => c.ownedMeshIds),
    ownedEllipsoidIds: collectedByLod.flatMap((c) => c.ownedEllipsoidIds),
  };
}
