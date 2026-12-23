import { describe, it, expect, vi } from 'vitest';
import * as THREE from 'three';
import type { ThreeEvent } from '@react-three/fiber';
import {
  SHARED_HITAREA_GEOMETRY,
  SHARED_HITAREA_INVISIBLE_MATERIAL,
  computeMarkerDotWorldScale,
  getPointerCoord,
  getThreePointerDetail,
  invalidateBillboardSyncState,
  raycastSyncedHitarea,
  syncBodyMarkerHitareaTransform,
  captureThreePointer,
  releaseThreePointer,
  markEntityPointerActive,
  consumeEntityPointerActive,
  resetEntityPointersForTesting,
  type BillboardSyncState,
} from './bodyMarkerHelpers';

describe('bodyMarkerHelpers', () => {
  it('extracts pointer coordinates from ThreeEvent or nativeEvent', () => {
    expect(getPointerCoord({ clientX: 12, clientY: 34 } as ThreeEvent<PointerEvent>)).toEqual({
      x: 12,
      y: 34,
    });
    expect(
      getPointerCoord({ nativeEvent: { clientX: 56, clientY: 78 } } as ThreeEvent<PointerEvent>),
    ).toEqual({ x: 56, y: 78 });
    expect(getPointerCoord({} as ThreeEvent<PointerEvent>)).toEqual({ x: 0, y: 0 });
  });

  it('computes screen-invariant dot world scale for perspective and orthographic cameras', () => {
    const persp = new THREE.PerspectiveCamera(45, 16 / 9, 0.1, 1000);
    const scalePersp = computeMarkerDotWorldScale(persp, 10, 5, 900);
    expect(scalePersp).toBeGreaterThan(0);

    const ortho = new THREE.OrthographicCamera(-10, 10, 5, -5, 0.1, 1000);
    const scaleOrtho = computeMarkerDotWorldScale(ortho, 10, 5, 900);
    expect(scaleOrtho).toBeGreaterThan(0);
  });

  it('synchronises billboard orientation, hitarea scale, and fan-out offset when changed', () => {
    const camera = new THREE.PerspectiveCamera(45, 1, 0.1, 1000);
    camera.position.set(0, 0, 10);
    camera.updateMatrixWorld();

    const billboard = new THREE.Group();
    const hitarea = new THREE.Mesh();
    const lastSync: BillboardSyncState = {
      qx: Number.NaN,
      qy: Number.NaN,
      qz: Number.NaN,
      qw: Number.NaN,
      scale: Number.NaN,
      hx: Number.NaN,
      hy: Number.NaN,
    };

    syncBodyMarkerHitareaTransform(
      camera,
      10,
      800,
      new THREE.Vector3(0, 0, 0),
      undefined,
      undefined,
      undefined,
      undefined,
      false,
      12,
      -6,
      billboard,
      hitarea,
      lastSync,
    );

    expect(lastSync.qw).toBe(camera.quaternion.w);
    expect(hitarea.scale.x).toBeGreaterThan(0);
    expect(hitarea.position.x).toBeGreaterThan(0);
    expect(hitarea.position.y).toBeGreaterThan(0);
  });

  it('re-applies hitarea scale and billboard quaternion when sync state is invalidated on a stationary camera', () => {
    const camera = new THREE.PerspectiveCamera(45, 1, 0.1, 1000);
    camera.position.set(0, 0, 10);
    camera.updateMatrixWorld();

    const billboard = new THREE.Group();
    const hitarea = new THREE.Mesh();
    const lastSync: BillboardSyncState = {
      qx: Number.NaN,
      qy: Number.NaN,
      qz: Number.NaN,
      qw: Number.NaN,
      scale: Number.NaN,
      hx: Number.NaN,
      hy: Number.NaN,
    };

    syncBodyMarkerHitareaTransform(
      camera, 10, 800, new THREE.Vector3(0, 0, 0), undefined, undefined, undefined, undefined,
      false, 0, 0, billboard, hitarea, lastSync,
    );
    const syncedScale = hitarea.scale.x;
    expect(syncedScale).toBeGreaterThan(0);

    // Simulate a remounted hitarea reset to scale 0 after partial NaN invalidation (qx only)
    hitarea.scale.set(0, 0, 1);
    lastSync.qx = Number.NaN;
    syncBodyMarkerHitareaTransform(
      camera, 10, 800, new THREE.Vector3(0, 0, 0), undefined, undefined, undefined, undefined,
      false, 0, 0, billboard, hitarea, lastSync,
    );
    expect(hitarea.scale.x).toBeCloseTo(syncedScale, 6);

    // Simulate invalidateBillboardSyncState helper resetting all fields to NaN
    hitarea.scale.set(0, 0, 1);
    invalidateBillboardSyncState(lastSync);
    syncBodyMarkerHitareaTransform(
      camera, 10, 800, new THREE.Vector3(0, 0, 0), undefined, undefined, undefined, undefined,
      false, 0, 0, billboard, hitarea, lastSync,
    );
    expect(hitarea.scale.x).toBeCloseTo(syncedScale, 6);
  });

  it('updates stale ancestor matrixWorld before updating billboard and hitarea matrices', () => {
    const camera = new THREE.PerspectiveCamera(45, 1, 0.1, 1000);
    camera.position.set(0, 0, 10);
    camera.updateMatrixWorld();

    const parentGroup = new THREE.Group();
    parentGroup.position.set(5, -3, 2);
    const billboard = new THREE.Group();
    const hitarea = new THREE.Mesh();
    billboard.add(hitarea);
    parentGroup.add(billboard);

    const lastSync: BillboardSyncState = {
      qx: Number.NaN,
      qy: Number.NaN,
      qz: Number.NaN,
      qw: Number.NaN,
      scale: Number.NaN,
      hx: Number.NaN,
      hy: Number.NaN,
    };

    syncBodyMarkerHitareaTransform(
      camera, 10, 800, new THREE.Vector3(5, -3, 2), undefined, undefined, undefined, undefined,
      false, 0, 0, billboard, hitarea, lastSync,
    );

    const worldPos = new THREE.Vector3().setFromMatrixPosition(hitarea.matrixWorld);
    expect(worldPos.x).toBeCloseTo(5, 5);
    expect(worldPos.y).toBeCloseTo(-3, 5);
    expect(worldPos.z).toBeCloseTo(2, 5);
  });

  it('safely captures and releases ThreeEvent pointers with try/catch fallback', () => {
    const setPointerCapture = vi.fn();
    const releasePointerCapture = vi.fn();
    const ev = {
      pointerId: 42,
      target: { setPointerCapture, releasePointerCapture },
    } as unknown as ThreeEvent<PointerEvent>;

    captureThreePointer(ev);
    releaseThreePointer(ev);
    expect(setPointerCapture).toHaveBeenCalledWith(42);
    expect(releasePointerCapture).toHaveBeenCalledWith(42);

    const throwingEv = {
      pointerId: 9,
      target: {
        setPointerCapture: () => { throw new Error('boom'); },
        releasePointerCapture: () => { throw new Error('boom'); },
      },
    } as unknown as ThreeEvent<PointerEvent>;
    expect(() => captureThreePointer(throwingEv)).not.toThrow();
    expect(() => releaseThreePointer(throwingEv)).not.toThrow();
  });

  it('extracts pointer detail from ThreeEvent or nativeEvent safely without casts', () => {
    expect(getThreePointerDetail({ detail: 2 } as unknown as ThreeEvent<PointerEvent>)).toBe(2);
    expect(
      getThreePointerDetail({ nativeEvent: { detail: 3 } } as unknown as ThreeEvent<PointerEvent>),
    ).toBe(3);
    expect(getThreePointerDetail({} as unknown as ThreeEvent<PointerEvent>)).toBe(0);
  });

  it('tracks and consumes active entity pointer IDs cleanly', () => {
    resetEntityPointersForTesting();
    expect(consumeEntityPointerActive(7)).toBe(false);

    markEntityPointerActive(7);
    expect(consumeEntityPointerActive(7)).toBe(true);
    expect(consumeEntityPointerActive(7)).toBe(false);

    markEntityPointerActive(12);
    resetEntityPointersForTesting();
    expect(consumeEntityPointerActive(12)).toBe(false);
  });

  it('skips raycasting while hitarea scale is zero and delegates once scaled and synced', () => {
    const hitarea = new THREE.Mesh(SHARED_HITAREA_GEOMETRY, SHARED_HITAREA_INVISIBLE_MATERIAL);
    hitarea.raycast = raycastSyncedHitarea;
    hitarea.scale.set(0, 0, 0);

    const raycaster = new THREE.Raycaster(
      new THREE.Vector3(0, 0, 10),
      new THREE.Vector3(0, 0, -1),
    );
    const unsyncedHits: THREE.Intersection[] = [];
    hitarea.raycast(raycaster, unsyncedHits);
    expect(unsyncedHits).toHaveLength(0);

    hitarea.scale.set(0.2, 0.2, 1);
    hitarea.updateMatrixWorld(true);
    const syncedHits: THREE.Intersection[] = [];
    hitarea.raycast(raycaster, syncedHits);
    expect(syncedHits.length).toBeGreaterThan(0);
  });
});
