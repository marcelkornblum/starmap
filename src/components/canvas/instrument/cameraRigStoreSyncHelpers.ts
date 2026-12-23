import * as THREE from 'three';
import { GALACTIC_UP } from '../../../config/galacticConstants';
import { MACRO_GALAXY_FRAME } from '../../../config/referenceFrames';
import { useCameraStore } from '../../../stores/useCameraStore';
import { useSettingsStore } from '../../../stores/useSettingsStore';
import type { ReferenceFrame } from '../../../types/spatial';
import {
  STANDARD_CAMERA_DISTANCES,
  getStandardInitialCamera,
  type StandardCameraConfig,
} from '../cartography/cartographyCamera';

export type PresetSaveMode = 'none' | 'if-present' | 'always';

function resolveMacroGalaxyDefaultDistance(): number {
  const pos = MACRO_GALAXY_FRAME.camera.defaultPosition;
  const tgt = MACRO_GALAXY_FRAME.camera.defaultTarget;
  if (!pos || !tgt) return STANDARD_CAMERA_DISTANCES.galactic;
  const dist = Math.hypot(pos[0] - tgt[0], pos[1] - tgt[1], pos[2] - tgt[2]);
  return Number.isFinite(dist) && dist > 0 ? dist : STANDARD_CAMERA_DISTANCES.galactic;
}

const MACRO_GALAXY_STANDARD_DISTANCE_KPC = resolveMacroGalaxyDefaultDistance();

const SCOPE_STANDARD_DISTANCES: Record<string, number> = {
  galaxy: MACRO_GALAXY_STANDARD_DISTANCE_KPC,
  galactic: STANDARD_CAMERA_DISTANCES.galactic,
  system: STANDARD_CAMERA_DISTANCES.system,
  planetary: STANDARD_CAMERA_DISTANCES.planetary,
};

export function resolveScopeStandardDistance(frameId: string): number {
  return SCOPE_STANDARD_DISTANCES[frameId] ?? STANDARD_CAMERA_DISTANCES.galactic;
}

export function computeFrameCanonicalCamera(
  frame: ReferenceFrame,
  distance: number,
  target: [number, number, number],
  fov: number,
): StandardCameraConfig {
  if (frame.id === MACRO_GALAXY_FRAME.id && frame.camera.defaultPosition) {
    const defPos = frame.camera.defaultPosition;
    const defTgt = frame.camera.defaultTarget ?? [0, 0, 0];
    const dx = defPos[0] - defTgt[0];
    const dy = defPos[1] - defTgt[1];
    const dz = defPos[2] - defTgt[2];
    const baseLen = Math.hypot(dx, dy, dz);
    if (Number.isFinite(baseLen) && baseLen > 1e-6) {
      const scale = distance / baseLen;
      return {
        position: [
          target[0] + dx * scale,
          target[1] + dy * scale,
          target[2] + dz * scale,
        ],
        target: [target[0], target[1], target[2]],
        up: [GALACTIC_UP[0], GALACTIC_UP[1], GALACTIC_UP[2]],
        fov,
      };
    }
  }
  return getStandardInitialCamera(distance, target, fov);
}

export function persistGalacticSavedPose(
  cam: THREE.PerspectiveCamera,
  target: readonly [number, number, number],
  onlyIfPresent: boolean,
  explicitDist?: number,
): void {
  const store = useCameraStore.getState();
  if (onlyIfPresent && !store.savedNeighbourhoodCamera) return;
  const focalDistance =
    explicitDist ??
    Math.hypot(cam.position.x - target[0], cam.position.y - target[1], cam.position.z - target[2]);
  store.setSavedNeighbourhoodCamera({
    position: [cam.position.x, cam.position.y, cam.position.z],
    target: [target[0], target[1], target[2]],
    up: [cam.up.x, cam.up.y, cam.up.z],
    zoom: cam.zoom,
    focalDistance,
    centerKey: `${target[0]},${target[1]},${target[2]}`,
  });
}

export function persistGalaxySavedPose(
  cam: THREE.PerspectiveCamera,
  target: readonly [number, number, number],
  onlyIfPresent: boolean,
  explicitDist?: number,
): void {
  const store = useCameraStore.getState();
  if (onlyIfPresent && !store.savedGalaxyCamera) return;
  const focalDistance =
    explicitDist ??
    Math.hypot(cam.position.x - target[0], cam.position.y - target[1], cam.position.z - target[2]);
  store.setSavedGalaxyCamera({
    position: [cam.position.x, cam.position.y, cam.position.z],
    target: [target[0], target[1], target[2]],
    up: [cam.up.x, cam.up.y, cam.up.z],
    zoom: cam.zoom,
    focalDistance,
  });
}

export function resolvePerspectivePresetPose(
  preset: 'reset' | 'radial' | 'reset-zoom' | 'reset-position',
  frame: ReferenceFrame,
  perspCam: THREE.PerspectiveCamera,
  activeTarget: THREE.Vector3,
  fov: number,
) {
  const defaultDist = resolveScopeStandardDistance(frame.id);
  const currentTarget: [number, number, number] = [activeTarget.x, activeTarget.y, activeTarget.z];
  const resetTarget: [number, number, number] = frame.camera.defaultTarget
    ? [frame.camera.defaultTarget[0], frame.camera.defaultTarget[1], frame.camera.defaultTarget[2]]
    : [0, 0, 0];

  if (preset === 'reset') {
    const defPos = frame.camera.defaultPosition;
    const position: [number, number, number] = defPos ? [defPos[0], defPos[1], defPos[2]] : [0, -35, 20];
    return { target: resetTarget, position, resetZoom: true, saveScopeMode: 'none' as PresetSaveMode, defaultDist };
  }
  if (preset === 'radial') {
    const dist = Math.max(frame.camera.minDistance, perspCam.position.distanceTo(activeTarget));
    const cam = computeFrameCanonicalCamera(frame, dist, currentTarget, fov);
    return { target: cam.target, position: cam.position, resetZoom: false, saveScopeMode: 'if-present' as PresetSaveMode, defaultDist };
  }
  if (preset === 'reset-zoom') {
    const cam = computeFrameCanonicalCamera(frame, defaultDist, currentTarget, fov);
    return { target: cam.target, position: cam.position, resetZoom: true, saveScopeMode: 'if-present' as PresetSaveMode, defaultDist };
  }
  useCameraStore.getState().setPendingCenterSlug(null);
  const cam = computeFrameCanonicalCamera(frame, defaultDist, resetTarget, fov);
  return { target: resetTarget, position: cam.position, resetZoom: true, saveScopeMode: 'always' as PresetSaveMode, defaultDist };
}

export function ensurePerspectiveMode(
  currentCamera: THREE.Camera | undefined,
  orthoCam: THREE.OrthographicCamera | null,
  perspCam: THREE.PerspectiveCamera | null,
  unlockFromOrthographic: () => void,
): void {
  if (useSettingsStore.getState().projection === 'top-down') {
    useSettingsStore.getState().setProjection('3d');
  }
  if (currentCamera instanceof THREE.OrthographicCamera && orthoCam && perspCam) {
    unlockFromOrthographic();
  }
}
