import { describe, expect, it } from 'vitest';
import {
  GALAXY_CONFIDENCE_CANDIDATE,
  GALAXY_CONFIDENCE_CONFIRMED,
  GALAXY_CONFIDENCE_FLOAT_CANDIDATE,
  GALAXY_CONFIDENCE_FLOAT_CONFIRMED,
  GALAXY_CONFIDENCE_FLOAT_PROJECTED,
  GALAXY_CONFIDENCE_PROJECTED,
} from '../../config/galacticConstants';
import { GALAXY_SOURCE_BIT_MIVILLE_2017_CO } from '../../utils/galaxyFieldCodec';
import {
  GalaxyHullKindCode,
  type GalaxyTilePayload,
} from '../../utils/galaxyTileCodec';
import {
  buildHullBatchSnapshot,
  classifyHullPatternMode,
  mapConfidenceCodeToFloat,
  MAX_GALAXY_HULL_DRAW_CALLS,
  MIN_LOD0_ELLIPSOID_SEMI_AXIS_KPC,
  MIN_LOD1_ELLIPSOID_SEMI_AXIS_KPC,
} from './galaxyTileBatching';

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
    expect(GALAXY_CONFIDENCE_FLOAT_CONFIRMED).toBe(1.0);
    expect(GALAXY_CONFIDENCE_FLOAT_CANDIDATE).toBe(0.67);
    expect(GALAXY_CONFIDENCE_FLOAT_PROJECTED).toBe(0.33);
  });

  it('builds TRS ellipsoid matrices and deduplicates active entities across tiles', () => {
    const payloadA: GalaxyTilePayload = {
      version: 1,
      lod: 0,
      flags: 0,
      sourceDigestBitmask: GALAXY_SOURCE_BIT_MIVILLE_2017_CO,
      payloadCrc32: 1,
      meshes: [
        {
          entityId: 'cav-1',
          name: 'Cavity 1',
          kindCode: GalaxyHullKindCode.CavityBubble,
          confidenceCode: GALAXY_CONFIDENCE_CONFIRMED,
          characteristicRadiusPc: 120,
          centerKpc: [0, 0, 0],
          positionsKpc: new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]),
          normals: new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1]),
          indices: new Uint16Array([0, 1, 2]),
        },
      ],
      ellipsoids: [
        {
          entityId: 'ell-1',
          name: 'Ellipsoid 1',
          kindCode: GalaxyHullKindCode.MolecularCloud,
          confidenceCode: GALAXY_CONFIDENCE_PROJECTED,
          characteristicRadiusPc: 40,
          centerKpc: [2, -3, 0.5],
          semiAxesKpc: [0.4, 0.2, 0.1],
          quaternion: [0, 0, 0, 1],
        },
      ],
    };

    const resident = new Map<string, GalaxyTilePayload>([
      ['tile-a', payloadA],
      ['tile-b', payloadA],
    ]);

    const snapshot = buildHullBatchSnapshot(resident, 3);
    expect(snapshot.revision).toBe(3);
    expect(snapshot.totalDrawCalls).toBe(2);
    expect(snapshot.totalDrawCalls).toBeLessThanOrEqual(MAX_GALAXY_HULL_DRAW_CALLS);
    expect(snapshot.activeEntities).toHaveLength(2);
    expect(snapshot.meshChunks[0]?.patternMode).toBe('cavity-hatch');
    expect(snapshot.meshChunks[0]?.confidence).toBe(1.0);

    const ellBatch = snapshot.ellipsoidBatches[0];
    expect(ellBatch?.patternMode).toBe('cloud-hachure');
    expect(ellBatch?.aConfidence[0]).toBeCloseTo(0.33, 5);
    expect(Array.from(ellBatch?.instanceMatrices ?? [])).toEqual([
      Math.fround(0.4), 0, 0, 0,
      0, Math.fround(0.2), 0, 0,
      0, 0, Math.fround(0.1), 0,
      2, -3, 0.5, 1,
    ]);
  });

  it('partitions tiles into per-LOD buckets, preserves untouched LOD buckets incrementally, and packs per-vertex aConfidence', () => {
    const lod0Tile: GalaxyTilePayload = {
      version: 1,
      lod: 0,
      flags: 0,
      sourceDigestBitmask: GALAXY_SOURCE_BIT_MIVILLE_2017_CO,
      payloadCrc32: 1,
      meshes: [
        {
          entityId: 'lod0-cloud-conf',
          name: 'LOD0 Confirmed',
          kindCode: GalaxyHullKindCode.MolecularCloud,
          confidenceCode: GALAXY_CONFIDENCE_CONFIRMED,
          characteristicRadiusPc: 200,
          centerKpc: [0, 0, 0],
          positionsKpc: new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]),
          normals: new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1]),
          indices: new Uint16Array([0, 1, 2]),
        },
        {
          entityId: 'lod0-cloud-proj',
          name: 'LOD0 Projected',
          kindCode: GalaxyHullKindCode.HiiRegion,
          confidenceCode: GALAXY_CONFIDENCE_PROJECTED,
          characteristicRadiusPc: 180,
          centerKpc: [1, 0, 0],
          positionsKpc: new Float32Array([1, 0, 0, 2, 0, 0, 1, 1, 0]),
          normals: new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1]),
          indices: new Uint16Array([0, 1, 2]),
        },
      ],
      ellipsoids: [],
    };

    const lod2Tile: GalaxyTilePayload = {
      version: 1,
      lod: 2,
      flags: 0,
      sourceDigestBitmask: GALAXY_SOURCE_BIT_MIVILLE_2017_CO,
      payloadCrc32: 2,
      meshes: [
        {
          entityId: 'lod2-cav',
          name: 'LOD2 Cavity',
          kindCode: GalaxyHullKindCode.CavityBubble,
          confidenceCode: GALAXY_CONFIDENCE_CANDIDATE,
          characteristicRadiusPc: 20,
          centerKpc: [0.1, 0.1, 0],
          positionsKpc: new Float32Array([0, 0, 0, 0.1, 0, 0, 0, 0.1, 0]),
          normals: new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1]),
          indices: new Uint16Array([0, 1, 2]),
        },
      ],
      ellipsoids: [],
    };

    const resident = new Map<string, GalaxyTilePayload>([['tile-0', lod0Tile]]);
    const snap1 = buildHullBatchSnapshot(resident, 1);
    expect(snap1.lodBuckets).toHaveLength(3);
    expect(snap1.lodBuckets[0].meshChunks).toHaveLength(1);
    expect(snap1.lodBuckets[0].meshChunks[0]?.confidenceTier).toBe('mixed');
    expect(Array.from(snap1.lodBuckets[0].meshChunks[0]?.aConfidence ?? [])).toEqual([
      Math.fround(1.0), Math.fround(1.0), Math.fround(1.0),
      Math.fround(0.33), Math.fround(0.33), Math.fround(0.33),
    ]);

    resident.set('tile-2', lod2Tile);
    const snap2 = buildHullBatchSnapshot(resident, 2, {
      previousSnapshot: snap1,
      dirtyLods: new Set([2]),
    });

    expect(snap2.dirtyLods).toEqual([2]);
    expect(snap2.lodBuckets[0]).toBe(snap1.lodBuckets[0]);
    expect(snap2.lodBuckets[1]).toBe(snap1.lodBuckets[1]);
    expect(snap2.lodBuckets[2]).not.toBe(snap1.lodBuckets[2]);
    expect(snap2.lodBuckets[2].revision).toBe(2);
    expect(snap2.totalDrawCalls).toBe(2);
    expect(snap2.activeEntities).toHaveLength(3);

    const lod2WithOverlap: GalaxyTilePayload = {
      ...lod2Tile,
      meshes: [
        ...lod2Tile.meshes,
        {
          ...lod0Tile.meshes[0]!,
          entityId: 'lod0-cloud-conf',
        },
      ],
    };
    resident.set('tile-2', lod2WithOverlap);
    const snap3 = buildHullBatchSnapshot(resident, 3, {
      previousSnapshot: snap2,
      dirtyLods: new Set([2]),
    });
    expect(snap3.dirtyLods).toEqual([2]);
    expect(snap3.lodBuckets[0]).toBe(snap2.lodBuckets[0]);
    expect(snap3.lodBuckets[2].ownedMeshIds).toEqual(['lod2-cav']);

    resident.delete('tile-0');
    const snap4 = buildHullBatchSnapshot(resident, 4, {
      previousSnapshot: snap3,
      dirtyLods: new Set([0]),
    });
    expect(snap4.dirtyLods).toEqual([0, 2]);
    expect(snap4.lodBuckets[2].ownedMeshIds).toEqual(['lod2-cav', 'lod0-cloud-conf']);
  });

  it('skips sub-threshold ellipsoids on LOD 0 (< 100 pc) and LOD 1 (< 20 pc) while retaining them in activeEntities and LOD 2', () => {
    expect(MIN_LOD0_ELLIPSOID_SEMI_AXIS_KPC).toBe(0.10);
    expect(MIN_LOD1_ELLIPSOID_SEMI_AXIS_KPC).toBe(0.02);

    const makeEll = (entityId: string, semiAxesKpc: [number, number, number]) => ({
      entityId,
      name: entityId,
      kindCode: GalaxyHullKindCode.MolecularCloud,
      confidenceCode: GALAXY_CONFIDENCE_CONFIRMED,
      characteristicRadiusPc: 10,
      centerKpc: [0, 0, 0] as [number, number, number],
      semiAxesKpc,
      quaternion: [0, 0, 0, 1] as [number, number, number, number],
    });

    const lod0Tile: GalaxyTilePayload = {
      version: 1,
      lod: 0,
      flags: 0,
      sourceDigestBitmask: GALAXY_SOURCE_BIT_MIVILLE_2017_CO,
      payloadCrc32: 1,
      meshes: [],
      ellipsoids: [
        makeEll('lod0-small', [0.09, 0.05, 0.03]),
        makeEll('lod0-large', [0.11, 0.05, 0.03]),
      ],
    };
    const lod1Tile: GalaxyTilePayload = {
      version: 1,
      lod: 1,
      flags: 0,
      sourceDigestBitmask: GALAXY_SOURCE_BIT_MIVILLE_2017_CO,
      payloadCrc32: 2,
      meshes: [],
      ellipsoids: [
        makeEll('lod1-tiny', [0.019, 0.01, 0.005]),
        makeEll('lod1-keep', [0.025, 0.015, 0.01]),
      ],
    };
    const lod2Tile: GalaxyTilePayload = {
      version: 1,
      lod: 2,
      flags: 0,
      sourceDigestBitmask: GALAXY_SOURCE_BIT_MIVILLE_2017_CO,
      payloadCrc32: 3,
      meshes: [],
      ellipsoids: [makeEll('lod2-tiny', [0.002, 0.002, 0.001])],
    };

    const resident = new Map<string, GalaxyTilePayload>([
      ['t0', lod0Tile],
      ['t1', lod1Tile],
      ['t2', lod2Tile],
    ]);
    const snapshot = buildHullBatchSnapshot(resident, 1);

    expect(snapshot.activeEntities.map((e) => e.entityId)).toEqual([
      'lod0-small',
      'lod0-large',
      'lod1-tiny',
      'lod1-keep',
      'lod2-tiny',
    ]);
    expect(snapshot.lodBuckets[0].ownedEllipsoidIds).toEqual(['lod0-large']);
    expect(snapshot.lodBuckets[1].ownedEllipsoidIds).toEqual(['lod1-keep']);
    expect(snapshot.lodBuckets[2].ownedEllipsoidIds).toEqual(['lod2-tiny']);
  });

  it('excludes unrendered sub-scale bulk LOD 0 clusters from activeEntities until LOD 1 / LOD 2 loads and allows LOD 1/2 hull rendering', () => {
    const makeEll = (entityId: string, kindCode: number, semiAxesKpc: [number, number, number]) => ({
      entityId,
      name: entityId,
      kindCode,
      confidenceCode: GALAXY_CONFIDENCE_CONFIRMED,
      characteristicRadiusPc: semiAxesKpc[0] * 1000,
      centerKpc: [0, 0, 0] as [number, number, number],
      semiAxesKpc,
      quaternion: [0, 0, 0, 1] as [number, number, number, number],
    });

    const bulkTinyCluster = makeEll('cluster-tombaugh-5', GalaxyHullKindCode.StellarCluster, [0.008, 0.006, 0.005]);
    const bulkTinyCloud = makeEll('hii-wise-tiny', GalaxyHullKindCode.HiiRegion, [0.015, 0.01, 0.008]);
    const bulkMidCloud = makeEll('co-miville-mid', GalaxyHullKindCode.MolecularCloud, [0.05, 0.03, 0.02]);
    const seedSmall = makeEll('canonical-seed-small', GalaxyHullKindCode.StellarCluster, [0.008, 0.006, 0.005]);
    const bulkLarge = makeEll('co-miville-large', GalaxyHullKindCode.MolecularCloud, [0.15, 0.1, 0.05]);

    const lod0Tile: GalaxyTilePayload = {
      version: 1,
      lod: 0,
      flags: 0,
      sourceDigestBitmask: GALAXY_SOURCE_BIT_MIVILLE_2017_CO,
      payloadCrc32: 1,
      meshes: [],
      ellipsoids: [bulkTinyCluster, bulkTinyCloud, bulkMidCloud, seedSmall, bulkLarge],
    };

    const resident = new Map<string, GalaxyTilePayload>([['t0', lod0Tile]]);
    const snapLod0Only = buildHullBatchSnapshot(resident, 1);
    expect(snapLod0Only.activeEntities.map((e) => e.entityId)).toEqual([
      'canonical-seed-small',
      'co-miville-large',
    ]);
    expect(snapLod0Only.lodBuckets[0].ownedEllipsoidIds).toEqual(['co-miville-large']);

    const lod1Tile: GalaxyTilePayload = {
      version: 1,
      lod: 1,
      flags: 0,
      sourceDigestBitmask: GALAXY_SOURCE_BIT_MIVILLE_2017_CO,
      payloadCrc32: 2,
      meshes: [],
      ellipsoids: [bulkMidCloud],
    };
    resident.set('t1', lod1Tile);
    const snapWithLod1 = buildHullBatchSnapshot(resident, 2, {
      previousSnapshot: snapLod0Only,
      dirtyLods: new Set([1]),
    });
    expect(snapWithLod1.activeEntities.map((e) => e.entityId)).toEqual([
      'co-miville-mid',
      'canonical-seed-small',
      'co-miville-large',
    ]);
    expect(snapWithLod1.lodBuckets[1].ownedEllipsoidIds).toEqual(['co-miville-mid']);

    const lod2Tile: GalaxyTilePayload = {
      version: 1,
      lod: 2,
      flags: 0,
      sourceDigestBitmask: GALAXY_SOURCE_BIT_MIVILLE_2017_CO,
      payloadCrc32: 3,
      meshes: [],
      ellipsoids: [bulkTinyCluster, bulkTinyCloud],
    };
    resident.set('t2', lod2Tile);
    const snapWithLod2 = buildHullBatchSnapshot(resident, 3, {
      previousSnapshot: snapWithLod1,
      dirtyLods: new Set([2]),
    });
    expect(snapWithLod2.activeEntities.map((e) => e.entityId)).toEqual([
      'cluster-tombaugh-5',
      'hii-wise-tiny',
      'co-miville-mid',
      'canonical-seed-small',
      'co-miville-large',
    ]);
    expect(snapWithLod2.lodBuckets[2].ownedEllipsoidIds).toEqual(['hii-wise-tiny']);

    resident.delete('t1');
    resident.delete('t2');
    const snapBackToLod0 = buildHullBatchSnapshot(resident, 4, {
      previousSnapshot: snapWithLod2,
      dirtyLods: new Set([1, 2]),
    });
    expect(snapBackToLod0.activeEntities.map((e) => e.entityId)).toEqual([
      'canonical-seed-small',
      'co-miville-large',
    ]);
  });
});
