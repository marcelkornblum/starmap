import {
  computeSmoothVertexNormals,
  orientMeshOutward,
  undirectedEdgeKey,
  validateMeshBuffers,
  type IndexedTriangleMesh,
} from './meshTopology';

/** Configuration options for quadric edge-collapse mesh decimation. */
export interface DecimateMeshOptions {
  readonly interiorPoint?: readonly [number, number, number];
  readonly preserveBoundary?: boolean;
}

interface EdgeCollapseCandidate {
  readonly cost: number;
  readonly u: number;
  readonly v: number;
  readonly verU: number;
  readonly verV: number;
  readonly px: number;
  readonly py: number;
  readonly pz: number;
}

class MinCollapseHeap {
  private readonly items: EdgeCollapseCandidate[] = [];

  public get size(): number {
    return this.items.length;
  }

  public push(item: EdgeCollapseCandidate): void {
    this.items.push(item);
    let idx = this.items.length - 1;
    while (idx > 0) {
      const parent = (idx - 1) >> 1;
      const parentItem = this.items[parent];
      if (!parentItem || parentItem.cost <= item.cost) break;
      this.items[idx] = parentItem;
      this.items[parent] = item;
      idx = parent;
    }
  }

  public pop(): EdgeCollapseCandidate | undefined {
    const first = this.items[0];
    if (!first) return undefined;
    const last = this.items.pop();
    if (this.items.length > 0 && last) {
      this.items[0] = last;
      let idx = 0;
      const len = this.items.length;
      while (true) {
        const left = idx * 2 + 1;
        const right = left + 1;
        let smallest = idx;
        const leftItem = this.items[left];
        const rightItem = this.items[right];
        const smallestItem = this.items[smallest];
        if (left < len && leftItem && smallestItem && leftItem.cost < smallestItem.cost) {
          smallest = left;
        }
        const currSmallest = this.items[smallest];
        if (right < len && rightItem && currSmallest && rightItem.cost < currSmallest.cost) {
          smallest = right;
        }
        if (smallest === idx) break;
        const tmp = this.items[idx];
        const swapTarget = this.items[smallest];
        if (!tmp || !swapTarget) break;
        this.items[idx] = swapTarget;
        this.items[smallest] = tmp;
        idx = smallest;
      }
    }
    return first;
  }
}

function addPlaneQuadric(
  quadrics: Float64Array,
  vertexIndex: number,
  a: number,
  b: number,
  c: number,
  d: number,
  weight: number,
): void {
  const qOff = vertexIndex * 10;
  quadrics[qOff] = (quadrics[qOff] ?? 0) + weight * a * a;
  quadrics[qOff + 1] = (quadrics[qOff + 1] ?? 0) + weight * a * b;
  quadrics[qOff + 2] = (quadrics[qOff + 2] ?? 0) + weight * a * c;
  quadrics[qOff + 3] = (quadrics[qOff + 3] ?? 0) + weight * a * d;
  quadrics[qOff + 4] = (quadrics[qOff + 4] ?? 0) + weight * b * b;
  quadrics[qOff + 5] = (quadrics[qOff + 5] ?? 0) + weight * b * c;
  quadrics[qOff + 6] = (quadrics[qOff + 6] ?? 0) + weight * b * d;
  quadrics[qOff + 7] = (quadrics[qOff + 7] ?? 0) + weight * c * c;
  quadrics[qOff + 8] = (quadrics[qOff + 8] ?? 0) + weight * c * d;
  quadrics[qOff + 9] = (quadrics[qOff + 9] ?? 0) + weight * d * d;
}

function evaluateQuadric(q: readonly number[], x: number, y: number, z: number): number {
  const q00 = q[0] ?? 0;
  const q01 = q[1] ?? 0;
  const q02 = q[2] ?? 0;
  const q03 = q[3] ?? 0;
  const q11 = q[4] ?? 0;
  const q12 = q[5] ?? 0;
  const q13 = q[6] ?? 0;
  const q22 = q[7] ?? 0;
  const q23 = q[8] ?? 0;
  const q33 = q[9] ?? 0;
  return (
    q00 * x * x +
    2 * q01 * x * y +
    2 * q02 * x * z +
    2 * q03 * x +
    q11 * y * y +
    2 * q12 * y * z +
    2 * q13 * y +
    q22 * z * z +
    2 * q23 * z +
    q33
  );
}

