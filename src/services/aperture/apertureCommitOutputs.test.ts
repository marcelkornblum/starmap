import { describe, expect, it } from 'vitest';
import { GalaxyHullKindCode } from '../../utils/galaxyTileCodec';
import { buildApertureCommitOutputs, hasClampedAnchorDrifted } from './apertureCommitOutputs';
import { rankApertureCandidates } from './apertureRanking';
import { ApertureSpatialIndex } from './apertureSpatialIndex';
import type { ApertureCandidate } from './apertureTypes';

describe('apertureCommitOutputs', () => {
  it('projects active clamped ISM entities preserving truePosition and resolves pinned entities by slug', () => {
    const cloud: ApertureCandidate = {
      id: 'local-bubble',
      name: 'Local Bubble',
      sourceKind: 'ism',
      position: [15, 0, 0],
      characteristicRadius: 6,
      aabb: [9, -6, -6, 21, 6, 6],
      geometry: { kind: 'sphere', radius: 6 },
      isLandmark: true,
      confidenceCode: 255,
      kindCode: GalaxyHullKindCode.CavityBubble,
    };
    const index = new ApertureSpatialIndex([cloud], 10);
    const evaluation = rankApertureCandidates({
      source: index,
      focus: [0, 0, 0],
      apertureRadius: 10,
      viewportWidthPx: 1440,
    });

    const outputs = buildApertureCommitOutputs(
      evaluation,
      index,
      { focusedId: 'Local Bubble', selectedIds: new Set(), hoveredId: null },
      [0, 0, 0],
      10,
    );

    expect(outputs.activeSpatialEntities).toHaveLength(1);
    const active = outputs.activeSpatialEntities[0];
    expect(active?.data?.isIsmStructure).toBe(true);
    expect(active?.data?.isAnchorClamped).toBe(true);
    expect(active?.data?.truePosition).toEqual([15, 0, 0]);
    expect(outputs.pinnedSpatialEntities.map((e) => e.id)).toEqual(['local-bubble']);
    expect(outputs.sceneSpatialEntities.map((e) => e.id)).toEqual(['local-bubble']);

    const emptyOverCutoffEval = {
      rankedItems: [],
      orderedIds: [],
      totalInApertureCount: 120,
      effectiveCutoff: 96,
    };
    const overCutoffOutputs = buildApertureCommitOutputs(
      emptyOverCutoffEval,
      index,
      { focusedId: 'Local Bubble', selectedIds: new Set(), hoveredId: null },
      [0, 0, 0],
      10,
    );
    expect(overCutoffOutputs.activeSpatialEntities).toHaveLength(0);
    expect(overCutoffOutputs.pinnedSpatialEntities.map((e) => e.id)).toEqual(['local-bubble']);
    expect(overCutoffOutputs.sceneSpatialEntities.map((e) => e.id)).toEqual(['local-bubble']);

    const lastPositions = new Map<string, readonly [number, number, number]>([
      ['local-bubble', [0, 0, 0]],
    ]);
    expect(
      hasClampedAnchorDrifted(
        evaluation,
        index,
        { focusedId: null, selectedIds: new Set(), hoveredId: null },
        [0, 0, 0],
        10,
        lastPositions,
      ),
    ).toBe(true);
  });
});
