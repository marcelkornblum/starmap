import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { GALACTIC_FRAME, MACRO_GALAXY_FRAME } from '../config/referenceFrames';
import type { SpatialEntityDefinition } from '../types/spatial';
import {
  copyVector3WorldToData,
  scaleEntityDataToWorld,
  scaleEntityWorldToData,
  scaleScalarDataToWorld,
  scaleScalarWorldToData,
  scaleTupleDataToWorld,
  scaleTupleWorldToData,
  writeVector3WorldToData,
} from './frameScale';

describe('frameScale', () => {
  it('converts scalars and vectors accurately between data-space pc and world units', () => {
    expect(scaleScalarDataToWorld(8178, MACRO_GALAXY_FRAME)).toBeCloseTo(8.178, 6);
    expect(scaleScalarWorldToData(8.178, MACRO_GALAXY_FRAME)).toBeCloseTo(8178, 4);
    expect(scaleScalarDataToWorld(120, GALACTIC_FRAME)).toBe(120);
    expect(scaleScalarWorldToData(120, GALACTIC_FRAME)).toBe(120);

    const outTuple: [number, number, number] = [0, 0, 0];
    writeVector3WorldToData(outTuple, { x: 4.2, y: -1.5, z: 0.25 }, MACRO_GALAXY_FRAME);
    expect(outTuple[0]).toBeCloseTo(4200, 4);
    expect(outTuple[1]).toBeCloseTo(-1500, 4);
    expect(outTuple[2]).toBeCloseTo(250, 4);

    const outVec = new THREE.Vector3();
    copyVector3WorldToData(outVec, { x: 4.2, y: -1.5, z: 0.25 }, MACRO_GALAXY_FRAME);
    expect(outVec.x).toBeCloseTo(4200, 4);
    expect(outVec.y).toBeCloseTo(-1500, 4);
    expect(outVec.z).toBeCloseTo(250, 4);
  });

  it('returns identical entity references when worldUnitsPerPc === 1 and scales tuple or Vector3 positions otherwise', () => {
    const entity: SpatialEntityDefinition = {
      id: 'sgr-a',
      name: 'Sagittarius A*',
      position: [8178, 0, -50],
      classification: 'black-hole',
    };
    expect(scaleEntityDataToWorld(entity, GALACTIC_FRAME)).toBe(entity);
    expect(scaleEntityWorldToData(entity, GALACTIC_FRAME)).toBe(entity);
    expect(scaleEntityDataToWorld(entity, undefined)).toBe(entity);

    const scaled = scaleEntityDataToWorld(entity, MACRO_GALAXY_FRAME);
    expect(scaled.position).toEqual([8.178, 0, -0.05]);
    const restored = scaleEntityWorldToData(scaled, MACRO_GALAXY_FRAME);
    expect((restored.position as [number, number, number])[0]).toBeCloseTo(8178, 4);
    expect((restored.position as [number, number, number])[2]).toBeCloseTo(-50, 4);

    const vecEntity: SpatialEntityDefinition = {
      id: 'vec-cloud',
      name: 'Vector Cloud',
      position: new THREE.Vector3(1000, -500, 250),
    };
    const scaledVec = scaleEntityDataToWorld(vecEntity, MACRO_GALAXY_FRAME);
    expect(scaledVec.position).toBeInstanceOf(THREE.Vector3);
    expect((scaledVec.position as THREE.Vector3).x).toBeCloseTo(1, 6);
    expect((scaledVec.position as THREE.Vector3).y).toBeCloseTo(-0.5, 6);
    expect((scaledVec.position as THREE.Vector3).z).toBeCloseTo(0.25, 6);

    const worldTuple = scaleTupleDataToWorld([4200, -1500, 250], MACRO_GALAXY_FRAME);
    expect(worldTuple[0]).toBeCloseTo(4.2, 6);
    expect(worldTuple[1]).toBeCloseTo(-1.5, 6);
    expect(worldTuple[2]).toBeCloseTo(0.25, 6);
    const dataTuple = scaleTupleWorldToData(worldTuple, MACRO_GALAXY_FRAME);
    expect(dataTuple[0]).toBeCloseTo(4200, 4);
    expect(dataTuple[1]).toBeCloseTo(-1500, 4);
    expect(dataTuple[2]).toBeCloseTo(250, 4);

    const clampedEntity: SpatialEntityDefinition = {
      id: 'local-bubble',
      name: 'Local Bubble',
      position: [500, 0, 0],
      data: { truePosition: [1000, -250, 50], isAnchorClamped: true },
    };
    const scaledClamped = scaleEntityDataToWorld(clampedEntity, MACRO_GALAXY_FRAME);
    expect(scaledClamped.position).toEqual([0.5, 0, 0]);
    expect(scaledClamped.data?.truePosition).toEqual([1, -0.25, 0.05]);
    const restoredClamped = scaleEntityWorldToData(scaledClamped, MACRO_GALAXY_FRAME);
    const restoredTp = restoredClamped.data?.truePosition as [number, number, number];
    expect(restoredTp[0]).toBeCloseTo(1000, 4);
    expect(restoredTp[1]).toBeCloseTo(-250, 4);
    expect(restoredTp[2]).toBeCloseTo(50, 4);
  });
});
