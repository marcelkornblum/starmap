import { DEG_TO_RAD } from '../../src/config/galacticConstants';

const REID_2019_R0_KPC = 8.15;
export const GALACTIC_THETA0_KMS = 236.0;
export const GALACTIC_HI_SCALE_HEIGHT_KPC = 0.065;
export const MIN_KINEMATIC_DISTANCE_KPC = 0.05;
export const MAX_KINEMATIC_DISTANCE_KPC = 25.0;

// Reid et al. (2019, ApJ 885, 131) Table 4 A5 Universal Rotation Curve parameters
const URC_A2 = 0.96;
const URC_A3 = 1.62;
const URC_LAMBDA = Math.pow(URC_A3 / 1.5, 5);
const URC_BETA = 0.72 + 0.44 * Math.log10(URC_LAMBDA);
const SIN_8_DEG = Math.sin(8 * DEG_TO_RAD);
const SIN_12_DEG = Math.sin(12 * DEG_TO_RAD);
const SCALE_HEIGHT_THRESHOLD_KPC = 2.5 * GALACTIC_HI_SCALE_HEIGHT_KPC;

function unnormalizedUrcSquared(rGalKpc: number): number {
  const rho = Math.max(1e-4, rGalKpc / (URC_A2 * REID_2019_R0_KPC));
  const rhoSq = rho * rho;
  const vDiskSq = (URC_BETA * 1.97 * Math.pow(rho, 1.22)) / Math.pow(rhoSq + 0.78 * 0.78, 1.43);
  const vHaloSq = ((1 - URC_BETA) * (1 + URC_A3 * URC_A3) * rhoSq) / (rhoSq + URC_A3 * URC_A3);
  return Math.max(1e-8, vDiskSq + vHaloSq);
}

const URC_NORM_AT_R0 = GALACTIC_THETA0_KMS / Math.sqrt(unnormalizedUrcSquared(REID_2019_R0_KPC));

export interface KinematicDistanceInput {
  lDeg: number;
  bDeg: number;
  vlsrKms: number;
}

export interface KinematicDistanceSolution {
  distanceKpc: number;
  nearKpc: number;
  farKpc: number;
  rGalKpc: number;
  selectedBranch: 'near' | 'far' | 'outer' | 'tangent';
  isTangentClamped: boolean;
  isAmbiguous: boolean;
  confidence: 'candidate';
}

export function reid2019RotationCurveKms(rGalKpc: number): number {
  if (!Number.isFinite(rGalKpc) || rGalKpc <= 0) return 0;
  return URC_NORM_AT_R0 * Math.sqrt(unnormalizedUrcSquared(rGalKpc));
}

function angularVelocity(rGalKpc: number): number {
  return reid2019RotationCurveKms(rGalKpc) / rGalKpc;
}

function solveRGalByBisection(rLow: number, rHigh: number, omegaTarget: number): number {
  let lo = rLow;
  let hi = rHigh;
  for (let iter = 0; iter < 60; iter++) {
    const mid = 0.5 * (lo + hi);
    if (angularVelocity(mid) > omegaTarget) {
      lo = mid;
    } else {
      hi = mid;
    }
  }
  return 0.5 * (lo + hi);
}

