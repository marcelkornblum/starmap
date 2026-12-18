const DEG_TO_RAD = Math.PI / 180;
const RAD_TO_DEG = 180 / Math.PI;

/** Heliocentric X coordinate of Sagittarius A* (Galactic Centre) in kpc (Gravity Collaboration 2019). */
export const GALACTIC_CENTRE_X_KPC = 8.178;

/** Viewing angle of the Galactic bar major axis into Quadrant I (Wegg, Gerhard & Portail 2015). */
export const BAR_VIEWING_ANGLE_DEG = 27.0;

const BAR_ANGLE_RAD = BAR_VIEWING_ANGLE_DEG * DEG_TO_RAD;
const COS_BAR_ANGLE = Math.cos(BAR_ANGLE_RAD);
const SIN_BAR_ANGLE = Math.sin(BAR_ANGLE_RAD);

/** Wegg, Gerhard & Portail (2015, MNRAS 450, 4050) triaxial boxy/peanut bar scale parameters in kpc. */
export const BAR_SCALE_LENGTHS_KPC = {
  x0: 1.46,
  y0: 0.49,
  z0: 0.39,
  rCut: 4.5,
} as const;

const BAR_OUTER_TAPER_SCALE_KPC = 0.45;
const BAR_CENTRAL_TO_LOCAL_RATIO = 18.0;

/** Robin et al. (2022, A&A 667, A98) Besancon Gaia-calibrated thin and thick stellar disc parameters. */
export const BESANCON_DISC_PARAMS = {
  thinScaleLengthKpc: 2.6,
  thinHoleScaleKpc: 1.3,
  thinScaleHeightLocalKpc: 0.28,
  thickScaleLengthKpc: 3.6,
  thickScaleHeightKpc: 0.8,
  thickLocalRatio: 0.09,
  flareStartKpc: 8.5,
  flareRatePerKpc: 0.055,
  warpStartKpc: 8.5,
  warpAmplitudeKpc: 0.04,
  warpExponent: 1.4,
  truncationStartKpc: 15.5,
  truncationEndKpc: 19.0,
} as const;

const THIN_DISC_LOCAL_RADIAL_VALUE =
  Math.exp(-GALACTIC_CENTRE_X_KPC / BESANCON_DISC_PARAMS.thinScaleLengthKpc) -
  Math.exp(-GALACTIC_CENTRE_X_KPC / BESANCON_DISC_PARAMS.thinHoleScaleKpc);

/** Reid et al. (2019, ApJ 885, 131) Table 2 log-periodic spiral arm descriptor. */
export interface ReidSpiralArmDefinition {
  readonly id: 'norma-outer' | 'scutum-centaurus' | 'sagittarius-carina' | 'perseus' | 'local-orion';
  readonly name: string;
  readonly betaRefDeg: number;
  readonly rRefKpc: number;
  readonly psiLessDeg: number;
  readonly psiGreaterDeg: number;
  readonly kinkEndDeg?: number;
  readonly psiFarDeg?: number;
  readonly isSpur: boolean;
  readonly spurWindowDeg?: readonly [number, number, number, number];
  readonly relativeStrength: number;
}

/** Published Reid et al. (2019) Table 2 Milky Way spiral arm loci (all 5 arms). */
export const REID_2019_SPIRAL_ARMS: readonly ReidSpiralArmDefinition[] = [
  {
    id: 'norma-outer',
    name: '3-kpc / Norma-Outer',
    betaRefDeg: 18.0,
    rRefKpc: 4.46,
    psiLessDeg: 9.15,
    psiGreaterDeg: 12.0,
    isSpur: false,
    relativeStrength: 0.9,
  },
  {
    id: 'scutum-centaurus',
    name: 'Scutum-Centaurus',
    betaRefDeg: 23.0,
    rRefKpc: 4.91,
    psiLessDeg: 14.1,
    psiGreaterDeg: 12.1,
    isSpur: false,
    relativeStrength: 1.0,
  },
  {
    id: 'sagittarius-carina',
    name: 'Sagittarius-Carina',
    betaRefDeg: 24.0,
    rRefKpc: 6.04,
    psiLessDeg: 17.1,
    psiGreaterDeg: 1.0,
    kinkEndDeg: 60.0,
    psiFarDeg: 12.5,
    isSpur: false,
    relativeStrength: 0.88,
  },
  {
    id: 'perseus',
    name: 'Perseus',
    betaRefDeg: 40.0,
    rRefKpc: 8.87,
    psiLessDeg: 10.3,
    psiGreaterDeg: 8.7,
    isSpur: false,
    relativeStrength: 1.0,
  },
  {
    id: 'local-orion',
    name: 'Local (Orion)',
    betaRefDeg: 9.0,
    rRefKpc: 8.26,
    psiLessDeg: 11.4,
    psiGreaterDeg: 11.4,
    isSpur: true,
    spurWindowDeg: [-55.0, -30.0, 45.0, 75.0],
    relativeStrength: 0.65,
  },
];

