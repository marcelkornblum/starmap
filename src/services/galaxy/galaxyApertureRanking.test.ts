import { describe, expect, it } from 'vitest';
import { GalaxyHullKindCode } from '../../utils/galaxyTileCodec';
import {
  cloneGalaxyApertureEvaluation,
  createGalaxyApertureScratch,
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

  it('includes partially overlapping ellipsoids, meshes, and spheres whose centers lie outside apertureRadiusKpc and clamps anchors inside the aperture', () => {
    const items: GalaxySpatialIndexItem[] = [
      makeIndexItem('inside-center', [2, 0, 0], 1, true),
      makeIndexItem('overlapping-outside-center', [8, 0, 0], 5, true),
      {
        entityId: 'overlapping-ellipsoid',
        name: 'Overlapping Ellipsoid',
        kindCode: GalaxyHullKindCode.MolecularCloud,
        confidenceCode: 2,
        centerKpc: [7.5, 0, 0],
        characteristicRadiusKpc: 4,
        aabbKpc: [3.5, -0.5, -0.5, 11.5, 0.5, 0.5],
        ellipsoid: { semiAxesKpc: [4, 0.5, 0.5], quaternion: [0, 0, 0, 1] },
        isLandmark: false,
      },
      {
        entityId: 'hollow-cavity-outside-shell',
        name: 'Hollow Cavity',
        kindCode: GalaxyHullKindCode.CavityBubble,
        confidenceCode: 2,
        centerKpc: [0.5, 0, 0],
        characteristicRadiusKpc: 10,
        aabbKpc: [-9.5, -10, -10, 10.5, 10, 10],
        meshPositions: new Float32Array([
          10, 0, 0,
          12, 0, 0,
          10, 2, 0,
        ]),
        meshIndices: new Uint16Array([0, 1, 2]),
        isLandmark: true,
      },
    ];
    const grid = new GalaxySpatialHashGrid(items, 10);

    const result = rankGalaxyApertureCandidates({
      grid,
      focusKpc: [0, 0, 0],
      apertureRadiusKpc: 5,
      maxActiveEntities: 10,
    });

    expect(result.totalInApertureCount).toBe(3);
    expect(result.orderedIds).toEqual([
      'inside-center',
      'overlapping-outside-center',
      'overlapping-ellipsoid',
    ]);

    const clampedSphere = result.rankedItems.find((r) => r.item.entityId === 'overlapping-outside-center');
    expect(clampedSphere?.distanceSq).toBeCloseTo(9, 6);
    expect(clampedSphere?.centerDistanceSq).toBeCloseTo(64, 6);
    expect(clampedSphere?.isAnchorClamped).toBe(true);
    expect(Math.hypot(...(clampedSphere?.anchorPosition ?? [0, 0, 0]))).toBeCloseTo(3.4, 5);

    const clampedEll = result.rankedItems.find((r) => r.item.entityId === 'overlapping-ellipsoid');
    expect(clampedEll?.distanceSq).toBeCloseTo(12.25, 6);
    expect(clampedEll?.isAnchorClamped).toBe(true);
    expect(clampedEll?.anchorPosition[0]).toBeCloseTo(3.5, 5);
  });

  it('sorts by dNearSq ascending and tie-breaks deterministically by centerDistanceSq, landmark, confidence, and entityId', () => {
    const items: GalaxySpatialIndexItem[] = [
      { ...makeIndexItem('b-bulk-low-conf', [3, 0, 0], 3, false), confidenceCode: 85 },
      { ...makeIndexItem('a-bulk-high-conf', [-3, 0, 0], 3, false), confidenceCode: 255 },
      { ...makeIndexItem('c-landmark-same-center', [0, 3, 0], 3, true), confidenceCode: 85 },
      { ...makeIndexItem('d-far-center-inside', [0, 4, 0], 4, true), confidenceCode: 255 },
      { ...makeIndexItem('e-tie-id-z', [0, 0, 3], 3, false), confidenceCode: 255 },
    ];
    const grid = new GalaxySpatialHashGrid(items, 10);

    const result = rankGalaxyApertureCandidates({
      grid,
      focusKpc: [0, 0, 0],
      apertureRadiusKpc: 5,
      maxActiveEntities: 10,
    });

    expect(result.orderedIds).toEqual([
      'c-landmark-same-center',
      'a-bulk-high-conf',
      'e-tie-id-z',
      'b-bulk-low-conf',
      'd-far-center-inside',
    ]);
  });

  it('reuses caller-supplied scratch without allocating and isolates cloned snapshots across subsequent evaluations', () => {
    const items = [
      makeIndexItem('alpha', [1, 0, 0], 0.5, true),
      makeIndexItem('beta', [3, 0, 0], 0.5, false),
    ];
    const grid = new GalaxySpatialHashGrid(items, 10);
    const scratch = createGalaxyApertureScratch();

    const first = rankGalaxyApertureCandidates({
      grid,
      focusKpc: [0, 0, 0],
      apertureRadiusKpc: 5,
      maxActiveEntities: 10,
      scratch,
    });
    const clonedFirst = cloneGalaxyApertureEvaluation(first);
    expect(clonedFirst.orderedIds).toEqual(['alpha', 'beta']);

    const second = rankGalaxyApertureCandidates({
      grid,
      focusKpc: [4, 0, 0],
      apertureRadiusKpc: 1.8,
      maxActiveEntities: 10,
      scratch,
    });
    expect(second).toBe(first);
    expect(second.orderedIds).toEqual(['beta']);
    expect(clonedFirst.orderedIds).toEqual(['alpha', 'beta']);
    expect(clonedFirst.rankedItems).toHaveLength(2);
    expect(clonedFirst.rankedItems[0]?.anchorPosition).not.toBe(second.rankedItems[0]?.anchorPosition);
  });
});
