import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { DEG_TO_RAD } from '../../src/config/galacticConstants';
import {
  BAR_SCALE_LENGTHS_KPC,
  BAR_VIEWING_ANGLE_DEG,
  BESANCON_DISC_PARAMS,
  GALACTIC_CENTRE_X_KPC,
  REID_2019_SPIRAL_ARMS,
  computeSpiralArmWidthKpc,
  evaluateFarDiscAstrophysicalModel,
  evaluateFarDiscAtZ,
  evaluateFarDiscColumnXY,
  evaluateGalacticWarpKpc,
  evaluateGalactocentricPolar,
  evaluateReid2019SpiralArmEnhancement,
  evaluateRobin2022DiscDensity,
  evaluateSpiralArmRadiusKpc,
  evaluateThinDiscFlareScaleHeightKpc,
  evaluateWegg2015BarDensity,
} from './galaxyModels';

describe('galaxyModels (peer-reviewed Milky Way analytical models)', () => {
  it('uses Heliocentric Galactic J2000 XYZ with Sgr A* at [+8.178, 0, 0] kpc', () => {
    expect(GALACTIC_CENTRE_X_KPC).toBeCloseTo(8.178, 6);
    expect(BAR_VIEWING_ANGLE_DEG).toBeCloseTo(27, 6);

    const solPolar = evaluateGalactocentricPolar(0, 0);
    expect(solPolar.rGalKpc).toBeCloseTo(8.178, 6);
    expect(solPolar.betaDeg).toBeCloseTo(0, 6);

    const gcPolar = evaluateGalactocentricPolar(8.178, 0);
    expect(gcPolar.rGalKpc).toBeCloseTo(0, 6);

    // +Y (l = 90 deg) increases Galactocentric azimuth beta clockwise as viewed from NGP
    const q1Polar = evaluateGalactocentricPolar(0, 3.0);
    expect(q1Polar.betaDeg).toBeGreaterThan(0);

    const q4Polar = evaluateGalactocentricPolar(0, -3.0);
    expect(q4Polar.betaDeg).toBeLessThan(0);
  });

  it('orientates the Wegg et al. (2015) triaxial bar with its near end in Quadrant I (0 < l < 30 deg)', () => {
    expect(BAR_SCALE_LENGTHS_KPC.x0).toBeCloseTo(1.46, 4);
    expect(BAR_SCALE_LENGTHS_KPC.y0).toBeCloseTo(0.49, 4);
    expect(BAR_SCALE_LENGTHS_KPC.z0).toBeCloseTo(0.39, 4);
    expect(BAR_SCALE_LENGTHS_KPC.rCut).toBeCloseTo(4.5, 4);

    const peakAtSgrA = evaluateWegg2015BarDensity(GALACTIC_CENTRE_X_KPC, 0, 0);
    expect(peakAtSgrA).toBeGreaterThan(0);
    expect(peakAtSgrA).toBeGreaterThan(evaluateWegg2015BarDensity(GALACTIC_CENTRE_X_KPC - 0.5, 0, 0));
    expect(peakAtSgrA).toBeGreaterThan(evaluateWegg2015BarDensity(GALACTIC_CENTRE_X_KPC, 0, 0.3));

    const phiRad = 27 * DEG_TO_RAD;
    const s = 1.6;
    // Near end in Quadrant I: x < X_GC, y > 0
    const nearQ1x = GALACTIC_CENTRE_X_KPC - s * Math.cos(phiRad);
    const nearQ1y = s * Math.sin(phiRad);
    const nearQ4y = -s * Math.sin(phiRad);
    const lNearQ1Deg = Math.atan2(nearQ1y, nearQ1x) / DEG_TO_RAD;
    expect(lNearQ1Deg).toBeGreaterThan(0);
    expect(lNearQ1Deg).toBeLessThan(30);

    const barQ1 = evaluateWegg2015BarDensity(nearQ1x, nearQ1y, 0);
    const barQ4Mirror = evaluateWegg2015BarDensity(nearQ1x, nearQ4y, 0);
    expect(barQ1).toBeGreaterThan(barQ4Mirror * 1.5);

    // Far end in Quadrant IV (l < 0): x > X_GC, y < 0
    const farQ4x = GALACTIC_CENTRE_X_KPC + s * Math.cos(phiRad);
    const farQ4y = -s * Math.sin(phiRad);
    const farQ1y = s * Math.sin(phiRad);
    expect(evaluateWegg2015BarDensity(farQ4x, farQ4y, 0)).toBeGreaterThan(
      evaluateWegg2015BarDensity(farQ4x, farQ1y, 0) * 1.5,
    );

    // Triaxial ordering: major axis (x0=1.46) > minor in-plane (y0=0.49) > vertical (z0=0.39)
    const alongMajor = evaluateWegg2015BarDensity(
      GALACTIC_CENTRE_X_KPC - 1.0 * Math.cos(phiRad),
      1.0 * Math.sin(phiRad),
      0,
    );
    const alongMinor = evaluateWegg2015BarDensity(
      GALACTIC_CENTRE_X_KPC - 1.0 * Math.sin(phiRad),
      -1.0 * Math.cos(phiRad),
      0,
    );
    const alongVertical = evaluateWegg2015BarDensity(GALACTIC_CENTRE_X_KPC, 0, 1.0);
    expect(alongMajor).toBeGreaterThan(alongMinor);
    expect(alongMinor).toBeGreaterThan(alongVertical);

    // Outer cut-off ~4.5 kpc ensures bar density vanishes by Sol (R = 8.178 kpc)
    expect(evaluateWegg2015BarDensity(0, 0, 0)).toBeLessThan(1e-4);
  });

  it('models Robin et al. (2022) thin/thick Besancon discs with central hole, symmetry inside 8.5 kpc, outer flare/warp, and truncation', () => {
    expect(BESANCON_DISC_PARAMS.thinScaleLengthKpc).toBeCloseTo(2.6, 4);
    expect(BESANCON_DISC_PARAMS.thinHoleScaleKpc).toBeCloseTo(1.3, 4);
    expect(BESANCON_DISC_PARAMS.thickScaleLengthKpc).toBeCloseTo(3.6, 4);
    expect(BESANCON_DISC_PARAMS.thickScaleHeightKpc).toBeCloseTo(0.8, 4);
    expect(BESANCON_DISC_PARAMS.thickLocalRatio).toBeCloseTo(0.09, 4);

    // Central bar hole suppresses thin disc at Galactic Centre
    const atGc = evaluateRobin2022DiscDensity(GALACTIC_CENTRE_X_KPC, 0, 0);
    expect(atGc.thin).toBeCloseTo(0, 6);

    // Local ratio at Sol: thick / thin ~ 0.09
    const atSol = evaluateRobin2022DiscDensity(0, 0, 0);
    expect(atSol.thin).toBeCloseTo(1.0, 4);
    expect(atSol.thick / atSol.thin).toBeCloseTo(0.09, 3);

    // Thick disc dominates at high |z|
    const highZ = evaluateRobin2022DiscDensity(0, 0, 1.2);
    expect(highZ.thick).toBeGreaterThan(highZ.thin);

    // Midplane symmetry inside R <= 8.5 kpc (zero warp)
    const solPlusZ = evaluateRobin2022DiscDensity(0, 0, 0.25);
    const solMinusZ = evaluateRobin2022DiscDensity(0, 0, -0.25);
    expect(solPlusZ.total).toBeCloseTo(solMinusZ.total, 10);

    const innerPlusZ = evaluateRobin2022DiscDensity(4.0, 1.5, 0.2);
    const innerMinusZ = evaluateRobin2022DiscDensity(4.0, 1.5, -0.2);
    expect(innerPlusZ.total).toBeCloseTo(innerMinusZ.total, 10);

    // Outer flare beyond R > 8.5 kpc
    expect(evaluateThinDiscFlareScaleHeightKpc(8.0)).toBeCloseTo(
      BESANCON_DISC_PARAMS.thinScaleHeightLocalKpc,
      6,
    );
    expect(evaluateThinDiscFlareScaleHeightKpc(14.0)).toBeGreaterThan(
      evaluateThinDiscFlareScaleHeightKpc(8.5),
    );

    // Galactic warp bends +Z in +Y outer disc and -Z in -Y outer disc
    expect(evaluateGalacticWarpKpc(8.0, Math.PI / 2)).toBe(0);
    expect(evaluateGalacticWarpKpc(13.5, Math.PI / 2)).toBeGreaterThan(0.1);
    expect(evaluateGalacticWarpKpc(13.5, -Math.PI / 2)).toBeLessThan(-0.1);

    const northWarpPlus = evaluateRobin2022DiscDensity(GALACTIC_CENTRE_X_KPC, 13.5, 0.35);
    const northWarpMinus = evaluateRobin2022DiscDensity(GALACTIC_CENTRE_X_KPC, 13.5, -0.35);
    expect(northWarpPlus.thin).toBeGreaterThan(northWarpMinus.thin);

    const southWarpPlus = evaluateRobin2022DiscDensity(GALACTIC_CENTRE_X_KPC, -13.5, 0.35);
    const southWarpMinus = evaluateRobin2022DiscDensity(GALACTIC_CENTRE_X_KPC, -13.5, -0.35);
    expect(southWarpMinus.thin).toBeGreaterThan(southWarpPlus.thin);

    // Smooth outer truncation across 15.5-19.0 kpc
    const beforeTrunc = evaluateRobin2022DiscDensity(GALACTIC_CENTRE_X_KPC - 15.0, 0, 0);
    const midTrunc = evaluateRobin2022DiscDensity(GALACTIC_CENTRE_X_KPC - 17.25, 0, 0);
    const pastTrunc = evaluateRobin2022DiscDensity(GALACTIC_CENTRE_X_KPC - 19.5, 0, 0);
    expect(beforeTrunc.total).toBeGreaterThan(midTrunc.total);
    expect(midTrunc.total).toBeGreaterThan(0);
    expect(pastTrunc.total).toBe(0);
  });

  it('peaks globally at Sgr A* [8.178, 0, 0] when combining bar, discs, and spiral arms', () => {
    const sgrA = evaluateFarDiscAstrophysicalModel(GALACTIC_CENTRE_X_KPC, 0, 0);
    const nearPeakDisc = evaluateFarDiscAstrophysicalModel(GALACTIC_CENTRE_X_KPC - 2.0, 0, 0);
    const atSol = evaluateFarDiscAstrophysicalModel(0, 0, 0);
    const outerDisc = evaluateFarDiscAstrophysicalModel(-5.0, 6.0, 0);

    expect(sgrA.stars).toBeGreaterThan(nearPeakDisc.stars);
    expect(nearPeakDisc.stars).toBeGreaterThan(atSol.stars);
    expect(atSol.stars).toBeGreaterThan(outerDisc.stars);

    const col = evaluateFarDiscColumnXY(outerDisc ? -5.0 : 0, 6.0);
    const colEval = evaluateFarDiscAtZ(col, 0.25);
    const fullEval = evaluateFarDiscAstrophysicalModel(-5.0, 6.0, 0.25);
    expect(colEval.stars).toBeCloseTo(fullEval.stars, 12);
    expect(colEval.gas).toBeCloseTo(fullEval.gas, 12);

    // Cross-verify far-disc evaluation against standalone bar, disc, and spiral component models
    const probePoints: ReadonlyArray<readonly [number, number, number]> = [
      [GALACTIC_CENTRE_X_KPC - 1.2, 0.6, 0.15],
      [0, 0, 0],
      [-5.0, 6.0, 0.25],
      [GALACTIC_CENTRE_X_KPC, 13.5, 0.35],
      [GALACTIC_CENTRE_X_KPC - 20.0, 0, 0],
    ];
    for (const [px, py, pz] of probePoints) {
      const combined = evaluateFarDiscAstrophysicalModel(px, py, pz);
      const bar = evaluateWegg2015BarDensity(px, py, pz);
      const disc = evaluateRobin2022DiscDensity(px, py, pz);
      const spiral = evaluateReid2019SpiralArmEnhancement(px, py, pz);
      const expectedSpiralStars = spiral.stellarEnhancement;
      expect(combined.bar).toBeCloseTo(bar, 12);
      expect(combined.disc).toBeCloseTo(disc.total, 12);
      expect(combined.spiralStars).toBeCloseTo(expectedSpiralStars, 12);
      expect(combined.stars).toBeCloseTo(bar + disc.total + expectedSpiralStars, 12);
      expect(combined.gas).toBeCloseTo(spiral.gasArmDensity, 12);
    }
  });

  it('decouples outer spiral-arm enhancement from thinRadial and sustains strong crest-over-trough contrast in both Solar Quadrant and far disc', () => {
    const farScutum = evaluateFarDiscAstrophysicalModel(20.16, 0, 0);
    const farScutumTrough = evaluateFarDiscAstrophysicalModel(17.9, 0, 0);
    expect(farScutum.spiralStars).toBeGreaterThanOrEqual(0.5);
    expect(farScutum.spiralStars - farScutumTrough.spiralStars).toBeGreaterThanOrEqual(0.35);

    const farPerseusWarpZ = evaluateGalacticWarpKpc(12.18, -60 * DEG_TO_RAD);
    const farPerseusWarped = evaluateFarDiscAstrophysicalModel(2.09, -10.55, farPerseusWarpZ);
    const farPerseusTrough = evaluateFarDiscAstrophysicalModel(-3.2, -0.5, 0);
    expect(farPerseusWarped.spiralStars).toBeGreaterThanOrEqual(0.5);
    expect(farPerseusWarped.spiralStars - farPerseusTrough.spiralStars).toBeGreaterThanOrEqual(0.35);

    const solarPerseus = evaluateFarDiscAstrophysicalModel(-1.5, 1.4, 0);
    const solarLocal = evaluateFarDiscAstrophysicalModel(0.019, 1.292, 0);
    const solarSag = evaluateFarDiscAstrophysicalModel(1.0, -1.8, 0);
    const solarTrough = evaluateFarDiscAstrophysicalModel(0.85, 1.15, 0);

    expect(solarPerseus.spiralStars - solarTrough.spiralStars).toBeGreaterThanOrEqual(0.35);
    expect(solarLocal.spiralStars - solarTrough.spiralStars).toBeGreaterThanOrEqual(0.35);
    expect(solarSag.spiralStars - solarTrough.spiralStars).toBeGreaterThanOrEqual(0.35);
  });

  it('evaluates Reid et al. (2019) Table 2 log-periodic spiral loci for all 5 arms', () => {
    expect(REID_2019_SPIRAL_ARMS).toHaveLength(5);
    const armIds = REID_2019_SPIRAL_ARMS.map((a) => a.id);
    expect(armIds).toEqual([
      'norma-outer',
      'scutum-centaurus',
      'sagittarius-carina',
      'perseus',
      'local-orion',
    ]);

    expect(computeSpiralArmWidthKpc(4.0)).toBeCloseTo(0.36, 6);
    expect(computeSpiralArmWidthKpc(10.0)).toBeCloseTo(0.36 + 0.032 * 6.0, 6);

    for (const arm of REID_2019_SPIRAL_ARMS) {
      const rAtRef = evaluateSpiralArmRadiusKpc(arm, arm.betaRefDeg);
      expect(rAtRef).toBeCloseTo(arm.rRefKpc, 6);

      const betaRad = arm.betaRefDeg * DEG_TO_RAD;
      const onArmX = GALACTIC_CENTRE_X_KPC - arm.rRefKpc * Math.cos(betaRad);
      const onArmY = arm.rRefKpc * Math.sin(betaRad);
      const warpZ = evaluateGalacticWarpKpc(arm.rRefKpc, betaRad);

      const stepDirection = arm.id === 'norma-outer' || arm.id === 'local-orion' ? -1 : 1;
      const offArmR = arm.rRefKpc + stepDirection * 1.8 * computeSpiralArmWidthKpc(arm.rRefKpc);
      const offArmX = GALACTIC_CENTRE_X_KPC - offArmR * Math.cos(betaRad);
      const offArmY = offArmR * Math.sin(betaRad);

      const onArmEval = evaluateReid2019SpiralArmEnhancement(onArmX, onArmY, warpZ);
      const offArmEval = evaluateReid2019SpiralArmEnhancement(offArmX, offArmY, warpZ);

      expect(onArmEval.nearestArmId).toBe(arm.id);
      expect(onArmEval.minArmOffsetKpc).toBeLessThan(0.05);
      expect(onArmEval.gasArmDensity).toBeGreaterThan(offArmEval.gasArmDensity * 1.5);
      expect(onArmEval.stellarEnhancement).toBeGreaterThan(offArmEval.stellarEnhancement * 1.5);
    }

    // Verify Norma-Outer outer wrap reaches Outer arm (~12.24 kpc) at beta = 18 deg - 360 deg
    const normaOuter = REID_2019_SPIRAL_ARMS.find((arm) => arm.id === 'norma-outer')!;
    const rOuterWrap = evaluateSpiralArmRadiusKpc(normaOuter, normaOuter.betaRefDeg - 360);
    expect(rOuterWrap).toBeGreaterThan(11.5);
    expect(rOuterWrap).toBeLessThan(13.2);
  });

  it('contains zero procedural noise or evaluateOrganicModulation clumping', () => {
    const sourcePath = path.resolve('scripts/pipeline/galaxyModels.ts');
    const sourceText = fs.readFileSync(sourcePath, 'utf8');
    expect(sourceText).not.toMatch(/evaluateOrganicModulation/);
    expect(sourceText).not.toMatch(/Math\.random/);

    // Along the bar major axis outward from Sgr A* to 2.5 kpc, bar density decreases strictly monotonically
    const phiRad = 27 * DEG_TO_RAD;
    let prev = evaluateWegg2015BarDensity(GALACTIC_CENTRE_X_KPC, 0, 0);
    for (let s = 0.2; s <= 3.0; s += 0.2) {
      const val = evaluateWegg2015BarDensity(
        GALACTIC_CENTRE_X_KPC - s * Math.cos(phiRad),
        s * Math.sin(phiRad),
        0,
      );
      expect(val).toBeLessThan(prev);
      prev = val;
    }
  });
});
