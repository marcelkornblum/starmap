import { describe, expect, it } from 'vitest';
import { DEG_TO_RAD } from '../../../src/config/galacticConstants';
import {
  GALAXY_TILE_MIN_SEMI_AXIS_KPC,
  GalaxyHullKindCode,
  decodeGalaxyTile,
  encodeGalaxyTile,
} from '../../../src/utils/galaxyTileCodec';
import { rotateVectorByQuaternion } from './geometryTestHelpers';
import { buildGalacticOrientedEllipsoid } from './primitives';

describe('primitives', () => {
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
        minorTransverseSemiAxisKpc: 1e-6,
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

  it('rejects non-finite ellipsoid parameters loudly', () => {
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
