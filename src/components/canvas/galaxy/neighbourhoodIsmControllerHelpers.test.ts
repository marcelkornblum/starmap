import { describe, expect, it } from 'vitest';
import { GalaxySpatialHashGrid, type GalaxySpatialIndexItem } from '../../../services/galaxy/galaxySpatialHash';
import { GalaxyHullKindCode } from '../../../utils/galaxyTileCodec';
import { isAnyPinnedIdInGrid } from './neighbourhoodIsmControllerHelpers';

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
});
