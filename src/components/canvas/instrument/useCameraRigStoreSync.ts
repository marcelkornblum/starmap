import { useEffect, useCallback, useRef } from 'react';
import * as THREE from 'three';
import { useFrame } from '@react-three/fiber';
import { GALACTIC_UP } from '../../../config/galacticConstants';
import { FRAME_PRIORITY } from '../engineConfig';
import { useCameraStore } from '../../../stores/useCameraStore';
import { useSettingsStore } from '../../../stores/useSettingsStore';
import { useUIStore } from '../../../stores/useUIStore';
import type { CardinalDirection, ReferenceFrame } from '../../../types/spatial';
import { getCameraZoom } from '../scenes/cameraControllerUtils';
import { handleDiscreteSnapOnEnd } from './cameraRigControls';
import { isOrbitControlsLike, type OrbitControlsLike } from './cameraRigZoomAndPan';
import {
  ensurePerspectiveMode,
  persistGalacticSavedPose,
  persistGalaxySavedPose,
  resolvePerspectivePresetPose,
  resolveScopeStandardDistance,
} from './cameraRigStoreSyncHelpers';
import { useCameraTransition } from './useCameraTransition';
import type { CameraRigThreeState } from './useCameraRigProjection';

export { resolveScopeStandardDistance };

const FALLBACK_TARGET = new THREE.Vector3(0, 0, 0);

export interface UseCameraRigStoreSyncOptions {
  camera: THREE.Camera;
  controls?: OrbitControlsLike;
  get: () => CameraRigThreeState;
  frame: ReferenceFrame;
  configuredBaseFov: number;
  snapOnRelease?: boolean;
  snapThresholdRad: number;
  perspCamRef: React.RefObject<THREE.PerspectiveCamera | null>;
  orthoCamRef: { current: THREE.OrthographicCamera };
  persistentTargetRef: { current: THREE.Vector3 };
  justUnlockedRef: { current: boolean };
  isOrthoAllowed: () => boolean;
  lockToOrthographic: (cardinal?: CardinalDirection) => void;
  unlockFromOrthographic: () => void;
  glideToCardinal: (cardinal: CardinalDirection) => void;
}

