import { afterEach, describe, expect, it } from 'vitest';
import { GalaxySpatialHashGrid, type GalaxySpatialIndexItem } from '../../../services/galaxy/galaxySpatialHash';
import { useNeighbourhoodIsmStore } from '../../../stores/useNeighbourhoodIsmStore';
import { GalaxyHullKindCode } from '../../../utils/galaxyTileCodec';
import {
  commitNeighbourhoodIsmSnapshotToStore,
  isAnyPinnedIdInGrid,
} from './neighbourhoodIsmControllerHelpers';

function makeGridItem(entityId: string): GalaxySpatialIndexItem {
  return {
    entityId,
    name: entityId,
    kindCode: GalaxyHullKindCode.MolecularCloud,
    confidenceCode: 2,
    centerKpc: [0, 0, 0],
    characteristicRadiusKpc: 10,
    aabbKpc: [-10, -10, -10, 10, 10, 10],
    isLandmark: false,
  };
}

describe('neighbourhoodIsmControllerHelpers', () => {
  afterEach(() => {
    useNeighbourhoodIsmStore.getState().resetNeighbourhoodIsmStore();
  });

  it('detects pinned ISM IDs across focusedId, selectedId, hoveredId, and selectedIds', () => {
    const grid = new GalaxySpatialHashGrid([makeGridItem('ism-1'), makeGridItem('ism-2')], 80);

    expect(isAnyPinnedIdInGrid(grid, null, null, null, new Set(['sol']))).toBe(false);
    expect(isAnyPinnedIdInGrid(grid, 'ism-1', null, null)).toBe(true);
    expect(isAnyPinnedIdInGrid(grid, null, 'ism-2', null)).toBe(true);
    expect(isAnyPinnedIdInGrid(grid, null, null, 'ism-1')).toBe(true);
    expect(isAnyPinnedIdInGrid(grid, null, null, null, new Set(['sol', 'ism-2']))).toBe(true);
  });

  it('commits snapshot with pinned ISM overlays into useNeighbourhoodIsmStore', () => {
    const item = makeGridItem('ism-pinned');
    const grid = new GalaxySpatialHashGrid([item], 80);

    commitNeighbourhoodIsmSnapshotToStore({
      orderedIds: [],
      evaluation: {
        rankedItems: [],
        orderedIds: [],
        totalInApertureCount: 1,
        effectiveCutoff: 0,
      },
      grid,
      focusPointPc: [0, 0, 0],
      apertureRadiusPc: 25,
      batchRevision: 3,
      focusedId: null,
      selectedId: null,
      selectedIds: new Set(),
      hoveredId: 'ism-pinned',
    });

    const state = useNeighbourhoodIsmStore.getState();
    expect(state.revision).toBe(3);
    expect(state.pinnedIsmSpatialEntities.map((e) => e.id)).toEqual(['ism-pinned']);
  });
});
