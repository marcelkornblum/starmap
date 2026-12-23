import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  GALAXY_CONFIDENCE_CANDIDATE,
  GALAXY_CONFIDENCE_CONFIRMED,
  GALAXY_CONFIDENCE_PROJECTED,
} from '../../config/galacticConstants';
import { clearDataManifestCache, seedDataManifest } from '../../data/dataManifestRepository';
import {
  clearGalaxyTileRepositoryCache,
  seedGalaxyShardsIndex,
  seedGalaxyTile,
} from '../../data/galaxyTileRepository';
import {
  GALAXY_SHARDS_INDEX_VERSION,
  MAX_RENDERABLE_ELLIPSOID_SEMI_AXIS_PC,
  type GalaxyShardsIndexManifest,
  type GalaxyShardTileDescriptor,
  type GalaxyTileLod,
} from '../../types/galaxyShards';
import { GALAXY_SOURCE_BIT_MIVILLE_2017_CO } from '../../utils/galaxyFieldCodec';
import {
  GALAXY_TILE_VERSION,
  encodeGalaxyTile,
  GalaxyHullKindCode,
  type GalaxyTileEllipsoidRecord,
  type GalaxyTileMeshBlock,
  type GalaxyTilePayload,
} from '../../utils/galaxyTileCodec';
import { MAX_GALAXY_HULL_DRAW_CALLS } from './galaxyTileBatching';
import * as galaxyTileSelectionModule from './galaxyTileSelection';
import { GalaxyTileStreamer } from './galaxyTileStreamer';

function makeDescriptor(
  tileId: string,
  lod: GalaxyTileLod,
  bounds: readonly [number, number, number, number, number, number],
): GalaxyShardTileDescriptor {
  return {
    tileId,
    lod,
    logicalPath: `galaxy/shards/${tileId}.bin`,
    bounds,
    meshCount: 1,
    ellipsoidCount: 1,
    byteLength: 256,
  };
}

function makeManifest(tiles: readonly GalaxyShardTileDescriptor[]): GalaxyShardsIndexManifest {
  return {
    v: GALAXY_SHARDS_INDEX_VERSION,
    generatedAt: '2026-01-01T00:00:00.000Z',
    sourceDigestBitmask: GALAXY_SOURCE_BIT_MIVILLE_2017_CO,
    totalEntities: tiles.length * 2,
    totalMeshes: tiles.length,
    totalEllipsoids: tiles.length,
    tiles,
  };
}

function makeMesh(
  entityId: string,
  kindCode: number = GalaxyHullKindCode.MolecularCloud,
  confidenceCode: number = GALAXY_CONFIDENCE_CONFIRMED,
  vertexCount = 3,
): GalaxyTileMeshBlock<Uint16Array> {
  const positions = new Float32Array(vertexCount * 3);
  const normals = new Float32Array(vertexCount * 3);
  for (let i = 0; i < vertexCount; i++) {
    positions[i * 3] = i * 10;
    positions[i * 3 + 1] = (i % 2) * 10;
    normals[i * 3 + 2] = 1;
  }
  const indices = new Uint16Array([0, Math.min(1, vertexCount - 1), Math.min(2, vertexCount - 1)]);
  return {
    entityId,
    name: `Structure ${entityId}`,
    kindCode,
    confidenceCode,
    reticleType: kindCode === GalaxyHullKindCode.CavityBubble ? 'ism' : kindCode === GalaxyHullKindCode.SupernovaRemnant ? 'supernova-remnant' : kindCode === GalaxyHullKindCode.StellarCluster ? 'stellar-cluster' : 'nebula',
    isLandmark: false,
    isRenderEligible: kindCode !== GalaxyHullKindCode.StellarCluster,
    characteristicRadiusPc: 40,
    center: [100, 200, 0],
    positions,
    normals,
    indices,
  };
}

function makeEllipsoid(
  entityId: string,
  kindCode: number = GalaxyHullKindCode.HiiRegion,
  confidenceCode: number = GALAXY_CONFIDENCE_CANDIDATE,
): GalaxyTileEllipsoidRecord {
  return {
    entityId,
    name: `Ellipsoid ${entityId}`,
    kindCode,
    confidenceCode,
    reticleType: kindCode === GalaxyHullKindCode.CavityBubble ? 'ism' : kindCode === GalaxyHullKindCode.SupernovaRemnant ? 'supernova-remnant' : kindCode === GalaxyHullKindCode.StellarCluster ? 'stellar-cluster' : 'nebula',
    isLandmark: false,
    isRenderEligible: kindCode !== GalaxyHullKindCode.StellarCluster,
    characteristicRadiusPc: 120,
    center: [300, -400, 50],
    semiAxes: [120, 60, 40],
    quaternion: [0, 0, 0, 1],
  };
}

