import { afterEach, describe, expect, it } from 'vitest';
import { GalaxySpatialHashGrid, type GalaxySpatialIndexItem } from '../../../services/galaxy/galaxySpatialHash';
import { useNeighbourhoodIsmStore } from '../../../stores/useNeighbourhoodIsmStore';
import { GalaxyHullKindCode } from '../../../utils/galaxyTileCodec';
import {
  commitNeighbourhoodIsmSnapshotToStore,
  hasClampedIsmAnchorDrifted,
  isAnyPinnedIdInGrid,
  recordCommittedIsmPositions,
} from './neighbourhoodIsmControllerHelpers';

function makeGridItem(
  entityId: string,
  options: { readonly name?: string; readonly centerKpc?: readonly [number, number, number]; readonly radiusPc?: number } = {},
): GalaxySpatialIndexItem {
  const centerKpc = options.centerKpc ?? [0, 0, 0];
  const r = options.radiusPc ?? 10;
  return {
    entityId,
    name: options.name ?? entityId,
    kindCode: GalaxyHullKindCode.MolecularCloud,
    confidenceCode: 2,
    centerKpc,
    characteristicRadiusKpc: r,
    aabbKpc: [centerKpc[0] - r, centerKpc[1] - r, centerKpc[2] - r, centerKpc[0] + r, centerKpc[1] + r, centerKpc[2] + r],
    isLandmark: false,
  };
}

describe('neighbourhoodIsmControllerHelpers', () => {
  afterEach(() => {
    useNeighbourhoodIsmStore.getState().resetNeighbourhoodIsmStore();
  });

  it('detects pinned ISM IDs and URL slugs across focusedId, selectedId, hoveredId, and selectedIds', () => {
    const grid = new GalaxySpatialHashGrid([
      makeGridItem('ism-1', { name: 'Orion Nebula' }),
      makeGridItem('ism-2', { name: 'Vela Remnant' }),
    ], 80);

    expect(isAnyPinnedIdInGrid(grid, null, null, null, new Set(['sol']))).toBe(false);
    expect(isAnyPinnedIdInGrid(grid, 'ism-1', null, null)).toBe(true);
    expect(isAnyPinnedIdInGrid(grid, 'orion-nebula', null, null)).toBe(true);
    expect(isAnyPinnedIdInGrid(grid, null, 'vela-remnant', null)).toBe(true);
    expect(isAnyPinnedIdInGrid(grid, null, null, 'orion-nebula')).toBe(true);
    expect(isAnyPinnedIdInGrid(grid, null, null, null, new Set(['sol', 'vela-remnant']))).toBe(true);
  });

  it('records slug-pinned ISM positions under entityId and detects >6% anchor drift', () => {
    const partial = makeGridItem('orion-nebula-id', {
      name: 'Orion Nebula',
      centerKpc: [14, 0, 0],
      radiusPc: 8,
    });
    const grid = new GalaxySpatialHashGrid([partial], 80);
    const emptyEval = { rankedItems: [], orderedIds: [], totalInApertureCount: 100, effectiveCutoff: 40 };
    const recorded = new Map<string, readonly [number, number, number]>();

    recordCommittedIsmPositions(
      {
        orderedIds: [],
        evaluation: emptyEval,
        grid,
        focusPointPc: [0, 0, 0],
        apertureRadiusPc: 10,
        batchRevision: 1,
        focusedId: 'orion-nebula',
        selectedId: null,
        selectedIds: new Set(),
        hoveredId: null,
      },
      recorded,
    );

    expect(recorded.has('orion-nebula')).toBe(false);
    expect(recorded.get('orion-nebula-id')?.[0]).toBeCloseTo(6.8, 4);

    expect(
      hasClampedIsmAnchorDrifted(
        emptyEval,
        grid,
        [0.2, 0, 0],
        10,
        recorded,
        'orion-nebula',
        null,
        new Set(),
        null,
      ),
    ).toBe(false);

    expect(
      hasClampedIsmAnchorDrifted(
        emptyEval,
        grid,
        [1.5, 0, 0],
        10,
        recorded,
        'orion-nebula',
        null,
        new Set(),
        null,
      ),
    ).toBe(true);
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
