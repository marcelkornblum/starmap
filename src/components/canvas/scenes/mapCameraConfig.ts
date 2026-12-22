import type * as THREE from 'three';
import { MACRO_GALAXY_FRAME } from '../../../config/referenceFrames';
import {
  useCameraStore,
  type SavedGalaxyCameraPose,
  type SavedNeighbourhoodCameraPose,
} from '../../../stores/useCameraStore';
import {
  type CameraPoseSnapshot,
  type OrbitControlsLike,
  resolvePositiveFiniteDistance,
} from './cameraControllerUtils';
import {
  DEFAULT_GALAXY_MAX_PAN_RADIUS_KPC,
  GALAXY_MAX_DISTANCE_KPC,
  clampGalaxyCameraDistance,
  clampGalaxyPanAndDistance,
  syncGalaxyControlsConstraints,
} from './galaxyCameraClamp';
import {
  type GalaxyPoseMode,
  type MapLandingPose,
  resolveGalaxyLandingPose,
  resolveNeighbourhoodLandingPose,
} from './mapLandingPoses';

export type MapCameraScale = 'galaxy' | 'neighbourhood';

export interface MapControlsLike extends OrbitControlsLike {
  minDistance?: number;
  maxDistance?: number;
  saveState?: () => void;
  reset?: () => void;
}

export interface ResolveMapLandingPoseParams {
  readonly saved: SavedGalaxyCameraPose | SavedNeighbourhoodCameraPose | null;
  readonly poseMode: GalaxyPoseMode;
  readonly target: readonly [number, number, number] | undefined;
  readonly distance: number | undefined;
  readonly hasExplicitCenter: boolean;
  readonly consumePendingSearchFrame: boolean;
}

export interface MapCameraScaleConfig {
  readonly scale: MapCameraScale;
  readonly defaultHasExplicitCenter: boolean;
  readonly defaultTarget: readonly [number, number, number];
  readonly recenterWhenNoExplicitCenter: boolean;
  readonly consumeSearchFrameOnArrival: boolean;
  readonly resetControlsWithoutDamping: boolean;
  readonly usePoseTransitionForDistance: boolean;
  readonly defaultSearchFrameDistance?: number;
  readonly readSavedPose: () => SavedGalaxyCameraPose | SavedNeighbourhoodCameraPose | null;
  readonly writeSavedPose: (snapshot: CameraPoseSnapshot) => void;
  readonly normalizeDistance: (distance?: number) => number | undefined;
  readonly syncControlsConstraints?: (controls?: MapControlsLike) => void;
  readonly clampCameraAndControls?: (
    camera: THREE.Camera,
    controls: MapControlsLike | undefined,
    maxPanRadius?: number,
  ) => boolean;
  readonly resolveLandingPose: (params: ResolveMapLandingPoseParams) => MapLandingPose;
}

export const GALAXY_MAP_CAMERA_CONFIG: MapCameraScaleConfig = {
  scale: 'galaxy',
  defaultHasExplicitCenter: false,
  defaultTarget: MACRO_GALAXY_FRAME.camera.defaultTarget,
  recenterWhenNoExplicitCenter: true,
  consumeSearchFrameOnArrival: false,
  resetControlsWithoutDamping: true,
  usePoseTransitionForDistance: true,
  defaultSearchFrameDistance: GALAXY_MAX_DISTANCE_KPC,
  readSavedPose: () => useCameraStore.getState().savedGalaxyCamera,
  writeSavedPose: (snapshot) => {
    useCameraStore.getState().setSavedGalaxyCamera({
      position: snapshot.position,
      target: snapshot.target,
      up: snapshot.up,
      zoom: snapshot.zoom,
      focalDistance: snapshot.focalDistance,
    });
  },
  normalizeDistance: clampGalaxyCameraDistance,
  syncControlsConstraints: syncGalaxyControlsConstraints,
  clampCameraAndControls: (camera, controls, maxPanRadius) =>
    clampGalaxyPanAndDistance(
      camera,
      controls,
      maxPanRadius ?? DEFAULT_GALAXY_MAX_PAN_RADIUS_KPC,
    ),
  resolveLandingPose: ({ saved, poseMode, target, distance }) =>
    resolveGalaxyLandingPose({
      saved: saved as SavedGalaxyCameraPose | null,
      poseMode,
      target,
      distance,
    }),
};

export const NEIGHBOURHOOD_MAP_CAMERA_CONFIG: MapCameraScaleConfig = {
  scale: 'neighbourhood',
  defaultHasExplicitCenter: true,
  defaultTarget: [0, 0, 0],
  recenterWhenNoExplicitCenter: false,
  consumeSearchFrameOnArrival: true,
  resetControlsWithoutDamping: false,
  usePoseTransitionForDistance: false,
  readSavedPose: () => useCameraStore.getState().savedNeighbourhoodCamera,
  writeSavedPose: (snapshot) => {
    useCameraStore.getState().setSavedNeighbourhoodCamera({
      position: snapshot.position,
      target: snapshot.target,
      up: snapshot.up,
      zoom: snapshot.zoom,
      focalDistance: snapshot.focalDistance,
      centerKey: `${snapshot.target[0]},${snapshot.target[1]},${snapshot.target[2]}`,
    });
  },
  normalizeDistance: resolvePositiveFiniteDistance,
  resolveLandingPose: ({ saved, target, distance, hasExplicitCenter, consumePendingSearchFrame }) =>
    resolveNeighbourhoodLandingPose({
      saved: saved as SavedNeighbourhoodCameraPose | null,
      target: target ?? [0, 0, 0],
      distance,
      hasExplicitCenter,
      consumePendingSearchFrame,
    }),
};

export function getMapCameraScaleConfig(scale: MapCameraScale): MapCameraScaleConfig {
  return scale === 'galaxy' ? GALAXY_MAP_CAMERA_CONFIG : NEIGHBOURHOOD_MAP_CAMERA_CONFIG;
}
