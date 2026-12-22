import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  GALAXY_CONFIDENCE_CANDIDATE,
  GALAXY_CONFIDENCE_CONFIRMED,
  GALAXY_CONFIDENCE_PROJECTED,
} from '../../config/galacticConstants';
import * as galaxyTileSelectionModule from './galaxyTileSelection';
import {
  clearDataManifestCache,
  seedDataManifest,
} from '../../data/dataManifestRepository';
import {
  clearGalaxyTileRepositoryCache,
  seedGalaxyShardsIndex,
  seedGalaxyTile,
} from '../../data/galaxyTileRepository';
import type {
  GalaxyShardsIndexManifest,
  GalaxyShardTileDescriptor,
  GalaxyTileLod,
} from '../../types/galaxyShards';
import {
  GALAXY_SOURCE_BIT_MIVILLE_2017_CO,
} from '../../utils/galaxyFieldCodec';
import {
  encodeGalaxyTile,
  GalaxyHullKindCode,
  type GalaxyTileEllipsoidRecord,
  type GalaxyTileMeshBlock,
  type GalaxyTilePayload,
} from '../../utils/galaxyTileCodec';
import {
  GalaxyTileStreamer,
  MAX_GALAXY_HULL_DRAW_CALLS,
  MAX_RENDERABLE_ELLIPSOID_SEMI_AXIS_KPC,
  selectActiveTileIds,
} from './galaxyTileStreamer';

function makeDescriptor(
  tileId: string,
  lod: GalaxyTileLod,
  boundsKpc: readonly [number, number, number, number, number, number],
): GalaxyShardTileDescriptor {
  return {
    tileId,
    lod,
    logicalPath: `galaxy/shards/${tileId}.bin`,
    boundsKpc,
    meshCount: 1,
    ellipsoidCount: 1,
    byteLength: 256,
  };
}

