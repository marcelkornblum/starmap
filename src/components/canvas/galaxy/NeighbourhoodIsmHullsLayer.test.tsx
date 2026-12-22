import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import ReactThreeTest from '@react-three/test-renderer';
import * as THREE from 'three';
import {
  GALAXY_CONFIDENCE_CANDIDATE,
  GALAXY_CONFIDENCE_CONFIRMED,
  GALAXY_CONFIDENCE_PROJECTED,
} from '../../../config/galacticConstants';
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
  buildNeighbourhoodIsmBatchSnapshot,
  type NeighbourhoodIsmEntityMetadata,
} from '../../../services/galaxy/neighbourhoodIsmPacker';
import * as galaxyApertureRanking from '../../../services/galaxy/galaxyApertureRanking';
import { useNeighbourhoodIsmStore } from '../../../stores/useNeighbourhoodIsmStore';
import { useThreeTokenStore } from '../../../stores/useThreeTokenStore';
import type {
  GalaxyShardsIndexManifest,
  GalaxyShardTileDescriptor,
  GalaxyTileLod,
} from '../../../types/galaxyShards';
import {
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
import { CARTOGRAPHIC_HULL_FRAGMENT_SHADER } from '../materials/cartographicHullShaders';
import { NeighbourhoodIsmHullsLayer } from './NeighbourhoodIsmHullsLayer';
import { NEIGHBOURHOOD_HULL_NEAR_FADE_PC } from './neighbourhoodIsmMaterials';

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

  it('commits throttled pc aperture rankings within cutoff, preserves pinned ISM entities when over cutoff, and resets store on unmount', async () => {
    const entityStore = createSpatialEntityStore({
      focusedId: 'co-miville-pinned-far',
      selectedId: 'snr-selected-far',
    });

    const meshes: GalaxyTileMeshBlock<Uint16Array>[] = [
      makeMesh('co-miville-pinned-far', GalaxyHullKindCode.MolecularCloud, GALAXY_CONFIDENCE_CONFIRMED, [0.008, 0, 0]),
      makeMesh('snr-selected-far', GalaxyHullKindCode.SupernovaRemnant, GALAXY_CONFIDENCE_CANDIDATE, [-0.007, 0, 0]),
      { ...makeMesh('landmark-cavity', GalaxyHullKindCode.CavityBubble, GALAXY_CONFIDENCE_CONFIRMED, [0, 0, 0]), characteristicRadiusPc: 45 },
    ];
    for (let i = 0; i < 30; i++) {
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
    expect(ismState.totalInApertureIsmCount).toBe(34);
    expect(ismState.activeOrderedIsmIds).toHaveLength(34);
    expect(ismState.activeOrderedIsmIds).toContain('co-miville-pinned-far');
    expect(ismState.activeOrderedIsmIds).toContain('snr-selected-far');
    expect(ismState.activeOrderedIsmIds).toContain('landmark-cavity');

    const cavityEntity = ismState.activeIsmSpatialEntities.find((e) => e.id === 'landmark-cavity');
    expect(cavityEntity?.classification).toBe('ism');
    expect(cavityEntity?.data?.isIsmStructure).toBe(true);
    expect(cavityEntity?.data?.reticleType).toBe('ism');
    expect(typeof cavityEntity?.data?.radiusPc).toBe('number');

    const snrEntity = ismState.activeIsmSpatialEntities.find((e) => e.id === 'snr-selected-far');
    expect(snrEntity?.classification).toBe('supernova-remnant');
    expect(snrEntity?.data?.reticleType).toBe('supernova-remnant');

    const cloudEntity = ismState.activeIsmSpatialEntities.find((e) => e.id === 'co-miville-pinned-far');
    expect(cloudEntity?.classification).toBe('nebula');
    expect(cloudEntity?.data?.reticleType).toBe('nebula');

    const bulkCloudEntity = ismState.activeIsmSpatialEntities.find((e) => e.id.startsWith('co-miville-bulk-'));
    expect(bulkCloudEntity).toBeDefined();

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
    expect(useNeighbourhoodIsmStore.getState().totalInApertureIsmCount).toBe(0);

    const overMeshes: GalaxyTileMeshBlock<Uint16Array>[] = [
      makeMesh('co-miville-pinned-far', GalaxyHullKindCode.MolecularCloud, GALAXY_CONFIDENCE_CONFIRMED, [0.008, 0, 0]),
    ];
    for (let i = 0; i < 45; i++) {
      overMeshes.push(
        makeMesh(`over-bulk-${i}`, GalaxyHullKindCode.HiiRegion, GALAXY_CONFIDENCE_CANDIDATE, [0.00002 * i, 0, 0]),
      );
    }
    const overDesc = makeDescriptor('lod2-over', [-0.2, -0.2, -0.2, 0.2, 0.2, 0.2], 2);
    clearGalaxyTileRepositoryCache();
    seedGalaxyTile(overDesc.logicalPath, makePayload(overMeshes, []));
    seedGalaxyShardsIndex(makeManifest([overDesc]));

    const overStore = createSpatialEntityStore({ focusedId: 'co-miville-pinned-far' });
    const overRenderer = await ReactThreeTest.create(
      <SpatialFrameProvider frame={GALACTIC_FRAME} focusPoint={[0, 0, 0]} lockToFocusPoint={false}>
        <SpatialEntityProvider store={overStore}>
          <NeighbourhoodIsmHullsLayer getMaxUploadsPerFrame={() => 4} />
        </SpatialEntityProvider>
      </SpatialFrameProvider>,
      { width: 390, height: 844, camera: { position: [0, 0, 34.9] } },
    );
    await ReactThreeTest.act(async () => {
      await overRenderer.advanceFrames(1, 0.016);
    });

    const overState = useNeighbourhoodIsmStore.getState();
    expect(overState.totalInApertureIsmCount).toBe(46);
    expect(overState.totalInApertureIsmCount).toBeGreaterThan(APERTURE_ACTIVE_CUTOFF_MOBILE);
    expect(overState.activeOrderedIsmIds).toEqual([]);
    expect(overState.rankedIsmCandidates).toEqual([]);
    expect(overState.activeIsmSpatialEntities).toEqual([]);
    expect(overState.pinnedIsmSpatialEntities.map((e) => e.id)).toEqual(['co-miville-pinned-far']);

    await overRenderer.unmount();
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

  it('skips procedural hatch evaluation when baseEnvelope <= 0.004, caches scaled LOD 2 tiles, and coalesces > 4 tiles in one bucket upload', async () => {
    const discardIdx = CARTOGRAPHIC_HULL_FRAGMENT_SHADER.indexOf('if (baseEnvelope <= 0.004)');
    const hatchIdx = CARTOGRAPHIC_HULL_FRAGMENT_SHADER.indexOf('evaluateCavityHatch(screenPx');
    expect(discardIdx).toBeGreaterThan(-1);
    expect(hatchIdx).toBeGreaterThan(discardIdx);

    const payloadA = makePayload([makeMesh('cache-mesh-a')], [makeEllipsoid('cache-ell-a')]);
    const resident = new Map<string, GalaxyTilePayload>([['tile-cache-a', payloadA]]);
    const snap1 = buildNeighbourhoodIsmBatchSnapshot(resident, 1);
    const snap2 = buildNeighbourhoodIsmBatchSnapshot(resident, 2);
    expect(snap2.activeIsmEntities[0]).toBe(snap1.activeIsmEntities[0]);
    expect(snap2.spatialGridPc.items[0]).toBe(snap1.spatialGridPc.items[0]);

    const descriptors: GalaxyShardTileDescriptor[] = [];
    for (let i = 0; i < 6; i++) {
      const desc = makeDescriptor(`lod2-batch-${i}`, [-0.1, -0.1, -0.1, 0.1, 0.1, 0.1], 2);
      descriptors.push(desc);
      seedGalaxyTile(
        desc.logicalPath,
        makePayload([makeMesh(`batch-cloud-${i}`, GalaxyHullKindCode.MolecularCloud, GALAXY_CONFIDENCE_CONFIRMED, [0.0002 * i, 0, 0])], []),
      );
    }
    seedGalaxyShardsIndex(makeManifest(descriptors));

    const renderer = await ReactThreeTest.create(
      <SpatialFrameProvider frame={GALACTIC_FRAME} focusPoint={[0, 0, 0]} lockToFocusPoint={false}>
        <NeighbourhoodIsmHullsLayer />
      </SpatialFrameProvider>,
      { camera: { position: [0, 0, 10] } },
    );

    await ReactThreeTest.act(async () => {
      await renderer.advanceFrames(1, 0.016);
    });

    expect(useNeighbourhoodIsmStore.getState().rankedIsmCandidates).toHaveLength(6);
    const batchGroup = requireGroup(
      renderer.scene.find((node) => node.props.name === 'neighbourhood-ism-hulls-layer').instance,
    );
    expect(batchGroup.visible).toBe(true);

    await ReactThreeTest.act(async () => {
      registerWebGLGpuTelemetry({ gpuRenderer: 'Google SwiftShader' });
    });
    expect(batchGroup.visible).toBe(true);
    expect(useNeighbourhoodIsmStore.getState().rankedIsmCandidates).toHaveLength(6);

    await renderer.unmount();

    const swiftDesc = makeDescriptor('lod2-swift', [-0.1, -0.1, -0.1, 0.1, 0.1, 0.1], 2);
    seedGalaxyTile(swiftDesc.logicalPath, makePayload([], [makeEllipsoid('swift-ell')]));
    seedGalaxyShardsIndex(makeManifest([swiftDesc]));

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
    expect(swiftGroup.visible).toBe(true);
    const swiftInst = swiftGroup.children.find(
      (c): c is THREE.InstancedMesh => c instanceof THREE.InstancedMesh,
    );
    const expectedSwiftSphere = new THREE.SphereGeometry(1, 8, 6);
    expect(swiftInst?.geometry.getAttribute('position').count).toBe(
      expectedSwiftSphere.getAttribute('position').count,
    );
    expectedSwiftSphere.dispose();

    await swiftRenderer.unmount();
  });

  it('skips redundant aperture ranking when focus, aperture, cutoff, revision, and pinned IDs are unchanged', async () => {
    const desc = makeDescriptor('lod2-idle', [-0.1, -0.1, -0.1, 0.1, 0.1, 0.1], 2);
    seedGalaxyTile(desc.logicalPath, makePayload([makeMesh('idle-cloud')], []));
    seedGalaxyShardsIndex(makeManifest([desc]));

    const rankSpy = vi.spyOn(galaxyApertureRanking, 'rankGalaxyApertureCandidates');
    const entityStore = createSpatialEntityStore({ focusedId: 'sol' });

    const renderer = await ReactThreeTest.create(
      <SpatialFrameProvider frame={GALACTIC_FRAME} focusPoint={[0, 0, 0]} lockToFocusPoint={false}>
        <SpatialEntityProvider store={entityStore}>
          <NeighbourhoodIsmHullsLayer getMaxUploadsPerFrame={() => 4} />
        </SpatialEntityProvider>
      </SpatialFrameProvider>,
      { camera: { position: [0, 0, 35] } },
    );

    await ReactThreeTest.act(async () => {
      await renderer.advanceFrames(1, 0.016);
    });
    const callsAfterHydration = rankSpy.mock.calls.length;
    expect(callsAfterHydration).toBe(1);

    await ReactThreeTest.act(async () => {
      await renderer.advanceFrames(5, 0.016);
    });
    expect(rankSpy.mock.calls.length).toBe(callsAfterHydration);

    rankSpy.mockRestore();
    await renderer.unmount();
  });

  it('clamps partially intersecting ISM anchors and re-commits at 80ms throttle when anchor drifts > (0.06 * R)^2', async () => {
    const desc = makeDescriptor('lod2-partial', [-0.2, -0.2, -0.2, 0.2, 0.2, 0.2], 2);
    const partialEll = makeEllipsoid(
      'partial-ism-ell',
      GalaxyHullKindCode.MolecularCloud,
      GALAXY_CONFIDENCE_CONFIRMED,
      [0.014, 0, 0],
    );
    seedGalaxyTile(desc.logicalPath, makePayload([], [partialEll]));
    seedGalaxyShardsIndex(makeManifest([desc]));

    const renderer = await ReactThreeTest.create(
      <SpatialFrameProvider frame={GALACTIC_FRAME} focusPoint={[0, 0, 0]} lockToFocusPoint={false}>
        <NeighbourhoodIsmHullsLayer getMaxUploadsPerFrame={() => 4} />
      </SpatialFrameProvider>,
      { camera: { position: [0, 0, 34.9], fov: GALACTIC_FRAME.camera.baseFov } },
    );

    await ReactThreeTest.act(async () => {
      await renderer.advanceFrames(1, 0.016);
    });

    const initialEntity = useNeighbourhoodIsmStore.getState().activeIsmSpatialEntities.find(
      (e) => e.id === 'partial-ism-ell',
    );
    expect(Array.isArray(initialEntity?.position) ? initialEntity.position[0] : undefined).toBeCloseTo(6.8, 4);
    expect(initialEntity?.data?.truePosition).toEqual([14, 0, 0]);
    expect(initialEntity?.data?.isAnchorClamped).toBe(true);

    await ReactThreeTest.act(async () => {
      await renderer.update(
        <SpatialFrameProvider frame={GALACTIC_FRAME} focusPoint={[1.5, 0, 0]} lockToFocusPoint={false}>
          <NeighbourhoodIsmHullsLayer getMaxUploadsPerFrame={() => 4} />
        </SpatialFrameProvider>,
      );
    });
    await ReactThreeTest.act(async () => {
      await renderer.advanceFrames(1, 0.016);
    });

    expect(useNeighbourhoodIsmStore.getState().focusPointPc).toEqual([0, 0, 0]);

    await ReactThreeTest.act(async () => {
      vi.advanceTimersByTime(80);
    });

    const driftedEntity = useNeighbourhoodIsmStore.getState().activeIsmSpatialEntities.find(
      (e) => e.id === 'partial-ism-ell',
    );
    expect(useNeighbourhoodIsmStore.getState().focusPointPc).toEqual([1.5, 0, 0]);
    expect(Array.isArray(driftedEntity?.position) ? driftedEntity.position[0] : undefined).toBeCloseTo(8.3063, 3);

    await renderer.unmount();
  });
});
