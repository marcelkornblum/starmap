import { describe, expect, it } from 'vitest';
import {
  assertValidUnitNormalsAndIndices,
  createPeanutScalarField,
} from './geometryTestHelpers';
import { extractMarchingCubesIsosurface } from './marchingCubes';
import { computeMeshSignedVolume } from './meshTopology';
import { taubinSmoothMesh } from './taubinSmoothing';

describe('taubinSmoothing', () => {
  it('preserves volume far better than naive Laplacian smoothing and restores outward orientation', () => {
    const field = createPeanutScalarField();
    const raw = extractMarchingCubesIsosurface(field, 0.4);
    const rawVol = computeMeshSignedVolume(raw.positions, raw.indices);

    const reversedIndices = new Uint32Array(raw.indices.length);
    for (let i = 0; i < raw.indices.length; i += 3) {
      reversedIndices[i] = raw.indices[i]!;
      reversedIndices[i + 1] = raw.indices[i + 2]!;
      reversedIndices[i + 2] = raw.indices[i + 1]!;
    }

    const taubin = taubinSmoothMesh(raw.positions, reversedIndices, { iterations: 12 });
    const naiveLaplacian = taubinSmoothMesh(raw.positions, reversedIndices, {
      iterations: 12,
      lambda: 0.5,
      mu: 0,
    });
    assertValidUnitNormalsAndIndices(taubin.positions, taubin.normals, taubin.indices);

    const taubinVol = computeMeshSignedVolume(taubin.positions, taubin.indices);
    const naiveVol = computeMeshSignedVolume(naiveLaplacian.positions, naiveLaplacian.indices);
    expect(taubinVol).toBeGreaterThan(0);
    expect(Math.abs(taubinVol - rawVol) / rawVol).toBeLessThan(0.08);
    expect(naiveVol).toBeLessThan(taubinVol * 0.85);
  });
});
