import * as THREE from 'three';
import { MACRO_GALAXY_FRAME } from '../../../../config/referenceFrames';
import {
  ALL_CANVAS_CLAMP_EDGES,
  useCameraStore,
  type CanvasClampEdge,
} from '../../../../stores/useCameraStore';
import type { GalaxyCameraPreset } from '../../../../types/galaxyField';
import { DEG_TO_RADIANS } from '../../../../utils/astroCoordinates';
import { STANDARD_CAMERA_DISTANCES } from '../../cartography/cartographyCamera';
import { type OrbitControlsLike } from '../cameraControllerUtils';
import {
  DEFAULT_GALACTIC_UP,
  computeCameraPoseSnapshot,
} from '../galacticCameraHelpers';

export const GALAXY_PAN_HALF_EXTENT_KPC =
  (MACRO_GALAXY_FRAME.extent !== undefined ? MACRO_GALAXY_FRAME.extent : 120) * 0.5;

export const GALAXY_SOLAR_QUADRANT_FALLBACK_PRESET: GalaxyCameraPreset = {
  id: 'solarQuadrant',
  label: 'Solar Quadrant',
  targetKpc: [0.4, 0.2, 0],
  distanceKpc: STANDARD_CAMERA_DISTANCES.galaxy,
  azimuthDeg: 24,
  elevationDeg: 34,
};

export interface GalaxyLandingPose {
  readonly position: [number, number, number];
  readonly target: [number, number, number];
  readonly up: [number, number, number];
  readonly zoom: number;
  readonly fov: number;
}

const _scratchOffset = new THREE.Vector3();
const _scratchRight = new THREE.Vector3();
const _scratchUp = new THREE.Vector3();
const _scratchForward = new THREE.Vector3();
const _scratchOverflow = new THREE.Vector3();

const PAN_CLAMP_IMPULSE_SCALE_KPC = 12;
const ZOOM_CLAMP_IMPULSE_SCALE_KPC = 10;
const MAX_CLAMP_IMPULSE = 0.85;
const MIN_CLAMP_IMPULSE = 0.15;
const POSE_SYNC_EPSILON = 0.002;

/**
 * Computes the Cartesian camera position in kpc from a `GalaxyCameraPreset`
 * using heliocentric galactic azimuth/elevation convention.
 */
export function computeGalaxyCameraPosition(
  preset: GalaxyCameraPreset,
): [number, number, number] {
  const [tx, ty, tz] = preset.targetKpc;
  const az = preset.azimuthDeg * DEG_TO_RADIANS;
  const el = preset.elevationDeg * DEG_TO_RADIANS;
  const cosEl = Math.cos(el);
  return [
    tx - preset.distanceKpc * cosEl * Math.cos(az),
    ty - preset.distanceKpc * cosEl * Math.sin(az),
    tz + preset.distanceKpc * Math.sin(el),
  ];
}

/**
 * Resolves the target landing pose for `GalaxyCameraController`.
 * Cross-scale arrivals target Solar Quadrant; normal mounts target `initialPreset`
 * or `MACRO_GALAXY_FRAME` defaults if the regions catalogue has not yet loaded.
 */
export function resolveGalaxyLandingPose(params: {
  readonly initialPreset?: GalaxyCameraPreset;
  readonly arrivalPreset?: GalaxyCameraPreset;
  readonly hasPendingArrival: boolean;
  readonly fov?: number;
}): GalaxyLandingPose {
  const { initialPreset, arrivalPreset, hasPendingArrival, fov } = params;
  const resolvedFov = fov !== undefined ? fov : MACRO_GALAXY_FRAME.camera.baseFov;
  const up: [number, number, number] = [
    DEFAULT_GALACTIC_UP[0],
    DEFAULT_GALACTIC_UP[1],
    DEFAULT_GALACTIC_UP[2],
  ];

  if (hasPendingArrival) {
    const preset =
      arrivalPreset ??
      (initialPreset?.id === 'solarQuadrant'
        ? initialPreset
        : GALAXY_SOLAR_QUADRANT_FALLBACK_PRESET);
    return {
      position: computeGalaxyCameraPosition(preset),
      target: [preset.targetKpc[0], preset.targetKpc[1], preset.targetKpc[2]],
      up,
      zoom: 1,
      fov: resolvedFov,
    };
  }

  if (initialPreset) {
    return {
      position: computeGalaxyCameraPosition(initialPreset),
      target: [
        initialPreset.targetKpc[0],
        initialPreset.targetKpc[1],
        initialPreset.targetKpc[2],
      ],
      up,
      zoom: 1,
      fov: resolvedFov,
    };
  }

  return {
    position: [
      MACRO_GALAXY_FRAME.camera.defaultPosition[0],
      MACRO_GALAXY_FRAME.camera.defaultPosition[1],
      MACRO_GALAXY_FRAME.camera.defaultPosition[2],
    ],
    target: [
      MACRO_GALAXY_FRAME.camera.defaultTarget[0],
      MACRO_GALAXY_FRAME.camera.defaultTarget[1],
      MACRO_GALAXY_FRAME.camera.defaultTarget[2],
    ],
    up,
    zoom: 1,
    fov: resolvedFov,
  };
}

