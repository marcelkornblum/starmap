import * as THREE from 'three';

export interface OrbitControlsLike {
  target: THREE.Vector3;
  update?: () => void;
  addEventListener?: (type: string, listener: (event: unknown) => void) => void;
  removeEventListener?: (type: string, listener: (event: unknown) => void) => void;
}

export interface MapControlsLike extends OrbitControlsLike {
  minDistance?: number;
  maxDistance?: number;
  saveState?: () => void;
  reset?: () => void;
}

export function isOrbitControlsLike(value: unknown): value is OrbitControlsLike {
  if (typeof value !== 'object' || value === null || !('target' in value)) {
    return false;
  }
  const { target } = value;
  if (target instanceof THREE.Vector3) {
    return true;
  }
  return (
    typeof target === 'object' &&
    target !== null &&
    'x' in target &&
    typeof target.x === 'number' &&
    'set' in target &&
    typeof target.set === 'function'
  );
}

export function applyCameraSavedZoom(cam: THREE.Camera, zoom: number): void {
  if ('zoom' in cam && typeof cam.zoom === 'number') cam.zoom = zoom;
  if ('updateProjectionMatrix' in cam && typeof cam.updateProjectionMatrix === 'function') {
    cam.updateProjectionMatrix();
  }
}

export function getCameraZoom(cam: THREE.Camera): number {
  return 'zoom' in cam && typeof cam.zoom === 'number' ? cam.zoom : 1;
}

export function resolveCenterCoords(
  coords?:
    | readonly [number, number, number]
    | [number, number, number]
    | { x: number; y: number; z: number },
): [number, number, number] {
  if (!coords) return [0, 0, 0];
  if ('x' in coords) return [coords.x, coords.y, coords.z];
  return [coords[0], coords[1], coords[2]];
}

export function resolvePositiveFiniteDistance(distance?: number): number | undefined {
  return typeof distance === 'number' && Number.isFinite(distance) && distance > 0
    ? distance
    : undefined;
}

export function isControlsTargetWithinEpsilon(
  controls: OrbitControlsLike | undefined,
  x: number,
  y: number,
  z: number,
  epsilon = 1e-3,
): boolean {
  if (!controls?.target) return false;
  return Math.hypot(controls.target.x - x, controls.target.y - y, controls.target.z - z) < epsilon;
}

export interface CameraPoseSnapshot {
  readonly position: [number, number, number];
  readonly target: [number, number, number];
  readonly up: [number, number, number];
  readonly zoom: number;
  readonly focalDistance: number;
}

export function computeCameraPoseSnapshot(
  camera: THREE.Camera,
  controls: OrbitControlsLike | undefined,
  fallbackTarget: readonly [number, number, number],
): CameraPoseSnapshot {
  const tgt: [number, number, number] = controls?.target
    ? [controls.target.x, controls.target.y, controls.target.z]
    : [fallbackTarget[0], fallbackTarget[1], fallbackTarget[2]];
  const pos: [number, number, number] = [camera.position.x, camera.position.y, camera.position.z];
  const up: [number, number, number] = [camera.up.x, camera.up.y, camera.up.z];
  const focalDistance = controls?.target
    ? camera.position.distanceTo(controls.target)
    : Math.hypot(pos[0] - tgt[0], pos[1] - tgt[1], pos[2] - tgt[2]);
  return { position: pos, target: tgt, up, zoom: getCameraZoom(camera), focalDistance };
}

export function applyImmediateCameraPose(
  camera: THREE.Camera,
  controls: OrbitControlsLike | undefined,
  position: readonly [number, number, number],
  target: readonly [number, number, number],
  up: readonly [number, number, number],
  zoom = 1,
  fov?: number,
): boolean {
  camera.position.set(position[0], position[1], position[2]);
  camera.up.set(up[0], up[1], up[2]);
  if (fov !== undefined && camera instanceof THREE.PerspectiveCamera) {
    camera.fov = fov;
  }
  applyCameraSavedZoom(camera, zoom);
  if (controls) {
    controls.target.set(target[0], target[1], target[2]);
    controls.update?.();
    return true;
  }
  camera.lookAt(target[0], target[1], target[2]);
  return false;
}
