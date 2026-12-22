import { describe, expect, it } from 'vitest';
import { GALAXY_CONFIDENCE_CONFIRMED } from '../../config/galacticConstants';
import { GALAXY_SOURCE_BIT_MIVILLE_2017_CO } from '../../utils/galaxyFieldCodec';
import {
  GALAXY_TILE_VERSION,
  GalaxyHullKindCode,
  type GalaxyTileEllipsoidRecord,
  type GalaxyTileMeshBlock,
  type GalaxyTilePayload,
} from '../../utils/galaxyTileCodec';
import {
  collectLodEntities,
  isGalaxyActiveTileEntity,
  mergeCollectedLodEntities,
} from './galaxyTileBatchCollection';

function makeMesh(entityId: string, kindCode: number): GalaxyTileMeshBlock<Uint16Array> {
  return {
    entityId,
    name: entityId,
    kindCode,
    confidenceCode: GALAXY_CONFIDENCE_CONFIRMED,
    reticleType: kindCode === GalaxyHullKindCode.CavityBubble ? 'ism' : 'nebula',
    isLandmark: false,
    isRenderEligible: kindCode !== GalaxyHullKindCode.StellarCluster,
    characteristicRadiusPc: 120,
    center: [0, 0, 0],
    positions: new Float32Array([0, 0, 0, 10, 0, 0, 0, 10, 0]),
    normals: new Float32Array(9),
    indices: new Uint16Array([0, 1, 2]),
  };
}

function makeEll(
  entityId: string,
  kindCode: number,
  maxAxis: number,
  isLandmark = false,
): GalaxyTileEllipsoidRecord {
  return {
    entityId,
    name: entityId,
    kindCode,
    confidenceCode: GALAXY_CONFIDENCE_CONFIRMED,
    reticleType: kindCode === GalaxyHullKindCode.StellarCluster ? 'stellar-cluster' : 'nebula',
    isLandmark,
    isRenderEligible: kindCode !== GalaxyHullKindCode.StellarCluster && maxAxis <= 450,
    characteristicRadiusPc: maxAxis,
    center: [0, 0, 0],
    semiAxes: [maxAxis, 10, 10],
    quaternion: [0, 0, 0, 1],
  };
}

function makeTile(
  lod: 0 | 1 | 2,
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

describe('galaxyTileBatchCollection', () => {
  it('gates LOD 0 ellipsoids in isGalaxyActiveTileEntity using size, landmark, and available finer LODs', () => {
    const baseMesh = makeMesh('m0', GalaxyHullKindCode.MolecularCloud);
    expect(
      isGalaxyActiveTileEntity({
        lod: 0,
        geometryKind: 'mesh',
        entity: baseMesh,
        isRenderEligible: true,
        maxAxisPc: 5,
        hasLod1Tiles: false,
        hasLod2Tiles: false,
      }),
    ).toBe(true);

    const tinyBulk = makeEll('tiny', GalaxyHullKindCode.MolecularCloud, 15, false);
    const midBulk = makeEll('mid', GalaxyHullKindCode.MolecularCloud, 40, false);
    const largeBulk = makeEll('large', GalaxyHullKindCode.MolecularCloud, 120, false);
    const landmark = makeEll('seed', GalaxyHullKindCode.StellarCluster, 8, true);

    expect(
      isGalaxyActiveTileEntity({ lod: 0, geometryKind: 'ellipsoid', entity: tinyBulk, isRenderEligible: true, maxAxisPc: 15, hasLod1Tiles: true, hasLod2Tiles: false }),
    ).toBe(false);
    expect(
      isGalaxyActiveTileEntity({ lod: 0, geometryKind: 'ellipsoid', entity: tinyBulk, isRenderEligible: true, maxAxisPc: 15, hasLod1Tiles: false, hasLod2Tiles: true }),
    ).toBe(true);
    expect(
      isGalaxyActiveTileEntity({ lod: 0, geometryKind: 'ellipsoid', entity: midBulk, isRenderEligible: true, maxAxisPc: 40, hasLod1Tiles: false, hasLod2Tiles: true }),
    ).toBe(false);
    expect(
      isGalaxyActiveTileEntity({ lod: 0, geometryKind: 'ellipsoid', entity: midBulk, isRenderEligible: true, maxAxisPc: 40, hasLod1Tiles: true, hasLod2Tiles: false }),
    ).toBe(true);
    expect(
      isGalaxyActiveTileEntity({ lod: 0, geometryKind: 'ellipsoid', entity: largeBulk, isRenderEligible: true, maxAxisPc: 120, hasLod1Tiles: false, hasLod2Tiles: false }),
    ).toBe(true);
    expect(
      isGalaxyActiveTileEntity({ lod: 0, geometryKind: 'ellipsoid', entity: landmark, isRenderEligible: false, maxAxisPc: 8, hasLod1Tiles: false, hasLod2Tiles: false }),
    ).toBe(true);
    expect(
      isGalaxyActiveTileEntity({ lod: 1, geometryKind: 'ellipsoid', entity: tinyBulk, isRenderEligible: true, maxAxisPc: 15, hasLod1Tiles: false, hasLod2Tiles: false }),
    ).toBe(true);
  });

  it('collects LOD meshes and ellipsoids with cross-LOD deduplication and merges activeEntities uniquely', () => {
    const seenMeshes = new Set<string>();
    const seenElls = new Set<string>();
    const sharedCloud = makeEll('shared-cloud', GalaxyHullKindCode.MolecularCloud, 50);
    const lod0 = collectLodEntities(
      0,
      [makeTile(0, [makeMesh('cav-0', GalaxyHullKindCode.CavityBubble)], [sharedCloud])],
      seenMeshes,
      seenElls,
      true,
      true,
      isGalaxyActiveTileEntity,
    );
    const lod1 = collectLodEntities(
      1,
      [makeTile(1, [makeMesh('cav-0', GalaxyHullKindCode.CavityBubble), makeMesh('neb-1', GalaxyHullKindCode.MolecularCloud)], [sharedCloud])],
      seenMeshes,
      seenElls,
      true,
      true,
      isGalaxyActiveTileEntity,
    );
    const lod2 = collectLodEntities(2, [], seenMeshes, seenElls, true, true, isGalaxyActiveTileEntity);

    expect(lod0.cavityMeshes.map((m) => m.entityId)).toEqual(['cav-0']);
    expect(lod0.ownedEllipsoidIds).toEqual([]);
    expect(lod1.cloudMeshes.map((m) => m.entityId)).toEqual(['neb-1']);
    expect(lod1.ownedEllipsoidIds).toEqual(['shared-cloud']);

    const merged = mergeCollectedLodEntities([lod0, lod1, lod2]);
    expect(merged.activeEntities.map((e) => e.entityId)).toEqual(['cav-0', 'shared-cloud', 'neb-1']);
    expect(merged.ownedMeshIds).toEqual(['cav-0', 'neb-1']);
    expect(merged.ownedEllipsoidIds).toEqual(['shared-cloud']);
  });
});
