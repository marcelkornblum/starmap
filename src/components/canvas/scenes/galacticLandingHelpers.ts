import * as THREE from 'three';
import { GALACTIC_UP } from '../../../config/galacticConstants';
import { GALACTIC_FRAME } from '../../../config/referenceFrames';
import { useCameraStore, type SavedNeighbourhoodCameraPose } from '../../../stores/useCameraStore';
import { useSettingsStore } from '../../../stores/useSettingsStore';
import {
  getStandardInitialCamera,
  STANDARD_CAMERA_DISTANCES,
} from '../cartography';
import {
  type OrbitControlsLike,
  getCameraZoom,
  resolvePositiveFiniteDistance,
} from './cameraControllerUtils';
import { applyImmediateCameraPose } from './galacticCameraHelpers';

export interface GalacticLandingPose {
  readonly position: readonly [number, number, number];
  readonly target: readonly [number, number, number];
  readonly up: readonly [number, number, number];
  readonly zoom: number;
  readonly fov: number;
  readonly isTransientZero: boolean;
}

const VECTOR_LENGTH_SQ_EPSILON = 1e-12;

function resolveUnitUpVector(
  up: readonly [number, number, number] | undefined,
): [number, number, number] {
  if (up) {
    const upVec = new THREE.Vector3(...up);
    if (upVec.lengthSq() > VECTOR_LENGTH_SQ_EPSILON) {
      upVec.normalize();
      return [upVec.x, upVec.y, upVec.z];
    }
  }
  return [GALACTIC_UP[0], GALACTIC_UP[1], GALACTIC_UP[2]];
}

/**
 * Resolves the target landing pose for a GalacticCameraController arrival or mount.
 */
export function resolveGalacticLandingPose(
  saved: SavedNeighbourhoodCameraPose | null,
  targetX: number,
  targetY: number,
  targetZ: number,
  distance: number | undefined,
  hasExplicitCenter: boolean,
): GalacticLandingPose {
  const pendingSearchFrame = useCameraStore.getState().pendingSearchFrame;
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
      const cameraStore = useCameraStore.getState();
      if (cameraStore.isLocked || cameraStore.mode === 'orthographic') {
        cameraStore.setLocked(false);
      }
    }
    useCameraStore.getState().clearSearchFrame();
    const rawDirection = pendingSearchFrame.direction
      ? new THREE.Vector3(...pendingSearchFrame.direction)
      : null;
    if (rawDirection && rawDirection.lengthSq() > VECTOR_LENGTH_SQ_EPSILON) {
      const targetVec = new THREE.Vector3(...pendingSearchFrame.target);
      const directionVec = rawDirection.normalize();
      const positionVec = targetVec.clone().addScaledVector(directionVec, pendingSearchFrame.distance);
      return {
        position: [positionVec.x, positionVec.y, positionVec.z],
        target: frameTarget,
        up: resolveUnitUpVector(pendingSearchFrame.up),
        zoom: 1,
        fov: GALACTIC_FRAME.camera.baseFov,
        isTransientZero: false,
      };
    }
    const initialCam = getStandardInitialCamera(
      pendingSearchFrame.distance,
      frameTarget,
      GALACTIC_FRAME.camera.baseFov,
    );
    return {
      position: initialCam.position,
      target: frameTarget,
      up: pendingSearchFrame.up ? resolveUnitUpVector(pendingSearchFrame.up) : initialCam.up,
      zoom: 1,
      fov: GALACTIC_FRAME.camera.baseFov,
      isTransientZero: false,
    };
  }

  if (saved && distance === undefined) {
    const isMatch =
      Math.hypot(
        saved.target[0] - targetX,
        saved.target[1] - targetY,
        saved.target[2] - targetZ,
      ) < 0.05;
    const isTransientZero =
      !hasExplicitCenter &&
      targetX === 0 &&
      targetY === 0 &&
      targetZ === 0 &&
      (saved.target[0] !== 0 || saved.target[1] !== 0 || saved.target[2] !== 0);

    if (isMatch || isTransientZero) {
      return {
        position: saved.position,
        target: saved.target,
        up: saved.up,
        zoom: saved.zoom,
        fov: GALACTIC_FRAME.camera.baseFov,
        isTransientZero,
      };
    }
  }

  const initialDistSetting =
    resolvePositiveFiniteDistance(distance) ?? STANDARD_CAMERA_DISTANCES.galactic;
  const initialCam = getStandardInitialCamera(
    initialDistSetting,
    [targetX, targetY, targetZ],
    GALACTIC_FRAME.camera.baseFov,
  );
  return {
    position: initialCam.position,
    target: [targetX, targetY, targetZ],
    up: initialCam.up,
    zoom: 1,
    fov: GALACTIC_FRAME.camera.baseFov,
    isTransientZero: false,
  };
}

