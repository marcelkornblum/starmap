import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { GALAXY_CONFIDENCE_CONFIRMED } from '../../../config/galacticConstants';
import {
  clearGalaxyTileRepositoryCache,
  seedGalaxyTile,
} from '../../../data/galaxyTileRepository';
import {
  registerWebGLGpuTelemetry,
  resetDeviceTierRuntimeState,
} from '../../../services/deviceTierService';
import {
  GALAXY_SHARDS_INDEX_VERSION,
  type GalaxyShardsIndexManifest,
  type GalaxyTileLod,
} from '../../../types/galaxyShards';
import { GALAXY_SOURCE_BIT_MIVILLE_2017_CO } from '../../../utils/galaxyFieldCodec';
import {
  GALAXY_TILE_VERSION,
  GalaxyHullKindCode,
  type GalaxyTileEllipsoidRecord,
  type GalaxyTilePayload,
} from '../../../utils/galaxyTileCodec';
import { GalaxyTileHullsController } from './galaxyTileHullsController';
import {
  GALAXY_TILE_HULLS_CONFIG,
  NEIGHBOURHOOD_TILE_HULLS_CONFIG,
  type TileHullsSceneConfig,
} from './tileHullsConfig';

function makeManifestAndTile(
  tileId: string,
  entityId: string,
  semiAxisPc = 200,
  lod: GalaxyTileLod = 0,
): {
  manifest: GalaxyShardsIndexManifest;
  payload: GalaxyTilePayload;
  logicalPath: string;
} {
  const logicalPath = `galaxy/shards/${tileId}.bin`;
  const ellipsoid: GalaxyTileEllipsoidRecord = {
    entityId,
    name: `Cloud ${entityId}`,
    kindCode: GalaxyHullKindCode.MolecularCloud,
    confidenceCode: GALAXY_CONFIDENCE_CONFIRMED,
    reticleType: 'ism',
    isLandmark: true,
    isRenderEligible: true,
    characteristicRadiusPc: semiAxisPc,
    center: [0, 0, 0],
    semiAxes: [semiAxisPc, semiAxisPc, semiAxisPc],
    quaternion: [0, 0, 0, 1],
  };
  return {
    logicalPath,
    manifest: {
      v: GALAXY_SHARDS_INDEX_VERSION,
      generatedAt: '2026-01-01T00:00:00.000Z',
      sourceDigestBitmask: GALAXY_SOURCE_BIT_MIVILLE_2017_CO,
      totalEntities: 1,
      totalMeshes: 0,
      totalEllipsoids: 1,
      tiles: [
        {
          tileId,
          lod,
          logicalPath,
          bounds: [-500, -500, -500, 500, 500, 500],
          meshCount: 0,
          ellipsoidCount: 1,
          byteLength: 128,
        },
      ],
    },
    payload: {
      version: GALAXY_TILE_VERSION,
      lod,
      flags: 0,
      sourceDigestBitmask: GALAXY_SOURCE_BIT_MIVILLE_2017_CO,
      payloadCrc32: 1,
      meshes: [],
      ellipsoids: [ellipsoid],
    },
  };
}

describe('GalaxyTileHullsController', () => {
  beforeEach(() => {
    resetDeviceTierRuntimeState();
    clearGalaxyTileRepositoryCache();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    resetDeviceTierRuntimeState();
    clearGalaxyTileRepositoryCache();
  });

  it('hides instanced ellipsoids on constrained GPUs according to scene config and slug pinning', () => {
    registerWebGLGpuTelemetry({ gpuRenderer: 'Google SwiftShader' });
    const { manifest, payload, logicalPath } = makeManifestAndTile('tile-pinned', 'Orion Nebula', 20, 2);
    seedGalaxyTile(logicalPath, payload);

    const controller = new GalaxyTileHullsController({
      config: NEIGHBOURHOOD_TILE_HULLS_CONFIG,
    });
    controller.setManifest(manifest);
    const group = new THREE.Group();

    controller.tickFrame(group, new THREE.Vector3(0, 0, 0), 100, 8, 1);
    const instanced = group.children.filter((c) => c instanceof THREE.InstancedMesh);
    expect(instanced.length).toBeGreaterThan(0);
    expect(instanced.every((m) => !m.visible)).toBe(true);

    controller.tickFrame(group, new THREE.Vector3(0, 0, 0), 100, 8, 1, undefined, {
      focusedId: 'orion-nebula',
      selectedId: null,
      hoveredId: null,
    });
    expect(instanced.every((m) => m.visible)).toBe(true);
    controller.dispose();
  });

  it('defers invalidate calls while shouldDeferInvalidate returns true', () => {
    const a = makeManifestAndTile('tile-defer-a', 'cloud-defer-a', 200, 0);
    const b = makeManifestAndTile('tile-defer-b', 'cloud-defer-b', 200, 1);
    seedGalaxyTile(a.logicalPath, a.payload);
    seedGalaxyTile(b.logicalPath, b.payload);

    const manifest: GalaxyShardsIndexManifest = {
      ...a.manifest,
      totalEntities: 2,
      totalEllipsoids: 2,
      tiles: [...a.manifest.tiles, ...b.manifest.tiles],
    };

    let defer = true;
    const invalidate = vi.fn();
    const controller = new GalaxyTileHullsController({
      config: GALAXY_TILE_HULLS_CONFIG,
      getMaxBucketRebuildsPerFrame: () => 1,
      shouldDeferInvalidate: () => defer,
    });
    controller.setManifest(manifest);
    const group = new THREE.Group();

    controller.tickFrame(group, new THREE.Vector3(0, 0, 0), 500, 1_000, 1, invalidate);
    expect(invalidate).not.toHaveBeenCalled();

    defer = false;
    controller.tickFrame(group, new THREE.Vector3(0, 0, 0), 500, 1_000, 1, invalidate);
    expect(invalidate).toHaveBeenCalledTimes(1);
    controller.dispose();
  });

  it('enforces the scene maxDrawCalls cap during rebuildGroup', () => {
    const { manifest, payload, logicalPath } = makeManifestAndTile('tile-cap', 'cloud-cap', 200);
    seedGalaxyTile(logicalPath, payload);

    const tinyCapConfig: TileHullsSceneConfig = {
      ...GALAXY_TILE_HULLS_CONFIG,
      maxDrawCalls: 0,
    };
    const controller = new GalaxyTileHullsController({ config: tinyCapConfig });
    controller.setManifest(manifest);
    const group = new THREE.Group();

    expect(() => {
      controller.tickFrame(group, new THREE.Vector3(0, 0, 0), 500, 1_000, 1);
    }).toThrow(/cap exceeded|draw call/i);
    controller.dispose();
  });

  it('clears attached group and ignores subsequent ticks after dispose()', () => {
    const { manifest, payload, logicalPath } = makeManifestAndTile('tile-dispose', 'cloud-dispose', 200);
    seedGalaxyTile(logicalPath, payload);

    const controller = new GalaxyTileHullsController({ config: GALAXY_TILE_HULLS_CONFIG });
    controller.setManifest(manifest);
    const group = new THREE.Group();

    controller.tickFrame(group, new THREE.Vector3(0, 0, 0), 500, 1_000, 1);
    expect(group.children.length).toBeGreaterThan(0);

    controller.dispose();
    expect(group.children).toHaveLength(0);

    controller.tickFrame(group, new THREE.Vector3(0, 0, 0), 500, 1_000, 1);
    expect(group.children).toHaveLength(0);
  });
});
