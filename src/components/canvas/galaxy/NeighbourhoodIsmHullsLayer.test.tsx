import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import ReactThreeTest from '@react-three/test-renderer';
import * as THREE from 'three';
import { GALACTIC_FRAME } from '../../../config/referenceFrames';
import { clearDataManifestCache } from '../../../data/dataManifestRepository';
import {
  clearGalaxyTileRepositoryCache,
  seedGalaxyShardsIndex,
  seedGalaxyTile,
} from '../../../data/galaxyTileRepository';
import {
  APERTURE_ACTIVE_CUTOFF_MOBILE,
  registerWebGLGpuTelemetry,
  resetDeviceTierRuntimeState,
} from '../../../services/deviceTierService';
import { THROTTLE_INTERVAL_MS } from '../../../services/galaxy/galaxyApertureRanking';
import {
  MAX_NEIGHBOURHOOD_ISM_DRAW_CALLS,
  type NeighbourhoodIsmEntityMetadata,
} from '../../../services/galaxy/neighbourhoodIsmPacker';
import { useNeighbourhoodIsmStore } from '../../../stores/useNeighbourhoodIsmStore';
import { useThreeTokenStore } from '../../../stores/useThreeTokenStore';
import type {
  GalaxyShardsIndexManifest,
  GalaxyShardTileDescriptor,
  GalaxyTileLod,
} from '../../../types/galaxyShards';
import {
  GALAXY_CONFIDENCE_CANDIDATE,
  GALAXY_CONFIDENCE_CONFIRMED,
  GALAXY_CONFIDENCE_PROJECTED,
  GALAXY_SOURCE_BIT_ONEILL_LOCAL_BUBBLE,
} from '../../../utils/galaxyFieldCodec';
import {
  GalaxyHullKindCode,
  type GalaxyTileEllipsoidRecord,
  type GalaxyTileMeshBlock,
  type GalaxyTilePayload,
} from '../../../utils/galaxyTileCodec';
import { NOOP_RAYCAST } from '../engineConfig';
import { SpatialEntityProvider } from '../entity/SpatialEntityProvider';
import { createSpatialEntityStore } from '../entity/SpatialEntityStore';
import { SpatialFrameProvider } from '../instrument/SpatialFrameProvider';
import { CartographicHullMaterial } from '../materials/CartographicHullMaterial';
import { NeighbourhoodIsmHullsLayer } from './NeighbourhoodIsmHullsLayer';
import { NEIGHBOURHOOD_HULL_NEAR_FADE_PC } from './neighbourhoodIsmController';

function makeDescriptor(
  tileId: string,
  boundsKpc: readonly [number, number, number, number, number, number],
  lod: GalaxyTileLod = 2,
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
  kindCode: number = GalaxyHullKindCode.MolecularCloud,
  confidenceCode: number = GALAXY_CONFIDENCE_CONFIRMED,
  offsetKpc: readonly [number, number, number] = [0, 0, 0],
): GalaxyTileMeshBlock<Uint16Array> {
  const [ox, oy, oz] = offsetKpc;
  return {
    entityId,
    name: `Mesh ${entityId}`,
    kindCode,
    confidenceCode,
    characteristicRadiusPc: 20,
    centerKpc: [ox, oy, oz],
    positionsKpc: new Float32Array([
      ox, oy, oz,
      ox + 0.004, oy, oz,
      ox, oy + 0.004, oz,
    ]),
    normals: new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1]),
    indices: new Uint16Array([0, 1, 2]),
  };
}

function makeEllipsoid(
  entityId: string,
  kindCode: number = GalaxyHullKindCode.LocalIsmCloud,
  confidenceCode: number = GALAXY_CONFIDENCE_CANDIDATE,
  centerKpc: readonly [number, number, number] = [0.003, -0.002, 0],
): GalaxyTileEllipsoidRecord {
  return {
    entityId,
    name: `Ellipsoid ${entityId}`,
    kindCode,
    confidenceCode,
    characteristicRadiusPc: 12,
    centerKpc,
    semiAxesKpc: [0.008, 0.005, 0.004],
    quaternion: [0, 0, 0, 1],
  };
}

