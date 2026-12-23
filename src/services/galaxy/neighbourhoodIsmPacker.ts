import { PC_PER_KPC } from '../../config/galaxyPoseConstants';
import { isBulkGalacticStructureId } from '../../types/galaxyShards';
import type { CelestialClassification, SpatialEntityDefinition } from '../../types/spatial';
import type { GalaxyTileEllipsoidRecord, GalaxyTileMeshBlock, GalaxyTilePayload } from '../../utils/galaxyTileCodec';
import type { GalaxyApertureEvaluationResult } from './galaxyApertureRanking';
import { GalaxySpatialHashGrid, computeOrientedEllipsoidAabbKpc, type GalaxySpatialAabbKpc, type GalaxySpatialIndexItem } from './galaxySpatialHash';
import {
  classifyHullPatternMode, isRenderableVolumetricEllipsoid, isRenderableVolumetricHullKind,
  packLodBatches, type GalaxyEllipsoidInstanceBatch, type GalaxyMergedMeshChunk,
} from './galaxyTileMeshPacker';
import { DEFAULT_ISM_HULL_CLASSIFICATION, resolveHullKindClassification } from './hullKindClassification';

/** Maximum draw calls permitted per Neighbourhood ISM hull batch snapshot. */
export const MAX_NEIGHBOURHOOD_ISM_DRAW_CALLS = 4;

/** Spatial hash grid cell size in parsecs for `/neighbourhood` ISM queries. */
export const NEIGHBOURHOOD_ISM_CELL_SIZE_PC = 80;

/** Maximum number of ISM 3D scene reticles/overlays mounted simultaneously in `/neighbourhood`. */
export const MAX_NEIGHBOURHOOD_ISM_SCENE_ENTITIES = 8;
const NEIGHBOURHOOD_LOD = 2, AXIS_COMPONENTS = 3, HALF_SCALE = 0.5;
const CLOSE_INSPECTION_APERTURE_PC = 1.5, CLOSE_INSPECTION_RADIUS_RATIO = 2.5, MACRO_ISM_LABEL_MIN_RADIUS_PC = 40;

/** Parsec-typed metadata for an active volumetric ISM hull or cavity entity. */
export interface NeighbourhoodIsmEntityMetadata {
  readonly entityId: string;
  readonly name: string;
  readonly kindCode: number;
  readonly confidenceCode: number;
  readonly characteristicRadiusPc: number;
  readonly centerPc: readonly [number, number, number];
}

/** Ranked Neighbourhood ISM hull or cavity candidate in parsec coordinates. */
export interface NeighbourhoodIsmBodyCandidate {
  readonly id: string;
  readonly name: string;
  readonly positionPc: readonly [number, number, number];
  readonly characteristicRadiusPc?: number;
  readonly kindCode?: number;
  readonly confidenceCode?: number;
  readonly isLandmark?: boolean;
}

/** Packed parsec-space LOD 2 ISM hull geometry, entity metadata, and spatial hash snapshot. */
export interface NeighbourhoodIsmBatchSnapshot {
  readonly revision: number;
  readonly totalDrawCalls: number;
  readonly meshChunks: readonly GalaxyMergedMeshChunk[];
  readonly ellipsoidBatches: readonly GalaxyEllipsoidInstanceBatch[];
  readonly activeIsmEntities: readonly NeighbourhoodIsmEntityMetadata[];
  readonly spatialGridPc: GalaxySpatialHashGrid;
}

/** Empty Neighbourhood ISM batch snapshot used prior to LOD 2 tile upload or after eviction. */
export const EMPTY_NEIGHBOURHOOD_ISM_BATCH_SNAPSHOT: NeighbourhoodIsmBatchSnapshot = {
  revision: 0,
  totalDrawCalls: 0,
  meshChunks: [],
  ellipsoidBatches: [],
  activeIsmEntities: [],
  spatialGridPc: new GalaxySpatialHashGrid([], NEIGHBOURHOOD_ISM_CELL_SIZE_PC),
};

