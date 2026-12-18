import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import ReactThreeTest from '@react-three/test-renderer';
import * as THREE from 'three';
import { MACRO_GALAXY_FRAME } from '../../../config/referenceFrames';
import { clearDataManifestCache } from '../../../data/dataManifestRepository';
import {
  clearGalaxyTileRepositoryCache,
  seedGalaxyShardsIndex,
  seedGalaxyTile,
} from '../../../data/galaxyTileRepository';
import {
  MAX_GALAXY_HULL_DRAW_CALLS,
} from '../../../services/galaxy/galaxyTileStreamer';
import { useThreeTokenStore } from '../../../stores/useThreeTokenStore';
import type {
  GalaxyShardsIndexManifest,
  GalaxyShardTileDescriptor,
} from '../../../types/galaxyShards';
import {
  GALAXY_CONFIDENCE_CANDIDATE,
  GALAXY_CONFIDENCE_CONFIRMED,
  GALAXY_CONFIDENCE_PROJECTED,
  GALAXY_SOURCE_BIT_MIVILLE_2017_CO,
} from '../../../utils/galaxyFieldCodec';
import {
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

function makeDescriptor(
  tileId: string,
  boundsKpc: readonly [number, number, number, number, number, number],
): GalaxyShardTileDescriptor {
  return {
    tileId,
    lod: 0,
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
    positionsKpc[i * 3] = i * 0.05;
    positionsKpc[i * 3 + 1] = (i % 2) * 0.05;
    normals[i * 3 + 2] = 1;
  }
  const indices = new Uint16Array([0, Math.min(1, vertexCount - 1), Math.min(2, vertexCount - 1)]);
  return {
    entityId,
    name: `Cloud ${entityId}`,
    kindCode,
    confidenceCode,
    characteristicRadiusPc: 45,
    centerKpc: [0.2, 0.1, 0],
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
    characteristicRadiusPc: 30,
    centerKpc: [0.4, -0.2, 0.02],
    semiAxesKpc: [0.12, 0.06, 0.04],
    quaternion: [0, 0, 0, 1],
  };
}

function makePayload(
  meshes: readonly GalaxyTileMeshBlock<Uint16Array>[],
  ellipsoids: readonly GalaxyTileEllipsoidRecord[],
): GalaxyTilePayload {
  return {
    version: 1,
    lod: 0,
    flags: 0,
    sourceDigestBitmask: GALAXY_SOURCE_BIT_MIVILLE_2017_CO,
    payloadCrc32: 1,
    meshes,
    ellipsoids,
  };
}

describe('GalaxyTileHullsLayer', () => {
  beforeEach(() => {
    clearGalaxyTileRepositoryCache();
    clearDataManifestCache();
    useThreeTokenStore.getState().resetTokens();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    clearGalaxyTileRepositoryCache();
    clearDataManifestCache();
    useThreeTokenStore.getState().resetTokens();
  });

  it('streams tile hulls, attaches NOOP_RAYCAST, builds InstancedMesh with aConfidence, and caps draw calls <= 24', async () => {
    const descA = makeDescriptor('tile-a', [-1, -1, -1, 2, 2, 1]);
    const meshes: GalaxyTileMeshBlock<Uint16Array>[] = [
      makeMesh('cloud-1', GalaxyHullKindCode.MolecularCloud, GALAXY_CONFIDENCE_CONFIRMED),
      makeMesh('cav-1', GalaxyHullKindCode.CavityBubble, GALAXY_CONFIDENCE_PROJECTED),
    ];
    const ellipsoids: GalaxyTileEllipsoidRecord[] = [
      makeEllipsoid('ell-cloud-1', GalaxyHullKindCode.HiiRegion, GALAXY_CONFIDENCE_CONFIRMED),
      makeEllipsoid('ell-cloud-2', GalaxyHullKindCode.LocalIsmCloud, GALAXY_CONFIDENCE_PROJECTED),
      makeEllipsoid('ell-cav-1', GalaxyHullKindCode.SupernovaRemnant, GALAXY_CONFIDENCE_CANDIDATE),
    ];
    seedGalaxyTile(descA.logicalPath, makePayload(meshes, ellipsoids));
    seedGalaxyShardsIndex(makeManifest([descA]));

    const onActiveEntitiesChange = vi.fn<(entities: readonly GalaxyTileEntityMetadata[]) => void>();

    const renderer = await ReactThreeTest.create(
      <SpatialFrameProvider frame={MACRO_GALAXY_FRAME} focusPoint={[0, 0, 0]} lockToFocusPoint={false}>
        <GalaxyTileHullsLayer
          getMaxUploadsPerFrame={() => 4}
          onActiveEntitiesChange={onActiveEntitiesChange}
        />
      </SpatialFrameProvider>,
    );

    const groupNode = renderer.scene.find((node) => node.props.name === 'galaxy-tile-hulls-layer');
    const group = groupNode.instance as THREE.Group;

    await renderer.advanceFrames(1, 0.016);

    expect(group.children.length).toBe(4);
    expect(group.children.length).toBeLessThanOrEqual(MAX_GALAXY_HULL_DRAW_CALLS);

    const regularMeshes = group.children.filter(
      (c): c is THREE.Mesh => c instanceof THREE.Mesh && !(c instanceof THREE.InstancedMesh),
    );
    const instancedMeshes = group.children.filter(
      (c): c is THREE.InstancedMesh => c instanceof THREE.InstancedMesh,
    );

    expect(regularMeshes).toHaveLength(2);
    expect(instancedMeshes).toHaveLength(2);

    for (const child of group.children) {
      expect(child.raycast).toBe(NOOP_RAYCAST);
      const mesh = child as THREE.Mesh;
      const mat = mesh.material as CartographicHullMaterial;
      expect(mat).toBeInstanceOf(CartographicHullMaterial);
      expect(mat.uniforms.uNearFadeRange.value.x).toBeCloseTo(0.08);
      expect(mat.uniforms.uNearFadeRange.value.y).toBeCloseTo(0.35);
      expect(mat.uniforms.uZoomFadeRange.value.x).toBeCloseTo(0.55);
      expect(mat.uniforms.uZoomFadeRange.value.y).toBeCloseTo(6.0);
      expect(mat.uniforms.uCloseOpacityScale.value).toBeCloseTo(0.72);
      expect(mat.uniforms.uOpacityScale.value).toBeCloseTo(1.0);
      expect(mat.uniforms.uApertureRadius.value).toBeGreaterThan(0);
    }

    for (const inst of instancedMeshes) {
      expect(inst.frustumCulled).toBe(false);
      expect(inst.geometry.getAttribute('aConfidence')).toBeInstanceOf(THREE.InstancedBufferAttribute);
      expect((inst.material as CartographicHullMaterial).instanced).toBe(true);
    }

    const totalInstanced = instancedMeshes.reduce((sum, m) => sum + m.count, 0);
    expect(totalInstanced).toBe(3);

    await vi.waitFor(() => expect(onActiveEntitiesChange).toHaveBeenCalledTimes(1));
    expect(onActiveEntitiesChange.mock.calls[0]?.[0]).toHaveLength(5);

    await renderer.unmount();
  });

  it('updates semantic token colours in-place without recreating materials and disposes evicted and unmounted geometries', async () => {
    const descNear = makeDescriptor('tile-near', [-1, -1, -1, 1, 1, 1]);
    const descFar = makeDescriptor('tile-far', [40, 40, -1, 44, 44, 1]);
    seedGalaxyTile(
      descNear.logicalPath,
      makePayload([makeMesh('near-cloud')], [makeEllipsoid('near-ell')]),
    );
    seedGalaxyTile(
      descFar.logicalPath,
      makePayload([makeMesh('far-cav', GalaxyHullKindCode.CavityBubble)], []),
    );
    seedGalaxyShardsIndex(makeManifest([descNear, descFar]));

    const focusRef = { point: [0, 0, 0] as [number, number, number] };

    const renderer = await ReactThreeTest.create(
      <SpatialFrameProvider
        frame={MACRO_GALAXY_FRAME}
        focusPoint={focusRef.point}
        lockToFocusPoint={false}
      >
        <GalaxyTileHullsLayer getMaxUploadsPerFrame={() => 4} opacity={0.8} />
      </SpatialFrameProvider>,
    );

    const group = renderer.scene.find((node) => node.props.name === 'galaxy-tile-hulls-layer')
      .instance as THREE.Group;

    await renderer.advanceFrames(1, 0.016);
    expect(group.children).toHaveLength(2);

    const nearMesh = group.children.find(
      (c): c is THREE.Mesh => c instanceof THREE.Mesh && !(c instanceof THREE.InstancedMesh),
    )!;
    const nearInst = group.children.find(
      (c): c is THREE.InstancedMesh => c instanceof THREE.InstancedMesh,
    )!;
    const cloudMat = nearMesh.material as CartographicHullMaterial;
    const initialMatVersion = cloudMat.version;

    expect(cloudMat.uniforms.uOpacity.value).toBeCloseTo(0.8);

    await ReactThreeTest.act(async () => {
      const current = useThreeTokenStore.getState().tokens;
      useThreeTokenStore.getState().setTokens({
        ...current,
        categoryPlanet: '#11ccaa',
        stateFocus: '#ee8833',
        categoryOrbit: '#7755dd',
        gridSecondaryColor: '#336699',
      });
    });

    await renderer.advanceFrames(1, 0.016);
    expect(nearMesh.material).toBe(cloudMat);
    expect(cloudMat.version).toBe(initialMatVersion);
    expect(cloudMat.color.getHexString()).toBe('11ccaa');
    expect(cloudMat.secondaryColor.getHexString()).toBe('ee8833');

    const nearGeomDisposeSpy = vi.spyOn(nearMesh.geometry, 'dispose');
    const nearInstGeomDisposeSpy = vi.spyOn(nearInst.geometry, 'dispose');

    // Move focus far away so tile-near is evicted and tile-far uploads
    await ReactThreeTest.act(async () => {
      await renderer.update(
        <SpatialFrameProvider
          frame={MACRO_GALAXY_FRAME}
          focusPoint={[42, 42, 0]}
          lockToFocusPoint={false}
        >
          <GalaxyTileHullsLayer getMaxUploadsPerFrame={() => 4} opacity={0.8} />
        </SpatialFrameProvider>,
      );
    });

    await renderer.advanceFrames(1, 0.016);

    expect(nearGeomDisposeSpy).toHaveBeenCalledTimes(1);
    expect(nearInstGeomDisposeSpy).toHaveBeenCalledTimes(1);
    expect(group.children).toHaveLength(1);

    const farMesh = group.children[0] as THREE.Mesh;
    const farMat = farMesh.material as CartographicHullMaterial;
    expect(farMat.color.getHexString()).toBe('7755dd');
    expect(farMat.secondaryColor.getHexString()).toBe('336699');

    const farGeomDisposeSpy = vi.spyOn(farMesh.geometry, 'dispose');
    const farMatDisposeSpy = vi.spyOn(farMat, 'dispose');
    const cloudMatDisposeSpy = vi.spyOn(cloudMat, 'dispose');

    await renderer.unmount();

    expect(farGeomDisposeSpy).toHaveBeenCalledTimes(1);
    expect(farMatDisposeSpy).toHaveBeenCalledTimes(1);
    expect(cloudMatDisposeSpy).toHaveBeenCalledTimes(1);
  });

  it('renders Uint32Array coalesced chunks while enforcing totalDrawCalls <= 24 across dense tiles', async () => {
    const meshes: GalaxyTileMeshBlock<Uint16Array>[] = [];
    for (let i = 0; i < 30; i++) {
      meshes.push(
        makeMesh(
          `dense-mesh-${i}`,
          i % 2 === 0 ? GalaxyHullKindCode.MolecularCloud : GalaxyHullKindCode.CavityBubble,
          GALAXY_CONFIDENCE_CONFIRMED,
          45_000,
        ),
      );
    }
    const ellipsoids: GalaxyTileEllipsoidRecord[] = [];
    for (let i = 0; i < 60; i++) {
      ellipsoids.push(makeEllipsoid(`dense-ell-${i}`));
    }
    const desc = makeDescriptor('dense-tile', [-2, -2, -1, 2, 2, 1]);
    seedGalaxyTile(desc.logicalPath, makePayload(meshes, ellipsoids));
    seedGalaxyShardsIndex(makeManifest([desc]));

    const renderer = await ReactThreeTest.create(
      <SpatialFrameProvider frame={MACRO_GALAXY_FRAME} focusPoint={[0, 0, 0]} lockToFocusPoint={false}>
        <GalaxyTileHullsLayer getMaxUploadsPerFrame={() => 4} />
      </SpatialFrameProvider>,
    );

    const group = renderer.scene.find((node) => node.props.name === 'galaxy-tile-hulls-layer')
      .instance as THREE.Group;

    await renderer.advanceFrames(1, 0.016);

    expect(group.children.length).toBeGreaterThan(0);
    expect(group.children.length).toBeLessThanOrEqual(MAX_GALAXY_HULL_DRAW_CALLS);
    const hasUint32Index = group.children.some((child) => {
      if (!(child instanceof THREE.Mesh) || child instanceof THREE.InstancedMesh) return false;
      return child.geometry.getIndex()?.array instanceof Uint32Array;
    });
    expect(hasUint32Index).toBe(true);

    await renderer.unmount();
  });
});
