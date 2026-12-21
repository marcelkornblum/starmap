import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { GALAXY_CONFIDENCE_CONFIRMED } from '../../../src/utils/galaxyFieldCodec';
import {
  GalaxyHullKindCode,
  decodeGalaxyTile,
  encodeGalaxyTile,
} from '../../../src/utils/galaxyTileCodec';
import {
  assertValidUnitNormalsAndIndices,
  countBoundaryAndNonManifoldEdges,
} from '../geometry/geometryTestHelpers';
import { healpixNestToGalacticLb, nsideToNpix } from '../healpix';
import {
  buildLocalBubbleMeshFromHealpixShell,
  isInsideONeillLocalBubble,
  loadONeill2024LocalBubble,
} from './oneill2024';
import {
  buildFitsHeader,
  createSurveyTempDirTracker,
  padFitsData,
} from './surveyTestHelpers';

const DEG_TO_RAD = Math.PI / 180;

describe('oneill2024', () => {
  const dirs = createSurveyTempDirTracker();

  afterEach(() => {
    dirs.cleanup();
  });

  it('hard-fails loudly on missing source files and invalid mesh inputs', () => {
    const dir = dirs.makeTempDir();
    const missing = path.join(dir, 'does-not-exist.fits');
    expect(() => loadONeill2024LocalBubble(missing)).toThrow();
    expect(() =>
      buildLocalBubbleMeshFromHealpixShell({ shellDistancesPc: new Float32Array(100) }),
    ).toThrow();
    expect(() =>
      buildLocalBubbleMeshFromHealpixShell({
        shellDistancesPc: new Float32Array(nsideToNpix(4)).fill(Number.NaN),
      }),
    ).toThrow();
  });

  it('loads O Neill 2024 22-column Local Bubble shell and tests interior containment', () => {
    const dir = dirs.makeTempDir();
    const nside = 2;
    const npix = nsideToNpix(nside); // 48
    const colNames = [
      'x', 'y', 'z', 'l', 'b', 'd', 'thick', 'npeak', 'Ag', 'mass', 'gamma',
      'nx', 'ny', 'nz', 'd_inner', 'd_outer', 'x_inner', 'y_inner', 'z_inner',
      'x_outer', 'y_outer', 'z_outer',
    ];
    const headerCards = [
      "XTENSION= 'BINTABLE'",
      'BITPIX  =                    8',
      'NAXIS   =                    2',
      'NAXIS1  =                  176',
      `NAXIS2  =                   ${npix}`,
      'PCOUNT  =                    0',
      'GCOUNT  =                    1',
      'TFIELDS =                   22',
      "ORDERING= 'NEST    '",
    ];
    colNames.forEach((col, i) => {
      const n = i + 1;
      headerCards.push(`${`TTYPE${n}`.padEnd(8, ' ')}= '${col.padEnd(8, ' ')}'`);
      headerCards.push(`${`TFORM${n}`.padEnd(8, ' ')}= 'D       '`);
    });

    const dataBuf = Buffer.alloc(npix * 176);
    for (let p = 0; p < npix; p++) {
      const { lDeg, bDeg } = healpixNestToGalacticLb(nside, p);
      const ux = Math.cos(bDeg * DEG_TO_RAD) * Math.cos(lDeg * DEG_TO_RAD);
      const uy = Math.cos(bDeg * DEG_TO_RAD) * Math.sin(lDeg * DEG_TO_RAD);
      const uz = Math.sin(bDeg * DEG_TO_RAD);
      const dInner = 140;
      const d = 165;
      const dOuter = 190;
      const vals = [
        d * ux, d * uy, d * uz, lDeg, bDeg, d, 50, 2.5, 0.08, 1200, 1.0,
        ux, uy, uz, dInner, dOuter,
        dInner * ux, dInner * uy, dInner * uz,
        dOuter * ux, dOuter * uy, dOuter * uz,
      ];
      const base = p * 176;
      vals.forEach((v, idx) => dataBuf.writeDoubleBE(v, base + idx * 8));
    }

    const primary = buildFitsHeader([
      'SIMPLE  =                    T',
      'BITPIX  =                    8',
      'NAXIS   =                    0',
    ]);
    const fitsPath = path.join(dir, 'oneill.fits');
    fs.writeFileSync(fitsPath, Buffer.concat([primary, buildFitsHeader(headerCards), padFitsData(dataBuf)]));

    const shell = loadONeill2024LocalBubble(fitsPath);
    expect(shell.nside).toBe(nside);
    expect(shell.validPixelCount).toBe(npix);
    expect(isInsideONeillLocalBubble(shell, 0, 0, 0).inside).toBe(true);
    expect(isInsideONeillLocalBubble(shell, 80, 0, 0).inside).toBe(true);
    expect(isInsideONeillLocalBubble(shell, 220, 0, 0).inside).toBe(false);
  });

  it('resolves uppercase FITS TTYPEn headers in O Neill 2024 loader', () => {
    const dir = dirs.makeTempDir();
    const nside = 2;
    const npix = nsideToNpix(nside);
    const primary = buildFitsHeader([
      'SIMPLE  =                    T',
      'BITPIX  =                    8',
      'NAXIS   =                    0',
    ]);

    const upperOneillCols = [
      'X', 'Y', 'Z', 'L', 'B', 'D', 'THICK', 'NPEAK', 'AG', 'MASS', 'GAMMA',
      'NX', 'NY', 'NZ', 'D_INNER', 'D_OUTER', 'X_INNER', 'Y_INNER', 'Z_INNER',
      'X_OUTER', 'Y_OUTER', 'Z_OUTER',
    ];
    const oneillCards = [
      "XTENSION= 'BINTABLE'",
      'BITPIX  =                    8',
      'NAXIS   =                    2',
      'NAXIS1  =                  176',
      `NAXIS2  =                   ${npix}`,
      'PCOUNT  =                    0',
      'GCOUNT  =                    1',
      'TFIELDS =                   22',
      "ORDERING= 'NEST    '",
    ];
    upperOneillCols.forEach((col, i) => {
      const n = i + 1;
      oneillCards.push(`${`TTYPE${n}`.padEnd(8, ' ')}= '${col}'`);
      oneillCards.push(`${`TFORM${n}`.padEnd(8, ' ')}= 'D'`);
    });
    const oneillBuf = Buffer.alloc(npix * 176);
    for (let p = 0; p < npix; p++) {
      const { lDeg, bDeg } = healpixNestToGalacticLb(nside, p);
      const ux = Math.cos(bDeg * DEG_TO_RAD) * Math.cos(lDeg * DEG_TO_RAD);
      const uy = Math.cos(bDeg * DEG_TO_RAD) * Math.sin(lDeg * DEG_TO_RAD);
      const uz = Math.sin(bDeg * DEG_TO_RAD);
      const vals = [
        165 * ux, 165 * uy, 165 * uz, lDeg, bDeg, 165, 50, 2.5, 0.12, 1200, 1.0,
        ux, uy, uz, 140, 190,
        140 * ux, 140 * uy, 140 * uz,
        190 * ux, 190 * uy, 190 * uz,
      ];
      vals.forEach((v, idx) => oneillBuf.writeDoubleBE(v, p * 176 + idx * 8));
    }
    const oneillPath = path.join(dir, 'oneill_upper.fits');
    fs.writeFileSync(oneillPath, Buffer.concat([primary, buildFitsHeader(oneillCards), padFitsData(oneillBuf)]));

    const shell = loadONeill2024LocalBubble(oneillPath);
    expect(shell.validPixelCount).toBe(npix);
    expect(shell.aG[0]).toBeCloseTo(0.12, 4);
    expect(Number.isFinite(shell.xInnerPc[0])).toBe(true);
    expect(isInsideONeillLocalBubble(shell, 80, 0, 0).inside).toBe(true);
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
});
