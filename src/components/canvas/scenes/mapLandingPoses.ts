import * as THREE from 'three';
import { DEG_TO_RAD, GALACTIC_UP } from '../../../config/galacticConstants';
import {
  GALAXY_SOLAR_QUADRANT_AZIMUTH_FROM_NEG_Y_DEG,
  GALAXY_SOLAR_QUADRANT_DISTANCE_KPC,
  GALAXY_SOLAR_QUADRANT_ELEVATION_DEG,
  GALAXY_SOLAR_QUADRANT_TARGET_KPC,
} from '../../../config/galaxyPoseConstants';
import { GALACTIC_FRAME, MACRO_GALAXY_FRAME } from '../../../config/referenceFrames';
import {
  useCameraStore,
  type SavedGalaxyCameraPose,
  type SavedNeighbourhoodCameraPose,
  type SearchFrameRequest,
} from '../../../stores/useCameraStore';
import { useSettingsStore } from '../../../stores/useSettingsStore';
import { getStandardInitialCamera, STANDARD_CAMERA_DISTANCES } from '../cartography';
import { resolvePositiveFiniteDistance } from './cameraControllerUtils';

export type GalaxyPoseMode = 'landing' | 'solar-quadrant';

export interface MapLandingPose {
  readonly position: readonly [number, number, number];
  readonly target: readonly [number, number, number];
  readonly up: readonly [number, number, number];
  readonly zoom: number;
  readonly fov: number;
  readonly distance: number;
  readonly isTransientZero?: boolean;
}

export type GalaxyLandingPose = MapLandingPose;

export interface ResolveGalaxyLandingPoseOptions {
  readonly saved?: SavedGalaxyCameraPose | null;
  readonly pendingSearchFrame?: SearchFrameRequest | null;
  readonly poseMode?: GalaxyPoseMode;
  readonly target?: readonly [number, number, number];
  readonly distance?: number;
}

export interface ResolveNeighbourhoodLandingPoseOptions {
  readonly saved: SavedNeighbourhoodCameraPose | null;
  readonly target: readonly [number, number, number];
  readonly distance?: number;
  readonly hasExplicitCenter: boolean;
  readonly consumePendingSearchFrame?: boolean;
}

const ZERO_AXIS_LENGTH_SQ_EPSILON = 1e-6;
const VECTOR_LENGTH_SQ_EPSILON = 1e-12;
const TARGET_MATCH_EPSILON = 0.05;

const DEFAULT_LANDING_TARGET: readonly [number, number, number] = [
  MACRO_GALAXY_FRAME.camera.defaultTarget[0],
  MACRO_GALAXY_FRAME.camera.defaultTarget[1],
  MACRO_GALAXY_FRAME.camera.defaultTarget[2],
];

const DEFAULT_LANDING_POSITION: readonly [number, number, number] = MACRO_GALAXY_FRAME.camera.defaultPosition
  ? [MACRO_GALAXY_FRAME.camera.defaultPosition[0], MACRO_GALAXY_FRAME.camera.defaultPosition[1], MACRO_GALAXY_FRAME.camera.defaultPosition[2]]
  : [-3.8, -24.0, 12.0];

const DEFAULT_LANDING_DISTANCE_KPC = Math.hypot(
  DEFAULT_LANDING_POSITION[0] - DEFAULT_LANDING_TARGET[0],
  DEFAULT_LANDING_POSITION[1] - DEFAULT_LANDING_TARGET[1],
  DEFAULT_LANDING_POSITION[2] - DEFAULT_LANDING_TARGET[2],
);

function resolveUnitUpVector(up: readonly [number, number, number] | undefined, epsilonSq = ZERO_AXIS_LENGTH_SQ_EPSILON): [number, number, number] {
  if (!up) return [GALACTIC_UP[0], GALACTIC_UP[1], GALACTIC_UP[2]];
  const upVec = new THREE.Vector3(up[0], up[1], up[2]);
  if (upVec.lengthSq() <= epsilonSq) return [GALACTIC_UP[0], GALACTIC_UP[1], GALACTIC_UP[2]];
  upVec.normalize();
  return [upVec.x, upVec.y, upVec.z];
}

