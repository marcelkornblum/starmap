import * as THREE from 'three';
import type { ThreeEvent } from '@react-three/fiber';
import type { SpatialFrameState } from '../instrument/spatialFrameContext';
import { getCrossScaleSceneScale } from '../instrument/crossScaleVisualState';
import {
  DEFAULT_RETICLE_SIZE,
  resolveEffectiveHitRadiusPx,
  resolveEntityScreenInvariantScale,
  reticleSizeToScreenPx,
  screenRadiusPxToReticleWorldUnits,
} from '../engineConfig';
import { projectedPixelDiameter } from '../math/bodyCrossfade';

export const SHARED_DOT_GEOMETRY = new THREE.SphereGeometry(0.5, 16, 16);
export const SHARED_HITAREA_GEOMETRY = new THREE.CircleGeometry(1.0, 32);
export const SHARED_HITAREA_INVISIBLE_MATERIAL = new THREE.MeshBasicMaterial({
  transparent: true,
  opacity: 0,
  depthWrite: false,
  side: THREE.DoubleSide,
});

/**
 * Skips raycasting on collapsed BodyMarker hitareas before the first frame
 * synchronises `matrixWorld` and screen-invariant scale, preventing newly
 * mounted meshes with an identity `matrixWorld` from intercepting rays at the origin.
 */
export function raycastSyncedHitarea(
  this: THREE.Object3D,
  raycaster: THREE.Raycaster,
  intersects: THREE.Intersection[],
): void {
  if (this.scale.x <= 0 || this.scale.y <= 0) {
    return;
  }
  if (this instanceof THREE.Mesh) {
    THREE.Mesh.prototype.raycast.call(this, raycaster, intersects);
  }
}

export interface BillboardSyncState {
  qx: number;
  qy: number;
  qz: number;
  qw: number;
  scale: number;
  hx: number;
  hy: number;
}

export function invalidateBillboardSyncState(state: BillboardSyncState): void {
  state.qx = Number.NaN;
  state.qy = Number.NaN;
  state.qz = Number.NaN;
  state.qw = Number.NaN;
  state.scale = Number.NaN;
  state.hx = Number.NaN;
  state.hy = Number.NaN;
}

export const DOUBLE_CLICK_WINDOW_MS = 350;

export interface LastMarkerClickState {
  readonly id: string;
  readonly at: number;
  readonly x: number;
  readonly y: number;
}

export function getThreePointerDetail(e: ThreeEvent<PointerEvent>): number {
  if ('detail' in e && typeof e.detail === 'number') return e.detail;
  const nativeEvent: unknown = e.nativeEvent;
  if (
    typeof nativeEvent === 'object' &&
    nativeEvent !== null &&
    'detail' in nativeEvent &&
    typeof nativeEvent.detail === 'number'
  ) {
    return nativeEvent.detail;
  }
  return 0;
}

export function isRapidMarkerDoubleClick(
  lastClick: LastMarkerClickState | null,
  id: string,
  nowMs: number,
  x: number,
  y: number,
  tapSlopPx: number,
): boolean {
  if (!lastClick || lastClick.id !== id) return false;
  const elapsedMs = nowMs - lastClick.at;
  if (elapsedMs < 0 || elapsedMs > DOUBLE_CLICK_WINDOW_MS) return false;
  return Math.hypot(x - lastClick.x, y - lastClick.y) <= tapSlopPx;
}

export function getPointerCoord(e: ThreeEvent<PointerEvent>): { x: number; y: number } {
  const n = e.nativeEvent as (PointerEvent | MouseEvent | undefined);
  return {
    x: typeof e.clientX === 'number' ? e.clientX : (typeof n?.clientX === 'number' ? n.clientX : 0),
    y: typeof e.clientY === 'number' ? e.clientY : (typeof n?.clientY === 'number' ? n.clientY : 0),
  };
}

interface PointerCaptureTarget {
  setPointerCapture?: (pointerId: number) => void;
  releasePointerCapture?: (pointerId: number) => void;
}

