import * as THREE from 'three';
import {
  useCameraStore,
  type SavedNeighbourhoodCameraPose,
  type SearchFrameRequest,
} from '../../../stores/useCameraStore';
import { useUIStore } from '../../../stores/useUIStore';
import type { AppRouterAdapter, StarmapSearchParams } from '../../../hooks/useSpaLocation';
import { hasPendingCrossScaleArrival } from '../instrument/crossScaleArrivalState';
import type { CameraTransitionApi } from '../instrument/useCameraTransition';
import { getStandardInitialCamera } from '../cartography';
import {
  type OrbitControlsLike,
  applyCameraSavedZoom,
  getCameraZoom,
} from './cameraControllerUtils';

export const DEFAULT_GALACTIC_UP: readonly [number, number, number] = [0, 0, 1];
const GALACTIC_UP_DOT_THRESHOLD = 0.9999;
const POLAR_DIR_Z_THRESHOLD = 0.999;

/**
 * Returns `true` only for perspective cameras whose `up` vector is tilted away from Galactic North (`[0, 0, 1]`).
 * Never returns `true` for orthographic cameras so locked top-down cartography views stay untouched.
 */
export function isCameraTiltedOffGalacticUp(camera: THREE.Camera): boolean {
  if (!(camera instanceof THREE.PerspectiveCamera)) return false;
  const upLen = camera.up.length();
  return upLen <= 1e-6 || camera.up.z / upLen < GALACTIC_UP_DOT_THRESHOLD;
}

function isGalacticUpVector(up: readonly [number, number, number]): boolean {
  const len = Math.hypot(up[0], up[1], up[2]);
  return len > 1e-6 && up[2] / len >= GALACTIC_UP_DOT_THRESHOLD;
}

/**
 * Resolves the Galactic up-vector restoration pose, adding a non-polar direction from
 * `getStandardInitialCamera` whenever the resulting view direction is near a Galactic pole.
 */
export function resolveGalacticRestorePose(
  camera: THREE.Camera,
  target: readonly [number, number, number],
  explicitDirection?: readonly [number, number, number],
): {
  readonly up: readonly [number, number, number];
  readonly direction?: readonly [number, number, number];
} {
  const dirVec = explicitDirection
    ? new THREE.Vector3(explicitDirection[0], explicitDirection[1], explicitDirection[2])
    : new THREE.Vector3(
        camera.position.x - target[0],
        camera.position.y - target[1],
        camera.position.z - target[2],
      );
  const len = dirVec.length();
  if (Number.isFinite(len) && len > 1e-6 && Math.abs(dirVec.z / len) < POLAR_DIR_Z_THRESHOLD) {
    return { up: DEFAULT_GALACTIC_UP };
  }

  const tgt: [number, number, number] = [target[0], target[1], target[2]];
  const initialCam = getStandardInitialCamera(1, tgt);
  const fallbackDir = new THREE.Vector3(
    initialCam.position[0] - tgt[0],
    initialCam.position[1] - tgt[1],
    initialCam.position[2] - tgt[2],
  ).normalize();
  return {
    up: DEFAULT_GALACTIC_UP,
    direction: [fallbackDir.x, fallbackDir.y, fallbackDir.z],
  };
}

export interface CameraPoseSnapshot {
  readonly position: [number, number, number];
  readonly target: [number, number, number];
  readonly up: [number, number, number];
  readonly zoom: number;
  readonly focalDistance: number;
}

export function computeCameraPoseSnapshot(
  camera: THREE.Camera,
  controls: OrbitControlsLike | undefined,
  fallbackTarget: readonly [number, number, number],
): CameraPoseSnapshot {
  const tgt: [number, number, number] = controls?.target
    ? [controls.target.x, controls.target.y, controls.target.z]
    : [fallbackTarget[0], fallbackTarget[1], fallbackTarget[2]];
  const pos: [number, number, number] = [camera.position.x, camera.position.y, camera.position.z];
  const up: [number, number, number] = [camera.up.x, camera.up.y, camera.up.z];
  const focalDistance = controls?.target
    ? camera.position.distanceTo(controls.target)
    : Math.hypot(pos[0] - tgt[0], pos[1] - tgt[1], pos[2] - tgt[2]);

  return {
    position: pos,
    target: tgt,
    up,
    zoom: getCameraZoom(camera),
    focalDistance,
  };
}

