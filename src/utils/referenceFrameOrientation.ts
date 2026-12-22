import { DEG_TO_RAD } from '../config/galacticConstants';
import {
  GALACTIC_FRAME,
  MACRO_GALAXY_FRAME,
  PLANETARY_FRAME,
  SYSTEM_FRAME,
} from '../config/referenceFrames';
import { EARTH_OBLIQUITY_DEG } from './astroCoordinates';

export {
  DEFAULT_CROSS_SCALE_CHOREOGRAPHY_CONFIG,
  computeCrossScaleArrivalFade,
  computeCrossScaleDepartureFade,
  computeCrossScaleOrbitAttenuation,
  computeCrossScalePreviewHandoffOpacity,
  computeCrossScaleSceneScale,
  computeCrossScaleStageDurations,
  computePlanePreviewMaxRadius,
  evaluateWindowedProgress,
  normaliseWindowProgress,
  type CrossScaleChoreographyConfig,
  type CrossScaleStageDurations,
} from './crossScaleChoreographyMath';

/** Hierarchical spatial reference frame scale. */
export type SpatialScale = 'galaxy' | 'neighbourhood' | 'system' | 'planet';

/** J2000 inclination between the Galactic Plane and the Solar System Ecliptic, in degrees. */
export const GALACTIC_TO_ECLIPTIC_TILT_DEG = SYSTEM_FRAME.planeInclinationDeg ?? 60.19;

/** Default planetary axial obliquity in degrees (Earth's J2000 obliquity). */
export const DEFAULT_PLANETARY_OBLIQUITY_DEG =
  PLANETARY_FRAME.planeInclinationDeg ?? EARTH_OBLIQUITY_DEG;

/** Optional per-target orbital or axial plane orientation metadata in degrees. */
export interface TargetPlaneMetadata {
  readonly inclinationDeg?: number;
  readonly ascendingNodeDeg?: number;
  readonly axialTiltDeg?: number;
  readonly obliquityDeg?: number;
}

/** Resolved cross-scale plane orientation descriptor in radians with unit tilt axis. */
export interface ReferencePlaneDescriptor {
  readonly inclinationRad: number;
  readonly ascendingNodeRad: number;
  readonly tiltAxis: readonly [number, number, number];
}

const SCALE_RANK: Readonly<Record<SpatialScale, number>> = {
  galaxy: 0,
  neighbourhood: 1,
  system: 2,
  planet: 3,
};

/** Authoritative mapping from `SpatialScale` to its `ReferenceFrame` configuration. */
export const FRAME_BY_SCALE = {
  galaxy: MACRO_GALAXY_FRAME,
  neighbourhood: GALACTIC_FRAME,
  system: SYSTEM_FRAME,
  planet: PLANETARY_FRAME,
} as const;

const CUMULATIVE_TILT_DEG: Readonly<Record<SpatialScale, number>> = {
  galaxy: MACRO_GALAXY_FRAME.planeInclinationDeg ?? 0,
  neighbourhood: GALACTIC_FRAME.planeInclinationDeg ?? 0,
  system: GALACTIC_TO_ECLIPTIC_TILT_DEG,
  planet: GALACTIC_TO_ECLIPTIC_TILT_DEG + DEFAULT_PLANETARY_OBLIQUITY_DEG,
};

/** Returns the authoritative reference frame radius for `scope` from `ReferenceFrame` configs. */
export function getReferenceFrameRadius(scope: SpatialScale): number {
  return FRAME_BY_SCALE[scope].radius;
}

/**
 * Returns the hierarchical numeric rank of a spatial scale (`galaxy: 0`, `neighbourhood: 1`, `system: 2`, `planet: 3`).
 */
export function getScaleRank(scope: SpatialScale): number {
  return SCALE_RANK[scope];
}

/**
 * Computes the signed orbital-plane tilt angle in radians when transitioning from
 * `fromScope` to `toScope`.
 */
export function getCrossScaleTiltRad(
  fromScope: SpatialScale,
  toScope: SpatialScale,
): number {
  if (fromScope === toScope) {
    return 0;
  }
  return (CUMULATIVE_TILT_DEG[toScope] - CUMULATIVE_TILT_DEG[fromScope]) * DEG_TO_RAD;
}

function pickNonZeroOverrideDeg(targetMetadata?: TargetPlaneMetadata): number | undefined {
  if (!targetMetadata) return undefined;
  const candidates = [
    targetMetadata.axialTiltDeg,
    targetMetadata.obliquityDeg,
    targetMetadata.inclinationDeg,
  ];
  for (let i = 0; i < candidates.length; i++) {
    const val = candidates[i];
    if (typeof val === 'number' && Number.isFinite(val) && val !== 0) {
      return val;
    }
  }
  return undefined;
}

/**
 * Resolves the signed cross-scale reference plane tilt, ascending node, and unit tilt axis
 * from frame defaults and optional target-specific orientation metadata.
 */
export function resolveTargetReferencePlane(
  fromScope: SpatialScale,
  toScope: SpatialScale,
  targetMetadata?: TargetPlaneMetadata,
): ReferencePlaneDescriptor {
  if (fromScope === toScope) {
    return { inclinationRad: 0, ascendingNodeRad: 0, tiltAxis: [1, 0, 0] };
  }

  const overrideDeg = pickNonZeroOverrideDeg(targetMetadata);
  const galaxyDeg = FRAME_BY_SCALE.galaxy.planeInclinationDeg ?? 0;
  const neighbourhoodDeg = FRAME_BY_SCALE.neighbourhood.planeInclinationDeg ?? 0;
  let systemStepDeg = FRAME_BY_SCALE.system.planeInclinationDeg ?? GALACTIC_TO_ECLIPTIC_TILT_DEG;
  let planetStepDeg = FRAME_BY_SCALE.planet.planeInclinationDeg ?? DEFAULT_PLANETARY_OBLIQUITY_DEG;

  if (overrideDeg !== undefined) {
    if (fromScope === 'planet' || toScope === 'planet') {
      planetStepDeg = overrideDeg;
    } else if (fromScope === 'system' || toScope === 'system') {
      systemStepDeg = overrideDeg;
    }
  }

  const cumulativeDeg = (scope: SpatialScale): number => {
    if (scope === 'galaxy') return galaxyDeg;
    if (scope === 'neighbourhood') return neighbourhoodDeg;
    if (scope === 'system') return neighbourhoodDeg + systemStepDeg;
    return neighbourhoodDeg + systemStepDeg + planetStepDeg;
  };

  const childScale = getScaleRank(toScope) > getScaleRank(fromScope) ? toScope : fromScope;
  const defaultNodeDeg = FRAME_BY_SCALE[childScale].planeAscendingNodeDeg ?? 0;
  const nodeDeg =
    typeof targetMetadata?.ascendingNodeDeg === 'number' &&
    Number.isFinite(targetMetadata.ascendingNodeDeg)
      ? targetMetadata.ascendingNodeDeg
      : defaultNodeDeg;
  const ascendingNodeRad = nodeDeg * DEG_TO_RAD;

  return {
    inclinationRad: (cumulativeDeg(toScope) - cumulativeDeg(fromScope)) * DEG_TO_RAD,
    ascendingNodeRad,
    tiltAxis: [Math.cos(ascendingNodeRad), Math.sin(ascendingNodeRad), 0],
  };
}
