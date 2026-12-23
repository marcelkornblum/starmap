import React, { useLayoutEffect } from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import ReactThreeTest from '@react-three/test-renderer';
import { useThree } from '@react-three/fiber';
import * as THREE from 'three';
import {
  GALAXY_CONFIDENCE_CANDIDATE,
  GALAXY_CONFIDENCE_CONFIRMED,
  GALAXY_CONFIDENCE_PROJECTED,
} from '../../../config/galacticConstants';
import { GALACTIC_FRAME, MACRO_GALAXY_FRAME } from '../../../config/referenceFrames';
import { clearDataManifestCache } from '../../../data/dataManifestRepository';
import {
  clearGalaxyTileRepositoryCache,
  seedGalaxyShardsIndex,
  seedGalaxyTile,
} from '../../../data/galaxyTileRepository';
import {
  registerWebGLGpuTelemetry,
  resetDeviceTierRuntimeState,
} from '../../../services/deviceTierService';
import {
  MAX_GALAXY_HULL_DRAW_CALLS,
  type GalaxyHullBatchSnapshot,
} from '../../../services/galaxy/galaxyTileBatching';
import { useThreeTokenStore } from '../../../stores/useThreeTokenStore';
import {
  GALAXY_SHARDS_INDEX_VERSION,
  type GalaxyShardsIndexManifest,
  type GalaxyShardTileDescriptor,
  type GalaxyTileLod,
} from '../../../types/galaxyShards';
import { GALAXY_SOURCE_BIT_MIVILLE_2017_CO } from '../../../utils/galaxyFieldCodec';
import {
  GALAXY_TILE_VERSION,
  GalaxyHullKindCode,
  type GalaxyTileEllipsoidRecord,
  type GalaxyTileEntityMetadata,
  type GalaxyTileMeshBlock,
  type GalaxyTilePayload,
} from '../../../utils/galaxyTileCodec';
import { NOOP_RAYCAST } from '../engineConfig';
import { SpatialFrameProvider } from '../instrument/SpatialFrameProvider';
import { CartographicHullMaterial } from '../materials/CartographicHullMaterial';
import { GalaxyTileHullsLayer } from './GalaxyTileHullsLayer';
import { NEIGHBOURHOOD_TILE_HULLS_CONFIG } from './tileHullsConfig';

function makeDescriptor(
  tileId: string,
  bounds: readonly [number, number, number, number, number, number],
  lod: GalaxyTileLod = 0,
): GalaxyShardTileDescriptor {
  return { tileId, lod, logicalPath: `galaxy/shards/${tileId}.bin`, bounds, meshCount: 1, ellipsoidCount: 1, byteLength: 256 };
}

function makeManifest(tiles: readonly GalaxyShardTileDescriptor[]): GalaxyShardsIndexManifest {
  return {
    v: GALAXY_SHARDS_INDEX_VERSION, generatedAt: '2026-01-01T00:00:00.000Z',
    sourceDigestBitmask: GALAXY_SOURCE_BIT_MIVILLE_2017_CO,
    totalEntities: tiles.length * 2, totalMeshes: tiles.length, totalEllipsoids: tiles.length, tiles,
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
    positions[i * 3] = i * 50;
    positions[i * 3 + 1] = (i % 2) * 50;
    normals[i * 3 + 2] = 1;
  }
  const indices = new Uint16Array([0, Math.min(1, vertexCount - 1), Math.min(2, vertexCount - 1)]);
  return {
    entityId, name: `Cloud ${entityId}`, kindCode, confidenceCode,
    reticleType: kindCode === GalaxyHullKindCode.CavityBubble ? 'ism' : kindCode === GalaxyHullKindCode.StellarCluster ? 'stellar-cluster' : 'nebula',
    isLandmark: false, isRenderEligible: kindCode !== GalaxyHullKindCode.StellarCluster,
    characteristicRadiusPc: 45, center: [200, 100, 0], positions, normals, indices,
  };
}