function makePayload(
  meshes: readonly GalaxyTileMeshBlock<Uint16Array>[],
  ellipsoids: readonly GalaxyTileEllipsoidRecord[],
  lod: GalaxyTileLod = 2,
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

function requireGroup(nodeInstance: unknown): THREE.Group {
  if (!(nodeInstance instanceof THREE.Group)) {
    throw new Error('Expected THREE.Group instance');
  }
  return nodeInstance;
}

describe('NeighbourhoodIsmHullsLayer', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-01-01T00:00:00.000Z'));
    clearGalaxyTileRepositoryCache();
    clearDataManifestCache();
    useThreeTokenStore.getState().resetTokens();
    useNeighbourhoodIsmStore.getState().resetNeighbourhoodIsmStore();
    resetDeviceTierRuntimeState();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    clearGalaxyTileRepositoryCache();
    clearDataManifestCache();
    useThreeTokenStore.getState().resetTokens();
    useNeighbourhoodIsmStore.getState().resetNeighbourhoodIsmStore();
    resetDeviceTierRuntimeState();
  });

  it('renders LOD 2 parsec-scaled hulls with NOOP_RAYCAST, renderOrder -2, parsec fade uniforms, and <= 4 draw calls', async () => {
    const descLod2 = makeDescriptor('lod2-origin', [-0.1, -0.1, -0.1, 0.1, 0.1, 0.1], 2);
    const descLod0 = makeDescriptor('lod0-ignored', [-1, -1, -1, 1, 1, 1], 0);
    seedGalaxyTile(
      descLod2.logicalPath,
      makePayload(
        [
          makeMesh('cloud-1', GalaxyHullKindCode.MolecularCloud, GALAXY_CONFIDENCE_CONFIRMED),
          makeMesh('cav-1', GalaxyHullKindCode.CavityBubble, GALAXY_CONFIDENCE_PROJECTED),
          makeMesh('cluster-skip', GalaxyHullKindCode.StellarCluster, GALAXY_CONFIDENCE_CONFIRMED),
        ],
        [
          makeEllipsoid('ell-cloud-1', GalaxyHullKindCode.HiiRegion, GALAXY_CONFIDENCE_CONFIRMED),
          makeEllipsoid('ell-snr-1', GalaxyHullKindCode.SupernovaRemnant, GALAXY_CONFIDENCE_CANDIDATE),
        ],
      ),
    );
    seedGalaxyTile(descLod0.logicalPath, makePayload([makeMesh('lod0-skip')], [], 0));
    seedGalaxyShardsIndex(makeManifest([descLod0, descLod2]));

    const onActiveEntitiesChange = vi.fn<(entities: readonly NeighbourhoodIsmEntityMetadata[]) => void>();
    const renderer = await ReactThreeTest.create(
      <SpatialFrameProvider frame={GALACTIC_FRAME} focusPoint={[0, 0, 0]} lockToFocusPoint={false}>
        <NeighbourhoodIsmHullsLayer
          getMaxUploadsPerFrame={() => 4}
          onActiveEntitiesChange={onActiveEntitiesChange}
        />
      </SpatialFrameProvider>,
    );

    const groupNode = renderer.scene.find((node) => node.props.name === 'neighbourhood-ism-hulls-layer');
    const group = requireGroup(groupNode.instance);

    await ReactThreeTest.act(async () => {
      await renderer.advanceFrames(1, 0.016);
    });

    expect(group.children.length).toBe(4);
    expect(group.children.length).toBeLessThanOrEqual(MAX_NEIGHBOURHOOD_ISM_DRAW_CALLS);

    for (const child of group.children) {
      expect(child.raycast).toBe(NOOP_RAYCAST);
      expect(child.renderOrder).toBe(-2);
      if (!(child instanceof THREE.Mesh)) {
        throw new Error('Expected THREE.Mesh child');
      }
      const mat = child.material;
      if (!(mat instanceof CartographicHullMaterial)) {
        throw new Error('Expected CartographicHullMaterial');
      }
      expect(mat.uniforms.uNearFadeRange.value.x).toBeCloseTo(NEIGHBOURHOOD_HULL_NEAR_FADE_PC[0]);
      expect(mat.uniforms.uNearFadeRange.value.y).toBeCloseTo(NEIGHBOURHOOD_HULL_NEAR_FADE_PC[1]);
      expect(mat.side).toBe(child instanceof THREE.InstancedMesh ? THREE.FrontSide : THREE.DoubleSide);
      if (mat.patternMode === 'cavity-hatch') {
        expect(mat.uniforms.uZoomFadeRange.value.x).toBeCloseTo(10.0);
        expect(mat.uniforms.uZoomFadeRange.value.y).toBeCloseTo(120.0);
        expect(mat.uniforms.uCloseOpacityScale.value).toBeCloseTo(0.62);
        expect(mat.uniforms.uOpacityScale.value).toBeCloseTo(0.72);
        expect(mat.uniforms.uOutsideAlphaScale.value).toBeCloseTo(0.16);
      } else {
        expect(mat.uniforms.uZoomFadeRange.value.x).toBeCloseTo(10.0);
        expect(mat.uniforms.uZoomFadeRange.value.y).toBeCloseTo(120.0);
        expect(mat.uniforms.uCloseOpacityScale.value).toBeCloseTo(0.56);
        expect(mat.uniforms.uOpacityScale.value).toBeCloseTo(0.72);
        expect(mat.uniforms.uOutsideAlphaScale.value).toBeCloseTo(0.16);
      }
    }

    await vi.waitFor(() => expect(onActiveEntitiesChange).toHaveBeenCalledTimes(1));
    const notifiedEntities = onActiveEntitiesChange.mock.calls[0]?.[0] ?? [];
    expect(notifiedEntities).toHaveLength(4);
    expect(notifiedEntities[0]?.centerPc).toHaveLength(3);

    await renderer.unmount();
  });

  it('commits throttled pc aperture rankings with pinned SpatialEntityStore IDs and resets store on unmount', async () => {
    const entityStore = createSpatialEntityStore({
      focusedId: 'co-miville-pinned-far',
      selectedId: 'snr-selected-far',
    });

    const meshes: GalaxyTileMeshBlock<Uint16Array>[] = [
      makeMesh('co-miville-pinned-far', GalaxyHullKindCode.MolecularCloud, GALAXY_CONFIDENCE_CONFIRMED, [0.15, 0, 0]),
      makeMesh('snr-selected-far', GalaxyHullKindCode.SupernovaRemnant, GALAXY_CONFIDENCE_CANDIDATE, [-0.14, 0, 0]),
      { ...makeMesh('landmark-cavity', GalaxyHullKindCode.CavityBubble, GALAXY_CONFIDENCE_CONFIRMED, [0, 0, 0]), characteristicRadiusPc: 45 },
    ];
    for (let i = 0; i < 45; i++) {
      meshes.push(
        makeMesh(`co-miville-bulk-${i}`, GalaxyHullKindCode.HiiRegion, GALAXY_CONFIDENCE_CANDIDATE, [0.00002 * i, 0, 0]),
      );
    }

    const desc = makeDescriptor('lod2-dense', [-0.2, -0.2, -0.2, 0.2, 0.2, 0.2], 2);
    seedGalaxyTile(desc.logicalPath, makePayload(meshes, [makeEllipsoid('local-ism-ell', GalaxyHullKindCode.LocalIsmCloud)]));
    seedGalaxyShardsIndex(makeManifest([desc]));

    const renderer = await ReactThreeTest.create(
      <SpatialFrameProvider frame={GALACTIC_FRAME} focusPoint={[0, 0, 0]} lockToFocusPoint={false}>
        <SpatialEntityProvider store={entityStore}>
          <NeighbourhoodIsmHullsLayer getMaxUploadsPerFrame={() => 4} />
        </SpatialEntityProvider>
      </SpatialFrameProvider>,
      { width: 390, height: 844, camera: { position: [0, 0, 34.9] } },
    );

    await ReactThreeTest.act(async () => {
      await renderer.advanceFrames(1, 0.016);
    });

    const ismState = useNeighbourhoodIsmStore.getState();
    expect(ismState.activeOrderedIsmIds).toHaveLength(APERTURE_ACTIVE_CUTOFF_MOBILE);
    expect(ismState.activeOrderedIsmIds).toContain('co-miville-pinned-far');
    expect(ismState.activeOrderedIsmIds).toContain('snr-selected-far');
    expect(ismState.activeOrderedIsmIds).toContain('landmark-cavity');

    const cavityEntity = ismState.activeIsmSpatialEntities.find((e) => e.id === 'landmark-cavity');
    expect(cavityEntity?.classification).toBe('ism');
    expect(cavityEntity?.alwaysShowActiveLabel).toBe(true);
    expect(cavityEntity?.data?.isIsmStructure).toBe(true);
    expect(cavityEntity?.data?.reticleType).toBe('ism');
    expect(typeof cavityEntity?.data?.radiusPc).toBe('number');
    const localIsmEntity = ismState.activeIsmSpatialEntities.find((e) => e.id === 'local-ism-ell');
    if (localIsmEntity) {
      expect(localIsmEntity.alwaysShowActiveLabel).toBeUndefined();
    }

    const snrEntity = ismState.activeIsmSpatialEntities.find((e) => e.id === 'snr-selected-far');
    expect(snrEntity?.classification).toBe('supernova-remnant');
    expect(snrEntity?.alwaysShowActiveLabel).toBeUndefined();
    expect(snrEntity?.data?.reticleType).toBe('supernova-remnant');

    const cloudEntity = ismState.activeIsmSpatialEntities.find((e) => e.id === 'co-miville-pinned-far');
    expect(cloudEntity?.classification).toBe('nebula');
    expect(cloudEntity?.alwaysShowActiveLabel).toBeUndefined();
    expect(cloudEntity?.data?.reticleType).toBe('nebula');

    const bulkCloudEntity = ismState.activeIsmSpatialEntities.find((e) => e.id.startsWith('co-miville-bulk-'));
    expect(bulkCloudEntity).toBeDefined();
    expect(bulkCloudEntity?.alwaysShowActiveLabel).toBeFalsy();

    const prevRevision = ismState.revision;
    await ReactThreeTest.act(async () => {
      await renderer.update(
        <SpatialFrameProvider frame={GALACTIC_FRAME} focusPoint={[5, 0, 0]} lockToFocusPoint={false}>
          <SpatialEntityProvider store={entityStore}>
            <NeighbourhoodIsmHullsLayer getMaxUploadsPerFrame={() => 4} />
          </SpatialEntityProvider>
        </SpatialFrameProvider>,
      );
    });
    await ReactThreeTest.act(async () => {
      await renderer.advanceFrames(1, 0.016);
    });

    expect(useNeighbourhoodIsmStore.getState().focusPointPc).toEqual([0, 0, 0]);

    await ReactThreeTest.act(async () => {
      vi.advanceTimersByTime(THROTTLE_INTERVAL_MS);
    });
    expect(useNeighbourhoodIsmStore.getState().focusPointPc).toEqual([5, 0, 0]);
    expect(useNeighbourhoodIsmStore.getState().revision).toBe(prevRevision);

    await renderer.unmount();
    expect(useNeighbourhoodIsmStore.getState().rankedIsmCandidates).toEqual([]);
    expect(useNeighbourhoodIsmStore.getState().activeOrderedIsmIds).toEqual([]);
    expect(useNeighbourhoodIsmStore.getState().activeIsmSpatialEntities).toEqual([]);
  });

  it('updates semantic colours in-place and disposes geometries and materials on eviction and unmount', async () => {
    const descNear = makeDescriptor('tile-near', [-0.1, -0.1, -0.1, 0.1, 0.1, 0.1], 2);
    const descFar = makeDescriptor('tile-far', [0.8, 0.8, -0.1, 0.95, 0.95, 0.1], 2);
    seedGalaxyTile(
      descNear.logicalPath,
      makePayload(
        [makeMesh('near-cloud', GalaxyHullKindCode.MolecularCloud)],
        [makeEllipsoid('near-ell', GalaxyHullKindCode.LocalIsmCloud)],
      ),
    );
    seedGalaxyTile(
      descFar.logicalPath,
      makePayload([makeMesh('far-cav', GalaxyHullKindCode.CavityBubble, GALAXY_CONFIDENCE_CONFIRMED, [0.85, 0.85, 0])], []),
    );
    seedGalaxyShardsIndex(makeManifest([descNear, descFar]));

    const renderer = await ReactThreeTest.create(
      <SpatialFrameProvider frame={GALACTIC_FRAME} focusPoint={[0, 0, 0]} lockToFocusPoint={false}>
        <NeighbourhoodIsmHullsLayer getMaxUploadsPerFrame={() => 4} opacity={0.75} />
      </SpatialFrameProvider>,
    );

    const group = requireGroup(
      renderer.scene.find((node) => node.props.name === 'neighbourhood-ism-hulls-layer').instance,
    );

    await ReactThreeTest.act(async () => {
      await renderer.advanceFrames(1, 0.016);
    });
    expect(group.children).toHaveLength(2);

    const nearMesh = group.children.find(
      (c): c is THREE.Mesh => c instanceof THREE.Mesh && !(c instanceof THREE.InstancedMesh),
    );
    const nearInst = group.children.find(
      (c): c is THREE.InstancedMesh => c instanceof THREE.InstancedMesh,
    );
    if (!nearMesh || !nearInst || !(nearMesh.material instanceof CartographicHullMaterial)) {
      throw new Error('Expected near mesh, instanced mesh, and CartographicHullMaterial');
    }
    const cloudMat = nearMesh.material;
    const initialVersion = cloudMat.version;
    expect(cloudMat.uniforms.uOpacity.value).toBeCloseTo(0.75);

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

    await ReactThreeTest.act(async () => {
      await renderer.advanceFrames(1, 0.016);
    });
    expect(nearMesh.material).toBe(cloudMat);
    expect(cloudMat.version).toBe(initialVersion);
    expect(cloudMat.color.getHexString()).toBe('11ccaa');
    expect(cloudMat.secondaryColor.getHexString()).toBe('ee8833');

    const nearGeomDisposeSpy = vi.spyOn(nearMesh.geometry, 'dispose');
    const nearInstGeomDisposeSpy = vi.spyOn(nearInst.geometry, 'dispose');
    const nearInstDisposeSpy = vi.spyOn(nearInst, 'dispose');

    await ReactThreeTest.act(async () => {
      await renderer.update(
        <SpatialFrameProvider frame={GALACTIC_FRAME} focusPoint={[850, 850, 0]} lockToFocusPoint={false}>
          <NeighbourhoodIsmHullsLayer getMaxUploadsPerFrame={() => 4} opacity={0.75} />
        </SpatialFrameProvider>,
      );
    });
    await ReactThreeTest.act(async () => {
      await renderer.advanceFrames(1, 0.016);
    });

    expect(nearGeomDisposeSpy).toHaveBeenCalledTimes(1);
    expect(nearInstGeomDisposeSpy).toHaveBeenCalledTimes(1);
    expect(nearInstDisposeSpy).toHaveBeenCalledTimes(1);
    expect(group.children).toHaveLength(1);

    const farMesh = group.children[0];
    if (!(farMesh instanceof THREE.Mesh) || !(farMesh.material instanceof CartographicHullMaterial)) {
      throw new Error('Expected far mesh with CartographicHullMaterial');
    }
    const farMat = farMesh.material;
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

  it('uses low-poly 8x6 sphere geometry and FrontSide cloud mesh on constrained GPUs', async () => {
    registerWebGLGpuTelemetry({ gpuRenderer: 'Google SwiftShader' });
    const desc = makeDescriptor('swift-tile', [-0.1, -0.1, -0.1, 0.1, 0.1, 0.1], 2);
    seedGalaxyTile(
      desc.logicalPath,
      makePayload(
        [makeMesh('swift-cloud', GalaxyHullKindCode.MolecularCloud)],
        [makeEllipsoid('swift-ell', GalaxyHullKindCode.LocalIsmCloud)],
      ),
    );
    seedGalaxyShardsIndex(makeManifest([desc]));

    const swiftRenderer = await ReactThreeTest.create(
      <SpatialFrameProvider frame={GALACTIC_FRAME} focusPoint={[0, 0, 0]} lockToFocusPoint={false}>
        <NeighbourhoodIsmHullsLayer getMaxUploadsPerFrame={() => 4} />
      </SpatialFrameProvider>,
    );
    const swiftGroup = requireGroup(
      swiftRenderer.scene.find((node) => node.props.name === 'neighbourhood-ism-hulls-layer').instance,
    );
    await ReactThreeTest.act(async () => {
      await swiftRenderer.advanceFrames(1, 0.016);
    });

    const swiftMesh = swiftGroup.children.find(
      (c): c is THREE.Mesh => c instanceof THREE.Mesh && !(c instanceof THREE.InstancedMesh),
    );
    const swiftInst = swiftGroup.children.find(
      (c): c is THREE.InstancedMesh => c instanceof THREE.InstancedMesh,
    );
    expect((swiftMesh?.material as CartographicHullMaterial | undefined)?.side).toBe(THREE.FrontSide);
    const expectedSwiftSphere = new THREE.SphereGeometry(1, 8, 6);
    expect(swiftInst?.geometry.getAttribute('position').count).toBe(
      expectedSwiftSphere.getAttribute('position').count,
    );
    expectedSwiftSphere.dispose();

    await swiftRenderer.unmount();
  });
});
