import {
  computeSmoothVertexNormals,
  orientMeshOutward,
  undirectedEdgeKey,
  validateMeshBuffers,
  type IndexedTriangleMesh,
} from './meshTopology';

export const DEFAULT_TAUBIN_ITERATIONS = 8;
export const DEFAULT_TAUBIN_LAMBDA = 0.5;
export const DEFAULT_TAUBIN_MU = -0.53;

/** Configuration options for volume-preserving Taubin lambda|mu smoothing. */
export interface TaubinSmoothOptions {
  readonly iterations?: number;
  readonly lambda?: number;
  readonly mu?: number;
  readonly interiorPoint?: readonly [number, number, number];
  readonly preserveBoundary?: boolean;
}

/**
 * Applies two-step volume-preserving Taubin lambda|mu Laplacian smoothing across vertex
 * 1-ring neighbourhoods, preserves open boundary rim curves, ensures outward winding, and
 * recomputes area-weighted unit vertex normals.
 */
export function taubinSmoothMesh(
  positions: Float32Array,
  indices: Uint32Array,
  options?: TaubinSmoothOptions,
): IndexedTriangleMesh {
  const vertexCount = validateMeshBuffers(positions, indices);
  const orientedIndices = orientMeshOutward(positions, indices, options?.interiorPoint);
  if (vertexCount === 0 || orientedIndices.length === 0) {
    return {
      positions: new Float32Array(positions),
      normals: computeSmoothVertexNormals(positions, orientedIndices, options?.interiorPoint),
      indices: orientedIndices,
    };
  }

  const iterations = Math.max(0, Math.floor(options?.iterations ?? DEFAULT_TAUBIN_ITERATIONS));
  const lambda = options?.lambda ?? DEFAULT_TAUBIN_LAMBDA;
  const mu = options?.mu ?? DEFAULT_TAUBIN_MU;
  const preserveBoundary = options?.preserveBoundary ?? false;

  const edgeCounts = new Map<number, number>();
  const allNeighbors: Array<Set<number>> = Array.from({ length: vertexCount }, () => new Set<number>());

  for (let i = 0; i < orientedIndices.length; i += 3) {
    const a = orientedIndices[i] ?? 0;
    const b = orientedIndices[i + 1] ?? 0;
    const c = orientedIndices[i + 2] ?? 0;
    const edges: readonly (readonly [number, number])[] = [
      [a, b],
      [b, c],
      [c, a],
    ];
    for (const [u, v] of edges) {
      if (u === v) continue;
      allNeighbors[u]?.add(v);
      allNeighbors[v]?.add(u);
      const key = undirectedEdgeKey(u, v, vertexCount);
      edgeCounts.set(key, (edgeCounts.get(key) ?? 0) + 1);
    }
  }

  const isBoundary = new Uint8Array(vertexCount);
  const boundaryNeighbors: Array<number[]> = Array.from({ length: vertexCount }, () => []);
  for (const [key, count] of edgeCounts.entries()) {
    if (count === 1) {
      const u = Math.floor(key / vertexCount);
      const v = key - u * vertexCount;
      isBoundary[u] = 1;
      isBoundary[v] = 1;
      boundaryNeighbors[u]?.push(v);
      boundaryNeighbors[v]?.push(u);
    }
  }

  const smoothingAdjacency: Array<readonly number[]> = new Array(vertexCount);
  for (let v = 0; v < vertexCount; v++) {
    if (isBoundary[v] === 1) {
      if (preserveBoundary) {
        smoothingAdjacency[v] = [];
      } else {
        const bList = boundaryNeighbors[v] ?? [];
        smoothingAdjacency[v] = bList.length >= 2 ? bList : Array.from(allNeighbors[v] ?? []);
      }
    } else {
      smoothingAdjacency[v] = Array.from(allNeighbors[v] ?? []);
    }
  }

  const work = new Float64Array(positions.length);
  for (let i = 0; i < positions.length; i++) {
    work[i] = positions[i] ?? 0;
  }
  const next = new Float64Array(positions.length);

  const stepLaplacian = (factor: number): void => {
    if (factor === 0) return;
    for (let v = 0; v < vertexCount; v++) {
      const off = v * 3;
      const vx = work[off] ?? 0;
      const vy = work[off + 1] ?? 0;
      const vz = work[off + 2] ?? 0;
      const neigh = smoothingAdjacency[v] ?? [];
      if (neigh.length === 0) {
        next[off] = vx;
        next[off + 1] = vy;
        next[off + 2] = vz;
        continue;
      }
      let sx = 0;
      let sy = 0;
      let sz = 0;
      for (const n of neigh) {
        const noff = n * 3;
        sx += (work[noff] ?? 0) - vx;
        sy += (work[noff + 1] ?? 0) - vy;
        sz += (work[noff + 2] ?? 0) - vz;
      }
      const inv = factor / neigh.length;
      next[off] = vx + sx * inv;
      next[off + 1] = vy + sy * inv;
      next[off + 2] = vz + sz * inv;
    }
    work.set(next);
  };

  for (let it = 0; it < iterations; it++) {
    stepLaplacian(lambda);
    stepLaplacian(mu);
  }

  const smoothedPositions = new Float32Array(work);
  const finalIndices = orientMeshOutward(smoothedPositions, orientedIndices, options?.interiorPoint);
  const normals = computeSmoothVertexNormals(smoothedPositions, finalIndices, options?.interiorPoint);
  return { positions: smoothedPositions, normals, indices: finalIndices };
}
