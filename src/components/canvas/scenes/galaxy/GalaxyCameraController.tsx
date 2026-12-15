import type React from 'react';
import { useEffect, useRef } from 'react';
import { useThree } from '@react-three/fiber';
import { MACRO_GALAXY_FRAME } from '../../../../config/referenceFrames';
import { useIsomorphicLayoutEffect } from '../../../../hooks/useIsomorphicLayoutEffect';
import { useCameraStore, type SearchFrameRequest } from '../../../../stores/useCameraStore';
import { useUIStore } from '../../../../stores/useUIStore';
import type { GalaxyCameraPreset } from '../../../../types/galaxyField';
import { useOptionalSpatialEntityStoreApi } from '../../entity/SpatialEntityContext';
import { syncControlsDistance } from '../../instrument/cameraRigZoomAndPan';
import { consumePendingCrossScaleArrival } from '../../instrument/crossScaleArrivalState';
import { useCameraTransition } from '../../instrument/useCameraTransition';
import { STANDARD_CAMERA_DISTANCES } from '../../cartography/cartographyCamera';
import { type OrbitControlsLike, isOrbitControlsLike } from '../cameraControllerUtils';
import { startCrossScaleArrivalGlide } from '../crossScaleArrivalHelpers';
import {
  DEFAULT_GALACTIC_UP,
  applyImmediateCameraPose,
  isCameraTiltedOffGalacticUp,
  resolveGalacticRestorePose,
} from '../galacticCameraHelpers';
import {
  GALAXY_PAN_HALF_EXTENT_KPC,
  GALAXY_SOLAR_QUADRANT_FALLBACK_PRESET,
  clampGalaxyControlsPose,
  computeGalaxyCameraPosition,
  resolveGalaxyLandingPose,
  syncGalaxyCameraPoseToStore,
  type GalaxyLandingPose,
} from './galaxyCameraHelpers';

export interface GalaxyCameraControllerProps {
  readonly initialPreset?: GalaxyCameraPreset;
  readonly arrivalPreset?: GalaxyCameraPreset;
  readonly centerCoordinates?: readonly [number, number, number];
  readonly focusEntityId?: string | null;
}

const POSE_MATCH_EPSILON_KPC = 1e-2;
const REGION_FOCUS_DISTANCE_KPC = STANDARD_CAMERA_DISTANCES.galaxy;
const REGION_FOCUS_ZOOM_THRESHOLD_KPC = 16;

interface PrevControllerState {
  controls: OrbitControlsLike | undefined;
  preset: GalaxyCameraPreset | undefined;
  recenterTick: number;
  centerCoords: readonly [number, number, number] | undefined;
  focusEntityId: string | null | undefined;
}

function areCoordsEqual(a?: readonly [number, number, number], b?: readonly [number, number, number]): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  return a[0] === b[0] && a[1] === b[1] && a[2] === b[2];
}

function resolveInitialRegionFocusPose(
  centerCoordinates: readonly [number, number, number],
  initialPreset?: GalaxyCameraPreset,
): GalaxyLandingPose {
  const base = initialPreset ?? GALAXY_SOLAR_QUADRANT_FALLBACK_PRESET;
  return {
    position: computeGalaxyCameraPosition({
      ...base,
      targetKpc: centerCoordinates,
      distanceKpc: REGION_FOCUS_DISTANCE_KPC,
    }),
    target: [centerCoordinates[0], centerCoordinates[1], centerCoordinates[2]],
    up: [DEFAULT_GALACTIC_UP[0], DEFAULT_GALACTIC_UP[1], DEFAULT_GALACTIC_UP[2]],
    zoom: 1,
    fov: MACRO_GALAXY_FRAME.camera.baseFov,
  };
}

function resolveRegionFocusDistance(
  camera: { readonly position: { readonly x: number; readonly y: number; readonly z: number } },
  target: readonly [number, number, number],
): number | undefined {
  const dist = Math.hypot(camera.position.x - target[0], camera.position.y - target[1], camera.position.z - target[2]);
  return !Number.isFinite(dist) || dist > REGION_FOCUS_ZOOM_THRESHOLD_KPC ? REGION_FOCUS_DISTANCE_KPC : undefined;
}

function clampGalaxyDistance(distance: number): number {
  const minDist = MACRO_GALAXY_FRAME.camera.minDistance;
  const maxDist = MACRO_GALAXY_FRAME.camera.maxDistance;
  if (!Number.isFinite(distance)) return minDist;
  return Math.max(minDist, Math.min(maxDist, distance));
}

function resolveGalaxySearchLandingPose(request: SearchFrameRequest, fallback: GalaxyLandingPose): GalaxyLandingPose {
  const target: [number, number, number] = [...request.target];
  const dist = clampGalaxyDistance(request.distance);
  const rawDir = request.direction ?? [
    fallback.position[0] - fallback.target[0],
    fallback.position[1] - fallback.target[1],
    fallback.position[2] - fallback.target[2],
  ];
  const len = Math.hypot(rawDir[0], rawDir[1], rawDir[2]);
  const [dx, dy, dz] = Number.isFinite(len) && len > 1e-6 ? [rawDir[0] / len, rawDir[1] / len, rawDir[2] / len] : [0, -1, 0];
  return {
    position: [target[0] + dx * dist, target[1] + dy * dist, target[2] + dz * dist],
    target,
    up: request.up ? [...request.up] : [...DEFAULT_GALACTIC_UP],
    zoom: 1,
    fov: MACRO_GALAXY_FRAME.camera.baseFov,
  };
}

