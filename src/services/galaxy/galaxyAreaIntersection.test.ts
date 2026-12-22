import { describe, expect, it } from 'vitest';
import { GALAXY_CONFIDENCE_CONFIRMED } from '../../config/galacticConstants';
import { GalaxyHullKindCode } from '../../utils/galaxyTileCodec';
import {
  INNER_ANCHOR_RADIUS_RATIO,
  RIM_ENTRY_RADIUS_RATIO,
  computeInApertureAnchorPosition,
  computeSpatialItemClosestPoint,
} from './galaxyAreaIntersection';
import type { GalaxySpatialIndexItem } from './galaxySpatialHash';

function makeBaseItem(overrides: Partial<GalaxySpatialIndexItem>): GalaxySpatialIndexItem {
  return {
    entityId: 'test-item',
    name: 'Test Item',
    kindCode: GalaxyHullKindCode.MolecularCloud,
    confidenceCode: GALAXY_CONFIDENCE_CONFIRMED,
    centerKpc: [0, 0, 0],
    characteristicRadiusKpc: 1,
    aabbKpc: [-1, -1, -1, 1, 1, 1],
    isLandmark: false,
    ...overrides,
  };
}

describe('galaxyAreaIntersection', () => {
  describe('computeSpatialItemClosestPoint', () => {
    it('returns 0 and copies focus when focus lies inside an oriented ellipsoid', () => {
      const halfAngle = Math.PI / 4;
      const item = makeBaseItem({
        centerKpc: [2, 1, 0],
        ellipsoid: {
          semiAxesKpc: [3, 0.5, 0.5],
          quaternion: [0, 0, Math.sin(halfAngle / 2), Math.cos(halfAngle / 2)],
        },
      });
      const out: [number, number, number] = [0, 0, 0];
      const focus: readonly [number, number, number] = [2 + Math.SQRT1_2 * 2, 1 + Math.SQRT1_2 * 2, 0];

      const dSq = computeSpatialItemClosestPoint(item, focus, out);
      expect(dSq).toBe(0);
      expect(out[0]).toBeCloseTo(focus[0], 6);
      expect(out[1]).toBeCloseTo(focus[1], 6);
      expect(out[2]).toBeCloseTo(focus[2], 6);
    });

    it('solves exact closest surface point on an axis-aligned and 3D-rotated ellipsoid', () => {
      const item = makeBaseItem({
        centerKpc: [1, 2, -1],
        ellipsoid: {
          semiAxesKpc: [4, 1, 0.5],
          quaternion: [0, 0, 0, 1],
        },
      });
      const out: [number, number, number] = [0, 0, 0];

      const dSqAxis = computeSpatialItemClosestPoint(item, [1, 4.5, -1], out);
      expect(Math.sqrt(dSqAxis)).toBeCloseTo(1.5, 5);
      expect(out[0]).toBeCloseTo(1, 5);
      expect(out[1]).toBeCloseTo(3, 5);
      expect(out[2]).toBeCloseTo(-1, 5);

      const angle = Math.PI / 4;
      const rotated = makeBaseItem({
        centerKpc: [0, 0, 0],
        ellipsoid: {
          semiAxesKpc: [4, 0.5, 0.5],
          quaternion: [0, 0, Math.sin(angle / 2), Math.cos(angle / 2)],
        },
      });
      const dir = Math.SQRT1_2;
      const focus: readonly [number, number, number] = [5 * dir, 5 * dir, 0];
      const dSqRot = computeSpatialItemClosestPoint(rotated, focus, out);
      expect(Math.sqrt(dSqRot)).toBeCloseTo(1, 5);
      expect(out[0]).toBeCloseTo(4 * dir, 5);
      expect(out[1]).toBeCloseTo(4 * dir, 5);
      expect(out[2]).toBeCloseTo(0, 5);

      const offAxisFocus: readonly [number, number, number] = [2 * dir - 2 * dir, 2 * dir + 2 * dir, 0];
      const dSqOff = computeSpatialItemClosestPoint(rotated, offAxisFocus, out);
      expect(Math.sqrt(dSqOff)).toBeGreaterThan(1.4);
      expect(Math.sqrt(dSqOff)).toBeLessThan(1.6);
      const localX = dir * out[0] + dir * out[1];
      const localY = -dir * out[0] + dir * out[1];
      expect((localX / 4) ** 2 + (localY / 0.5) ** 2 + (out[2] / 0.5) ** 2).toBeCloseTo(1, 4);
    });

    it('finds exact Ericson closest point across mesh triangle face, edge, and vertex regions', () => {
      const meshItem = makeBaseItem({
        kindCode: GalaxyHullKindCode.MolecularCloud,
        centerKpc: [5, 5, 0],
        meshPositions: new Float32Array([
          0, 0, 0,
          4, 0, 0,
          0, 4, 0,
        ]),
        meshIndices: new Uint16Array([0, 1, 2]),
      });
      const out: [number, number, number] = [0, 0, 0];

      const dSqFace = computeSpatialItemClosestPoint(meshItem, [1, 1, 3], out);
      expect(Math.sqrt(dSqFace)).toBeCloseTo(3, 6);
      expect(out).toEqual([1, 1, 0]);

      const dSqEdge = computeSpatialItemClosestPoint(meshItem, [3, 3, 0], out);
      expect(Math.sqrt(dSqEdge)).toBeCloseTo(Math.SQRT2, 5);
      expect(out[0]).toBeCloseTo(2, 5);
      expect(out[1]).toBeCloseTo(2, 5);
      expect(out[2]).toBeCloseTo(0, 5);

      const dSqVertex = computeSpatialItemClosestPoint(meshItem, [-2, -3, 0], out);
      expect(Math.sqrt(dSqVertex)).toBeCloseTo(Math.hypot(2, 3), 5);
      expect(out).toEqual([0, 0, 0]);
    });

    it('compares centerKpc for solid meshes but preserves hollow shell semantics for CavityBubble', () => {
      const solidCloud = makeBaseItem({
        kindCode: GalaxyHullKindCode.MolecularCloud,
        centerKpc: [0, 0, 0],
        meshPositions: new Float32Array([
          10, 0, 0,
          12, 0, 0,
          10, 2, 0,
        ]),
        meshIndices: new Uint16Array([0, 1, 2]),
      });
      const cavityShell = makeBaseItem({
        kindCode: GalaxyHullKindCode.CavityBubble,
        centerKpc: [0, 0, 0],
        meshPositions: new Float32Array([
          10, 0, 0,
          12, 0, 0,
          10, 2, 0,
        ]),
        meshIndices: new Uint16Array([0, 1, 2]),
      });
      const out: [number, number, number] = [0, 0, 0];

      const dSqSolid = computeSpatialItemClosestPoint(solidCloud, [0.5, 0, 0], out);
      expect(dSqSolid).toBeCloseTo(0.25, 6);
      expect(out).toEqual([0, 0, 0]);

      const dSqCavity = computeSpatialItemClosestPoint(cavityShell, [0.5, 0, 0], out);
      expect(Math.sqrt(dSqCavity)).toBeCloseTo(9.5, 6);
      expect(out).toEqual([10, 0, 0]);
    });

    it('falls back to closest mesh vertex when meshIndices is absent or empty', () => {
      const noIndicesItem = makeBaseItem({
        kindCode: GalaxyHullKindCode.CavityBubble,
        centerKpc: [100, 0, 0],
        meshPositions: new Float32Array([
          1, 0, 0,
          5, 0, 0,
          3, 2, 0,
        ]),
      });
      const out: [number, number, number] = [0, 0, 0];
      const dSq = computeSpatialItemClosestPoint(noIndicesItem, [3, 0.5, 0], out);
      expect(dSq).toBeCloseTo(2.25, 6);
      expect(out).toEqual([3, 2, 0]);
    });

    it('handles spherical landmarks (r > 0) and zero-radius point landmarks', () => {
      const sphereLandmark = makeBaseItem({
        centerKpc: [10, 0, 0],
        characteristicRadiusKpc: 4,
        isLandmark: true,
      });
      const out: [number, number, number] = [0, 0, 0];

      expect(computeSpatialItemClosestPoint(sphereLandmark, [7, 0, 0], out)).toBe(0);
      expect(out).toEqual([7, 0, 0]);

      const dSqOutside = computeSpatialItemClosestPoint(sphereLandmark, [0, 0, 0], out);
      expect(Math.sqrt(dSqOutside)).toBeCloseTo(6, 6);
      expect(out[0]).toBeCloseTo(6, 6);
      expect(out[1]).toBeCloseTo(0, 6);
      expect(out[2]).toBeCloseTo(0, 6);

      const pointLandmark = makeBaseItem({
        centerKpc: [3, 4, 0],
        characteristicRadiusKpc: 0,
        isLandmark: true,
      });
      const dSqPoint = computeSpatialItemClosestPoint(pointLandmark, [0, 0, 0], out);
      expect(dSqPoint).toBeCloseTo(25, 6);
      expect(out).toEqual([3, 4, 0]);
    });
  });

  describe('computeInApertureAnchorPosition', () => {
    it('exposes canonical anchor radius ratios', () => {
      expect(INNER_ANCHOR_RADIUS_RATIO).toBe(0.68);
      expect(RIM_ENTRY_RADIUS_RATIO).toBe(0.88);
    });

    it('returns unclamped center when apertureRadius <= 0 or center is within rInner', () => {
      const out: [number, number, number] = [0, 0, 0];
      expect(computeInApertureAnchorPosition([5, 0, 0], [1, 0, 0], [0, 0, 0], 0, out)).toBe(false);
      expect(out).toEqual([5, 0, 0]);

      expect(computeInApertureAnchorPosition([6.8, 0, 0], [6.8, 0, 0], [0, 0, 0], 10, out)).toBe(false);
      expect(out).toEqual([6.8, 0, 0]);
    });

    it('uses closestPoint directly inside [rInner, rRim] and clamps to rRim in (rRim, R]', () => {
      const out: [number, number, number] = [0, 0, 0];
      const clampedMid = computeInApertureAnchorPosition([15, 0, 0], [7.5, 0, 0], [0, 0, 0], 10, out);
      expect(clampedMid).toBe(true);
      expect(out).toEqual([7.5, 0, 0]);

      const clampedRim = computeInApertureAnchorPosition([15, 0, 0], [9.9, 0, 0], [0, 0, 0], 10, out);
      expect(clampedRim).toBe(true);
      expect(out[0]).toBeCloseTo(8.8, 6);
      expect(out[1]).toBeCloseTo(0, 6);
      expect(out[2]).toBeCloseTo(0, 6);
    });

    it('blends monotonically along [entry, center] at rInner when closestPoint < rInner < center', () => {
      const out: [number, number, number] = [0, 0, 0];
      const clamped = computeInApertureAnchorPosition([12, 0, 0], [0, 0, 0], [0, 0, 0], 10, out);
      expect(clamped).toBe(true);
      expect(Math.hypot(out[0], out[1], out[2])).toBeCloseTo(6.8, 6);
      expect(out[0]).toBeCloseTo(6.8, 6);

      const offAxis = computeInApertureAnchorPosition([0, 12, 0], [2, 0, 0], [0, 0, 0], 10, out);
      expect(offAxis).toBe(true);
      expect(out[0]).toBeCloseTo(1.04, 6);
      expect(out[1]).toBeCloseTo(5.76, 6);
      expect(out[2]).toBe(0);
      expect(Math.hypot(out[0], out[1], out[2])).toBeLessThanOrEqual(6.8 + 1e-9);
    });

    it('remains C0-continuous for anisotropic tilted ellipsoids where (entry - focus) . (center - entry) < 0 across rInner', () => {
      const outBelow: [number, number, number] = [0, 0, 0];
      const outAt: [number, number, number] = [0, 0, 0];
      const outAbove: [number, number, number] = [0, 0, 0];
      const focus: readonly [number, number, number] = [0, 0, 0];
      const radius = 10;
      const center: readonly [number, number, number] = [0, 7.2, 0];

      const angle = Math.PI / 6;
      const entryBelow: readonly [number, number, number] = [6.7999 * Math.cos(angle), 6.7999 * Math.sin(angle), 0];
      const entryAt: readonly [number, number, number] = [6.8 * Math.cos(angle), 6.8 * Math.sin(angle), 0];
      const entryAbove: readonly [number, number, number] = [6.8001 * Math.cos(angle), 6.8001 * Math.sin(angle), 0];

      const dotSign =
        entryBelow[0] * (center[0] - entryBelow[0]) +
        entryBelow[1] * (center[1] - entryBelow[1]);
      expect(dotSign).toBeLessThan(0);

      expect(computeInApertureAnchorPosition(center, entryBelow, focus, radius, outBelow)).toBe(true);
      expect(computeInApertureAnchorPosition(center, entryAt, focus, radius, outAt)).toBe(true);
      expect(computeInApertureAnchorPosition(center, entryAbove, focus, radius, outAbove)).toBe(true);

      expect(Math.hypot(outBelow[0] - outAt[0], outBelow[1] - outAt[1], outBelow[2] - outAt[2])).toBeLessThan(5e-3);
      expect(Math.hypot(outAt[0] - outAbove[0], outAt[1] - outAbove[1], outAt[2] - outAbove[2])).toBeLessThan(5e-3);
      expect(Math.hypot(outBelow[0], outBelow[1], outBelow[2])).toBeLessThanOrEqual(6.8 + 1e-9);
    });

    it('returns false when closestPoint equals center inside (rInner, rRim]', () => {
      const out: [number, number, number] = [0, 0, 0];
      const center: readonly [number, number, number] = [7.5, 1.0, -0.5];
      expect(computeInApertureAnchorPosition(center, center, [0, 0, 0], 10, out)).toBe(false);
      expect(out).toEqual(center);
    });

    it('handles NaN semi-axes without producing NaN coordinates', () => {
      const item = makeBaseItem({
        centerKpc: [1, 2, 3],
        ellipsoid: {
          semiAxesKpc: [Number.NaN, 0.5, Number.POSITIVE_INFINITY],
          quaternion: [0, 0, 0, 1],
        },
      });
      const out: [number, number, number] = [0, 0, 0];
      const dSq = computeSpatialItemClosestPoint(item, [4, 2, 3], out);
      expect(Number.isFinite(dSq)).toBe(true);
      expect(Number.isFinite(out[0])).toBe(true);
      expect(Number.isFinite(out[1])).toBe(true);
      expect(Number.isFinite(out[2])).toBe(true);
    });

    it('remains C0-continuous across rInner and rRim transitions and always stays strictly inside apertureRadius', () => {
      const outA: [number, number, number] = [0, 0, 0];
      const outB: [number, number, number] = [0, 0, 0];
      const focus: readonly [number, number, number] = [0, 0, 0];
      const radius = 10;

      computeInApertureAnchorPosition([6.8001, 0, 0], [6.8001, 0, 0], focus, radius, outA);
      computeInApertureAnchorPosition([6.7999, 0, 0], [6.7999, 0, 0], focus, radius, outB);
      expect(Math.hypot(outA[0] - outB[0], outA[1] - outB[1], outA[2] - outB[2])).toBeLessThan(1e-3);

      computeInApertureAnchorPosition([15, 0, 0], [8.7999, 0, 0], focus, radius, outA);
      computeInApertureAnchorPosition([15, 0, 0], [8.8001, 0, 0], focus, radius, outB);
      expect(Math.hypot(outA[0] - outB[0], outA[1] - outB[1], outA[2] - outB[2])).toBeLessThan(1e-3);
      expect(Math.hypot(outB[0], outB[1], outB[2])).toBeLessThan(radius);
    });
  });
});
