import * as THREE from 'three';
import type { AppRouterAdapter } from '../../../hooks/useSpaLocation';
import {
  useCameraStore,
  type SavedGalaxyCameraPose,
  type SearchFrameRequest,
} from '../../../stores/useCameraStore';
import { useUIStore } from '../../../stores/useUIStore';
import type { SpatialEntityStore } from '../entity/SpatialEntityStore';
import {
  consumePendingCrossScaleArrival,
  hasPendingCrossScaleArrival,
} from '../instrument/crossScaleArrivalState';
import type { CameraTransitionApi } from '../instrument/useCameraTransition';
import { startCrossScaleArrivalGlide } from './crossScaleArrivalHelpers';
import {
  type CameraPoseSnapshot,
  DEFAULT_GALACTIC_UP,
  applyImmediateCameraPose,
  computeCameraPoseSnapshot,
  isCameraTiltedOffGalacticUp,
  navigatePanCenterToRouter,
  resolveGalacticRestorePose,
  syncCameraPoseSnapshotToStore,
} from './galacticCameraHelpers';
import {
  GALAXY_MAX_DISTANCE_KPC,
  type GalaxyControlsLike,
  clampGalaxyCameraDistance,
  clampGalaxyPanAndDistance,
} from './galaxyCameraClamp';
import {
  type GalaxyPoseMode,
  resolveGalaxyLandingPose,
} from './galaxyLandingHelpers';

const POSE_DIFF_EPSILON = 0.002;
const GALACTIC_UP_DOT_THRESHOLD = 0.9999;

function isGalacticUpVector(up: readonly [number, number, number]): boolean {
  const len = Math.hypot(up[0], up[1], up[2]);
  return len > 1e-6 && up[2] / len >= GALACTIC_UP_DOT_THRESHOLD;
}

/**
 * Persists the live `/galaxy` pose strictly to `savedGalaxyCamera` without touching `savedNeighbourhoodCamera`.
 */