function isPoseWithinEpsilon(
  cameraPos: { readonly x: number; readonly y: number; readonly z: number },
  targetPos: { readonly x: number; readonly y: number; readonly z: number },
  nextPos: readonly [number, number, number],
  nextTarget: readonly [number, number, number],
): boolean {
  const posDiff = Math.hypot(cameraPos.x - nextPos[0], cameraPos.y - nextPos[1], cameraPos.z - nextPos[2]);
  const tgtDiff = Math.hypot(targetPos.x - nextTarget[0], targetPos.y - nextTarget[1], targetPos.z - nextTarget[2]);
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
  centerCoordinates,
  focusEntityId,
}) => {
  const camera = useThree((s) => s.camera);
  const invalidate = useThree((s) => s.invalidate);
  const rawControls = useThree((s) => s.controls);
  const controls = isOrbitControlsLike(rawControls) ? rawControls : undefined;
  const outerStore = useOptionalSpatialEntityStoreApi();
  const { transitionToPose } = useCameraTransition();
  const recenterTick = useCameraStore((s) => s.recenterTick);
  const pendingSearchFrame = useCameraStore((s) => s.pendingSearchFrame);

  const hasMountedRef = useRef(false);
  const hasAppliedControlsRef = useRef(false);
  const hasConsumedArrivalRef = useRef(false);
  const isArrivalInFlightRef = useRef(false);
  const prevStateRef = useRef<PrevControllerState>({
    controls: undefined,
    preset: undefined,
    recenterTick,
    centerCoords: undefined,
    focusEntityId: undefined,
  });
  const landingTargetRef = useRef<[number, number, number]>([...MACRO_GALAXY_FRAME.camera.defaultTarget]);

  useEffect(() => {
    if (!controls) return;
    syncControlsDistance(controls, MACRO_GALAXY_FRAME.camera.minDistance, MACRO_GALAXY_FRAME.camera.maxDistance);
    if (!controls.addEventListener || !controls.removeEventListener) return;
    const handleChange = () => {
      if (useUIStore.getState().isCameraTransitioning || isArrivalInFlightRef.current) return;
      clampGalaxyControlsPose({
        camera, controls, panHalfExtent: GALAXY_PAN_HALF_EXTENT_KPC,
        minDistance: MACRO_GALAXY_FRAME.camera.minDistance, maxDistance: MACRO_GALAXY_FRAME.camera.maxDistance,
      });
      syncGalaxyCameraPoseToStore(camera, controls, landingTargetRef.current);
    };
    const handleEnd = () => {
      if (!useUIStore.getState().isCameraTransitioning && !isArrivalInFlightRef.current) {
        syncGalaxyCameraPoseToStore(camera, controls, landingTargetRef.current, true);
      }
    };
    controls.addEventListener('change', handleChange);
    controls.addEventListener('end', handleEnd);
    return () => {
      controls.removeEventListener?.('change', handleChange);
      controls.removeEventListener?.('end', handleEnd);
    };
  }, [camera, controls]);

  useEffect(() => {
    if (!pendingSearchFrame || pendingSearchFrame.scope !== 'galaxy' || isArrivalInFlightRef.current || !controls) return;
    const liveRequest = useCameraStore.getState().pendingSearchFrame;
    if (!liveRequest || liveRequest.scope !== 'galaxy') return;
    useCameraStore.getState().clearSearchFrame();
    const targetTuple: [number, number, number] = [...liveRequest.target];
    const restorePose = liveRequest.up
      ? { up: liveRequest.up, ...(liveRequest.direction ? { direction: liveRequest.direction } : {}) }
      : isCameraTiltedOffGalacticUp(camera)
        ? resolveGalacticRestorePose(camera, targetTuple, liveRequest.direction)
        : { up: DEFAULT_GALACTIC_UP, ...(liveRequest.direction ? { direction: liveRequest.direction } : {}) };
    landingTargetRef.current = targetTuple;
    transitionToPose(
      { target: targetTuple, distance: clampGalaxyDistance(liveRequest.distance), ...restorePose },
      {
        onComplete: () => {
          hasAppliedControlsRef.current = true;
          syncGalaxyCameraPoseToStore(camera, prevStateRef.current.controls ?? controls, targetTuple, true);
          invalidate?.();
        },
      },
    );
  }, [pendingSearchFrame, camera, controls, invalidate, transitionToPose]);

  useIsomorphicLayoutEffect(() => {
    const syncPrevState = () => {
      prevStateRef.current = { controls, preset: initialPreset, recenterTick, centerCoords: centerCoordinates, focusEntityId };
    };
    const transitionWithSync = (pose: Parameters<typeof transitionToPose>[0], syncTarget: readonly [number, number, number]) => {
      transitionToPose(pose, {
        onComplete: () => {
          syncGalaxyCameraPoseToStore(camera, prevStateRef.current.controls ?? controls, syncTarget, true);
          invalidate?.();
        },
      });
    };

    if (!hasMountedRef.current) {
      hasMountedRef.current = true;
      const arrival = consumePendingCrossScaleArrival('galaxy');
      const baseLanding =
        !arrival && centerCoordinates
          ? resolveInitialRegionFocusPose(centerCoordinates, initialPreset)
          : resolveGalaxyLandingPose({
              initialPreset,
              arrivalPreset,
              hasPendingArrival: Boolean(arrival),
              fov: MACRO_GALAXY_FRAME.camera.baseFov,
            });
      const liveSearchOnMount = arrival ? useCameraStore.getState().pendingSearchFrame : null;
      const galaxySearchOnMount = liveSearchOnMount?.scope === 'galaxy' ? liveSearchOnMount : null;
      if (galaxySearchOnMount) {
        useCameraStore.getState().clearSearchFrame();
      }
      const landing = galaxySearchOnMount
        ? resolveGalaxySearchLandingPose(galaxySearchOnMount, baseLanding)
        : baseLanding;
      landingTargetRef.current = [...landing.target];

      if (arrival) {
        hasConsumedArrivalRef.current = true;
        isArrivalInFlightRef.current = true;
        startCrossScaleArrivalGlide({
          camera, controls, landingPosition: landing.position, landingTarget: landing.target,
          landingUp: landing.up, landingZoom: landing.zoom, landingFov: landing.fov,
          arrival, outerStore, transitionToPose, invalidate,
          onComplete: () => {
            const liveControls = prevStateRef.current.controls ?? controls;
            isArrivalInFlightRef.current = false;
            hasAppliedControlsRef.current = Boolean(liveControls);
            syncGalaxyCameraPoseToStore(camera, liveControls, landing.target, true);
          },
          onCancel: () => { isArrivalInFlightRef.current = false; },
        });
      } else {
        hasAppliedControlsRef.current = applyImmediateCameraPose(
          camera, controls, landing.position, landing.target, landing.up, landing.zoom, landing.fov,
        );
        syncGalaxyCameraPoseToStore(camera, controls, landing.target, true);
      }
      syncPrevState();
      invalidate?.();
      return;
    }

    if (isArrivalInFlightRef.current) {
      syncPrevState();
      return;
    }

    if (controls && !hasAppliedControlsRef.current) {
      controls.target.set(...landingTargetRef.current);
      controls.update?.();
      hasAppliedControlsRef.current = true;
      invalidate?.();
    }

    const prev = prevStateRef.current;
    const didCenterChange =
      centerCoordinates !== undefined &&
      (!areCoordsEqual(centerCoordinates, prev.centerCoords) ||
        (focusEntityId !== undefined && focusEntityId !== prev.focusEntityId));
    const didPresetChange = initialPreset?.id !== prev.preset?.id;
    const didRecenter = recenterTick !== prev.recenterTick;
    const wasCatalogHydrationAfterLanding = prev.preset === undefined && initialPreset?.id === 'landing' && !didRecenter;
    syncPrevState();

    if (centerCoordinates !== undefined && (didCenterChange || didRecenter)) {
      const targetTuple: [number, number, number] = [...centerCoordinates];
      const currentTarget: readonly [number, number, number] = controls?.target
        ? [controls.target.x, controls.target.y, controls.target.z]
        : landingTargetRef.current;
      const nextDist = resolveRegionFocusDistance(camera, currentTarget);
      const restorePose = isCameraTiltedOffGalacticUp(camera)
        ? resolveGalacticRestorePose(camera, targetTuple)
        : { up: DEFAULT_GALACTIC_UP };
      landingTargetRef.current = targetTuple;
      transitionWithSync(
        { target: targetTuple, ...restorePose, ...(nextDist !== undefined ? { distance: nextDist } : {}) },
        targetTuple,
      );
      return;
    }

    if (hasConsumedArrivalRef.current && !didRecenter) return;
    if ((centerCoordinates !== undefined && !didRecenter) || (!didPresetChange && !didRecenter)) return;

    const nextPose = resolveGalaxyLandingPose({ initialPreset, hasPendingArrival: false, fov: MACRO_GALAXY_FRAME.camera.baseFov });
    if (
      wasCatalogHydrationAfterLanding &&
      controls?.target &&
      isPoseWithinEpsilon(camera.position, controls.target, nextPose.position, nextPose.target)
    ) {
      return;
    }

    landingTargetRef.current = [...nextPose.target];
    transitionWithSync(
      { position: nextPose.position, target: nextPose.target, up: nextPose.up, fov: nextPose.fov },
      nextPose.target,
    );
  }, [initialPreset, arrivalPreset, centerCoordinates, focusEntityId, recenterTick, camera, controls, outerStore, invalidate, transitionToPose]);

  return null;
};
