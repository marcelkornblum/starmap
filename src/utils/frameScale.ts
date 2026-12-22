import * as THREE from 'three';
import type { ReferenceFrame, SpatialEntityDefinition } from '../types/spatial';

function getWorldUnitsPerPc(frame: Pick<ReferenceFrame, 'worldUnitsPerPc'> | undefined): number {
  const ratio = frame?.worldUnitsPerPc;
  return typeof ratio === 'number' && Number.isFinite(ratio) && ratio > 0 ? ratio : 1;
}

/** Converts a scalar length from data-space parsecs to scene world units. */
export function scaleScalarDataToWorld(
  value: number,
  frame: Pick<ReferenceFrame, 'worldUnitsPerPc'> | undefined,
): number {
  return value * getWorldUnitsPerPc(frame);
}

/** Converts a scalar length from scene world units to data-space parsecs. */
export function scaleScalarWorldToData(
  value: number,
  frame: Pick<ReferenceFrame, 'worldUnitsPerPc'> | undefined,
): number {
  return value / getWorldUnitsPerPc(frame);
}

/** Writes a world-space Vector3 converted to data-space parsecs into `out` (zero heap allocation). */
export function writeVector3WorldToData(
  out: [number, number, number],
  vec: { readonly x: number; readonly y: number; readonly z: number },
  frame: Pick<ReferenceFrame, 'worldUnitsPerPc'> | undefined,
): [number, number, number] {
  const inv = 1 / getWorldUnitsPerPc(frame);
  out[0] = vec.x * inv;
  out[1] = vec.y * inv;
  out[2] = vec.z * inv;
  return out;
}

/** Writes a world-space Vector3 converted to data-space parsecs into a target `THREE.Vector3`. */
export function copyVector3WorldToData(
  out: THREE.Vector3,
  vec: { readonly x: number; readonly y: number; readonly z: number },
  frame: Pick<ReferenceFrame, 'worldUnitsPerPc'> | undefined,
): THREE.Vector3 {
  const inv = 1 / getWorldUnitsPerPc(frame);
  return out.set(vec.x * inv, vec.y * inv, vec.z * inv);
}

/** Converts a 3-tuple from data-space parsecs to scene world units. */
export function scaleTupleDataToWorld(
  tuple: readonly [number, number, number],
  frame: Pick<ReferenceFrame, 'worldUnitsPerPc'> | undefined,
): [number, number, number] {
  const ratio = getWorldUnitsPerPc(frame);
  return [tuple[0] * ratio, tuple[1] * ratio, tuple[2] * ratio];
}

/** Converts a 3-tuple from scene world units to data-space parsecs. */
export function scaleTupleWorldToData(
  tuple: readonly [number, number, number],
  frame: Pick<ReferenceFrame, 'worldUnitsPerPc'> | undefined,
): [number, number, number] {
  const inv = 1 / getWorldUnitsPerPc(frame);
  return [tuple[0] * inv, tuple[1] * inv, tuple[2] * inv];
}

function isNumericTuple3(value: unknown): value is readonly [number, number, number] {
  return (
    Array.isArray(value) &&
    value.length >= 3 &&
    typeof value[0] === 'number' &&
    typeof value[1] === 'number' &&
    typeof value[2] === 'number'
  );
}

function scaleEntityData(
  entity: SpatialEntityDefinition,
  factor: number,
): SpatialEntityDefinition['data'] {
  const tp = entity.data?.truePosition;
  if (!entity.data || !isNumericTuple3(tp)) return entity.data;
  return {
    ...entity.data,
    truePosition: [tp[0] * factor, tp[1] * factor, tp[2] * factor],
  };
}

function scalePosition(
  position: [number, number, number] | THREE.Vector3,
  factor: number,
): [number, number, number] | THREE.Vector3 {
  if (Array.isArray(position)) {
    return [position[0] * factor, position[1] * factor, position[2] * factor];
  }
  return new THREE.Vector3(position.x * factor, position.y * factor, position.z * factor);
}

/** Scales an entity's position (and `data.truePosition` when present) from data-space parsecs to scene world units. */
export function scaleEntityDataToWorld(
  entity: SpatialEntityDefinition,
  frame: Pick<ReferenceFrame, 'worldUnitsPerPc'> | undefined,
): SpatialEntityDefinition {
  const ratio = getWorldUnitsPerPc(frame);
  if (ratio === 1) return entity;
  const scaledData = scaleEntityData(entity, ratio);
  return {
    ...entity,
    position: scalePosition(entity.position, ratio),
    ...(scaledData !== undefined ? { data: scaledData } : {}),
  };
}

/** Scales an entity's position (and `data.truePosition` when present) from scene world units to data-space parsecs. */
export function scaleEntityWorldToData(
  entity: SpatialEntityDefinition,
  frame: Pick<ReferenceFrame, 'worldUnitsPerPc'> | undefined,
): SpatialEntityDefinition {
  const ratio = getWorldUnitsPerPc(frame);
  if (ratio === 1) return entity;
  const inv = 1 / ratio;
  const scaledData = scaleEntityData(entity, inv);
  return {
    ...entity,
    position: scalePosition(entity.position, inv),
    ...(scaledData !== undefined ? { data: scaledData } : {}),
  };
}
