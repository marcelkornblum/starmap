import { describe, expect, it } from 'vitest';
import {
  GALACTIC_R0_KPC,
  GALACTIC_THETA0_KMS,
  reid2019RotationCurveKms,
  solveKinematicDistanceFromVlsr,
} from './galacticKinematics';

describe('galacticKinematics', () => {
  it('evaluates Reid et al. (2019) rotation curve passing exactly through Theta0 at R0', () => {
    expect(GALACTIC_R0_KPC).toBe(8.15);
    expect(GALACTIC_THETA0_KMS).toBe(236.0);
    expect(reid2019RotationCurveKms(GALACTIC_R0_KPC)).toBeCloseTo(GALACTIC_THETA0_KMS, 6);
    expect(reid2019RotationCurveKms(2.0)).toBeGreaterThan(150);
    expect(reid2019RotationCurveKms(15.0)).toBeGreaterThan(200);
    expect(reid2019RotationCurveKms(15.0)).toBeLessThan(260);
  });

  it('rejects Galactic Centre and Anti-Centre singularity cones cleanly with null', () => {
    expect(solveKinematicDistanceFromVlsr({ lDeg: 0, bDeg: 0, vlsrKms: 25 })).toBeNull();
    expect(solveKinematicDistanceFromVlsr({ lDeg: 5, bDeg: 1, vlsrKms: 40 })).toBeNull();
    expect(solveKinematicDistanceFromVlsr({ lDeg: 356, bDeg: 0, vlsrKms: -30 })).toBeNull();
    expect(solveKinematicDistanceFromVlsr({ lDeg: 180, bDeg: 0, vlsrKms: -15 })).toBeNull();
    expect(solveKinematicDistanceFromVlsr({ lDeg: 175, bDeg: -2, vlsrKms: 10 })).toBeNull();
    expect(solveKinematicDistanceFromVlsr({ lDeg: 10, bDeg: 0, vlsrKms: 3 })).toBeNull();
    expect(solveKinematicDistanceFromVlsr({ lDeg: 90, bDeg: 90, vlsrKms: 10 })).toBeNull();
  });

  it('solves unique outer-Galaxy distances accurately in Quadrants II and III', () => {
    // At l = 135 deg, b = 0 deg, d = 3.0 kpc -> R_gal^2 = 8.15^2 + 9 - 2*8.15*3*cos(135)
    const dTrue = 3.0;
    const lDeg = 135;
    const bDeg = 0;
    const lRad = (lDeg * Math.PI) / 180;
    const rGal = Math.sqrt(
      GALACTIC_R0_KPC * GALACTIC_R0_KPC + dTrue * dTrue - 2 * GALACTIC_R0_KPC * dTrue * Math.cos(lRad),
    );
    const omega = reid2019RotationCurveKms(rGal) / rGal;
    const omega0 = GALACTIC_THETA0_KMS / GALACTIC_R0_KPC;
    const vlsrKms = (omega - omega0) * GALACTIC_R0_KPC * Math.sin(lRad);

    const sol = solveKinematicDistanceFromVlsr({ lDeg, bDeg, vlsrKms });
    expect(sol).not.toBeNull();
    expect(sol!.selectedBranch).toBe('outer');
    expect(sol!.isTangentClamped).toBe(false);
    expect(sol!.confidence).toBe('candidate');
    expect(sol!.distanceKpc).toBeCloseTo(dTrue, 4);
    expect(sol!.rGalKpc).toBeCloseTo(rGal, 4);
  });

  it('computes near/far solutions in inner Galaxy and resolves near branch via vertical scale height', () => {
    // Inner Galaxy l = 35 deg, b = 2 deg, R_gal = 5.5 kpc -> d_near ~ 2.95 kpc, d_far ~ 10.40 kpc
    // At d_far = 10.40 kpc, |z_far| = 10.40 * sin(2 deg) = 0.363 kpc > 2.5 * 0.065 = 0.1625 kpc => near!
    const lDeg = 35;
    const bDeg = 2.0;
    const lRad = (lDeg * Math.PI) / 180;
    const bRad = (bDeg * Math.PI) / 180;
    const rTarget = 5.5;
    const omega = reid2019RotationCurveKms(rTarget) / rTarget;
    const omega0 = GALACTIC_THETA0_KMS / GALACTIC_R0_KPC;
    const vlsrKms = (omega - omega0) * GALACTIC_R0_KPC * Math.sin(lRad) * Math.cos(bRad);

    const sol = solveKinematicDistanceFromVlsr({ lDeg, bDeg, vlsrKms });
    expect(sol).not.toBeNull();
    expect(sol!.isTangentClamped).toBe(false);
    expect(sol!.nearKpc).toBeLessThan(sol!.farKpc);
    expect(sol!.selectedBranch).toBe('near');
    expect(sol!.distanceKpc).toBeCloseTo(sol!.nearKpc, 6);
    expect(sol!.isAmbiguous).toBe(false);
  });

  it('clamps forbidden velocities cleanly to the tangent point with isTangentClamped = true', () => {
    // At l = 30 deg, tangent point R_tan = 8.15 * 0.5 = 4.075 kpc, d_tan = 8.15 * cos(30) ~ 7.058 kpc
    const sol = solveKinematicDistanceFromVlsr({ lDeg: 30, bDeg: 0, vlsrKms: 165 });
    expect(sol).not.toBeNull();
    expect(sol!.isTangentClamped).toBe(true);
    expect(sol!.selectedBranch).toBe('tangent');
    expect(sol!.distanceKpc).toBeCloseTo(GALACTIC_R0_KPC * Math.cos(Math.PI / 6), 3);
    expect(sol!.nearKpc).toBeCloseTo(sol!.distanceKpc, 6);
    expect(sol!.farKpc).toBeCloseTo(sol!.distanceKpc, 6);
  });

  it('enforces valid Galactic disc bounds (0.05, 25.0] kpc without Infinity or 100 kpc spikes', () => {
    // Very small VLSR near solar circle -> < 0.05 kpc -> returns null rather than sub-50 pc noise
    expect(solveKinematicDistanceFromVlsr({ lDeg: 135, bDeg: 0, vlsrKms: -0.1 })).toBeNull();
    expect(solveKinematicDistanceFromVlsr({ lDeg: 45, bDeg: 5, vlsrKms: 0.2 })).toBeNull();
    expect(solveKinematicDistanceFromVlsr({ lDeg: 90, bDeg: 0, vlsrKms: -0.001 })).toBeNull();

    // Very negative outer-Galaxy VLSR at l = 90 -> clamped at <= 25.0 kpc
    const farOuter = solveKinematicDistanceFromVlsr({ lDeg: 90, bDeg: 0, vlsrKms: -190 });
    expect(farOuter).not.toBeNull();
    expect(farOuter!.distanceKpc).toBeGreaterThan(0.05);
    expect(farOuter!.distanceKpc).toBeLessThanOrEqual(25.0);
  });

  it('handles Quadrant IV symmetry cleanly including tangent clamping and negative latitudes', () => {
    const q4Tangent = solveKinematicDistanceFromVlsr({ lDeg: 330, bDeg: 0, vlsrKms: -165 });
    expect(q4Tangent).not.toBeNull();
    expect(q4Tangent!.isTangentClamped).toBe(true);
    expect(q4Tangent!.distanceKpc).toBeCloseTo(GALACTIC_R0_KPC * Math.cos(Math.PI / 6), 3);

    const lDeg = 325;
    const bDeg = -2.5;
    const lRad = (lDeg * Math.PI) / 180;
    const bRad = (bDeg * Math.PI) / 180;
    const rTarget = 5.5;
    const omega = reid2019RotationCurveKms(rTarget) / rTarget;
    const omega0 = GALACTIC_THETA0_KMS / GALACTIC_R0_KPC;
    const vlsrKms = (omega - omega0) * GALACTIC_R0_KPC * Math.sin(lRad) * Math.cos(bRad);

    const q4Inner = solveKinematicDistanceFromVlsr({ lDeg, bDeg, vlsrKms });
    expect(q4Inner).not.toBeNull();
    expect(q4Inner!.selectedBranch).toBe('near');
    expect(q4Inner!.isAmbiguous).toBe(false);
    expect(q4Inner!.distanceKpc).toBeCloseTo(q4Inner!.nearKpc, 6);
  });
});
