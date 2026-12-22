import * as THREE from 'three';
import {
  GALACTIC_UP,
  GALACTIC_UP_DOT_THRESHOLD,
  isGalacticUpVector,
} from '../../../config/galacticConstants';
import { useCameraStore, type SearchFrameRequest } from '../../../stores/useCameraStore';
import { useUIStore } from '../../../stores/useUIStore';
import { getStandardInitialCamera } from '../cartography';
import type { SpatialEntityStore } from '../entity/SpatialEntityStore';
import {
  consumePendingCrossScaleArrival,
  hasPendingCrossScaleArrival,
} from '../instrument/crossScaleArrivalState';
import type { CameraTransitionApi } from '../instrument/useCameraTransition';
import {
  type CameraPoseSnapshot,
  type OrbitControlsLike,
  applyImmediateCameraPose,
  computeCameraPoseSnapshot,
} from './cameraControllerUtils';
import { startCrossScaleArrivalGlide } from './crossScaleArrivalHelpers';
import type { MapCameraScaleConfig, MapControlsLike } from './mapCameraConfig';
import type { GalaxyPoseMode } from './mapLandingPoses';

const POLAR_DIR_Z_THRESHOLD = 0.999;
const POSE_DIFF_EPSILON = 0.002;
const PAN_COMMIT_THRESHOLD = 0.05;

export function isCameraTiltedOffGalacticUp(camera: THREE.Camera): boolean {
  if (!(camera instanceof THREE.PerspectiveCamera)) return false;
  const upLen = camera.up.length();
  return upLen <= 1e-6 || camera.up.z / upLen < GALACTIC_UP_DOT_THRESHOLD;
}

export function resolveGalacticRestorePose(
  camera: THREE.Camera,
  target: readonly [number, number, number],
  explicitDirection?: readonly [number, number, number],
): { readonly up: readonly [number, number, number]; readonly direction?: readonly [number, number, number] } {
  const dirVec = explicitDirection
    ? new THREE.Vector3(explicitDirection[0], explicitDirection[1], explicitDirection[2])
    : new THREE.Vector3(camera.position.x - target[0], camera.position.y - target[1], camera.position.z - target[2]);
  const len = dirVec.length();
  if (Number.isFinite(len) && len > 1e-6 && Math.abs(dirVec.z / len) < POLAR_DIR_Z_THRESHOLD) {
    return { up: GALACTIC_UP };
  }
  const tgt: [number, number, number] = [target[0], target[1], target[2]];
  const initialCam = getStandardInitialCamera(1, tgt);
  const fallbackDir = new THREE.Vector3(
    initialCam.position[0] - tgt[0],
    initialCam.position[1] - tgt[1],
    initialCam.position[2] - tgt[2],
  ).normalize();
  return { up: GALACTIC_UP, direction: [fallbackDir.x, fallbackDir.y, fallbackDir.z] };
}

export function updateControlsWithoutDamping(controls: MapControlsLike): void {
  if (typeof controls.saveState === 'function' && typeof controls.reset === 'function') {
    controls.saveState();
    controls.reset();
  } else {
    controls.update?.();
  }
}

export function syncCameraPoseSnapshotToStore(
  camera: THREE.Camera,
  controls: OrbitControlsLike | undefined,
  fallbackTarget: readonly [number, number, number],
): CameraPoseSnapshot {
  const snapshot = computeCameraPoseSnapshot(camera, controls, fallbackTarget);
  useCameraStore.getState().setCameraPose({
    position: snapshot.position, target: snapshot.target, up: snapshot.up,
    zoom: snapshot.zoom, focalDistance: snapshot.focalDistance,
  });
  return snapshot;
}

export function persistMapPoseToStore(
  snapshot: CameraPoseSnapshot,
  persistPose: boolean,
  force: boolean,
  writeSavedPose: (snapshot: CameraPoseSnapshot) => void,
): void {
  if (!persistPose) return;
  const store = useCameraStore.getState();
  const posDiff = Math.hypot(
    snapshot.position[0] - store.position[0], snapshot.position[1] - store.position[1], snapshot.position[2] - store.position[2],
  );
  const targetDiff = Math.hypot(
    snapshot.target[0] - store.target[0], snapshot.target[1] - store.target[1], snapshot.target[2] - store.target[2],
  );
  const distDiff = Math.abs(snapshot.focalDistance - store.focalDistance);
  if (force || posDiff > POSE_DIFF_EPSILON || targetDiff > POSE_DIFF_EPSILON || distDiff > POSE_DIFF_EPSILON) {
    if (force) writeSavedPose(snapshot);
    store.setCameraPose({
      position: snapshot.position, target: snapshot.target, up: snapshot.up,
      zoom: snapshot.zoom, focalDistance: snapshot.focalDistance,
    });
  }
}

