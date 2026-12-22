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
  assertValidUnitNormalsAndIndices,
  countBoundaryAndNonManifoldEdges,
} from '../geometry/geometryTestHelpers';
import {
  buildCahlon3dCloudMeshes,
  loadCahlon2023Clouds,
  type CahlonCloudSummary,
  type CahlonVoxelPoint,
} from './cahlon2023';
import {
  buildFitsHeader,
  createSurveyTempDirTracker,
  padFitsData,
  writeAsciiFixed,
} from './surveyTestHelpers';

describe('cahlon2023', () => {
  const dirs = createSurveyTempDirTracker();

  afterEach(() => {
    dirs.cleanup();
  });

  it('hard-fails loudly on missing source files', () => {
    const dir = dirs.makeTempDir();
    const missing = path.join(dir, 'does-not-exist.fits');
    expect(() => loadCahlon2023Clouds(missing, missing)).toThrow();
  });

  it('loads Cahlon 2023 Table1 (longtitude typo) and Positions filtering TNULL=999999', () => {
    const dir = dirs.makeTempDir();
    const primary = buildFitsHeader([
      'SIMPLE  =                    T',
      'BITPIX  =                    8',
      'NAXIS   =                    0',
    ]);

    // Table1: 15A + 20A + 3J(12) + 2D(16) + 3J(12) + 1J(4) + 1D(8) + 2J(8) = 95 bytes
    const t1Cols: Array<[string, string]> = [
      ['cloud', '15A'],
      ['complex', '20A'],
      ['x_pc', 'J'],
      ['y_pc', 'J'],
      ['z_pc', 'J'],
      ['longtitude l', 'D'],
      ['latitude b', 'D'],
      ['distance', 'J'],
      ['density', 'J'],
      ['peak_density', 'J'],
      ['mass', 'J'],
      ['radius', 'D'],
      ['surface_area', 'J'],
      ['volume_exact', 'J'],
    ];
    const t1Cards = [
      "XTENSION= 'BINTABLE'",
      'BITPIX  =                    8',
      'NAXIS   =                    2',
      'NAXIS1  =                   95',
      'NAXIS2  =                    1',
      'PCOUNT  =                    0',
      'GCOUNT  =                    1',
      `TFIELDS =                   ${t1Cols.length}`,
    ];
    t1Cols.forEach(([name, fmt], i) => {
      const n = i + 1;
      t1Cards.push(`${`TTYPE${n}`.padEnd(8, ' ')}= '${name}'`);
      t1Cards.push(`${`TFORM${n}`.padEnd(8, ' ')}= '${fmt}'`);
    });
    const t1Data = Buffer.alloc(95);
    let o = 0;
    writeAsciiFixed(t1Data, o, '0', 15); o += 15;
    writeAsciiFixed(t1Data, o, 'Taurus', 20); o += 20;
    t1Data.writeInt32BE(-140, o); o += 4;
    t1Data.writeInt32BE(30, o); o += 4;
    t1Data.writeInt32BE(-35, o); o += 4;
    t1Data.writeDoubleBE(168.0, o); o += 8;
    t1Data.writeDoubleBE(-14.0, o); o += 8;
    t1Data.writeInt32BE(147, o); o += 4;
    t1Data.writeInt32BE(25, o); o += 4;
    t1Data.writeInt32BE(90, o); o += 4;
    t1Data.writeInt32BE(12000, o); o += 4;
    t1Data.writeDoubleBE(18.5, o); o += 8;
    t1Data.writeInt32BE(4200, o); o += 4;
    t1Data.writeInt32BE(25000, o);

    const posCols: Array<[string, string]> = [
      ['ComponentId', 'J'],
      ['x', 'J'],
      ['y', 'J'],
      ['z', 'J'],
      ['l', 'D'],
      ['b', 'D'],
      ['d', 'D'],
    ];
    const posCards = [
      "XTENSION= 'BINTABLE'",
      'BITPIX  =                    8',
      'NAXIS   =                    2',
      'NAXIS1  =                   40',
      'NAXIS2  =                    2',
      'PCOUNT  =                    0',
      'GCOUNT  =                    1',
      'TFIELDS =                    7',
      'TNULL1  =               999999',
    ];
    posCols.forEach(([name, fmt], i) => {
      const n = i + 1;
      posCards.push(`${`TTYPE${n}`.padEnd(8, ' ')}= '${name}'`);
      posCards.push(`${`TFORM${n}`.padEnd(8, ' ')}= '${fmt}'`);
    });
    const posData = Buffer.alloc(80);
    // Row 0 valid
    posData.writeInt32BE(0, 0);
    posData.writeInt32BE(-140, 4);
    posData.writeInt32BE(30, 8);
    posData.writeInt32BE(-35, 12);
    posData.writeDoubleBE(168.0, 16);
    posData.writeDoubleBE(-14.0, 24);
    posData.writeDoubleBE(147.0, 32);
    // Row 1 TNULL = 999999
    posData.writeInt32BE(999999, 40);
    posData.writeInt32BE(0, 44);
    posData.writeInt32BE(0, 48);
    posData.writeInt32BE(0, 52);
    posData.writeDoubleBE(0, 56);
    posData.writeDoubleBE(0, 64);
    posData.writeDoubleBE(0, 72);

    const t1Path = path.join(dir, 'cahlon_t1.fits');
    const posPath = path.join(dir, 'cahlon_pos.fits');
    fs.writeFileSync(t1Path, Buffer.concat([primary, buildFitsHeader(t1Cards), padFitsData(t1Data)]));
    fs.writeFileSync(posPath, Buffer.concat([primary, buildFitsHeader(posCards), padFitsData(posData)]));

    const dataset = loadCahlon2023Clouds(t1Path, posPath);
    expect(dataset.clouds).toHaveLength(1);
    expect(dataset.clouds[0]!.complex).toBe('Taurus');
    expect(dataset.clouds[0]!.lDeg).toBeCloseTo(168, 5);
    expect(dataset.voxels).toHaveLength(1);
    expect(dataset.voxels[0]!.componentId).toBe(0);
  });

  it('resolves uppercase FITS TTYPEn headers in Cahlon 2023 loader', () => {
    const dir = dirs.makeTempDir();
    const primary = buildFitsHeader([
      'SIMPLE  =                    T',
      'BITPIX  =                    8',
      'NAXIS   =                    0',
    ]);

    const t1Cols: Array<[string, string]> = [
      ['CLOUD', '15A'],
      ['COMPLEX', '20A'],
      ['X_PC', 'J'],
      ['Y_PC', 'J'],
      ['Z_PC', 'J'],
      ['LONGTITUDE L', 'D'],
      ['LATITUDE B', 'D'],
      ['DISTANCE', 'J'],
      ['DENSITY', 'J'],
      ['PEAK_DENSITY', 'J'],
      ['MASS', 'J'],
      ['RADIUS', 'D'],
      ['SURFACE_AREA', 'J'],
      ['VOLUME_EXACT', 'J'],
    ];
    const t1Cards = [
      "XTENSION= 'BINTABLE'",
      'BITPIX  =                    8',
      'NAXIS   =                    2',
      'NAXIS1  =                   95',
      'NAXIS2  =                    1',
      'PCOUNT  =                    0',
      'GCOUNT  =                    1',
      `TFIELDS =                   ${t1Cols.length}`,
    ];
    t1Cols.forEach(([name, fmt], i) => {
      const n = i + 1;
      t1Cards.push(`${`TTYPE${n}`.padEnd(8, ' ')}= '${name}'`);
      t1Cards.push(`${`TFORM${n}`.padEnd(8, ' ')}= '${fmt}'`);
    });
    const t1Data = Buffer.alloc(95);
    let o = 0;
    writeAsciiFixed(t1Data, o, '7', 15); o += 15;
    writeAsciiFixed(t1Data, o, 'Perseus', 20); o += 20;
    t1Data.writeInt32BE(-250, o); o += 4;
    t1Data.writeInt32BE(90, o); o += 4;
    t1Data.writeInt32BE(-100, o); o += 4;
    t1Data.writeDoubleBE(160.0, o); o += 8;
    t1Data.writeDoubleBE(-20.0, o); o += 8;
    t1Data.writeInt32BE(290, o); o += 4;
    t1Data.writeInt32BE(30, o); o += 4;
    t1Data.writeInt32BE(85, o); o += 4;
    t1Data.writeInt32BE(14000, o); o += 4;
    t1Data.writeDoubleBE(21.5, o); o += 8;
    t1Data.writeInt32BE(3800, o); o += 4;
    t1Data.writeInt32BE(21000, o);

    const posCols: Array<[string, string]> = [
      ['COMPONENTID', 'J'],
      ['X', 'J'],
      ['Y', 'J'],
      ['Z', 'J'],
      ['L', 'D'],
      ['B', 'D'],
      ['D', 'D'],
    ];
    const posCards = [
      "XTENSION= 'BINTABLE'",
      'BITPIX  =                    8',
      'NAXIS   =                    2',
      'NAXIS1  =                   40',
      'NAXIS2  =                    1',
      'PCOUNT  =                    0',
      'GCOUNT  =                    1',
      'TFIELDS =                    7',
    ];
    posCols.forEach(([name, fmt], i) => {
      const n = i + 1;
      posCards.push(`${`TTYPE${n}`.padEnd(8, ' ')}= '${name}'`);
      posCards.push(`${`TFORM${n}`.padEnd(8, ' ')}= '${fmt}'`);
    });
    const posData = Buffer.alloc(40);
    posData.writeInt32BE(7, 0);
    posData.writeInt32BE(-250, 4);
    posData.writeInt32BE(90, 8);
    posData.writeInt32BE(-100, 12);
    posData.writeDoubleBE(160.0, 16);
    posData.writeDoubleBE(-20.0, 24);
    posData.writeDoubleBE(290.0, 32);

    const cahlonT1Upper = path.join(dir, 'cahlon_t1_upper.fits');
    const cahlonPosUpper = path.join(dir, 'cahlon_pos_upper.fits');
    fs.writeFileSync(cahlonT1Upper, Buffer.concat([primary, buildFitsHeader(t1Cards), padFitsData(t1Data)]));
    fs.writeFileSync(cahlonPosUpper, Buffer.concat([primary, buildFitsHeader(posCards), padFitsData(posData)]));

    const cahlonUpper = loadCahlon2023Clouds(cahlonT1Upper, cahlonPosUpper);
    expect(cahlonUpper.clouds).toHaveLength(1);
    expect(cahlonUpper.clouds[0]!.complex).toBe('Perseus');
    expect(cahlonUpper.clouds[0]!.xPc).toBe(-250);
    expect(cahlonUpper.voxels).toHaveLength(1);
    expect(cahlonUpper.voxels[0]!.xPc).toBe(-250);
  });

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
});
