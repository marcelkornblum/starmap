import type React from 'react';
import { useEffect, useRef } from 'react';
import { useThree } from '@react-three/fiber';
import { MACRO_GALAXY_FRAME } from '../../../../config/referenceFrames';
import { useIsomorphicLayoutEffect } from '../../../../hooks/useIsomorphicLayoutEffect';
import { useCameraStore } from '../../../../stores/useCameraStore';
import { useUIStore } from '../../../../stores/useUIStore';
import type { GalaxyCameraPreset } from '../../../../types/galaxyField';
import { useOptionalSpatialEntityStoreApi } from '../../entity/SpatialEntityContext';
import { syncControlsDistance } from '../../instrument/cameraRigZoomAndPan';
import { consumePendingCrossScaleArrival } from '../../instrument/crossScaleArrivalState';
import { useCameraTransition } from '../../instrument/useCameraTransition';
import {
  type OrbitControlsLike,
  isOrbitControlsLike,
} from '../cameraControllerUtils';
import { startCrossScaleArrivalGlide } from '../crossScaleArrivalHelpers';
import { applyImmediateCameraPose } from '../galacticCameraHelpers';
import {
  GALAXY_PAN_HALF_EXTENT_KPC,
  clampGalaxyControlsPose,
  resolveGalaxyLandingPose,
  syncGalaxyCameraPoseToStore,
} from './galaxyCameraHelpers';

export interface GalaxyCameraControllerProps {
  readonly initialPreset?: GalaxyCameraPreset;
  readonly arrivalPreset?: GalaxyCameraPreset;
}

const POSE_MATCH_EPSILON_KPC = 1e-2;

function isPoseWithinEpsilon(
  cameraPos: { readonly x: number; readonly y: number; readonly z: number },
  targetPos: { readonly x: number; readonly y: number; readonly z: number },
  nextPos: readonly [number, number, number],
  nextTarget: readonly [number, number, number],
): boolean {
  const posDiff = Math.hypot(
    cameraPos.x - nextPos[0],
    cameraPos.y - nextPos[1],
    cameraPos.z - nextPos[2],
  );
  const tgtDiff = Math.hypot(
    targetPos.x - nextTarget[0],
    targetPos.y - nextTarget[1],
    targetPos.z - nextTarget[2],
  );
  return posDiff < POSE_MATCH_EPSILON_KPC && tgtDiff < POSE_MATCH_EPSILON_KPC;
}

/**
 * Coordinates galaxy-scale camera initialisation, cross-scale arrivals from
 * `/neighbourhood`, preset transitions, and `0.55–95 kpc` zoom / pan clamps
 * with `CanvasClampGlow` bumps over Starmap's shared `<OrbitControls>`.
 */