export function syncAndPersistMapPose(
  camera: THREE.Camera,
  controls: MapControlsLike | undefined,
  fallbackTarget: readonly [number, number, number],
  persistPose: boolean,
  writeSavedPose: (snapshot: CameraPoseSnapshot) => void,
): void {
  const snapshot = syncCameraPoseSnapshotToStore(camera, controls, fallbackTarget);
  if (controls) persistMapPoseToStore(snapshot, persistPose, true, writeSavedPose);
}

export function bindMapControlsListeners(params: {
  readonly config: MapCameraScaleConfig;
  readonly camera: THREE.Camera;
  readonly controls: MapControlsLike | undefined;
  readonly persistPose: boolean;
  readonly maxPanRadius?: number;
  readonly isClampingRef: { current: boolean };
  readonly hasRestoredRef: { readonly current: boolean };
  readonly targetPosRef: { current: { x: number; y: number; z: number } };
  readonly onPanCommit?: (target: readonly [number, number, number]) => void;
  readonly invalidate?: () => void;
  readonly saveCurrentPose: (force?: boolean) => void;
}): (() => void) | undefined {
  const {
    config, camera, controls, persistPose, maxPanRadius, isClampingRef,
    hasRestoredRef, targetPosRef, onPanCommit, invalidate, saveCurrentPose,
  } = params;
  if (!controls?.addEventListener || !controls?.removeEventListener) return undefined;
  if (!persistPose && !config.clampCameraAndControls) return undefined;

  const applyClampIfNeeded = () => {
    if (!config.clampCameraAndControls?.(camera, controls, maxPanRadius)) return;
    isClampingRef.current = true;
    try { controls.update?.(); } finally { isClampingRef.current = false; }
    invalidate?.();
  };
  const handleChange = () => {
    if (isClampingRef.current || useUIStore.getState().isCameraTransitioning) return;
    applyClampIfNeeded();
    if (persistPose && hasRestoredRef.current) saveCurrentPose(false);
  };
  const handleEnd = () => {
    if (isClampingRef.current || useUIStore.getState().isCameraTransitioning) return;
    applyClampIfNeeded();
    if (!persistPose || !hasRestoredRef.current) return;
    saveCurrentPose(true);
    const tgt = controls.target;
    const refTarget = targetPosRef.current;
    if (onPanCommit && Math.hypot(tgt.x - refTarget.x, tgt.y - refTarget.y, tgt.z - refTarget.z) > PAN_COMMIT_THRESHOLD) {
      targetPosRef.current = { x: tgt.x, y: tgt.y, z: tgt.z };
      onPanCommit([tgt.x, tgt.y, tgt.z]);
    }
  };

  controls.addEventListener('change', handleChange);
  controls.addEventListener('end', handleEnd);
  return () => {
    if (persistPose && hasRestoredRef.current && !useUIStore.getState().isCameraTransitioning && !hasPendingCrossScaleArrival()) {
      saveCurrentPose(true);
    }
    controls.removeEventListener?.('change', handleChange);
    controls.removeEventListener?.('end', handleEnd);
  };
}