export function persistCameraPoseToStore(
  snapshot: CameraPoseSnapshot,
  persistNeighbourhoodPose: boolean,
  force: boolean,
): void {
  if (!persistNeighbourhoodPose) return;
  const store = useCameraStore.getState();
  const posDiff = Math.hypot(
    snapshot.position[0] - store.position[0],
    snapshot.position[1] - store.position[1],
    snapshot.position[2] - store.position[2],
  );
  const targetDiff = Math.hypot(
    snapshot.target[0] - store.target[0],
    snapshot.target[1] - store.target[1],
    snapshot.target[2] - store.target[2],
  );
  const distDiff = Math.abs(snapshot.focalDistance - store.focalDistance);

  if (force || posDiff > 0.002 || targetDiff > 0.002 || distDiff > 0.002) {
    if (force) {
      const savedPose: SavedNeighbourhoodCameraPose = {
        position: snapshot.position,
        target: snapshot.target,
        up: snapshot.up,
        zoom: snapshot.zoom,
        focalDistance: snapshot.focalDistance,
        centerKey: `${snapshot.target[0]},${snapshot.target[1]},${snapshot.target[2]}`,
      };
      store.setSavedNeighbourhoodCamera(savedPose);
    }
    store.setCameraPose({
      position: snapshot.position,
      target: snapshot.target,
      up: snapshot.up,
      zoom: snapshot.zoom,
      focalDistance: snapshot.focalDistance,
    });
  }
}

export function applyImmediateCameraPose(
  camera: THREE.Camera,
  controls: OrbitControlsLike | undefined,
  position: readonly [number, number, number],
  target: readonly [number, number, number],
  up: readonly [number, number, number],
  zoom = 1,
  fov?: number,
): boolean {
  camera.position.set(position[0], position[1], position[2]);
  camera.up.set(up[0], up[1], up[2]);
  if (fov !== undefined && camera instanceof THREE.PerspectiveCamera) {
    camera.fov = fov;
  }
  applyCameraSavedZoom(camera, zoom);

  if (controls) {
    controls.target.set(target[0], target[1], target[2]);
    controls.update?.();
    return true;
  }
  camera.lookAt(target[0], target[1], target[2]);
  return false;
}

export function formatCenterCoordString(x: number, y: number, z: number): string {
  return `${x.toFixed(1)},${y.toFixed(1)},${z.toFixed(1)}`;
}

export function navigatePanCenterToRouter(
  router: AppRouterAdapter | undefined,
  controls: OrbitControlsLike | undefined,
  refTarget: { readonly x: number; readonly y: number; readonly z: number },
  pendingPanTargetRef: { current: string | null },
): void {
  if (!controls || !router || typeof router.navigate !== 'function') return;
  const tgt = controls.target;
  if (Math.hypot(tgt.x - refTarget.x, tgt.y - refTarget.y, tgt.z - refTarget.z) <= 0.05) return;

  const coordStr = formatCenterCoordString(tgt.x, tgt.y, tgt.z);
  if (router.state?.location?.search?.center === coordStr) return;

  pendingPanTargetRef.current = coordStr;
  void router.navigate({
    to: '.',
    search: (prev: StarmapSearchParams = {}) => ({ ...prev, center: coordStr }),
    replace: true,
  });
}

/**
 * Snapshots the live camera/controls pose and commits it immediately to `useCameraStore`.
 */
export function syncCameraPoseSnapshotToStore(
  camera: THREE.Camera,
  controls: OrbitControlsLike | undefined,
  fallbackTarget: readonly [number, number, number],
): CameraPoseSnapshot {
  const snapshot = computeCameraPoseSnapshot(camera, controls, fallbackTarget);
  useCameraStore.getState().setCameraPose({
    position: snapshot.position,
    target: snapshot.target,
    up: snapshot.up,
    zoom: snapshot.zoom,
    focalDistance: snapshot.focalDistance,
  });
  return snapshot;
}

