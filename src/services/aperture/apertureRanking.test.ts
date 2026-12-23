import { describe, expect, it } from 'vitest';
import {
  cloneApertureEvaluation,
  createApertureRankingScratch,
  rankApertureCandidates,
} from './apertureRanking';
import { ApertureSpatialIndex } from './apertureSpatialIndex';
import type { ApertureCandidate } from './apertureTypes';

function makePoint(
  id: string,
  pos: readonly [number, number, number],
  overrides: Partial<ApertureCandidate> = {},
): ApertureCandidate {
  return {
    id,
    name: id,
    sourceKind: 'star',
    position: pos,
    characteristicRadius: 0,
    aabb: [pos[0], pos[1], pos[2], pos[0], pos[1], pos[2]],
    geometry: { kind: 'point' },
    isLandmark: false,
    confidenceCode: 255,
    ...overrides,
  };
}

function makeVolume(
  id: string,
  pos: readonly [number, number, number],
  radius: number,
  overrides: Partial<ApertureCandidate> = {},
): ApertureCandidate {
  return {
    id,
    name: id,
    sourceKind: 'ism',
    position: pos,
    characteristicRadius: radius,
    aabb: [pos[0] - radius, pos[1] - radius, pos[2] - radius, pos[0] + radius, pos[1] + radius, pos[2] + radius],
    geometry: { kind: 'sphere', radius },
    isLandmark: false,
    confidenceCode: 170,
    ...overrides,
  };
}

describe('apertureRanking', () => {
  it('treats point candidates identically to centre-in-sphere (dSq <= rSq) with no anchor clamping', () => {
    const inside = makePoint('inside', [3, 4, 0]);
    const boundary = makePoint('boundary', [10, 0, 0]);
    const outside = makePoint('outside', [10.01, 0, 0]);

    const result = rankApertureCandidates({
      source: [inside, boundary, outside],
      focus: [0, 0, 0],
      apertureRadius: 10,
      viewportWidthPx: 1440,
    });

    expect(result.orderedIds).toEqual(['inside', 'boundary']);
    expect(result.totalInApertureCount).toBe(2);
    expect(result.effectiveCutoff).toBe(96);
    expect(result.rankedItems.every((item) => item.isAnchorClamped === false)).toBe(true);
    expect(result.rankedItems[1]?.anchorPosition).toEqual([10, 0, 0]);
  });

  it('uses closest-point overlap for volumes and shares one all-or-nothing cutoff with points', () => {
    const stars = Array.from({ length: 40 }, (_, i) => makePoint(`star-${i}`, [i * 0.1, 0, 0]));
    const overlappingVolume = makeVolume('ism-bubble', [15, 0, 0], 6, { isLandmark: true });
    const index = new ApertureSpatialIndex([...stars, overlappingVolume], 10);

    const mobile = rankApertureCandidates({
      source: index,
      focus: [0, 0, 0],
      apertureRadius: 10,
      viewportWidthPx: 390,
    });
    expect(mobile.effectiveCutoff).toBe(40);
    expect(mobile.totalInApertureCount).toBe(41);
    expect(mobile.orderedIds).toEqual([]);
    expect(Object.isFrozen(mobile.orderedIds)).toBe(true);

    const tablet = rankApertureCandidates({
      source: index,
      focus: [0, 0, 0],
      apertureRadius: 10,
      viewportWidthPx: 768,
    });
    expect(tablet.effectiveCutoff).toBe(60);
    expect(tablet.totalInApertureCount).toBe(41);
    expect(tablet.orderedIds).toContain('ism-bubble');
    const ismRanked = tablet.rankedItems.find((item) => item.item.id === 'ism-bubble');
    expect(ismRanked?.isAnchorClamped).toBe(true);
    expect(ismRanked?.anchorPosition[0]).toBeCloseTo(8.8);
  });

  it('applies landmark, confidenceCode, and ID tie-breaks deterministically and supports scratch cloning', () => {
    const items: ApertureCandidate[] = [
      makePoint('b-non-landmark', [2, 0, 0], { isLandmark: false, confidenceCode: 255 }),
      makePoint('c-landmark-low-conf', [2, 0, 0], { isLandmark: true, confidenceCode: 85 }),
      makePoint('a-landmark-high-conf', [2, 0, 0], { isLandmark: true, confidenceCode: 255 }),
      makePoint('z-landmark-high-conf', [2, 0, 0], { isLandmark: true, confidenceCode: 255 }),
    ];
    const scratch = createApertureRankingScratch();
    const raw = rankApertureCandidates({
      source: items,
      focus: [0, 0, 0],
      apertureRadius: 10,
      viewportWidthPx: 1440,
      scratch,
    });
    const cloned = cloneApertureEvaluation(raw);
    expect(cloned.orderedIds).toEqual([
      'a-landmark-high-conf',
      'z-landmark-high-conf',
      'c-landmark-low-conf',
      'b-non-landmark',
    ]);
  });

  it('maps 390, 768, and 1440 px viewport widths to 40, 60, and 96 cutoffs', () => {
    expect(rankApertureCandidates({ source: [], focus: [0, 0, 0], apertureRadius: 10, viewportWidthPx: 390 }).effectiveCutoff).toBe(40);
    expect(rankApertureCandidates({ source: [], focus: [0, 0, 0], apertureRadius: 10, viewportWidthPx: 768 }).effectiveCutoff).toBe(60);
    expect(rankApertureCandidates({ source: [], focus: [0, 0, 0], apertureRadius: 10, viewportWidthPx: 1440 }).effectiveCutoff).toBe(96);
  });
});