export function solveKinematicDistanceFromVlsr(
  input: KinematicDistanceInput,
): KinematicDistanceSolution | null {
  const { lDeg, bDeg, vlsrKms } = input;
  if (!Number.isFinite(lDeg) || !Number.isFinite(bDeg) || !Number.isFinite(vlsrKms)) {
    return null;
  }

  const lNorm = ((lDeg % 360) + 360) % 360;
  const lRad = lNorm * DEG_TO_RAD;
  const bRad = bDeg * DEG_TO_RAD;
  const sinL = Math.sin(lRad);
  const cosL = Math.cos(lRad);
  const cosB = Math.cos(bRad);
  const sinB = Math.sin(bRad);

  if (Math.abs(cosB) < 1e-4) {
    return null;
  }

  const absSinL = Math.abs(sinL);
  if (absSinL < SIN_8_DEG) {
    return null;
  }
  // Reject 8..12 deg cones unless outer-Galaxy kinematics have strong signal
  if (absSinL < SIN_12_DEG && (sinL * vlsrKms >= 0 || Math.abs(vlsrKms) < 15)) {
    return null;
  }

  const omega0 = GALACTIC_THETA0_KMS / REID_2019_R0_KPC;
  const omegaTarget = omega0 + vlsrKms / (REID_2019_R0_KPC * sinL * cosB);

  // Quadrants II & III (cosL <= 0): sightline stays strictly outside R0 (R_gal >= R0)
  if (cosL <= 0 && omegaTarget > omega0) {
    return null;
  }

  // Outer Galaxy (R_gal >= R0)
  if (omegaTarget <= omega0) {
    const rMaxSearch = 40.0;
    if (omegaTarget <= angularVelocity(rMaxSearch)) {
      return null;
    }
    const rGal = solveRGalByBisection(REID_2019_R0_KPC, rMaxSearch, omegaTarget);
    const radicand = Math.max(0, rGal * rGal - REID_2019_R0_KPC * REID_2019_R0_KPC * sinL * sinL);
    const rawDist = (REID_2019_R0_KPC * cosL + Math.sqrt(radicand)) / cosB;
    if (!Number.isFinite(rawDist) || rawDist <= MIN_KINEMATIC_DISTANCE_KPC) {
      return null;
    }
    const clampedDist = Math.min(MAX_KINEMATIC_DISTANCE_KPC, rawDist);
    return {
      distanceKpc: clampedDist,
      nearKpc: clampedDist,
      farKpc: clampedDist,
      rGalKpc: rGal,
      selectedBranch: 'outer',
      isTangentClamped: false,
      isAmbiguous: false,
      confidence: 'candidate',
    };
  }

  // Inner Galaxy (cosL > 0 and R_gal < R0)
  const rTan = Math.max(0.05, REID_2019_R0_KPC * absSinL);
  const dTanRaw = (REID_2019_R0_KPC * cosL) / cosB;
  const omegaTan = angularVelocity(rTan);

  if (omegaTarget >= omegaTan) {
    if (!Number.isFinite(dTanRaw) || dTanRaw <= MIN_KINEMATIC_DISTANCE_KPC) {
      return null;
    }
    const dTan = Math.min(MAX_KINEMATIC_DISTANCE_KPC, dTanRaw);
    return {
      distanceKpc: dTan,
      nearKpc: dTan,
      farKpc: dTan,
      rGalKpc: rTan,
      selectedBranch: 'tangent',
      isTangentClamped: true,
      isAmbiguous: false,
      confidence: 'candidate',
    };
  }

  const rGal = solveRGalByBisection(rTan, REID_2019_R0_KPC, omegaTarget);
  const radicand = Math.max(0, rGal * rGal - REID_2019_R0_KPC * REID_2019_R0_KPC * sinL * sinL);
  const root = Math.sqrt(radicand);
  const dNear = (REID_2019_R0_KPC * cosL - root) / cosB;
  const dFar = (REID_2019_R0_KPC * cosL + root) / cosB;

  const nearValid = dNear > MIN_KINEMATIC_DISTANCE_KPC && dNear <= MAX_KINEMATIC_DISTANCE_KPC;
  const farValid = dFar > MIN_KINEMATIC_DISTANCE_KPC && dFar <= MAX_KINEMATIC_DISTANCE_KPC;

  if (!nearValid && !farValid) {
    if (dFar > MAX_KINEMATIC_DISTANCE_KPC && nearValid) {
      return {
        distanceKpc: dNear,
        nearKpc: dNear,
        farKpc: MAX_KINEMATIC_DISTANCE_KPC,
        rGalKpc: rGal,
        selectedBranch: 'near',
        isTangentClamped: false,
        isAmbiguous: false,
        confidence: 'candidate',
      };
    }
    return null;
  }

  if (!nearValid && farValid) {
    const zFarKpc = Math.abs(dFar * sinB);
    if (zFarKpc > SCALE_HEIGHT_THRESHOLD_KPC) {
      return null;
    }
    return {
      distanceKpc: dFar,
      nearKpc: Math.max(MIN_KINEMATIC_DISTANCE_KPC, dNear),
      farKpc: dFar,
      rGalKpc: rGal,
      selectedBranch: 'far',
      isTangentClamped: false,
      isAmbiguous: false,
      confidence: 'candidate',
    };
  }

  if (nearValid && !farValid) {
    return {
      distanceKpc: dNear,
      nearKpc: dNear,
      farKpc: Math.min(MAX_KINEMATIC_DISTANCE_KPC, dFar),
      rGalKpc: rGal,
      selectedBranch: 'near',
      isTangentClamped: false,
      isAmbiguous: false,
      confidence: 'candidate',
    };
  }

  const zFarKpc = Math.abs(dFar * sinB);
  const resolvedByScaleHeight = zFarKpc > SCALE_HEIGHT_THRESHOLD_KPC;
  return {
    distanceKpc: dNear,
    nearKpc: dNear,
    farKpc: dFar,
    rGalKpc: rGal,
    selectedBranch: 'near',
    isTangentClamped: false,
    isAmbiguous: !resolvedByScaleHeight,
    confidence: 'candidate',
  };
}