function resolveUnitDirectionOrFallback(direction: readonly [number, number, number] | undefined, fallbackFromPose: MapLandingPose): THREE.Vector3 {
  if (direction) {
    const dirVec = new THREE.Vector3(direction[0], direction[1], direction[2]);
    if (dirVec.lengthSq() >= ZERO_AXIS_LENGTH_SQ_EPSILON) return dirVec.normalize();
  }
  const baseDir = new THREE.Vector3(
    fallbackFromPose.position[0] - fallbackFromPose.target[0],
    fallbackFromPose.position[1] - fallbackFromPose.target[1],
    fallbackFromPose.position[2] - fallbackFromPose.target[2],
  );
  return baseDir.lengthSq() >= ZERO_AXIS_LENGTH_SQ_EPSILON ? baseDir.normalize() : new THREE.Vector3(0, -1, 1).normalize();
}

function buildPoseFromDirection(
  target: readonly [number, number, number],
  distance: number,
  direction: THREE.Vector3,
  up: readonly [number, number, number],
  fov: number,
): MapLandingPose {
  return {
    position: [target[0] + direction.x * distance, target[1] + direction.y * distance, target[2] + direction.z * distance],
    target: [target[0], target[1], target[2]],
    up, zoom: 1, fov, distance,
  };
}

function computeTupleDistance(a: readonly [number, number, number], b: readonly [number, number, number]): number {
  return Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
}

/**
 * Computes a Galactic-frame camera pose using the `fromNegY` azimuth convention.
 */
export function computeGalaxyPoseFromSpherical(
  target: readonly [number, number, number],
  distance: number,
  azimuthFromNegYDeg: number,
  elevationDeg: number,
  fov: number = MACRO_GALAXY_FRAME.camera.baseFov,
): MapLandingPose {
  const safeDistance = resolvePositiveFiniteDistance(distance) ?? DEFAULT_LANDING_DISTANCE_KPC;
  const azRad = azimuthFromNegYDeg * DEG_TO_RAD;
  const elRad = elevationDeg * DEG_TO_RAD;
  const rXy = safeDistance * Math.cos(elRad);
  return {
    position: [target[0] - rXy * Math.sin(azRad), target[1] - rXy * Math.cos(azRad), target[2] + safeDistance * Math.sin(elRad)],
    target: [target[0], target[1], target[2]],
    up: GALACTIC_UP, zoom: 1, fov, distance: safeDistance,
  };
}

export const GALAXY_LANDING_POSE: MapLandingPose = {
  position: DEFAULT_LANDING_POSITION, target: DEFAULT_LANDING_TARGET,
  up: GALACTIC_UP, zoom: 1, fov: MACRO_GALAXY_FRAME.camera.baseFov, distance: DEFAULT_LANDING_DISTANCE_KPC,
};

export const GALAXY_SOLAR_QUADRANT_POSE: MapLandingPose = computeGalaxyPoseFromSpherical(
  GALAXY_SOLAR_QUADRANT_TARGET_KPC, GALAXY_SOLAR_QUADRANT_DISTANCE_KPC,
  GALAXY_SOLAR_QUADRANT_AZIMUTH_FROM_NEG_Y_DEG, GALAXY_SOLAR_QUADRANT_ELEVATION_DEG,
  MACRO_GALAXY_FRAME.camera.baseFov,
);

/**
 * Purely resolves the target landing pose for `/galaxy` scene mounts, saved poses, and search framing.
 */
export function resolveGalaxyLandingPose(options: ResolveGalaxyLandingPoseOptions = {}): MapLandingPose {
  const { pendingSearchFrame } = options;
  if (pendingSearchFrame) {
    const frameTarget: [number, number, number] = [pendingSearchFrame.target[0], pendingSearchFrame.target[1], pendingSearchFrame.target[2]];
    const safeDist = resolvePositiveFiniteDistance(pendingSearchFrame.distance) ?? GALAXY_LANDING_POSE.distance;
    const dirVec = resolveUnitDirectionOrFallback(pendingSearchFrame.direction, GALAXY_LANDING_POSE);
    return buildPoseFromDirection(frameTarget, safeDist, dirVec, resolveUnitUpVector(pendingSearchFrame.up), MACRO_GALAXY_FRAME.camera.baseFov);
  }

  const poseMode: GalaxyPoseMode = options.poseMode ?? 'landing';
  const basePose = poseMode === 'solar-quadrant' ? GALAXY_SOLAR_QUADRANT_POSE : GALAXY_LANDING_POSE;
  const saved = options.saved ?? null;

  if (poseMode !== 'solar-quadrant' && saved && options.distance === undefined) {
    const targetMatches = options.target === undefined || computeTupleDistance(saved.target, options.target) < TARGET_MATCH_EPSILON;
    if (targetMatches) {
      const savedDist = computeTupleDistance(saved.position, saved.target);
      return {
        position: [saved.position[0], saved.position[1], saved.position[2]],
        target: [saved.target[0], saved.target[1], saved.target[2]],
        up: resolveUnitUpVector(saved.up),
        zoom: Number.isFinite(saved.zoom) && saved.zoom > 0 ? saved.zoom : 1,
        fov: MACRO_GALAXY_FRAME.camera.baseFov,
        distance: resolvePositiveFiniteDistance(savedDist) ?? resolvePositiveFiniteDistance(saved.focalDistance) ?? basePose.distance,
      };
    }
  }

  if (options.target === undefined && options.distance === undefined) return basePose;
  const resolvedTarget: [number, number, number] = options.target
    ? [options.target[0], options.target[1], options.target[2]]
    : [basePose.target[0], basePose.target[1], basePose.target[2]];
  const resolvedDist = resolvePositiveFiniteDistance(options.distance) ?? basePose.distance;
  return buildPoseFromDirection(resolvedTarget, resolvedDist, resolveUnitDirectionOrFallback(undefined, basePose), basePose.up, MACRO_GALAXY_FRAME.camera.baseFov);
}

