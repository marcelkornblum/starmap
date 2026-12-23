/** Indexed 3D triangle mesh with unit outward vertex normals. */
export interface IndexedTriangleMesh {
  readonly positions: Float32Array;
  readonly normals: Float32Array;
  readonly indices: Uint32Array;
}

/** 3D point in Heliocentric Galactic J2000 parsec coordinates. */
export interface GalacticPoint3DPc {
  readonly xPc: number;
  readonly yPc: number;
  readonly zPc: number;
}

export function validateMeshBuffers(positions: Float32Array, indices: Uint32Array): number {
  if (positions.length % 3 !== 0) {
    throw new Error(`Invalid mesh positions buffer length ${positions.length}: must be divisible by 3`);
  }
  if (indices.length % 3 !== 0) {
    throw new Error(`Invalid mesh indices buffer length ${indices.length}: must be divisible by 3`);
  }
  const vertexCount = positions.length / 3;
  for (let i = 0; i < positions.length; i++) {
    const val = positions[i] ?? NaN;
    if (!Number.isFinite(val)) {
      throw new Error(`Non-finite vertex coordinate at offset ${i}`);
    }
  }
  for (let i = 0; i < indices.length; i++) {
    const idx = indices[i] ?? vertexCount;
    if (idx >= vertexCount) {
      throw new Error(`Mesh index ${idx} out of bounds for vertexCount=${vertexCount}`);
    }
  }
  return vertexCount;
}

export function computeVertexCentroid(positions: Float32Array): [number, number, number] {
  const vertexCount = Math.floor(positions.length / 3);
  if (vertexCount === 0) return [0, 0, 0];
  let sx = 0;
  let sy = 0;
  let sz = 0;
  for (let v = 0; v < vertexCount; v++) {
    sx += positions[v * 3] ?? 0;
    sy += positions[v * 3 + 1] ?? 0;
    sz += positions[v * 3 + 2] ?? 0;
  }
  return [sx / vertexCount, sy / vertexCount, sz / vertexCount];
}

export function undirectedEdgeKey(u: number, v: number, vertexCount: number): number {
  return u < v ? u * vertexCount + v : v * vertexCount + u;
}

/**
 * Computes the signed volume of an indexed triangle mesh relative to an interior
 * reference point (defaulting to the vertex centroid). Positive values indicate outward
 * counter-clockwise winding.
 */
export function computeMeshSignedVolume(
  positions: Float32Array,
  indices: Uint32Array,
  interiorPoint?: readonly [number, number, number],
): number {
  validateMeshBuffers(positions, indices);
  if (indices.length === 0) return 0;
  const ref = interiorPoint ?? computeVertexCentroid(positions);
  const rx = ref[0];
  const ry = ref[1];
  const rz = ref[2];

  let sum6 = 0;
  for (let i = 0; i < indices.length; i += 3) {
    const ia = (indices[i] ?? 0) * 3;
    const ib = (indices[i + 1] ?? 0) * 3;
    const ic = (indices[i + 2] ?? 0) * 3;

    const ax = (positions[ia] ?? 0) - rx;
    const ay = (positions[ia + 1] ?? 0) - ry;
    const az = (positions[ia + 2] ?? 0) - rz;
    const bx = (positions[ib] ?? 0) - rx;
    const by = (positions[ib + 1] ?? 0) - ry;
    const bz = (positions[ib + 2] ?? 0) - rz;
    const cx = (positions[ic] ?? 0) - rx;
    const cy = (positions[ic + 1] ?? 0) - ry;
    const cz = (positions[ic + 2] ?? 0) - rz;

    const crossX = ay * bz - az * by;
    const crossY = az * bx - ax * bz;
    const crossZ = ax * by - ay * bx;
    sum6 += crossX * cx + crossY * cy + crossZ * cz;
  }
  return sum6 / 6;
}

/**
 * Ensures triangle winding is counter-clockwise outward relative to the mesh centroid or
 * supplied interior reference point, returning an oriented Uint32Array index buffer.
 */