function makeTilePayload(
  lod: GalaxyTileLod,
  meshes: readonly GalaxyTileMeshBlock<Uint16Array>[],
  ellipsoids: readonly GalaxyTileEllipsoidRecord[],
): GalaxyTilePayload {
  return {
    version: GALAXY_TILE_VERSION,
    lod,
    flags: 0,
    sourceDigestBitmask: GALAXY_SOURCE_BIT_MIVILLE_2017_CO,
    payloadCrc32: 1,
    meshes,
    ellipsoids,
  };
}

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  const buffer = new ArrayBuffer(bytes.byteLength);
  new Uint8Array(buffer).set(bytes);
  return buffer;
}

describe('galaxyTileStreamer', () => {
  beforeEach(() => {
    clearGalaxyTileRepositoryCache();
    clearDataManifestCache();
    vi.restoreAllMocks();
  });

  it('queues nearest tiles first, drains all ready tiles per allowed LOD bucket (M4), and aborts out-of-range fetches', async () => {
    const manifest = makeManifest([
      makeDescriptor('lod0-far', 0, [8_000, 0, -1_000, 12_000, 4_000, 1_000]),
      makeDescriptor('lod0-near', 0, [1_000, 0, -1_000, 5_000, 4_000, 1_000]),
      makeDescriptor('lod0-mid', 0, [3_000, 0, -1_000, 7_000, 4_000, 1_000]),
      makeDescriptor('lod2-a', 2, [200, 0, -100, 450, 250, 100]),
    ]);
    seedGalaxyShardsIndex(manifest);
    seedDataManifest({
      v: 1,
      generatedAt: '2026-01-01T00:00:00.000Z',
      files: {
        'galaxy/shards/lod0-near.bin': 'galaxy/shards/lod0-near.bin',
        'galaxy/shards/lod0-mid.bin': 'galaxy/shards/lod0-mid.bin',
        'galaxy/shards/lod0-far.bin': 'galaxy/shards/lod0-far.bin',
        'galaxy/shards/lod2-a.bin': 'galaxy/shards/lod2-a.bin',
      },
    });

    const requestedUrls: string[] = [];
    const signals = new Map<string, AbortSignal>();
    const resolvers = new Map<string, (res: Response) => void>();
    const fetchMock = vi.fn<typeof fetch>((url, init) => {
      const urlStr = String(url);
      requestedUrls.push(urlStr);
      if (init?.signal) signals.set(urlStr, init.signal);
      return new Promise<Response>((resolve, reject) => {
        resolvers.set(urlStr, resolve);
        init?.signal?.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')), { once: true });
      });
    });

    const streamer = new GalaxyTileStreamer({ fetchImpl: fetchMock, getMaxBucketRebuildsPerFrame: () => 1 });
    streamer.tick(0, 0, 0, 4_000, 500);

    await vi.waitFor(() => expect(requestedUrls).toHaveLength(4));
    expect(requestedUrls[0]).toBe('/data/galaxy/shards/lod2-a.bin');
    expect(signals.get('/data/galaxy/shards/lod0-far.bin')?.aborted).toBe(false);

    streamer.tick(-3_000, 0, 0, 4_000, 500);
    expect(signals.get('/data/galaxy/shards/lod0-far.bin')?.aborted).toBe(true);

    const enc = (lod: GalaxyTileLod, id: string) =>
      toArrayBuffer(encodeGalaxyTile({ lod, sourceDigestBitmask: GALAXY_SOURCE_BIT_MIVILLE_2017_CO, meshes: [makeMesh(id)], ellipsoids: [] }));
    resolvers.get('/data/galaxy/shards/lod0-near.bin')?.(new Response(enc(0, 'cloud-near'), { status: 200 }));
    resolvers.get('/data/galaxy/shards/lod0-mid.bin')?.(new Response(enc(0, 'cloud-mid'), { status: 200 }));
    resolvers.get('/data/galaxy/shards/lod2-a.bin')?.(new Response(enc(2, 'cloud-lod2'), { status: 200 }));

    await vi.waitFor(() => expect(streamer.getPendingUploadCount()).toBe(3));

    // Frame 1: limit=1 LOD bucket rebuild -> nearest is lod2-a, defers both lod0 tiles
    const frame1 = streamer.tick(-3_000, 0, 0, 4_000, 500);
    expect(frame1.uploadedTileIds).toEqual(['lod2-a']);
    expect(streamer.getPendingUploadCount()).toBe(2);

    // Frame 2: limit=1 LOD bucket rebuild -> drains BOTH lod0-near AND lod0-mid together in the same rebuild!
    const frame2 = streamer.tick(-3_000, 0, 0, 4_000, 500);
    expect([...frame2.uploadedTileIds].sort()).toEqual(['lod0-mid', 'lod0-near']);
    expect(streamer.getPendingUploadCount()).toBe(0);

    const steady = streamer.tick(-3_000, 0, 0, 4_000, 500);
    expect(steady.changed).toBe(false);
    expect(steady.batch).toBe(frame2.batch);
    streamer.dispose();
  });

  it('caps resident tiles via getMaxResidentTiles keeping nearest descriptors', () => {
    const d1 = makeDescriptor('near', 2, [10, 0, -50, 20, 10, 50]);
    const d2 = makeDescriptor('mid', 2, [100, 0, -50, 120, 10, 50]);
    const d3 = makeDescriptor('far', 2, [200, 0, -50, 220, 10, 50]);
    for (const d of [d1, d2, d3]) seedGalaxyTile(d.logicalPath, makeTilePayload(2, [makeMesh(d.tileId)], []));
    seedGalaxyShardsIndex(makeManifest([d3, d2, d1]));

    const streamer = new GalaxyTileStreamer({
      getMaxBucketRebuildsPerFrame: () => 2,
      getMaxResidentTiles: () => 2,
      maxSelectionRadiusPc: 400,
    });
    const res = streamer.tick(0, 0, 0, 200, 50);
    expect([...res.uploadedTileIds].sort()).toEqual(['mid', 'near']);
    streamer.dispose();
  });

  it('caps total draw calls <= 24 across 60+ meshes and 500+ ellipsoids while deduplicating entities', () => {
    const tiles: GalaxyShardTileDescriptor[] = [];
    const kinds = [
      GalaxyHullKindCode.MolecularCloud, GalaxyHullKindCode.HiiRegion, GalaxyHullKindCode.CavityBubble,
      GalaxyHullKindCode.SupernovaRemnant, GalaxyHullKindCode.StellarCluster, GalaxyHullKindCode.RadcliffeSpine,
      GalaxyHullKindCode.LocalIsmCloud,
    ];
    const confidences = [GALAXY_CONFIDENCE_CONFIRMED, GALAXY_CONFIDENCE_CANDIDATE, GALAXY_CONFIDENCE_PROJECTED];
    for (let t = 0; t < 4; t++) {
      const desc = makeDescriptor(`tile-${t}`, 0, [-1_000, -1_000, -1_000, 1_000, 1_000, 1_000]);
      tiles.push(desc);
      const meshes: GalaxyTileMeshBlock<Uint16Array>[] = [];
      for (let m = 0; m < 18; m++) {
        const idx = t * 18 + m;
        meshes.push(makeMesh(`mesh-${idx}`, kinds[idx % kinds.length] ?? GalaxyHullKindCode.MolecularCloud, confidences[idx % confidences.length] ?? GALAXY_CONFIDENCE_CONFIRMED, 1_800));
      }
      if (t > 0) meshes.push(makeMesh('mesh-0', GalaxyHullKindCode.MolecularCloud, GALAXY_CONFIDENCE_CONFIRMED, 3));
      const ellipsoids: GalaxyTileEllipsoidRecord[] = [];
      for (let e = 0; e < 140; e++) {
        const idx = t * 140 + e;
        ellipsoids.push(makeEllipsoid(`ell-${idx}`, kinds[(idx + 2) % kinds.length] ?? GalaxyHullKindCode.HiiRegion, confidences[idx % confidences.length] ?? GALAXY_CONFIDENCE_CANDIDATE));
      }
      if (t > 0) ellipsoids.push(makeEllipsoid('ell-0', GalaxyHullKindCode.HiiRegion, GALAXY_CONFIDENCE_CANDIDATE));
      seedGalaxyTile(desc.logicalPath, makeTilePayload(0, meshes, ellipsoids));
    }
    seedGalaxyShardsIndex(makeManifest(tiles));
    const streamer = new GalaxyTileStreamer({ getMaxBucketRebuildsPerFrame: () => 2 });
    streamer.tick(0, 0, 0, 4_000, 10_000);
    const batch = streamer.getBatchSnapshot();
    expect(batch.totalDrawCalls).toBeLessThanOrEqual(MAX_GALAXY_HULL_DRAW_CALLS);
    expect(batch.ellipsoidBatches).toHaveLength(2);
    expect(batch.ellipsoidBatches.reduce((s, b) => s + b.count, 0)).toBe(480);
    expect(batch.activeEntities).toHaveLength(72 + 560);
    streamer.dispose();
  });

  it('coalesces chunks via Uint32Array when vertex count would push draw calls above 24', () => {
    const meshes: GalaxyTileMeshBlock<Uint16Array>[] = [];
    for (let i = 0; i < 30; i++) meshes.push(makeMesh(`huge-${i}`, GalaxyHullKindCode.MolecularCloud, GALAXY_CONFIDENCE_CONFIRMED, 50_000));
    const desc = makeDescriptor('huge-tile', 0, [-1_000, -1_000, -1_000, 1_000, 1_000, 1_000]);
    seedGalaxyTile(desc.logicalPath, makeTilePayload(0, meshes, [makeEllipsoid('huge-ell')]));
    seedGalaxyShardsIndex(makeManifest([desc]));
    const streamer = new GalaxyTileStreamer({ getMaxBucketRebuildsPerFrame: () => 2 });
    streamer.tick(0, 0, 0, 4_000, 10_000);
    const batch = streamer.getBatchSnapshot();
    expect(batch.totalDrawCalls).toBeLessThanOrEqual(MAX_GALAXY_HULL_DRAW_CALLS);
    expect(batch.meshChunks.some((c) => c.indices instanceof Uint32Array)).toBe(true);
    streamer.dispose();
  });

  it('fires eviction callbacks and preserves untouched LOD bucket identity incrementally', () => {
    const descA = makeDescriptor('tile-a', 0, [-1_000, -1_000, -1_000, 1_000, 1_000, 1_000]);
    const descB = makeDescriptor('tile-b', 0, [50_000, 50_000, -1_000, 52_000, 52_000, 1_000]);
    const descLod2 = makeDescriptor('tile-lod2', 2, [-250, -250, -250, 250, 250, 250]);
    seedGalaxyTile(descA.logicalPath, makeTilePayload(0, [makeMesh('a-mesh')], [makeEllipsoid('a-ell')]));
    seedGalaxyTile(descB.logicalPath, makeTilePayload(0, [makeMesh('b-mesh')], []));
    seedGalaxyTile(descLod2.logicalPath, makeTilePayload(2, [makeMesh('lod2-cav', GalaxyHullKindCode.CavityBubble)], []));
    seedGalaxyShardsIndex(makeManifest([descA, descB, descLod2]));

    const evictedBatches: (readonly string[])[] = [];
    const streamer = new GalaxyTileStreamer({ getMaxBucketRebuildsPerFrame: () => 2, onEvict: (ids) => evictedBatches.push([...ids]) });
    const t0 = streamer.tick(0, 0, 0, 2_000, 14_500);
    const lod0Ref = t0.batch.lodBuckets[0];
    const t1 = streamer.tick(0, 0, 0, 1_000, 800);
    expect(t1.batch.dirtyLods).toEqual([2]);
    expect(t1.batch.lodBuckets[0]).toBe(lod0Ref);

    const t2 = streamer.tick(51_000, 51_000, 0, 4_000, 10_000);
    expect([...t2.evictedTileIds].sort()).toEqual(['tile-a', 'tile-lod2']);
    expect(streamer.getBatchSnapshot().activeEntities.map((e) => e.entityId)).toEqual(['b-mesh']);
    streamer.dispose();
    expect(evictedBatches[evictedBatches.length - 1]).toEqual(['tile-b']);
  });

  it('excludes non-render-eligible StellarCluster and > 450 pc outlier ellipsoids while firing onQueueReady', async () => {
    const desc = makeDescriptor('tile_outlier', 0, [-2_000, -2_000, -1_000, 2_000, 2_000, 1_000]);
    const clusterEll = makeEllipsoid('ngc-cluster', GalaxyHullKindCode.StellarCluster);
    const giantOutlierEll: GalaxyTileEllipsoidRecord = {
      ...makeEllipsoid('kinematic-outlier', GalaxyHullKindCode.MolecularCloud),
      isRenderEligible: false,
      semiAxes: [MAX_RENDERABLE_ELLIPSOID_SEMI_AXIS_PC + 500, 200, 100],
    };
    const validCloudEll = makeEllipsoid('valid-gmc', GalaxyHullKindCode.MolecularCloud);
    const encoded = encodeGalaxyTile({ lod: 0, sourceDigestBitmask: GALAXY_SOURCE_BIT_MIVILLE_2017_CO, meshes: [], ellipsoids: [clusterEll, giantOutlierEll, validCloudEll] });
    seedDataManifest({ v: 1, generatedAt: '2026-01-01T00:00:00.000Z', files: { 'galaxy/shards/index.json': 'galaxy/shards/index.json', [desc.logicalPath]: desc.logicalPath } });
    const onQueueReady = vi.fn();
    const fetchMock = vi.fn<typeof fetch>(async (url) =>
      String(url).endsWith('index.json')
        ? new Response(JSON.stringify(makeManifest([desc])), { status: 200 })
        : new Response(toArrayBuffer(encoded), { status: 200 }),
    );
    const streamer = new GalaxyTileStreamer({ fetchImpl: fetchMock, getMaxBucketRebuildsPerFrame: () => 2, onQueueReady });
    expect(streamer.tick(0, 0, 0, 3_000, 14_000).changed).toBe(false);
    await vi.waitFor(() => expect(onQueueReady).toHaveBeenCalledTimes(1));
    expect(streamer.tick(0, 0, 0, 3_000, 14_000).changed).toBe(false);
    await vi.waitFor(() => expect(onQueueReady).toHaveBeenCalledTimes(2));
    const uploaded = streamer.tick(0, 0, 0, 3_000, 14_000);
    expect(uploaded.changed).toBe(true);
    expect(uploaded.batch.activeEntities.map((e) => e.entityId)).toEqual(['ngc-cluster', 'kinematic-outlier', 'valid-gmc']);
    expect(uploaded.batch.ellipsoidBatches[0]?.count).toBe(1);
    streamer.dispose();
  });

  it('skips selection scans within selectionEpsilonPc (20 pc default)', () => {
    const desc = makeDescriptor('tile-cache', 0, [-1_000, -1_000, -1_000, 1_000, 1_000, 1_000]);
    seedGalaxyTile(desc.logicalPath, makeTilePayload(0, [makeMesh('m1')], []));
    seedGalaxyShardsIndex(makeManifest([desc]));
    const selectSpy = vi.spyOn(galaxyTileSelectionModule, 'selectActiveTileIds');
    const streamer = new GalaxyTileStreamer({ getMaxBucketRebuildsPerFrame: () => 2 });
    streamer.tick(0, 0, 0, 3_000, 14_000);
    expect(selectSpy).toHaveBeenCalledTimes(1);
    streamer.tick(10, -10, 5, 3_010, 14_010);
    expect(selectSpy).toHaveBeenCalledTimes(1);
    streamer.tick(30, 0, 0, 3_000, 14_000);
    expect(selectSpy).toHaveBeenCalledTimes(2);
    streamer.dispose();
  });

  it('seeds drainUploadQueue allowed LODs from evicted dirty LODs so rebuilds stay within limit', async () => {
    const descLod0Old = makeDescriptor('lod0-old', 0, [-1_000, -1_000, -1_000, 1_000, 1_000, 1_000]);
    const descLod2New = makeDescriptor('lod2-new', 2, [49_900, -100, -100, 50_100, 100, 100]);
    const descLod0New = makeDescriptor('lod0-new', 0, [50_200, -500, -500, 51_200, 500, 500]);
    seedGalaxyTile(descLod0Old.logicalPath, makeTilePayload(0, [makeMesh('old-m')], []));
    seedGalaxyTile(descLod2New.logicalPath, makeTilePayload(2, [makeMesh('lod2-m')], []));
    seedGalaxyTile(descLod0New.logicalPath, makeTilePayload(0, [makeMesh('lod0-m')], []));
    seedGalaxyShardsIndex(makeManifest([descLod0Old, descLod2New, descLod0New]));

    const streamer = new GalaxyTileStreamer({ getMaxBucketRebuildsPerFrame: () => 1 });
    streamer.tick(0, 0, 0, 4_000, 500);
    // Focus jumps so lod0-old is evicted (dirtying LOD 0). lod2-new is closer (dist 0) than lod0-new (dist 200).
    const jump = streamer.tick(50_000, 0, 0, 4_000, 500);
    expect(jump.evictedTileIds).toEqual(['lod0-old']);
    // Limit=1 and LOD 0 is already dirty from eviction, so lod0-new rebuilds in LOD 0 while lod2-new defers.
    expect(jump.uploadedTileIds).toEqual(['lod0-new']);
    expect(jump.batch.dirtyLods).toEqual([0]);
    expect(streamer.getPendingUploadCount()).toBe(1);

    const next = streamer.tick(50_000, 0, 0, 4_000, 500);
    expect(next.uploadedTileIds).toEqual(['lod2-new']);
    expect(next.batch.dirtyLods).toEqual([2]);
    streamer.dispose();
  });
});