/** Scales a packed vertex position buffer from kiloparsecs into parsecs. */
export function scalePositionsKpcToPc(positionsKpc: Float32Array): Float32Array {
  const out = new Float32Array(positionsKpc.length);
  for (let i = 0; i < positionsKpc.length; i++) out[i] = (positionsKpc[i] ?? 0) * PC_PER_KPC;
  return out;
}

function scaleCenterKpcToPc(c: readonly [number, number, number]): readonly [number, number, number] {
  return [c[0] * PC_PER_KPC, c[1] * PC_PER_KPC, c[2] * PC_PER_KPC];
}

/** Scales an analytical GTIL ellipsoid descriptor from kiloparsecs into parsecs. */
export function scaleEllipsoidToPc(ell: GalaxyTileEllipsoidRecord): GalaxyTileEllipsoidRecord {
  return {
    entityId: ell.entityId, name: ell.name, kindCode: ell.kindCode, confidenceCode: ell.confidenceCode,
    characteristicRadiusPc: ell.characteristicRadiusPc, centerKpc: scaleCenterKpcToPc(ell.centerKpc),
    semiAxesKpc: scaleCenterKpcToPc(ell.semiAxesKpc), quaternion: ell.quaternion,
  };
}

function computeMeshBoundsPc(
  positionsPc: Float32Array,
  fallbackCenterPc: readonly [number, number, number],
): { readonly aabbPc: GalaxySpatialAabbKpc; readonly centerPc: readonly [number, number, number]; readonly halfDiagPc: number } {
  const vertexCount = Math.floor(positionsPc.length / AXIS_COMPONENTS);
  if (vertexCount <= 0) {
    const [cx, cy, cz] = fallbackCenterPc;
    return { aabbPc: [cx, cy, cz, cx, cy, cz], centerPc: fallbackCenterPc, halfDiagPc: 0 };
  }
  let minX = positionsPc[0] ?? 0, minY = positionsPc[1] ?? 0, minZ = positionsPc[2] ?? 0;
  let maxX = minX, maxY = minY, maxZ = minZ;
  let sumX = minX, sumY = minY, sumZ = minZ;

  for (let i = AXIS_COMPONENTS; i + 2 < positionsPc.length; i += AXIS_COMPONENTS) {
    const x = positionsPc[i] ?? 0, y = positionsPc[i + 1] ?? 0, z = positionsPc[i + 2] ?? 0;
    if (x < minX) minX = x; else if (x > maxX) maxX = x;
    if (y < minY) minY = y; else if (y > maxY) maxY = y;
    if (z < minZ) minZ = z; else if (z > maxZ) maxZ = z;
    sumX += x;
    sumY += y;
    sumZ += z;
  }

  return {
    aabbPc: [minX, minY, minZ, maxX, maxY, maxZ],
    centerPc: [sumX / vertexCount, sumY / vertexCount, sumZ / vertexCount],
    halfDiagPc: HALF_SCALE * Math.hypot(maxX - minX, maxY - minY, maxZ - minZ),
  };
}

function collectMeshEntity(
  mesh: GalaxyTileMeshBlock<Uint16Array>,
  cloudMeshesPc: GalaxyTileMeshBlock<Uint16Array>[],
  cavityMeshesPc: GalaxyTileMeshBlock<Uint16Array>[],
  seenEntities: Set<string>,
  activeIsmEntities: NeighbourhoodIsmEntityMetadata[],
  indexItemsPc: GalaxySpatialIndexItem[],
): void {
  const positionsPc = scalePositionsKpcToPc(mesh.positionsKpc);
  const centerPcMeta = scaleCenterKpcToPc(mesh.centerKpc);
  const scaledMesh: GalaxyTileMeshBlock<Uint16Array> = { ...mesh, centerKpc: centerPcMeta, positionsKpc: positionsPc };
  (classifyHullPatternMode(mesh.kindCode) === 'cavity-hatch' ? cavityMeshesPc : cloudMeshesPc).push(scaledMesh);
  if (seenEntities.has(mesh.entityId)) return;
  seenEntities.add(mesh.entityId);
  activeIsmEntities.push({
    entityId: mesh.entityId, name: mesh.name, kindCode: mesh.kindCode,
    confidenceCode: mesh.confidenceCode, characteristicRadiusPc: mesh.characteristicRadiusPc, centerPc: centerPcMeta,
  });
  const bounds = computeMeshBoundsPc(positionsPc, centerPcMeta);
  const metaRadiusPc = Number.isFinite(mesh.characteristicRadiusPc) && mesh.characteristicRadiusPc > 0 ? mesh.characteristicRadiusPc : 0;
  indexItemsPc.push({
    entityId: mesh.entityId, name: mesh.name, kindCode: mesh.kindCode, confidenceCode: mesh.confidenceCode,
    centerKpc: bounds.centerPc, characteristicRadiusKpc: metaRadiusPc > 0 ? metaRadiusPc : bounds.halfDiagPc,
    aabbKpc: bounds.aabbPc, isLandmark: !isBulkGalacticStructureId(mesh.entityId),
  });
}