function compactIndexedMesh(
  positions: Float64Array,
  triVerts: Uint32Array,
  deadTris: Uint8Array,
  triCount: number,
  interiorPoint?: readonly [number, number, number],
): IndexedTriangleMesh {
  const origVertexCount = Math.floor(positions.length / 3);
  const remap = new Int32Array(origVertexCount).fill(-1);
  const outIndicesList: number[] = [];
  const outPositionsList: number[] = [];

  for (let t = 0; t < triCount; t++) {
    if (deadTris[t] === 1) continue;
    const base = t * 3;
    const a = triVerts[base] ?? 0;
    const b = triVerts[base + 1] ?? 0;
    const c = triVerts[base + 2] ?? 0;
    if (a === b || b === c || c === a) continue;

    const ax = positions[a * 3] ?? 0;
    const ay = positions[a * 3 + 1] ?? 0;
    const az = positions[a * 3 + 2] ?? 0;
    const bx = positions[b * 3] ?? 0;
    const by = positions[b * 3 + 1] ?? 0;
    const bz = positions[b * 3 + 2] ?? 0;
    const cx = positions[c * 3] ?? 0;
    const cy = positions[c * 3 + 1] ?? 0;
    const cz = positions[c * 3 + 2] ?? 0;

    const crossX = (by - ay) * (cz - az) - (bz - az) * (cy - ay);
    const crossY = (bz - az) * (cx - ax) - (bx - ax) * (cz - az);
    const crossZ = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
    if (crossX * crossX + crossY * crossY + crossZ * crossZ <= 1e-24) continue;

    const triTuple = [a, b, c];
    for (const origIdx of triTuple) {
      let mapped = remap[origIdx] ?? -1;
      if (mapped === -1) {
        mapped = outPositionsList.length / 3;
        remap[origIdx] = mapped;
        outPositionsList.push(
          positions[origIdx * 3] ?? 0,
          positions[origIdx * 3 + 1] ?? 0,
          positions[origIdx * 3 + 2] ?? 0,
        );
      }
      outIndicesList.push(mapped);
    }
  }

  const outPositions = new Float32Array(outPositionsList);
  const orientedIndices = orientMeshOutward(outPositions, new Uint32Array(outIndicesList), interiorPoint);
  const normals = computeSmoothVertexNormals(outPositions, orientedIndices, interiorPoint);
  return { positions: outPositions, normals, indices: orientedIndices };
}

/**
 * Decimates an indexed triangle mesh toward targetTriangles using Garland-Heckbert
 * quadric error metrics (QEM) with manifold link-condition, boundary-wall, and
 * triangle-inversion guards, compacting unused vertices at completion.
 */
