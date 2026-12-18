import * as THREE from 'three';
import { MACRO_GALAXY_FRAME } from '../../../config/referenceFrames';
import { useCameraStore, type SavedGalaxyCameraPose } from '../../../stores/useCameraStore';
import { useSettingsStore } from '../../../stores/useSettingsStore';
import { resolvePositiveFiniteDistance } from './cameraControllerUtils';

export type GalaxyPoseMode = 'landing' | 'solar-quadrant';

export interface GalaxyLandingPose {
  readonly position: readonly [number, number, number];
  readonly target: readonly [number, number, number];
  readonly up: readonly [number, number, number];
  readonly zoom: number;
  readonly fov: number;
  readonly distance: number;
}

export interface ResolveGalaxyLandingPoseOptions {
  readonly saved?: SavedGalaxyCameraPose | null;
  readonly poseMode?: GalaxyPoseMode;
  readonly target?: readonly [number, number, number];
  readonly distance?: number;
}

const DEG_TO_RAD = Math.PI / 180;
const ZERO_AXIS_LENGTH_SQ_EPSILON = 1e-6;
const TARGET_MATCH_EPSILON = 0.05;
const DEFAULT_GALAXY_UP: readonly [number, number, number] = [0, 0, 1];
const SOLAR_QUADRANT_TARGET: readonly [number, number, number] = [0.4, 0.2, 0.0];
const SOLAR_QUADRANT_DISTANCE_KPC = 10.5;
const SOLAR_QUADRANT_AZIMUTH_DEG = 24;
const SOLAR_QUADRANT_ELEVATION_DEG = 34;

const DEFAULT_LANDING_TARGET: readonly [number, number, number] = [
  MACRO_GALAXY_FRAME.camera.defaultTarget[0],
  MACRO_GALAXY_FRAME.camera.defaultTarget[1],
  MACRO_GALAXY_FRAME.camera.defaultTarget[2],
];

const DEFAULT_LANDING_POSITION: readonly [number, number, number] = MACRO_GALAXY_FRAME.camera
  .defaultPosition
  ? [
      MACRO_GALAXY_FRAME.camera.defaultPosition[0],
      MACRO_GALAXY_FRAME.camera.defaultPosition[1],
      MACRO_GALAXY_FRAME.camera.defaultPosition[2],
    ]
  : [-3.8, -24.0, 12.0];

const DEFAULT_LANDING_DISTANCE_KPC = Math.hypot(
  DEFAULT_LANDING_POSITION[0] - DEFAULT_LANDING_TARGET[0],
  DEFAULT_LANDING_POSITION[1] - DEFAULT_LANDING_TARGET[1],
  DEFAULT_LANDING_POSITION[2] - DEFAULT_LANDING_TARGET[2],
);

/**
 * Computes a Galactic-frame camera pose from spherical azimuth (deg from -Y) and elevation (deg above XY).
 */
export function computeGalaxyPoseFromSpherical(
  target: readonly [number, number, number],
  distance: number,
  azimuthDeg: number,
  elevationDeg: number,
  fov: number = MACRO_GALAXY_FRAME.camera.baseFov,
): GalaxyLandingPose {
  const safeDistance = resolvePositiveFiniteDistance(distance) ?? DEFAULT_LANDING_DISTANCE_KPC;
  const azRad = azimuthDeg * DEG_TO_RAD;
  const elRad = elevationDeg * DEG_TO_RAD;
  const rXy = safeDistance * Math.cos(elRad);
  const dx = -rXy * Math.sin(azRad);
  const dy = -rXy * Math.cos(azRad);
  const dz = safeDistance * Math.sin(elRad);

  return {
    position: [target[0] + dx, target[1] + dy, target[2] + dz],
    target: [target[0], target[1], target[2]],
    up: DEFAULT_GALAXY_UP,
    zoom: 1,
    fov,
    distance: safeDistance,
  };
}

/**
 * Canonical macro /galaxy landing pose framing the Milky Way disc and Galactic Centre at 28.0 kpc.
 */
export const GALAXY_LANDING_POSE: GalaxyLandingPose = {
  position: DEFAULT_LANDING_POSITION,
  target: DEFAULT_LANDING_TARGET,
  up: DEFAULT_GALAXY_UP,
  zoom: 1,
  fov: MACRO_GALAXY_FRAME.camera.baseFov,
  distance: DEFAULT_LANDING_DISTANCE_KPC,
};

/**
 * Canonical Solar Quadrant /galaxy landing pose used when navigating up via the Galaxy breadcrumb.
 */
export const GALAXY_SOLAR_QUADRANT_POSE: GalaxyLandingPose = computeGalaxyPoseFromSpherical(
  SOLAR_QUADRANT_TARGET,
  SOLAR_QUADRANT_DISTANCE_KPC,
  SOLAR_QUADRANT_AZIMUTH_DEG,
  SOLAR_QUADRANT_ELEVATION_DEG,
  MACRO_GALAXY_FRAME.camera.baseFov,
);

