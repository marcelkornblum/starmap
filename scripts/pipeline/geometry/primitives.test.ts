import { describe, expect, it } from 'vitest';
import { DEG_TO_RAD } from '../../../src/config/galacticConstants';
import {
  GALAXY_TILE_MIN_SEMI_AXIS_PC,
  GalaxyHullKindCode,
  decodeGalaxyTile,
  encodeGalaxyTile,
} from '../../../src/utils/galaxyTileCodec';
import { rotateVectorByQuaternion } from './geometryTestHelpers';
import { buildGalacticOrientedEllipsoid } from './primitives';

describe('primitives', () => {
  it('computes exact Galactic J2000 oriented ellipsoids and quaternion rotations across l, b, and PA', () => {
    const cases = [
      { lDeg: 0, bDeg: 0, distPc: 2000, paDeg: 0 },
      { lDeg: 0, bDeg: 0, distPc: 1000, paDeg: 180 },
      { lDeg: 90, bDeg: 0, distPc: 1500, paDeg: 0 },
      { lDeg: 180, bDeg: 0, distPc: 3000, paDeg: 0 },
      { lDeg: 180, bDeg: 0, distPc: 2000, paDeg: 180 },
      { lDeg: 90, bDeg: 25, distPc: 1200, paDeg: 35 },
      { lDeg: 180, bDeg: -30, distPc: 2500, paDeg: 35 },
    ];

    for (const c of cases) {
      const record = buildGalacticOrientedEllipsoid({
        entityId: `ell-${c.lDeg}-${c.paDeg}`,
        name: `Test Cloud ${c.lDeg}`,
        kindCode: GalaxyHullKindCode.HiiRegion,
        lDeg: c.lDeg,
        bDeg: c.bDeg,
        distPc: c.distPc,
        radialSemiAxisPc: 50,
        majorTransverseSemiAxisPc: 30,
        minorTransverseSemiAxisPc: 0.001,
        positionAngleDeg: c.paDeg,
      });

      expect(record.semiAxes[0]).toBeCloseTo(50, 4);
      expect(record.semiAxes[1]).toBeCloseTo(30, 4);
      expect(record.semiAxes[2]).toBe(GALAXY_TILE_MIN_SEMI_AXIS_PC);
      expect(record.reticleType).toBe('nebula');
      expect(record.isLandmark).toBe(false);
      expect(record.isRenderEligible).toBe(true);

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

      expect(record.center[0]).toBeCloseTo(c.distPc * er[0], 4);
      expect(record.center[1]).toBeCloseTo(c.distPc * er[1], 4);
      expect(record.center[2]).toBeCloseTo(c.distPc * er[2], 4);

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
        distPc: 1000,
        radialSemiAxisPc: 100,
        majorTransverseSemiAxisPc: 100,
        minorTransverseSemiAxisPc: 100,
      }),
    ).toThrow();
  });
});
