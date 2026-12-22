import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  GALAXY_CONFIDENCE_CANDIDATE,
  GALAXY_CONFIDENCE_CONFIRMED,
} from '../../config/galacticConstants';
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
  GALAXY_SOURCE_BIT_ONEILL_LOCAL_BUBBLE,
} from '../../utils/galaxyFieldCodec';
import {
  encodeGalaxyTile,
  GalaxyHullKindCode,
  type GalaxyTileEllipsoidRecord,
  type GalaxyTileMeshBlock,
  type GalaxyTilePayload,
} from '../../utils/galaxyTileCodec';
import * as galaxyTileSelection from './galaxyTileSelection';
import {
  NeighbourhoodIsmStreamer,
  selectNeighbourhoodLod2TileIds,
} from './neighbourhoodIsmStreamer';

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
    sourceDigestBitmask: GALAXY_SOURCE_BIT_ONEILL_LOCAL_BUBBLE,
    totalEntities: tiles.length * 2,
    totalMeshes: tiles.length,
    totalEllipsoids: tiles.length,
    tiles,
  };
}

function makeMesh(
  entityId: string,
  kindCode: number = GalaxyHullKindCode.CavityBubble,
): GalaxyTileMeshBlock<Uint16Array> {
  return {
    entityId,
    name: `Mesh ${entityId}`,
    kindCode,
    confidenceCode: GALAXY_CONFIDENCE_CONFIRMED,
    characteristicRadiusPc: 40,
    centerKpc: [0.05, 0.02, 0],
    positionsKpc: new Float32Array([0, 0, 0, 0.04, 0, 0, 0, 0.04, 0]),
    normals: new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1]),
    indices: new Uint16Array([0, 1, 2]),
  };
}

