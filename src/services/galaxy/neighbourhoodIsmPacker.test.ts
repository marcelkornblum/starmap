import { describe, expect, it } from 'vitest';
import {
  GALAXY_CONFIDENCE_CANDIDATE,
  GALAXY_CONFIDENCE_CONFIRMED,
  GALAXY_CONFIDENCE_PROJECTED,
  PC_PER_KPC,
} from '../../config/galacticConstants';
import { GALAXY_SOURCE_BIT_ONEILL_LOCAL_BUBBLE } from '../../utils/galaxyFieldCodec';
import {
  GalaxyHullKindCode,
  type GalaxyTileEllipsoidRecord,
  type GalaxyTileMeshBlock,
  type GalaxyTilePayload,
} from '../../utils/galaxyTileCodec';
import {
  MAX_NEIGHBOURHOOD_ISM_DRAW_CALLS,
  NEIGHBOURHOOD_ISM_CELL_SIZE_PC,
  buildNeighbourhoodIsmBatchSnapshot,
  scaleEllipsoidToPc,
  scalePositionsKpcToPc,
} from './neighbourhoodIsmPacker';
import { buildApertureCommitOutputs } from '../aperture/apertureCommitOutputs';
import { rankApertureCandidates } from '../aperture/apertureRanking';
import { buildNeighbourhoodApertureSource } from '../aperture/suppliers/neighbourhoodApertureSupplier';

function makeMesh(
  entityId: string,
  kindCode: number,
  confidenceCode: number,
  positionsKpc: Float32Array,
  characteristicRadiusPc = 20,
  centerKpc: readonly [number, number, number] = [0.05, 0.02, 0],
): GalaxyTileMeshBlock<Uint16Array> {
  const vertexCount = positionsKpc.length / 3;
  const normals = new Float32Array(positionsKpc.length);
  for (let i = 0; i < vertexCount; i++) {
    normals[i * 3 + 2] = 1;
  }
  const indices = new Uint16Array([
    0,
    Math.min(1, vertexCount - 1),
    Math.min(2, vertexCount - 1),
  ]);
  return {
    entityId,
    name: `Mesh ${entityId}`,
    kindCode,
    confidenceCode,
    characteristicRadiusPc,
    centerKpc,
    positionsKpc,
    normals,
    indices,
  };
}

function makeEllipsoid(
  entityId: string,
  kindCode: number,
  confidenceCode: number,
  centerKpc: readonly [number, number, number],
  semiAxesKpc: readonly [number, number, number],
  quaternion: readonly [number, number, number, number] = [0, 0, 0, 1],
  characteristicRadiusPc = 15,
): GalaxyTileEllipsoidRecord {
  return {
    entityId,
    name: `Ellipsoid ${entityId}`,
    kindCode,
    confidenceCode,
    characteristicRadiusPc,
    centerKpc,
    semiAxesKpc,
    quaternion,
  };
}

