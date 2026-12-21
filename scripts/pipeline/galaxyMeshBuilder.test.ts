import { describe, expect, it } from 'vitest';
import {
  GALAXY_CONFIDENCE_CONFIRMED,
} from '../../src/utils/galaxyFieldCodec';
import {
  GalaxyHullKindCode,
  decodeGalaxyTile,
  encodeGalaxyTile,
} from '../../src/utils/galaxyTileCodec';
import {
  assertConsistentManifoldHalfEdges,
  assertValidUnitNormalsAndIndices,
  countBoundaryAndNonManifoldEdges,
} from './geometry/geometryTestHelpers';
import { computeMeshSignedVolume } from './geometry/meshTopology';
import { healpixNestToGalacticLb, nsideToNpix } from './healpix';
import {
  buildCahlon3dCloudMeshes,
  buildLocalBubbleMeshFromHealpixShell,
  buildRadcliffeWaveSpineMesh,
  type CahlonCloudSummary,
  type CahlonVoxelPoint,
} from './galaxyMeshBuilder';

const DEG_TO_RAD = Math.PI / 180;

describe('galaxyMeshBuilder', () => {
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

    const encoded = encodeGalaxyTile({
      lod: 0,
      sourceDigestBitmask: 0b100000,
      meshes: [mesh],
      ellipsoids: [],
    });
    const decoded = decodeGalaxyTile(encoded);
    expect(decoded.meshes[0]!.entityId).toBe('radcliffe-wave');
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
      buildRadcliffeWaveSpineMesh({ spinePointsPc: [{ xPc: 0, yPc: 0, zPc: 0 }] }),
    ).toThrow();
  });
});
