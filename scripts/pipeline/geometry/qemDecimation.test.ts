import { describe, expect, it } from 'vitest';
import {
  assertValidUnitNormalsAndIndices,
  countBoundaryAndNonManifoldEdges,
  createPeanutScalarField,
} from './geometryTestHelpers';
import { extractMarchingCubesIsosurface } from './marchingCubes';
import { computeMeshSignedVolume } from './meshTopology';
import { decimateTriangleMesh } from './qemDecimation';
import { taubinSmoothMesh } from './taubinSmoothing';

describe('qemDecimation', () => {
  it('decimates watertight meshes toward targetTriangles cleanly and compacts without modifying smaller meshes', () => {
    const field = createPeanutScalarField();
    const raw = extractMarchingCubesIsosurface(field, 0.4);
    const taubin = taubinSmoothMesh(raw.positions, raw.indices, { iterations: 12 });

    const targetTriangles = 320;
    const decimated = decimateTriangleMesh(taubin.positions, taubin.indices, targetTriangles);
    assertValidUnitNormalsAndIndices(decimated.positions, decimated.normals, decimated.indices);
    const decimatedTris = decimated.indices.length / 3;
    expect(decimatedTris).toBeLessThanOrEqual(targetTriangles);
    expect(decimatedTris).toBeGreaterThanOrEqual(targetTriangles * 0.8);
    expect(decimated.positions.length).toBeLessThan(taubin.positions.length);

    const decTopo = countBoundaryAndNonManifoldEdges(decimated.indices);
    expect(decTopo.boundaryEdges).toBe(0);
    expect(decTopo.nonManifoldEdges).toBe(0);
    expect(computeMeshSignedVolume(decimated.positions, decimated.indices)).toBeGreaterThan(0);

    // No-op compaction when targetTriangles >= active triangle count
    const compacted = decimateTriangleMesh(
      decimated.positions,
      decimated.indices,
      decimatedTris + 100,
    );
    expect(compacted.indices.length).toBe(decimated.indices.length);
  });

  it('rejects invalid targetTriangles loudly', () => {
    expect(() =>
      decimateTriangleMesh(
        new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]),
        new Uint32Array([0, 1, 2]),
        0,
      ),
    ).toThrow();
  });
});
