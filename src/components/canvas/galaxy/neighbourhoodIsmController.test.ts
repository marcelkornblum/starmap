import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { GALAXY_CONFIDENCE_CONFIRMED } from '../../../config/galacticConstants';
import {
  clearGalaxyTileRepositoryCache,
  seedGalaxyShardsIndex,
  seedGalaxyTile,
} from '../../../data/galaxyTileRepository';
import {
  registerWebGLGpuTelemetry,
  resetDeviceTierRuntimeState,
} from '../../../services/deviceTierService';
import { useUIStore } from '../../../stores/useUIStore';
import type { GalaxyShardsIndexManifest } from '../../../types/galaxyShards';
import { GALAXY_SOURCE_BIT_ONEILL_LOCAL_BUBBLE } from '../../../utils/galaxyFieldCodec';
import { GalaxyHullKindCode, type GalaxyTilePayload } from '../../../utils/galaxyTileCodec';
import { NeighbourhoodIsmController } from './neighbourhoodIsmController';

function seedSingleEllipsoidManifest(
  entityId: string,
  name: string,
  centerKpc: readonly [number, number, number],
): GalaxyShardsIndexManifest {
  const payload: GalaxyTilePayload = {
    version: 1,
    lod: 2,
    flags: 0,
    sourceDigestBitmask: GALAXY_SOURCE_BIT_ONEILL_LOCAL_BUBBLE,
    payloadCrc32: 1,
    meshes: [],
    ellipsoids: [
      {
        entityId,
        name,
        kindCode: GalaxyHullKindCode.MolecularCloud,
        confidenceCode: GALAXY_CONFIDENCE_CONFIRMED,
        characteristicRadiusPc: 8,
        centerKpc,
        semiAxesKpc: [0.008, 0.005, 0.004],
        quaternion: [0, 0, 0, 1],
      },
    ],
  };
  const logicalPath = 'galaxy/shards/tile_2_0_0_0.bin';
  seedGalaxyTile(logicalPath, payload);
  const manifest: GalaxyShardsIndexManifest = {
    v: 1,
    generatedAt: '2026-01-01T00:00:00.000Z',
    sourceDigestBitmask: GALAXY_SOURCE_BIT_ONEILL_LOCAL_BUBBLE,
    totalEntities: 1,
    totalMeshes: 0,
    totalEllipsoids: 1,
    tiles: [
      {
        tileId: 'tile_2_0_0_0',
        lod: 2,
        logicalPath,
        boundsKpc: [-0.25, -0.25, -0.25, 0.25, 0.25, 0.25],
        meshCount: 0,
        ellipsoidCount: 1,
        byteLength: 128,
      },
    ],
  };
  seedGalaxyShardsIndex(manifest);
  return manifest;
}

describe('NeighbourhoodIsmController', () => {
  beforeEach(() => {
    clearGalaxyTileRepositoryCache();
    useUIStore.getState().resetUI();
    resetDeviceTierRuntimeState();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    clearGalaxyTileRepositoryCache();
    useUIStore.getState().resetUI();
    resetDeviceTierRuntimeState();
  });

  it('emits batch snapshots and active entities out of tickFrame via queueMicrotask and disposes cleanly', async () => {
    const manifest = seedSingleEllipsoidManifest('cloud-alpha', 'Cloud Alpha', [0.014, 0, 0]);
    const controller = new NeighbourhoodIsmController({ getMaxUploadsPerFrame: () => 4 });
    controller.setManifest(manifest);
    const onActiveChange = vi.fn();
    const onBatchChange = vi.fn();
    controller.setOnActiveEntitiesChange(onActiveChange);
    controller.setOnBatchSnapshotChange(onBatchChange);
    const invalidate = vi.fn();

    const group = new THREE.Group();
    const focus = new THREE.Vector3(0, 0, 0);
    controller.tickFrame(group, focus, 10, 35, 1, null, null, null, invalidate);

    expect(group.children.length).toBeGreaterThan(0);
    expect(onActiveChange).not.toHaveBeenCalled();
    expect(onBatchChange).not.toHaveBeenCalled();

    await Promise.resolve();

    expect(onActiveChange).toHaveBeenCalledTimes(1);
    expect(onBatchChange).toHaveBeenCalledTimes(1);
    expect(onBatchChange.mock.calls[0]?.[0]?.spatialGridPc.items.map((i: { entityId: string }) => i.entityId)).toEqual(['cloud-alpha']);

    controller.dispose();
    expect(group.children).toHaveLength(0);
  });

  it('preserves instanced hull visibility on constrained GPUs when pinned by URL slug', async () => {
    registerWebGLGpuTelemetry({ gpuRenderer: 'Google SwiftShader' });
    const manifest = seedSingleEllipsoidManifest('ism-orion-id', 'Orion Cloud', [0.002, 0, 0]);
    const controller = new NeighbourhoodIsmController({ getMaxUploadsPerFrame: () => 4 });
    controller.setManifest(manifest);

    const group = new THREE.Group();
    const focus = new THREE.Vector3(0, 0, 0);

    controller.tickFrame(group, focus, 10, 6.0, 1, null, null, null);
    await Promise.resolve();
    const instMesh = group.children.find((c): c is THREE.InstancedMesh => c instanceof THREE.InstancedMesh);
    expect(instMesh).toBeDefined();
    expect(instMesh?.visible).toBe(false);

    controller.tickFrame(group, focus, 10, 6.0, 1, 'orion-cloud', null, null);
    await Promise.resolve();
    expect(instMesh?.visible).toBe(true);

    controller.dispose();
  });
});
