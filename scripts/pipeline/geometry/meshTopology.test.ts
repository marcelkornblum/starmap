import { describe, expect, it } from 'vitest';
import { createPeanutScalarField } from './geometryTestHelpers';
import { extractMarchingCubesIsosurface } from './marchingCubes';
import { computeMeshSignedVolume, computeSmoothVertexNormals } from './meshTopology';

describe('meshTopology', () => {
  it('computes signed volume and restores outward normals for reversed winding', () => {
    const field = createPeanutScalarField();
    const raw = extractMarchingCubesIsosurface(field, 0.4);
    const rawVol = computeMeshSignedVolume(raw.positions, raw.indices);
    expect(rawVol).toBeGreaterThan(1.0);

    const reversedIndices = new Uint32Array(raw.indices.length);
    for (let i = 0; i < raw.indices.length; i += 3) {
      reversedIndices[i] = raw.indices[i]!;
      reversedIndices[i + 1] = raw.indices[i + 2]!;
      reversedIndices[i + 2] = raw.indices[i + 1]!;
    }
    expect(computeMeshSignedVolume(raw.positions, reversedIndices)).toBeLessThan(0);

    const fixedNormals = computeSmoothVertexNormals(raw.positions, reversedIndices);
    let outwardDots = 0;
    for (let v = 0; v < raw.positions.length / 3; v++) {
      const dot =
        raw.positions[v * 3]! * fixedNormals[v * 3]! +
        raw.positions[v * 3 + 1]! * fixedNormals[v * 3 + 1]! +
        raw.positions[v * 3 + 2]! * fixedNormals[v * 3 + 2]!;
      if (dot > 0) outwardDots++;
    }
    expect(outwardDots / (raw.positions.length / 3)).toBeGreaterThan(0.95);
  });
});
