import { describe, expect, it } from 'vitest';
import { computeActiveLabelIds } from './apertureActiveLabels';
import type { ApertureCandidateSourceKind, RankedApertureItem } from './apertureTypes';

function makeRankedItem(
  id: string,
  sourceKind: ApertureCandidateSourceKind,
  distance: number,
): RankedApertureItem {
  return {
    item: {
      id,
      name: id,
      sourceKind,
      position: [distance, 0, 0],
      characteristicRadius: sourceKind === 'ism' ? 1 : 0,
      aabb: [distance, 0, 0, distance, 0, 0],
      geometry: sourceKind === 'ism' ? { kind: 'sphere', radius: 1 } : { kind: 'point' },
      isLandmark: false,
      confidenceCode: 255,
    },
    distanceSq: distance * distance,
    centerDistanceSq: distance * distance,
    distanceToFocus: distance,
    anchorPosition: [distance, 0, 0],
    isAnchorClamped: false,
    score: 1,
  };
}

describe('computeActiveLabelIds', () => {
  it('returns empty array when rankedItems is empty or maxActiveLabels is 0', () => {
    expect(computeActiveLabelIds([], 1440)).toEqual([]);
    expect(computeActiveLabelIds([makeRankedItem('sol', 'star', 0)], 1440, 0)).toEqual([]);
  });

  it('applies all-or-nothing gate for pure primary entities across mobile (8), tablet (10), and desktop (15)', () => {
    const stars8 = Array.from({ length: 8 }, (_, i) => makeRankedItem(`s-${i}`, 'star', i));
    const stars9 = Array.from({ length: 9 }, (_, i) => makeRankedItem(`s-${i}`, 'star', i));
    const structs10 = Array.from({ length: 10 }, (_, i) => makeRankedItem(`g-${i}`, 'structure', i));
    const structs11 = Array.from({ length: 11 }, (_, i) => makeRankedItem(`g-${i}`, 'structure', i));
    const bodies15 = Array.from({ length: 15 }, (_, i) => makeRankedItem(`b-${i}`, 'body', i));
    const bodies16 = Array.from({ length: 16 }, (_, i) => makeRankedItem(`b-${i}`, 'body', i));

    expect(computeActiveLabelIds(stars8, 390)).toEqual(stars8.map((r) => r.item.id));
    expect(computeActiveLabelIds(stars9, 390)).toEqual([]);
    expect(computeActiveLabelIds(structs10, 768)).toEqual(structs10.map((r) => r.item.id));
    expect(computeActiveLabelIds(structs11, 768)).toEqual([]);
    expect(computeActiveLabelIds(bodies15, 1440)).toEqual(bodies15.map((r) => r.item.id));
    expect(computeActiveLabelIds(bodies16, 1440)).toEqual([]);
  });

  it('prioritises primary entities and fills remaining slots with closest ISM clouds across breakpoints', () => {
    // Interleave ISM clouds closer than stars to verify primary entities still claim slots first
    const mixed: RankedApertureItem[] = [
      ...Array.from({ length: 12 }, (_, i) => makeRankedItem(`ism-${i}`, 'ism', i * 0.1)),
      ...Array.from({ length: 5 }, (_, i) => makeRankedItem(`star-${i}`, 'star', 1.5 + i * 0.2)),
    ];

    expect(computeActiveLabelIds(mixed, 390)).toEqual([
      'star-0', 'star-1', 'star-2', 'star-3', 'star-4',
      'ism-0', 'ism-1', 'ism-2',
    ]);
    expect(computeActiveLabelIds(mixed, 768)).toEqual([
      'star-0', 'star-1', 'star-2', 'star-3', 'star-4',
      'ism-0', 'ism-1', 'ism-2', 'ism-3', 'ism-4',
    ]);
    expect(computeActiveLabelIds(mixed, 1440)).toEqual([
      'star-0', 'star-1', 'star-2', 'star-3', 'star-4',
      'ism-0', 'ism-1', 'ism-2', 'ism-3', 'ism-4',
      'ism-5', 'ism-6', 'ism-7', 'ism-8', 'ism-9',
    ]);
  });

  it('returns empty array when primary entities exceed the limit even if ISM clouds are present', () => {
    const overflow = [
      ...Array.from({ length: 16 }, (_, i) => makeRankedItem(`star-${i}`, 'star', i)),
      makeRankedItem('ism-0', 'ism', 0.1),
      makeRankedItem('ism-1', 'ism', 0.2),
    ];
    expect(computeActiveLabelIds(overflow, 1440)).toEqual([]);
  });

  it('handles pure ISM apertures by labelling all when <= limit and closest limit otherwise', () => {
    const ism4 = Array.from({ length: 4 }, (_, i) => makeRankedItem(`ism-${i}`, 'ism', i));
    const ism12 = Array.from({ length: 12 }, (_, i) => makeRankedItem(`ism-${i}`, 'ism', i));

    expect(computeActiveLabelIds(ism4, 390)).toEqual(['ism-0', 'ism-1', 'ism-2', 'ism-3']);
    expect(computeActiveLabelIds(ism12, 390)).toEqual([
      'ism-0', 'ism-1', 'ism-2', 'ism-3', 'ism-4', 'ism-5', 'ism-6', 'ism-7',
    ]);
  });
});