export const GalaxyCameraController: React.FC<GalaxyCameraControllerProps> = ({
  initialPreset,
  arrivalPreset,
}) => {
  const camera = useThree((s) => s.camera);
  const invalidate = useThree((s) => s.invalidate);
  const rawControls = useThree((s) => s.controls);
  const controls = isOrbitControlsLike(rawControls) ? rawControls : undefined;
  const outerStore = useOptionalSpatialEntityStoreApi();
  const { transitionToPose } = useCameraTransition();
  const recenterTick = useCameraStore((s) => s.recenterTick);

  const hasMountedRef = useRef(false);
  const hasAppliedControlsRef = useRef(false);
  const hasConsumedArrivalRef = useRef(false);
  const isArrivalInFlightRef = useRef(false);
  const prevControlsRef = useRef<OrbitControlsLike | undefined>(undefined);
  const prevPresetRef = useRef<GalaxyCameraPreset | undefined>(undefined);
  const prevRecenterTickRef = useRef<number>(recenterTick);
  const landingTargetRef = useRef<[number, number, number]>([
    MACRO_GALAXY_FRAME.camera.defaultTarget[0],
    MACRO_GALAXY_FRAME.camera.defaultTarget[1],
    MACRO_GALAXY_FRAME.camera.defaultTarget[2],
  ]);

  useEffect(() => {
    if (!controls) return;
    syncControlsDistance(
      controls,
      MACRO_GALAXY_FRAME.camera.minDistance,
      MACRO_GALAXY_FRAME.camera.maxDistance,
    );

    if (!controls.addEventListener || !controls.removeEventListener) return;

    const handleChange = () => {
      if (useUIStore.getState().isCameraTransitioning || isArrivalInFlightRef.current) {
        return;
      }
      clampGalaxyControlsPose({
        camera,
        controls,
        panHalfExtent: GALAXY_PAN_HALF_EXTENT_KPC,
        minDistance: MACRO_GALAXY_FRAME.camera.minDistance,
        maxDistance: MACRO_GALAXY_FRAME.camera.maxDistance,
      });
      syncGalaxyCameraPoseToStore(camera, controls, landingTargetRef.current);
    };

    const handleEnd = () => {
      if (useUIStore.getState().isCameraTransitioning || isArrivalInFlightRef.current) {
        return;
      }
      clampGalaxyControlsPose({
        camera,
        controls,
        panHalfExtent: GALAXY_PAN_HALF_EXTENT_KPC,
        minDistance: MACRO_GALAXY_FRAME.camera.minDistance,
        maxDistance: MACRO_GALAXY_FRAME.camera.maxDistance,
      });
      syncGalaxyCameraPoseToStore(camera, controls, landingTargetRef.current, true);
    };

    controls.addEventListener('change', handleChange);
    controls.addEventListener('end', handleEnd);
    return () => {
      controls.removeEventListener?.('change', handleChange);
      controls.removeEventListener?.('end', handleEnd);
    };
  }, [camera, controls]);

  useIsomorphicLayoutEffect(() => {
    const isInitialMount = !hasMountedRef.current;

    if (isInitialMount) {
      hasMountedRef.current = true;
      const arrival = consumePendingCrossScaleArrival('galaxy');
      const landing = resolveGalaxyLandingPose({
        initialPreset,
        arrivalPreset,
        hasPendingArrival: Boolean(arrival),
        fov: MACRO_GALAXY_FRAME.camera.baseFov,
      });
      landingTargetRef.current = [landing.target[0], landing.target[1], landing.target[2]];

      if (arrival) {
        hasConsumedArrivalRef.current = true;
        isArrivalInFlightRef.current = true;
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
            hasAppliedControlsRef.current = Boolean(liveControls);
            syncGalaxyCameraPoseToStore(camera, liveControls, landing.target, true);
          },
          onCancel: () => {
            isArrivalInFlightRef.current = false;
          },
        });
      } else {
        const applied = applyImmediateCameraPose(
          camera,
          controls,
          landing.position,
          landing.target,
          landing.up,
          landing.zoom,
          landing.fov,
        );
        hasAppliedControlsRef.current = applied;
        syncGalaxyCameraPoseToStore(camera, controls, landing.target, true);
      }

      prevControlsRef.current = controls;
      prevPresetRef.current = initialPreset;
      prevRecenterTickRef.current = recenterTick;
      invalidate?.();
      return;
    }

    if (isArrivalInFlightRef.current) {
      prevControlsRef.current = controls;
      prevPresetRef.current = initialPreset;
      prevRecenterTickRef.current = recenterTick;
      return;
    }

    if (controls && !hasAppliedControlsRef.current) {
      controls.target.set(
        landingTargetRef.current[0],
        landingTargetRef.current[1],
        landingTargetRef.current[2],
      );
      controls.update?.();
      hasAppliedControlsRef.current = true;
      invalidate?.();
    }

    const didPresetChange = initialPreset?.id !== prevPresetRef.current?.id;
    const didRecenter = recenterTick !== prevRecenterTickRef.current;
    const wasCatalogHydrationAfterLanding =
      prevPresetRef.current === undefined &&
      initialPreset?.id === 'landing' &&
      !didRecenter;

    prevControlsRef.current = controls;
    prevPresetRef.current = initialPreset;
    prevRecenterTickRef.current = recenterTick;

    if (hasConsumedArrivalRef.current && !didRecenter) {
      return;
    }
    if (!didPresetChange && !didRecenter) {
      return;
    }

    const nextPose = resolveGalaxyLandingPose({
      initialPreset,
      hasPendingArrival: false,
      fov: MACRO_GALAXY_FRAME.camera.baseFov,
    });

    if (
      wasCatalogHydrationAfterLanding &&
      controls?.target &&
      isPoseWithinEpsilon(camera.position, controls.target, nextPose.position, nextPose.target)
    ) {
      return;
    }

    landingTargetRef.current = [nextPose.target[0], nextPose.target[1], nextPose.target[2]];
    transitionToPose(
      {
        position: nextPose.position,
        target: nextPose.target,
        up: nextPose.up,
        fov: nextPose.fov,
      },
      {
        onComplete: () => {
          syncGalaxyCameraPoseToStore(camera, prevControlsRef.current ?? controls, nextPose.target, true);
          invalidate?.();
        },
      },
    );
  }, [
    initialPreset,
    arrivalPreset,
    recenterTick,
    camera,
    controls,
    outerStore,
    invalidate,
    transitionToPose,
  ]);

  return null;
};
