import { describe, expect, it } from 'vitest';
import {
  ApertureSpatialIndex,
  getCandidateItems,
  resolveCandidateFromSource,
} from './apertureSpatialIndex';
import type { ApertureCandidate } from './apertureTypes';

function makeSphere(id: string, name: string, pos: readonly [number, number, number], r: number): ApertureCandidate {
  return {
    id,
    name,
    sourceKind: 'structure',
    position: pos,
    characteristicRadius: r,
    aabb: [pos[0] - r, pos[1] - r, pos[2] - r, pos[0] + r, pos[1] + r, pos[2] + r],
    geometry: { kind: 'sphere', radius: r },
    isLandmark: false,
    confidenceCode: 170,
  };
}

describe('apertureSpatialIndex', () => {
  it('indexes candidates, deduplicates multi-cell AABBs, and supports ID and slug resolution', () => {
    const c1 = makeSphere('alpha-cloud', 'Alpha Cloud', [1, 0, 0], 5);
    const c2 = makeSphere('beta-cloud', 'Beta Cloud', [20, 0, 0], 1);
    const index = new ApertureSpatialIndex([c1, c2], 2);

    expect(index.itemCount).toBe(2);
    expect(index.getItemIndexById('alpha-cloud')).toBe(0);
    expect(index.resolveByIdOrSlug('alpha-cloud')).toBe(c1);
    expect(index.resolveByIdOrSlug('beta cloud')).toBe(c2);
    expect(getCandidateItems(index)).toHaveLength(2);
    expect(resolveCandidateFromSource([c1, c2], 'Alpha Cloud')).toBe(c1);

    const hits: number[] = [];
    const count = index.queryAabbOverlappingSphereIndices([0, 0, 0], 2, hits);
    expect(count).toBe(1);
    expect(hits).toEqual([0]);
  });

  it('returns empty hits for non-finite coordinates or negative radii', () => {
    const index = new ApertureSpatialIndex([makeSphere('a', 'A', [0, 0, 0], 1)], 2);
    const hits: number[] = [99];
    expect(index.queryAabbOverlappingSphereIndices([Number.NaN, 0, 0], 5, hits)).toBe(0);
    expect(hits).toEqual([]);
    expect(index.queryAabbOverlappingSphereIndices([0, 0, 0], -1, hits)).toBe(0);
    expect(hits).toEqual([]);
  });
});
