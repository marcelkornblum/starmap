import { describe, expect, it } from 'vitest';
import type { CelestialClassification } from '../../types/spatial';
import { GalaxyHullKindCode } from '../../utils/galaxyTileCodec';
import {
  DEFAULT_ISM_HULL_SUBLABEL,
  isCelestialClassification,
  resolveCelestialClassification,
  resolveClassificationCategoryLabel,
  resolveIsmHullSublabel,
} from './hullKindClassification';

describe('hullKindClassification', () => {
  it('resolves GalaxyHullKindCode values to sublabels only (without reticleType mapping)', () => {
    expect(resolveIsmHullSublabel(GalaxyHullKindCode.MolecularCloud)).toBe('Molecular Cloud');
    expect(resolveIsmHullSublabel(GalaxyHullKindCode.HiiRegion)).toBe('H II Region');
    expect(resolveIsmHullSublabel(GalaxyHullKindCode.CavityBubble)).toBe('Superbubble Cavity');
    expect(resolveIsmHullSublabel(GalaxyHullKindCode.SupernovaRemnant)).toBe('Supernova Remnant');
    expect(resolveIsmHullSublabel(GalaxyHullKindCode.StellarCluster)).toBe('Stellar Cluster');
    expect(resolveIsmHullSublabel(GalaxyHullKindCode.RadcliffeSpine)).toBe('Radcliffe Wave');
    expect(resolveIsmHullSublabel(GalaxyHullKindCode.LocalIsmCloud)).toBe('Local ISM Cloud');
  });

  it('returns undefined for undefined or unrecognised kind codes and exposes ISM default sublabel', () => {
    expect(resolveIsmHullSublabel(undefined)).toBeUndefined();
    expect(resolveIsmHullSublabel(-1)).toBeUndefined();
    expect(resolveIsmHullSublabel(999)).toBeUndefined();
    expect(DEFAULT_ISM_HULL_SUBLABEL).toBe('Interstellar Medium');
  });

  it('uses kindCode sublabel only when reticleType is ism and honours landmark labels', () => {
    expect(resolveClassificationCategoryLabel('ism', GalaxyHullKindCode.CavityBubble)).toBe('Superbubble Cavity');
    expect(resolveClassificationCategoryLabel('ism', GalaxyHullKindCode.MolecularCloud)).toBe('Molecular Cloud');
    expect(resolveClassificationCategoryLabel('ism', undefined)).toBe('Interstellar Medium');
    expect(resolveClassificationCategoryLabel('nebula', GalaxyHullKindCode.MolecularCloud)).toBe('Nebula');
    expect(resolveClassificationCategoryLabel('black-hole', GalaxyHullKindCode.StellarCluster, true)).toBe('Black Hole');
    expect(resolveClassificationCategoryLabel('barycentre', GalaxyHullKindCode.StellarCluster, true)).toBe('Galactic Landmark');
    expect(resolveClassificationCategoryLabel('barycentre')).toBe('Spiral Arm / Landmark');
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
