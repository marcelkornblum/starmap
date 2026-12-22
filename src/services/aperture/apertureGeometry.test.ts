import { describe, expect, it } from 'vitest';
import { computeOrientedEllipsoidAabb, intersectsSphereAabb } from '../../utils/spatialHash';
import {
  INNER_ANCHOR_RADIUS_RATIO,
  RIM_ENTRY_RADIUS_RATIO,
  computeCandidateClosestPoint,
  computeInApertureAnchorPosition,
} from './apertureGeometry';
import type { ApertureCandidate } from './apertureTypes';

function makePoint(id: string, position: readonly [number, number, number]): ApertureCandidate {
  return {
    id,
    name: id,
    sourceKind: 'star',
    position,
    characteristicRadius: 0,
    aabb: [position[0], position[1], position[2], position[0], position[1], position[2]],
    geometry: { kind: 'point' },
    isLandmark: false,
    confidenceCode: 255,
  };
}

describe('apertureGeometry', () => {
  it('computes exact squared centre distance for point candidates', () => {
    const out: [number, number, number] = [0, 0, 0];
    const point = makePoint('star-1', [3, 4, 0]);
    const dSq = computeCandidateClosestPoint(point, [0, 0, 0], out);
    expect(dSq).toBe(25);
    expect(out).toEqual([3, 4, 0]);
  });

  it('computes closest-point overlap for spheres, oriented ellipsoids, and hollow mesh shells', () => {
    const out: [number, number, number] = [0, 0, 0];

    const sphere: ApertureCandidate = {
      id: 'sphere-1',
      name: 'Sphere',
      sourceKind: 'ism',
      position: [10, 0, 0],
      characteristicRadius: 4,
      aabb: [6, -4, -4, 14, 4, 4],
      geometry: { kind: 'sphere', radius: 4 },
      isLandmark: true,
      confidenceCode: 255,
    };
    expect(computeCandidateClosestPoint(sphere, [0, 0, 0], out)).toBeCloseTo(36);
    expect(out[0]).toBeCloseTo(6);
    expect(computeCandidateClosestPoint(sphere, [8, 0, 0], out)).toBe(0);
    expect(out).toEqual([8, 0, 0]);

    const ellAabb = computeOrientedEllipsoidAabb([10, 0, 0], [5, 1, 1], [0, 0, 0, 1]);
    expect(ellAabb).toEqual([5, -1, -1, 15, 1, 1]);
    expect(intersectsSphereAabb(0, 0, 0, 25, ellAabb)).toBe(true);
    expect(intersectsSphereAabb(0, 0, 0, 24, ellAabb)).toBe(false);

    const ellipsoid: ApertureCandidate = {
      id: 'ell-1',
      name: 'Ellipsoid',
      sourceKind: 'structure',
      position: [10, 0, 0],
      characteristicRadius: 5,
      aabb: ellAabb,
      geometry: { kind: 'ellipsoid', semiAxes: [5, 1, 1], quaternion: [0, 0, 0, 1] },
      isLandmark: false,
      confidenceCode: 170,
    };
    expect(computeCandidateClosestPoint(ellipsoid, [0, 0, 0], out)).toBeCloseTo(25);
    expect(out[0]).toBeCloseTo(5);

    const hollowMesh: ApertureCandidate = {
      id: 'cavity-1',
      name: 'Cavity',
      sourceKind: 'ism',
      position: [0.5, 0, 0],
      characteristicRadius: 10,
      aabb: [-9.5, -10, -10, 10.5, 10, 10],
      geometry: {
        kind: 'mesh',
        positions: new Float32Array([10, 0, 0, 12, 0, 0, 10, 2, 0]),
        indices: new Uint16Array([0, 1, 2]),
        excludeCenter: true,
      },
      isLandmark: true,
      confidenceCode: 255,
    };
    expect(computeCandidateClosestPoint(hollowMesh, [0, 0, 0], out)).toBeCloseTo(100);
    expect(out).toEqual([10, 0, 0]);
  });

  it('clamps overlapping distant volume anchors smoothly between inner and rim ratios', () => {
    const out: [number, number, number] = [0, 0, 0];
    expect(computeInApertureAnchorPosition([2, 0, 0], [2, 0, 0], [0, 0, 0], 10, out)).toBe(false);
    expect(out).toEqual([2, 0, 0]);

    expect(computeInApertureAnchorPosition([15, 0, 0], [9.5, 0, 0], [0, 0, 0], 10, out)).toBe(true);
    expect(out[0]).toBeCloseTo(10 * RIM_ENTRY_RADIUS_RATIO);

    expect(computeInApertureAnchorPosition([20, 0, 0], [0, 0, 0], [0, 0, 0], 10, out)).toBe(true);
    expect(out[0]).toBeCloseTo(10 * INNER_ANCHOR_RADIUS_RATIO);
  });
});
