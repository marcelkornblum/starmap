import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { GALAXY_CONFIDENCE_CONFIRMED } from '../../../src/config/galacticConstants';
import {
  GalaxyHullKindCode,
  decodeGalaxyTile,
  encodeGalaxyTile,
} from '../../../src/utils/galaxyTileCodec';
import {
  assertConsistentManifoldHalfEdges,
  assertValidUnitNormalsAndIndices,
  countBoundaryAndNonManifoldEdges,
} from '../geometry/geometryTestHelpers';
import { computeMeshSignedVolume } from '../geometry/meshTopology';
import {
  buildRadcliffeWaveSpineMesh,
  loadKonietzka2024RadcliffeWave,
} from './konietzka2024';
import { createSurveyTempDirTracker } from './surveyTestHelpers';

describe('konietzka2024', () => {
  const dirs = createSurveyTempDirTracker();

  afterEach(() => {
    dirs.cleanup();
  });

  it('hard-fails loudly on missing source files and invalid spine inputs', () => {
    const dir = dirs.makeTempDir();
    const missing = path.join(dir, 'does-not-exist.tab');
    expect(() => loadKonietzka2024RadcliffeWave(missing, missing)).toThrow();
    expect(() =>
      buildRadcliffeWaveSpineMesh({ spinePointsPc: [{ xPc: 0, yPc: 0, zPc: 0 }] }),
    ).toThrow();
  });

  it('loads Konietzka Radcliffe Wave model and CO cloud kinematics', () => {
    const dir = dirs.makeTempDir();
    const modelPath = path.join(dir, 'rad_model.tab');
    const coPath = path.join(dir, 'rad_co.tab');
    fs.writeFileSync(modelPath, 'x\ty\tz\tvz\n-150\t400\t-80\t2.4\n-200\t900\t65\t-1.8\n');
    fs.writeFileSync(
      coPath,
      'name\tx\ty\tz\txspread\tyspread\tzspread\tl\tb\td\tvr\tvr16\tvr84\n"Orion A"\t-320\t-190\t-135\t25\t22\t15\t210.7\t-19.3\t400\t7.5\t6.0\t9.0\n',
    );
    const rad = loadKonietzka2024RadcliffeWave(modelPath, coPath);
    expect(rad.modelPoints).toHaveLength(2);
    expect(rad.coClouds).toHaveLength(1);
    expect(rad.coClouds[0]!.name).toBe('Orion A');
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
});