export function getThreePointerId(e: ThreeEvent<PointerEvent>): number | undefined {
  if (typeof e.pointerId === 'number') return e.pointerId;
  const nativeId = (e.nativeEvent as PointerEvent | undefined)?.pointerId;
  return typeof nativeId === 'number' ? nativeId : undefined;
}

export function captureThreePointer(e: ThreeEvent<PointerEvent>): void {
  const pointerId = getThreePointerId(e);
  if (pointerId === undefined) return;
  const target = e.target as PointerCaptureTarget | undefined;
  const nativeTarget = (e.nativeEvent as { target?: PointerCaptureTarget } | undefined)?.target;
  const captureTarget = typeof target?.setPointerCapture === 'function' ? target : nativeTarget;
  try {
    captureTarget?.setPointerCapture?.(pointerId);
  } catch {
    // Ignore synthetic or detached target capture failures
  }
}

export function releaseThreePointer(e: ThreeEvent<PointerEvent>): void {
  const pointerId = getThreePointerId(e);
  if (pointerId === undefined) return;
  const target = e.target as PointerCaptureTarget | undefined;
  const nativeTarget = (e.nativeEvent as { target?: PointerCaptureTarget } | undefined)?.target;
  const releaseTarget = typeof target?.releasePointerCapture === 'function' ? target : nativeTarget;
  try {
    releaseTarget?.releasePointerCapture?.(pointerId);
  } catch {
    // Ignore synthetic or already-released pointer capture failures
  }
}

const MAX_TRACKED_ENTITY_POINTERS = 32;
const activeEntityPointerIds = new Set<number>();

export function markEntityPointerActive(pointerId: number | undefined): void {
  if (typeof pointerId === 'number' && Number.isFinite(pointerId)) {
    if (activeEntityPointerIds.size >= MAX_TRACKED_ENTITY_POINTERS) {
      activeEntityPointerIds.clear();
    }
    activeEntityPointerIds.add(pointerId);
  }
}

export function consumeEntityPointerActive(pointerId: number | undefined): boolean {
  if (typeof pointerId !== 'number' || !activeEntityPointerIds.has(pointerId)) return false;
  activeEntityPointerIds.delete(pointerId);
  return true;
}

export function resetEntityPointersForTesting(): void {
  activeEntityPointerIds.clear();
}

const activeHoveredMarkerTokens = new Set<symbol>();

export function markMarkerHovered(token: symbol): void {
  activeHoveredMarkerTokens.add(token);
  if (typeof document !== 'undefined' && document.body.style.cursor !== 'pointer') {
    document.body.style.cursor = 'pointer';
  }
}

export function unmarkMarkerHovered(token: symbol): void {
  if (
    activeHoveredMarkerTokens.delete(token) &&
    activeHoveredMarkerTokens.size === 0 &&
    typeof document !== 'undefined' &&
    document.body.style.cursor !== 'auto'
  ) {
    document.body.style.cursor = 'auto';
  }
}

export function resetHoveredMarkersForTesting(): void {
  activeHoveredMarkerTokens.clear();
}

export function computeMarkerDotWorldScale(
  camera: THREE.Camera,
  camDist: number,
  pixelSize: number,
  viewportHeight: number,
): number {
  let worldScale = (pixelSize / Math.max(viewportHeight, 1)) * 2;
  if (camera instanceof THREE.PerspectiveCamera) {
    const vFovRad = (camera.fov * Math.PI) / 180;
    worldScale *= (Math.tan(vFovRad / 2) * camDist) / Math.max(camera.zoom, 1e-4);
  } else if (camera instanceof THREE.OrthographicCamera) {
    worldScale *= (camera.top - camera.bottom) / (2 * Math.max(camera.zoom, 1e-4));
  }
  return worldScale;
}