function collectEllipsoidEntity(
  ell: GalaxyTileEllipsoidRecord,
  cloudEllipsoidsPc: GalaxyTileEllipsoidRecord[],
  cavityEllipsoidsPc: GalaxyTileEllipsoidRecord[],
  seenEntities: Set<string>,
  activeIsmEntities: NeighbourhoodIsmEntityMetadata[],
  indexItemsPc: GalaxySpatialIndexItem[],
): void {
  const scaled = scaleEllipsoidToPc(ell);
  (classifyHullPatternMode(scaled.kindCode) === 'cavity-hatch' ? cavityEllipsoidsPc : cloudEllipsoidsPc).push(scaled);
  if (seenEntities.has(scaled.entityId)) return;
  seenEntities.add(scaled.entityId);
  activeIsmEntities.push({
    entityId: scaled.entityId, name: scaled.name, kindCode: scaled.kindCode,
    confidenceCode: scaled.confidenceCode, characteristicRadiusPc: scaled.characteristicRadiusPc, centerPc: scaled.centerKpc,
  });
  const maxAxisPc = Math.max(scaled.semiAxesKpc[0], scaled.semiAxesKpc[1], scaled.semiAxesKpc[2]);
  const metaRadiusPc = Number.isFinite(scaled.characteristicRadiusPc) && scaled.characteristicRadiusPc > 0 ? scaled.characteristicRadiusPc : 0;
  indexItemsPc.push({
    entityId: scaled.entityId, name: scaled.name, kindCode: scaled.kindCode, confidenceCode: scaled.confidenceCode,
    centerKpc: scaled.centerKpc, characteristicRadiusKpc: metaRadiusPc > 0 ? metaRadiusPc : maxAxisPc,
    aabbKpc: computeOrientedEllipsoidAabbKpc(scaled.centerKpc, scaled.semiAxesKpc, scaled.quaternion),
    ellipsoid: { semiAxesKpc: scaled.semiAxesKpc, quaternion: scaled.quaternion },
    isLandmark: !isBulkGalacticStructureId(scaled.entityId),
  });
}

interface ScaledLod2TileCacheEntry {
  readonly cloudMeshesPc: readonly GalaxyTileMeshBlock<Uint16Array>[];
  readonly cavityMeshesPc: readonly GalaxyTileMeshBlock<Uint16Array>[];
  readonly cloudEllipsoidsPc: readonly GalaxyTileEllipsoidRecord[];
  readonly cavityEllipsoidsPc: readonly GalaxyTileEllipsoidRecord[];
  readonly activeEntities: readonly NeighbourhoodIsmEntityMetadata[];
  readonly indexItemsPc: readonly GalaxySpatialIndexItem[];
}

const scaledLod2TileCache = new WeakMap<GalaxyTilePayload, ScaledLod2TileCacheEntry>();

