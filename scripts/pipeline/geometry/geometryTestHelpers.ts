import { expect } from 'vitest';
import type { ScalarField3D } from './marchingCubes';

export function countBoundaryAndNonManifoldEdges(indices: Uint32Array): {
  edgeCount: number;
  boundaryEdges: number;
  nonManifoldEdges: number;
} {
  const counts = new Map<string, number>();
  for (let i = 0; i < indices.length; i += 3) {
    const tri = [indices[i]!, indices[i + 1]!, indices[i + 2]!] as const;
    for (let e = 0; e < 3; e++) {
      const u = tri[e]!;
      const v = tri[(e + 1) % 3]!;
      const key = u < v ? `${u}:${v}` : `${v}:${u}`;
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
  }
  let boundaryEdges = 0;
  let nonManifoldEdges = 0;
  for (const c of counts.values()) {
    if (c === 1) boundaryEdges++;
    else if (c !== 2) nonManifoldEdges++;
  }
  return { edgeCount: counts.size, boundaryEdges, nonManifoldEdges };
}

export function assertConsistentManifoldHalfEdges(indices: Uint32Array): void {
  const directedCounts = new Map<string, number>();
  const undirectedCounts = new Map<string, number>();
  for (let i = 0; i < indices.length; i += 3) {
    const tri = [indices[i]!, indices[i + 1]!, indices[i + 2]!] as const;
    for (let e = 0; e < 3; e++) {
      const u = tri[e]!;
      const v = tri[(e + 1) % 3]!;
      const dKey = `${u}->${v}`;
      const uKey = u < v ? `${u}:${v}` : `${v}:${u}`;
      directedCounts.set(dKey, (directedCounts.get(dKey) ?? 0) + 1);
      undirectedCounts.set(uKey, (undirectedCounts.get(uKey) ?? 0) + 1);
    }
  }
  expect(undirectedCounts.size).toBeGreaterThan(0);
  for (const [uKey, count] of undirectedCounts.entries()) {
    expect(count, `Edge ${uKey} should be shared by exactly 2 triangles`).toBe(2);
    const [uStr, vStr] = uKey.split(':');
    const fwd = `${uStr}->${vStr}`;
    const rev = `${vStr}->${uStr}`;
    expect(directedCounts.get(fwd), `Missing forward half-edge ${fwd}`).toBe(1);
    expect(directedCounts.get(rev), `Missing reverse half-edge ${rev}`).toBe(1);
  }
}

export function assertValidUnitNormalsAndIndices(
  positions: Float32Array,
  normals: Float32Array,
  indices: Uint32Array,
): void {
  expect(positions.length % 3).toBe(0);
  expect(normals.length).toBe(positions.length);
  expect(indices.length % 3).toBe(0);
  const vertexCount = positions.length / 3;
  expect(vertexCount).toBeGreaterThan(0);

  for (let i = 0; i < positions.length; i++) {
    expect(Number.isFinite(positions[i]!)).toBe(true);
    expect(Number.isFinite(normals[i]!)).toBe(true);
  }
  for (let v = 0; v < vertexCount; v++) {
    const nx = normals[v * 3]!;
    const ny = normals[v * 3 + 1]!;
    const nz = normals[v * 3 + 2]!;
    expect(Math.hypot(nx, ny, nz)).toBeCloseTo(1, 4);
  }
  for (let i = 0; i < indices.length; i += 3) {
    const a = indices[i]!;
    const b = indices[i + 1]!;
    const c = indices[i + 2]!;
    expect(a).toBeLessThan(vertexCount);
    expect(b).toBeLessThan(vertexCount);
    expect(c).toBeLessThan(vertexCount);
    expect(a).not.toBe(b);
    expect(b).not.toBe(c);
    expect(c).not.toBe(a);
  }
}

export function rotateVectorByQuaternion(
  q: readonly [number, number, number, number],
  v: readonly [number, number, number],
): [number, number, number] {
  const [qx, qy, qz, qw] = q;
  const [vx, vy, vz] = v;
  const tx = 2 * (qy * vz - qz * vy);
  const ty = 2 * (qz * vx - qx * vz);
  const tz = 2 * (qx * vy - qy * vx);
  return [
    vx + qw * tx + (qy * tz - qz * ty),
    vy + qw * ty + (qz * tx - qx * tz),
    vz + qw * tz + (qx * ty - qy * tx),
  ];
}

export function createPeanutScalarField(nx = 26, ny = 22, nz = 22): ScalarField3D {
  const values = new Float32Array(nx * ny * nz);
  const bounds = { xMin: -2.6, xMax: 2.6, yMin: -2.2, yMax: 2.2, zMin: -2.2, zMax: 2.2 };
  for (let iz = 0; iz < nz; iz++) {
    const z = bounds.zMin + (iz / (nz - 1)) * (bounds.zMax - bounds.zMin);
    for (let iy = 0; iy < ny; iy++) {
      const y = bounds.yMin + (iy / (ny - 1)) * (bounds.yMax - bounds.yMin);
      for (let ix = 0; ix < nx; ix++) {
        const x = bounds.xMin + (ix / (nx - 1)) * (bounds.xMax - bounds.xMin);
        const rA2 = (x + 0.7) * (x + 0.7) + y * y + z * z;
        const rB2 = (x - 0.7) * (x - 0.7) + y * y + z * z;
        const density = Math.exp(-rA2 / 0.75) + Math.exp(-rB2 / 0.75);
        values[ix + nx * (iy + ny * iz)] = density;
      }
    }
  }
  return { nx, ny, nz, values, bounds };
}
