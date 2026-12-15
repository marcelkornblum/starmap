import type React from 'react';
import { useCallback, useEffect, useRef } from 'react';
import * as THREE from 'three';
import { useThree } from '@react-three/fiber';
import { useIsomorphicLayoutEffect } from '../../../hooks/useIsomorphicLayoutEffect';
import { useCameraStore } from '../../../stores/useCameraStore';
import { useSettingsStore } from '../../../stores/useSettingsStore';
import { useUIStore } from '../../../stores/useUIStore';
import { useOptionalRouter } from '../../../hooks/useSpaLocation';
import { useOptionalSpatialEntityStoreApi } from '../entity/SpatialEntityContext';
import { consumePendingCrossScaleArrival } from '../instrument/crossScaleArrivalState';
import { useCameraTransition } from '../instrument/useCameraTransition';
import {
  type OrbitControlsLike,
  isControlsTargetWithinEpsilon,
  isOrbitControlsLike,
  resolvePositiveFiniteDistance,
} from './cameraControllerUtils';
import {
  bindGalacticControlsListeners,
  computeCameraPoseSnapshot,
  dispatchPendingSearchFrame,
  formatCenterCoordString,
  isCameraTiltedOffGalacticUp,
  persistCameraPoseToStore,
  resolveGalacticRestorePose,
  syncAndPersistGalacticPose,
  syncCameraPoseSnapshotToStore,
} from './galacticCameraHelpers';
import { startCrossScaleArrivalGlide } from './crossScaleArrivalHelpers';
import {
  applyDefaultInitialGalacticPose,
  resolveGalacticLandingPose,
  tryRestoreSavedNeighbourhoodPose,
} from './galacticLandingHelpers';

export interface GalacticCameraControllerProps {
  readonly target: [number, number, number];
  readonly distance?: number;
  readonly hasExplicitCenter?: boolean;
  readonly persistNeighbourhoodPose?: boolean;
}