function getOrBuildScaledLod2TileEntry(payload: GalaxyTilePayload): ScaledLod2TileCacheEntry {
  const cached = scaledLod2TileCache.get(payload);
  if (cached) return cached;
  const seenMeshes = new Set<string>(), seenEllipsoids = new Set<string>(), seenEntities = new Set<string>();
  const cloudMeshesPc: GalaxyTileMeshBlock<Uint16Array>[] = [], cavityMeshesPc: GalaxyTileMeshBlock<Uint16Array>[] = [];
  const cloudEllipsoidsPc: GalaxyTileEllipsoidRecord[] = [], cavityEllipsoidsPc: GalaxyTileEllipsoidRecord[] = [];
  const activeEntities: NeighbourhoodIsmEntityMetadata[] = [], indexItemsPc: GalaxySpatialIndexItem[] = [];
  for (let m = 0; m < payload.meshes.length; m++) {
    const mesh = payload.meshes[m];
    if (!mesh || seenMeshes.has(mesh.entityId)) continue;
    seenMeshes.add(mesh.entityId);
    if (isRenderableVolumetricHullKind(mesh.kindCode)) {
      collectMeshEntity(mesh, cloudMeshesPc, cavityMeshesPc, seenEntities, activeEntities, indexItemsPc);
    }
  }
  for (let e = 0; e < payload.ellipsoids.length; e++) {
    const ell = payload.ellipsoids[e];
    if (!ell || seenEllipsoids.has(ell.entityId)) continue;
    seenEllipsoids.add(ell.entityId);
    if (isRenderableVolumetricEllipsoid(ell)) {
      collectEllipsoidEntity(ell, cloudEllipsoidsPc, cavityEllipsoidsPc, seenEntities, activeEntities, indexItemsPc);
    }
  }
  const entry: ScaledLod2TileCacheEntry = {
    cloudMeshesPc, cavityMeshesPc, cloudEllipsoidsPc, cavityEllipsoidsPc, activeEntities, indexItemsPc,
  };
  scaledLod2TileCache.set(payload, entry);
  return entry;
}

function appendUniqueByEntityId<T extends { readonly entityId: string }>(
  source: readonly T[],
  seen: Set<string>,
  target: T[],
): void {
  for (let i = 0; i < source.length; i++) {
    const item = source[i];
    if (item && !seen.has(item.entityId)) { seen.add(item.entityId); target.push(item); }
  }
}

/**
 * Packs resident `LOD 2` tiles into parsec-space draw-call-capped volumetric hull batches
 * and builds an `80 pc` spatial hash grid excluding stellar clusters and oversized ellipsoids.
 */
export function buildNeighbourhoodIsmBatchSnapshot(
  residentTiles: ReadonlyMap<string, GalaxyTilePayload>,
  revision: number,
): NeighbourhoodIsmBatchSnapshot {
  if (residentTiles.size === 0) {
    return { ...EMPTY_NEIGHBOURHOOD_ISM_BATCH_SNAPSHOT, revision };
  }
  const sortedTileIds = Array.from(residentTiles.keys()).sort();
  const seenMeshes = new Set<string>(), seenEllipsoids = new Set<string>(), seenEntities = new Set<string>();
  const cloudMeshesPc: GalaxyTileMeshBlock<Uint16Array>[] = [], cavityMeshesPc: GalaxyTileMeshBlock<Uint16Array>[] = [];
  const cloudEllipsoidsPc: GalaxyTileEllipsoidRecord[] = [], cavityEllipsoidsPc: GalaxyTileEllipsoidRecord[] = [];
  const activeIsmEntities: NeighbourhoodIsmEntityMetadata[] = [], indexItemsPc: GalaxySpatialIndexItem[] = [];

  for (let t = 0; t < sortedTileIds.length; t++) {
    const tileId = sortedTileIds[t];
    const payload = tileId ? residentTiles.get(tileId) : undefined;
    if (!payload || payload.lod !== NEIGHBOURHOOD_LOD) continue;
    const entry = getOrBuildScaledLod2TileEntry(payload);
    appendUniqueByEntityId(entry.cloudMeshesPc, seenMeshes, cloudMeshesPc);
    appendUniqueByEntityId(entry.cavityMeshesPc, seenMeshes, cavityMeshesPc);
    appendUniqueByEntityId(entry.cloudEllipsoidsPc, seenEllipsoids, cloudEllipsoidsPc);
    appendUniqueByEntityId(entry.cavityEllipsoidsPc, seenEllipsoids, cavityEllipsoidsPc);
    for (let i = 0; i < entry.activeEntities.length; i++) {
      const meta = entry.activeEntities[i], idxItem = entry.indexItemsPc[i];
      if (meta && idxItem && !seenEntities.has(meta.entityId)) {
        seenEntities.add(meta.entityId); activeIsmEntities.push(meta); indexItemsPc.push(idxItem);
      }
    }
  }

  const packed = packLodBatches(cloudMeshesPc, cavityMeshesPc, cloudEllipsoidsPc, cavityEllipsoidsPc, MAX_NEIGHBOURHOOD_ISM_DRAW_CALLS);
  return {
    revision, totalDrawCalls: packed.meshChunks.length + packed.ellipsoidBatches.length,
    meshChunks: packed.meshChunks, ellipsoidBatches: packed.ellipsoidBatches, activeIsmEntities,
    spatialGridPc: new GalaxySpatialHashGrid(indexItemsPc, NEIGHBOURHOOD_ISM_CELL_SIZE_PC),
  };
}