function makeEllipsoid(
  entityId: string,
  kindCode: number = GalaxyHullKindCode.HiiRegion,
  confidenceCode: number = GALAXY_CONFIDENCE_CANDIDATE,
): GalaxyTileEllipsoidRecord {
  return {
    entityId, name: `Ellipsoid ${entityId}`, kindCode, confidenceCode,
    reticleType: kindCode === GalaxyHullKindCode.CavityBubble ? 'ism' : kindCode === GalaxyHullKindCode.SupernovaRemnant ? 'supernova-remnant' : kindCode === GalaxyHullKindCode.StellarCluster ? 'stellar-cluster' : 'nebula',
    isLandmark: false, isRenderEligible: kindCode !== GalaxyHullKindCode.StellarCluster,
    characteristicRadiusPc: 120, center: [400, -200, 20], semiAxes: [120, 60, 40], quaternion: [0, 0, 0, 1],
  };
}

function makePayload(
  meshes: readonly GalaxyTileMeshBlock<Uint16Array>[],
  ellipsoids: readonly GalaxyTileEllipsoidRecord[],
  lod: GalaxyTileLod = 0,
): GalaxyTilePayload {
  return { version: GALAXY_TILE_VERSION, lod, flags: 0, sourceDigestBitmask: GALAXY_SOURCE_BIT_MIVILLE_2017_CO, payloadCrc32: 1, meshes, ellipsoids };
}

const CameraPositionSync: React.FC<{ readonly z: number }> = ({ z }) => {
  const camera = useThree((s) => s.camera);
  useLayoutEffect(() => { camera.position.set(0, 0, z); }, [camera, z]);
  return null;
};

