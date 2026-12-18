import { afterEach, describe, expect, it } from 'vitest';
import * as THREE from 'three';
import {
  DEFAULT_GUIDE_BENCHMARKS,
  GALACTIC_CENTRE_TARGET_ID,
  SOL_REFERENCE_TARGET,
} from '../../../config/referenceTargets';
import { clearDetailsRepositoryCache, seedDetailRecord } from '../../../data/detailsRepository';
import type { SpatialEntityDefinition } from '../entity';
import {
  SUB_KPC_ORIGIN_OVERLAP_RADIUS_KPC,
  mergeGalaxyLandmarkEntities,
  resolveGalacticCentreLandmarkEntity,
  resolveSolLandmarkEntity,
  shouldSuppressSolOriginLandmark,
} from './galaxyLandmarkResolver';

describe('galaxyLandmarkResolver', () => {
  afterEach(() => {
    clearDetailsRepositoryCache();
  });

  it('resolves Sol fallback uppercase ID prior to hydration and hydrated record afterwards', () => {
    const fallback = resolveSolLandmarkEntity();
    expect(fallback.id).toBe(SOL_REFERENCE_TARGET.id);
    expect(fallback.name).toBe(SOL_REFERENCE_TARGET.id.toUpperCase());
    expect(fallback.position).toEqual([0, 0, 0]);

    seedDetailRecord(SOL_REFERENCE_TARGET.id, {
      kind: 'system',
      record: {
        id: SOL_REFERENCE_TARGET.id,
        name: 'Origin Star',
        x: 0,
        y: 0,
        z: 0,
        dist: 0,
        sectorId: 'sector_+000_+000_+000',
        stars: [
          {
            id: 'sol-A',
            name: 'Origin Star',
            componentDesignation: 'A',
            spectralType: 'G2V',
            mag: -26.74,
            absmag: 4.83,
            reticleType: 'stellar-system',
          },
        ],
        planets: [],
      },
    });

    const hydrated = resolveSolLandmarkEntity();
    expect(hydrated.name).toBe('Origin Star');
    expect(hydrated.spectralType).toBe('G2V');
    expect(hydrated.multiplicity).toBe(1);
  });

  it('resolves Galactic Centre coordinates in kiloparsecs when cached', () => {
    expect(resolveGalacticCentreLandmarkEntity()).toBeNull();

    seedDetailRecord(GALACTIC_CENTRE_TARGET_ID, {
      kind: 'structure',
      record: {
        id: GALACTIC_CENTRE_TARGET_ID,
        name: 'Galactic Core',
        type: 'DeepSkyLandmark',
        x: 8178,
        y: 0,
        z: 0,
        dist: 8178,
        designations: [],
        description: 'Galactic core landmark',
        reticleType: 'stellar-cluster',
      },
    });

    const resolved = resolveGalacticCentreLandmarkEntity();
    expect(resolved).toMatchObject({
      id: GALACTIC_CENTRE_TARGET_ID,
      name: 'Galactic Core',
      position: [8.178, 0, 0],
      classification: 'stellar-cluster',
    });
  });

  it('detects sub-kiloparsec Sol overlap for nearby non-Sol focused overrides only', () => {
    expect(SUB_KPC_ORIGIN_OVERLAP_RADIUS_KPC).toBe(0.25);
    expect(shouldSuppressSolOriginLandmark(null)).toBe(false);

    expect(
      shouldSuppressSolOriginLandmark({
        id: SOL_REFERENCE_TARGET.id,
        name: 'Origin Star',
        position: [0, 0, 0],
        classification: 'stellar-system',
      }),
    ).toBe(false);

    expect(
      shouldSuppressSolOriginLandmark({
        id: DEFAULT_GUIDE_BENCHMARKS.stellarBenchmarkId,
        name: 'Benchmark Star',
        position: [0.0031, 0.0015, -0.001],
        classification: 'stellar-system',
      }),
    ).toBe(true);

    expect(
      shouldSuppressSolOriginLandmark({
        id: DEFAULT_GUIDE_BENCHMARKS.stellarBenchmarkId,
        name: 'Benchmark Star',
        position: new THREE.Vector3(0.0031, 0.0015, -0.001),
        classification: 'stellar-system',
      }),
    ).toBe(true);

    expect(
      shouldSuppressSolOriginLandmark({
        id: 'outer-cloud',
        name: 'Outer Cloud',
        position: [0.3, 0, 0],
        classification: 'stellar-cluster',
      }),
    ).toBe(false);
  });

  it('omits Sol landmark and mounts focusedOverrideEntity when within sub-kpc overlap radius', () => {
    const sol: SpatialEntityDefinition = {
      id: SOL_REFERENCE_TARGET.id,
      name: 'Origin',
      position: [0, 0, 0],
      classification: 'stellar-system',
    };
    const sgrA: SpatialEntityDefinition = {
      id: GALACTIC_CENTRE_TARGET_ID,
      name: 'Core',
      position: [8.178, 0, 0],
      classification: 'stellar-cluster',
    };
    const nearbyOverride: SpatialEntityDefinition = {
      id: DEFAULT_GUIDE_BENCHMARKS.stellarBenchmarkId,
      name: 'Nearby Star',
      position: [0.003, 0.001, -0.003],
      classification: 'stellar-system',
    };
    const distantOverride: SpatialEntityDefinition = {
      id: 'distant-wave',
      name: 'Distant Wave',
      position: [0.5, -0.4, 0.02],
      classification: 'barycentre',
    };

    const suppressed = mergeGalaxyLandmarkEntities(sol, sgrA, undefined, nearbyOverride);
    expect(suppressed.map((e) => e.id)).toEqual([
      GALACTIC_CENTRE_TARGET_ID,
      DEFAULT_GUIDE_BENCHMARKS.stellarBenchmarkId,
    ]);

    const preserved = mergeGalaxyLandmarkEntities(sol, sgrA, undefined, distantOverride);
    expect(preserved.map((e) => e.id)).toEqual([
      SOL_REFERENCE_TARGET.id,
      GALACTIC_CENTRE_TARGET_ID,
      'distant-wave',
    ]);

    const solFocused = mergeGalaxyLandmarkEntities(sol, sgrA, undefined, sol);
    expect(solFocused.map((e) => e.id)).toEqual([
      GALACTIC_CENTRE_TARGET_ID,
      SOL_REFERENCE_TARGET.id,
    ]);
  });
});