function makeManifest(tiles: readonly GalaxyShardTileDescriptor[]): GalaxyShardsIndexManifest {
  return {
    v: 1,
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
  const positionsKpc = new Float32Array(vertexCount * 3);
  const normals = new Float32Array(vertexCount * 3);
  for (let i = 0; i < vertexCount; i++) {
    positionsKpc[i * 3] = i * 0.01;
    positionsKpc[i * 3 + 1] = (i % 2) * 0.01;
    normals[i * 3 + 2] = 1;
  }
  const indices = new Uint16Array([0, Math.min(1, vertexCount - 1), Math.min(2, vertexCount - 1)]);
  return {
    entityId,
    name: `Structure ${entityId}`,
    kindCode,
    confidenceCode,
    characteristicRadiusPc: 40,
    centerKpc: [0.1, 0.2, 0],
    positionsKpc,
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
    characteristicRadiusPc: 25,
    centerKpc: [0.3, -0.4, 0.05],
    semiAxesKpc: [0.12, 0.06, 0.04],
    quaternion: [0, 0, 0, 1],
  };
}

function makeTilePayload(
  lod: GalaxyTileLod,
  meshes: readonly GalaxyTileMeshBlock<Uint16Array>[],
  ellipsoids: readonly GalaxyTileEllipsoidRecord[],
): GalaxyTilePayload {
  return {
    version: 1,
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

  it('enforces LOD 0, LOD 1, and LOD 2 distance and spatial hysteresis without thrashing', () => {
    const manifest = makeManifest([
      makeDescriptor('lod0-near', 0, [8.0, 0, -1, 12.0, 4.0, 1]),
      makeDescriptor('lod0-far-border', 0, [9.2, 0, -1, 13.2, 4.0, 1]),
      makeDescriptor('lod1-inner', 1, [0.5, 0, -0.5, 1.5, 1.0, 0.5]),
      makeDescriptor('lod1-border', 1, [2.6, 0, -0.5, 3.6, 1.0, 0.5]),
      makeDescriptor('lod2-inner', 2, [0.2, 0, -0.1, 0.45, 0.25, 0.15]),
      makeDescriptor('lod2-border', 2, [0.7, 0, -0.1, 0.95, 0.25, 0.15]),
    ]);

    const active = new Set<string>();
    selectActiveTileIds(manifest, 0, 0, 0, 2.0, 15.0, active);
    expect(active.has('lod0-near')).toBe(true);
    expect(active.has('lod0-far-border')).toBe(false);
    expect(active.has('lod1-inner')).toBe(false);
    expect(active.has('lod2-inner')).toBe(false);

    selectActiveTileIds(manifest, 0, 0, 0, 2.0, 3.2, active);
    expect(active.has('lod1-inner')).toBe(true);
    expect(active.has('lod1-border')).toBe(false);
    expect(active.has('lod2-inner')).toBe(false);

    selectActiveTileIds(manifest, 0, 0, 0, 2.0, 3.65, active);
    expect(active.has('lod1-inner')).toBe(true);

    selectActiveTileIds(manifest, 0, 0, 0, 2.0, 3.8, active);
    expect(active.has('lod1-inner')).toBe(false);

    selectActiveTileIds(manifest, 0, 0, 0, 0.5, 0.85, active);
    expect(active.has('lod2-inner')).toBe(true);
    expect(active.has('lod2-border')).toBe(false);

    selectActiveTileIds(manifest, 0, 0, 0, 0.5, 0.98, active);
    expect(active.has('lod2-inner')).toBe(true);

    selectActiveTileIds(manifest, 0, 0, 0, 0.5, 1.05, active);
    expect(active.has('lod2-inner')).toBe(false);

    const spatialHysteresis = new Set<string>(['lod0-near']);
    selectActiveTileIds(manifest, -1.0, 0, 0, 4.0, 10.0, spatialHysteresis);
    expect(spatialHysteresis.has('lod0-near')).toBe(true);

    selectActiveTileIds(manifest, -2.0, 0, 0, 4.0, 10.0, spatialHysteresis);
    expect(spatialHysteresis.has('lod0-near')).toBe(false);

    const wideMacro = new Set<string>();
    selectActiveTileIds(manifest, 0, 0, 0, 10.0, 18.0, wideMacro);
    expect(wideMacro.has('lod0-far-border')).toBe(true);
  });

  it('queues nearest tiles first, throttles GPU uploads by maxGpuUploadsPerFrame, and aborts out-of-range fetches', async () => {
    const manifest = makeManifest([
      makeDescriptor('tile-far', 0, [5, 0, -1, 9, 4, 1]),
      makeDescriptor('tile-near', 0, [1, 0, -1, 5, 4, 1]),
      makeDescriptor('tile-mid', 0, [3, 0, -1, 7, 4, 1]),
    ]);
    seedGalaxyShardsIndex(manifest);
    seedDataManifest({
      v: 1,
      generatedAt: '2026-01-01T00:00:00.000Z',
      files: {
        'galaxy/shards/tile-near.bin': 'galaxy/shards/tile-near.bin',
        'galaxy/shards/tile-mid.bin': 'galaxy/shards/tile-mid.bin',
        'galaxy/shards/tile-far.bin': 'galaxy/shards/tile-far.bin',
      },
    });

    const requestedUrls: string[] = [];
    const signals = new Map<string, AbortSignal>();
    const resolvers = new Map<string, (res: Response) => void>();

    const fetchMock = vi.fn<typeof fetch>((url, init) => {
      const urlStr = String(url);
      requestedUrls.push(urlStr);
      if (init?.signal) {
        signals.set(urlStr, init.signal);
      }
      return new Promise<Response>((resolve, reject) => {
        resolvers.set(urlStr, resolve);
        init?.signal?.addEventListener(
          'abort',
          () => reject(new DOMException('Aborted', 'AbortError')),
          { once: true },
        );
      });
    });

    const streamer = new GalaxyTileStreamer({
      fetchImpl: fetchMock,
      getMaxUploadsPerFrame: () => 1,
    });

    streamer.tick(0, 0, 0, 4.0, 10.0);

    await vi.waitFor(() => expect(requestedUrls).toHaveLength(3));
    expect(requestedUrls).toEqual([
      '/data/galaxy/shards/tile-near.bin',
      '/data/galaxy/shards/tile-mid.bin',
      '/data/galaxy/shards/tile-far.bin',
    ]);

    const farSignal = signals.get('/data/galaxy/shards/tile-far.bin');
    expect(farSignal?.aborted).toBe(false);

    streamer.tick(-5.0, 0, 0, 4.0, 10.0);
    expect(farSignal?.aborted).toBe(true);

    const bytesNear = encodeGalaxyTile({
      lod: 0,
      sourceDigestBitmask: GALAXY_SOURCE_BIT_MIVILLE_2017_CO,
      meshes: [makeMesh('cloud-near')],
      ellipsoids: [],
    });
    const bytesMid = encodeGalaxyTile({
      lod: 0,
      sourceDigestBitmask: GALAXY_SOURCE_BIT_MIVILLE_2017_CO,
      meshes: [makeMesh('cloud-mid')],
      ellipsoids: [],
    });

    resolvers.get('/data/galaxy/shards/tile-near.bin')?.(
      new Response(toArrayBuffer(bytesNear), { status: 200 }),
    );
    resolvers.get('/data/galaxy/shards/tile-mid.bin')?.(
      new Response(toArrayBuffer(bytesMid), { status: 200 }),
    );

    await vi.waitFor(() => expect(streamer.getPendingUploadCount()).toBe(2));

    const frame1 = streamer.tick(-5.0, 0, 0, 4.0, 10.0);
    expect(frame1.uploadedTileIds).toEqual(['tile-near']);
    expect(frame1.changed).toBe(true);
    expect(streamer.getPendingUploadCount()).toBe(1);

    const frame2 = streamer.tick(-5.0, 0, 0, 4.0, 10.0);
    expect(frame2.uploadedTileIds).toEqual(['tile-mid']);
    expect(frame2.changed).toBe(true);
    expect(streamer.getPendingUploadCount()).toBe(0);

    const steady = streamer.tick(-5.0, 0, 0, 4.0, 10.0);
    expect(steady.changed).toBe(false);
    expect(steady.uploadedTileIds).toHaveLength(0);
    expect(steady.evictedTileIds).toHaveLength(0);
    expect(steady.batch).toBe(frame2.batch);

    const steady2 = streamer.tick(-5.0, 0, 0, 4.0, 10.0);
    expect(steady2.changed).toBe(false);
    expect(steady2.batch).toBe(frame2.batch);

    streamer.dispose();
  });

  it('caps total draw calls <= 24 across 60+ meshes and 500+ ellipsoids while deduplicating entities', () => {
    expect(MAX_GALAXY_HULL_DRAW_CALLS).toBe(24);

    const tiles: GalaxyShardTileDescriptor[] = [];
    const kinds = [
      GalaxyHullKindCode.MolecularCloud,
      GalaxyHullKindCode.HiiRegion,
      GalaxyHullKindCode.CavityBubble,
      GalaxyHullKindCode.SupernovaRemnant,
      GalaxyHullKindCode.StellarCluster,
      GalaxyHullKindCode.RadcliffeSpine,
      GalaxyHullKindCode.LocalIsmCloud,
    ];
    const confidences = [
      GALAXY_CONFIDENCE_CONFIRMED,
      GALAXY_CONFIDENCE_CANDIDATE,
      GALAXY_CONFIDENCE_PROJECTED,
    ];

    for (let t = 0; t < 4; t++) {
      const tileId = `tile-${t}`;
      const desc = makeDescriptor(tileId, 0, [-1, -1, -1, 1, 1, 1]);
      tiles.push(desc);

      const meshes: GalaxyTileMeshBlock<Uint16Array>[] = [];
      for (let m = 0; m < 18; m++) {
        const globalIdx = t * 18 + m;
        const kind = kinds[globalIdx % kinds.length] ?? GalaxyHullKindCode.MolecularCloud;
        const conf = confidences[globalIdx % confidences.length] ?? GALAXY_CONFIDENCE_CONFIRMED;
        meshes.push(makeMesh(`mesh-${globalIdx}`, kind, conf, 1800));
      }
      if (t > 0) {
        meshes.push(makeMesh('mesh-0', GalaxyHullKindCode.MolecularCloud, GALAXY_CONFIDENCE_CONFIRMED, 3));
      }

      const ellipsoids: GalaxyTileEllipsoidRecord[] = [];
      for (let e = 0; e < 140; e++) {
        const globalIdx = t * 140 + e;
        const kind = kinds[(globalIdx + 2) % kinds.length] ?? GalaxyHullKindCode.HiiRegion;
        const conf = confidences[globalIdx % confidences.length] ?? GALAXY_CONFIDENCE_CANDIDATE;
        ellipsoids.push(makeEllipsoid(`ell-${globalIdx}`, kind, conf));
      }
      if (t > 0) {
        ellipsoids.push(makeEllipsoid('ell-0', GalaxyHullKindCode.HiiRegion, GALAXY_CONFIDENCE_CANDIDATE));
      }

      seedGalaxyTile(desc.logicalPath, makeTilePayload(0, meshes, ellipsoids));
    }

    const manifest = makeManifest(tiles);
    seedGalaxyShardsIndex(manifest);

    const streamer = new GalaxyTileStreamer({
      getMaxUploadsPerFrame: () => 10,
    });
    streamer.tick(0, 0, 0, 4.0, 10.0);

    const batch = streamer.getBatchSnapshot();
    expect(batch.totalDrawCalls).toBeLessThanOrEqual(MAX_GALAXY_HULL_DRAW_CALLS);
    expect(batch.ellipsoidBatches).toHaveLength(2);
    expect(batch.ellipsoidBatches.map((b) => b.patternMode).sort()).toEqual([
      'cavity-hatch',
      'cloud-hachure',
    ]);

    const totalEllipsoidInstances = batch.ellipsoidBatches.reduce((sum, b) => sum + b.count, 0);
    expect(totalEllipsoidInstances).toBe(480);
    expect(batch.activeEntities).toHaveLength(72 + 560);

    const cloudBatch = batch.ellipsoidBatches.find((b) => b.patternMode === 'cloud-hachure');
    expect(cloudBatch).toBeDefined();
    expect(cloudBatch?.instanceMatrices.length).toBe((cloudBatch?.count ?? 0) * 16);
    expect(cloudBatch?.aConfidence.length).toBe(cloudBatch?.count ?? 0);

    streamer.dispose();
  });

  it('coalesces chunks via Uint32Array when vertex count would push draw calls above 24', () => {
    const tiles: GalaxyShardTileDescriptor[] = [];
    const meshes: GalaxyTileMeshBlock<Uint16Array>[] = [];
    for (let i = 0; i < 30; i++) {
      meshes.push(makeMesh(`huge-${i}`, GalaxyHullKindCode.MolecularCloud, GALAXY_CONFIDENCE_CONFIRMED, 50_000));
    }
    const desc = makeDescriptor('huge-tile', 0, [-1, -1, -1, 1, 1, 1]);
    tiles.push(desc);
    seedGalaxyTile(desc.logicalPath, makeTilePayload(0, meshes, [makeEllipsoid('huge-ell')]));
    seedGalaxyShardsIndex(makeManifest(tiles));

    const streamer = new GalaxyTileStreamer({ getMaxUploadsPerFrame: () => 4 });
    streamer.tick(0, 0, 0, 4.0, 10.0);

    const batch = streamer.getBatchSnapshot();
    expect(batch.totalDrawCalls).toBeLessThanOrEqual(MAX_GALAXY_HULL_DRAW_CALLS);
    expect(batch.meshChunks.some((chunk) => chunk.indices instanceof Uint32Array)).toBe(true);

    streamer.dispose();
  });

  it('fires eviction callbacks and disposes tracked GPU resources on eviction and dispose()', () => {
    const descA = makeDescriptor('tile-a', 0, [-1, -1, -1, 1, 1, 1]);
    const descB = makeDescriptor('tile-b', 0, [50, 50, -1, 52, 52, 1]);
    seedGalaxyTile(
      descA.logicalPath,
      makeTilePayload(0, [makeMesh('a-mesh')], [makeEllipsoid('a-ell')]),
    );
    seedGalaxyTile(
      descB.logicalPath,
      makeTilePayload(0, [makeMesh('b-mesh')], []),
    );
    seedGalaxyShardsIndex(makeManifest([descA, descB]));

    const evictedBatches: (readonly string[])[] = [];
    const gpuDisposeSpy = vi.fn();

    const streamer = new GalaxyTileStreamer({
      getMaxUploadsPerFrame: () => 4,
      onEvict: (ids) => {
        evictedBatches.push([...ids]);
      },
    });
    streamer.trackGpuResource({ dispose: gpuDisposeSpy });

    streamer.tick(0, 0, 0, 4.0, 10.0);
    expect(streamer.getBatchSnapshot().activeEntities.map((e) => e.entityId)).toEqual([
      'a-mesh',
      'a-ell',
    ]);

    const moveResult = streamer.tick(51, 51, 0, 4.0, 10.0);
    expect(moveResult.evictedTileIds).toEqual(['tile-a']);
    expect(evictedBatches).toEqual([['tile-a']]);
    expect(streamer.getBatchSnapshot().activeEntities.map((e) => e.entityId)).toEqual(['b-mesh']);

    streamer.dispose();
    expect(gpuDisposeSpy).toHaveBeenCalledTimes(1);
    expect(evictedBatches).toEqual([['tile-a'], ['tile-b']]);
    expect(streamer.getBatchSnapshot().totalDrawCalls).toBe(0);
  });

  it('tracks dirtyLods incrementally so uploading and evicting LOD 2 preserves LOD 0 bucket identity', () => {
    const descLod0 = makeDescriptor('tile_0_0_0', 0, [-2, -2, -1, 2, 2, 1]);
    const descLod2 = makeDescriptor('tile_2_0_0_0', 2, [-0.25, -0.25, -0.25, 0.25, 0.25, 0.25]);
    seedGalaxyTile(
      descLod0.logicalPath,
      makeTilePayload(0, [makeMesh('lod0-cloud')], [makeEllipsoid('lod0-ell')]),
    );
    seedGalaxyTile(
      descLod2.logicalPath,
      makeTilePayload(2, [makeMesh('lod2-cav', GalaxyHullKindCode.CavityBubble)], []),
    );
    seedGalaxyShardsIndex(makeManifest([descLod0, descLod2]));

    const streamer = new GalaxyTileStreamer({ getMaxUploadsPerFrame: () => 4 });

    const tickLod0Only = streamer.tick(0, 0, 0, 2.0, 14.5);
    expect(tickLod0Only.changed).toBe(true);
    expect(tickLod0Only.uploadedTileIds).toEqual(['tile_0_0_0']);
    const lod0BucketRef = tickLod0Only.batch.lodBuckets[0];
    expect(lod0BucketRef.drawCalls).toBe(2);

    const tickLod2Enter = streamer.tick(0, 0, 0, 1.0, 0.8);
    expect(tickLod2Enter.changed).toBe(true);
    expect(tickLod2Enter.uploadedTileIds).toEqual(['tile_2_0_0_0']);
    expect(tickLod2Enter.batch.dirtyLods).toEqual([2]);
    expect(tickLod2Enter.batch.lodBuckets[0]).toBe(lod0BucketRef);
    expect(tickLod2Enter.batch.lodBuckets[2].drawCalls).toBe(1);
    expect(tickLod2Enter.batch.totalDrawCalls).toBe(3);

    const tickLod2Exit = streamer.tick(0, 0, 0, 1.0, 1.2);
    expect(tickLod2Exit.changed).toBe(true);
    expect(tickLod2Exit.evictedTileIds).toEqual(['tile_2_0_0_0']);
    expect(tickLod2Exit.batch.dirtyLods).toEqual([2]);
    expect(tickLod2Exit.batch.lodBuckets[0]).toBe(lod0BucketRef);
    expect(tickLod2Exit.batch.lodBuckets[2].drawCalls).toBe(0);

    streamer.dispose();
  });

  it('excludes StellarCluster and unphysical > 0.45 kpc outlier ellipsoids from hull rendering while keeping activeEntities and firing onQueueReady', async () => {
    const desc = makeDescriptor('tile_outlier', 0, [-2, -2, -1, 2, 2, 1]);
    const clusterEll = makeEllipsoid('ngc-cluster', GalaxyHullKindCode.StellarCluster);
    const giantOutlierEll: GalaxyTileEllipsoidRecord = {
      ...makeEllipsoid('kinematic-outlier', GalaxyHullKindCode.MolecularCloud),
      semiAxesKpc: [MAX_RENDERABLE_ELLIPSOID_SEMI_AXIS_KPC + 0.5, 0.2, 0.1],
    };
    const validCloudEll = makeEllipsoid('valid-gmc', GalaxyHullKindCode.MolecularCloud);
    const encoded = encodeGalaxyTile({
      lod: 0,
      sourceDigestBitmask: GALAXY_SOURCE_BIT_MIVILLE_2017_CO,
      meshes: [],
      ellipsoids: [clusterEll, giantOutlierEll, validCloudEll],
    });

    seedDataManifest({
      v: 1,
      generatedAt: '2026-01-01T00:00:00.000Z',
      files: {
        'galaxy/shards/index.json': 'galaxy/shards/index.json',
        [desc.logicalPath]: desc.logicalPath,
      },
    });

    const onQueueReady = vi.fn();
    const fetchMock = vi.fn<typeof fetch>(async (url) => {
      const urlStr = String(url);
      if (urlStr.endsWith('index.json')) {
        return new Response(JSON.stringify(makeManifest([desc])), { status: 200 });
      }
      return new Response(toArrayBuffer(encoded), { status: 200 });
    });

    const streamer = new GalaxyTileStreamer({
      fetchImpl: fetchMock,
      getMaxUploadsPerFrame: () => 4,
      onQueueReady,
    });

    expect(streamer.tick(0, 0, 0, 3.0, 14.0).changed).toBe(false);
    await vi.waitFor(() => expect(onQueueReady).toHaveBeenCalledTimes(1));

    expect(streamer.tick(0, 0, 0, 3.0, 14.0).changed).toBe(false);
    await vi.waitFor(() => expect(onQueueReady).toHaveBeenCalledTimes(2));

    const uploaded = streamer.tick(0, 0, 0, 3.0, 14.0);
    expect(uploaded.changed).toBe(true);
    expect(uploaded.batch.activeEntities.map((e) => e.entityId)).toEqual([
      'ngc-cluster',
      'kinematic-outlier',
      'valid-gmc',
    ]);
    expect(uploaded.batch.ellipsoidBatches).toHaveLength(1);
    expect(uploaded.batch.ellipsoidBatches[0]?.count).toBe(1);

    streamer.dispose();
  });

  it('skips updateFrameSelection tile scans when manifest is unchanged and focus/aperture/distance stay within 0.02 kpc', () => {
    const desc = makeDescriptor('tile-cache', 0, [-1, -1, -1, 1, 1, 1]);
    seedGalaxyTile(desc.logicalPath, makeTilePayload(0, [makeMesh('m1')], []));
    seedGalaxyShardsIndex(makeManifest([desc]));

    const selectSpy = vi.spyOn(galaxyTileSelectionModule, 'selectActiveTileIds');
    const streamer = new GalaxyTileStreamer({ getMaxUploadsPerFrame: () => 4 });

    streamer.tick(0, 0, 0, 3.0, 14.0);
    expect(selectSpy).toHaveBeenCalledTimes(1);

    streamer.tick(0.01, -0.01, 0.005, 3.01, 14.01);
    expect(selectSpy).toHaveBeenCalledTimes(1);

    streamer.tick(0.03, 0, 0, 3.0, 14.0);
    expect(selectSpy).toHaveBeenCalledTimes(2);

    streamer.dispose();
  });
});