describe('GalaxyTileHullsLayer', () => {
  beforeEach(() => {
    clearGalaxyTileRepositoryCache();
    clearDataManifestCache();
    useThreeTokenStore.getState().resetTokens();
    resetDeviceTierRuntimeState();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    clearGalaxyTileRepositoryCache();
    clearDataManifestCache();
    useThreeTokenStore.getState().resetTokens();
    resetDeviceTierRuntimeState();
  });

  it('streams tile hulls in data-space pc under MACRO_GALAXY_FRAME with pc fade ranges and caps draw calls <= 24', async () => {
    const descA = makeDescriptor('tile-a', [-1_000, -1_000, -1_000, 2_000, 2_000, 1_000]);
    const meshes = [
      makeMesh('cloud-1', GalaxyHullKindCode.MolecularCloud, GALAXY_CONFIDENCE_CONFIRMED),
      makeMesh('cav-1', GalaxyHullKindCode.CavityBubble, GALAXY_CONFIDENCE_PROJECTED),
    ];
    const ellipsoids = [
      makeEllipsoid('ell-cloud-1', GalaxyHullKindCode.HiiRegion, GALAXY_CONFIDENCE_CONFIRMED),
      makeEllipsoid('ell-cloud-2', GalaxyHullKindCode.LocalIsmCloud, GALAXY_CONFIDENCE_PROJECTED),
      makeEllipsoid('ell-cav-1', GalaxyHullKindCode.SupernovaRemnant, GALAXY_CONFIDENCE_CANDIDATE),
    ];
    seedGalaxyTile(descA.logicalPath, makePayload(meshes, ellipsoids));
    seedGalaxyShardsIndex(makeManifest([descA]));

    const onActiveEntitiesChange = vi.fn<(entities: readonly GalaxyTileEntityMetadata[]) => void>();
    const renderer = await ReactThreeTest.create(
      <SpatialFrameProvider frame={MACRO_GALAXY_FRAME} focusPoint={[0, 0, 0]} lockToFocusPoint={false}>
        <GalaxyTileHullsLayer getMaxBucketRebuildsPerFrame={() => 2} onActiveEntitiesChange={onActiveEntitiesChange} />
      </SpatialFrameProvider>,
    );
    const group = renderer.scene.find((node) => node.props.name === 'galaxy-tile-hulls-layer').instance as THREE.Group;
    await renderer.advanceFrames(1, 0.016);

    expect(group.children.length).toBe(4);
    expect(group.children.length).toBeLessThanOrEqual(MAX_GALAXY_HULL_DRAW_CALLS);

    for (const child of group.children) {
      expect(child.raycast).toBe(NOOP_RAYCAST);
      const mat = (child as THREE.Mesh).material as CartographicHullMaterial;
      expect(mat).toBeInstanceOf(CartographicHullMaterial);
      expect(mat.uniforms.uNearFadeRange.value.x).toBeCloseTo(80);
      expect(mat.uniforms.uNearFadeRange.value.y).toBeCloseTo(350);
      expect(mat.uniforms.uZoomFadeRange.value.x).toBeCloseTo(550);
      expect(mat.uniforms.uZoomFadeRange.value.y).toBeCloseTo(6_000);
      expect(mat.uniforms.uCloseOpacityScale.value).toBeCloseTo(0.72);
      expect(mat.uniforms.uOpacityScale.value).toBeCloseTo(1.0);
    }

    await vi.waitFor(() => expect(onActiveEntitiesChange).toHaveBeenCalledTimes(1));
    expect(onActiveEntitiesChange.mock.calls[0]?.[0]).toHaveLength(5);
    await renderer.unmount();
  });

  it('updates semantic tokens in-place, converts world kpc focusPoint to pc, and disposes evicted and unmounted geometries', async () => {
    const descNear = makeDescriptor('tile-near', [-1_000, -1_000, -1_000, 1_000, 1_000, 1_000]);
    const descFar = makeDescriptor('tile-far', [40_000, 40_000, -1_000, 44_000, 44_000, 1_000]);
    seedGalaxyTile(descNear.logicalPath, makePayload([makeMesh('near-cloud')], [makeEllipsoid('near-ell')]));
    seedGalaxyTile(descFar.logicalPath, makePayload([makeMesh('far-cav', GalaxyHullKindCode.CavityBubble)], []));
    seedGalaxyShardsIndex(makeManifest([descNear, descFar]));

    const renderer = await ReactThreeTest.create(
      <SpatialFrameProvider frame={MACRO_GALAXY_FRAME} focusPoint={[0, 0, 0]} lockToFocusPoint={false}>
        <GalaxyTileHullsLayer getMaxBucketRebuildsPerFrame={() => 2} opacity={0.8} />
      </SpatialFrameProvider>,
    );
    const group = renderer.scene.find((node) => node.props.name === 'galaxy-tile-hulls-layer').instance as THREE.Group;
    await renderer.advanceFrames(1, 0.016);
    expect(group.children).toHaveLength(2);

    const nearMesh = group.children.find((c): c is THREE.Mesh => c instanceof THREE.Mesh && !(c instanceof THREE.InstancedMesh))!;
    const nearInst = group.children.find((c): c is THREE.InstancedMesh => c instanceof THREE.InstancedMesh)!;
    const cloudMat = nearMesh.material as CartographicHullMaterial;
    const initialMatVersion = cloudMat.version;

    await ReactThreeTest.act(async () => {
      const current = useThreeTokenStore.getState().tokens;
      useThreeTokenStore.getState().setTokens({ ...current, categoryPlanet: '#11ccaa', stateFocus: '#ee8833', categoryOrbit: '#7755dd', gridSecondaryColor: '#336699' });
    });
    await renderer.advanceFrames(1, 0.016);
    expect(cloudMat.version).toBe(initialMatVersion);
    expect(cloudMat.color.getHexString()).toBe('11ccaa');
    expect(cloudMat.secondaryColor.getHexString()).toBe('ee8833');

    const nearGeomDisposeSpy = vi.spyOn(nearMesh.geometry, 'dispose');
    const nearInstGeomDisposeSpy = vi.spyOn(nearInst.geometry, 'dispose');

    await ReactThreeTest.act(async () => {
      await renderer.update(
        <SpatialFrameProvider frame={MACRO_GALAXY_FRAME} focusPoint={[42, 42, 0]} lockToFocusPoint={false}>
          <GalaxyTileHullsLayer getMaxBucketRebuildsPerFrame={() => 2} opacity={0.8} />
        </SpatialFrameProvider>,
      );
    });
    await renderer.advanceFrames(1, 0.016);

    expect(nearGeomDisposeSpy).toHaveBeenCalledTimes(1);
    expect(nearInstGeomDisposeSpy).toHaveBeenCalledTimes(1);
    expect(group.children).toHaveLength(1);
    await renderer.unmount();
  });

  it('rebuilds and disposes only the affected LOD bucket when LOD 2 tiles upload or evict', async () => {
    const descLod0 = makeDescriptor('tile_0_0_0', [-2_000, -2_000, -1_000, 2_000, 2_000, 1_000], 0);
    const descLod2 = makeDescriptor('tile_2_0_0_0', [-200, -200, -100, 200, 200, 100], 2);
    seedGalaxyTile(descLod0.logicalPath, makePayload([makeMesh('lod0-cloud')], [makeEllipsoid('lod0-ell')], 0));
    seedGalaxyTile(descLod2.logicalPath, makePayload([makeMesh('lod2-cav', GalaxyHullKindCode.CavityBubble)], [makeEllipsoid('lod2-ell', GalaxyHullKindCode.SupernovaRemnant)], 2));
    seedGalaxyShardsIndex(makeManifest([descLod0, descLod2]));

    const renderer = await ReactThreeTest.create(
      <SpatialFrameProvider frame={MACRO_GALAXY_FRAME} focusPoint={[0, 0, 0]} lockToFocusPoint={false}>
        <CameraPositionSync z={14.5} />
        <GalaxyTileHullsLayer getMaxBucketRebuildsPerFrame={() => 2} />
      </SpatialFrameProvider>,
    );
    const group = renderer.scene.find((node) => node.props.name === 'galaxy-tile-hulls-layer').instance as THREE.Group;
    await renderer.advanceFrames(1, 0.016);
    expect(group.children).toHaveLength(2);

    const lod0Mesh = group.children.find((c): c is THREE.Mesh => c instanceof THREE.Mesh && !(c instanceof THREE.InstancedMesh))!;
    const lod0MeshDispose = vi.spyOn(lod0Mesh.geometry, 'dispose');

    await ReactThreeTest.act(async () => {
      await renderer.update(
        <SpatialFrameProvider frame={MACRO_GALAXY_FRAME} focusPoint={[0, 0, 0]} lockToFocusPoint={false}>
          <CameraPositionSync z={0.8} />
          <GalaxyTileHullsLayer getMaxBucketRebuildsPerFrame={() => 2} />
        </SpatialFrameProvider>,
      );
    });
    await renderer.advanceFrames(1, 0.016);
    expect(group.children).toHaveLength(4);
    expect(lod0MeshDispose).not.toHaveBeenCalled();

    await ReactThreeTest.act(async () => {
      await renderer.update(
        <SpatialFrameProvider frame={MACRO_GALAXY_FRAME} focusPoint={[0, 0, 0]} lockToFocusPoint={false}>
          <CameraPositionSync z={1.2} />
          <GalaxyTileHullsLayer getMaxBucketRebuildsPerFrame={() => 2} />
        </SpatialFrameProvider>,
      );
    });
    await renderer.advanceFrames(1, 0.016);
    expect(group.children).toHaveLength(2);
    expect(lod0MeshDispose).not.toHaveBeenCalled();
    await renderer.unmount();
  });

  it('supports NEIGHBOURHOOD_TILE_HULLS_CONFIG with render-eligible spatial grid predicate, maxDrawCalls 4, and pc fade ranges', async () => {
    const desc = makeDescriptor('nb-tile', [-200, -200, -100, 200, 200, 100], 2);
    seedGalaxyTile(
      desc.logicalPath,
      makePayload(
        [makeMesh('nb-cloud', GalaxyHullKindCode.LocalIsmCloud), makeMesh('nb-cluster', GalaxyHullKindCode.StellarCluster)],
        [makeEllipsoid('nb-ell', GalaxyHullKindCode.HiiRegion)],
        2,
      ),
    );
    seedGalaxyShardsIndex(makeManifest([desc]));

    let latestBatch: GalaxyHullBatchSnapshot | null = null;
    const renderer = await ReactThreeTest.create(
      <SpatialFrameProvider frame={GALACTIC_FRAME} focusPoint={[0, 0, 0]} lockToFocusPoint={false}>
        <GalaxyTileHullsLayer
          config={NEIGHBOURHOOD_TILE_HULLS_CONFIG}
          getMaxBucketRebuildsPerFrame={() => 2}
          onBatchSnapshotChange={(b) => { latestBatch = b; }}
        />
      </SpatialFrameProvider>,
    );
    const group = renderer.scene.find((node) => node.props.name === 'neighbourhood-ism-hulls-layer').instance as THREE.Group;
    await renderer.advanceFrames(1, 0.016);
    expect(group.children.length).toBeGreaterThan(0);
    expect(group.children.length).toBeLessThanOrEqual(4);
    const mat = (group.children[0] as THREE.Mesh).material as CartographicHullMaterial;
    expect(mat.uniforms.uNearFadeRange.value.x).toBeCloseTo(1.5);
    expect(mat.uniforms.uNearFadeRange.value.y).toBeCloseTo(8.0);
    expect(mat.uniforms.uZoomFadeRange.value.x).toBeCloseTo(10);
    expect(mat.uniforms.uZoomFadeRange.value.y).toBeCloseTo(120);

    await vi.waitFor(() => expect(latestBatch).not.toBeNull());
    const ids = (latestBatch as unknown as GalaxyHullBatchSnapshot).spatialGrid.items.map((i) => i.entityId).sort();
    expect(ids).toEqual(['nb-cloud', 'nb-ell']);
    await renderer.unmount();
  });

  it('uses (12, 8) sphere segments on hardware GPUs and (8, 6) on constrained GPUs', async () => {
    const desc = makeDescriptor('tile-seg', [-1_000, -1_000, -1_000, 1_000, 1_000, 1_000]);
    seedGalaxyTile(desc.logicalPath, makePayload([], [makeEllipsoid('seg-ell')]));
    seedGalaxyShardsIndex(makeManifest([desc]));
    const hwSphere = new THREE.SphereGeometry(1, 12, 8);
    const swSphere = new THREE.SphereGeometry(1, 8, 6);

    const hwRenderer = await ReactThreeTest.create(
      <SpatialFrameProvider frame={MACRO_GALAXY_FRAME} focusPoint={[0, 0, 0]} lockToFocusPoint={false}>
        <GalaxyTileHullsLayer getMaxBucketRebuildsPerFrame={() => 2} />
      </SpatialFrameProvider>,
    );
    await hwRenderer.advanceFrames(1, 0.016);
    const hwInst = hwRenderer.scene.find((node) => node.props.name === 'galaxy-tile-hulls-layer').instance.children[0] as THREE.InstancedMesh;
    expect(hwInst.geometry.getAttribute('position').count).toBe(hwSphere.getAttribute('position').count);
    await hwRenderer.unmount();

    registerWebGLGpuTelemetry({ gpuRenderer: 'Google SwiftShader' });
    const swRenderer = await ReactThreeTest.create(
      <SpatialFrameProvider frame={MACRO_GALAXY_FRAME} focusPoint={[0, 0, 0]} lockToFocusPoint={false}>
        <GalaxyTileHullsLayer getMaxBucketRebuildsPerFrame={() => 2} />
      </SpatialFrameProvider>,
    );
    await swRenderer.advanceFrames(1, 0.016);
    const swInst = swRenderer.scene.find((node) => node.props.name === 'galaxy-tile-hulls-layer').instance.children[0] as THREE.InstancedMesh;
    expect(swInst.geometry.getAttribute('position').count).toBe(swSphere.getAttribute('position').count);
    await swRenderer.unmount();
    hwSphere.dispose();
    swSphere.dispose();
  });
});