export function persistGalaxyPoseToStore(
  snapshot: CameraPoseSnapshot,
  persistGalaxyPose: boolean,
  force: boolean,
): void {
  if (!persistGalaxyPose) return;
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

  if (force || posDiff > POSE_DIFF_EPSILON || targetDiff > POSE_DIFF_EPSILON || distDiff > POSE_DIFF_EPSILON) {
    if (force) {
      const savedPose: SavedGalaxyCameraPose = {
        position: snapshot.position,
        target: snapshot.target,
        up: snapshot.up,
        zoom: snapshot.zoom,
        focalDistance: snapshot.focalDistance,
      };
      store.setSavedGalaxyCamera(savedPose);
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

export function syncAndPersistGalaxyPose(
  camera: THREE.Camera,
  controls: GalaxyControlsLike | undefined,
  fallbackTarget: readonly [number, number, number],
  persistGalaxyPose: boolean,
): void {
  const snapshot = syncCameraPoseSnapshotToStore(camera, controls, fallbackTarget);
  if (controls) persistGalaxyPoseToStore(snapshot, persistGalaxyPose, true);
}

export function bindGalaxyControlsListeners(params: {
  camera: THREE.Camera;
  controls: GalaxyControlsLike | undefined;
  persistGalaxyPose: boolean;
  maxPanRadiusKpc: number;
  isClampingRef: { current: boolean };
  hasRestoredRef?: { readonly current: boolean };
  router?: AppRouterAdapter;
  targetPosRef?: { readonly current: { readonly x: number; readonly y: number; readonly z: number } };
  pendingPanTargetRef?: { current: string | null };
  invalidate?: () => void;
  saveCurrentGalaxyPose: (force?: boolean) => void;
}): (() => void) | undefined {
  const {
    camera, controls, persistGalaxyPose, maxPanRadiusKpc, isClampingRef,
    hasRestoredRef, router, targetPosRef, pendingPanTargetRef, invalidate, saveCurrentGalaxyPose,
  } = params;
  if (!controls?.addEventListener || !controls?.removeEventListener) return undefined;

  const applyClampIfNeeded = () => {
    if (!clampGalaxyPanAndDistance(camera, controls, maxPanRadiusKpc)) return;
    isClampingRef.current = true;
    try { controls.update?.(); } finally { isClampingRef.current = false; }
    invalidate?.();
  };

  const handleChange = () => {
    if (isClampingRef.current || useUIStore.getState().isCameraTransitioning) return;
    applyClampIfNeeded();
    if (persistGalaxyPose && (hasRestoredRef?.current ?? true)) saveCurrentGalaxyPose(false);
  };
  const handleEnd = () => {
    if (isClampingRef.current || useUIStore.getState().isCameraTransitioning) return;
    applyClampIfNeeded();
    if (persistGalaxyPose && (hasRestoredRef?.current ?? true)) {
      saveCurrentGalaxyPose(true);
      if (targetPosRef && pendingPanTargetRef) {
        navigatePanCenterToRouter(router, controls, targetPosRef.current, pendingPanTargetRef);
      }
    }
  };

  controls.addEventListener('change', handleChange);
  controls.addEventListener('end', handleEnd);
  return () => {
    if (
      persistGalaxyPose &&
      (hasRestoredRef?.current ?? true) &&
      !useUIStore.getState().isCameraTransitioning &&
      !hasPendingCrossScaleArrival()
    ) {
      saveCurrentGalaxyPose(true);
    }
    controls.removeEventListener?.('change', handleChange);
    controls.removeEventListener?.('end', handleEnd);
  };
}

export function dispatchGalaxySearchFrame(params: {
  request: SearchFrameRequest;
  camera: THREE.Camera;
  controls: GalaxyControlsLike | undefined;
  transitionTo: CameraTransitionApi['transitionTo'];
  transitionToPose: CameraTransitionApi['transitionToPose'];
  saveCurrentGalaxyPose: (force?: boolean) => void;
  invalidate?: () => void;
  onSettled: () => void;
  prevTargetRef: { current: [number, number, number] };
}): void {
  const { request, camera, controls, transitionTo, transitionToPose, saveCurrentGalaxyPose, invalidate, onSettled, prevTargetRef } = params;
  const frameTarget: [number, number, number] = [request.target[0], request.target[1], request.target[2]];
  const clampedDistance = clampGalaxyCameraDistance(request.distance) ?? GALAXY_MAX_DISTANCE_KPC;
  prevTargetRef.current = frameTarget;

  const onComplete = () => {
    onSettled();
    syncCameraPoseSnapshotToStore(camera, controls, frameTarget);
    saveCurrentGalaxyPose(true);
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
        distance: clampedDistance,
        ...(resolvedDir ? { direction: resolvedDir } : {}),
        ...(resolvedUp ? { up: resolvedUp } : {}),
      },
      { onComplete },
    );
    return;
  }

  if (isCameraTiltedOffGalacticUp(camera)) {
    transitionToPose(
      { target: frameTarget, distance: clampedDistance, ...resolveGalacticRestorePose(camera, frameTarget) },
      { onComplete },
    );
    return;
  }

  transitionTo(frameTarget, { targetDistance: clampedDistance, onComplete });
}

export function updateGalaxyControlsWithoutDamping(controls: GalaxyControlsLike): void {
  if (typeof controls.saveState === 'function' && typeof controls.reset === 'function') {
    controls.saveState();
    controls.reset();
  } else {
    controls.update?.();
  }
}

export function applyGalaxyInitialMountPose(params: {
  camera: THREE.Camera;
  controls: GalaxyControlsLike | undefined;
  prevControlsRef: { current: GalaxyControlsLike | undefined };
  isClampingRef?: { current: boolean };
  poseMode: GalaxyPoseMode;
  explicitTarget: readonly [number, number, number] | undefined;
  clampedDistance: number | undefined;
  persistGalaxyPose: boolean;
  maxPanRadiusKpc: number;
  outerStore: SpatialEntityStore | null | undefined;
  transitionToPose: CameraTransitionApi['transitionToPose'];
  invalidate?: () => void;
  onArrivalStart: () => void;
  onArrivalEnd: (appliedControls: boolean) => void;
  onAppliedControls: () => void;
}): readonly [number, number, number] {
  const {
    camera, controls, prevControlsRef, isClampingRef, poseMode, explicitTarget, clampedDistance,
    persistGalaxyPose, maxPanRadiusKpc, outerStore, transitionToPose, invalidate,
    onArrivalStart, onArrivalEnd, onAppliedControls,
  } = params;

  const saved = persistGalaxyPose ? useCameraStore.getState().savedGalaxyCamera : null;
  const landing = resolveGalaxyLandingPose({
    saved,
    poseMode,
    target: explicitTarget,
    distance: clampedDistance,
  });
  const arrival = consumePendingCrossScaleArrival('galaxy');

  if (arrival) {
    onArrivalStart();
    startCrossScaleArrivalGlide({
      camera,
      controls,
      landingPosition: landing.position,
      landingTarget: landing.target,
      landingUp: landing.up,
      landingZoom: landing.zoom,
      landingFov: landing.fov,
      arrival,
      outerStore,
      transitionToPose,
      invalidate,
      onComplete: () => {
        const liveControls = prevControlsRef.current ?? controls;
        onArrivalEnd(Boolean(liveControls));
        syncAndPersistGalaxyPose(camera, liveControls, landing.target, persistGalaxyPose);
      },
      onCancel: () => onArrivalEnd(false),
    });
    return landing.target;
  }

  const applied = applyImmediateCameraPose(
    camera, controls, landing.position, landing.target, landing.up, landing.zoom, landing.fov,
  );
  if (applied && controls) {
    if (isClampingRef) isClampingRef.current = true;
    try {
      updateGalaxyControlsWithoutDamping(controls);
      clampGalaxyPanAndDistance(camera, controls, maxPanRadiusKpc);
    } finally {
      if (isClampingRef) isClampingRef.current = false;
    }
    onAppliedControls();
  }
  syncAndPersistGalaxyPose(camera, controls, landing.target, persistGalaxyPose);
  return landing.target;
}

export { computeCameraPoseSnapshot };
