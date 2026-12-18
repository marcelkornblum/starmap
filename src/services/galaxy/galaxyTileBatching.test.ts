import { describe, expect, it } from 'vitest';
import {
  GALAXY_CONFIDENCE_CANDIDATE,
  GALAXY_CONFIDENCE_CONFIRMED,
  GALAXY_CONFIDENCE_PROJECTED,
  GALAXY_SOURCE_BIT_MIVILLE_2017_CO,
} from '../../utils/galaxyFieldCodec';
import {
  GalaxyHullKindCode,
  type GalaxyTilePayload,
} from '../../utils/galaxyTileCodec';
import {
  buildHullBatchSnapshot,
  classifyHullPatternMode,
  mapConfidenceCodeToFloat,
  MAX_GALAXY_HULL_DRAW_CALLS,
} from './galaxyTileBatching';

describe('galaxyTileBatching', () => {
  it('classifies cavity and cloud hull kinds and maps confidence codes', () => {
    expect(classifyHullPatternMode(GalaxyHullKindCode.CavityBubble)).toBe('cavity-hatch');
    expect(classifyHullPatternMode(GalaxyHullKindCode.SupernovaRemnant)).toBe('cavity-hatch');
    expect(classifyHullPatternMode(GalaxyHullKindCode.MolecularCloud)).toBe('cloud-hachure');
    expect(classifyHullPatternMode(GalaxyHullKindCode.HiiRegion)).toBe('cloud-hachure');
    expect(classifyHullPatternMode(GalaxyHullKindCode.StellarCluster)).toBe('cloud-hachure');
    expect(classifyHullPatternMode(GalaxyHullKindCode.RadcliffeSpine)).toBe('cloud-hachure');
    expect(classifyHullPatternMode(GalaxyHullKindCode.LocalIsmCloud)).toBe('cloud-hachure');

    expect(mapConfidenceCodeToFloat(GALAXY_CONFIDENCE_CONFIRMED)).toBe(1.0);
    expect(mapConfidenceCodeToFloat(GALAXY_CONFIDENCE_CANDIDATE)).toBe(0.67);
    expect(mapConfidenceCodeToFloat(GALAXY_CONFIDENCE_PROJECTED)).toBe(0.33);
  });

  it('builds TRS ellipsoid matrices and deduplicates active entities across tiles', () => {
    const payloadA: GalaxyTilePayload = {
      version: 1,
      lod: 0,
      flags: 0,
      sourceDigestBitmask: GALAXY_SOURCE_BIT_MIVILLE_2017_CO,
      payloadCrc32: 1,
      meshes: [
        {
          entityId: 'cav-1',
          name: 'Cavity 1',
          kindCode: GalaxyHullKindCode.CavityBubble,
          confidenceCode: GALAXY_CONFIDENCE_CONFIRMED,
          characteristicRadiusPc: 120,
          centerKpc: [0, 0, 0],
          positionsKpc: new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]),
          normals: new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1]),
          indices: new Uint16Array([0, 1, 2]),
        },
      ],
      ellipsoids: [
        {
          entityId: 'ell-1',
          name: 'Ellipsoid 1',
          kindCode: GalaxyHullKindCode.MolecularCloud,
          confidenceCode: GALAXY_CONFIDENCE_PROJECTED,
          characteristicRadiusPc: 40,
          centerKpc: [2, -3, 0.5],
          semiAxesKpc: [0.4, 0.2, 0.1],
          quaternion: [0, 0, 0, 1],
        },
      ],
    };

    const resident = new Map<string, GalaxyTilePayload>([
      ['tile-a', payloadA],
      ['tile-b', payloadA],
    ]);

    const snapshot = buildHullBatchSnapshot(resident, 3);
    expect(snapshot.revision).toBe(3);
    expect(snapshot.totalDrawCalls).toBe(2);
    expect(snapshot.totalDrawCalls).toBeLessThanOrEqual(MAX_GALAXY_HULL_DRAW_CALLS);
    expect(snapshot.activeEntities).toHaveLength(2);
    expect(snapshot.meshChunks[0]?.patternMode).toBe('cavity-hatch');
    expect(snapshot.meshChunks[0]?.confidence).toBe(1.0);

    const ellBatch = snapshot.ellipsoidBatches[0];
    expect(ellBatch?.patternMode).toBe('cloud-hachure');
    expect(ellBatch?.aConfidence[0]).toBeCloseTo(0.33, 5);
    expect(Array.from(ellBatch?.instanceMatrices ?? [])).toEqual([
      Math.fround(0.4), 0, 0, 0,
      0, Math.fround(0.2), 0, 0,
      0, 0, Math.fround(0.1), 0,
      2, -3, 0.5, 1,
    ]);
  });
});
