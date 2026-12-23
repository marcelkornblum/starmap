import { describe, expect, it } from 'vitest';
import { GalaxySpatialHashGrid, type GalaxySpatialIndexItem } from '../../../services/galaxy/galaxySpatialHash';
import { GalaxyHullKindCode } from '../../../utils/galaxyTileCodec';
import {
  buildGalaxyApertureCommitOutputs,
  hasGalaxyClampedAnchorDrifted,
  resolveAnchoredPositionForGalaxyItem,
  toGalaxySceneEntity,
} from './galaxyApertureSyncHelpers';

function makeItem(entityId: string, centerKpc: readonly [number, number, number], radiusKpc: number): GalaxySpatialIndexItem {
  return {
    entityId,
    name: `Entity ${entityId}`,
    kindCode: GalaxyHullKindCode.MolecularCloud,
    confidenceCode: 255,
    centerKpc,
    characteristicRadiusKpc: radiusKpc,
    aabbKpc: [
      centerKpc[0] - radiusKpc,
      centerKpc[1] - radiusKpc,
      centerKpc[2] - radiusKpc,
      centerKpc[0] + radiusKpc,
      centerKpc[1] + radiusKpc,
      centerKpc[2] + radiusKpc,
    ],
    isLandmark: false,
  };
}

describe('galaxyApertureSyncHelpers', () => {
  it('resolves clamped anchor positions only when overlapping and marks truePosition in data', () => {
    const partial = makeItem('partial', [1.4, 0, 0], 0.8);
    const far = makeItem('far', [5.0, 0, 0], 0.4);

    const anchoredPartial = resolveAnchoredPositionForGalaxyItem(partial, [0, 0, 0], 1.0);
    expect(anchoredPartial?.isAnchorClamped).toBe(true);
    expect(anchoredPartial?.position[0]).toBeCloseTo(0.68, 5);
    expect(resolveAnchoredPositionForGalaxyItem(far, [0, 0, 0], 1.0)).toBeNull();

    const entity = toGalaxySceneEntity(partial, undefined, anchoredPartial?.position, anchoredPartial?.isAnchorClamped);
    expect(Array.isArray(entity.position) ? entity.position[0] : undefined).toBeCloseTo(0.68, 5);
    expect(entity.data?.truePosition).toEqual([1.4, 0, 0]);
    expect(entity.data?.isAnchorClamped).toBe(true);
  });

  it('detects >6% clamped anchor drift across ranked and pinned items and builds outputs cleanly', () => {
    const partial = makeItem('partial', [1.4, 0, 0], 0.8);
    const grid = new GalaxySpatialHashGrid([partial], 5);
    const lastPos = new Map<string, readonly [number, number, number]>([['partial', [0.68, 0, 0]]]);
    const evalEmpty = { rankedItems: [], orderedIds: [], totalInApertureCount: 100, effectiveCutoff: 40 };
    const pinned = { focusedId: 'partial', selectedIds: new Set<string>(), hoveredId: null };

    expect(hasGalaxyClampedAnchorDrifted(evalEmpty, grid, pinned, [0.02, 0, 0], 1.0, lastPos)).toBe(false);
    expect(hasGalaxyClampedAnchorDrifted(evalEmpty, grid, pinned, [0.1, 0, 0], 1.0, lastPos)).toBe(true);

    const out = buildGalaxyApertureCommitOutputs(evalEmpty, grid, new Map(), pinned, [0, 0, 0], 1.0, false);
    const firstPos = out.activeSpatialEntities[0]?.position;
    expect(Array.isArray(firstPos) ? firstPos[0] : undefined).toBeCloseTo(0.68, 5);
  });
});