function makeEllipsoid(
  entityId: string,
  kindCode: number = GalaxyHullKindCode.LocalIsmCloud,
): GalaxyTileEllipsoidRecord {
  return {
    entityId,
    name: `Ellipsoid ${entityId}`,
    kindCode,
    confidenceCode: GALAXY_CONFIDENCE_CANDIDATE,
    characteristicRadiusPc: 25,
    centerKpc: [0.1, -0.05, 0.01],
    semiAxesKpc: [0.05, 0.03, 0.02],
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
    sourceDigestBitmask: GALAXY_SOURCE_BIT_ONEILL_LOCAL_BUBBLE,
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

describe('neighbourhoodIsmStreamer', () => {
  beforeEach(() => {
    clearGalaxyTileRepositoryCache();
    clearDataManifestCache();
    vi.restoreAllMocks();
  });

  it('selects strictly LOD 2 tiles with 0.32 kpc shell context, 0.55 kpc ceiling, and 1.15 hysteresis', () => {
    const manifest = makeManifest([
      makeDescriptor('lod0-origin', 0, [-0.5, -0.5, -0.5, 0.5, 0.5, 0.5]),
      makeDescriptor('lod1-origin', 1, [-0.5, -0.5, -0.5, 0.5, 0.5, 0.5]),
      makeDescriptor('lod2-shell', 2, [0.2, -0.1, -0.1, 0.35, 0.1, 0.1]),
      makeDescriptor('lod2-hyst', 2, [0.35, -0.1, -0.1, 0.45, 0.1, 0.1]),
      makeDescriptor('lod2-horizon', 2, [0.54, -0.1, -0.1, 0.64, 0.1, 0.1]),
      makeDescriptor('lod2-beyond', 2, [0.7, -0.1, -0.1, 0.85, 0.1, 0.1]),
    ]);

    const active = new Set<string>(['lod0-origin', 'lod1-origin', 'lod2-hyst']);
    selectNeighbourhoodLod2TileIds(manifest, 0, 0, 0, 28, active);

    expect(active.has('lod0-origin')).toBe(false);
    expect(active.has('lod1-origin')).toBe(false);
    expect(active.has('lod2-shell')).toBe(true);
    expect(active.has('lod2-hyst')).toBe(true);
    expect(active.has('lod2-horizon')).toBe(false);
    expect(active.has('lod2-beyond')).toBe(false);

    selectNeighbourhoodLod2TileIds(manifest, -50, 0, 0, 28, active);
    expect(active.has('lod2-hyst')).toBe(false);

    selectNeighbourhoodLod2TileIds(manifest, 0, 0, 0, 1200, active);
    expect(active.has('lod2-horizon')).toBe(true);
    expect(active.has('lod2-beyond')).toBe(false);
  });

  it('streams LOD 2 tiles nearest-first, respects upload budget, evicts on move, and aborts on dispose', async () => {
    const descNear = makeDescriptor('lod2-near', 2, [-0.05, -0.05, -0.05, 0.05, 0.05, 0.05]);
    const descMid = makeDescriptor('lod2-mid', 2, [0.18, -0.05, -0.05, 0.25, 0.05, 0.05]);
    const descLod0 = makeDescriptor('lod0-skip', 0, [-0.5, -0.5, -0.5, 0.5, 0.5, 0.5]);
    const manifest = makeManifest([descLod0, descMid, descNear]);

    const nearBytes = encodeGalaxyTile({
      lod: 2,
      sourceDigestBitmask: GALAXY_SOURCE_BIT_ONEILL_LOCAL_BUBBLE,
      meshes: [makeMesh('cav-near')],
      ellipsoids: [makeEllipsoid('ell-near')],
    });
    const midBytes = encodeGalaxyTile({
      lod: 2,
      sourceDigestBitmask: GALAXY_SOURCE_BIT_ONEILL_LOCAL_BUBBLE,
      meshes: [makeMesh('cluster-skip', GalaxyHullKindCode.StellarCluster)],
      ellipsoids: [makeEllipsoid('ell-mid')],
    });

    seedDataManifest({
      v: 1,
      generatedAt: '2026-01-01T00:00:00.000Z',
      files: {
        'galaxy/shards/index.json': 'galaxy/shards/index.json',
        [descNear.logicalPath]: descNear.logicalPath,
        [descMid.logicalPath]: descMid.logicalPath,
      },
    });

    const requestedUrls: string[] = [];
    const fetchMock = vi.fn(async (input: RequestInfo | URL): Promise<Response> => {
      const url = String(input);
      requestedUrls.push(url);
      if (url.endsWith('index.json')) {
        return new Response(JSON.stringify(manifest), { status: 200 });
      }
      if (url.includes('lod2-near')) {
        return new Response(toArrayBuffer(nearBytes), { status: 200 });
      }
      return new Response(toArrayBuffer(midBytes), { status: 200 });
    });

    const onQueueReady = vi.fn();
    const onEvict = vi.fn();
    const trackedDispose = vi.fn();
    const streamer = new NeighbourhoodIsmStreamer({
      fetchImpl: fetchMock,
      getMaxUploadsPerFrame: () => 1,
      onQueueReady,
      onEvict,
    });
    streamer.trackGpuResource({ dispose: trackedDispose });

    const first = streamer.tick(0, 0, 0, 28);
    expect(first.changed).toBe(false);

    await vi.waitFor(() => expect(onQueueReady).toHaveBeenCalledTimes(1));

    const second = streamer.tick(0, 0, 0, 28);
    expect(second.changed).toBe(false);

    await vi.waitFor(() => expect(streamer.getPendingUploadCount()).toBe(2));
    expect(requestedUrls.some((u) => u.includes('lod0-skip'))).toBe(false);
    expect(requestedUrls[1]).toContain('lod2-near');

    const upload1 = streamer.tick(0, 0, 0, 28);
    expect(upload1.changed).toBe(true);
    expect(upload1.uploadedTileIds).toEqual(['lod2-near']);
    expect(upload1.batch.activeIsmEntities.map((e) => e.entityId).sort()).toEqual([
      'cav-near',
      'ell-near',
    ]);
    expect(upload1.batch.spatialGridPc.itemCount).toBe(2);

    const upload2 = streamer.tick(0, 0, 0, 28);
    expect(upload2.changed).toBe(true);
    expect(upload2.uploadedTileIds).toEqual(['lod2-mid']);
    expect(upload2.batch.activeIsmEntities.map((e) => e.entityId)).not.toContain('cluster-skip');
    expect(upload2.batch.spatialGridPc.itemCount).toBe(3);

    const evictTick = streamer.tick(-600, 0, 0, 28);
    expect(evictTick.changed).toBe(true);
    expect([...evictTick.evictedTileIds].sort()).toEqual(['lod2-mid', 'lod2-near']);
    expect(onEvict).toHaveBeenCalledTimes(1);
    expect(evictTick.batch.totalDrawCalls).toBe(0);
    expect(evictTick.batch.spatialGridPc.itemCount).toBe(0);

    streamer.dispose();
    expect(trackedDispose).toHaveBeenCalledTimes(1);
  });

  it('aborts pending async tile fetches on dispose without invoking onQueueReady', async () => {
    const desc = makeDescriptor('lod2-slow', 2, [-0.05, -0.05, -0.05, 0.05, 0.05, 0.05]);
    const manifest = makeManifest([desc]);
    seedGalaxyShardsIndex(manifest);
    seedDataManifest({
      v: 1,
      generatedAt: '2026-01-01T00:00:00.000Z',
      files: {
        [desc.logicalPath]: desc.logicalPath,
      },
    });

    let capturedSignal: AbortSignal | undefined;
    const fetchMock = vi.fn((_input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
      capturedSignal = init?.signal ?? undefined;
      return new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => {
          reject(new DOMException('Aborted', 'AbortError'));
        });
      });
    });

    const onQueueReady = vi.fn();
    const onError = vi.fn();
    const streamer = new NeighbourhoodIsmStreamer({
      manifest,
      fetchImpl: fetchMock,
      onQueueReady,
      onError,
    });

    streamer.tick(0, 0, 0, 28);
    await vi.waitFor(() => expect(capturedSignal).toBeDefined());
    expect(capturedSignal?.aborted).toBe(false);

    streamer.dispose();
    expect(capturedSignal?.aborted).toBe(true);
    await Promise.resolve();
    expect(onQueueReady).not.toHaveBeenCalled();
    expect(onError).not.toHaveBeenCalled();

    const cachedDesc = makeDescriptor('lod2-cached', 2, [-0.05, -0.05, -0.05, 0.05, 0.05, 0.05]);
    seedGalaxyTile(cachedDesc.logicalPath, makeTilePayload(2, [makeMesh('cached-cav')], []));
    const afterDispose = streamer.tick(0, 0, 0, 28);
    expect(afterDispose.changed).toBe(false);
  });

  it('streams 320-500 pc LOD 2 tiles when cameraDistancePc is zoomed out', () => {
    const manifest = makeManifest([
      makeDescriptor('lod2-380pc', 2, [0.38, -0.05, -0.05, 0.45, 0.05, 0.05]),
      makeDescriptor('lod2-500pc', 2, [0.5, -0.05, -0.05, 0.58, 0.05, 0.05]),
      makeDescriptor('lod2-700pc', 2, [0.7, -0.05, -0.05, 0.8, 0.05, 0.05]),
    ]);

    const activeNear = new Set<string>();
    selectNeighbourhoodLod2TileIds(manifest, 0, 0, 0, 28, activeNear, 40);
    expect(activeNear.has('lod2-380pc')).toBe(false);
    expect(activeNear.has('lod2-500pc')).toBe(false);

    const activeMid = new Set<string>();
    selectNeighbourhoodLod2TileIds(manifest, 0, 0, 0, 28, activeMid, 380);
    expect(activeMid.has('lod2-380pc')).toBe(true);
    expect(activeMid.has('lod2-500pc')).toBe(false);

    const activeFar = new Set<string>();
    selectNeighbourhoodLod2TileIds(manifest, 0, 0, 0, 28, activeFar, 500);
    expect(activeFar.has('lod2-380pc')).toBe(true);
    expect(activeFar.has('lod2-500pc')).toBe(true);
    expect(activeFar.has('lod2-700pc')).toBe(false);
  });

  it('skips selection evaluation when focus, aperture, and cameraDistancePc move <= 0.25 pc', () => {
    const desc = makeDescriptor('lod2-origin', 2, [-0.1, -0.1, -0.1, 0.1, 0.1, 0.1]);
    seedGalaxyTile(desc.logicalPath, makeTilePayload(2, [makeMesh('cav-origin')], []));
    const manifest = makeManifest([desc]);
    const streamer = new NeighbourhoodIsmStreamer({ manifest });
    const distanceSpy = vi.spyOn(galaxyTileSelection, 'distanceToAabbKpc');

    streamer.tick(0, 0, 0, 28, 40);
    expect(distanceSpy).toHaveBeenCalled();

    distanceSpy.mockClear();
    streamer.tick(0.2, -0.1, 0.15, 28.2, 40.25);
    expect(distanceSpy).not.toHaveBeenCalled();

    streamer.tick(0.3, 0, 0, 28, 40);
    expect(distanceSpy).toHaveBeenCalled();
    streamer.dispose();
  });

  it('caps resident tiles to getMaxResidentTiles nearest tiles without fetch/evict thrashing', () => {
    const d1 = makeDescriptor('lod2-t1', 2, [0.02, -0.02, -0.02, 0.04, 0.02, 0.02]);
    const d2 = makeDescriptor('lod2-t2', 2, [0.08, -0.02, -0.02, 0.1, 0.02, 0.02]);
    const d3 = makeDescriptor('lod2-t3', 2, [0.15, -0.02, -0.02, 0.18, 0.02, 0.02]);
    const d4 = makeDescriptor('lod2-t4', 2, [0.22, -0.02, -0.02, 0.25, 0.02, 0.02]);
    seedGalaxyTile(d1.logicalPath, makeTilePayload(2, [makeMesh('m1')], []));
    seedGalaxyTile(d2.logicalPath, makeTilePayload(2, [makeMesh('m2')], []));
    seedGalaxyTile(d3.logicalPath, makeTilePayload(2, [makeMesh('m3')], []));
    seedGalaxyTile(d4.logicalPath, makeTilePayload(2, [makeMesh('m4')], []));

    const onEvict = vi.fn();
    const streamer = new NeighbourhoodIsmStreamer({
      manifest: makeManifest([d4, d2, d1, d3]),
      getMaxUploadsPerFrame: () => 8,
      getMaxResidentTiles: () => 2,
      onEvict,
    });

    const first = streamer.tick(0, 0, 0, 28, 40);
    expect(first.changed).toBe(true);
    expect([...first.uploadedTileIds].sort()).toEqual(['lod2-t1', 'lod2-t2']);
    expect(onEvict).not.toHaveBeenCalled();

    const steady = streamer.tick(0.5, 0, 0, 28, 40);
    expect(steady.changed).toBe(false);
    expect(onEvict).not.toHaveBeenCalled();

    const shifted = streamer.tick(230, 0, 0, 28, 40);
    expect(shifted.changed).toBe(true);
    expect([...shifted.evictedTileIds].sort()).toEqual(['lod2-t1', 'lod2-t2']);
    expect([...shifted.uploadedTileIds].sort()).toEqual(['lod2-t3', 'lod2-t4']);
    expect(onEvict).toHaveBeenCalledTimes(1);

    streamer.dispose();
  });
});
