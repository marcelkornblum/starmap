import { describe, expect, it } from 'vitest';
import {
  GALAXY_CONFIDENCE_CANDIDATE,
  GALAXY_CONFIDENCE_CONFIRMED,
  GALAXY_CONFIDENCE_FLOAT_CANDIDATE,
  GALAXY_CONFIDENCE_FLOAT_CONFIRMED,
  GALAXY_CONFIDENCE_FLOAT_PROJECTED,
  GALAXY_CONFIDENCE_PROJECTED,
} from '../../config/galacticConstants';
import { MAX_RENDERABLE_ELLIPSOID_SEMI_AXIS_PC } from '../../types/galaxyShards';
import { GALAXY_SOURCE_BIT_MIVILLE_2017_CO } from '../../utils/galaxyFieldCodec';
import {
  GALAXY_TILE_VERSION,
  GalaxyHullKindCode,
  type GalaxyTileEllipsoidRecord,
  type GalaxyTileMeshBlock,
  type GalaxyTilePayload,
} from '../../utils/galaxyTileCodec';
import {
  MIN_LOD0_ELLIPSOID_SEMI_AXIS_PC,
  MIN_LOD1_ELLIPSOID_SEMI_AXIS_PC,
} from './galaxyTileBatchCollection';
import {
  buildHullBatchSnapshot,
  MAX_GALAXY_HULL_DRAW_CALLS,
} from './galaxyTileBatching';
import {
  classifyHullPatternMode,
  mapConfidenceCodeToFloat,
} from './galaxyTileMeshPacker';

function makeMesh(
  entityId: string,
  kindCode: number,
  confidenceCode: number,
  positions: Float32Array,
  characteristicRadiusPc = 120,
  isLandmark = false,
): GalaxyTileMeshBlock<Uint16Array> {
  const isRenderEligible = kindCode !== GalaxyHullKindCode.StellarCluster;
  return {
    entityId,
    name: entityId,
    kindCode,
    confidenceCode,
    reticleType: kindCode === GalaxyHullKindCode.CavityBubble || kindCode === GalaxyHullKindCode.RadcliffeSpine ? 'ism' : kindCode === GalaxyHullKindCode.SupernovaRemnant ? 'supernova-remnant' : kindCode === GalaxyHullKindCode.StellarCluster ? 'stellar-cluster' : 'nebula',
    isLandmark,
    isRenderEligible,
    characteristicRadiusPc,
    center: [0, 0, 0],
    positions,
    normals: new Float32Array(positions.length),
    indices: new Uint16Array([0, 1, 2]),
  };
}

function makeEll(
  entityId: string,
  kindCode: number,
  semiAxes: [number, number, number],
  opts?: { readonly confidenceCode?: number; readonly center?: [number, number, number]; readonly isLandmark?: boolean },
): GalaxyTileEllipsoidRecord {
  const maxAxis = Math.max(semiAxes[0], semiAxes[1], semiAxes[2]);
  return {
    entityId,
    name: entityId,
    kindCode,
    confidenceCode: opts?.confidenceCode ?? GALAXY_CONFIDENCE_CONFIRMED,
    reticleType: kindCode === GalaxyHullKindCode.StellarCluster ? 'stellar-cluster' : kindCode === GalaxyHullKindCode.CavityBubble ? 'ism' : 'nebula',
    isLandmark: opts?.isLandmark ?? false,
    isRenderEligible: kindCode !== GalaxyHullKindCode.StellarCluster && maxAxis <= MAX_RENDERABLE_ELLIPSOID_SEMI_AXIS_PC,
    characteristicRadiusPc: maxAxis,
    center: opts?.center ?? [0, 0, 0],
    semiAxes,
    quaternion: [0, 0, 0, 1],
  };
}

