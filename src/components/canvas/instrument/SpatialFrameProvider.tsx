import React, { useMemo, useEffect, useRef } from 'react';
import * as THREE from 'three';
import { useFrame } from '@react-three/fiber';
import { useLazyRef } from '../../../hooks/useLazyRef';
import {
  FRAME_PRIORITY,
  REFERENCE_FOV_DEG,
  REFERENCE_INSTRUMENT_FOOTPRINT,
  SCREEN_HEIGHT_REFERENCE_SCALE,
} from '../engineConfig';
import type { ReferenceFrame } from '../../../types/spatial';
import { GALACTIC_FRAME } from '../../../config/referenceFrames';
import {
  DEFAULT_MIN_APERTURE_CLAMP_DISTANCE,
  computeApertureRadius,
} from '../math/aperture';
import {
  computeCardinalAlignment,
  computeAllPlaneQuadrantWeights,
} from '../math/cardinal';
import { useSettingsStore } from '../../../stores/useSettingsStore';
import {
  SpatialFrameContext,
  DEFAULT_CARDINAL_ALIGNMENT,
  DEFAULT_PLANE_WEIGHTS,
  type SpatialFrameState,
  type SpatialFrameContextValue,
} from './spatialFrameContext';
import {
  DEFAULT_CAMERA_THRESHOLD_START,
  DEFAULT_CAMERA_THRESHOLD_END,
  DEFAULT_GALACTIC_CENTER_DISTANCE_PC,
} from './instrumentDefaults';
import { getCrossScaleInstrumentFade } from './crossScaleFadeState';

export type { SpatialFrameState, SpatialFrameContextValue };

export interface SpatialFrameProviderProps {
  frame?: ReferenceFrame;
  focusPoint?: [number, number, number] | THREE.Vector3;
  lockToFocusPoint?: boolean;
  children?: React.ReactNode;
}

const DEFAULT_INITIAL_CAMERA_DISTANCE = 35;

function computeDefaultCameraDistance(frame: ReferenceFrame): number {
  const pos = frame.camera.defaultPosition;
  const target = frame.camera.defaultTarget;
  const dist = Math.hypot(
    pos[0] - target[0],
    pos[1] - target[1],
    pos[2] - target[2],
  );
  return Number.isFinite(dist) && dist > 0 ? dist : DEFAULT_INITIAL_CAMERA_DISTANCE;
}

