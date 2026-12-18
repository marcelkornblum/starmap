import type React from 'react';
import { useCallback, useEffect, useRef } from 'react';
import * as THREE from 'three';
import { useThree } from '@react-three/fiber';
import { useIsomorphicLayoutEffect } from '../../../hooks/useIsomorphicLayoutEffect';
import { useCameraStore } from '../../../stores/useCameraStore';
import { useSettingsStore } from '../../../stores/useSettingsStore';
import { useOptionalSpatialEntityStoreApi } from '../entity/SpatialEntityContext';
import { useCameraTransition } from '../instrument/useCameraTransition';
import { isOrbitControlsLike } from './cameraControllerUtils';
import {
  isCameraTiltedOffGalacticUp,
  resolveGalacticRestorePose,
  syncCameraPoseSnapshotToStore,
} from './galacticCameraHelpers';
import {
  DEFAULT_GALAXY_MAX_PAN_RADIUS_KPC,
  type GalaxyControlsLike,
  clampGalaxyCameraDistance,
  clampGalaxyPanAndDistance,
  syncGalaxyControlsConstraints,
} from './galaxyCameraClamp';
import {
  applyGalaxyInitialMountPose,
  bindGalaxyControlsListeners,
  computeCameraPoseSnapshot,
  dispatchGalaxySearchFrame,
  persistGalaxyPoseToStore,
  syncAndPersistGalaxyPose,
} from './galaxyCameraHelpers';
import {
  type GalaxyPoseMode,
  resolveGalaxyLandingPose,
} from './galaxyLandingHelpers';

export interface GalaxyCameraControllerProps {
  readonly poseMode?: GalaxyPoseMode;
  readonly target?: readonly [number, number, number];
  readonly distance?: number;
  readonly hasExplicitCenter?: boolean;
  readonly persistGalaxyPose?: boolean;
  readonly maxPanRadiusKpc?: number;
}

