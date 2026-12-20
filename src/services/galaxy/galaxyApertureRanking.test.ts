import { describe, expect, it } from 'vitest';
import { GalaxyHullKindCode } from '../../utils/galaxyTileCodec';
import {
  MAX_GALAXY_ALWAYS_LABELLED_ENTITIES,
  rankGalaxyApertureCandidates,
} from './galaxyApertureRanking';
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
  it('promotes non-landmark bulk entities up to 8 active labels when onlyLabelLandmarks is false or omitted', () => {
    const items: GalaxySpatialIndexItem[] = [
      makeIndexItem('landmark-1', [1, 0, 0], 5, true),
      makeIndexItem('landmark-2', [2, 0, 0], 4, true),
    ];
    for (let i = 0; i < 10; i++) {
      items.push(makeIndexItem(`co-miville-${i}`, [3 + i, 0, 0], 3, false));
    }
    const grid = new GalaxySpatialHashGrid(items, 50);

    const omittedResult = rankGalaxyApertureCandidates({
      grid,
      focusKpc: [0, 0, 0],
      apertureRadiusKpc: 100,
      maxActiveEntities: 20,
    });
    expect(omittedResult.alwaysLabelledIds).toHaveLength(MAX_GALAXY_ALWAYS_LABELLED_ENTITIES);
    expect(omittedResult.alwaysLabelledIds.slice(0, 2)).toEqual(['landmark-1', 'landmark-2']);
    expect(omittedResult.alwaysLabelledIds.slice(2).every((id) => id.startsWith('co-miville-'))).toBe(true);

    const falseResult = rankGalaxyApertureCandidates({
      grid,
      focusKpc: [0, 0, 0],
      apertureRadiusKpc: 100,
      maxActiveEntities: 20,
      onlyLabelLandmarks: false,
    });
    expect(falseResult.alwaysLabelledIds).toHaveLength(MAX_GALAXY_ALWAYS_LABELLED_ENTITIES);
  });

  it('strictly labels landmarks only when onlyLabelLandmarks is true even with fewer than 8 landmarks in aperture', () => {
    const items: GalaxySpatialIndexItem[] = [
      makeIndexItem('landmark-local-bubble', [1, 0, 0], 5, true),
      makeIndexItem('landmark-radcliffe', [2, 0, 0], 4, true),
    ];
    for (let i = 0; i < 12; i++) {
      items.push(makeIndexItem(`co-miville-cloud-${i}`, [0.5 + i * 0.2, 0, 0], 10, false));
    }
    const grid = new GalaxySpatialHashGrid(items, 50);

    const result = rankGalaxyApertureCandidates({
      grid,
      focusKpc: [0, 0, 0],
      apertureRadiusKpc: 100,
      maxActiveEntities: 20,
      onlyLabelLandmarks: true,
    });

    expect(result.alwaysLabelledIds).toEqual([
      'landmark-local-bubble',
      'landmark-radcliffe',
    ]);
    for (const ranked of result.rankedItems) {
      if (ranked.item.isLandmark) {
        expect(ranked.alwaysShowActiveLabel).toBe(true);
      } else {
        expect(ranked.alwaysShowActiveLabel).toBe(false);
      }
    }
  });

  it('applies landmarkMinProminenceRadiusKpc to point landmarks without evicting them behind small bulk clouds', () => {
    const items: GalaxySpatialIndexItem[] = [
      makeIndexItem('sol', [0, 0, 0], 0, true),
      makeIndexItem('perseus-arm', [1.8, 0, 0], 0, true),
    ];
    for (let i = 0; i < 15; i++) {
      items.push(makeIndexItem(`cloud-${i}`, [0.05 + i * 0.01, 0, 0], 0.02, false));
    }
    const grid = new GalaxySpatialHashGrid(items, 50);

    const result = rankGalaxyApertureCandidates({
      grid,
      focusKpc: [0.2, 0, 0],
      apertureRadiusKpc: 10,
      maxActiveEntities: 5,
      landmarkMinProminenceRadiusKpc: 0.35,
    });

    expect(result.orderedIds).toContain('sol');
    expect(result.orderedIds).toContain('perseus-arm');
  });
});