export const SpatialFrameProvider: React.FC<SpatialFrameProviderProps> = ({
  frame = GALACTIC_FRAME,
  focusPoint: explicitFocusPoint,
  lockToFocusPoint = true,
  children,
}) => {
  const stateRef = useLazyRef<SpatialFrameState>(() => ({
    frame,
    focusPoint: new THREE.Vector3(
      Array.isArray(explicitFocusPoint) ? explicitFocusPoint[0] : explicitFocusPoint?.x ?? 0,
      Array.isArray(explicitFocusPoint) ? explicitFocusPoint[1] : explicitFocusPoint?.y ?? 0,
      Array.isArray(explicitFocusPoint) ? explicitFocusPoint[2] : explicitFocusPoint?.z ?? 0,
    ),
    cameraDistance: computeDefaultCameraDistance(frame),
    apertureRadius: frame.radius,
    cardinalAlignment: DEFAULT_CARDINAL_ALIGNMENT,
    planeWeights: DEFAULT_PLANE_WEIGHTS,
    orientation: new THREE.Quaternion(0, 0, 0, 1),
    referenceFootprint: REFERENCE_INSTRUMENT_FOOTPRINT,
    referenceFovDeg: frame.camera.baseFov ?? REFERENCE_FOV_DEG,
    screenHeightReferenceScale: SCREEN_HEIGHT_REFERENCE_SCALE,
    fovFactor: 1.0,
    screenScale: 1.0,
    instrumentFade: getCrossScaleInstrumentFade(),
  }));

  const scratchCamDir = useLazyRef(() => new THREE.Vector3());
  const scratchVCore = useLazyRef(() => new THREE.Vector3());
  const scratchUCore = useLazyRef(() => new THREE.Vector3());
  const scratchVOrbital = useLazyRef(() => new THREE.Vector3());
  const scratchUOrbital = useLazyRef(() => new THREE.Vector3());
  const scratchUZenith = useLazyRef(() => new THREE.Vector3());
  const scratchBasisMatrix = useLazyRef(() => new THREE.Matrix4());
  const scratchEuler = useLazyRef(() => new THREE.Euler());
  const scratchBaseQuat = useLazyRef(() => new THREE.Quaternion());
  const scratchTiltQuat = useLazyRef(() => new THREE.Quaternion());

  const coreBearing = useMemo(() => frame.bearings.find((b) => b.id === 'core'), [frame]);
  const enableOrthographicProjectionRef = useRef(useSettingsStore.getState().enableOrthographicProjection);

  useEffect(() => {
    return useSettingsStore.subscribe((state) => {
      enableOrthographicProjectionRef.current = state.enableOrthographicProjection;
    });
  }, []);

  useFrame((state) => {
    const s = stateRef.current;
    s.frame = frame;
    s.instrumentFade = getCrossScaleInstrumentFade();
    const camera = state.camera;
    const controls = (state as unknown as { controls?: { target?: THREE.Vector3 } }).controls;

    // 1. Resolve Focus Point
    if (lockToFocusPoint && controls?.target) {
      s.focusPoint.copy(controls.target);
    } else if (explicitFocusPoint) {
      if (explicitFocusPoint instanceof THREE.Vector3) {
        s.focusPoint.copy(explicitFocusPoint);
      } else {
        s.focusPoint.set(explicitFocusPoint[0], explicitFocusPoint[1], explicitFocusPoint[2]);
      }
    }

    // 2. Camera distance & Direction
    const camDist = Math.max(camera.position.distanceTo(s.focusPoint), 1e-4);
    s.cameraDistance = camDist;
    s.referenceFootprint = REFERENCE_INSTRUMENT_FOOTPRINT;
    s.referenceFovDeg = frame.camera.baseFov ?? REFERENCE_FOV_DEG;
    s.screenHeightReferenceScale = SCREEN_HEIGHT_REFERENCE_SCALE;

    const isOrtho = camera && typeof camera === 'object' && 'isOrthographicCamera' in camera && (camera as { isOrthographicCamera: boolean }).isOrthographicCamera;
    const isPersp = camera && typeof camera === 'object' && 'isPerspectiveCamera' in camera && (camera as { isPerspectiveCamera: boolean }).isPerspectiveCamera;

    let fovFactor = 1.0;
    let screenScale = 1.0;
    let effectiveApertureDist = camDist;

    if (isOrtho) {
      const ortho = camera as { top: number; bottom: number; zoom?: number };
      const zoom = typeof ortho.zoom === 'number' ? Math.max(ortho.zoom, 1e-4) : 1.0;
      const visibleHeight = (ortho.top - ortho.bottom) / zoom;
      const refVisibleHeight = 2 * s.referenceFootprint * Math.tan((s.referenceFovDeg * Math.PI) / 360);
      screenScale = visibleHeight / refVisibleHeight;
      fovFactor = screenScale / Math.max(camDist / s.referenceFootprint, 1e-4);
      effectiveApertureDist = visibleHeight / (2 * Math.tan((s.referenceFovDeg * Math.PI) / 360));
    } else if (isPersp) {
      const persp = camera as { fov?: number; zoom?: number };
      const fov = typeof persp.fov === 'number' ? persp.fov : s.referenceFovDeg;
      const zoom = typeof persp.zoom === 'number' ? Math.max(persp.zoom, 1e-4) : 1.0;
      fovFactor = (Math.tan((fov * Math.PI) / 360) / Math.tan((s.referenceFovDeg * Math.PI) / 360)) / zoom;
      screenScale = (camDist / s.referenceFootprint) * fovFactor;
      effectiveApertureDist = camDist * fovFactor;
    } else {
      screenScale = camDist / s.referenceFootprint;
    }

    s.fovFactor = fovFactor;
    s.screenScale = screenScale;
    const camDir = scratchCamDir.current.copy(camera.position).sub(s.focusPoint).divideScalar(camDist);

    // 3. Aperture Radius
    const refDist = frame.radius * frame.referenceDistanceMultiplier;
    const minClampDist =
      frame.minApertureClampDistance ?? DEFAULT_MIN_APERTURE_CLAMP_DISTANCE;
    s.apertureRadius = computeApertureRadius(
      effectiveApertureDist,
      frame.radius,
      refDist,
      frame.screenConstant,
      minClampDist,
    );

    // 4. Cardinal alignment & Plane Quadrant weights
    const startThresh = frame.camera.thresholdStart ?? DEFAULT_CAMERA_THRESHOLD_START;
    const endThresh = frame.camera.thresholdEnd ?? DEFAULT_CAMERA_THRESHOLD_END;
    const allowPolarDial = enableOrthographicProjectionRef.current && frame.coordinateFins.polarDialExpansion !== false;

    if (!allowPolarDial) {
      s.cardinalAlignment = DEFAULT_CARDINAL_ALIGNMENT;
      s.planeWeights = computeAllPlaneQuadrantWeights(camDir, 2.0, 3.0);
    } else {
      s.cardinalAlignment = computeCardinalAlignment(camDir, startThresh, endThresh);
      s.planeWeights = computeAllPlaneQuadrantWeights(camDir, startThresh, endThresh);
    }

    // 5. Orthonormal Basis & Orientation
    let hasBaseOrientation = false;
    if (frame.orientation) {
      if (frame.orientation instanceof THREE.Quaternion) {
        scratchBaseQuat.current.copy(frame.orientation);
        hasBaseOrientation = true;
      } else if (frame.orientation instanceof THREE.Euler) {
        scratchBaseQuat.current.setFromEuler(frame.orientation);
        hasBaseOrientation = true;
      } else if (Array.isArray(frame.orientation)) {
        if (frame.orientation.length === 4) {
          scratchBaseQuat.current.set(frame.orientation[0], frame.orientation[1], frame.orientation[2], frame.orientation[3]);
          hasBaseOrientation = true;
        } else if (frame.orientation.length === 3) {
          scratchEuler.current.set(frame.orientation[0], frame.orientation[1], frame.orientation[2]);
          scratchBaseQuat.current.setFromEuler(scratchEuler.current);
          hasBaseOrientation = true;
        }
      }
    }

    if (coreBearing) {
      let targetX = frame.centerDistance ?? coreBearing.extent ?? DEFAULT_GALACTIC_CENTER_DISTANCE_PC;
      let targetY = 0;
      let targetZ = 0;
      if (coreBearing.target) {
        if (coreBearing.target instanceof THREE.Vector3) {
          targetX = coreBearing.target.x;
          targetY = coreBearing.target.y;
          targetZ = coreBearing.target.z;
        } else if (Array.isArray(coreBearing.target)) {
          targetX = coreBearing.target[0];
          targetY = coreBearing.target[1];
          targetZ = coreBearing.target[2];
        }
      }

      const vCore = scratchVCore.current.set(targetX - s.focusPoint.x, targetY - s.focusPoint.y, targetZ - s.focusPoint.z);
      if (vCore.lengthSq() < 1e-6) vCore.set(1, 0, 0);
      const uCore = scratchUCore.current.copy(vCore).normalize();

      const vOrbital = scratchVOrbital.current.set(-uCore.y, uCore.x, 0);
      if (vOrbital.lengthSq() < 1e-6) vOrbital.set(0, 1, 0);
      const uOrbital = scratchUOrbital.current.copy(vOrbital).normalize();

      const uZenith = scratchUZenith.current.crossVectors(uCore, uOrbital).normalize();
      scratchBasisMatrix.current.makeBasis(uCore, uOrbital, uZenith);
      scratchTiltQuat.current.setFromRotationMatrix(scratchBasisMatrix.current);

      if (hasBaseOrientation) {
        s.orientation.copy(scratchBaseQuat.current).multiply(scratchTiltQuat.current);
      } else {
        s.orientation.copy(scratchTiltQuat.current);
      }
    } else {
      scratchTiltQuat.current.identity();
      if (hasBaseOrientation) {
        s.orientation.copy(scratchBaseQuat.current);
      } else {
        s.orientation.identity();
      }
    }
  }, FRAME_PRIORITY.spatialFrame);

  const contextValue = useMemo<SpatialFrameContextValue>(
    () => ({ frame, frameRef: stateRef }),
    [frame, stateRef],
  );

  return (
    <SpatialFrameContext.Provider value={contextValue}>
      {children}
    </SpatialFrameContext.Provider>
  );
};
