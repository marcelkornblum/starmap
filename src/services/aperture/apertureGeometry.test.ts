import { describe, expect, it } from 'vitest';
import { GALAXY_CONFIDENCE_CONFIRMED } from '../../config/galacticConstants';
import {
  INNER_ANCHOR_RADIUS_RATIO,
  RIM_ENTRY_RADIUS_RATIO,
  computeCandidateClosestPoint,
  computeInApertureAnchorPosition,
} from './apertureGeometry';
import type { ApertureCandidate } from './apertureTypes';

function makeBaseItem(overrides: Partial<ApertureCandidate>): ApertureCandidate {
  return {
    id: 'test-item',
    name: 'Test Item',
    sourceKind: 'ism',
    position: [0, 0, 0],
    characteristicRadius: 1_000,
    aabb: [-1_000, -1_000, -1_000, 1_000, 1_000, 1_000],
    geometry: { kind: 'point' },
    isLandmark: false,
    confidenceCode: GALAXY_CONFIDENCE_CONFIRMED,
    ...overrides,
  };
}

describe('apertureGeometry', () => {
  describe('computeCandidateClosestPoint', () => {
    it('returns 0 and copies focus when focus lies inside an oriented ellipsoid', () => {
      const halfAngle = Math.PI / 4;
      const item = makeBaseItem({
        position: [2_000, 1_000, 0],
        geometry: {
          kind: 'ellipsoid',
          semiAxes: [3_000, 500, 500],
          quaternion: [0, 0, Math.sin(halfAngle / 2), Math.cos(halfAngle / 2)],
        },
      });
      const out: [number, number, number] = [0, 0, 0];
      const focus: readonly [number, number, number] = [
        2_000 + Math.SQRT1_2 * 2_000,
        1_000 + Math.SQRT1_2 * 2_000,
        0,
      ];

      const dSq = computeCandidateClosestPoint(item, focus, out);
      expect(dSq).toBe(0);
      expect(out[0]).toBeCloseTo(focus[0], 3);
      expect(out[1]).toBeCloseTo(focus[1], 3);
      expect(out[2]).toBeCloseTo(focus[2], 3);
    });

    it('solves exact closest surface point on an axis-aligned and 3D-rotated ellipsoid', () => {
      const item = makeBaseItem({
        position: [1_000, 2_000, -1_000],
        geometry: {
          kind: 'ellipsoid',
          semiAxes: [4_000, 1_000, 500],
          quaternion: [0, 0, 0, 1],
        },
      });
      const out: [number, number, number] = [0, 0, 0];

      const dSqAxis = computeCandidateClosestPoint(item, [1_000, 4_500, -1_000], out);
      expect(Math.sqrt(dSqAxis)).toBeCloseTo(1_500, 2);
      expect(out[0]).toBeCloseTo(1_000, 2);
      expect(out[1]).toBeCloseTo(3_000, 2);
      expect(out[2]).toBeCloseTo(-1_000, 2);

      const angle = Math.PI / 4;
      const rotated = makeBaseItem({
        position: [0, 0, 0],
        geometry: {
          kind: 'ellipsoid',
          semiAxes: [4_000, 500, 500],
          quaternion: [0, 0, Math.sin(angle / 2), Math.cos(angle / 2)],
        },
      });
      const dir = Math.SQRT1_2;
      const focus: readonly [number, number, number] = [5_000 * dir, 5_000 * dir, 0];
      const dSqRot = computeCandidateClosestPoint(rotated, focus, out);
      expect(Math.sqrt(dSqRot)).toBeCloseTo(1_000, 2);
      expect(out[0]).toBeCloseTo(4_000 * dir, 2);
      expect(out[1]).toBeCloseTo(4_000 * dir, 2);
      expect(out[2]).toBeCloseTo(0, 2);

      const offAxisFocus: readonly [number, number, number] = [
        2_000 * dir - 2_000 * dir,
        2_000 * dir + 2_000 * dir,
        0,
      ];
      const dSqOff = computeCandidateClosestPoint(rotated, offAxisFocus, out);
      expect(Math.sqrt(dSqOff)).toBeGreaterThan(1_400);
      expect(Math.sqrt(dSqOff)).toBeLessThan(1_600);
      const localX = dir * out[0] + dir * out[1];
      const localY = -dir * out[0] + dir * out[1];
      expect((localX / 4_000) ** 2 + (localY / 500) ** 2 + (out[2] / 500) ** 2).toBeCloseTo(1, 4);
    });

    it('finds exact Ericson closest point across mesh triangle face, edge, and vertex regions', () => {
      const meshItem = makeBaseItem({
        position: [5_000, 5_000, 0],
        geometry: {
          kind: 'mesh',
          positions: new Float32Array([0, 0, 0, 4_000, 0, 0, 0, 4_000, 0]),
          indices: new Uint16Array([0, 1, 2]),
          excludeCenter: false,
        },
      });
      const out: [number, number, number] = [0, 0, 0];

      const dSqFace = computeCandidateClosestPoint(meshItem, [1_000, 1_000, 3_000], out);
      expect(Math.sqrt(dSqFace)).toBeCloseTo(3_000, 3);
      expect(out).toEqual([1_000, 1_000, 0]);

      const dSqEdge = computeCandidateClosestPoint(meshItem, [3_000, 3_000, 0], out);
      expect(Math.sqrt(dSqEdge)).toBeCloseTo(Math.SQRT2 * 1_000, 2);
      expect(out[0]).toBeCloseTo(2_000, 2);
      expect(out[1]).toBeCloseTo(2_000, 2);
      expect(out[2]).toBeCloseTo(0, 2);

      const dSqVertex = computeCandidateClosestPoint(meshItem, [-2_000, -3_000, 0], out);
      expect(Math.sqrt(dSqVertex)).toBeCloseTo(Math.hypot(2_000, 3_000), 2);
      expect(out).toEqual([0, 0, 0]);
    });

    it('compares centre for solid meshes but preserves hollow shell semantics for excludeCenter meshes', () => {
      const positions = new Float32Array([10_000, 0, 0, 12_000, 0, 0, 10_000, 2_000, 0]);
      const indices = new Uint16Array([0, 1, 2]);
      const solidCloud = makeBaseItem({
        position: [0, 0, 0],
        geometry: { kind: 'mesh', positions, indices, excludeCenter: false },
      });
      const cavityShell = makeBaseItem({
        position: [0, 0, 0],
        geometry: { kind: 'mesh', positions, indices, excludeCenter: true },
      });
      const out: [number, number, number] = [0, 0, 0];

      const dSqSolid = computeCandidateClosestPoint(solidCloud, [500, 0, 0], out);
      expect(dSqSolid).toBeCloseTo(250_000, 2);
      expect(out).toEqual([0, 0, 0]);

      const dSqCavity = computeCandidateClosestPoint(cavityShell, [500, 0, 0], out);
      expect(Math.sqrt(dSqCavity)).toBeCloseTo(9_500, 2);
      expect(out).toEqual([10_000, 0, 0]);
    });

    it('falls back to closest mesh vertex when meshIndices is absent or empty', () => {
      const noIndicesItem = makeBaseItem({
        position: [100_000, 0, 0],
        geometry: {
          kind: 'mesh',
          positions: new Float32Array([1_000, 0, 0, 5_000, 0, 0, 3_000, 2_000, 0]),
          excludeCenter: true,
        },
      });
      const out: [number, number, number] = [0, 0, 0];
      const dSq = computeCandidateClosestPoint(noIndicesItem, [3_000, 500, 0], out);
      expect(dSq).toBeCloseTo(2_250_000, 2);
      expect(out).toEqual([3_000, 2_000, 0]);
    });

    it('handles spherical landmarks (r > 0) and zero-radius point landmarks', () => {
      const sphereLandmark = makeBaseItem({
        sourceKind: 'structure',
        position: [10_000, 0, 0],
        characteristicRadius: 4_000,
        geometry: { kind: 'sphere', radius: 4_000 },
        isLandmark: true,
      });
      const out: [number, number, number] = [0, 0, 0];

      expect(computeCandidateClosestPoint(sphereLandmark, [7_000, 0, 0], out)).toBe(0);
      expect(out).toEqual([7_000, 0, 0]);

      const dSqOutside = computeCandidateClosestPoint(sphereLandmark, [0, 0, 0], out);
      expect(Math.sqrt(dSqOutside)).toBeCloseTo(6_000, 2);
      expect(out[0]).toBeCloseTo(6_000, 2);
      expect(out[1]).toBeCloseTo(0, 2);
      expect(out[2]).toBeCloseTo(0, 2);

      const pointLandmark = makeBaseItem({
        sourceKind: 'structure',
        position: [3_000, 4_000, 0],
        characteristicRadius: 0,
        geometry: { kind: 'point' },
        isLandmark: true,
      });
      const dSqPoint = computeCandidateClosestPoint(pointLandmark, [0, 0, 0], out);
      expect(dSqPoint).toBeCloseTo(25_000_000, 2);
      expect(out).toEqual([3_000, 4_000, 0]);
    });

    it('handles NaN and Infinity semi-axes without producing NaN coordinates', () => {
      const item = makeBaseItem({
        position: [1_000, 2_000, 3_000],
        geometry: {
          kind: 'ellipsoid',
          semiAxes: [Number.NaN, 500, Number.POSITIVE_INFINITY],
          quaternion: [0, 0, 0, 1],
        },
      });
      const out: [number, number, number] = [0, 0, 0];
      const dSq = computeCandidateClosestPoint(item, [4_000, 2_000, 3_000], out);
      expect(Number.isFinite(dSq)).toBe(true);
      expect(Number.isFinite(out[0])).toBe(true);
      expect(Number.isFinite(out[1])).toBe(true);
      expect(Number.isFinite(out[2])).toBe(true);
    });
  });

  describe('computeInApertureAnchorPosition', () => {
    it('exposes canonical anchor radius ratios', () => {
      expect(INNER_ANCHOR_RADIUS_RATIO).toBe(0.68);
      expect(RIM_ENTRY_RADIUS_RATIO).toBe(0.88);
    });

    it('returns unclamped center when apertureRadius <= 0 or center is within rInner', () => {
      const out: [number, number, number] = [0, 0, 0];
      expect(computeInApertureAnchorPosition([5_000, 0, 0], [1_000, 0, 0], [0, 0, 0], 0, out)).toBe(false);
      expect(out).toEqual([5_000, 0, 0]);

      expect(computeInApertureAnchorPosition([6_800, 0, 0], [6_800, 0, 0], [0, 0, 0], 10_000, out)).toBe(false);
      expect(out).toEqual([6_800, 0, 0]);
    });

    it('uses closestPoint directly inside [rInner, rRim] and clamps to rRim in (rRim, R]', () => {
      const out: [number, number, number] = [0, 0, 0];
      const clampedMid = computeInApertureAnchorPosition([15_000, 0, 0], [7_500, 0, 0], [0, 0, 0], 10_000, out);
      expect(clampedMid).toBe(true);
      expect(out).toEqual([7_500, 0, 0]);

      const clampedRim = computeInApertureAnchorPosition([15_000, 0, 0], [9_900, 0, 0], [0, 0, 0], 10_000, out);
      expect(clampedRim).toBe(true);
      expect(out[0]).toBeCloseTo(8_800, 2);
      expect(out[1]).toBeCloseTo(0, 2);
      expect(out[2]).toBeCloseTo(0, 2);
    });

    it('blends monotonically along [entry, center] at rInner when closestPoint < rInner < center', () => {
      const out: [number, number, number] = [0, 0, 0];
      const clamped = computeInApertureAnchorPosition([12_000, 0, 0], [0, 0, 0], [0, 0, 0], 10_000, out);
      expect(clamped).toBe(true);
      expect(Math.hypot(out[0], out[1], out[2])).toBeCloseTo(6_800, 2);
      expect(out[0]).toBeCloseTo(6_800, 2);

      const offAxis = computeInApertureAnchorPosition([0, 12_000, 0], [2_000, 0, 0], [0, 0, 0], 10_000, out);
      expect(offAxis).toBe(true);
      expect(out[0]).toBeCloseTo(1_040, 2);
      expect(out[1]).toBeCloseTo(5_760, 2);
      expect(out[2]).toBe(0);
      expect(Math.hypot(out[0], out[1], out[2])).toBeLessThanOrEqual(6_800 + 1e-6);
    });

    it('remains C0-continuous for anisotropic tilted ellipsoids where (entry - focus) . (center - entry) < 0 across rInner', () => {
      const outBelow: [number, number, number] = [0, 0, 0];
      const outAt: [number, number, number] = [0, 0, 0];
      const outAbove: [number, number, number] = [0, 0, 0];
      const focus: readonly [number, number, number] = [0, 0, 0];
      const radius = 10_000;
      const center: readonly [number, number, number] = [0, 7_200, 0];

      const angle = Math.PI / 6;
      const entryBelow: readonly [number, number, number] = [6_799.9 * Math.cos(angle), 6_799.9 * Math.sin(angle), 0];
      const entryAt: readonly [number, number, number] = [6_800 * Math.cos(angle), 6_800 * Math.sin(angle), 0];
      const entryAbove: readonly [number, number, number] = [6_800.1 * Math.cos(angle), 6_800.1 * Math.sin(angle), 0];

      const dotSign =
        entryBelow[0] * (center[0] - entryBelow[0]) +
        entryBelow[1] * (center[1] - entryBelow[1]);
      expect(dotSign).toBeLessThan(0);

      expect(computeInApertureAnchorPosition(center, entryBelow, focus, radius, outBelow)).toBe(true);
      expect(computeInApertureAnchorPosition(center, entryAt, focus, radius, outAt)).toBe(true);
      expect(computeInApertureAnchorPosition(center, entryAbove, focus, radius, outAbove)).toBe(true);

      expect(Math.hypot(outBelow[0] - outAt[0], outBelow[1] - outAt[1], outBelow[2] - outAt[2])).toBeLessThan(5);
      expect(Math.hypot(outAt[0] - outAbove[0], outAt[1] - outAbove[1], outAt[2] - outAbove[2])).toBeLessThan(5);
      expect(Math.hypot(outBelow[0], outBelow[1], outBelow[2])).toBeLessThanOrEqual(6_800 + 1e-6);
    });

    it('returns false when closestPoint equals center inside (rInner, rRim]', () => {
      const out: [number, number, number] = [0, 0, 0];
      const center: readonly [number, number, number] = [7_500, 1_000, -500];
      expect(computeInApertureAnchorPosition(center, center, [0, 0, 0], 10_000, out)).toBe(false);
      expect(out).toEqual(center);
    });

    it('remains C0-continuous across rInner and rRim transitions and always stays strictly inside apertureRadius', () => {
      const outA: [number, number, number] = [0, 0, 0];
      const outB: [number, number, number] = [0, 0, 0];
      const focus: readonly [number, number, number] = [0, 0, 0];
      const radius = 10_000;

      computeInApertureAnchorPosition([6_800.1, 0, 0], [6_800.1, 0, 0], focus, radius, outA);
      computeInApertureAnchorPosition([6_799.9, 0, 0], [6_799.9, 0, 0], focus, radius, outB);
      expect(Math.hypot(outA[0] - outB[0], outA[1] - outB[1], outA[2] - outB[2])).toBeLessThan(1);

      computeInApertureAnchorPosition([15_000, 0, 0], [8_799.9, 0, 0], focus, radius, outA);
      computeInApertureAnchorPosition([15_000, 0, 0], [8_800.1, 0, 0], focus, radius, outB);
      expect(Math.hypot(outA[0] - outB[0], outA[1] - outB[1], outA[2] - outB[2])).toBeLessThan(1);
      expect(Math.hypot(outB[0], outB[1], outB[2])).toBeLessThan(radius);
    });
  });
});