export function syncBodyMarkerHitareaTransform(
  camera: THREE.Camera,
  camDist: number,
  viewportHeight: number,
  worldPosition: THREE.Vector3,
  spatialFrame: SpatialFrameState | undefined,
  reticleSize: number | undefined,
  hitRadius: number | undefined,
  minWorldHitRadius: number | undefined,
  isCoarseOrTouch: boolean,
  hitOffsetX: number,
  hitOffsetY: number,
  billboard: THREE.Group,
  hitarea: THREE.Mesh,
  lastSync: BillboardSyncState,
): void {
  const invScale = resolveEntityScreenInvariantScale(camDist, camera, spatialFrame);
  const rSize = reticleSize ?? DEFAULT_RETICLE_SIZE;
  const reticleRadiusPx = reticleSizeToScreenPx(rSize, viewportHeight);
  const scaledBodyWorldRadius =
    minWorldHitRadius !== undefined && minWorldHitRadius > 0
      ? minWorldHitRadius * getCrossScaleSceneScale()
      : 0;
  const projectedBodyRadiusPx =
    scaledBodyWorldRadius > 0
      ? projectedPixelDiameter(camera, worldPosition, scaledBodyWorldRadius, viewportHeight) * 0.5
      : 0;
  const effectiveHitRadiusPx = resolveEffectiveHitRadiusPx(
    reticleRadiusPx,
    isCoarseOrTouch,
    projectedBodyRadiusPx,
  );
  const flooredHitWorldSize = screenRadiusPxToReticleWorldUnits(
    effectiveHitRadiusPx,
    viewportHeight,
  );
  const baseHitWorldSize = hitRadius ?? rSize;
  const effectiveHitWorldSize = Math.max(baseHitWorldSize, flooredHitWorldSize);
  const effectiveHitRadius =
    scaledBodyWorldRadius > 0
      ? Math.max(effectiveHitWorldSize * invScale, scaledBodyWorldRadius)
      : effectiveHitWorldSize * invScale;

  // Interactive Hit-Testing Fan-Out (Spec 2.2):
  // When systems overlap in screen space, underlying invisible hit areas fan out radially around cluster centroid
  const pxToLocal = reticleRadiusPx > 0 ? (rSize * invScale) / reticleRadiusPx : 0;
  const localHitX = hitOffsetX * pxToLocal;
  const localHitY = -hitOffsetY * pxToLocal;

  const cq = camera.quaternion;
  const quatChanged =
    Number.isNaN(lastSync.qx) ||
    Number.isNaN(lastSync.qy) ||
    Number.isNaN(lastSync.qz) ||
    Number.isNaN(lastSync.qw) ||
    Math.abs(lastSync.qx - cq.x) > 1e-6 ||
    Math.abs(lastSync.qy - cq.y) > 1e-6 ||
    Math.abs(lastSync.qz - cq.z) > 1e-6 ||
    Math.abs(lastSync.qw - cq.w) > 1e-6;
  const scaleChanged =
    Number.isNaN(lastSync.scale) ||
    Math.abs(lastSync.scale - effectiveHitRadius) > 1e-6;
  const hitChanged =
    Number.isNaN(lastSync.hx) ||
    Number.isNaN(lastSync.hy) ||
    Math.abs(lastSync.hx - localHitX) > 1e-6 ||
    Math.abs(lastSync.hy - localHitY) > 1e-6;

  if (quatChanged || scaleChanged || hitChanged) {
    billboard.quaternion.copy(cq);
    hitarea.scale.set(effectiveHitRadius, effectiveHitRadius, 1);
    hitarea.position.set(localHitX, localHitY, 0);
    billboard.parent?.updateWorldMatrix(true, false);
    billboard.updateMatrixWorld(true);

    lastSync.qx = cq.x;
    lastSync.qy = cq.y;
    lastSync.qz = cq.z;
    lastSync.qw = cq.w;
    lastSync.scale = effectiveHitRadius;
    lastSync.hx = localHitX;
    lastSync.hy = localHitY;
  }
}