/**
 * Restores a saved galactic camera pose immediately when target matches or during transient zero.
 * Returns `null` when no saved pose applies.
 */
export function tryRestoreSavedNeighbourhoodPose(params: {
  camera: THREE.Camera;
  controls: OrbitControlsLike | undefined;
  saved: SavedNeighbourhoodCameraPose;
  targetX: number;
  targetY: number;
  targetZ: number;
  hasExplicitCenter: boolean;
  saveCurrentNeighbourhoodPose: (force?: boolean) => void;
}): { appliedControls: boolean; resolvedTarget: [number, number, number] } | null {
  const {
    camera,
    controls,
    saved,
    targetX,
    targetY,
    targetZ,
    hasExplicitCenter,
    saveCurrentNeighbourhoodPose,
  } = params;

  const isMatch =
    Math.hypot(
      saved.target[0] - targetX,
      saved.target[1] - targetY,
      saved.target[2] - targetZ,
    ) < 0.05;
  const isTransientZero =
    !hasExplicitCenter &&
    targetX === 0 &&
    targetY === 0 &&
    targetZ === 0 &&
    (saved.target[0] !== 0 || saved.target[1] !== 0 || saved.target[2] !== 0);

  if (!isMatch && !isTransientZero) return null;

  const appliedControls = applyImmediateCameraPose(
    camera,
    controls,
    saved.position,
    saved.target,
    saved.up,
    saved.zoom,
    GALACTIC_FRAME.camera.baseFov,
  );

  useCameraStore.getState().setCameraPose({
    position: saved.position,
    target: saved.target,
    up: saved.up,
    zoom: getCameraZoom(camera),
    focalDistance: saved.focalDistance,
  });

  if (controls && isMatch) saveCurrentNeighbourhoodPose(true);
  return {
    appliedControls,
    resolvedTarget: isTransientZero
      ? [saved.target[0], saved.target[1], saved.target[2]]
      : [targetX, targetY, targetZ],
  };
}

/**
 * Applies the default initial galactic camera pose when no saved pose is present.
 */
export function applyDefaultInitialGalacticPose(params: {
  camera: THREE.Camera;
  controls: OrbitControlsLike | undefined;
  targetX: number;
  targetY: number;
  targetZ: number;
  distance: number | undefined;
  saveCurrentNeighbourhoodPose: (force?: boolean) => void;
}): boolean {
  const { camera, controls, targetX, targetY, targetZ, distance, saveCurrentNeighbourhoodPose } = params;
  const initialDistSetting =
    resolvePositiveFiniteDistance(distance) ?? STANDARD_CAMERA_DISTANCES.galactic;
  const initialCam = getStandardInitialCamera(
    initialDistSetting,
    [targetX, targetY, targetZ],
    GALACTIC_FRAME.camera.baseFov,
  );
  const appliedControls = applyImmediateCameraPose(
    camera,
    controls,
    initialCam.position,
    [targetX, targetY, targetZ],
    initialCam.up,
    1,
    GALACTIC_FRAME.camera.baseFov,
  );

  const initialDist = Math.hypot(
    camera.position.x - targetX,
    camera.position.y - targetY,
    camera.position.z - targetZ,
  );
  useCameraStore.getState().setCameraPose({
    position: [camera.position.x, camera.position.y, camera.position.z],
    target: [targetX, targetY, targetZ],
    up: [initialCam.up[0], initialCam.up[1], initialCam.up[2]],
    zoom: 1,
    focalDistance: initialDist,
  });

  if (controls) saveCurrentNeighbourhoodPose(true);
  return appliedControls;
}
