import { describe, expect, it } from 'vitest';
import {
  assertConsistentManifoldHalfEdges,
  assertValidUnitNormalsAndIndices,
  countBoundaryAndNonManifoldEdges,
  createPeanutScalarField,
} from './geometryTestHelpers';
import { extractMarchingCubesIsosurface } from './marchingCubes';
import { computeMeshSignedVolume } from './meshTopology';

describe('marchingCubes', () => {
  it('extracts watertight edge-welded isosurface and empty mesh below isoLevel', () => {
    const field = createPeanutScalarField();
    const raw = extractMarchingCubesIsosurface(field, 0.4);
    assertValidUnitNormalsAndIndices(raw.positions, raw.normals, raw.indices);

    const rawTris = raw.indices.length / 3;
    expect(rawTris).toBeGreaterThan(600);

    const rawTopo = countBoundaryAndNonManifoldEdges(raw.indices);
    expect(rawTopo.boundaryEdges).toBe(0);
    expect(rawTopo.nonManifoldEdges).toBe(0);
    expect(computeMeshSignedVolume(raw.positions, raw.indices)).toBeGreaterThan(1.0);

    const emptyIso = extractMarchingCubesIsosurface(field, 99.0);
    expect(emptyIso.positions.length).toBe(0);
    expect(emptyIso.indices.length).toBe(0);
    expect(emptyIso.normals.length).toBe(0);
  });

  it('produces consistent opposing directed half-edges across every edge of a sphere isosurface', () => {
    const sphereSize = 18;
    const sphereValues = new Float32Array(sphereSize * sphereSize * sphereSize);
    const sphereBounds = { xMin: -2, xMax: 2, yMin: -2, yMax: 2, zMin: -2, zMax: 2 };
    for (let iz = 0; iz < sphereSize; iz++) {
      const z = sphereBounds.zMin + (iz / (sphereSize - 1)) * 4;
      for (let iy = 0; iy < sphereSize; iy++) {
        const y = sphereBounds.yMin + (iy / (sphereSize - 1)) * 4;
        for (let ix = 0; ix < sphereSize; ix++) {
          const x = sphereBounds.xMin + (ix / (sphereSize - 1)) * 4;
          sphereValues[ix + sphereSize * (iy + sphereSize * iz)] = Math.exp(
            -(x * x + y * y + z * z) / 0.8,
          );
        }
      }
    }
    const mcSphere = extractMarchingCubesIsosurface(
      { nx: sphereSize, ny: sphereSize, nz: sphereSize, values: sphereValues, bounds: sphereBounds },
      0.45,
    );
    assertConsistentManifoldHalfEdges(mcSphere.indices);
  });
});
