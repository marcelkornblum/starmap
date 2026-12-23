import { describe, expect, it } from 'vitest';
import type { GalaxyApertureEvaluationResult } from './galaxyApertureRanking';
import { GalaxySpatialHashGrid, type GalaxySpatialIndexItem } from './galaxySpatialHash';
import { GalaxyHullKindCode } from '../../utils/galaxyTileCodec';
import { buildNeighbourhoodIsmCommitOutputs } from './neighbourhoodIsmCommitOutputs';

function makePcItem(
  entityId: string,
  name: string,
  centerPc: readonly [number, number, number],
  characteristicRadiusPc: number,
  kindCode: number,
  isLandmark = false,
): GalaxySpatialIndexItem {
  return {
    entityId,
    name,
    kindCode,
    confidenceCode: 2,
    centerKpc: centerPc,
    characteristicRadiusKpc: characteristicRadiusPc,
    aabbKpc: [
      centerPc[0] - characteristicRadiusPc,
      centerPc[1] - characteristicRadiusPc,
      centerPc[2] - characteristicRadiusPc,
      centerPc[0] + characteristicRadiusPc,
      centerPc[1] + characteristicRadiusPc,
      centerPc[2] + characteristicRadiusPc,
    ],
    isLandmark,
  };
}

describe('buildNeighbourhoodIsmCommitOutputs', () => {
  it('maps ranked parsec-space items into candidates and SpatialEntityDefinition overlays', () => {
    const cavity = makePcItem('local-bubble', 'Local Bubble', [0, 0, 0], 120, GalaxyHullKindCode.CavityBubble, true);
    const unknownKind = makePcItem('mystery-cloud', 'Mystery Cloud', [15, -5, 8], 0, 999, false);

    const evaluation: GalaxyApertureEvaluationResult = {
      rankedItems: [
        {
          item: cavity,
          distanceSq: 0,
          centerDistanceSq: 0,
          distanceToFocusKpc: 0,
          anchorPosition: [0, 0, 0],
          isAnchorClamped: false,
          score: 2.5,
        },
        {
          item: unknownKind,
          distanceSq: 314,
          centerDistanceSq: 314,
          distanceToFocusKpc: 17.7,
          anchorPosition: [15, -5, 8],
          isAnchorClamped: false,
          score: 0.01,
        },
      ],
      orderedIds: ['local-bubble', 'mystery-cloud'],
      totalInApertureCount: 2,
      effectiveCutoff: 96,
    };

    const result = buildNeighbourhoodIsmCommitOutputs(evaluation);

    expect(result.rankedIsmCandidates).toEqual([
      {
        id: 'local-bubble',
        name: 'Local Bubble',
        positionPc: [0, 0, 0],
        characteristicRadiusPc: 120,
        kindCode: GalaxyHullKindCode.CavityBubble,
        confidenceCode: 2,
        isLandmark: true,
      },
      {
        id: 'mystery-cloud',
        name: 'Mystery Cloud',
        positionPc: [15, -5, 8],
        kindCode: 999,
        confidenceCode: 2,
        isLandmark: false,
      },
    ]);

    expect(result.activeIsmSpatialEntities).toEqual([
      {
        id: 'local-bubble',
        name: 'Local Bubble',
        position: [0, 0, 0],
        classification: 'ism',
        data: { isIsmStructure: true, reticleType: 'ism', radiusPc: 120 },
      },
      {
        id: 'mystery-cloud',
        name: 'Mystery Cloud',
        position: [15, -5, 8],
        classification: 'ism',
        data: { isIsmStructure: true, reticleType: 'ism', radiusPc: 0 },
      },
    ]);
    expect(result.pinnedIsmSpatialEntities).toEqual([]);
  });

  it('resolves pinned focused, selected, and hovered items by direct ID or URL slug without duplicates', () => {
    const radcliffe = makePcItem('radcliffe-wave', 'Radcliffe Wave', [100, 20, -10], 45, GalaxyHullKindCode.RadcliffeSpine);
    const orion = makePcItem('orion-nebula-id', 'Orion Nebula', [-300, -50, -120], 12, GalaxyHullKindCode.HiiRegion);
    const vela = makePcItem('vela-snr', 'Vela SNR', [250, 0, 40], 18, GalaxyHullKindCode.SupernovaRemnant);
    const grid = new GalaxySpatialHashGrid([radcliffe, orion, vela], 100);

    const evaluation: GalaxyApertureEvaluationResult = {
      rankedItems: [],
      orderedIds: [],
      totalInApertureCount: 0,
      effectiveCutoff: 96,
    };

    const result = buildNeighbourhoodIsmCommitOutputs(evaluation, grid, {
      focusedId: 'radcliffe-wave',
      selectedId: 'orion-nebula',
      selectedIds: new Set(['orion-nebula-id', 'vela-snr']),
      hoveredId: 'vela-snr',
    });

    expect(result.pinnedIsmSpatialEntities.map((entity) => entity.id)).toEqual([
      'radcliffe-wave',
      'orion-nebula-id',
      'vela-snr',
    ]);
    expect(result.pinnedIsmSpatialEntities[1]?.classification).toBe('nebula');
    expect(result.pinnedIsmSpatialEntities[2]?.classification).toBe('supernova-remnant');

    const secondResult = buildNeighbourhoodIsmCommitOutputs(evaluation, grid, {
      selectedId: 'orion-nebula',
    });
    expect(secondResult.pinnedIsmSpatialEntities.map((entity) => entity.id)).toEqual([
      'orion-nebula-id',
    ]);
  });

  it('uses clamped anchorPosition for active and overlapping pinned ISM entities while keeping centerPc on rankedIsmCandidates and distant pinned items', () => {
    const partialCloud = makePcItem('partial-cloud', 'Partial Cloud', [14, 0, 0], 8, GalaxyHullKindCode.MolecularCloud);
    const distantCloud = makePcItem('distant-cloud', 'Distant Cloud', [50, 0, 0], 4, GalaxyHullKindCode.SupernovaRemnant);
    const grid = new GalaxySpatialHashGrid([partialCloud, distantCloud], 80);

    const evaluation: GalaxyApertureEvaluationResult = {
      rankedItems: [
        {
          item: partialCloud,
          distanceSq: 36,
          centerDistanceSq: 196,
          distanceToFocusKpc: 6,
          anchorPosition: [6.8, 0, 0],
          isAnchorClamped: true,
          score: 1,
        },
      ],
      orderedIds: ['partial-cloud'],
      totalInApertureCount: 1,
      effectiveCutoff: 96,
    };

    const result = buildNeighbourhoodIsmCommitOutputs(evaluation, grid, {
      focusedId: 'partial-cloud',
      hoveredId: 'distant-cloud',
      focusPointPc: [0, 0, 0],
      apertureRadiusPc: 10,
    });

    expect(result.rankedIsmCandidates[0]?.positionPc).toEqual([14, 0, 0]);
    expect(result.activeIsmSpatialEntities[0]?.position).toEqual([6.8, 0, 0]);
    expect(result.activeIsmSpatialEntities[0]?.data?.truePosition).toEqual([14, 0, 0]);
    expect(result.activeIsmSpatialEntities[0]?.data?.isAnchorClamped).toBe(true);

    const pinnedPartial = result.pinnedIsmSpatialEntities.find((e) => e.id === 'partial-cloud');
    expect(Array.isArray(pinnedPartial?.position) ? pinnedPartial.position[0] : undefined).toBeCloseTo(6.8, 5);
    expect(pinnedPartial?.data?.truePosition).toEqual([14, 0, 0]);

    const pinnedDistant = result.pinnedIsmSpatialEntities.find((e) => e.id === 'distant-cloud');
    expect(pinnedDistant?.position).toEqual([50, 0, 0]);
  });
});
