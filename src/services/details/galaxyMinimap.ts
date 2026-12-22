import { PC_PER_KPC } from '../../config/galacticConstants';
import {
  GALAXY_SOLAR_QUADRANT_DISTANCE_KPC,
  GALAXY_SOLAR_QUADRANT_TARGET_KPC,
} from '../../config/galaxyPoseConstants';
import { MACRO_GALAXY_FRAME } from '../../config/referenceFrames';
import { SOL_REFERENCE_TARGET } from '../../config/referenceTargets';
import { getCachedReferenceBaselines } from '../../data/referenceBaselinesRepository';
import { formatSlugFallbackTitle } from '../../utils/starNaming';
import type { GalaxyPoseMode } from '../../utils/spatialRoute';
import type {
  MinimapOrientationSummary,
  SceneCameraUrlState,
} from './detailsNavigationTypes';

export interface BuildGalaxyMinimapOrientationInput {
  readonly poseMode: GalaxyPoseMode;
  readonly effectiveCenterId?: string;
  readonly resolvedCenterCoordinates?: readonly [number, number, number];
  readonly cameraState?: SceneCameraUrlState;
}

/**
 * Builds the `MinimapOrientationSummary` for `/galaxy` (`MACRO_GALAXY_FRAME`, `'kpc'` units).
 */
export const buildGalaxyMinimapOrientation = ({
  poseMode,
  effectiveCenterId,
  resolvedCenterCoordinates,
  cameraState,
}: BuildGalaxyMinimapOrientationInput): MinimapOrientationSummary => {
  const originName =
    getCachedReferenceBaselines()?.targets.sol.name ??
    formatSlugFallbackTitle(SOL_REFERENCE_TARGET.id);
  const anchorId = effectiveCenterId ?? MACRO_GALAXY_FRAME.id;
  const anchorName = effectiveCenterId
    ? (effectiveCenterId === SOL_REFERENCE_TARGET.id
        ? originName
        : formatSlugFallbackTitle(effectiveCenterId))
    : MACRO_GALAXY_FRAME.name;
  const defaultTarget =
    poseMode === 'solar-quadrant'
      ? GALAXY_SOLAR_QUADRANT_TARGET_KPC
      : MACRO_GALAXY_FRAME.camera.defaultTarget;
  const coordinatesPc = resolvedCenterCoordinates ?? defaultTarget;
  const resolvedDist =
    cameraState?.dist !== undefined
      ? cameraState.dist
      : poseMode === 'solar-quadrant'
        ? GALAXY_SOLAR_QUADRANT_DISTANCE_KPC
        : undefined;
  const solKpcCoordinates: readonly [number, number, number] = [
    SOL_REFERENCE_TARGET.coordinatesPc[0] / PC_PER_KPC,
    SOL_REFERENCE_TARGET.coordinatesPc[1] / PC_PER_KPC,
    SOL_REFERENCE_TARGET.coordinatesPc[2] / PC_PER_KPC,
  ];

  return {
    scope: 'galaxy',
    anchorId,
    anchorName,
    systemId: SOL_REFERENCE_TARGET.systemId,
    systemName: originName,
    coordinatesPc,
    distanceFromOriginPc: Number(
      Math.hypot(coordinatesPc[0], coordinatesPc[1], coordinatesPc[2]).toFixed(2),
    ),
    ...(cameraState?.az !== undefined ? { cameraAzimuthDeg: cameraState.az } : {}),
    ...(cameraState?.el !== undefined ? { cameraElevationDeg: cameraState.el } : {}),
    ...(resolvedDist !== undefined ? { cameraDistance: resolvedDist } : {}),
    focusedMarker: null,
    selectedMarkers: [],
    markers: [
      {
        id: SOL_REFERENCE_TARGET.id,
        name: originName,
        kind: 'star',
        role: 'origin',
        href: `/neighbourhood?center=${SOL_REFERENCE_TARGET.id}`,
        coordinatesPc: solKpcCoordinates,
        distanceFromOriginPc: 0,
      },
    ],
  };
};