export interface GalactocentricPolar {
  readonly rGalKpc: number;
  readonly betaDeg: number;
  readonly betaRad: number;
}

export interface RobinDiscDensity {
  readonly thin: number;
  readonly thick: number;
  readonly total: number;
}

export interface ReidSpiralArmEvaluation {
  readonly stellarEnhancement: number;
  readonly gasArmDensity: number;
  readonly nearestArmId: ReidSpiralArmDefinition['id'] | null;
  readonly minArmOffsetKpc: number;
}

export interface FarDiscModelEvaluation {
  readonly stars: number;
  readonly gas: number;
  readonly bar: number;
  readonly disc: number;
  readonly spiralStars: number;
}

/** Hermite smoothstep interpolation across [edge0, edge1]. */
export function smoothstep(edge0: number, edge1: number, x: number): number {
  if (edge0 === edge1) {
    return x >= edge1 ? 1 : 0;
  }
  const t = Math.min(1, Math.max(0, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

function sechSquared(u: number): number {
  const absU = Math.abs(u);
  if (absU > 20) return 0;
  const c = Math.cosh(absU);
  return 1 / (c * c);
}

/**
 * Converts Heliocentric Galactic (xKpc, yKpc) to Galactocentric radius R and azimuth beta
 * (0 deg toward Sol, increasing clockwise as viewed from the North Galactic Pole toward l = 90 deg).
 */
export function evaluateGalactocentricPolar(xKpc: number, yKpc: number): GalactocentricPolar {
  const dxFromSunLine = GALACTIC_CENTRE_X_KPC - xKpc;
  const rGalKpc = Math.hypot(dxFromSunLine, yKpc);
  const betaRad = Math.atan2(yKpc, dxFromSunLine);
  return {
    rGalKpc,
    betaDeg: betaRad * RAD_TO_DEG,
    betaRad,
  };
}

/**
 * Evaluates the Wegg, Gerhard & Portail (2015) triaxial boxy/peanut Galactic bar density
 * relative to local solar thin-disc density. Near end lies in Quadrant I (x < X_GC, y > 0).
 */
export function evaluateWegg2015BarDensity(xKpc: number, yKpc: number, zKpc: number): number {
  const dx = xKpc - GALACTIC_CENTRE_X_KPC;
  const dy = yKpc;
  const rGal = Math.hypot(dx, dy);
  if (rGal > 8.5) return 0;

  // Near bar axis vector from GC toward Quadrant I is (-cos 27 deg, +sin 27 deg)
  const xBar = -dx * COS_BAR_ANGLE + dy * SIN_BAR_ANGLE;
  const yBar = -dx * SIN_BAR_ANGLE - dy * COS_BAR_ANGLE;

  const { x0, y0, z0, rCut } = BAR_SCALE_LENGTHS_KPC;
  const nx = xBar / x0;
  const ny = yBar / y0;
  const nz = zKpc / z0;
  const rEllSq = nx * nx + ny * ny;
  const rBoxSq = Math.sqrt(rEllSq * rEllSq + nz * nz * nz * nz);

  const radialCutoff =
    rGal <= rCut
      ? 1.0
      : Math.exp(-0.5 * Math.pow((rGal - rCut) / BAR_OUTER_TAPER_SCALE_KPC, 2));

  return BAR_CENTRAL_TO_LOCAL_RATIO * Math.exp(-0.5 * rBoxSq) * radialCutoff;
}

/** Computes the Robin et al. (2022) flaring thin-disc vertical scale height z0(R) in kpc. */
export function evaluateThinDiscFlareScaleHeightKpc(rGalKpc: number): number {
  const { thinScaleHeightLocalKpc, flareStartKpc, flareRatePerKpc } = BESANCON_DISC_PARAMS;
  if (rGalKpc <= flareStartKpc) {
    return thinScaleHeightLocalKpc;
  }
  return thinScaleHeightLocalKpc + flareRatePerKpc * (rGalKpc - flareStartKpc);
}

/**
 * Computes the outer Galactic plane warp z_warp(R, beta) in kpc beyond R > 8.5 kpc
 * (strictly 0 inside R <= 8.5 kpc so the inner disc remains midplane-symmetric).
 */
export function evaluateGalacticWarpKpc(rGalKpc: number, betaRad: number): number {
  const { warpStartKpc, warpAmplitudeKpc, warpExponent } = BESANCON_DISC_PARAMS;
  if (rGalKpc <= warpStartKpc) {
    return 0;
  }
  return warpAmplitudeKpc * Math.pow(rGalKpc - warpStartKpc, warpExponent) * Math.sin(betaRad);
}

/** Evaluates Robin et al. (2022) Besancon thin and thick stellar disc densities normalised to 1.0 at Sol. */
export function evaluateRobin2022DiscDensity(
  xKpc: number,
  yKpc: number,
  zKpc: number,
): RobinDiscDensity {
  const { rGalKpc, betaRad } = evaluateGalactocentricPolar(xKpc, yKpc);
  const {
    thinScaleLengthKpc,
    thinHoleScaleKpc,
    thickScaleLengthKpc,
    thickScaleHeightKpc,
    thickLocalRatio,
    truncationStartKpc,
    truncationEndKpc,
  } = BESANCON_DISC_PARAMS;

  const truncation = 1 - smoothstep(truncationStartKpc, truncationEndKpc, rGalKpc);
  if (truncation <= 0) {
    return { thin: 0, thick: 0, total: 0 };
  }

  const thinRadialRaw = Math.max(
    0,
    Math.exp(-rGalKpc / thinScaleLengthKpc) - Math.exp(-rGalKpc / thinHoleScaleKpc),
  );
  const thinRadial = thinRadialRaw / THIN_DISC_LOCAL_RADIAL_VALUE;
  const thinZ0 = evaluateThinDiscFlareScaleHeightKpc(rGalKpc);
  const zWarp = evaluateGalacticWarpKpc(rGalKpc, betaRad);
  const thin = truncation * thinRadial * sechSquared((zKpc - zWarp) / thinZ0);

  const thickRadial = Math.exp(-(rGalKpc - GALACTIC_CENTRE_X_KPC) / thickScaleLengthKpc);
  const thick = truncation * thickLocalRatio * thickRadial * sechSquared(zKpc / thickScaleHeightKpc);

  return {
    thin,
    thick,
    total: thin + thick,
  };
}

/** Computes Reid et al. (2019) arm Gaussian half-width w(R) = 0.18 + 0.035 * (R - 4.0) kpc. */
export function computeSpiralArmWidthKpc(rGalKpc: number): number {
  return Math.max(0.12, 0.18 + 0.035 * (rGalKpc - 4.0));
}

/** Evaluates Reid et al. (2019) Table 2 log-periodic radius R(beta) in kpc for an arm locus. */
export function evaluateSpiralArmRadiusKpc(
  arm: ReidSpiralArmDefinition,
  betaUnwrappedDeg: number,
): number {
  const { betaRefDeg, rRefKpc, psiLessDeg, psiGreaterDeg, kinkEndDeg, psiFarDeg } = arm;
  if (betaUnwrappedDeg <= betaRefDeg) {
    const deltaRad = (betaUnwrappedDeg - betaRefDeg) * DEG_TO_RAD;
    return rRefKpc * Math.exp(-deltaRad * Math.tan(psiLessDeg * DEG_TO_RAD));
  }

  if (kinkEndDeg !== undefined && psiFarDeg !== undefined && betaUnwrappedDeg > kinkEndDeg) {
    const seg1Rad = (kinkEndDeg - betaRefDeg) * DEG_TO_RAD;
    const seg2Rad = (betaUnwrappedDeg - kinkEndDeg) * DEG_TO_RAD;
    const exponent =
      seg1Rad * Math.tan(psiGreaterDeg * DEG_TO_RAD) +
      seg2Rad * Math.tan(psiFarDeg * DEG_TO_RAD);
    return rRefKpc * Math.exp(-exponent);
  }

  const deltaRad = (betaUnwrappedDeg - betaRefDeg) * DEG_TO_RAD;
  return rRefKpc * Math.exp(-deltaRad * Math.tan(psiGreaterDeg * DEG_TO_RAD));
}

function getEffectivePitchRad(arm: ReidSpiralArmDefinition, betaUnwrappedDeg: number): number {
  if (betaUnwrappedDeg <= arm.betaRefDeg) {
    return arm.psiLessDeg * DEG_TO_RAD;
  }
  if (
    arm.kinkEndDeg !== undefined &&
    arm.psiFarDeg !== undefined &&
    betaUnwrappedDeg > arm.kinkEndDeg
  ) {
    return arm.psiFarDeg * DEG_TO_RAD;
  }
  return arm.psiGreaterDeg * DEG_TO_RAD;
}

function evaluateSpurAzimuthWeight(arm: ReidSpiralArmDefinition, betaDeg: number): number {
  if (!arm.isSpur || !arm.spurWindowDeg) {
    return 1.0;
  }
  const [a0, a1, a2, a3] = arm.spurWindowDeg;
  return smoothstep(a0, a1, betaDeg) * (1 - smoothstep(a2, a3, betaDeg));
}

/**
 * Evaluates smooth Reid et al. (2019) Table 2 spiral-arm stellar and midplane gas overdensities
 * with zero procedural sin/cos noise modulation.
 */
export function evaluateReid2019SpiralArmEnhancement(
  xKpc: number,
  yKpc: number,
  zKpc: number,
): ReidSpiralArmEvaluation {
  const { rGalKpc, betaDeg, betaRad } = evaluateGalactocentricPolar(xKpc, yKpc);

  const innerEnvelope = smoothstep(2.8, 4.2, rGalKpc);
  const outerTruncation =
    1 - smoothstep(BESANCON_DISC_PARAMS.truncationStartKpc, BESANCON_DISC_PARAMS.truncationEndKpc, rGalKpc);
  const radialEnvelope = innerEnvelope * outerTruncation;

  if (radialEnvelope <= 0) {
    return {
      stellarEnhancement: 0,
      gasArmDensity: 0,
      nearestArmId: null,
      minArmOffsetKpc: Number.POSITIVE_INFINITY,
    };
  }

  const zWarp = evaluateGalacticWarpKpc(rGalKpc, betaRad);
  const zOffset = zKpc - zWarp;
  const stellarZScale = 0.14 + 0.02 * Math.max(0, rGalKpc - BESANCON_DISC_PARAMS.flareStartKpc);
  const gasZScale = 0.095 + 0.015 * Math.max(0, rGalKpc - BESANCON_DISC_PARAMS.flareStartKpc);
  const stellarVertical = sechSquared(zOffset / stellarZScale);
  const gasVertical = sechSquared(zOffset / gasZScale);

  let maxArmSignal = 0;
  let sumArmSignal = 0;
  let nearestArmId: ReidSpiralArmDefinition['id'] | null = null;
  let minArmOffsetKpc = Number.POSITIVE_INFINITY;

  for (const arm of REID_2019_SPIRAL_ARMS) {
    const spurWeight = evaluateSpurAzimuthWeight(arm, betaDeg);
    if (spurWeight <= 0) continue;

    const minTurn = arm.isSpur ? 0 : -1;
    const maxTurn = arm.isSpur ? 0 : 1;

    for (let turn = minTurn; turn <= maxTurn; turn++) {
      const betaUnwrapped = betaDeg + turn * 360;
      const rArm = evaluateSpiralArmRadiusKpc(arm, betaUnwrapped);
      if (rArm < 2.2 || rArm > 22.0) continue;

      const pitchRad = getEffectivePitchRad(arm, betaUnwrapped);
      const perpOffset = Math.abs(rGalKpc - rArm) * Math.cos(pitchRad);
      if (perpOffset < minArmOffsetKpc) {
        minArmOffsetKpc = perpOffset;
        nearestArmId = arm.id;
      }

      const width = computeSpiralArmWidthKpc(rArm);
      const gaussian = Math.exp(-0.5 * Math.pow(perpOffset / width, 2));
      const weighted = gaussian * arm.relativeStrength * spurWeight;
      sumArmSignal += weighted;
      if (weighted > maxArmSignal) {
        maxArmSignal = weighted;
      }
    }
  }

  const combinedProfile = Math.min(1.25, 0.7 * maxArmSignal + 0.3 * sumArmSignal);
  return {
    stellarEnhancement: radialEnvelope * stellarVertical * combinedProfile,
    gasArmDensity: radialEnvelope * gasVertical * combinedProfile,
    nearestArmId,
    minArmOffsetKpc,
  };
}

export interface FarDiscColumnXY {
  readonly xBarNormSq: number;
  readonly barRadialCutoff: number;
  readonly truncation: number;
  readonly thinRadial: number;
  readonly thinZ0: number;
  readonly zWarp: number;
  readonly thickRadial: number;
  readonly radialEnvelope: number;
  readonly combinedSpiralProfile: number;
  readonly stellarZScale: number;
  readonly gasZScale: number;
}

/**
 * Precomputes all Z-independent bar, disc, warp, flare, and Reid (2019) spiral-arm factors
 * at (xKpc, yKpc) so 3D volumetric synthesis evaluates Z slices at ~24x higher throughput.
 */
export function evaluateFarDiscColumnXY(xKpc: number, yKpc: number): FarDiscColumnXY {
  const dx = xKpc - GALACTIC_CENTRE_X_KPC;
  const dy = yKpc;
  const rGalKpc = Math.hypot(dx, dy);
  const betaRad = Math.atan2(yKpc, -dx);
  const betaDeg = betaRad * RAD_TO_DEG;

  let xBarNormSq = 0;
  let barRadialCutoff = 0;
  if (rGalKpc <= 8.5) {
    const xBar = -dx * COS_BAR_ANGLE + dy * SIN_BAR_ANGLE;
    const yBar = -dx * SIN_BAR_ANGLE - dy * COS_BAR_ANGLE;
    const nx = xBar / BAR_SCALE_LENGTHS_KPC.x0;
    const ny = yBar / BAR_SCALE_LENGTHS_KPC.y0;
    xBarNormSq = nx * nx + ny * ny;
    barRadialCutoff =
      rGalKpc <= BAR_SCALE_LENGTHS_KPC.rCut
        ? 1.0
        : Math.exp(
            -0.5 *
              Math.pow((rGalKpc - BAR_SCALE_LENGTHS_KPC.rCut) / BAR_OUTER_TAPER_SCALE_KPC, 2),
          );
  }

  const {
    thinScaleLengthKpc,
    thinHoleScaleKpc,
    thickScaleLengthKpc,
    flareStartKpc,
    truncationStartKpc,
    truncationEndKpc,
  } = BESANCON_DISC_PARAMS;

  const truncation = 1 - smoothstep(truncationStartKpc, truncationEndKpc, rGalKpc);
  const thinRadialRaw = Math.max(
    0,
    Math.exp(-rGalKpc / thinScaleLengthKpc) - Math.exp(-rGalKpc / thinHoleScaleKpc),
  );
  const thinRadial = thinRadialRaw / THIN_DISC_LOCAL_RADIAL_VALUE;
  const thinZ0 = evaluateThinDiscFlareScaleHeightKpc(rGalKpc);
  const zWarp = evaluateGalacticWarpKpc(rGalKpc, betaRad);
  const thickRadial = Math.exp(-(rGalKpc - GALACTIC_CENTRE_X_KPC) / thickScaleLengthKpc);

  const radialEnvelope = smoothstep(2.8, 4.2, rGalKpc) * truncation;
  let combinedSpiralProfile = 0;
  if (radialEnvelope > 0) {
    let maxArmSignal = 0;
    let sumArmSignal = 0;
    for (const arm of REID_2019_SPIRAL_ARMS) {
      const spurWeight = evaluateSpurAzimuthWeight(arm, betaDeg);
      if (spurWeight <= 0) continue;
      const minTurn = arm.isSpur ? 0 : -1;
      const maxTurn = arm.isSpur ? 0 : 1;
      for (let turn = minTurn; turn <= maxTurn; turn++) {
        const betaUnwrapped = betaDeg + turn * 360;
        const rArm = evaluateSpiralArmRadiusKpc(arm, betaUnwrapped);
        if (rArm < 2.2 || rArm > 22.0) continue;
        const pitchRad = getEffectivePitchRad(arm, betaUnwrapped);
        const perpOffset = Math.abs(rGalKpc - rArm) * Math.cos(pitchRad);
        const width = computeSpiralArmWidthKpc(rArm);
        const gaussian = Math.exp(-0.5 * Math.pow(perpOffset / width, 2));
        const weighted = gaussian * arm.relativeStrength * spurWeight;
        sumArmSignal += weighted;
        if (weighted > maxArmSignal) {
          maxArmSignal = weighted;
        }
      }
    }
    combinedSpiralProfile = Math.min(1.25, 0.7 * maxArmSignal + 0.3 * sumArmSignal);
  }

  const flareExcess = Math.max(0, rGalKpc - flareStartKpc);
  return {
    xBarNormSq,
    barRadialCutoff,
    truncation,
    thinRadial,
    thinZ0,
    zWarp,
    thickRadial,
    radialEnvelope,
    combinedSpiralProfile,
    stellarZScale: 0.14 + 0.02 * flareExcess,
    gasZScale: 0.095 + 0.015 * flareExcess,
  };
}

/** Evaluates the combined far-disc model at zKpc from a precomputed XY column descriptor. */
export function evaluateFarDiscAtZ(column: FarDiscColumnXY, zKpc: number): FarDiscModelEvaluation {
  let bar = 0;
  if (column.barRadialCutoff > 0) {
    const nz = zKpc / BAR_SCALE_LENGTHS_KPC.z0;
    const rBoxSq = Math.sqrt(column.xBarNormSq * column.xBarNormSq + nz * nz * nz * nz);
    bar = BAR_CENTRAL_TO_LOCAL_RATIO * Math.exp(-0.5 * rBoxSq) * column.barRadialCutoff;
  }

  if (column.truncation <= 0) {
    return { stars: bar, gas: 0, bar, disc: 0, spiralStars: 0 };
  }

  const zOffset = zKpc - column.zWarp;
  const thin = column.truncation * column.thinRadial * sechSquared(zOffset / column.thinZ0);
  const thick =
    column.truncation *
    BESANCON_DISC_PARAMS.thickLocalRatio *
    column.thickRadial *
    sechSquared(zKpc / BESANCON_DISC_PARAMS.thickScaleHeightKpc);
  const disc = thin + thick;

  let spiralStars = 0;
  let gas = 0;
  if (column.radialEnvelope > 0 && column.combinedSpiralProfile > 0) {
    const factor = column.radialEnvelope * column.combinedSpiralProfile;
    const stellarEnhancement = factor * sechSquared(zOffset / column.stellarZScale);
    spiralStars = thin * 0.45 * stellarEnhancement;
    gas = factor * sechSquared(zOffset / column.gasZScale);
  }

  return {
    stars: bar + disc + spiralStars,
    gas,
    bar,
    disc,
    spiralStars,
  };
}

/**
 * Evaluates the combined peer-reviewed Galactic astrophysical model (Wegg 2015 bar +
 * Robin 2022 Besancon thin/thick discs + Reid 2019 Table 2 spiral-arm ridges).
 */
export function evaluateFarDiscAstrophysicalModel(
  xKpc: number,
  yKpc: number,
  zKpc: number,
): FarDiscModelEvaluation {
  const bar = evaluateWegg2015BarDensity(xKpc, yKpc, zKpc);
  const discEval = evaluateRobin2022DiscDensity(xKpc, yKpc, zKpc);
  const spiralEval = evaluateReid2019SpiralArmEnhancement(xKpc, yKpc, zKpc);

  const spiralStars = discEval.thin * 0.45 * spiralEval.stellarEnhancement;
  const stars = bar + discEval.total + spiralStars;

  return {
    stars,
    gas: spiralEval.gasArmDensity,
    bar,
    disc: discEval.total,
    spiralStars,
  };
}