export function orientMeshOutward(
  positions: Float32Array,
  indices: Uint32Array,
  interiorPoint?: readonly [number, number, number],
): Uint32Array {
  const signedVol = computeMeshSignedVolume(positions, indices, interiorPoint);
  const oriented = new Uint32Array(indices);
  if (signedVol < 0) {
    for (let i = 0; i < oriented.length; i += 3) {
      const b = oriented[i + 1] ?? 0;
      const c = oriented[i + 2] ?? 0;
      oriented[i + 1] = c;
      oriented[i + 2] = b;
    }
  }
  return oriented;
}

/**
 * Computes area-weighted smooth unit vertex normals oriented outward relative to the
 * mesh centroid or supplied interior reference point.
 */
export function computeSmoothVertexNormals(
  positions: Float32Array,
  indices: Uint32Array,
  interiorPoint?: readonly [number, number, number],
): Float32Array {
  const vertexCount = validateMeshBuffers(positions, indices);
  const normals = new Float32Array(vertexCount * 3);
  if (vertexCount === 0) return normals;

  const ref = interiorPoint ?? computeVertexCentroid(positions);
  const sign = computeMeshSignedVolume(positions, indices, ref) < 0 ? -1 : 1;
  const accum = new Float64Array(vertexCount * 3);

  for (let i = 0; i < indices.length; i += 3) {
    const a = indices[i] ?? 0;
    const b = indices[i + 1] ?? 0;
    const c = indices[i + 2] ?? 0;
    const ia = a * 3;
    const ib = b * 3;
    const ic = c * 3;

    const ax = positions[ia] ?? 0;
    const ay = positions[ia + 1] ?? 0;
    const az = positions[ia + 2] ?? 0;
    const e1x = (positions[ib] ?? 0) - ax;
    const e1y = (positions[ib + 1] ?? 0) - ay;
    const e1z = (positions[ib + 2] ?? 0) - az;
    const e2x = (positions[ic] ?? 0) - ax;
    const e2y = (positions[ic + 1] ?? 0) - ay;
    const e2z = (positions[ic + 2] ?? 0) - az;

    // Cross product magnitude equals 2 * triangle area, providing area weighting directly
    const nx = (e1y * e2z - e1z * e2y) * sign;
    const ny = (e1z * e2x - e1x * e2z) * sign;
    const nz = (e1x * e2y - e1y * e2x) * sign;

    accum[ia] = (accum[ia] ?? 0) + nx;
    accum[ia + 1] = (accum[ia + 1] ?? 0) + ny;
    accum[ia + 2] = (accum[ia + 2] ?? 0) + nz;
    accum[ib] = (accum[ib] ?? 0) + nx;
    accum[ib + 1] = (accum[ib + 1] ?? 0) + ny;
    accum[ib + 2] = (accum[ib + 2] ?? 0) + nz;
    accum[ic] = (accum[ic] ?? 0) + nx;
    accum[ic + 1] = (accum[ic + 1] ?? 0) + ny;
    accum[ic + 2] = (accum[ic + 2] ?? 0) + nz;
  }

  for (let v = 0; v < vertexCount; v++) {
    const off = v * 3;
    let nx = accum[off] ?? 0;
    let ny = accum[off + 1] ?? 0;
    let nz = accum[off + 2] ?? 0;
    let len = Math.hypot(nx, ny, nz);

    if (len <= 1e-12) {
      nx = (positions[off] ?? 0) - ref[0];
      ny = (positions[off + 1] ?? 0) - ref[1];
      nz = (positions[off + 2] ?? 0) - ref[2];
      len = Math.hypot(nx, ny, nz);
    }
    if (len <= 1e-12) {
      normals[off] = 0;
      normals[off + 1] = 0;
      normals[off + 2] = 1;
    } else {
      normals[off] = nx / len;
      normals[off + 1] = ny / len;
      normals[off + 2] = nz / len;
    }
  }
  return normals;
}