function resolveUnitUpVector(
  up: readonly [number, number, number] | undefined,
): readonly [number, number, number] {
  if (!up) return DEFAULT_GALAXY_UP;
  const upVec = new THREE.Vector3(up[0], up[1], up[2]);
  if (upVec.lengthSq() < ZERO_AXIS_LENGTH_SQ_EPSILON) {
    return DEFAULT_GALAXY_UP;
  }
  upVec.normalize();
  return [upVec.x, upVec.y, upVec.z];
}

function resolveUnitDirectionOrFallback(
  direction: readonly [number, number, number] | undefined,
  fallbackFromPose: GalaxyLandingPose,
): THREE.Vector3 {
  if (direction) {
    const dirVec = new THREE.Vector3(direction[0], direction[1], direction[2]);
    if (dirVec.lengthSq() >= ZERO_AXIS_LENGTH_SQ_EPSILON) {
      return dirVec.normalize();
    }
  }
  const baseDir = new THREE.Vector3(
    fallbackFromPose.position[0] - fallbackFromPose.target[0],
    fallbackFromPose.position[1] - fallbackFromPose.target[1],
    fallbackFromPose.position[2] - fallbackFromPose.target[2],
  );
  if (baseDir.lengthSq() >= ZERO_AXIS_LENGTH_SQ_EPSILON) {
    return baseDir.normalize();
  }
  return new THREE.Vector3(0, -1, 1).normalize();
}

function buildPoseFromDirection(
  target: readonly [number, number, number],
  distance: number,
  direction: THREE.Vector3,
  up: readonly [number, number, number],
): GalaxyLandingPose {
  return {
    position: [
      target[0] + direction.x * distance,
      target[1] + direction.y * distance,
      target[2] + direction.z * distance,
    ],
    target: [target[0], target[1], target[2]],
    up,
    zoom: 1,
    fov: MACRO_GALAXY_FRAME.camera.baseFov,
    distance,
  };
}

/**
 * Resolves the target landing pose for /galaxy scene mounts, breadcrumb returns, saved poses, and search framing.
 */
export function resolveGalaxyLandingPose(
  options: ResolveGalaxyLandingPoseOptions = {},
): GalaxyLandingPose {
  const cameraStore = useCameraStore.getState();
  const pendingSearchFrame = cameraStore.pendingSearchFrame;

  if (pendingSearchFrame) {
    const frameTarget: [number, number, number] = [
      pendingSearchFrame.target[0],
      pendingSearchFrame.target[1],
      pendingSearchFrame.target[2],
    ];
    if (pendingSearchFrame.unlockOrthographic) {
      const settings = useSettingsStore.getState();
      if (settings.projection === 'top-down') {
        settings.setProjection('3d');
      }
      if (cameraStore.isLocked || cameraStore.mode === 'orthographic') {
        cameraStore.setLocked(false);
      }
    }
    cameraStore.clearSearchFrame();
    const safeDist =
      resolvePositiveFiniteDistance(pendingSearchFrame.distance) ?? GALAXY_LANDING_POSE.distance;
    const dirVec = resolveUnitDirectionOrFallback(pendingSearchFrame.direction, GALAXY_LANDING_POSE);
    return buildPoseFromDirection(
      frameTarget,
      safeDist,
      dirVec,
      resolveUnitUpVector(pendingSearchFrame.up),
    );
  }

  const poseMode: GalaxyPoseMode = options.poseMode ?? 'landing';
  const basePose = poseMode === 'solar-quadrant' ? GALAXY_SOLAR_QUADRANT_POSE : GALAXY_LANDING_POSE;
  const saved = options.saved !== undefined ? options.saved : cameraStore.savedGalaxyCamera;

  if (poseMode !== 'solar-quadrant' && saved && options.distance === undefined) {
    const targetMatches =
      options.target === undefined ||
      Math.hypot(
        saved.target[0] - options.target[0],
        saved.target[1] - options.target[1],
        saved.target[2] - options.target[2],
      ) < TARGET_MATCH_EPSILON;
    if (targetMatches) {
      const savedDist = Math.hypot(
        saved.position[0] - saved.target[0],
        saved.position[1] - saved.target[1],
        saved.position[2] - saved.target[2],
      );
      return {
        position: [saved.position[0], saved.position[1], saved.position[2]],
        target: [saved.target[0], saved.target[1], saved.target[2]],
        up: resolveUnitUpVector(saved.up),
        zoom: Number.isFinite(saved.zoom) && saved.zoom > 0 ? saved.zoom : 1,
        fov: MACRO_GALAXY_FRAME.camera.baseFov,
        distance:
          resolvePositiveFiniteDistance(savedDist) ??
          resolvePositiveFiniteDistance(saved.focalDistance) ??
          basePose.distance,
      };
    }
  }

  if (options.target === undefined && options.distance === undefined) {
    return basePose;
  }

  const resolvedTarget: [number, number, number] = options.target
    ? [options.target[0], options.target[1], options.target[2]]
    : [basePose.target[0], basePose.target[1], basePose.target[2]];
  const resolvedDist = resolvePositiveFiniteDistance(options.distance) ?? basePose.distance;
  const dirVec = resolveUnitDirectionOrFallback(undefined, basePose);
  return buildPoseFromDirection(resolvedTarget, resolvedDist, dirVec, basePose.up);
}