function resolvePanClampEdges(
  camera: THREE.Camera,
  overflowX: number,
  overflowY: number,
  overflowZ: number,
): CanvasClampEdge[] {
  _scratchOverflow.set(overflowX, overflowY, overflowZ);
  camera.updateMatrixWorld();
  _scratchForward.setFromMatrixColumn(camera.matrixWorld, 2).negate();
  _scratchRight.setFromMatrixColumn(camera.matrixWorld, 0).normalize();
  _scratchUp.setFromMatrixColumn(camera.matrixWorld, 1).normalize();

  const screenX = _scratchOverflow.dot(_scratchRight);
  const screenY = _scratchOverflow.dot(_scratchUp);
  const edges: CanvasClampEdge[] = [];

  if (Math.abs(screenX) > 1e-4) {
    edges.push(screenX > 0 ? 'right' : 'left');
  }
  if (Math.abs(screenY) > 1e-4) {
    edges.push(screenY > 0 ? 'top' : 'bottom');
  }
  if (edges.length === 0) {
    if (Math.abs(overflowX) > 1e-4) edges.push(overflowX > 0 ? 'right' : 'left');
    if (Math.abs(overflowY) > 1e-4) edges.push(overflowY > 0 ? 'top' : 'bottom');
  }
  return edges.length > 0 ? edges : [...ALL_CANVAS_CLAMP_EDGES];
}

/**
 * Enforces galaxy pan half-extent bounds on `controls.target` and camera distance
 * bounds `[minDistance, maxDistance]`, emitting `useCameraStore.triggerClampBump`
 * aligned to Starmap's `pan` / `zoom-out` CanvasClampGlow behaviour.
 */
export function clampGalaxyControlsPose(params: {
  readonly camera: THREE.Camera;
  readonly controls: OrbitControlsLike;
  readonly panHalfExtent: number;
  readonly minDistance: number;
  readonly maxDistance: number;
}): boolean {
  const { camera, controls, panHalfExtent, minDistance, maxDistance } = params;
  const target = controls.target;
  if (!target) return false;

  let mutated = false;

  const rawX = target.x;
  const rawY = target.y;
  const rawZ = target.z;
  const clampedX = Math.max(-panHalfExtent, Math.min(panHalfExtent, rawX));
  const clampedY = Math.max(-panHalfExtent, Math.min(panHalfExtent, rawY));
  const clampedZ = Math.max(-panHalfExtent, Math.min(panHalfExtent, rawZ));

  const dx = clampedX - rawX;
  const dy = clampedY - rawY;
  const dz = clampedZ - rawZ;

  if (Math.abs(dx) > 1e-6 || Math.abs(dy) > 1e-6 || Math.abs(dz) > 1e-6) {
    target.set(clampedX, clampedY, clampedZ);
    camera.position.set(
      camera.position.x + dx,
      camera.position.y + dy,
      camera.position.z + dz,
    );
    const overflowMag = Math.hypot(dx, dy, dz);
    const panImpulse = Math.min(
      MAX_CLAMP_IMPULSE,
      Math.max(MIN_CLAMP_IMPULSE, overflowMag / PAN_CLAMP_IMPULSE_SCALE_KPC),
    );
    const edges = resolvePanClampEdges(camera, -dx, -dy, -dz);
    useCameraStore.getState().triggerClampBump(edges, 'pan', panImpulse);
    mutated = true;
  }

  if (camera instanceof THREE.PerspectiveCamera) {
    _scratchOffset.subVectors(camera.position, target);
    const dist = _scratchOffset.length();
    if (dist > maxDistance + 1e-6) {
      const excess = dist - maxDistance;
      _scratchOffset.multiplyScalar(maxDistance / dist);
      camera.position.copy(target).add(_scratchOffset);
      const zoomImpulse = Math.min(
        MAX_CLAMP_IMPULSE,
        Math.max(MIN_CLAMP_IMPULSE, excess / ZOOM_CLAMP_IMPULSE_SCALE_KPC),
      );
      useCameraStore
        .getState()
        .triggerClampBump(ALL_CANVAS_CLAMP_EDGES, 'zoom-out', zoomImpulse);
      mutated = true;
    } else if (dist > 1e-8 && dist < minDistance - 1e-6) {
      _scratchOffset.multiplyScalar(minDistance / dist);
      camera.position.copy(target).add(_scratchOffset);
      mutated = true;
    }
  }

  if (mutated) {
    controls.update?.();
  }
  return mutated;
}

/**
 * Syncs live galaxy camera/controls pose to `useCameraStore` when changed beyond epsilon.
 */
export function syncGalaxyCameraPoseToStore(
  camera: THREE.Camera,
  controls: OrbitControlsLike | undefined,
  fallbackTarget: readonly [number, number, number],
  force = false,
): void {
  const snapshot = computeCameraPoseSnapshot(camera, controls, fallbackTarget);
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

  if (
    force ||
    posDiff > POSE_SYNC_EPSILON ||
    targetDiff > POSE_SYNC_EPSILON ||
    distDiff > POSE_SYNC_EPSILON
  ) {
    store.setCameraPose({
      position: snapshot.position,
      target: snapshot.target,
      up: snapshot.up,
      zoom: snapshot.zoom,
      focalDistance: snapshot.focalDistance,
    });
  }
}