export const GalaxyCameraController: React.FC<GalaxyCameraControllerProps> = ({
  poseMode = 'landing',
  target,
  distance,
  hasExplicitCenter = target !== undefined,
  persistGalaxyPose = true,
  maxPanRadiusKpc = DEFAULT_GALAXY_MAX_PAN_RADIUS_KPC,
}) => {
  const camera = useThree((s) => s.camera);
  const invalidate = useThree((s) => s.invalidate);
  const rawControls = useThree((s) => s.controls);
  const controls: GalaxyControlsLike | undefined = isOrbitControlsLike(rawControls) ? rawControls : undefined;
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
  const prevControlsRef = useRef<GalaxyControlsLike | undefined>(undefined);
  const hasRestoredRef = useRef(false);
  const isArrivalInFlightRef = useRef(false);
  const isClampingRef = useRef(false);
  const fallbackTargetRef = useRef<[number, number, number]>([0, 0, 0]);

  const saveCurrentGalaxyPose = useCallback(
    (force = false) => {
      const snapshot = computeCameraPoseSnapshot(camera, controls, fallbackTargetRef.current);
      persistGalaxyPoseToStore(snapshot, persistGalaxyPose, force);
    },
    [camera, controls, persistGalaxyPose],
  );

  useEffect(() => {
    return bindGalaxyControlsListeners({
      camera, controls, persistGalaxyPose, maxPanRadiusKpc, isClampingRef, hasRestoredRef, invalidate, saveCurrentGalaxyPose,
    });
  }, [camera, controls, persistGalaxyPose, maxPanRadiusKpc, invalidate, saveCurrentGalaxyPose]);

  useEffect(() => {
    if (!pendingSearchFrame || isArrivalInFlightRef.current || !controls) return;
    const liveRequest = useCameraStore.getState().pendingSearchFrame;
    if (!liveRequest) return;
    if (
      liveRequest.unlockOrthographic &&
      (isLocked ||
        cameraMode === 'orthographic' ||
        useSettingsStore.getState().projection === 'top-down' ||
        !(camera instanceof THREE.PerspectiveCamera))
    ) {
      if (useSettingsStore.getState().projection === 'top-down') {
        useSettingsStore.getState().setProjection('3d');
      }
      useCameraStore.getState().setLocked(false);
      return;
    }
    useCameraStore.getState().clearSearchFrame();
    dispatchGalaxySearchFrame({
      request: liveRequest,
      camera,
      controls,
      transitionTo,
      transitionToPose,
      saveCurrentGalaxyPose,
      invalidate,
      onSettled: () => { hasRestoredRef.current = true; },
      prevTargetRef,
    });
  }, [
    pendingSearchFrame, camera, cameraMode, isLocked, projection,
    controls, invalidate, saveCurrentGalaxyPose, transitionTo, transitionToPose,
  ]);

  useIsomorphicLayoutEffect(() => {
    syncGalaxyControlsConstraints(controls);
    const isInitialMount = prevPoseModeRef.current === null;
    const prevProp = prevPropTargetRef.current;
    const isTargetSame =
      (Number.isNaN(targetX) && Number.isNaN(prevProp[0])) ||
      (prevProp[0] === targetX && prevProp[1] === targetY && prevProp[2] === targetZ);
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

    if (!isInitialMount && !hasExplicitCenter && isPoseModeSame && isDistSame && isTickSame) {
      if (!hasRestoredRef.current && controls && isTargetSame) {
        const applied = prevTargetRef.current;
        controls.target.set(applied[0], applied[1], applied[2]);
        controls.update?.();
        clampGalaxyPanAndDistance(camera, controls, maxPanRadiusKpc);
        hasRestoredRef.current = true;
        syncAndPersistGalaxyPose(camera, controls, applied, persistGalaxyPose);
        invalidate?.();
      }
      prevControlsRef.current = controls;
      return;
    }

    const explicitTarget = Number.isNaN(targetX) ? undefined : ([targetX, targetY, targetZ] as const);
    const clampedDistance = clampGalaxyCameraDistance(distance);
    const commitTrackingRefs = (resolvedTarget: readonly [number, number, number]) => {
      const tuple: [number, number, number] = [resolvedTarget[0], resolvedTarget[1], resolvedTarget[2]];
      fallbackTargetRef.current = tuple;
      prevPoseModeRef.current = poseMode;
      prevTargetRef.current = tuple;
      prevPropTargetRef.current = [targetX, targetY, targetZ];
      prevDistanceRef.current = distance ?? Number.NaN;
      prevRecenterTickRef.current = recenterTick;
      prevControlsRef.current = controls;
    };

    if (isInitialMount) {
      const landingTarget = applyGalaxyInitialMountPose({
        camera, controls, prevControlsRef, poseMode, explicitTarget, clampedDistance,
        persistGalaxyPose, maxPanRadiusKpc, outerStore, transitionToPose, invalidate,
        onArrivalStart: () => { isArrivalInFlightRef.current = true; },
        onArrivalEnd: (applied) => { isArrivalInFlightRef.current = false; if (applied) hasRestoredRef.current = true; },
        onAppliedControls: () => { hasRestoredRef.current = true; },
      });
      commitTrackingRefs(landingTarget);
      invalidate?.();
      return;
    }

    if (!hasRestoredRef.current && controls && isPoseModeSame && isTargetSame && isDistSame && isTickSame) {
      const applied = prevTargetRef.current;
      controls.target.set(applied[0], applied[1], applied[2]);
      controls.update?.();
      clampGalaxyPanAndDistance(camera, controls, maxPanRadiusKpc);
      hasRestoredRef.current = true;
      syncAndPersistGalaxyPose(camera, controls, applied, persistGalaxyPose);
      prevControlsRef.current = controls;
      invalidate?.();
      return;
    }

    const nextPose = resolveGalaxyLandingPose({ saved: null, poseMode, target: explicitTarget, distance: clampedDistance });
    const nextTargetTuple: [number, number, number] = [nextPose.target[0], nextPose.target[1], nextPose.target[2]];
    const onComplete = () => {
      hasRestoredRef.current = true;
      syncCameraPoseSnapshotToStore(camera, controls, nextTargetTuple);
      saveCurrentGalaxyPose(true);
      invalidate?.();
    };

    const isAlreadyAtTarget = controls?.target
      ? Math.hypot(
          controls.target.x - nextTargetTuple[0],
          controls.target.y - nextTargetTuple[1],
          controls.target.z - nextTargetTuple[2],
        ) < 1e-4
      : false;

    if (!isPoseModeSame || clampedDistance !== undefined) {
      transitionToPose({ position: nextPose.position, target: nextTargetTuple, up: nextPose.up, fov: nextPose.fov }, { onComplete });
    } else if (isCameraTiltedOffGalacticUp(camera)) {
      transitionToPose({ target: nextTargetTuple, ...resolveGalacticRestorePose(camera, nextTargetTuple) }, { onComplete });
    } else if (isAlreadyAtTarget) {
      onComplete();
    } else {
      transitionTo(nextTargetTuple, { onComplete });
    }

    commitTrackingRefs(nextTargetTuple);
  }, [
    poseMode, targetX, targetY, targetZ, distance, hasExplicitCenter, persistGalaxyPose,
    maxPanRadiusKpc, recenterTick, camera, controls, outerStore, invalidate,
    saveCurrentGalaxyPose, transitionTo, transitionToPose,
  ]);

  return null;
};