export function decimateTriangleMesh(
  positions: Float32Array,
  indices: Uint32Array,
  targetTriangles: number,
  options?: DecimateMeshOptions,
): IndexedTriangleMesh {
  if (!Number.isFinite(targetTriangles) || targetTriangles < 1) {
    throw new Error(`Invalid decimation targetTriangles: ${targetTriangles}`);
  }
  const vertexCount = validateMeshBuffers(positions, indices);
  const workPos = new Float64Array(positions.length);
  for (let i = 0; i < positions.length; i++) {
    workPos[i] = positions[i] ?? 0;
  }

  const initialTriCount = indices.length / 3;
  const triVerts = new Uint32Array(indices);
  const deadTris = new Uint8Array(initialTriCount);
  let activeTriangles = 0;

  const vertTris: Array<Set<number>> = Array.from({ length: vertexCount }, () => new Set<number>());
  const edgeTriCount = new Map<number, number>();
  const quadrics = new Float64Array(vertexCount * 10);

  for (let t = 0; t < initialTriCount; t++) {
    const base = t * 3;
    const a = triVerts[base] ?? 0;
    const b = triVerts[base + 1] ?? 0;
    const c = triVerts[base + 2] ?? 0;
    if (a === b || b === c || c === a) {
      deadTris[t] = 1;
      continue;
    }

    const ax = workPos[a * 3] ?? 0;
    const ay = workPos[a * 3 + 1] ?? 0;
    const az = workPos[a * 3 + 2] ?? 0;
    const e1x = (workPos[b * 3] ?? 0) - ax;
    const e1y = (workPos[b * 3 + 1] ?? 0) - ay;
    const e1z = (workPos[b * 3 + 2] ?? 0) - az;
    const e2x = (workPos[c * 3] ?? 0) - ax;
    const e2y = (workPos[c * 3 + 1] ?? 0) - ay;
    const e2z = (workPos[c * 3 + 2] ?? 0) - az;

    const crossX = e1y * e2z - e1z * e2y;
    const crossY = e1z * e2x - e1x * e2z;
    const crossZ = e1x * e2y - e1y * e2x;
    const norm = Math.hypot(crossX, crossY, crossZ);
    if (norm <= 1e-12) {
      deadTris[t] = 1;
      continue;
    }

    activeTriangles++;
    vertTris[a]?.add(t);
    vertTris[b]?.add(t);
    vertTris[c]?.add(t);

    const kAB = undirectedEdgeKey(a, b, vertexCount);
    const kBC = undirectedEdgeKey(b, c, vertexCount);
    const kCA = undirectedEdgeKey(c, a, vertexCount);
    edgeTriCount.set(kAB, (edgeTriCount.get(kAB) ?? 0) + 1);
    edgeTriCount.set(kBC, (edgeTriCount.get(kBC) ?? 0) + 1);
    edgeTriCount.set(kCA, (edgeTriCount.get(kCA) ?? 0) + 1);

    const nx = crossX / norm;
    const ny = crossY / norm;
    const nz = crossZ / norm;
    const d = -(nx * ax + ny * ay + nz * az);
    const weight = 0.5 * norm;
    addPlaneQuadric(quadrics, a, nx, ny, nz, d, weight);
    addPlaneQuadric(quadrics, b, nx, ny, nz, d, weight);
    addPlaneQuadric(quadrics, c, nx, ny, nz, d, weight);
  }

  if (activeTriangles <= targetTriangles) {
    return compactIndexedMesh(workPos, triVerts, deadTris, initialTriCount, options?.interiorPoint);
  }

  const preserveBoundary = options?.preserveBoundary ?? true;
  const isBoundary = new Uint8Array(vertexCount);
  const boundaryEdges = new Set<number>();

  for (let t = 0; t < initialTriCount; t++) {
    if (deadTris[t] === 1) continue;
    const base = t * 3;
    const a = triVerts[base] ?? 0;
    const b = triVerts[base + 1] ?? 0;
    const c = triVerts[base + 2] ?? 0;
    const ax = workPos[a * 3] ?? 0;
    const ay = workPos[a * 3 + 1] ?? 0;
    const az = workPos[a * 3 + 2] ?? 0;
    const e1x = (workPos[b * 3] ?? 0) - ax;
    const e1y = (workPos[b * 3 + 1] ?? 0) - ay;
    const e1z = (workPos[b * 3 + 2] ?? 0) - az;
    const e2x = (workPos[c * 3] ?? 0) - ax;
    const e2y = (workPos[c * 3 + 1] ?? 0) - ay;
    const e2z = (workPos[c * 3 + 2] ?? 0) - az;
    const fnx = e1y * e2z - e1z * e2y;
    const fny = e1z * e2x - e1x * e2z;
    const fnz = e1x * e2y - e1y * e2x;

    const pairs: readonly (readonly [number, number])[] = [
      [a, b],
      [b, c],
      [c, a],
    ];
    for (const [u, v] of pairs) {
      const key = undirectedEdgeKey(u, v, vertexCount);
      if (edgeTriCount.get(key) === 1) {
        isBoundary[u] = 1;
        isBoundary[v] = 1;
        boundaryEdges.add(key);

        const ex = (workPos[v * 3] ?? 0) - (workPos[u * 3] ?? 0);
        const ey = (workPos[v * 3 + 1] ?? 0) - (workPos[u * 3 + 1] ?? 0);
        const ez = (workPos[v * 3 + 2] ?? 0) - (workPos[u * 3 + 2] ?? 0);
        const wallX = ey * fnz - ez * fny;
        const wallY = ez * fnx - ex * fnz;
        const wallZ = ex * fny - ey * fnx;
        const wallLen = Math.hypot(wallX, wallY, wallZ);
        const edgeLen = Math.hypot(ex, ey, ez);
        if (wallLen > 1e-12) {
          const bnx = wallX / wallLen;
          const bny = wallY / wallLen;
          const bnz = wallZ / wallLen;
          const bd = -(bnx * (workPos[u * 3] ?? 0) + bny * (workPos[u * 3 + 1] ?? 0) + bnz * (workPos[u * 3 + 2] ?? 0));
          const wallWeight = 100 * edgeLen * edgeLen;
          addPlaneQuadric(quadrics, u, bnx, bny, bnz, bd, wallWeight);
          addPlaneQuadric(quadrics, v, bnx, bny, bnz, bd, wallWeight);
        }
      }
    }
  }

  const deadVerts = new Uint8Array(vertexCount);
  const vertVers = new Uint32Array(vertexCount);
  const heap = new MinCollapseHeap();

  const buildCandidate = (uRaw: number, vRaw: number): EdgeCollapseCandidate | null => {
    const u = uRaw < vRaw ? uRaw : vRaw;
    const v = uRaw < vRaw ? vRaw : uRaw;
    if (deadVerts[u] === 1 || deadVerts[v] === 1 || u === v) return null;

    const uBnd = isBoundary[u] === 1;
    const vBnd = isBoundary[v] === 1;
    if (preserveBoundary && uBnd && vBnd && !boundaryEdges.has(undirectedEdgeKey(u, v, vertexCount))) {
      return null;
    }

    const qSum = new Array<number>(10);
    const qU = u * 10;
    const qV = v * 10;
    for (let k = 0; k < 10; k++) {
      qSum[k] = (quadrics[qU + k] ?? 0) + (quadrics[qV + k] ?? 0);
    }

    const ux = workPos[u * 3] ?? 0;
    const uy = workPos[u * 3 + 1] ?? 0;
    const uz = workPos[u * 3 + 2] ?? 0;
    const vx = workPos[v * 3] ?? 0;
    const vy = workPos[v * 3 + 1] ?? 0;
    const vz = workPos[v * 3 + 2] ?? 0;
    const mx = 0.5 * (ux + vx);
    const my = 0.5 * (uy + vy);
    const mz = 0.5 * (uz + vz);
    const edgeLen = Math.hypot(vx - ux, vy - uy, vz - uz);

    let bestX = mx;
    let bestY = my;
    let bestZ = mz;
    let bestErr = evaluateQuadric(qSum, mx, my, mz);

    if (preserveBoundary && uBnd !== vBnd) {
      if (uBnd) {
        bestX = ux;
        bestY = uy;
        bestZ = uz;
      } else {
        bestX = vx;
        bestY = vy;
        bestZ = vz;
      }
      bestErr = evaluateQuadric(qSum, bestX, bestY, bestZ);
    } else {
      const a00 = qSum[0] ?? 0;
      const a01 = qSum[1] ?? 0;
      const a02 = qSum[2] ?? 0;
      const b0 = -(qSum[3] ?? 0);
      const a11 = qSum[4] ?? 0;
      const a12 = qSum[5] ?? 0;
      const b1 = -(qSum[6] ?? 0);
      const a22 = qSum[7] ?? 0;
      const b2 = -(qSum[8] ?? 0);

      const c00 = a11 * a22 - a12 * a12;
      const c01 = a02 * a12 - a01 * a22;
      const c02 = a01 * a12 - a02 * a11;
      const det = a00 * c00 + a01 * c01 + a02 * c02;
      const trace = Math.abs(a00) + Math.abs(a11) + Math.abs(a22);

      let solved = false;
      if (Math.abs(det) > 1e-10 * (trace * trace * trace + 1e-24)) {
        const c11 = a00 * a22 - a02 * a02;
        const c12 = a01 * a02 - a00 * a12;
        const c22 = a00 * a11 - a01 * a01;
        const sx = (c00 * b0 + c01 * b1 + c02 * b2) / det;
        const sy = (c01 * b0 + c11 * b1 + c12 * b2) / det;
        const sz = (c02 * b0 + c12 * b1 + c22 * b2) / det;
        if (
          Number.isFinite(sx) &&
          Number.isFinite(sy) &&
          Number.isFinite(sz) &&
          Math.hypot(sx - mx, sy - my, sz - mz) <= Math.max(edgeLen * 2, 1e-6)
        ) {
          bestX = sx;
          bestY = sy;
          bestZ = sz;
          bestErr = evaluateQuadric(qSum, sx, sy, sz);
          solved = true;
        }
      }

      if (!solved) {
        const errU = evaluateQuadric(qSum, ux, uy, uz);
        const errV = evaluateQuadric(qSum, vx, vy, vz);
        if (errU < bestErr) {
          bestErr = errU;
          bestX = ux;
          bestY = uy;
          bestZ = uz;
        }
        if (errV < bestErr) {
          bestErr = errV;
          bestX = vx;
          bestY = vy;
          bestZ = vz;
        }
      }
    }

    const cost = Math.max(0, bestErr) + 1e-12 * edgeLen * edgeLen;
    return {
      cost,
      u,
      v,
      verU: vertVers[u] ?? 0,
      verV: vertVers[v] ?? 0,
      px: bestX,
      py: bestY,
      pz: bestZ,
    };
  };

  for (const key of edgeTriCount.keys()) {
    const u = Math.floor(key / vertexCount);
    const v = key - u * vertexCount;
    const cand = buildCandidate(u, v);
    if (cand) heap.push(cand);
  }

  const getNeighbors = (vertex: number): Set<number> => {
    const neighbors = new Set<number>();
    const tris = vertTris[vertex];
    if (!tris) return neighbors;
    for (const t of tris) {
      if (deadTris[t] === 1) continue;
      const base = t * 3;
      const a = triVerts[base] ?? 0;
      const b = triVerts[base + 1] ?? 0;
      const c = triVerts[base + 2] ?? 0;
      if (a !== vertex) neighbors.add(a);
      if (b !== vertex) neighbors.add(b);
      if (c !== vertex) neighbors.add(c);
    }
    return neighbors;
  };

  const wouldFlipOrPinch = (
    u: number,
    v: number,
    px: number,
    py: number,
    pz: number,
    sharedTris: number[],
  ): boolean => {
    const sharedSet = new Set<number>(sharedTris);
    const neighU = getNeighbors(u);
    const neighV = getNeighbors(v);
    let commonCount = 0;
    for (const n of neighU) {
      if (n !== v && neighV.has(n)) commonCount++;
    }
    if (commonCount !== sharedTris.length) {
      return true;
    }

    const checkTris = (tris: Set<number> | undefined, replacedVert: number): boolean => {
      if (!tris) return false;
      for (const t of tris) {
        if (deadTris[t] === 1 || sharedSet.has(t)) continue;
        const base = t * 3;
        const a = triVerts[base] ?? 0;
        const b = triVerts[base + 1] ?? 0;
        const c = triVerts[base + 2] ?? 0;

        const ax = workPos[a * 3] ?? 0;
        const ay = workPos[a * 3 + 1] ?? 0;
        const az = workPos[a * 3 + 2] ?? 0;
        const bx = workPos[b * 3] ?? 0;
        const by = workPos[b * 3 + 1] ?? 0;
        const bz = workPos[b * 3 + 2] ?? 0;
        const cx = workPos[c * 3] ?? 0;
        const cy = workPos[c * 3 + 1] ?? 0;
        const cz = workPos[c * 3 + 2] ?? 0;

        const ox = (by - ay) * (cz - az) - (bz - az) * (cy - ay);
        const oy = (bz - az) * (cx - ax) - (bx - ax) * (cz - az);
        const oz = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
        const oldLen = Math.hypot(ox, oy, oz);
        if (oldLen <= 1e-14) return true;

        const nax = a === replacedVert ? px : ax;
        const nay = a === replacedVert ? py : ay;
        const naz = a === replacedVert ? pz : az;
        const nbx = b === replacedVert ? px : bx;
        const nby = b === replacedVert ? py : by;
        const nbz = b === replacedVert ? pz : bz;
        const ncx = c === replacedVert ? px : cx;
        const ncy = c === replacedVert ? py : cy;
        const ncz = c === replacedVert ? pz : cz;

        const nx = (nby - nay) * (ncz - naz) - (nbz - naz) * (ncy - nay);
        const ny = (nbz - naz) * (ncx - nax) - (nbx - nax) * (ncz - naz);
        const nz = (nbx - nax) * (ncy - nay) - (nby - nay) * (ncx - nax);
        const newLen = Math.hypot(nx, ny, nz);
        if (newLen <= 1e-14 || newLen < 0.04 * oldLen) return true;

        const cosAngle = (ox * nx + oy * ny + oz * nz) / (oldLen * newLen);
        if (cosAngle < 0.25) return true;
      }
      return false;
    };

    return checkTris(vertTris[u], u) || checkTris(vertTris[v], v);
  };

  while (activeTriangles > targetTriangles && heap.size > 0) {
    const cand = heap.pop();
    if (!cand) break;
    const { u, v, verU, verV, px, py, pz } = cand;
    if (deadVerts[u] === 1 || deadVerts[v] === 1) continue;
    if (verU !== (vertVers[u] ?? 0) || verV !== (vertVers[v] ?? 0)) continue;

    const uTris = vertTris[u];
    const vTris = vertTris[v];
    if (!uTris || !vTris) continue;

    const sharedTris: number[] = [];
    for (const t of uTris) {
      if (deadTris[t] === 0 && vTris.has(t)) sharedTris.push(t);
    }
    if (sharedTris.length === 0 || sharedTris.length > 2) continue;
    if (activeTriangles - sharedTris.length < 4 && boundaryEdges.size === 0) continue;
    if (wouldFlipOrPinch(u, v, px, py, pz, sharedTris)) continue;

    workPos[u * 3] = px;
    workPos[u * 3 + 1] = py;
    workPos[u * 3 + 2] = pz;
    deadVerts[v] = 1;
    isBoundary[u] = (isBoundary[u] ?? 0) | (isBoundary[v] ?? 0);
    vertVers[u] = (vertVers[u] ?? 0) + 1;

    const qU = u * 10;
    const qV = v * 10;
    for (let k = 0; k < 10; k++) {
      quadrics[qU + k] = (quadrics[qU + k] ?? 0) + (quadrics[qV + k] ?? 0);
    }

    for (const t of sharedTris) {
      deadTris[t] = 1;
      const base = t * 3;
      const a = triVerts[base] ?? 0;
      const b = triVerts[base + 1] ?? 0;
      const c = triVerts[base + 2] ?? 0;
      vertTris[a]?.delete(t);
      vertTris[b]?.delete(t);
      vertTris[c]?.delete(t);
      activeTriangles--;
    }

    const vList = Array.from(vTris);
    for (const t of vList) {
      vTris.delete(t);
      if (deadTris[t] === 1) continue;
      const base = t * 3;
      if (triVerts[base] === v) triVerts[base] = u;
      if (triVerts[base + 1] === v) triVerts[base + 1] = u;
      if (triVerts[base + 2] === v) triVerts[base + 2] = u;
      if (
        triVerts[base] === triVerts[base + 1] ||
        triVerts[base + 1] === triVerts[base + 2] ||
        triVerts[base + 2] === triVerts[base]
      ) {
        deadTris[t] = 1;
        vertTris[triVerts[base] ?? 0]?.delete(t);
        vertTris[triVerts[base + 1] ?? 0]?.delete(t);
        vertTris[triVerts[base + 2] ?? 0]?.delete(t);
        activeTriangles--;
        continue;
      }
      uTris.add(t);

      // Preserve boundary edge set tracking when vertex v is merged into u
      for (let e = 0; e < 3; e++) {
        const va = triVerts[base + e] ?? 0;
        const vb = triVerts[base + ((e + 1) % 3)] ?? 0;
        if (va === u || vb === u) {
          const other = va === u ? vb : va;
          if (boundaryEdges.has(undirectedEdgeKey(v, other, vertexCount))) {
            boundaryEdges.add(undirectedEdgeKey(u, other, vertexCount));
          }
        }
      }
    }

    const updatedNeighbors = getNeighbors(u);
    for (const w of updatedNeighbors) {
      const nextCand = buildCandidate(u, w);
      if (nextCand) heap.push(nextCand);
    }
  }

  return compactIndexedMesh(workPos, triVerts, deadTris, initialTriCount, options?.interiorPoint);
}
