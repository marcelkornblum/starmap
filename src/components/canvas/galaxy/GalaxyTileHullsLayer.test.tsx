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
import { MACRO_GALAXY_FRAME } from '../../../config/referenceFrames';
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
} from '../../../services/galaxy/galaxyTileStreamer';
import { useThreeTokenStore } from '../../../stores/useThreeTokenStore';
import type {
  GalaxyShardsIndexManifest,
  GalaxyShardTileDescriptor,
  GalaxyTileLod,
} from '../../../types/galaxyShards';
import {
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
  lod: GalaxyTileLod = 0,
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
  lod: GalaxyTileLod = 0,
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

const CameraPositionSync: React.FC<{ readonly z: number }> = ({ z }) => {
  const camera = useThree((s) => s.camera);
  useLayoutEffect(() => {
    camera.position.set(0, 0, z);
  }, [camera, z]);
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
      expect((inst.material as CartographicHullMaterial).side).toBe(THREE.FrontSide);
    }
    for (const reg of regularMeshes) {
      expect((reg.material as CartographicHullMaterial).side).toBe(THREE.DoubleSide);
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

  it('survives React.StrictMode double-mount and invalidate changes cleanly and disposes on final unmount', async () => {
    const desc = makeDescriptor('strict-tile', [-1, -1, -1, 1, 1, 1]);
    seedGalaxyTile(
      desc.logicalPath,
      makePayload([makeMesh('strict-cloud')], [makeEllipsoid('strict-ell')]),
    );
    seedGalaxyShardsIndex(makeManifest([desc]));

    let setStoreState: ((partial: { invalidate: () => void }) => void) | undefined;
    const CaptureSet: React.FC = () => {
      const set = useThree((s) => s.set);
      useLayoutEffect(() => {
        setStoreState = set as unknown as (partial: { invalidate: () => void }) => void;
      }, [set]);
      return null;
    };

    const onActiveEntitiesChange = vi.fn<(entities: readonly GalaxyTileEntityMetadata[]) => void>();
    const renderer = await ReactThreeTest.create(
      <React.StrictMode>
        <SpatialFrameProvider frame={MACRO_GALAXY_FRAME} focusPoint={[0, 0, 0]} lockToFocusPoint={false}>
          <CaptureSet />
          <GalaxyTileHullsLayer
            getMaxUploadsPerFrame={() => 4}
            opacity={0.7}
            onActiveEntitiesChange={onActiveEntitiesChange}
          />
        </SpatialFrameProvider>
      </React.StrictMode>,
    );

    const group = renderer.scene.find((node) => node.props.name === 'galaxy-tile-hulls-layer')
      .instance as THREE.Group;

    await renderer.advanceFrames(1, 0.016);
    expect(group.children).toHaveLength(2);

    const regularMesh = group.children.find(
      (c): c is THREE.Mesh => c instanceof THREE.Mesh && !(c instanceof THREE.InstancedMesh),
    )!;
    const instMesh = group.children.find(
      (c): c is THREE.InstancedMesh => c instanceof THREE.InstancedMesh,
    )!;
    const mat = regularMesh.material as CartographicHullMaterial;
    expect(mat.uniforms.uOpacity.value).toBeCloseTo(0.7);

    await vi.waitFor(() => expect(onActiveEntitiesChange).toHaveBeenCalledTimes(1));

    const geomDisposeSpy = vi.spyOn(regularMesh.geometry, 'dispose');
    const instDisposeSpy = vi.spyOn(instMesh, 'dispose');
    const matDisposeSpy = vi.spyOn(mat, 'dispose');

    const nextInvalidate = vi.fn();
    await ReactThreeTest.act(async () => {
      setStoreState?.({ invalidate: nextInvalidate });
    });
    await renderer.advanceFrames(1, 0.016);
    expect(geomDisposeSpy).not.toHaveBeenCalled();
    expect(instDisposeSpy).not.toHaveBeenCalled();
    expect(matDisposeSpy).not.toHaveBeenCalled();

    await renderer.unmount();
    expect(geomDisposeSpy).toHaveBeenCalledTimes(1);
    expect(instDisposeSpy).toHaveBeenCalledTimes(1);
    expect(matDisposeSpy).toHaveBeenCalledTimes(1);
  });

  it('calls InstancedMesh.prototype.dispose and clones unitSphereGeometry without mutating attributes across rebuilds', async () => {
    const instDisposeProtoSpy = vi.spyOn(THREE.InstancedMesh.prototype, 'dispose');
    const descNear = makeDescriptor('ell-near', [-1, -1, -1, 1, 1, 1]);
    const descFar = makeDescriptor('ell-far', [40, 40, -1, 42, 42, 1]);
    seedGalaxyTile(descNear.logicalPath, makePayload([], [makeEllipsoid('e-near')]));
    seedGalaxyTile(descFar.logicalPath, makePayload([], [makeEllipsoid('e-far')]));
    seedGalaxyShardsIndex(makeManifest([descNear, descFar]));

    const renderer = await ReactThreeTest.create(
      <SpatialFrameProvider frame={MACRO_GALAXY_FRAME} focusPoint={[0, 0, 0]} lockToFocusPoint={false}>
        <GalaxyTileHullsLayer getMaxUploadsPerFrame={() => 4} />
      </SpatialFrameProvider>,
    );

    const group = renderer.scene.find((node) => node.props.name === 'galaxy-tile-hulls-layer')
      .instance as THREE.Group;

    await renderer.advanceFrames(1, 0.016);
    const firstInst = group.children[0] as THREE.InstancedMesh;
    const firstPosAttr = firstInst.geometry.getAttribute('position');
    const firstNormAttr = firstInst.geometry.getAttribute('normal');
    const firstIndexAttr = firstInst.geometry.getIndex();
    expect(firstPosAttr.count).toBeGreaterThan(0);

    await ReactThreeTest.act(async () => {
      await renderer.update(
        <SpatialFrameProvider frame={MACRO_GALAXY_FRAME} focusPoint={[41, 41, 0]} lockToFocusPoint={false}>
          <GalaxyTileHullsLayer getMaxUploadsPerFrame={() => 4} />
        </SpatialFrameProvider>,
      );
    });
    await renderer.advanceFrames(1, 0.016);

    expect(instDisposeProtoSpy).toHaveBeenCalledTimes(1);
    const secondInst = group.children[0] as THREE.InstancedMesh;
    expect(secondInst).not.toBe(firstInst);
    expect(secondInst.geometry.getAttribute('position')).not.toBe(firstPosAttr);
    expect(secondInst.geometry.getAttribute('normal')).not.toBe(firstNormAttr);
    expect(secondInst.geometry.getIndex()).not.toBe(firstIndexAttr);
    expect(secondInst.geometry.getAttribute('position').count).toBe(firstPosAttr.count);
    expect(secondInst.geometry.getAttribute('normal').count).toBe(firstNormAttr.count);
    expect(secondInst.geometry.getIndex()?.count).toBe(firstIndexAttr?.count);

    await renderer.unmount();
    expect(instDisposeProtoSpy).toHaveBeenCalledTimes(2);
  });

  it('binds per-vertex aConfidence attributes and useVertexConfidence materials on merged and coalesced mixed chunks', async () => {
    const meshes: GalaxyTileMeshBlock<Uint16Array>[] = [
      makeMesh('mixed-conf', GalaxyHullKindCode.MolecularCloud, GALAXY_CONFIDENCE_CONFIRMED, 45_000),
      makeMesh('mixed-cand', GalaxyHullKindCode.MolecularCloud, GALAXY_CONFIDENCE_CANDIDATE, 45_000),
      makeMesh('mixed-proj', GalaxyHullKindCode.MolecularCloud, GALAXY_CONFIDENCE_PROJECTED, 45_000),
    ];
    for (let i = 0; i < 12; i++) {
      meshes.push(
        makeMesh(`extra-${i}`, GalaxyHullKindCode.MolecularCloud, GALAXY_CONFIDENCE_CONFIRMED, 45_000),
      );
    }
    const desc = makeDescriptor('mixed-dense-tile', [-2, -2, -1, 2, 2, 1]);
    seedGalaxyTile(desc.logicalPath, makePayload(meshes, []));
    seedGalaxyShardsIndex(makeManifest([desc]));

    const renderer = await ReactThreeTest.create(
      <SpatialFrameProvider frame={MACRO_GALAXY_FRAME} focusPoint={[0, 0, 0]} lockToFocusPoint={false}>
        <GalaxyTileHullsLayer getMaxUploadsPerFrame={() => 4} />
      </SpatialFrameProvider>,
    );

    const group = renderer.scene.find((node) => node.props.name === 'galaxy-tile-hulls-layer')
      .instance as THREE.Group;

    await renderer.advanceFrames(1, 0.016);

    expect(group.children).toHaveLength(1);
    const mergedMesh = group.children[0] as THREE.Mesh;
    const mat = mergedMesh.material as CartographicHullMaterial;
    expect(mat.useVertexConfidence).toBe(true);
    expect(mat.defines?.HULL_VERTEX_CONFIDENCE).toBe(1);
    expect(mergedMesh.geometry.getIndex()?.array).toBeInstanceOf(Uint32Array);

    const confAttr = mergedMesh.geometry.getAttribute('aConfidence') as THREE.BufferAttribute;
    expect(confAttr).toBeInstanceOf(THREE.BufferAttribute);
    expect(confAttr.getX(0)).toBeCloseTo(1.0, 5);
    expect(confAttr.getX(45_000)).toBeCloseTo(0.67, 5);
    expect(confAttr.getX(90_000)).toBeCloseTo(0.33, 5);

    await renderer.unmount();
  });

  it('rebuilds and disposes only the affected LOD bucket when LOD 2 tiles upload or evict', async () => {
    const descLod0 = makeDescriptor('tile_0_0_0', [-2, -2, -1, 2, 2, 1], 0);
    const descLod2 = makeDescriptor('tile_2_0_0_0', [-0.2, -0.2, -0.1, 0.2, 0.2, 0.1], 2);
    seedGalaxyTile(
      descLod0.logicalPath,
      makePayload([makeMesh('lod0-cloud')], [makeEllipsoid('lod0-ell')], 0),
    );
    seedGalaxyTile(
      descLod2.logicalPath,
      makePayload(
        [makeMesh('lod2-cav', GalaxyHullKindCode.CavityBubble, GALAXY_CONFIDENCE_CANDIDATE)],
        [makeEllipsoid('lod2-ell', GalaxyHullKindCode.SupernovaRemnant)],
        2,
      ),
    );
    seedGalaxyShardsIndex(makeManifest([descLod0, descLod2]));

    const renderer = await ReactThreeTest.create(
      <SpatialFrameProvider frame={MACRO_GALAXY_FRAME} focusPoint={[0, 0, 0]} lockToFocusPoint={false}>
        <CameraPositionSync z={14.5} />
        <GalaxyTileHullsLayer getMaxUploadsPerFrame={() => 4} />
      </SpatialFrameProvider>,
    );

    const group = renderer.scene.find((node) => node.props.name === 'galaxy-tile-hulls-layer')
      .instance as THREE.Group;

    await renderer.advanceFrames(1, 0.016);
    expect(group.children).toHaveLength(2);

    const lod0Mesh = group.children.find(
      (c): c is THREE.Mesh => c instanceof THREE.Mesh && !(c instanceof THREE.InstancedMesh),
    )!;
    const lod0Inst = group.children.find(
      (c): c is THREE.InstancedMesh => c instanceof THREE.InstancedMesh,
    )!;
    const lod0MeshGeomDisposeSpy = vi.spyOn(lod0Mesh.geometry, 'dispose');
    const lod0InstGeomDisposeSpy = vi.spyOn(lod0Inst.geometry, 'dispose');
    const lod0InstDisposeSpy = vi.spyOn(lod0Inst, 'dispose');

    await ReactThreeTest.act(async () => {
      await renderer.update(
        <SpatialFrameProvider frame={MACRO_GALAXY_FRAME} focusPoint={[0, 0, 0]} lockToFocusPoint={false}>
          <CameraPositionSync z={0.8} />
          <GalaxyTileHullsLayer getMaxUploadsPerFrame={() => 4} />
        </SpatialFrameProvider>,
      );
    });
    await renderer.advanceFrames(1, 0.016);

    expect(group.children).toHaveLength(4);
    expect(group.children).toContain(lod0Mesh);
    expect(group.children).toContain(lod0Inst);
    expect(lod0MeshGeomDisposeSpy).not.toHaveBeenCalled();
    expect(lod0InstGeomDisposeSpy).not.toHaveBeenCalled();
    expect(lod0InstDisposeSpy).not.toHaveBeenCalled();

    const lod2Mesh = group.children.find(
      (c): c is THREE.Mesh => c instanceof THREE.Mesh && !(c instanceof THREE.InstancedMesh) && c !== lod0Mesh,
    )!;
    const lod2Inst = group.children.find(
      (c): c is THREE.InstancedMesh => c instanceof THREE.InstancedMesh && c !== lod0Inst,
    )!;
    const lod2MeshGeomDisposeSpy = vi.spyOn(lod2Mesh.geometry, 'dispose');
    const lod2InstGeomDisposeSpy = vi.spyOn(lod2Inst.geometry, 'dispose');
    const lod2InstDisposeSpy = vi.spyOn(lod2Inst, 'dispose');

    await ReactThreeTest.act(async () => {
      await renderer.update(
        <SpatialFrameProvider frame={MACRO_GALAXY_FRAME} focusPoint={[0, 0, 0]} lockToFocusPoint={false}>
          <CameraPositionSync z={1.2} />
          <GalaxyTileHullsLayer getMaxUploadsPerFrame={() => 4} />
        </SpatialFrameProvider>,
      );
    });
    await renderer.advanceFrames(1, 0.016);

    expect(group.children).toHaveLength(2);
    expect(group.children).toContain(lod0Mesh);
    expect(group.children).toContain(lod0Inst);
    expect(lod2MeshGeomDisposeSpy).toHaveBeenCalledTimes(1);
    expect(lod2InstGeomDisposeSpy).toHaveBeenCalledTimes(1);
    expect(lod2InstDisposeSpy).toHaveBeenCalledTimes(1);
    expect(lod0MeshGeomDisposeSpy).not.toHaveBeenCalled();
    expect(lod0InstGeomDisposeSpy).not.toHaveBeenCalled();
    expect(lod0InstDisposeSpy).not.toHaveBeenCalled();

    await renderer.unmount();
  });

  it('uses (12, 8) sphere segments on hardware GPUs and (8, 6) segments on constrained GPUs', async () => {
    const desc = makeDescriptor('tile-seg', [-1, -1, -1, 1, 1, 1]);
    seedGalaxyTile(desc.logicalPath, makePayload([], [makeEllipsoid('seg-ell')]));
    seedGalaxyShardsIndex(makeManifest([desc]));

    const hwSphere = new THREE.SphereGeometry(1, 12, 8);
    const swSphere = new THREE.SphereGeometry(1, 8, 6);

    const hwRenderer = await ReactThreeTest.create(
      <SpatialFrameProvider frame={MACRO_GALAXY_FRAME} focusPoint={[0, 0, 0]} lockToFocusPoint={false}>
        <GalaxyTileHullsLayer getMaxUploadsPerFrame={() => 4} />
      </SpatialFrameProvider>,
    );
    await hwRenderer.advanceFrames(1, 0.016);
    const hwGroup = hwRenderer.scene.find((node) => node.props.name === 'galaxy-tile-hulls-layer').instance;
    if (!(hwGroup instanceof THREE.Group)) {
      throw new Error('Expected THREE.Group');
    }
    const hwInst = hwGroup.children[0];
    if (!(hwInst instanceof THREE.InstancedMesh)) {
      throw new Error('Expected InstancedMesh');
    }
    expect(hwInst.geometry.getAttribute('position').count).toBe(hwSphere.getAttribute('position').count);
    await hwRenderer.unmount();

    registerWebGLGpuTelemetry({ gpuRenderer: 'Google SwiftShader' });
    const swRenderer = await ReactThreeTest.create(
      <SpatialFrameProvider frame={MACRO_GALAXY_FRAME} focusPoint={[0, 0, 0]} lockToFocusPoint={false}>
        <GalaxyTileHullsLayer getMaxUploadsPerFrame={() => 4} />
      </SpatialFrameProvider>,
    );
    await swRenderer.advanceFrames(1, 0.016);
    const swGroup = swRenderer.scene.find((node) => node.props.name === 'galaxy-tile-hulls-layer').instance;
    if (!(swGroup instanceof THREE.Group)) {
      throw new Error('Expected THREE.Group');
    }
    const swInst = swGroup.children[0];
    if (!(swInst instanceof THREE.InstancedMesh)) {
      throw new Error('Expected InstancedMesh');
    }
    expect(swInst.geometry.getAttribute('position').count).toBe(swSphere.getAttribute('position').count);
    await swRenderer.unmount();

    hwSphere.dispose();
    swSphere.dispose();
  });
});
