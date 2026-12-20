import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { SOL_REFERENCE_TARGET } from '../../../config/referenceTargets';
import { useCameraStore } from '../../../stores/useCameraStore';
import { createSpatialEntityStore } from '../../canvas/entity/SpatialEntityStore';
import {
  resolveDepartureTarget,
  resolveEntityPosition,
  resolveTargetPlaneMetadata,
  snapshotPreDiveCameraForScope,
  snapshotPreDiveGalaxyCamera,
  snapshotPreDiveNeighbourhoodCamera,
} from './crossScaleTargetHelpers';

describe('crossScaleTargetHelpers', () => {
  beforeEach(() => {
    useCameraStore.getState().reset();
  });

  afterEach(() => {
    useCameraStore.getState().reset();
  });

  it('resolves entity position unwrapping truePosition over clamped anchor and handles Vector3 positions', () => {
    const store = createSpatialEntityStore();
    store.getState().registerEntity({
      id: 'clamped-cloud',
      name: 'Clamped Cloud',
      classification: 'nebula',
      position: [0.68, 0, 0],
      data: {
        isAnchorClamped: true,
        truePosition: [1.4, -0.5, 0.2],
      },
    });
    store.getState().registerEntity({
      id: 'vec-star',
      name: 'Vector Star',
      classification: 'star',
      position: new THREE.Vector3(3, 4, -2),
    });

    expect(resolveEntityPosition(null, 'clamped-cloud')).toBeNull();
    expect(resolveEntityPosition(store, undefined)).toBeNull();
    expect(resolveEntityPosition(store, 'missing')).toBeNull();
    expect(resolveEntityPosition(store, 'clamped-cloud')).toEqual([1.4, -0.5, 0.2]);
    expect(resolveEntityPosition(store, 'vector-star')).toEqual([3, 4, -2]);
  });

  it('resolves orbital and axial plane metadata when present', () => {
    const store = createSpatialEntityStore();
    store.getState().registerEntity({
      id: 'tilted-planet',
      name: 'Tilted Planet',
      classification: 'terrestrial',
      position: [1, 0, 0],
      orbit: { semiMajorAxis: 1, inclination: 12.5, ascendingNode: 45 },
      data: { axialTiltDeg: 23.4, obliquityDeg: 23.4 },
    });
    store.getState().registerEntity({
      id: 'plain-star',
      name: 'Plain Star',
      classification: 'star',
      position: [0, 0, 0],
    });

    expect(resolveTargetPlaneMetadata(null, 'tilted-planet')).toBeUndefined();
    expect(resolveTargetPlaneMetadata(store, 'plain-star')).toBeUndefined();
    expect(resolveTargetPlaneMetadata(store, 'tilted-planet')).toEqual({
      inclinationDeg: 12.5,
      ascendingNodeDeg: 45,
      axialTiltDeg: 23.4,
      obliquityDeg: 23.4,
    });
  });

  it('resolves departure targets for inward dives, galaxy-to-neighbourhood Sol fallback, and outward exits', () => {
    const store = createSpatialEntityStore();
    store.getState().registerEntity({
      id: 'target-sys',
      name: 'Target Sys',
      classification: 'stellar-system',
      position: [5, -2, 1],
    });
    const controls = { target: new THREE.Vector3(9, 8, 7) };

    expect(
      resolveDepartureTarget('in', store, 'target-sys', [0, 0, 0], controls, 'neighbourhood', 'system'),
    ).toEqual([5, -2, 1]);

    const solFallback = resolveDepartureTarget('in', store, 'unknown', undefined, controls, 'galaxy', 'neighbourhood');
    expect(solFallback).toEqual([
      SOL_REFERENCE_TARGET.coordinatesPc[0] / 1000,
      SOL_REFERENCE_TARGET.coordinatesPc[1] / 1000,
      SOL_REFERENCE_TARGET.coordinatesPc[2] / 1000,
    ]);

    expect(
      resolveDepartureTarget('in', store, 'unknown', [1.2, 2.3, 3.4], controls, 'neighbourhood', 'system'),
    ).toEqual([1.2, 2.3, 3.4]);

    expect(
      resolveDepartureTarget('out', store, 'target-sys', [1.2, 2.3, 3.4], controls, 'system', 'neighbourhood'),
    ).toEqual([9, 8, 7]);

    expect(
      resolveDepartureTarget('out', store, undefined, undefined, undefined, 'system', 'neighbourhood'),
    ).toEqual([0, 0, 0]);
  });

  it('snapshots pre-dive galaxy and neighbourhood cameras cleanly without cross-contaminating stores', () => {
    const camera = new THREE.PerspectiveCamera(45, 1, 0.1, 1000);
    camera.position.set(1, -20, 10);
    camera.up.set(0, 0, 1);
    const controls = { target: new THREE.Vector3(4, 0, 0) };

    snapshotPreDiveGalaxyCamera(camera, controls, [0, 0, 0]);
    expect(useCameraStore.getState().savedGalaxyCamera?.target).toEqual([4, 0, 0]);
    expect(useCameraStore.getState().savedNeighbourhoodCamera).toBeNull();

    snapshotPreDiveNeighbourhoodCamera(camera, controls, [0, 0, 0]);
    expect(useCameraStore.getState().savedNeighbourhoodCamera?.target).toEqual([4, 0, 0]);

    useCameraStore.getState().reset();
    snapshotPreDiveCameraForScope('galaxy', 'neighbourhood', camera, controls, [2, 1, 0]);
    expect(useCameraStore.getState().savedGalaxyCamera).not.toBeNull();
    expect(useCameraStore.getState().savedNeighbourhoodCamera).toBeNull();

    snapshotPreDiveCameraForScope('neighbourhood', 'system', camera, controls, [0, 0, 0]);
    expect(useCameraStore.getState().savedNeighbourhoodCamera).not.toBeNull();
  });
});
