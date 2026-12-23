import { describe, expect, it } from 'vitest';
import {
  DEFAULT_MIN_ELLIPSOID_SEMI_AXIS,
  UniformSpatialHashGrid,
  computeOrientedEllipsoidAabb,
  computeRotationMatrixFromQuaternion,
  intersectsSphereAabb,
  sanitizeSemiAxis,
  type SpatialAabb,
} from './spatialHash';

interface TestBox {
  readonly id: string;
  readonly name: string;
  readonly aabb: SpatialAabb;
}

const ACCESSORS = {
  getId: (item: TestBox) => item.id,
  getName: (item: TestBox) => item.name,
  getAabb: (item: TestBox) => item.aabb,
};

describe('spatialHash', () => {
  it('sanitizes semi-axes and computes rotation matrices including degenerate quaternions', () => {
    expect(sanitizeSemiAxis(-3)).toBe(3);
    expect(sanitizeSemiAxis(0)).toBe(DEFAULT_MIN_ELLIPSOID_SEMI_AXIS);
    expect(sanitizeSemiAxis(Number.NaN, 0.1)).toBe(0.1);
    expect(computeRotationMatrixFromQuaternion([0, 0, 0, 0])).toEqual([
      1, 0, 0,
      0, 1, 0,
      0, 0, 1,
    ]);
    const half = Math.PI / 4;
    const rotZ90 = computeRotationMatrixFromQuaternion([0, 0, Math.sin(half), Math.cos(half)]);
    expect(rotZ90[0]).toBeCloseTo(0, 6);
    expect(rotZ90[1]).toBeCloseTo(-1, 6);
    expect(rotZ90[3]).toBeCloseTo(1, 6);
    expect(rotZ90[4]).toBeCloseTo(0, 6);
  });

  it('computes oriented ellipsoid AABBs respecting custom minimum semi-axis', () => {
    const half = Math.PI / 8;
    const aabb = computeOrientedEllipsoidAabb(
      [2_000, 3_000, -1_000],
      [400, 200, 0],
      [0, 0, Math.sin(half), Math.cos(half)],
      0.1,
    );
    const expected = Math.hypot(400 * Math.SQRT1_2, 200 * Math.SQRT1_2);
    expect(aabb[0]).toBeCloseTo(2_000 - expected, 3);
    expect(aabb[3]).toBeCloseTo(2_000 + expected, 3);
    expect(aabb[2]).toBeCloseTo(-1_000.1, 3);
    expect(aabb[5]).toBeCloseTo(-999.9, 3);
  });

  it('handles exact sphere-AABB interior, face, and corner boundaries', () => {
    const aabb: SpatialAabb = [1_000, 1_000, 1_000, 3_000, 3_000, 3_000];
    expect(intersectsSphereAabb(2_000, 2_000, 2_000, 100, aabb)).toBe(true);
    expect(intersectsSphereAabb(500, 2_000, 2_000, 500 * 500, aabb)).toBe(true);
    expect(intersectsSphereAabb(490, 2_000, 2_000, 500 * 500, aabb)).toBe(false);
    expect(intersectsSphereAabb(0, 0, 0, 3_000_000, aabb)).toBe(true);
    expect(intersectsSphereAabb(0, 0, 0, 2_999_000, aabb)).toBe(false);
  });

  it('indexes IDs and normalised slugs eagerly with first-wins collision handling and supports overflow buckets', () => {
    const items: TestBox[] = [
      { id: 'alpha-cloud', name: 'Alpha Cloud', aabb: [0, 0, 0, 5, 5, 5] },
      { id: 'alpha_dup', name: 'Alpha Cloud', aabb: [20, 0, 0, 22, 2, 2] },
      { id: 'far-out', name: 'Far Out', aabb: [200_000, 0, 0, 200_001, 1, 1] },
    ];
    const grid = new UniformSpatialHashGrid(items, ACCESSORS, 2);

    expect(grid.itemCount).toBe(3);
    expect(grid.cellCount).toBeGreaterThan(2);
    expect(grid.getItemIndexById('alpha-cloud')).toBe(0);
    expect(grid.getItemIndexByIdOrSlug('alpha-cloud')).toBe(0);
    expect(grid.getItemIndexByIdOrSlug('Alpha Cloud')).toBe(0);
    expect(grid.resolveByIdOrSlug('alpha_dup')?.id).toBe('alpha_dup');
    expect(grid.getItemIndexByIdOrSlug('')).toBeUndefined();
    expect(grid.resolveByIdOrSlug('missing')).toBeUndefined();

    const hits: number[] = [];
    expect(grid.queryAabbOverlappingSphereIndices([0, 0, 0], 1, hits)).toBe(1);
    expect(hits).toEqual([0]);
    expect(grid.queryAabbOverlappingSphereIndices([200_000, 0, 0], 2, hits)).toBe(1);
    expect(hits).toEqual([2]);
    expect(grid.queryAabbOverlappingSphereIndices([Number.NaN, 0, 0], 1, hits)).toBe(0);
    expect(hits).toEqual([]);
  });
});