export function dispatchMapSearchFrame(params: {
  readonly config: MapCameraScaleConfig;
  readonly request: SearchFrameRequest;
  readonly camera: THREE.Camera;
  readonly controls: MapControlsLike | undefined;
  readonly transitionTo: CameraTransitionApi['transitionTo'];
  readonly transitionToPose: CameraTransitionApi['transitionToPose'];
  readonly saveCurrentPose: (force?: boolean) => void;
  readonly invalidate?: () => void;
  readonly onSettled: (frameTarget: [number, number, number]) => void;
  readonly prevTargetRef: { current: [number, number, number] };
}): void {
  const {
    config, request, camera, controls, transitionTo, transitionToPose,
    saveCurrentPose, invalidate, onSettled, prevTargetRef,
  } = params;
  const frameTarget: [number, number, number] = [request.target[0], request.target[1], request.target[2]];
  const resolvedDistance = config.normalizeDistance(request.distance) ?? config.defaultSearchFrameDistance;
  prevTargetRef.current = frameTarget;
  const onComplete = () => {
    onSettled(frameTarget);
    syncCameraPoseSnapshotToStore(camera, controls, frameTarget);
    saveCurrentPose(true);
    invalidate?.();
  };

  if (request.direction || request.up) {
    const resolvedUp = request.up ?? (isCameraTiltedOffGalacticUp(camera) ? GALACTIC_UP : undefined);
    const restorePose =
      resolvedUp !== undefined && isGalacticUpVector(resolvedUp) && camera instanceof THREE.PerspectiveCamera
        ? resolveGalacticRestorePose(camera, frameTarget, request.direction)
        : undefined;
    const resolvedDir = restorePose?.direction ?? request.direction;
    transitionToPose(
      {
        target: frameTarget,
        ...(resolvedDistance !== undefined ? { distance: resolvedDistance } : {}),
        ...(resolvedDir ? { direction: resolvedDir } : {}),
        ...(resolvedUp ? { up: resolvedUp } : {}),
      },
      { onComplete },
    );
    return;
  }
  if (isCameraTiltedOffGalacticUp(camera)) {
    transitionToPose(
      { target: frameTarget, ...(resolvedDistance !== undefined ? { distance: resolvedDistance } : {}), ...resolveGalacticRestorePose(camera, frameTarget) },
      { onComplete },
    );
    return;
  }
  transitionTo(frameTarget, { ...(resolvedDistance !== undefined ? { targetDistance: resolvedDistance } : {}), onComplete });
}

export function applyMapInitialMountPose(params: {
  readonly config: MapCameraScaleConfig;
  readonly camera: THREE.Camera;
  readonly controls: MapControlsLike | undefined;
  readonly prevControlsRef: { current: MapControlsLike | undefined };
  readonly isClampingRef: { current: boolean };
  readonly poseMode: GalaxyPoseMode;
  readonly explicitTarget: readonly [number, number, number] | undefined;
  readonly normalizedDistance: number | undefined;
  readonly hasExplicitCenter: boolean;
  readonly persistPose: boolean;
  readonly maxPanRadius?: number;
  readonly outerStore: SpatialEntityStore | null | undefined;
  readonly transitionToPose: CameraTransitionApi['transitionToPose'];
  readonly invalidate?: () => void;
  readonly onArrivalStart: () => void;
  readonly onArrivalEnd: (appliedControls: boolean) => void;
  readonly onAppliedControls: () => void;
}): readonly [number, number, number] {
  const {
    config, camera, controls, prevControlsRef, isClampingRef, poseMode, explicitTarget,
    normalizedDistance, hasExplicitCenter, persistPose, maxPanRadius, outerStore,
    transitionToPose, invalidate, onArrivalStart, onArrivalEnd, onAppliedControls,
  } = params;
  const saved = persistPose ? config.readSavedPose() : null;
  const arrival = consumePendingCrossScaleArrival(config.scale);
  const landing = config.resolveLandingPose({
    saved, poseMode, target: explicitTarget, distance: normalizedDistance,
    hasExplicitCenter, consumePendingSearchFrame: Boolean(arrival) && config.consumeSearchFrameOnArrival,
  });

  if (arrival) {
    onArrivalStart();
    startCrossScaleArrivalGlide({
      camera, controls, landingPosition: landing.position, landingTarget: landing.target,
      landingUp: landing.up, landingZoom: landing.zoom, landingFov: landing.fov,
      arrival, outerStore, transitionToPose, invalidate,
      onComplete: () => {
        const liveControls = prevControlsRef.current ?? controls;
        onArrivalEnd(Boolean(liveControls));
        syncAndPersistMapPose(camera, liveControls, landing.target, persistPose, config.writeSavedPose);
      },
      onCancel: () => onArrivalEnd(false),
    });
    return landing.target;
  }

  const applied = applyImmediateCameraPose(camera, controls, landing.position, landing.target, landing.up, landing.zoom, landing.fov);
  if (applied && controls) {
    if (config.resetControlsWithoutDamping) {
      isClampingRef.current = true;
      try {
        updateControlsWithoutDamping(controls);
        config.clampCameraAndControls?.(camera, controls, maxPanRadius);
      } finally { isClampingRef.current = false; }
    }
    onAppliedControls();
  }
  const snapshot = syncCameraPoseSnapshotToStore(camera, controls, landing.target);
  if (controls && !landing.isTransientZero) {
    persistMapPoseToStore(snapshot, persistPose, true, config.writeSavedPose);
  }
  return landing.target;
}