export function useCameraRigStoreSync({
  camera, controls, get, frame, configuredBaseFov, snapOnRelease = true, snapThresholdRad,
  perspCamRef, orthoCamRef, persistentTargetRef, justUnlockedRef,
  isOrthoAllowed, lockToOrthographic, unlockFromOrthographic, glideToCardinal,
}: UseCameraRigStoreSyncOptions) {
  const { transitionToPose } = useCameraTransition();
  const isLocked = useCameraStore((s) => s.isLocked);
  const pendingAxisRequest = useCameraStore((s) => s.pendingAxisRequest);
  const pendingPresetRequest = useCameraStore((s) => s.pendingPresetRequest);
  const enableOrthographicProjection = useSettingsStore((s) => s.enableOrthographicProjection);
  const projection = useSettingsStore((s) => s.projection);
  const isOrthoProjectionActive = projection === 'top-down' || enableOrthographicProjection;

  const syncPoseToStore = useCallback(() => {
    const threeState = get();
    const currentCam = threeState.camera ?? camera;
    if (!currentCam) return;
    const liveControls = isOrbitControlsLike(threeState.controls) ? threeState.controls : controls;
    const targetVec = liveControls?.target;
    const store = useCameraStore.getState();

    const { x: cx, y: cy, z: cz } = currentCam.position;
    const tx = targetVec ? targetVec.x : store.target[0];
    const ty = targetVec ? targetVec.y : store.target[1];
    const tz = targetVec ? targetVec.z : store.target[2];
    const { x: ux, y: uy, z: uz } = currentCam.up;
    const currentZoom = getCameraZoom(currentCam);

    const posDiff = Math.hypot(cx - store.position[0], cy - store.position[1], cz - store.position[2]);
    const targetDiff = Math.hypot(tx - store.target[0], ty - store.target[1], tz - store.target[2]);
    const upDiff = Math.hypot(ux - store.up[0], uy - store.up[1], uz - store.up[2]);
    const zoomDiff = Math.abs(currentZoom - (store.zoom ?? 1));

    if (posDiff > 1e-3 || targetDiff > 1e-3 || zoomDiff > 1e-3 || upDiff > 1e-3) {
      store.setCameraPose({ position: [cx, cy, cz], target: [tx, ty, tz], up: [ux, uy, uz], zoom: currentZoom });
    }
  }, [camera, controls, get]);

  useEffect(() => {
    if (!pendingAxisRequest) return;
    useCameraStore.getState().clearAxisRequest();
    if (isOrthoAllowed()) glideToCardinal(pendingAxisRequest);
  }, [pendingAxisRequest, isOrthoAllowed, glideToCardinal]);

  useEffect(() => {
    if (!pendingPresetRequest) return;
    const preset = pendingPresetRequest;
    useCameraStore.getState().clearPresetRequest();
    const state = get();
    const activeControls = isOrbitControlsLike(state.controls) ? state.controls : undefined;
    const currentCamera = state.camera;
    const perspCam = perspCamRef.current ?? (currentCamera instanceof THREE.PerspectiveCamera ? currentCamera : null);

    if (preset === 'top-down') {
      if (isOrthoAllowed()) glideToCardinal('top');
      return;
    }
    if (preset === 'orbital-lock') {
      if (isOrthoAllowed()) glideToCardinal('front');
      return;
    }

    ensurePerspectiveMode(currentCamera, orthoCamRef.current, perspCam, unlockFromOrthographic);
    if (!perspCam) return;

    const activeTarget = activeControls?.target ?? persistentTargetRef.current ?? FALLBACK_TARGET;
    const plan = resolvePerspectivePresetPose(preset, frame, perspCam, activeTarget, configuredBaseFov);
    justUnlockedRef.current = false;
    persistentTargetRef.current.set(plan.target[0], plan.target[1], plan.target[2]);

    transitionToPose(
      { target: plan.target, position: plan.position, up: [GALACTIC_UP[0], GALACTIC_UP[1], GALACTIC_UP[2]], fov: configuredBaseFov },
      {
        onComplete: () => {
          if (plan.resetZoom && perspCam.zoom !== 1.0) {
            perspCam.zoom = 1.0;
            perspCam.updateProjectionMatrix();
          }
          syncPoseToStore();
          if (plan.saveScopeMode !== 'none') {
            const onlyIfPresent = plan.saveScopeMode === 'if-present';
            const explicitDist = plan.saveScopeMode === 'always' ? plan.defaultDist : undefined;
            if (frame.id === 'galactic') {
              persistGalacticSavedPose(perspCam, plan.target, onlyIfPresent, explicitDist);
            } else if (frame.id === 'galaxy') {
              persistGalaxySavedPose(perspCam, plan.target, onlyIfPresent, explicitDist);
            }
          }
          state.invalidate?.();
        },
        onCancel: () => syncPoseToStore(),
      },
    );
  }, [
    pendingPresetRequest, get, isOrthoAllowed, glideToCardinal, unlockFromOrthographic,
    transitionToPose, syncPoseToStore, frame, configuredBaseFov, perspCamRef, orthoCamRef,
    persistentTargetRef, justUnlockedRef,
  ]);

  useEffect(() => {
    if (!isOrthoProjectionActive && (useCameraStore.getState().isLocked || get().camera === orthoCamRef.current)) {
      unlockFromOrthographic();
    }
  }, [isOrthoProjectionActive, get, unlockFromOrthographic, orthoCamRef]);

  useEffect(() => {
    const currentCamera = get().camera;
    if (isLocked) {
      if (isOrthoAllowed()) {
        if (currentCamera !== orthoCamRef.current) lockToOrthographic();
      } else {
        useCameraStore.getState().setLocked(false);
      }
    } else if (currentCamera === orthoCamRef.current) {
      unlockFromOrthographic();
    }
  }, [isLocked, isOrthoAllowed, get, lockToOrthographic, unlockFromOrthographic, orthoCamRef]);

  useEffect(() => {
    let prevInFlight = useUIStore.getState().isCameraTransitioning;
    if (!prevInFlight) {
      syncPoseToStore();
    }
    return useUIStore.subscribe((state) => {
      if (prevInFlight && !state.isCameraTransitioning) {
        prevInFlight = false;
        syncPoseToStore();
      } else {
        prevInFlight = state.isCameraTransitioning;
      }
    });
  }, [syncPoseToStore]);

  useEffect(() => {
    if (!controls || typeof controls.addEventListener !== 'function') return;
    const handleChange = () => {
      if (!useUIStore.getState().isCameraTransitioning) {
        syncPoseToStore();
      }
    };
    const handleEnd = () => {
      if (useUIStore.getState().isCameraTransitioning) return;
      syncPoseToStore();
      if (!snapOnRelease || !isOrthoAllowed() || useCameraStore.getState().isLocked) return;
      const currentCamera = get().camera;
      const perspCam = perspCamRef.current ?? currentCamera;
      const target = controls.target ?? FALLBACK_TARGET;
      handleDiscreteSnapOnEnd(perspCam, target, snapThresholdRad, (cardinal) => {
        glideToCardinal(cardinal);
      });
    };

    controls.addEventListener('change', handleChange);
    controls.addEventListener('end', handleEnd);
    if (!useUIStore.getState().isCameraTransitioning) {
      syncPoseToStore();
    }

    return () => {
      controls.removeEventListener?.('change', handleChange);
      controls.removeEventListener?.('end', handleEnd);
    };
  }, [controls, get, snapOnRelease, snapThresholdRad, glideToCardinal, isOrthoAllowed, perspCamRef, syncPoseToStore]);

  const isCameraTransitioning = useUIStore((s) => s.isCameraTransitioning);
  const wasTransitioningRef = useRef(isCameraTransitioning);

  useEffect(() => {
    if (wasTransitioningRef.current && !isCameraTransitioning) {
      syncPoseToStore();
    }
    wasTransitioningRef.current = isCameraTransitioning;
  }, [isCameraTransitioning, syncPoseToStore]);

  useFrame((state) => {
    const activeControls = isOrbitControlsLike(state.controls) ? state.controls : undefined;
    if (activeControls?.target) {
      if (justUnlockedRef.current) {
        if (activeControls.target.distanceTo(persistentTargetRef.current) > 1e-4) {
          activeControls.target.copy(persistentTargetRef.current);
          activeControls.update?.();
        }
        justUnlockedRef.current = false;
      } else {
        persistentTargetRef.current.copy(activeControls.target);
      }
    }

    if (isLocked && isOrthoProjectionActive && activeControls) {
      if (activeControls.enableRotate) activeControls.enableRotate = false;
      if ('enablePan' in activeControls && !activeControls.enablePan) activeControls.enablePan = true;
      if ('screenSpacePanning' in activeControls && !activeControls.screenSpacePanning) activeControls.screenSpacePanning = true;
      if (activeControls.mouseButtons && activeControls.mouseButtons.LEFT !== THREE.MOUSE.PAN) activeControls.mouseButtons.LEFT = THREE.MOUSE.PAN;
      if (activeControls.touches && activeControls.touches.ONE !== THREE.TOUCH.PAN) activeControls.touches.ONE = THREE.TOUCH.PAN;
      if (activeControls.object !== orthoCamRef.current && orthoCamRef.current) activeControls.object = orthoCamRef.current;
    }
  }, FRAME_PRIORITY.cameraRig);

  return { syncPoseToStore };
}