/**
 * Resolves the target landing pose for `/neighbourhood` mounts and cross-scale arrivals.
 */
export function resolveNeighbourhoodLandingPose({
  saved, target, distance, hasExplicitCenter, consumePendingSearchFrame = false,
}: ResolveNeighbourhoodLandingPoseOptions): MapLandingPose {
  const [targetX, targetY, targetZ] = target;
  const pendingSearchFrame = consumePendingSearchFrame ? useCameraStore.getState().pendingSearchFrame : null;
  if (pendingSearchFrame) {
    const frameTarget: [number, number, number] = [pendingSearchFrame.target[0], pendingSearchFrame.target[1], pendingSearchFrame.target[2]];
    if (pendingSearchFrame.unlockOrthographic) {
      const settings = useSettingsStore.getState();
      if (settings.projection === 'top-down') settings.setProjection('3d');
      const cameraStore = useCameraStore.getState();
      if (cameraStore.isLocked || cameraStore.mode === 'orthographic') cameraStore.setLocked(false);
    }
    useCameraStore.getState().clearSearchFrame();
    const rawDirection = pendingSearchFrame.direction ? new THREE.Vector3(...pendingSearchFrame.direction) : null;
    if (rawDirection && rawDirection.lengthSq() > VECTOR_LENGTH_SQ_EPSILON) {
      return {
        ...buildPoseFromDirection(frameTarget, pendingSearchFrame.distance, rawDirection.normalize(), resolveUnitUpVector(pendingSearchFrame.up, VECTOR_LENGTH_SQ_EPSILON), GALACTIC_FRAME.camera.baseFov),
        isTransientZero: false,
      };
    }
    const initialCam = getStandardInitialCamera(pendingSearchFrame.distance, frameTarget, GALACTIC_FRAME.camera.baseFov);
    return {
      position: initialCam.position, target: frameTarget,
      up: pendingSearchFrame.up ? resolveUnitUpVector(pendingSearchFrame.up, VECTOR_LENGTH_SQ_EPSILON) : initialCam.up,
      zoom: 1, fov: GALACTIC_FRAME.camera.baseFov, distance: pendingSearchFrame.distance, isTransientZero: false,
    };
  }

  if (saved && distance === undefined) {
    const isMatch = computeTupleDistance(saved.target, target) < TARGET_MATCH_EPSILON;
    const isTransientZero =
      !hasExplicitCenter && targetX === 0 && targetY === 0 && targetZ === 0 &&
      (saved.target[0] !== 0 || saved.target[1] !== 0 || saved.target[2] !== 0);
    if (isMatch || isTransientZero) {
      const savedDist = computeTupleDistance(saved.position, saved.target);
      return {
        position: saved.position, target: saved.target, up: saved.up, zoom: saved.zoom,
        fov: GALACTIC_FRAME.camera.baseFov,
        distance: resolvePositiveFiniteDistance(savedDist) ?? resolvePositiveFiniteDistance(saved.focalDistance) ?? STANDARD_CAMERA_DISTANCES.galactic,
        isTransientZero,
      };
    }
  }

  const initialDistSetting = resolvePositiveFiniteDistance(distance) ?? STANDARD_CAMERA_DISTANCES.galactic;
  const initialCam = getStandardInitialCamera(initialDistSetting, [targetX, targetY, targetZ], GALACTIC_FRAME.camera.baseFov);
  return {
    position: initialCam.position, target: [targetX, targetY, targetZ], up: initialCam.up,
    zoom: 1, fov: GALACTIC_FRAME.camera.baseFov, distance: initialDistSetting, isTransientZero: false,
  };
}
