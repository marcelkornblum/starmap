import type React from 'react';
import { useCallback, useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { useThree } from '@react-three/fiber';
import { useIsomorphicLayoutEffect } from '../../../hooks/useIsomorphicLayoutEffect';
import { useCameraStore } from '../../../stores/useCameraStore';
import { useSettingsStore } from '../../../stores/useSettingsStore';
import { useUIStore } from '../../../stores/useUIStore';
import { useOptionalSpatialEntityStoreApi } from '../entity/SpatialEntityContext';
import { useCameraTransition } from '../instrument/useCameraTransition';
import { computeCameraPoseSnapshot, isControlsTargetWithinEpsilon, isOrbitControlsLike } from './cameraControllerUtils';
import type { MapControlsLike } from './cameraControllerUtils';
import { type MapCameraScale, getMapCameraScaleConfig } from './mapCameraConfig';
import {
  applyMapInitialMountPose, bindMapControlsListeners, dispatchMapSearchFrame, isCameraTiltedOffGalacticUp,
  persistMapPoseToStore, resolveGalacticRestorePose, syncAndPersistMapPose, syncCameraPoseSnapshotToStore,
  updateControlsWithoutDamping,
} from './mapCameraHelpers';
import type { GalaxyPoseMode } from './mapLandingPoses';

export interface MapCameraControllerProps {
  readonly scale: MapCameraScale;
  readonly poseMode?: GalaxyPoseMode;
  readonly target?: readonly [number, number, number];
  readonly distance?: number;
  readonly hasExplicitCenter?: boolean;
  readonly suppressCenterTransition?: boolean;
  readonly persistPose?: boolean;
  readonly maxPanRadius?: number;
  readonly onPanCommit?: (target: readonly [number, number, number]) => void;
}

const ECHO_TARGET_EPSILON = 0.15;
const ALREADY_AT_TARGET_EPSILON = 1e-4;

/**
 * Unified camera controller for `/galaxy` and `/neighbourhood`, configured per scale
 * without importing router APIs. Pan commits are emitted via `onPanCommit` so views own URL sync.
 */
export const MapCameraController: React.FC<MapCameraControllerProps> = ({
  scale, poseMode = 'landing', target, distance, hasExplicitCenter,
  suppressCenterTransition = false, persistPose = true, maxPanRadius, onPanCommit,
}) => {
  const config = getMapCameraScaleConfig(scale);
  const effectiveHasExplicitCenter = hasExplicitCenter ?? config.defaultHasExplicitCenter;
  const camera = useThree((s) => s.camera);
  const invalidate = useThree((s) => s.invalidate);
  const rawControls = useThree((s) => s.controls);
  const controls: MapControlsLike | undefined = isOrbitControlsLike(rawControls) ? rawControls : undefined;
  const outerStore = useOptionalSpatialEntityStoreApi();
  const { transitionTo, transitionToPose } = useCameraTransition();

  const recenterTick = useCameraStore((s) => s.recenterTick);
  const pendingSearchFrame = useCameraStore((s) => s.pendingSearchFrame);
  const cameraMode = useCameraStore((s) => s.mode);
  const isLocked = useCameraStore((s) => s.isLocked);
  const projection = useSettingsStore((s) => s.projection);

  const targetX = target?.[0] ?? Number.NaN;
  const targetY = target?.[1] ?? Number.NaN;
  const targetZ = target?.[2] ?? Number.NaN;

  const prevPoseModeRef = useRef<GalaxyPoseMode | null>(null);
  const prevTargetRef = useRef<[number, number, number]>([Number.NaN, Number.NaN, Number.NaN]);
  const prevPropTargetRef = useRef<[number, number, number]>([Number.NaN, Number.NaN, Number.NaN]);
  const prevDistanceRef = useRef<number>(Number.NaN);
  const prevRecenterTickRef = useRef<number>(-1);
  const prevControlsRef = useRef<MapControlsLike | undefined>(undefined);
  const hasRestoredRef = useRef(false);
  const isArrivalInFlightRef = useRef(false);
  const [arrivalSettledTick, setArrivalSettledTick] = useState(0);
  const isClampingRef = useRef(false);
  const fallbackTargetRef = useRef<[number, number, number]>([config.defaultTarget[0], config.defaultTarget[1], config.defaultTarget[2]]);
  const targetPosRef = useRef<{ x: number; y: number; z: number }>({
    x: Number.isNaN(targetX) ? config.defaultTarget[0] : targetX,
    y: Number.isNaN(targetY) ? config.defaultTarget[1] : targetY,
    z: Number.isNaN(targetZ) ? config.defaultTarget[2] : targetZ,
  });

  const saveCurrentPose = useCallback(
    (force = false) => {
      const snapshot = computeCameraPoseSnapshot(camera, controls, fallbackTargetRef.current);
      persistMapPoseToStore(snapshot, persistPose, force, config.writeSavedPose);
    },
    [camera, controls, persistPose, config],
  );

  useEffect(
    () => bindMapControlsListeners({
      config, camera, controls, persistPose, maxPanRadius, isClampingRef,
      hasRestoredRef, targetPosRef, onPanCommit, invalidate, saveCurrentPose,
    }),
    [config, camera, controls, persistPose, maxPanRadius, onPanCommit, invalidate, saveCurrentPose],
  );

  useEffect(() => {
    if (!pendingSearchFrame || isArrivalInFlightRef.current || !controls) return;
    const liveRequest = useCameraStore.getState().pendingSearchFrame;
    if (!liveRequest) return;
    if (
      liveRequest.unlockOrthographic &&
      (isLocked || cameraMode === 'orthographic' || useSettingsStore.getState().projection === 'top-down' || !(camera instanceof THREE.PerspectiveCamera))
    ) {
      if (useSettingsStore.getState().projection === 'top-down') useSettingsStore.getState().setProjection('3d');
      useCameraStore.getState().setLocked(false);
      return;
    }
    useCameraStore.getState().clearSearchFrame();
    dispatchMapSearchFrame({
      config, request: liveRequest, camera, controls, transitionTo, transitionToPose,
      saveCurrentPose, invalidate, prevTargetRef,
      onSettled: (frameTarget) => {
        hasRestoredRef.current = true;
        fallbackTargetRef.current = frameTarget;
        targetPosRef.current = { x: frameTarget[0], y: frameTarget[1], z: frameTarget[2] };
      },
    });
  }, [config, pendingSearchFrame, arrivalSettledTick, camera, cameraMode, isLocked, projection, controls, invalidate, saveCurrentPose, transitionTo, transitionToPose]);

  useIsomorphicLayoutEffect(() => {
    config.syncControlsConstraints?.(controls);
    const isInitialMount = prevPoseModeRef.current === null;
    const prevProp = prevPropTargetRef.current;
    const isTargetSame = (Number.isNaN(targetX) && Number.isNaN(prevProp[0])) || (prevProp[0] === targetX && prevProp[1] === targetY && prevProp[2] === targetZ);
    const prevDist = prevDistanceRef.current;
    const isDistSame = distance === prevDist || (distance === undefined && Number.isNaN(prevDist));
    const isPoseModeSame = prevPoseModeRef.current === poseMode;
    const isTickSame = recenterTick === prevRecenterTickRef.current;
    const isControlsSame = controls === prevControlsRef.current;

    if (!isInitialMount && isPoseModeSame && isTargetSame && isDistSame && isTickSame && isControlsSame) return;
    if (isArrivalInFlightRef.current && isPoseModeSame && isTargetSame && isDistSame && isTickSame) {
      prevControlsRef.current = controls;
      return;
    }
    if (!isInitialMount && suppressCenterTransition && !Number.isNaN(targetX) && isPoseModeSame && isDistSame && isTickSame && isControlsSame) {
      const isNear = controls?.target
        ? Math.hypot(controls.target.x - targetX, controls.target.y - targetY, controls.target.z - targetZ) <= ECHO_TARGET_EPSILON
        : true;
      if (isNear) {
        const nextTuple: [number, number, number] = [targetX, targetY, targetZ];
        fallbackTargetRef.current = nextTuple;
        prevTargetRef.current = nextTuple;
        prevPropTargetRef.current = nextTuple;
        targetPosRef.current = { x: targetX, y: targetY, z: targetZ };
        return;
      }
    }

    const explicitTarget: readonly [number, number, number] | undefined = Number.isNaN(targetX) ? undefined : [targetX, targetY, targetZ];
    const normalizedDistance = config.normalizeDistance(distance);
    const snapControlsToTarget = (liveControls: MapControlsLike) => {
      const applied = prevTargetRef.current;
      if (!config.resetControlsWithoutDamping) {
        liveControls.target.set(applied[0], applied[1], applied[2]);
        liveControls.update?.();
        hasRestoredRef.current = true;
        invalidate?.();
        return;
      }
      const saved = persistPose ? config.readSavedPose() : null;
      const landing = config.resolveLandingPose({
        saved, poseMode, target: explicitTarget, distance: normalizedDistance,
        hasExplicitCenter: effectiveHasExplicitCenter, consumePendingSearchFrame: false,
      });
      isClampingRef.current = true;
      try {
        liveControls.target.set(applied[0], applied[1], applied[2]);
        camera.position.set(landing.position[0], landing.position[1], landing.position[2]);
        camera.up.set(landing.up[0], landing.up[1], landing.up[2]);
        updateControlsWithoutDamping(liveControls);
        config.clampCameraAndControls?.(camera, liveControls, maxPanRadius);
      } finally { isClampingRef.current = false; }
      hasRestoredRef.current = true;
      syncAndPersistMapPose(camera, liveControls, applied, persistPose, config.writeSavedPose);
      invalidate?.();
    };

    const guardNoExplicitCenter = !isInitialMount && !effectiveHasExplicitCenter && isDistSame && (!config.recenterWhenNoExplicitCenter || (isPoseModeSame && isTickSame));
    if (guardNoExplicitCenter) {
      const canSnap = config.recenterWhenNoExplicitCenter ? (!hasRestoredRef.current || !isControlsSame) : (!hasRestoredRef.current && isTickSame);
      if (canSnap && !useUIStore.getState().isCameraTransitioning && controls && isTargetSame) snapControlsToTarget(controls);
      prevControlsRef.current = controls;
      return;
    }
    if (!isInitialMount && !config.recenterWhenNoExplicitCenter && isTargetSame && isDistSame && isControlsSame && !Number.isNaN(targetX) && isControlsTargetWithinEpsilon(controls, targetX, targetY, targetZ)) {
      prevRecenterTickRef.current = recenterTick;
      return;
    }

    const commitTrackingRefs = (resolvedTarget: readonly [number, number, number]) => {
      const tuple: [number, number, number] = [resolvedTarget[0], resolvedTarget[1], resolvedTarget[2]];
      fallbackTargetRef.current = tuple;
      targetPosRef.current = { x: tuple[0], y: tuple[1], z: tuple[2] };
      prevPoseModeRef.current = poseMode;
      prevTargetRef.current = tuple;
      prevPropTargetRef.current = [targetX, targetY, targetZ];
      prevDistanceRef.current = distance ?? Number.NaN;
      prevRecenterTickRef.current = recenterTick;
      prevControlsRef.current = controls;
    };

    if (isInitialMount) {
      const landingTarget = applyMapInitialMountPose({
        config, camera, controls, prevControlsRef, isClampingRef, poseMode, explicitTarget, normalizedDistance,
        hasExplicitCenter: effectiveHasExplicitCenter, persistPose, maxPanRadius, outerStore, transitionToPose, invalidate,
        onArrivalStart: () => { isArrivalInFlightRef.current = true; },
        onArrivalEnd: (applied) => {
          isArrivalInFlightRef.current = false;
          if (applied) hasRestoredRef.current = true;
          setArrivalSettledTick((t) => t + 1);
        },
        onAppliedControls: () => { hasRestoredRef.current = true; },
      });
      commitTrackingRefs(landingTarget);
      invalidate?.();
      return;
    }
    if ((!hasRestoredRef.current || !isControlsSame) && !useUIStore.getState().isCameraTransitioning && controls && isPoseModeSame && isTargetSame && isDistSame && isTickSame) {
      snapControlsToTarget(controls);
      prevControlsRef.current = controls;
      return;
    }

    const nextPose = config.resolveLandingPose({
      saved: null, poseMode, target: explicitTarget, distance: normalizedDistance,
      hasExplicitCenter: effectiveHasExplicitCenter, consumePendingSearchFrame: false,
    });
    const nextTargetTuple: [number, number, number] = [nextPose.target[0], nextPose.target[1], nextPose.target[2]];
    const consumedPendingSlug = useCameraStore.getState().pendingCenterSlug;
    const onComplete = () => {
      hasRestoredRef.current = true;
      if (consumedPendingSlug && useCameraStore.getState().pendingCenterSlug === consumedPendingSlug) {
        useCameraStore.getState().setPendingCenterSlug(null);
      }
      syncCameraPoseSnapshotToStore(camera, controls, nextTargetTuple);
      saveCurrentPose(true);
      invalidate?.();
    };
    const isAlreadyAtTarget = controls?.target
      ? Math.hypot(controls.target.x - nextTargetTuple[0], controls.target.y - nextTargetTuple[1], controls.target.z - nextTargetTuple[2]) < ALREADY_AT_TARGET_EPSILON
      : false;

    if (config.usePoseTransitionForDistance && (!isPoseModeSame || normalizedDistance !== undefined)) {
      transitionToPose({ position: nextPose.position, target: nextTargetTuple, up: nextPose.up, fov: nextPose.fov }, { onComplete });
    } else if (isCameraTiltedOffGalacticUp(camera)) {
      transitionToPose({
        target: nextTargetTuple,
        ...(!config.usePoseTransitionForDistance && normalizedDistance !== undefined ? { distance: normalizedDistance } : {}),
        ...resolveGalacticRestorePose(camera, nextTargetTuple),
      }, { onComplete });
    } else if (config.usePoseTransitionForDistance && isAlreadyAtTarget) {
      onComplete();
    } else {
      transitionTo(nextTargetTuple, {
        ...(!config.usePoseTransitionForDistance && normalizedDistance !== undefined ? { targetDistance: normalizedDistance } : {}),
        onComplete,
      });
    }
    commitTrackingRefs(nextTargetTuple);
  }, [
    config, poseMode, targetX, targetY, targetZ, distance, effectiveHasExplicitCenter,
    suppressCenterTransition, persistPose, maxPanRadius, recenterTick, camera,
    controls, outerStore, invalidate, saveCurrentPose, transitionTo, transitionToPose,
  ]);

  return null;
};