export function syncAndPersistGalacticPose(
  camera: THREE.Camera,
  controls: OrbitControlsLike | undefined,
  fallbackTarget: readonly [number, number, number],
  persistNeighbourhoodPose: boolean,
): void {
  const snapshot = syncCameraPoseSnapshotToStore(camera, controls, fallbackTarget);
  if (controls) persistCameraPoseToStore(snapshot, persistNeighbourhoodPose, true);
}

export function bindGalacticControlsListeners(params: {
  controls: OrbitControlsLike | undefined;
  persistNeighbourhoodPose: boolean;
  router: AppRouterAdapter | undefined;
  targetPosRef: { readonly current: { readonly x: number; readonly y: number; readonly z: number } };
  pendingPanTargetRef: { current: string | null };
  saveCurrentNeighbourhoodPose: (force?: boolean) => void;
}): (() => void) | undefined {
  const { controls, persistNeighbourhoodPose, router, targetPosRef, pendingPanTargetRef, saveCurrentNeighbourhoodPose } = params;
  if (!persistNeighbourhoodPose || !controls?.addEventListener || !controls?.removeEventListener) {
    return undefined;
  }

  const handleChange = () => {
    if (!useUIStore.getState().isCameraTransitioning) saveCurrentNeighbourhoodPose(false);
  };
  const handleEnd = () => {
    if (useUIStore.getState().isCameraTransitioning) return;
    saveCurrentNeighbourhoodPose(true);
    navigatePanCenterToRouter(router, controls, targetPosRef.current, pendingPanTargetRef);
  };

  controls.addEventListener('change', handleChange);
  controls.addEventListener('end', handleEnd);
  return () => {
    if (!useUIStore.getState().isCameraTransitioning && !hasPendingCrossScaleArrival()) {
      saveCurrentNeighbourhoodPose(true);
    }
    controls.removeEventListener?.('change', handleChange);
    controls.removeEventListener?.('end', handleEnd);
  };
}

export function dispatchPendingSearchFrame(params: {
  request: SearchFrameRequest;
  camera: THREE.Camera;
  controls: OrbitControlsLike | undefined;
  transitionTo: CameraTransitionApi['transitionTo'];
  transitionToPose: CameraTransitionApi['transitionToPose'];
  saveCurrentNeighbourhoodPose: (force?: boolean) => void;
  invalidate?: () => void;
  onSettled: () => void;
  prevTargetRef: { current: [number, number, number] };
}): void {
  const { request, camera, controls, transitionTo, transitionToPose, saveCurrentNeighbourhoodPose, invalidate, onSettled, prevTargetRef } = params;
  const frameTarget: [number, number, number] = [request.target[0], request.target[1], request.target[2]];
  prevTargetRef.current = frameTarget;

  const onComplete = () => {
    onSettled();
    syncCameraPoseSnapshotToStore(camera, controls, frameTarget);
    saveCurrentNeighbourhoodPose(true);
    invalidate?.();
  };

  if (request.direction || request.up) {
    const resolvedUp = request.up ?? (isCameraTiltedOffGalacticUp(camera) ? DEFAULT_GALACTIC_UP : undefined);
    const restorePose =
      resolvedUp !== undefined && isGalacticUpVector(resolvedUp) && camera instanceof THREE.PerspectiveCamera
        ? resolveGalacticRestorePose(camera, frameTarget, request.direction)
        : undefined;
    const resolvedDir = restorePose?.direction ?? request.direction;
    transitionToPose(
      {
        target: frameTarget,
        distance: request.distance,
        ...(resolvedDir ? { direction: resolvedDir } : {}),
        ...(resolvedUp ? { up: resolvedUp } : {}),
      },
      { onComplete },
    );
    return;
  }

  if (isCameraTiltedOffGalacticUp(camera)) {
    transitionToPose(
      { target: frameTarget, distance: request.distance, ...resolveGalacticRestorePose(camera, frameTarget) },
      { onComplete },
    );
    return;
  }

  transitionTo(frameTarget, { targetDistance: request.distance, onComplete });
}