export const GalacticCameraController: React.FC<GalacticCameraControllerProps> = ({
  target,
  distance,
  hasExplicitCenter = true,
  persistNeighbourhoodPose = true,
}) => {
  const camera = useThree((s) => s.camera);
  const invalidate = useThree((s) => s.invalidate);
  const rawControls = useThree((s) => s.controls);
  const controls = isOrbitControlsLike(rawControls) ? rawControls : undefined;
  const router = useOptionalRouter();
  const outerStore = useOptionalSpatialEntityStoreApi();
  const { transitionTo, transitionToPose } = useCameraTransition();
  const recenterTick = useCameraStore((s) => s.recenterTick);
  const pendingSearchFrame = useCameraStore((s) => s.pendingSearchFrame);
  const cameraMode = useCameraStore((s) => s.mode);
  const isLocked = useCameraStore((s) => s.isLocked);
  const projection = useSettingsStore((s) => s.projection);

  const prevTargetRef = useRef<[number, number, number]>([Number.NaN, Number.NaN, Number.NaN]);
  const prevDistanceRef = useRef<number>(Number.NaN);
  const prevRecenterTickRef = useRef<number>(-1);
  const prevControlsRef = useRef<OrbitControlsLike | undefined>(undefined);
  const hasRestoredRef = useRef(false);
  const pendingPanTargetRef = useRef<string | null>(null);
  const isArrivalInFlightRef = useRef(false);

  const [targetX, targetY, targetZ] = target;
  const targetPosRef = useRef({ x: targetX, y: targetY, z: targetZ });
  useEffect(() => {
    targetPosRef.current = { x: targetX, y: targetY, z: targetZ };
  }, [targetX, targetY, targetZ]);

  const saveCurrentNeighbourhoodPose = useCallback(
    (force = false) => {
      const snapshot = computeCameraPoseSnapshot(camera, controls, [
        targetPosRef.current.x,
        targetPosRef.current.y,
        targetPosRef.current.z,
      ]);
      persistCameraPoseToStore(snapshot, persistNeighbourhoodPose, force);
    },
    [camera, controls, persistNeighbourhoodPose],
  );

  useEffect(() => {
    return bindGalacticControlsListeners({
      controls,
      persistNeighbourhoodPose,
      router,
      targetPosRef,
      pendingPanTargetRef,
      saveCurrentNeighbourhoodPose,
    });
  }, [controls, persistNeighbourhoodPose, router, saveCurrentNeighbourhoodPose]);

  useEffect(() => {
    if (
      !pendingSearchFrame ||
      pendingSearchFrame.scope === 'galaxy' ||
      isArrivalInFlightRef.current ||
      !controls
    ) {
      return;
    }
    const liveRequest = useCameraStore.getState().pendingSearchFrame;
    if (!liveRequest || liveRequest.scope === 'galaxy') return;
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
    dispatchPendingSearchFrame({
      request: liveRequest,
      camera,
      controls,
      transitionTo,
      transitionToPose,
      saveCurrentNeighbourhoodPose,
      invalidate,
      onSettled: () => {
        hasRestoredRef.current = true;
      },
      prevTargetRef,
    });
  }, [
    pendingSearchFrame, camera, cameraMode, isLocked, projection,
    controls, invalidate, saveCurrentNeighbourhoodPose, transitionTo, transitionToPose,
  ]);

  useIsomorphicLayoutEffect(() => {
    const prev = prevTargetRef.current;
    const prevDist = prevDistanceRef.current;
    const prevTick = prevRecenterTickRef.current;
    const isTargetSame = prev[0] === targetX && prev[1] === targetY && prev[2] === targetZ;
    const isDistSame = distance === prevDist || (distance === undefined && Number.isNaN(prevDist));
    const isTickSame = recenterTick === prevTick;
    const isControlsSame = controls === prevControlsRef.current;
    const isInitialMount = Number.isNaN(prev[0]);

    if (isTargetSame && isDistSame && isTickSame && isControlsSame) {
      return;
    }

    if (isArrivalInFlightRef.current && isTargetSame && isDistSame && isTickSame) {
      prevControlsRef.current = controls;
      return;
    }

    const incomingCoordStr = formatCenterCoordString(targetX, targetY, targetZ);
    if (
      pendingPanTargetRef.current === incomingCoordStr &&
      isDistSame &&
      isTickSame &&
      isControlsSame
    ) {
      pendingPanTargetRef.current = null;
      prevTargetRef.current = [targetX, targetY, targetZ];
      return;
    }

    if (!isInitialMount && !hasExplicitCenter && isDistSame) {
      if (!hasRestoredRef.current && controls && isTargetSame && isTickSame) {
        controls.target.set(targetX, targetY, targetZ);
        controls.update?.();
        hasRestoredRef.current = true;
        invalidate?.();
      }
      prevControlsRef.current = controls;
      return;
    }

    if (
      !isInitialMount &&
      isTargetSame &&
      isDistSame &&
      isControlsSame &&
      isControlsTargetWithinEpsilon(controls, targetX, targetY, targetZ)
    ) {
      prevRecenterTickRef.current = recenterTick;
      return;
    }

    const commitTrackingRefs = (nextTarget: [number, number, number]) => {
      prevTargetRef.current = nextTarget;
      prevDistanceRef.current = distance ?? Number.NaN;
      prevRecenterTickRef.current = recenterTick;
      prevControlsRef.current = controls;
    };

    const saved = persistNeighbourhoodPose ? useCameraStore.getState().savedNeighbourhoodCamera : null;
    const arrival = isInitialMount ? consumePendingCrossScaleArrival('neighbourhood') : null;

    if (arrival) {
      isArrivalInFlightRef.current = true;
      const landingSaved = arrival.direction === 'in' ? null : saved;
      const landing = resolveGalacticLandingPose(
        landingSaved, targetX, targetY, targetZ, distance, hasExplicitCenter,
      );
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
          isArrivalInFlightRef.current = false;
          hasRestoredRef.current = Boolean(liveControls);
          syncAndPersistGalacticPose(camera, liveControls, landing.target, persistNeighbourhoodPose);
        },
        onCancel: () => { isArrivalInFlightRef.current = false; },
      });
      commitTrackingRefs(
        landing.isTransientZero
          ? [landing.target[0], landing.target[1], landing.target[2]]
          : [targetX, targetY, targetZ],
      );
      invalidate?.();
      return;
    }

    if (
      !hasRestoredRef.current &&
      !useUIStore.getState().isCameraTransitioning &&
      saved &&
      distance === undefined
    ) {
      const restored = tryRestoreSavedNeighbourhoodPose({
        camera, controls, saved, targetX, targetY, targetZ, hasExplicitCenter, saveCurrentNeighbourhoodPose,
      });
      if (restored) {
        if (restored.appliedControls) hasRestoredRef.current = true;
        commitTrackingRefs(restored.resolvedTarget);
        invalidate?.();
        return;
      }
    }

    if (isInitialMount && !saved) {
      const appliedControls = applyDefaultInitialGalacticPose({
        camera, controls, targetX, targetY, targetZ, distance, saveCurrentNeighbourhoodPose,
      });
      if (appliedControls) hasRestoredRef.current = true;
      commitTrackingRefs([targetX, targetY, targetZ]);
      invalidate?.();
      return;
    }

    if (!isInitialMount && !hasRestoredRef.current && controls && isTargetSame && isDistSame && isTickSame) {
      controls.target.set(targetX, targetY, targetZ);
      controls.update?.();
      hasRestoredRef.current = true;
      prevControlsRef.current = controls;
      invalidate?.();
      return;
    }

    const resolvedDistance = resolvePositiveFiniteDistance(distance);
    const consumedPendingSlug = useCameraStore.getState().pendingCenterSlug;
    const targetTuple: [number, number, number] = [targetX, targetY, targetZ];
    const onComplete = () => {
      hasRestoredRef.current = true;
      if (consumedPendingSlug && useCameraStore.getState().pendingCenterSlug === consumedPendingSlug) {
        useCameraStore.getState().setPendingCenterSlug(null);
      }
      syncCameraPoseSnapshotToStore(camera, controls, targetTuple);
      saveCurrentNeighbourhoodPose(true);
      invalidate?.();
    };

    if (isCameraTiltedOffGalacticUp(camera)) {
      transitionToPose(
        {
          target: targetTuple,
          ...(resolvedDistance !== undefined ? { distance: resolvedDistance } : {}),
          ...resolveGalacticRestorePose(camera, targetTuple),
        },
        { onComplete },
      );
    } else {
      transitionTo(targetTuple, {
        ...(resolvedDistance !== undefined ? { targetDistance: resolvedDistance } : {}),
        onComplete,
      });
    }

    commitTrackingRefs(targetTuple);
  }, [
    targetX, targetY, targetZ, distance, hasExplicitCenter, persistNeighbourhoodPose,
    recenterTick, camera, controls, outerStore, invalidate,
    saveCurrentNeighbourhoodPose, transitionTo, transitionToPose,
  ]);

  return null;
};
