import { describe, expect, it } from 'vitest';
import {
  GALAXY_CONFIDENCE_CONFIRMED,
} from '../../src/utils/galaxyFieldCodec';
import {
  GALAXY_TILE_MIN_SEMI_AXIS_KPC,
  GalaxyHullKindCode,
  decodeGalaxyTile,
  encodeGalaxyTile,
} from '../../src/utils/galaxyTileCodec';
import { healpixNestToGalacticLb, nsideToNpix } from './healpix';
import {
  buildCahlon3dCloudMeshes,
  buildGalacticOrientedEllipsoid,
  buildLocalBubbleMeshFromHealpixShell,
  buildRadcliffeWaveSpineMesh,
  computeMeshSignedVolume,
  computeSmoothVertexNormals,
  decimateTriangleMesh,
  extractMarchingCubesIsosurface,
  taubinSmoothMesh,
  type CahlonCloudSummary,
  type CahlonVoxelPoint,
  type ScalarField3D,
} from './galaxyMeshBuilder';

const DEG_TO_RAD = Math.PI / 180;

function countBoundaryAndNonManifoldEdges(indices: Uint32Array): {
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

function assertConsistentManifoldHalfEdges(indices: Uint32Array): void {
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

function assertValidUnitNormalsAndIndices(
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

function rotateVectorByQuaternion(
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

function createPeanutScalarField(nx = 26, ny = 22, nz = 22): ScalarField3D {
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

describe('galaxyMeshBuilder', () => {
  it('extracts watertight Marching Cubes isosurface, preserves volume under Taubin smoothing, and decimates cleanly', () => {
    const field = createPeanutScalarField();
    const raw = extractMarchingCubesIsosurface(field, 0.4);
    assertValidUnitNormalsAndIndices(raw.positions, raw.normals, raw.indices);

    const rawTris = raw.indices.length / 3;
    expect(rawTris).toBeGreaterThan(600);

    const rawTopo = countBoundaryAndNonManifoldEdges(raw.indices);
    expect(rawTopo.boundaryEdges).toBe(0);
    expect(rawTopo.nonManifoldEdges).toBe(0);

    const rawVol = computeMeshSignedVolume(raw.positions, raw.indices);
    expect(rawVol).toBeGreaterThan(1.0);

    // Reverse winding manually and verify computeSmoothVertexNormals & taubinSmoothMesh restore outward orientation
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

    // Taubin lambda|mu (8 iterations) preserves volume far better than naive Laplacian (mu = 0)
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

    // Edge-collapse decimation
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
    const compacted = decimateTriangleMesh(decimated.positions, decimated.indices, decimatedTris + 100);
    expect(compacted.indices.length).toBe(decimated.indices.length);

    // Empty region below isoLevel returns valid empty mesh
    const emptyIso = extractMarchingCubesIsosurface(field, 99.0);
    expect(emptyIso.positions.length).toBe(0);
    expect(emptyIso.indices.length).toBe(0);
    expect(emptyIso.normals.length).toBe(0);
  });

  it('builds O Neill 2024 Local Bubble shell with open chimneys, >= 1000 triangles, outward kpc normals, and GTIL compatibility', () => {
    for (const [nside, subdivisions, targetTriangles] of [[32, 3, undefined], [256, 4, 1800]] as const) {
      const npix = nsideToNpix(nside);
      const shellDistancesPc = new Float32Array(npix);
      for (let p = 0; p < npix; p++) {
        const { lDeg, bDeg } = healpixNestToGalacticLb(nside, p);
        if (Math.abs(bDeg) >= 65) {
          shellDistancesPc[p] = p % 3 === 0 ? Number.NaN : p % 3 === 1 ? -10 : 950;
        } else {
          const bRad = bDeg * DEG_TO_RAD;
          const lRad = lDeg * DEG_TO_RAD;
          shellDistancesPc[p] = 145 + 75 * Math.sin(bRad) * Math.sin(bRad) + 18 * Math.cos(2 * lRad);
        }
      }

      const mesh = buildLocalBubbleMeshFromHealpixShell({
        shellDistancesPc,
        nside: subdivisions === 3 ? undefined : nside,
        maxShellRadiusPc: 600,
        subdivisions,
        targetTriangles,
      });

      expect(mesh.entityId).toBe('local-bubble');
      expect(mesh.name).toBe('Local Bubble');
      expect(mesh.kindCode).toBe(GalaxyHullKindCode.CavityBubble);
      expect(mesh.confidenceCode).toBe(GALAXY_CONFIDENCE_CONFIRMED);
      expect(mesh.indices.length / 3).toBeGreaterThanOrEqual(1000);
      expect(mesh.characteristicRadiusPc).toBeGreaterThan(100);
      expect(mesh.characteristicRadiusPc).toBeLessThan(300);
      assertValidUnitNormalsAndIndices(mesh.positionsKpc, mesh.normals, mesh.indices);

      // Coordinates are in kpc (~0.12..0.28 kpc) and normals point outward away from Sol [0, 0, 0]
      let maxR = 0;
      let minR = Infinity;
      let maxAbsSinB = 0;
      for (let v = 0; v < mesh.positionsKpc.length / 3; v++) {
        const x = mesh.positionsKpc[v * 3]!;
        const y = mesh.positionsKpc[v * 3 + 1]!;
        const z = mesh.positionsKpc[v * 3 + 2]!;
        const r = Math.hypot(x, y, z);
        maxR = Math.max(maxR, r);
        minR = Math.min(minR, r);
        maxAbsSinB = Math.max(maxAbsSinB, Math.abs(z) / r);
        const dot = x * mesh.normals[v * 3]! + y * mesh.normals[v * 3 + 1]! + z * mesh.normals[v * 3 + 2]!;
        expect(dot).toBeGreaterThan(0);
      }
      expect(minR).toBeGreaterThan(0.08);
      expect(maxR).toBeLessThan(0.35);
      // Open polar chimneys: no vertices remain deep inside |b| >= 72 deg
      expect(maxAbsSinB).toBeLessThan(Math.sin(72 * DEG_TO_RAD));

      // Chimney rim produces genuine open boundary edges
      const topo = countBoundaryAndNonManifoldEdges(mesh.indices);
      expect(topo.boundaryEdges).toBeGreaterThan(10);
      expect(topo.nonManifoldEdges).toBe(0);

      // Valid GTIL encode/decode round-trip
      const encoded = encodeGalaxyTile({
        lod: 0,
        sourceDigestBitmask: 0b1000,
        meshes: [mesh],
        ellipsoids: [],
      });
      const decoded = decodeGalaxyTile(encoded);
      expect(decoded.meshes).toHaveLength(1);
      expect(decoded.meshes[0]!.indices.length).toBe(mesh.indices.length);
    }
  }, 20_000);

  it('builds >= 40 distinct Cahlon 2023 3D cloud meshes supporting both 0-based and 1-based componentIds', () => {
    const cloudCount = 45;
    const cloudsMeta: CahlonCloudSummary[] = [];
    const voxelPoints: CahlonVoxelPoint[] = [];

    for (let c = 0; c < cloudCount; c++) {
      const cx = ((c % 9) - 4) * 140;
      const cy = (Math.floor(c / 9) - 2) * 160;
      const cz = ((c % 5) - 2) * 25;
      cloudsMeta.push({
        id: `cahlon-${c + 1}`,
        name: `Cloud ${c + 1}`,
        complex: `Complex ${c % 6}`,
        xPc: cx,
        yPc: cy,
        zPc: cz,
        radiusPc: 18,
      });

      // Deterministic multi-voxel cluster per cloud (1-based componentId matching 1..45)
      for (let ix = -1; ix <= 1; ix++) {
        for (let iy = -1; iy <= 1; iy++) {
          for (let iz = -1; iz <= 1; iz++) {
            if (ix * ix + iy * iy + iz * iz <= 2) {
              voxelPoints.push({
                componentId: c + 1,
                xPc: cx + ix * 4.5,
                yPc: cy + iy * 4.5,
                zPc: cz + iz * 4.5,
              });
            }
          }
        }
      }
    }

    // Add a sub-threshold 2-voxel component that should be skipped
    cloudsMeta.push({
      id: 'cahlon-tiny',
      name: 'Tiny',
      complex: 'None',
      xPc: 500,
      yPc: 500,
      zPc: 0,
      radiusPc: 2,
      componentId: 999,
    });
    voxelPoints.push({ componentId: 999, xPc: 500, yPc: 500, zPc: 0 });
    voxelPoints.push({ componentId: 999, xPc: 502, yPc: 500, zPc: 0 });

    const meshes = buildCahlon3dCloudMeshes(cloudsMeta, voxelPoints, { maxTrianglesPerCloud: 320 });
    expect(meshes.length).toBe(45);
    expect(meshes.length).toBeGreaterThanOrEqual(40);

    for (const mesh of meshes) {
      expect(mesh.kindCode).toBe(GalaxyHullKindCode.MolecularCloud);
      expect(mesh.confidenceCode).toBe(GALAXY_CONFIDENCE_CONFIRMED);
      expect(mesh.indices.length / 3).toBeGreaterThan(20);
      expect(mesh.indices.length / 3).toBeLessThanOrEqual(320);
      assertValidUnitNormalsAndIndices(mesh.positionsKpc, mesh.normals, mesh.indices);
      const topo = countBoundaryAndNonManifoldEdges(mesh.indices);
      expect(topo.boundaryEdges).toBe(0);
      expect(topo.nonManifoldEdges).toBe(0);
    }

    // Verify 0-based componentIds (0..N-1) alongside numeric string IDs
    const zeroBasedMeta: CahlonCloudSummary[] = cloudsMeta.slice(0, 6).map((m, idx) => ({
      ...m,
      id: `${idx}`,
    }));
    const zeroBasedVoxels: CahlonVoxelPoint[] = voxelPoints
      .filter((p) => p.componentId >= 1 && p.componentId <= 6)
      .map((p) => ({ ...p, componentId: p.componentId - 1 }));
    const zeroBasedMeshes = buildCahlon3dCloudMeshes(zeroBasedMeta, zeroBasedVoxels);
    expect(zeroBasedMeshes).toHaveLength(6);
    expect(zeroBasedMeshes[0]!.entityId).toBe('0');
    expect(zeroBasedMeshes[0]!.name).toBe('Cloud 1');

    // Unmatched or empty-id Cahlon fallback ID uses 'cloud-cahlon-<componentId>' prefix
    const unmatchedFallbackMeshes = buildCahlon3dCloudMeshes(
      [{ ...cloudsMeta[0]!, id: '' }],
      voxelPoints.filter((p) => p.componentId === 1),
    );
    expect(unmatchedFallbackMeshes).toHaveLength(1);
    expect(unmatchedFallbackMeshes[0]!.entityId).toBe('cloud-cahlon-1');

    const encoded = encodeGalaxyTile({
      lod: 1,
      sourceDigestBitmask: 0b10000,
      meshes: meshes.slice(0, 5),
      ellipsoids: [],
    });
    const decoded = decodeGalaxyTile(encoded);
    expect(decoded.meshes).toHaveLength(5);
  });

  it('builds Konietzka 2024 Radcliffe Wave watertight tubular spine mesh (~960 triangles)', () => {
    const spinePointsPc = [];
    for (let i = 0; i <= 30; i++) {
      const t = i / 30;
      const xPc = -400 + t * 2200;
      const yPc = -900 + t * 1800;
      const zPc = 150 * Math.sin(t * Math.PI * 2.5);
      spinePointsPc.push({ xPc, yPc, zPc });
    }

    const mesh = buildRadcliffeWaveSpineMesh({
      spinePointsPc,
      stations: 48,
      radialSegments: 10,
      radiusPc: 45,
    });

    expect(mesh.entityId).toBe('radcliffe-wave');
    expect(mesh.name).toBe('Radcliffe Wave');
    expect(mesh.kindCode).toBe(GalaxyHullKindCode.RadcliffeSpine);
    expect(mesh.confidenceCode).toBe(GALAXY_CONFIDENCE_CONFIRMED);
    expect(mesh.indices.length / 3).toBe(960);
    assertValidUnitNormalsAndIndices(mesh.positionsKpc, mesh.normals, mesh.indices);

    const topo = countBoundaryAndNonManifoldEdges(mesh.indices);
    expect(topo.boundaryEdges).toBe(0);
    expect(topo.nonManifoldEdges).toBe(0);
    expect(computeMeshSignedVolume(mesh.positionsKpc, mesh.indices)).toBeGreaterThan(0);

    // Every undirected edge has opposing directed half-edges (u->v) and (v->u),
    // and both end-cap pole normals point outward along -T_0 and +T_end
    assertConsistentManifoldHalfEdges(mesh.indices);
    const startPoleIdx = 48 * 10;
    const endPoleIdx = startPoleIdx + 1;
    const p0 = spinePointsPc[0]!;
    const p1 = spinePointsPc[1]!;
    const t0Len = Math.hypot(p1.xPc - p0.xPc, p1.yPc - p0.yPc, p1.zPc - p0.zPc);
    const t0x = (p1.xPc - p0.xPc) / t0Len;
    const t0y = (p1.yPc - p0.yPc) / t0Len;
    const t0z = (p1.zPc - p0.zPc) / t0Len;
    const startDot =
      mesh.normals[startPoleIdx * 3]! * -t0x +
      mesh.normals[startPoleIdx * 3 + 1]! * -t0y +
      mesh.normals[startPoleIdx * 3 + 2]! * -t0z;
    expect(startDot).toBeGreaterThan(0.5);

    const pPrev = spinePointsPc[spinePointsPc.length - 2]!;
    const pLast = spinePointsPc[spinePointsPc.length - 1]!;
    const tEndLen = Math.hypot(pLast.xPc - pPrev.xPc, pLast.yPc - pPrev.yPc, pLast.zPc - pPrev.zPc);
    const tEndX = (pLast.xPc - pPrev.xPc) / tEndLen;
    const tEndY = (pLast.yPc - pPrev.yPc) / tEndLen;
    const tEndZ = (pLast.zPc - pPrev.zPc) / tEndLen;
    const endDot =
      mesh.normals[endPoleIdx * 3]! * tEndX +
      mesh.normals[endPoleIdx * 3 + 1]! * tEndY +
      mesh.normals[endPoleIdx * 3 + 2]! * tEndZ;
    expect(endDot).toBeGreaterThan(0.5);

    // Marching Cubes sphere also has consistent opposing directed half-edges across every edge
    const sphereSize = 18;
    const sphereValues = new Float32Array(sphereSize * sphereSize * sphereSize);
    const sphereBounds = { xMin: -2, xMax: 2, yMin: -2, yMax: 2, zMin: -2, zMax: 2 };
    for (let iz = 0; iz < sphereSize; iz++) {
      const z = sphereBounds.zMin + (iz / (sphereSize - 1)) * 4;
      for (let iy = 0; iy < sphereSize; iy++) {
        const y = sphereBounds.yMin + (iy / (sphereSize - 1)) * 4;
        for (let ix = 0; ix < sphereSize; ix++) {
          const x = sphereBounds.xMin + (ix / (sphereSize - 1)) * 4;
          sphereValues[ix + sphereSize * (iy + sphereSize * iz)] = Math.exp(-(x * x + y * y + z * z) / 0.8);
        }
      }
    }
    const mcSphere = extractMarchingCubesIsosurface(
      { nx: sphereSize, ny: sphereSize, nz: sphereSize, values: sphereValues, bounds: sphereBounds },
      0.45,
    );
    assertConsistentManifoldHalfEdges(mcSphere.indices);

    const encoded = encodeGalaxyTile({
      lod: 0,
      sourceDigestBitmask: 0b100000,
      meshes: [mesh],
      ellipsoids: [],
    });
    const decoded = decodeGalaxyTile(encoded);
    expect(decoded.meshes[0]!.entityId).toBe('radcliffe-wave');
  });

  it('computes exact Galactic J2000 oriented ellipsoids and quaternion rotations across l, b, and PA', () => {
    const cases = [
      { lDeg: 0, bDeg: 0, distKpc: 2.0, paDeg: 0 },
      { lDeg: 0, bDeg: 0, distKpc: 1.0, paDeg: 180 },
      { lDeg: 90, bDeg: 0, distKpc: 1.5, paDeg: 0 },
      { lDeg: 180, bDeg: 0, distKpc: 3.0, paDeg: 0 },
      { lDeg: 180, bDeg: 0, distKpc: 2.0, paDeg: 180 },
      { lDeg: 90, bDeg: 25, distKpc: 1.2, paDeg: 35 },
      { lDeg: 180, bDeg: -30, distKpc: 2.5, paDeg: 35 },
    ];

    for (const c of cases) {
      const record = buildGalacticOrientedEllipsoid({
        entityId: `ell-${c.lDeg}-${c.paDeg}`,
        name: `Test Cloud ${c.lDeg}`,
        kindCode: GalaxyHullKindCode.HiiRegion,
        lDeg: c.lDeg,
        bDeg: c.bDeg,
        distKpc: c.distKpc,
        radialSemiAxisKpc: 0.05,
        majorTransverseSemiAxisKpc: 0.03,
        minorTransverseSemiAxisKpc: 1e-6, // Should clamp to >= 1e-4
        positionAngleDeg: c.paDeg,
      });

      expect(record.semiAxesKpc[0]).toBeCloseTo(0.05, 6);
      expect(record.semiAxesKpc[1]).toBeCloseTo(0.03, 6);
      expect(record.semiAxesKpc[2]).toBe(GALAXY_TILE_MIN_SEMI_AXIS_KPC);

      const qNorm = Math.hypot(...record.quaternion);
      expect(qNorm).toBeCloseTo(1, 6);

      const lRad = c.lDeg * DEG_TO_RAD;
      const bRad = c.bDeg * DEG_TO_RAD;
      const paRad = c.paDeg * DEG_TO_RAD;

      const er: [number, number, number] = [
        Math.cos(bRad) * Math.cos(lRad),
        Math.cos(bRad) * Math.sin(lRad),
        Math.sin(bRad),
      ];
      const el: [number, number, number] = [-Math.sin(lRad), Math.cos(lRad), 0];
      const eb: [number, number, number] = [
        -Math.sin(bRad) * Math.cos(lRad),
        -Math.sin(bRad) * Math.sin(lRad),
        Math.cos(bRad),
      ];

      expect(record.centerKpc[0]).toBeCloseTo(c.distKpc * er[0], 6);
      expect(record.centerKpc[1]).toBeCloseTo(c.distKpc * er[1], 6);
      expect(record.centerKpc[2]).toBeCloseTo(c.distKpc * er[2], 6);

      const rotX = rotateVectorByQuaternion(record.quaternion, [1, 0, 0]);
      const rotY = rotateVectorByQuaternion(record.quaternion, [0, 1, 0]);
      const rotZ = rotateVectorByQuaternion(record.quaternion, [0, 0, 1]);

      const expectedY: [number, number, number] = [
        Math.cos(paRad) * el[0] + Math.sin(paRad) * eb[0],
        Math.cos(paRad) * el[1] + Math.sin(paRad) * eb[1],
        Math.cos(paRad) * el[2] + Math.sin(paRad) * eb[2],
      ];
      const expectedZ: [number, number, number] = [
        -Math.sin(paRad) * el[0] + Math.cos(paRad) * eb[0],
        -Math.sin(paRad) * el[1] + Math.cos(paRad) * eb[1],
        -Math.sin(paRad) * el[2] + Math.cos(paRad) * eb[2],
      ];

      for (let k = 0; k < 3; k++) {
        expect(rotX[k]).toBeCloseTo(er[k]!, 5);
        expect(rotY[k]).toBeCloseTo(expectedY[k]!, 5);
        expect(rotZ[k]).toBeCloseTo(expectedZ[k]!, 5);
      }

      const encoded = encodeGalaxyTile({
        lod: 1,
        sourceDigestBitmask: 1,
        meshes: [],
        ellipsoids: [record],
      });
      const decoded = decodeGalaxyTile(encoded);
      expect(decoded.ellipsoids).toHaveLength(1);
      expect(decoded.ellipsoids[0]!.entityId).toBe(record.entityId);
    }
  });

  it('rejects invalid geometry inputs loudly with explicit error diagnostics', () => {
    expect(() =>
      buildLocalBubbleMeshFromHealpixShell({ shellDistancesPc: new Float32Array(100) }),
    ).toThrow();
    expect(() =>
      buildLocalBubbleMeshFromHealpixShell({
        shellDistancesPc: new Float32Array(nsideToNpix(4)).fill(Number.NaN),
      }),
    ).toThrow();
    expect(() =>
      decimateTriangleMesh(new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]), new Uint32Array([0, 1, 2]), 0),
    ).toThrow();
    expect(() =>
      buildRadcliffeWaveSpineMesh({ spinePointsPc: [{ xPc: 0, yPc: 0, zPc: 0 }] }),
    ).toThrow();
    expect(() =>
      buildGalacticOrientedEllipsoid({
        entityId: 'bad',
        name: 'Bad',
        kindCode: GalaxyHullKindCode.MolecularCloud,
        lDeg: Number.NaN,
        bDeg: 0,
        distKpc: 1,
        radialSemiAxisKpc: 0.1,
        majorTransverseSemiAxisKpc: 0.1,
        minorTransverseSemiAxisKpc: 0.1,
      }),
    ).toThrow();
  });
});
