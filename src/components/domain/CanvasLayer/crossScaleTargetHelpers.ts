import * as THREE from 'three';
import { PC_PER_KPC } from '../../../config/galaxyPoseConstants';
import { MACRO_GALAXY_FRAME } from '../../../config/referenceFrames';
import { SOL_REFERENCE_TARGET } from '../../../config/referenceTargets';
import { useCameraStore } from '../../../stores/useCameraStore';
import {
  getScaleRank,
  type SpatialScale,
  type TargetPlaneMetadata,
} from '../../../utils/referenceFrameOrientation';
import type { SpatialEntityStore } from '../../canvas/entity/SpatialEntityStore';
import type { OrbitControlsLike } from '../../canvas/scenes/cameraControllerUtils';
import { computeCameraPoseSnapshot } from '../../canvas/scenes/galacticCameraHelpers';

function toFiniteNumber(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
}

/**
 * Resolves an entity's 3D position from the outer `SpatialEntityStore` by ID or slug.
 */
export function resolveEntityPosition(
  outerStore: SpatialEntityStore | null,
  targetId?: string,
): [number, number, number] | null {
  if (!outerStore || !targetId) return null;
  const state = outerStore.getState();
  const resolvedId = state.resolveEntityId(targetId) ?? targetId;
  const entity = state.entities[resolvedId];
  if (!entity?.position) return null;
  const tp = entity.data?.truePosition;
  if (
    Array.isArray(tp) &&
    tp.length >= 3 &&
    typeof tp[0] === 'number' &&
    typeof tp[1] === 'number' &&
    typeof tp[2] === 'number'
  ) {
    return [tp[0], tp[1], tp[2]];
  }
  return entity.position instanceof THREE.Vector3
    ? [entity.position.x, entity.position.y, entity.position.z]
    : [entity.position[0], entity.position[1], entity.position[2]];
}

/**
 * Resolves orbital inclination, ascending node, and axial obliquity metadata
 * for `targetId` from the outer `SpatialEntityStore`.
 */
export function resolveTargetPlaneMetadata(
  outerStore: SpatialEntityStore | null,
  targetId?: string,
): TargetPlaneMetadata | undefined {
  if (!outerStore || !targetId) return undefined;
  const state = outerStore.getState();
  const resolvedId = state.resolveEntityId(targetId) ?? targetId;
  const entity = state.entities[resolvedId];
  if (!entity) return undefined;

  const inclinationDeg = toFiniteNumber(entity.orbit?.inclination);
  const ascendingNodeDeg = toFiniteNumber(entity.orbit?.ascendingNode);
  const axialTiltDeg = toFiniteNumber(entity.data?.axialTiltDeg);
  const obliquityDeg = toFiniteNumber(entity.data?.obliquityDeg);

  if (
    inclinationDeg === undefined &&
    ascendingNodeDeg === undefined &&
    axialTiltDeg === undefined &&
    obliquityDeg === undefined
  ) {
    return undefined;
  }

  return {
    ...(inclinationDeg !== undefined ? { inclinationDeg } : {}),
    ...(ascendingNodeDeg !== undefined ? { ascendingNodeDeg } : {}),
    ...(axialTiltDeg !== undefined ? { axialTiltDeg } : {}),
    ...(obliquityDeg !== undefined ? { obliquityDeg } : {}),
  };
}

/**
 * Resolves the focal target for Stage 1 cross-scale departure.
 */
export function resolveDepartureTarget(
  direction: 'in' | 'out',
  outerStore: SpatialEntityStore | null,
  nextTargetId: string | undefined,
  committedCenterCoordinates: readonly [number, number, number] | undefined,
  controls: OrbitControlsLike | undefined,
  committedScope?: SpatialScale,
  requestedScope?: SpatialScale,
): [number, number, number] {
  if (direction === 'in') {
    const entityPos = resolveEntityPosition(outerStore, nextTargetId);
    if (entityPos) return entityPos;
    if (committedScope === 'galaxy' && requestedScope === 'neighbourhood') {
      const solPos = resolveEntityPosition(outerStore, SOL_REFERENCE_TARGET.id);
      if (solPos) return solPos;
      return [
        SOL_REFERENCE_TARGET.coordinatesPc[0] / PC_PER_KPC,
        SOL_REFERENCE_TARGET.coordinatesPc[1] / PC_PER_KPC,
        SOL_REFERENCE_TARGET.coordinatesPc[2] / PC_PER_KPC,
      ];
    }
    if (committedCenterCoordinates) {
      return [
        committedCenterCoordinates[0],
        committedCenterCoordinates[1],
        committedCenterCoordinates[2],
      ];
    }
  }
  if (controls?.target) {
    return [controls.target.x, controls.target.y, controls.target.z];
  }
  return [0, 0, 0];
}

/**
 * Captures and persists the pre-dive macro galaxy camera pose strictly to `savedGalaxyCamera`.
 */
export function snapshotPreDiveGalaxyCamera(
  camera: THREE.Camera,
  controls: OrbitControlsLike | undefined,
  fallbackTarget: readonly [number, number, number],
): void {
  const snapshot = computeCameraPoseSnapshot(camera, controls, fallbackTarget);
  useCameraStore.getState().setSavedGalaxyCamera({
    position: snapshot.position,
    target: snapshot.target,
    up: snapshot.up,
    zoom: snapshot.zoom,
    focalDistance: snapshot.focalDistance,
  });
}

/**
 * Captures and persists the pre-dive galactic camera pose before Stage 1 tilts or zooms.
 */
export function snapshotPreDiveNeighbourhoodCamera(
  camera: THREE.Camera,
  controls: OrbitControlsLike | undefined,
  fallbackTarget: readonly [number, number, number],
): void {
  const snapshot = computeCameraPoseSnapshot(camera, controls, fallbackTarget);
  useCameraStore.getState().setSavedNeighbourhoodCamera({
    position: snapshot.position,
    target: snapshot.target,
    up: snapshot.up,
    zoom: snapshot.zoom,
    focalDistance: snapshot.focalDistance,
    centerKey: `${snapshot.target[0]},${snapshot.target[1]},${snapshot.target[2]}`,
  });
}

/**
 * Snapshots the active scale's pre-departure camera pose cleanly without cross-contaminating stores.
 */
export function snapshotPreDiveCameraForScope(
  committedScope: SpatialScale,
  requestedScope: SpatialScale,
  camera: THREE.Camera,
  controls: OrbitControlsLike | undefined,
  committedCenterCoordinates: readonly [number, number, number] | undefined,
): void {
  const direction = getScaleRank(requestedScope) > getScaleRank(committedScope) ? 'in' : 'out';
  if (committedScope === 'galaxy' && direction === 'in') {
    snapshotPreDiveGalaxyCamera(
      camera,
      controls,
      committedCenterCoordinates ?? MACRO_GALAXY_FRAME.camera.defaultTarget,
    );
    return;
  }
  if (committedScope === 'neighbourhood') {
    snapshotPreDiveNeighbourhoodCamera(
      camera,
      controls,
      committedCenterCoordinates ?? SOL_REFERENCE_TARGET.coordinatesPc,
    );
  }
}
