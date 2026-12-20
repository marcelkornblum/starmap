import * as THREE from 'three';
import { MACRO_GALAXY_FRAME } from '../../../config/referenceFrames';
import {
  ALL_CANVAS_CLAMP_EDGES,
  useCameraStore,
} from '../../../stores/useCameraStore';
import {
  type OrbitControlsLike,
  resolvePositiveFiniteDistance,
} from './cameraControllerUtils';

export const GALAXY_MIN_DISTANCE_KPC = MACRO_GALAXY_FRAME.camera.minDistance;
export const GALAXY_MAX_DISTANCE_KPC = MACRO_GALAXY_FRAME.camera.maxDistance;
export const DEFAULT_GALAXY_MAX_PAN_RADIUS_KPC = 28.0;
export const DEFAULT_GALAXY_PAN_CENTER_KPC: readonly [number, number, number] =
  MACRO_GALAXY_FRAME.camera.defaultTarget;

const CLAMP_BOUNDARY_EPSILON = 1e-4;
const MAX_CLAMP_IMPULSE = 0.85;
const MIN_CLAMP_IMPULSE = 0.1;
const PAN_IMPULSE_DIVISOR_KPC = 2.0;
const ZOOM_IMPULSE_DIVISOR_KPC = 4.0;

export interface GalaxyControlsLike extends OrbitControlsLike {
  minDistance?: number;
  maxDistance?: number;
  saveState?: () => void;
  reset?: () => void;
}

/** Clamps a positive finite camera distance strictly within `/galaxy` bounds (`0.08–95 kpc`). */
export function clampGalaxyCameraDistance(distance?: number): number | undefined {
  const safe = resolvePositiveFiniteDistance(distance);
  if (safe === undefined) return undefined;
  return Math.min(GALAXY_MAX_DISTANCE_KPC, Math.max(GALAXY_MIN_DISTANCE_KPC, safe));
}

/** Synchronises OrbitControls distance constraints with `MACRO_GALAXY_FRAME` (`0.08–95 kpc`). */
export function syncGalaxyControlsConstraints(controls?: GalaxyControlsLike): void {
  if (!controls) return;
  if (controls.minDistance !== GALAXY_MIN_DISTANCE_KPC) {
    controls.minDistance = GALAXY_MIN_DISTANCE_KPC;
  }
  if (controls.maxDistance !== GALAXY_MAX_DISTANCE_KPC) {
    controls.maxDistance = GALAXY_MAX_DISTANCE_KPC;
  }
}

/**
 * Clamps OrbitControls target within `maxPanRadiusKpc` around the Milky Way disc centre and
 * enforces `[0.08, 95]` kpc camera distance, emitting `CanvasClampGlow` impulses when breached.
 */
export function clampGalaxyPanAndDistance(
  camera: THREE.Camera,
  controls: GalaxyControlsLike | undefined,
  maxPanRadiusKpc: number,
): boolean {
  if (!controls?.target) return false;
  let didClamp = false;

  const safeRadius =
    Number.isFinite(maxPanRadiusKpc) && maxPanRadiusKpc > 0
      ? maxPanRadiusKpc
      : DEFAULT_GALAXY_MAX_PAN_RADIUS_KPC;
  const [cx, cy, cz] = DEFAULT_GALAXY_PAN_CENTER_KPC;

  const dx = controls.target.x - cx;
  const dy = controls.target.y - cy;
  const dz = controls.target.z - cz;
  const panDist = Math.hypot(dx, dy, dz);

  if (panDist > safeRadius + CLAMP_BOUNDARY_EPSILON) {
    const scale = safeRadius / panDist;
    const clampedX = cx + dx * scale;
    const clampedY = cy + dy * scale;
    const clampedZ = cz + dz * scale;
    const shiftX = clampedX - controls.target.x;
    const shiftY = clampedY - controls.target.y;
    const shiftZ = clampedZ - controls.target.z;

    controls.target.set(clampedX, clampedY, clampedZ);
    camera.position.set(
      camera.position.x + shiftX,
      camera.position.y + shiftY,
      camera.position.z + shiftZ,
    );

    const impulse = Math.min(
      MAX_CLAMP_IMPULSE,
      Math.max(MIN_CLAMP_IMPULSE, (panDist - safeRadius) / PAN_IMPULSE_DIVISOR_KPC),
    );
    useCameraStore.getState().triggerClampBump(ALL_CANVAS_CLAMP_EDGES, 'pan', impulse);
    didClamp = true;
  }

  const vx = camera.position.x - controls.target.x;
  const vy = camera.position.y - controls.target.y;
  const vz = camera.position.z - controls.target.z;
  const camDist = Math.hypot(vx, vy, vz);

  if (camDist > GALAXY_MAX_DISTANCE_KPC + CLAMP_BOUNDARY_EPSILON) {
    const scale = GALAXY_MAX_DISTANCE_KPC / camDist;
    camera.position.set(
      controls.target.x + vx * scale,
      controls.target.y + vy * scale,
      controls.target.z + vz * scale,
    );
    const impulse = Math.min(
      MAX_CLAMP_IMPULSE,
      Math.max(MIN_CLAMP_IMPULSE, (camDist - GALAXY_MAX_DISTANCE_KPC) / ZOOM_IMPULSE_DIVISOR_KPC),
    );
    useCameraStore.getState().triggerClampBump(ALL_CANVAS_CLAMP_EDGES, 'zoom-out', impulse);
    didClamp = true;
  } else if (camDist < GALAXY_MIN_DISTANCE_KPC - CLAMP_BOUNDARY_EPSILON) {
    if (camDist > 1e-6) {
      const scale = GALAXY_MIN_DISTANCE_KPC / camDist;
      camera.position.set(
        controls.target.x + vx * scale,
        controls.target.y + vy * scale,
        controls.target.z + vz * scale,
      );
    } else {
      camera.position.set(
        controls.target.x,
        controls.target.y - GALAXY_MIN_DISTANCE_KPC,
        controls.target.z,
      );
    }
    didClamp = true;
  }

  return didClamp;
}