describe('galaxyTileBatching', () => {
  it('classifies cavity and cloud hull kinds and maps confidence codes', () => {
    expect(classifyHullPatternMode(GalaxyHullKindCode.CavityBubble)).toBe('cavity-hatch');
    expect(classifyHullPatternMode(GalaxyHullKindCode.SupernovaRemnant)).toBe('cavity-hatch');
    expect(classifyHullPatternMode(GalaxyHullKindCode.MolecularCloud)).toBe('cloud-hachure');
    expect(classifyHullPatternMode(GalaxyHullKindCode.HiiRegion)).toBe('cloud-hachure');
    expect(classifyHullPatternMode(GalaxyHullKindCode.StellarCluster)).toBe('cloud-hachure');
    expect(classifyHullPatternMode(GalaxyHullKindCode.RadcliffeSpine)).toBe('cloud-hachure');
    expect(classifyHullPatternMode(GalaxyHullKindCode.LocalIsmCloud)).toBe('cloud-hachure');

    expect(mapConfidenceCodeToFloat(GALAXY_CONFIDENCE_CONFIRMED)).toBe(GALAXY_CONFIDENCE_FLOAT_CONFIRMED);
    expect(mapConfidenceCodeToFloat(GALAXY_CONFIDENCE_CANDIDATE)).toBe(GALAXY_CONFIDENCE_FLOAT_CANDIDATE);
    expect(mapConfidenceCodeToFloat(GALAXY_CONFIDENCE_PROJECTED)).toBe(GALAXY_CONFIDENCE_FLOAT_PROJECTED);
  });

  it('builds TRS ellipsoid matrices in pc, attaches spatialGrid, and deduplicates entities across tiles', () => {
    const payloadA: GalaxyTilePayload = {
      version: GALAXY_TILE_VERSION,
      lod: 0,
      flags: 0,
      sourceDigestBitmask: GALAXY_SOURCE_BIT_MIVILLE_2017_CO,
      payloadCrc32: 1,
      meshes: [makeMesh('cav-1', GalaxyHullKindCode.CavityBubble, GALAXY_CONFIDENCE_CONFIRMED, new Float32Array([0, 0, 0, 100, 0, 0, 0, 100, 0]))],
      ellipsoids: [makeEll('ell-1', GalaxyHullKindCode.MolecularCloud, [400, 200, 100], { confidenceCode: GALAXY_CONFIDENCE_PROJECTED, center: [2_000, -3_000, 500] })],
    };

    const resident = new Map<string, GalaxyTilePayload>([['tile-a', payloadA], ['tile-b', payloadA]]);
    const snapshot = buildHullBatchSnapshot(resident, 3);
    expect(snapshot.revision).toBe(3);
    expect(snapshot.totalDrawCalls).toBe(2);
    expect(snapshot.totalDrawCalls).toBeLessThanOrEqual(MAX_GALAXY_HULL_DRAW_CALLS);
    expect(snapshot.activeEntities).toHaveLength(2);
    expect(snapshot.spatialGrid.itemCount).toBe(2);
    expect(snapshot.meshChunks[0]?.patternMode).toBe('cavity-hatch');

    const ellBatch = snapshot.ellipsoidBatches[0];
    expect(ellBatch?.patternMode).toBe('cloud-hachure');
    expect(ellBatch?.aConfidence[0]).toBeCloseTo(0.33, 5);
    expect(Array.from(ellBatch?.instanceMatrices ?? [])).toEqual([
      400, 0, 0, 0,
      0, 200, 0, 0,
      0, 0, 100, 0,
      2_000, -3_000, 500, 1,
    ]);
  });

  it('partitions tiles into per-LOD buckets incrementally and packs per-vertex aConfidence', () => {
    const lod0Tile: GalaxyTilePayload = {
      version: GALAXY_TILE_VERSION,
      lod: 0,
      flags: 0,
      sourceDigestBitmask: GALAXY_SOURCE_BIT_MIVILLE_2017_CO,
      payloadCrc32: 1,
      meshes: [
        makeMesh('lod0-cloud-conf', GalaxyHullKindCode.MolecularCloud, GALAXY_CONFIDENCE_CONFIRMED, new Float32Array([0, 0, 0, 100, 0, 0, 0, 100, 0]), 200),
        makeMesh('lod0-cloud-proj', GalaxyHullKindCode.HiiRegion, GALAXY_CONFIDENCE_PROJECTED, new Float32Array([100, 0, 0, 200, 0, 0, 100, 100, 0]), 180),
      ],
      ellipsoids: [],
    };
    const lod2Tile: GalaxyTilePayload = {
      version: GALAXY_TILE_VERSION,
      lod: 2,
      flags: 0,
      sourceDigestBitmask: GALAXY_SOURCE_BIT_MIVILLE_2017_CO,
      payloadCrc32: 2,
      meshes: [makeMesh('lod2-cav', GalaxyHullKindCode.CavityBubble, GALAXY_CONFIDENCE_CANDIDATE, new Float32Array([0, 0, 0, 100, 0, 0, 0, 100, 0]), 20)],
      ellipsoids: [],
    };

    const resident = new Map<string, GalaxyTilePayload>([['tile-0', lod0Tile]]);
    const snap1 = buildHullBatchSnapshot(resident, 1);
    expect(snap1.lodBuckets[0].meshChunks[0]?.confidenceTier).toBe('mixed');
    expect(Array.from(snap1.lodBuckets[0].meshChunks[0]?.aConfidence ?? [])).toEqual([
      Math.fround(1.0), Math.fround(1.0), Math.fround(1.0),
      Math.fround(0.33), Math.fround(0.33), Math.fround(0.33),
    ]);

    resident.set('tile-2', lod2Tile);
    const snap2 = buildHullBatchSnapshot(resident, 2, { previousSnapshot: snap1, dirtyLods: new Set([2]) });
    expect(snap2.dirtyLods).toEqual([2]);
    expect(snap2.lodBuckets[0]).toBe(snap1.lodBuckets[0]);
    expect(snap2.lodBuckets[1]).toBe(snap1.lodBuckets[1]);
    expect(snap2.lodBuckets[2].revision).toBe(2);
    expect(snap2.totalDrawCalls).toBe(2);

    resident.set('tile-2', { ...lod2Tile, meshes: [...lod2Tile.meshes, lod0Tile.meshes[0]!] });
    const snap3 = buildHullBatchSnapshot(resident, 3, { previousSnapshot: snap2, dirtyLods: new Set([2]) });
    expect(snap3.lodBuckets[2].ownedMeshIds).toEqual(['lod2-cav']);

    resident.delete('tile-0');
    const snap4 = buildHullBatchSnapshot(resident, 4, { previousSnapshot: snap3, dirtyLods: new Set([0]) });
    expect(snap4.dirtyLods).toEqual([0, 2]);
    expect(snap4.lodBuckets[2].ownedMeshIds).toEqual(['lod2-cav', 'lod0-cloud-conf']);
  });

  it('skips sub-threshold ellipsoids on LOD 0 (< 100 pc) and LOD 1 (< 20 pc) while retaining them in LOD 2', () => {
    expect(MIN_LOD0_ELLIPSOID_SEMI_AXIS_PC).toBe(100);
    expect(MIN_LOD1_ELLIPSOID_SEMI_AXIS_PC).toBe(20);

    const resident = new Map<string, GalaxyTilePayload>([
      ['t0', { version: GALAXY_TILE_VERSION, lod: 0, flags: 0, sourceDigestBitmask: GALAXY_SOURCE_BIT_MIVILLE_2017_CO, payloadCrc32: 1, meshes: [], ellipsoids: [makeEll('lod0-small', GalaxyHullKindCode.MolecularCloud, [90, 50, 30]), makeEll('lod0-large', GalaxyHullKindCode.MolecularCloud, [110, 50, 30])] }],
      ['t1', { version: GALAXY_TILE_VERSION, lod: 1, flags: 0, sourceDigestBitmask: GALAXY_SOURCE_BIT_MIVILLE_2017_CO, payloadCrc32: 2, meshes: [], ellipsoids: [makeEll('lod1-tiny', GalaxyHullKindCode.MolecularCloud, [19, 10, 5]), makeEll('lod1-keep', GalaxyHullKindCode.MolecularCloud, [25, 15, 10])] }],
      ['t2', { version: GALAXY_TILE_VERSION, lod: 2, flags: 0, sourceDigestBitmask: GALAXY_SOURCE_BIT_MIVILLE_2017_CO, payloadCrc32: 3, meshes: [], ellipsoids: [makeEll('lod2-tiny', GalaxyHullKindCode.MolecularCloud, [2, 2, 1])] }],
    ]);
    const snapshot = buildHullBatchSnapshot(resident, 1);

    expect(snapshot.activeEntities.map((e) => e.entityId)).toEqual(['lod0-small', 'lod0-large', 'lod1-tiny', 'lod1-keep', 'lod2-tiny']);
    expect(snapshot.lodBuckets[0].ownedEllipsoidIds).toEqual(['lod0-large']);
    expect(snapshot.lodBuckets[1].ownedEllipsoidIds).toEqual(['lod1-keep']);
    expect(snapshot.lodBuckets[2].ownedEllipsoidIds).toEqual(['lod2-tiny']);
  });

  it('uses precalculated isLandmark flag for sub-scale LOD 0 activeEntities gating', () => {
    const bulkTinyCluster = makeEll('cluster-tombaugh-5', GalaxyHullKindCode.StellarCluster, [8, 6, 5]);
    const bulkTinyCloud = makeEll('hii-wise-tiny', GalaxyHullKindCode.HiiRegion, [15, 10, 8]);
    const bulkMidCloud = makeEll('co-miville-mid', GalaxyHullKindCode.MolecularCloud, [50, 30, 20]);
    const seedSmall = makeEll('canonical-seed-small', GalaxyHullKindCode.StellarCluster, [8, 6, 5], { isLandmark: true });
    const bulkLarge = makeEll('co-miville-large', GalaxyHullKindCode.MolecularCloud, [150, 100, 50]);

    const resident = new Map<string, GalaxyTilePayload>([
      ['t0', { version: GALAXY_TILE_VERSION, lod: 0, flags: 0, sourceDigestBitmask: GALAXY_SOURCE_BIT_MIVILLE_2017_CO, payloadCrc32: 1, meshes: [], ellipsoids: [bulkTinyCluster, bulkTinyCloud, bulkMidCloud, seedSmall, bulkLarge] }],
    ]);
    const snap0 = buildHullBatchSnapshot(resident, 1);
    expect(snap0.activeEntities.map((e) => e.entityId)).toEqual(['canonical-seed-small', 'co-miville-large']);

    resident.set('t1', { version: GALAXY_TILE_VERSION, lod: 1, flags: 0, sourceDigestBitmask: GALAXY_SOURCE_BIT_MIVILLE_2017_CO, payloadCrc32: 2, meshes: [], ellipsoids: [bulkMidCloud] });
    const snap1 = buildHullBatchSnapshot(resident, 2, { previousSnapshot: snap0, dirtyLods: new Set([1]) });
    expect(snap1.activeEntities.map((e) => e.entityId)).toEqual(['co-miville-mid', 'canonical-seed-small', 'co-miville-large']);

    resident.set('t2', { version: GALAXY_TILE_VERSION, lod: 2, flags: 0, sourceDigestBitmask: GALAXY_SOURCE_BIT_MIVILLE_2017_CO, payloadCrc32: 3, meshes: [], ellipsoids: [bulkTinyCluster, bulkTinyCloud] });
    const snap2 = buildHullBatchSnapshot(resident, 3, { previousSnapshot: snap1, dirtyLods: new Set([2]) });
    expect(snap2.activeEntities.map((e) => e.entityId)).toEqual(['cluster-tombaugh-5', 'hii-wise-tiny', 'co-miville-mid', 'canonical-seed-small', 'co-miville-large']);
    expect(snap2.lodBuckets[2].ownedEllipsoidIds).toEqual(['hii-wise-tiny']);
  });

  it('filters out non-render-eligible clusters via includeActiveEntity and coalesces across LODs to respect maxDrawCalls: 4', () => {
    const tri = new Float32Array([0, 0, 0, 10, 0, 0, 0, 10, 0]);
    const resident = new Map<string, GalaxyTilePayload>([
      ['t0', { version: GALAXY_TILE_VERSION, lod: 0, flags: 0, sourceDigestBitmask: GALAXY_SOURCE_BIT_MIVILLE_2017_CO, payloadCrc32: 1, meshes: [makeMesh('cloud-0', GalaxyHullKindCode.MolecularCloud, GALAXY_CONFIDENCE_CONFIRMED, tri)], ellipsoids: [makeEll('cluster-0', GalaxyHullKindCode.StellarCluster, [15, 10, 10]), makeEll('ell-0', GalaxyHullKindCode.HiiRegion, [120, 60, 40])] }],
      ['t1', { version: GALAXY_TILE_VERSION, lod: 1, flags: 0, sourceDigestBitmask: GALAXY_SOURCE_BIT_MIVILLE_2017_CO, payloadCrc32: 2, meshes: [makeMesh('cav-1', GalaxyHullKindCode.CavityBubble, GALAXY_CONFIDENCE_CONFIRMED, tri)], ellipsoids: [makeEll('ell-1', GalaxyHullKindCode.CavityBubble, [50, 40, 30])] }],
      ['t2', { version: GALAXY_TILE_VERSION, lod: 2, flags: 0, sourceDigestBitmask: GALAXY_SOURCE_BIT_MIVILLE_2017_CO, payloadCrc32: 3, meshes: [makeMesh('cloud-2', GalaxyHullKindCode.LocalIsmCloud, GALAXY_CONFIDENCE_CONFIRMED, tri)], ellipsoids: [makeEll('ell-2', GalaxyHullKindCode.SupernovaRemnant, [10, 10, 10]), makeEll('huge-outlier', GalaxyHullKindCode.MolecularCloud, [600, 100, 100])] }],
    ]);

    const snapshot = buildHullBatchSnapshot(resident, 1, {
      maxDrawCalls: 4,
      spatialHashCellSizePc: 80,
      includeActiveEntity: ({ isRenderEligible }) => isRenderEligible,
    });

    expect(snapshot.totalDrawCalls).toBeLessThanOrEqual(4);
    expect(snapshot.lodBuckets[1].drawCalls).toBe(0);
    expect(snapshot.lodBuckets[2].drawCalls).toBe(0);
    expect(snapshot.spatialGrid.cellSize).toBe(80);
    const ids = snapshot.activeEntities.map((e) => e.entityId).sort();
    expect(ids).toEqual(['cav-1', 'cloud-0', 'cloud-2', 'ell-0', 'ell-1', 'ell-2']);
  });

  it('packs single bucket directly when maxDrawCalls < 12 and keeps dirtyLods empty when unchanged', () => {
    const tri = new Float32Array([0, 0, 0, 10, 0, 0, 0, 10, 0]);
    const resident = new Map<string, GalaxyTilePayload>([
      ['t0', { version: GALAXY_TILE_VERSION, lod: 0, flags: 0, sourceDigestBitmask: GALAXY_SOURCE_BIT_MIVILLE_2017_CO, payloadCrc32: 1, meshes: [makeMesh('cloud-0', GalaxyHullKindCode.MolecularCloud, GALAXY_CONFIDENCE_CONFIRMED, tri)], ellipsoids: [] }],
      ['t2', { version: GALAXY_TILE_VERSION, lod: 2, flags: 0, sourceDigestBitmask: GALAXY_SOURCE_BIT_MIVILLE_2017_CO, payloadCrc32: 2, meshes: [makeMesh('cloud-2', GalaxyHullKindCode.LocalIsmCloud, GALAXY_CONFIDENCE_CONFIRMED, tri)], ellipsoids: [] }],
    ]);

    const snap1 = buildHullBatchSnapshot(resident, 1, { maxDrawCalls: 4 });
    expect(snap1.dirtyLods).toEqual([0, 1, 2]);
    expect(snap1.lodBuckets[1].drawCalls).toBe(0);
    expect(snap1.lodBuckets[2].drawCalls).toBe(0);

    const snap2 = buildHullBatchSnapshot(resident, 2, { previousSnapshot: snap1, maxDrawCalls: 4 });
    expect(snap2.dirtyLods).toEqual([]);
    expect(snap2.lodBuckets[0]).toBe(snap1.lodBuckets[0]);
    expect(snap2.lodBuckets[1]).toBe(snap1.lodBuckets[1]);
    expect(snap2.lodBuckets[2]).toBe(snap1.lodBuckets[2]);

    const snap3 = buildHullBatchSnapshot(resident, 3, { previousSnapshot: snap2, dirtyLods: new Set([2]), maxDrawCalls: 4 });
    expect(snap3.dirtyLods).toEqual([0]);
    expect(snap3.lodBuckets[1]).toBe(snap2.lodBuckets[1]);
    expect(snap3.lodBuckets[2]).toBe(snap2.lodBuckets[2]);
  });
});