export interface NeighbourhoodIsmCommitOutputOptions {
  readonly apertureRadiusPc?: number; readonly focusedId?: string | null; readonly selectedId?: string | null; readonly hoveredId?: string | null;
}

/** Maps ranked parsec-space aperture items into store candidates and `SpatialEntityDefinition` overlays. */
export function buildNeighbourhoodIsmCommitOutputs(
  evaluation: GalaxyApertureEvaluationResult, options?: NeighbourhoodIsmCommitOutputOptions,
): { readonly rankedIsmCandidates: readonly NeighbourhoodIsmBodyCandidate[]; readonly activeIsmSpatialEntities: readonly SpatialEntityDefinition[] } {
  const rankedIsmCandidates: NeighbourhoodIsmBodyCandidate[] = [], activeIsmSpatialEntities: SpatialEntityDefinition[] = [];
  const maxEnclosingRadiusPc = options?.apertureRadiusPc && options.apertureRadiusPc > 0 && options.apertureRadiusPc < CLOSE_INSPECTION_APERTURE_PC
    ? options.apertureRadiusPc * CLOSE_INSPECTION_RADIUS_RATIO : Number.POSITIVE_INFINITY;
  for (let i = 0; i < evaluation.rankedItems.length; i++) {
    const ranked = evaluation.rankedItems[i];
    if (!ranked) continue;
    const { item, alwaysShowActiveLabel } = ranked;
    const cxPc = item.centerKpc[0], cyPc = item.centerKpc[1], czPc = item.centerKpc[2];
    const radiusPc = item.characteristicRadiusKpc;
    const resolved = resolveHullKindClassification(item.kindCode);
    const reticleType: CelestialClassification =
      resolved && resolved.reticleType !== 'stellar-cluster' ? resolved.reticleType : DEFAULT_ISM_HULL_CLASSIFICATION.reticleType;
    rankedIsmCandidates.push({
      id: item.entityId, name: item.name, positionPc: [cxPc, cyPc, czPc],
      ...(radiusPc > 0 ? { characteristicRadiusPc: radiusPc } : {}),
      ...(item.kindCode >= 0 ? { kindCode: item.kindCode } : {}),
      ...(item.confidenceCode > 0 ? { confidenceCode: item.confidenceCode } : {}),
      isLandmark: item.isLandmark,
    });
    const isPinned = item.entityId === options?.focusedId || item.entityId === options?.selectedId || item.entityId === options?.hoveredId;
    if (isPinned || (activeIsmSpatialEntities.length < MAX_NEIGHBOURHOOD_ISM_SCENE_ENTITIES && radiusPc <= maxEnclosingRadiusPc)) {
      activeIsmSpatialEntities.push({
        id: item.entityId, name: item.name, position: [cxPc, cyPc, czPc], classification: reticleType,
        ...(alwaysShowActiveLabel && radiusPc >= MACRO_ISM_LABEL_MIN_RADIUS_PC ? { alwaysShowActiveLabel: true } : {}),
        data: { isIsmStructure: true, reticleType, radiusPc },
      });
    }
  }
  return { rankedIsmCandidates, activeIsmSpatialEntities };
}
