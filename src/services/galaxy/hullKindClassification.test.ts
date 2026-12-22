import { describe, expect, it } from 'vitest';
import type { CelestialClassification } from '../../types/spatial';
import { GalaxyHullKindCode } from '../../utils/galaxyTileCodec';
import {
  DEFAULT_ISM_HULL_CLASSIFICATION,
  isCelestialClassification,
  resolveCelestialClassification,
  resolveHullKindClassification,
} from './hullKindClassification';

describe('hullKindClassification', () => {
  it('resolves all GalaxyHullKindCode values to canonical reticle classifications and category labels', () => {
    expect(resolveHullKindClassification(GalaxyHullKindCode.MolecularCloud)).toEqual({
      reticleType: 'nebula',
      categoryLabel: 'Molecular Cloud',
    });
    expect(resolveHullKindClassification(GalaxyHullKindCode.HiiRegion)).toEqual({
      reticleType: 'nebula',
      categoryLabel: 'H II Region',
    });
    expect(resolveHullKindClassification(GalaxyHullKindCode.CavityBubble)).toEqual({
      reticleType: 'ism',
      categoryLabel: 'Superbubble Cavity',
    });
    expect(resolveHullKindClassification(GalaxyHullKindCode.SupernovaRemnant)).toEqual({
      reticleType: 'supernova-remnant',
      categoryLabel: 'Supernova Remnant',
    });
    expect(resolveHullKindClassification(GalaxyHullKindCode.StellarCluster)).toEqual({
      reticleType: 'stellar-cluster',
      categoryLabel: 'Stellar Cluster',
    });
    expect(resolveHullKindClassification(GalaxyHullKindCode.RadcliffeSpine)).toEqual({
      reticleType: 'ism',
      categoryLabel: 'Radcliffe Wave',
    });
    expect(resolveHullKindClassification(GalaxyHullKindCode.LocalIsmCloud)).toEqual({
      reticleType: 'ism',
      categoryLabel: 'Local ISM Cloud',
    });
  });

  it('returns undefined for undefined or unrecognised kind codes and exposes ISM default fallback', () => {
    expect(resolveHullKindClassification(undefined)).toBeUndefined();
    expect(resolveHullKindClassification(-1)).toBeUndefined();
    expect(resolveHullKindClassification(999)).toBeUndefined();
    expect(DEFAULT_ISM_HULL_CLASSIFICATION).toEqual({
      reticleType: 'ism',
      categoryLabel: 'Interstellar Medium',
    });
  });

  it('validates CelestialClassification literals including ism, nebula, and supernova-remnant', () => {
    const valid: readonly CelestialClassification[] = [
      'star',
      'white-dwarf',
      'brown-dwarf',
      'neutron-star',
      'pulsar',
      'black-hole',
      'stellar-system',
      'hazard',
      'barycentre',
      'stellar-cluster',
      'construct',
      'ism',
      'nebula',
      'supernova-remnant',
      'terrestrial',
      'super-earth',
      'ice-giant',
      'gas-giant',
    ];

    for (const cls of valid) {
      expect(isCelestialClassification(cls)).toBe(true);
    }

    expect(isCelestialClassification('')).toBe(false);
    expect(isCelestialClassification('unknown-type')).toBe(false);
    expect(isCelestialClassification(null)).toBe(false);
    expect(isCelestialClassification(undefined)).toBe(false);
    expect(isCelestialClassification(42)).toBe(false);
  });

  it('resolves valid candidate classifications and falls back otherwise', () => {
    expect(resolveCelestialClassification('nebula', 'ism')).toBe('nebula');
    expect(resolveCelestialClassification('supernova-remnant', 'ism')).toBe('supernova-remnant');
    expect(resolveCelestialClassification('ism', 'stellar-cluster')).toBe('ism');
    expect(resolveCelestialClassification('not-valid', 'stellar-system')).toBe('stellar-system');
    expect(resolveCelestialClassification(undefined, 'barycentre')).toBe('barycentre');
    expect(resolveCelestialClassification(123, 'ism')).toBe('ism');
  });
});
