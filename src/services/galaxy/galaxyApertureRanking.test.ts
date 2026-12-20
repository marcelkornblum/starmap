import { describe, expect, it } from 'vitest';
import { GalaxyHullKindCode } from '../../utils/galaxyTileCodec';
import { rankGalaxyApertureCandidates } from './galaxyApertureRanking';
import {
  GalaxySpatialHashGrid,
  type GalaxySpatialIndexItem,
} from './galaxySpatialHash';

function makeIndexItem(
  entityId: string,
  centerKpc: readonly [number, number, number],
  characteristicRadiusKpc: number,
  isLandmark: boolean,
): GalaxySpatialIndexItem {
  return {
    entityId,
    name: `Entity ${entityId}`,
    kindCode: isLandmark
      ? GalaxyHullKindCode.CavityBubble
      : GalaxyHullKindCode.MolecularCloud,
    confidenceCode: 1,
    centerKpc,
    characteristicRadiusKpc,
    aabbKpc: [
      centerKpc[0] - characteristicRadiusKpc,
      centerKpc[1] - characteristicRadiusKpc,
      centerKpc[2] - characteristicRadiusKpc,
      centerKpc[0] + characteristicRadiusKpc,
      centerKpc[1] + characteristicRadiusKpc,
      centerKpc[2] + characteristicRadiusKpc,
    ],
    isLandmark,
  };
}

describe('galaxyApertureRanking', () => {
  it('returns all in-aperture candidates sorted deterministically when count <= effectiveCutoff', () => {
    const items: GalaxySpatialIndexItem[] = [
      makeIndexItem('landmark-1', [1, 0, 0], 5, true),
      makeIndexItem('landmark-2', [2, 0, 0], 4, true),
    ];
    for (let i = 0; i < 10; i++) {
      items.push(makeIndexItem(`co-miville-${i}`, [3 + i, 0, 0], 3, false));
    }
    const grid = new GalaxySpatialHashGrid(items, 50);

    const result = rankGalaxyApertureCandidates({
      grid,
      focusKpc: [0, 0, 0],
      apertureRadiusKpc: 100,
      maxActiveEntities: 20,
    });

    expect(result.totalInApertureCount).toBe(12);
    expect(result.rankedItems).toHaveLength(12);
    expect(result.orderedIds).toHaveLength(12);
    expect(result.orderedIds.slice(0, 2)).toEqual(['landmark-1', 'landmark-2']);
  });

  it('enforces all-or-nothing cutoff by returning empty rankedItems and orderedIds when totalInApertureCount > effectiveCutoff', () => {
    const items: GalaxySpatialIndexItem[] = [
      makeIndexItem('landmark-local-bubble', [1, 0, 0], 5, true),
    ];
    for (let i = 0; i < 10; i++) {
      items.push(makeIndexItem(`co-miville-cloud-${i}`, [0.5 + i * 0.2, 0, 0], 2, false));
    }
    const grid = new GalaxySpatialHashGrid(items, 50);

    const result = rankGalaxyApertureCandidates({
      grid,
      focusKpc: [0, 0, 0],
      apertureRadiusKpc: 100,
      maxActiveEntities: 10,
    });

    expect(result.totalInApertureCount).toBe(11);
    expect(result.effectiveCutoff).toBe(10);
    expect(result.rankedItems).toEqual([]);
    expect(result.orderedIds).toEqual([]);
    expect(Object.isFrozen(result.rankedItems)).toBe(true);
    expect(Object.isFrozen(result.orderedIds)).toBe(true);
  });

  it('queries center-in-sphere so overlapping structures with centers outside radiusKpc are excluded', () => {
    const items: GalaxySpatialIndexItem[] = [
      makeIndexItem('inside-center', [4, 0, 0], 1, true),
      makeIndexItem('overlapping-outside-center', [8, 0, 0], 5, true),
    ];
    const grid = new GalaxySpatialHashGrid(items, 10);

    const result = rankGalaxyApertureCandidates({
      grid,
      focusKpc: [0, 0, 0],
      apertureRadiusKpc: 5,
      maxActiveEntities: 10,
    });

    expect(result.totalInApertureCount).toBe(1);
    expect(result.orderedIds).toEqual(['inside-center']);
  });
});