function makePayload(
  lod: 0 | 1 | 2,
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

describe('neighbourhoodIsmPacker', () => {
  it('scales Float32Array positions and ellipsoids from kpc to pc without mutating inputs', () => {
    const input = new Float32Array([0.1, -0.2, 0.05]);
    const scaled = scalePositionsKpcToPc(input);

    expect(Array.from(scaled)).toEqual([
      Math.fround(0.1 * PC_PER_KPC),
      Math.fround(-0.2 * PC_PER_KPC),
      Math.fround(0.05 * PC_PER_KPC),
    ]);
    expect(input[0]).toBeCloseTo(0.1, 6);

    const ell = makeEllipsoid(
      'test-cloud-1',
      GalaxyHullKindCode.LocalIsmCloud,
      GALAXY_CONFIDENCE_CANDIDATE,
      [0.12, -0.04, 0.01],
      [0.08, 0.03, 0.02],
      [0, 0, Math.SQRT1_2, Math.SQRT1_2],
      35,
    );
    const scaledEll = scaleEllipsoidToPc(ell);

    expect(scaledEll.centerKpc).toEqual([120, -40, 10]);
    expect(scaledEll.semiAxesKpc).toEqual([80, 30, 20]);
    expect(scaledEll.quaternion).toEqual([0, 0, Math.SQRT1_2, Math.SQRT1_2]);
    expect(scaledEll.characteristicRadiusPc).toBe(35);
    expect(scaledEll.entityId).toBe('test-cloud-1');
    expect(ell.centerKpc).toEqual([0.12, -0.04, 0.01]);
  });

  it('ignores non-LOD-2 tiles, excludes StellarCluster and oversized ellipsoids, and caps draw calls <= 4', () => {
    const lod0Tile = makePayload(
      0,
      [
        makeMesh(
          'lod0-ignored',
          GalaxyHullKindCode.MolecularCloud,
          GALAXY_CONFIDENCE_CONFIRMED,
          new Float32Array([0, 0, 0, 0.1, 0, 0, 0, 0.1, 0]),
        ),
      ],
      [],
    );
    const lod1Tile = makePayload(
      1,
      [],
      [
        makeEllipsoid(
          'lod1-ignored',
          GalaxyHullKindCode.CavityBubble,
          GALAXY_CONFIDENCE_CONFIRMED,
          [0, 0, 0],
          [0.05, 0.05, 0.05],
        ),
      ],
    );
    const lod2TileA = makePayload(
      2,
      [
        makeMesh(
          'co-miville-cloud-1',
          GalaxyHullKindCode.MolecularCloud,
          GALAXY_CONFIDENCE_CONFIRMED,
          new Float32Array([0.01, 0, 0, 0.04, 0, 0, 0.01, 0.03, 0]),
          10,
          [0.02, 0.01, 0],
        ),
        makeMesh(
          'cluster-excluded',
          GalaxyHullKindCode.StellarCluster,
          GALAXY_CONFIDENCE_CONFIRMED,
          new Float32Array([0, 0, 0, 0.02, 0, 0, 0, 0.02, 0]),
        ),
      ],
      [
        makeEllipsoid(
          'oversized-excluded',
          GalaxyHullKindCode.MolecularCloud,
          GALAXY_CONFIDENCE_PROJECTED,
          [0.1, 0, 0],
          [0.5, 0.1, 0.1],
        ),
        makeEllipsoid(
          'cluster-ell-excluded',
          GalaxyHullKindCode.StellarCluster,
          GALAXY_CONFIDENCE_CONFIRMED,
          [0.05, 0, 0],
          [0.05, 0.05, 0.05],
        ),
        makeEllipsoid(
          'landmark-cav-1',
          GalaxyHullKindCode.CavityBubble,
          GALAXY_CONFIDENCE_CANDIDATE,
          [0.15, -0.05, 0.02],
          [0.12, 0.04, 0.03],
        ),
      ],
    );
    const lod2TileB = makePayload(
      2,
      [
        makeMesh(
          'co-miville-cloud-1',
          GalaxyHullKindCode.MolecularCloud,
          GALAXY_CONFIDENCE_CONFIRMED,
          new Float32Array([0.01, 0, 0, 0.04, 0, 0, 0.01, 0.03, 0]),
        ),
        makeMesh(
          'snr-cav-1',
          GalaxyHullKindCode.SupernovaRemnant,
          GALAXY_CONFIDENCE_PROJECTED,
          new Float32Array([-0.02, 0, 0, 0, 0.02, 0, 0, 0, 0.02]),
        ),
      ],
      [
        makeEllipsoid(
          'local-cloud-ell',
          GalaxyHullKindCode.LocalIsmCloud,
          GALAXY_CONFIDENCE_CONFIRMED,
          [-0.08, 0.04, 0],
          [0.06, 0.03, 0.02],
        ),
      ],
    );

    const resident = new Map<string, GalaxyTilePayload>([
      ['tile-lod2-b', lod2TileB],
      ['tile-lod0', lod0Tile],
      ['tile-lod1', lod1Tile],
      ['tile-lod2-a', lod2TileA],
    ]);

    const snapshot = buildNeighbourhoodIsmBatchSnapshot(resident, 4);

    expect(snapshot.revision).toBe(4);
    expect(snapshot.totalDrawCalls).toBe(4);
    expect(snapshot.totalDrawCalls).toBeLessThanOrEqual(MAX_NEIGHBOURHOOD_ISM_DRAW_CALLS);
    expect(snapshot.meshChunks).toHaveLength(2);
    expect(snapshot.ellipsoidBatches).toHaveLength(2);

    const activeIds = snapshot.activeIsmEntities.map((e) => e.entityId).sort();
    expect(activeIds).toEqual([
      'co-miville-cloud-1',
      'landmark-cav-1',
      'local-cloud-ell',
      'snr-cav-1',
    ]);
    const coMivilleMeta = snapshot.activeIsmEntities.find((e) => e.entityId === 'co-miville-cloud-1');
    expect(coMivilleMeta?.centerPc).toEqual([20, 10, 0]);
    const cavMeta = snapshot.activeIsmEntities.find((e) => e.entityId === 'landmark-cav-1');
    expect(cavMeta?.centerPc).toEqual([150, -50, 20]);

    const cloudChunk = snapshot.meshChunks.find((c) => c.patternMode === 'cloud-hachure');
    expect(cloudChunk).toBeDefined();
    expect(Array.from(cloudChunk?.positionsKpc ?? []).slice(0, 6)).toEqual([10, 0, 0, 40, 0, 0]);

    const cavEllBatch = snapshot.ellipsoidBatches.find((b) => b.patternMode === 'cavity-hatch');
    expect(cavEllBatch?.count).toBe(1);
    expect(Array.from(cavEllBatch?.instanceMatrices ?? [])).toEqual([
      120, 0, 0, 0,
      0, 40, 0, 0,
      0, 0, 30, 0,
      150, -50, 20, 1,
    ]);
  });

  it('coalesces dense LOD 2 mesh chunks into Uint32Array to stay within 4 draw calls', () => {
    const bigPositions = new Float32Array(45_000 * 3);
    bigPositions[0] = 0.01;
    bigPositions[3] = 0.02;
    bigPositions[6] = 0.03;

    const payload = makePayload(
      2,
      [
        makeMesh('dense-1', GalaxyHullKindCode.MolecularCloud, GALAXY_CONFIDENCE_CONFIRMED, bigPositions),
        makeMesh('dense-2', GalaxyHullKindCode.HiiRegion, GALAXY_CONFIDENCE_CONFIRMED, bigPositions),
        makeMesh('dense-cav', GalaxyHullKindCode.CavityBubble, GALAXY_CONFIDENCE_CANDIDATE, bigPositions),
      ],
      [
        makeEllipsoid(
          'dense-ell-cloud',
          GalaxyHullKindCode.LocalIsmCloud,
          GALAXY_CONFIDENCE_CONFIRMED,
          [0, 0, 0],
          [0.04, 0.04, 0.04],
        ),
        makeEllipsoid(
          'dense-ell-cav',
          GalaxyHullKindCode.CavityBubble,
          GALAXY_CONFIDENCE_CONFIRMED,
          [0.1, 0, 0],
          [0.05, 0.05, 0.05],
        ),
      ],
    );

    const snapshot = buildNeighbourhoodIsmBatchSnapshot(
      new Map([['tile-lod2', payload]]),
      2,
    );

    expect(snapshot.totalDrawCalls).toBeLessThanOrEqual(MAX_NEIGHBOURHOOD_ISM_DRAW_CALLS);
    expect(snapshot.meshChunks.some((c) => c.indices instanceof Uint32Array)).toBe(true);
  });

  it('builds 80 pc spatialGridPc preserving metadata characteristicRadiusPc and falling back to bounds when <= 0', () => {
    const meshPositions = new Float32Array([
      0.0, 0.0, 0.0,
      0.06, 0.0, 0.0,
      0.0, 0.08, 0.0,
    ]);
    const payload = makePayload(
      2,
      [
        makeMesh(
          'local-bubble-preserved',
          GalaxyHullKindCode.CavityBubble,
          GALAXY_CONFIDENCE_CONFIRMED,
          meshPositions,
          12,
          [0.5, 0.5, 0.5],
        ),
        makeMesh(
          'mesh-fallback-radius',
          GalaxyHullKindCode.RadcliffeSpine,
          GALAXY_CONFIDENCE_CONFIRMED,
          meshPositions,
          0,
          [0.5, 0.5, 0.5],
        ),
      ],
      [
        makeEllipsoid(
          'co-miville-oriented',
          GalaxyHullKindCode.MolecularCloud,
          GALAXY_CONFIDENCE_CANDIDATE,
          [0.1, 0.0, 0.0],
          [0.08, 0.01, 0.01],
          [0, 0, Math.SQRT1_2, Math.SQRT1_2],
          20,
        ),
        makeEllipsoid(
          'ell-fallback-radius',
          GalaxyHullKindCode.SupernovaRemnant,
          GALAXY_CONFIDENCE_PROJECTED,
          [-0.1, 0.0, 0.0],
          [0.045, 0.02, 0.01],
          [0, 0, 0, 1],
          0,
        ),
      ],
    );

    const snapshot = buildNeighbourhoodIsmBatchSnapshot(
      new Map([['tile-lod2', payload]]),
      1,
    );

    expect(snapshot.spatialGridPc.cellSizeKpc).toBe(NEIGHBOURHOOD_ISM_CELL_SIZE_PC);
    expect(snapshot.spatialGridPc.cellSizeKpc).toBe(80);
    expect(snapshot.spatialGridPc.itemCount).toBe(4);

    const preservedMeshIdx = snapshot.spatialGridPc.getItemIndexById('local-bubble-preserved');
    expect(preservedMeshIdx).toBeDefined();
    const preservedMeshItem = snapshot.spatialGridPc.items[preservedMeshIdx ?? -1];
    expect(preservedMeshItem?.isLandmark).toBe(true);
    expect(preservedMeshItem?.aabbKpc).toEqual([0, 0, 0, 60, 80, 0]);
    expect(preservedMeshItem?.centerKpc[0]).toBeCloseTo(20, 4);
    expect(preservedMeshItem?.centerKpc[1]).toBeCloseTo(80 / 3, 4);
    expect(preservedMeshItem?.centerKpc[2]).toBeCloseTo(0, 4);
    expect(preservedMeshItem?.characteristicRadiusKpc).toBeCloseTo(12, 4);
    expect(preservedMeshItem?.meshIndices).toBe(payload.meshes[0]?.indices);
    expect(Array.from(preservedMeshItem?.meshPositions ?? [])).toEqual([
      0, 0, 0,
      60, 0, 0,
      0, 80, 0,
    ]);

    const fallbackMeshIdx = snapshot.spatialGridPc.getItemIndexById('mesh-fallback-radius');
    const fallbackMeshItem = snapshot.spatialGridPc.items[fallbackMeshIdx ?? -1];
    expect(fallbackMeshItem?.characteristicRadiusKpc).toBeCloseTo(50, 4);

    const ellIdx = snapshot.spatialGridPc.getItemIndexById('co-miville-oriented');
    const ellItem = snapshot.spatialGridPc.items[ellIdx ?? -1];
    expect(ellItem?.isLandmark).toBe(false);
    expect(ellItem?.characteristicRadiusKpc).toBeCloseTo(20, 4);
    expect(ellItem?.ellipsoid?.semiAxesKpc).toEqual([80, 10, 10]);
    expect(ellItem?.aabbKpc[0]).toBeCloseTo(90, 4);
    expect(ellItem?.aabbKpc[3]).toBeCloseTo(110, 4);
    expect(ellItem?.aabbKpc[1]).toBeCloseTo(-80, 4);
    expect(ellItem?.aabbKpc[4]).toBeCloseTo(80, 4);

    const fallbackEllIdx = snapshot.spatialGridPc.getItemIndexById('ell-fallback-radius');
    const fallbackEllItem = snapshot.spatialGridPc.items[fallbackEllIdx ?? -1];
    expect(fallbackEllItem?.characteristicRadiusKpc).toBeCloseTo(45, 4);

    const outIndices: number[] = [];
    const hitCount = snapshot.spatialGridPc.querySphere(100, 75, 0, 10, outIndices);
    expect(hitCount).toBe(1);
    expect(snapshot.spatialGridPc.items[outIndices[0] ?? -1]?.entityId).toBe('co-miville-oriented');

    const ismSource = buildNeighbourhoodApertureSource({
      streamedSummaries: [],
      ismItems: snapshot.spatialGridPc.items,
    });
    const evaluation = rankApertureCandidates({
      source: ismSource,
      focus: [0, 0, 0],
      apertureRadius: 300,
      viewportWidthPx: 1440,
    });
    const { activeSpatialEntities } = buildApertureCommitOutputs(
      evaluation,
      ismSource,
      { focusedId: null, selectedIds: new Set(), hoveredId: null },
      [0, 0, 0],
      300,
    );
    expect(activeSpatialEntities.find((e) => e.id === 'local-bubble-preserved')?.classification).toBe('ism');
    expect(activeSpatialEntities.find((e) => e.id === 'co-miville-oriented')?.classification).toBe('nebula');
    expect(activeSpatialEntities.find((e) => e.id === 'ell-fallback-radius')?.classification).toBe('supernova-remnant');

    const manyPayload = makePayload(
      2,
      Array.from({ length: 12 }, (_, idx) => {
        const ox = 0.002 * idx;
        return makeMesh(
          `ism-cloud-${idx}`,
          GalaxyHullKindCode.MolecularCloud,
          GALAXY_CONFIDENCE_CONFIRMED,
          new Float32Array([ox, 0, 0, ox + 0.001, 0, 0, ox, 0.001, 0]),
          5,
          [ox, 0, 0],
        );
      }),
      [],
    );
    const manySnap = buildNeighbourhoodIsmBatchSnapshot(new Map([['many-lod2', manyPayload]]), 2);
    const manySource = buildNeighbourhoodApertureSource({
      streamedSummaries: [],
      ismItems: manySnap.spatialGridPc.items,
    });
    const withinEval = rankApertureCandidates({
      source: manySource,
      focus: [0, 0, 0],
      apertureRadius: 300,
      viewportWidthPx: 1440,
      maxActiveEntities: 20,
    });
    const withinOut = buildApertureCommitOutputs(
      withinEval,
      manySource,
      { focusedId: 'ism-cloud-11', selectedIds: new Set(), hoveredId: null },
      [0, 0, 0],
      300,
    );
    expect(withinOut.activeSpatialEntities).toHaveLength(12);
    expect(withinOut.pinnedSpatialEntities.map((e) => e.id)).toEqual(['ism-cloud-11']);

    const overEval = rankApertureCandidates({
      source: manySource,
      focus: [0, 0, 0],
      apertureRadius: 300,
      viewportWidthPx: 1440,
      maxActiveEntities: 5,
    });
    const overOut = buildApertureCommitOutputs(
      overEval,
      manySource,
      { focusedId: 'ism-cloud-11', selectedIds: new Set(), hoveredId: null },
      [0, 0, 0],
      300,
    );
    expect(overEval.totalInApertureCount).toBe(12);
    expect(overOut.activeSpatialEntities).toEqual([]);
    expect(overOut.pinnedSpatialEntities.map((e) => e.id)).toEqual(['ism-cloud-11']);
    expect(overOut.sceneSpatialEntities.map((e) => e.id)).toEqual(['ism-cloud-11']);
  });
});
