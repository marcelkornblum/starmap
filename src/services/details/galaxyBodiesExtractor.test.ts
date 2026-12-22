import { describe, expect, it } from 'vitest';
import { GalaxyHullKindCode } from '../../utils/galaxyTileCodec';
import {
  GALAXY_CONFIDENCE_CANDIDATE,
  GALAXY_CONFIDENCE_CONFIRMED,
  GALAXY_CONFIDENCE_PROJECTED,
} from '../../config/galacticConstants';
import {
  extractGalaxyBodies,
  type GalaxyApertureBodyCandidate,
} from './galaxyBodiesExtractor';

const FOCUS_ORIGIN_KPC: readonly [number, number, number] = [0.4, 0.2, 0.0];

describe('galaxyBodiesExtractor', () => {
  it('preserves ranked angular-prominence order and promotes focused origin at distance zero first', () => {
    const candidates: readonly GalaxyApertureBodyCandidate[] = [
      {
        id: 'Perseus Arm Ridge',
        name: 'Perseus Arm Ridge',
        positionKpc: [2.4, 0.2, 0.0],
        characteristicRadiusKpc: 1.5,
        classification: 'barycentre',
        confidence: 'confirmed',
      },
      {
        id: 'radcliffe-wave',
        name: 'Radcliffe Wave',
        positionKpc: [0.65, 0.2, 0.0],
        characteristicRadiusKpc: 0.42,
        kindCode: GalaxyHullKindCode.RadcliffeSpine,
        confidenceCode: GALAXY_CONFIDENCE_CONFIRMED,
      },
      {
        id: 'local-bubble-core',
        name: 'Local Bubble Core',
        positionKpc: [0.4, 0.2, 0.0],
        characteristicRadiusKpc: 0.145,
        kindCode: GalaxyHullKindCode.CavityBubble,
        confidenceCode: GALAXY_CONFIDENCE_CANDIDATE,
      },
    ];

    const summary = extractGalaxyBodies({
      candidates,
      focusPointKpc: FOCUS_ORIGIN_KPC,
      apertureRadiusKpc: 4.5,
      centerId: 'local-bubble-core',
      centerName: 'Local Bubble Core',
      focusedEntityId: 'local-bubble-core',
      focusedEntityName: 'Local Bubble Core',
      selectedEntityIds: ['radcliffe-wave'],
      hoveredEntityId: 'perseus-arm-ridge',
    });

    expect(summary.scope).toBe('galaxy');
    expect(summary.centerId).toBe('local-bubble-core');
    expect(summary.centerName).toBe('Local Bubble Core');
    expect(summary.centerCoordinatesKpc).toEqual(FOCUS_ORIGIN_KPC);
    expect(summary.apertureRadiusKpc).toBe(4.5);
    expect(summary.focusedEntityId).toBe('local-bubble-core');
    expect(summary.focusedEntityName).toBe('Local Bubble Core');
    expect(summary.selectedEntityIds).toEqual(['radcliffe-wave']);
    expect(summary.hoveredEntityId).toBe('perseus-arm-ridge');

    expect(summary.regions.map((region) => region.id)).toEqual([
      'local-bubble-core',
      'Perseus Arm Ridge',
      'radcliffe-wave',
    ]);

    expect(summary.regions[0]).toMatchObject({
      id: 'local-bubble-core',
      tier: 'focused',
      isFocusedOrigin: true,
      distanceFromFocus: { value: 0, unit: 'kpc' },
      characteristicRadius: { value: 145, unit: 'pc' },
      href: '/galaxy?focus=local-bubble-core',
    });

    expect(summary.regions[1]).toMatchObject({
      id: 'Perseus Arm Ridge',
      tier: 'active',
      distanceFromFocus: { value: 2, unit: 'kpc' },
      characteristicRadius: { value: 1.5, unit: 'kpc' },
      href: '/galaxy?focus=perseus-arm-ridge',
    });
    expect(summary.regions[1]?.isFocusedOrigin).toBeUndefined();

    expect(summary.regions[2]).toMatchObject({
      id: 'radcliffe-wave',
      tier: 'selected',
      distanceFromFocus: { value: 250, unit: 'pc' },
      characteristicRadius: { value: 420, unit: 'pc' },
      href: '/galaxy?focus=radcliffe-wave',
    });
  });

  it('keeps ranked prominence order when focusedEntityId has non-zero distance', () => {
    const candidates: readonly GalaxyApertureBodyCandidate[] = [
      {
        id: 'carina-arm',
        name: 'Carina Arm',
        positionKpc: [1.5, 0.2, 0.0],
        classification: 'barycentre',
        confidence: 'confirmed',
      },
      {
        id: 'orion-cloud',
        name: 'Orion Cloud',
        positionKpc: [0.8, 0.2, 0.0],
        kindCode: GalaxyHullKindCode.MolecularCloud,
        confidenceCode: GALAXY_CONFIDENCE_CANDIDATE,
      },
    ];

    const summary = extractGalaxyBodies({
      candidates,
      focusPointKpc: FOCUS_ORIGIN_KPC,
      apertureRadiusKpc: 3.0,
      centerId: 'solar-quadrant',
      centerName: 'Solar Quadrant',
      focusedEntityId: 'orion-cloud',
      focusedEntityName: 'Orion Cloud',
    });

    expect(summary.regions.map((region) => region.id)).toEqual([
      'carina-arm',
      'orion-cloud',
    ]);
    expect(summary.regions[1]?.tier).toBe('focused');
    expect(summary.regions[1]?.isFocusedOrigin).toBeUndefined();
    expect(summary.regions[1]?.distanceFromFocus).toEqual({ value: 400, unit: 'pc' });
  });

  it('formats distanceFromFocus and characteristicRadius across pc/kpc thresholds', () => {
    const candidates: readonly GalaxyApertureBodyCandidate[] = [
      {
        id: 'boundary-dist-kpc',
        name: 'Boundary 0.5 kpc',
        positionKpc: [0.9, 0.2, 0.0],
        characteristicRadiusKpc: 1.0,
        kindCode: GalaxyHullKindCode.HiiRegion,
        confidenceCode: GALAXY_CONFIDENCE_CONFIRMED,
      },
      {
        id: 'sub-threshold-dist',
        name: 'Sub 0.5 kpc',
        positionKpc: [0.89, 0.2, 0.0],
        characteristicRadiusKpc: 0.999,
        kindCode: GalaxyHullKindCode.LocalIsmCloud,
        confidenceCode: GALAXY_CONFIDENCE_PROJECTED,
      },
      {
        id: 'zero-radius',
        name: 'Zero Radius',
        positionKpc: [1.634, 0.2, 0.0],
        characteristicRadiusKpc: 0,
        classification: 'stellar-system',
      },
    ];

    const summary = extractGalaxyBodies({
      candidates,
      focusPointKpc: FOCUS_ORIGIN_KPC,
      apertureRadiusKpc: 5.0,
      centerId: 'solar-quadrant',
      centerName: 'Solar Quadrant',
    });

    expect(summary.regions[0]?.distanceFromFocus).toEqual({ value: 0.5, unit: 'kpc' });
    expect(summary.regions[0]?.characteristicRadius).toEqual({ value: 1, unit: 'kpc' });

    expect(summary.regions[1]?.distanceFromFocus).toEqual({ value: 490, unit: 'pc' });
    expect(summary.regions[1]?.characteristicRadius).toEqual({ value: 999, unit: 'pc' });

    expect(summary.regions[2]?.distanceFromFocus).toEqual({ value: 1.23, unit: 'kpc' });
    expect(summary.regions[2]?.characteristicRadius).toBeUndefined();
  });

  it('maps all GalaxyHullKindCode values, classifications, and confidence codes deterministically', () => {
    const candidates: readonly GalaxyApertureBodyCandidate[] = [
      {
        id: 'mc',
        name: 'MC',
        positionKpc: [0.4, 0.2, 0.0],
        kindCode: GalaxyHullKindCode.MolecularCloud,
        confidenceCode: GALAXY_CONFIDENCE_CONFIRMED,
      },
      {
        id: 'hii',
        name: 'HII',
        positionKpc: [0.4, 0.2, 0.0],
        kindCode: GalaxyHullKindCode.HiiRegion,
        confidenceCode: GALAXY_CONFIDENCE_CANDIDATE,
      },
      {
        id: 'cav',
        name: 'Cavity',
        positionKpc: [0.4, 0.2, 0.0],
        kindCode: GalaxyHullKindCode.CavityBubble,
        confidenceCode: GALAXY_CONFIDENCE_PROJECTED,
      },
      {
        id: 'snr',
        name: 'SNR',
        positionKpc: [0.4, 0.2, 0.0],
        kindCode: GalaxyHullKindCode.SupernovaRemnant,
      },
      {
        id: 'cluster',
        name: 'Cluster',
        positionKpc: [0.4, 0.2, 0.0],
        kindCode: GalaxyHullKindCode.StellarCluster,
        confidence: 'confirmed',
      },
      {
        id: 'radcliffe',
        name: 'Radcliffe',
        positionKpc: [0.4, 0.2, 0.0],
        kindCode: GalaxyHullKindCode.RadcliffeSpine,
        confidence: 'candidate',
      },
      {
        id: 'clic',
        name: 'CLIC',
        positionKpc: [0.4, 0.2, 0.0],
        kindCode: GalaxyHullKindCode.LocalIsmCloud,
        confidence: 'projected',
      },
      {
        id: 'landmark',
        name: 'Landmark',
        positionKpc: [0.4, 0.2, 0.0],
      },
      {
        id: 'star-sys',
        name: 'Star System',
        positionKpc: [0.4, 0.2, 0.0],
        classification: 'stellar-system',
        confidence: 'confirmed',
      },
    ];

    const summary = extractGalaxyBodies({
      candidates,
      focusPointKpc: FOCUS_ORIGIN_KPC,
      apertureRadiusKpc: 2.0,
      centerId: 'solar-quadrant',
      centerName: 'Solar Quadrant',
    });

    expect(summary.regions.map((r) => [r.reticleType, r.categoryLabel, r.confidence])).toEqual([
      ['nebula', 'Molecular Cloud', 'confirmed'],
      ['nebula', 'H II Region', 'candidate'],
      ['ism', 'Superbubble Cavity', 'projected'],
      ['supernova-remnant', 'Supernova Remnant', 'unverified'],
      ['stellar-cluster', 'Stellar Cluster', 'confirmed'],
      ['ism', 'Radcliffe Wave', 'candidate'],
      ['ism', 'Local ISM Cloud', 'projected'],
      ['barycentre', 'Spiral Arm / Landmark', 'unverified'],
      ['stellar-system', 'Star System', 'confirmed'],
    ]);
  });

  it('handles empty candidate lists cleanly', () => {
    const summary = extractGalaxyBodies({
      candidates: [],
      focusPointKpc: [0, 0, 0],
      apertureRadiusKpc: 5,
      centerId: 'galactic-centre',
      centerName: 'Galactic Centre',
    });

    expect(summary.regions).toEqual([]);
    expect(summary.hoveredEntityId).toBeNull();
    expect(summary.focusedEntityId).toBeUndefined();
    expect(summary.selectedEntityIds).toBeUndefined();
  });

  it('resolves canonical orientation landmarks to Galactic Landmark instead of Stellar Cluster', () => {
    const candidates: readonly GalaxyApertureBodyCandidate[] = [
      {
        id: 'perseus-arm',
        name: 'Perseus Spiral Arm',
        positionKpc: [-1.43, 1.38, 0.035],
        kindCode: GalaxyHullKindCode.StellarCluster,
        classification: 'barycentre',
        isLandmark: true,
        confidence: 'confirmed',
      },
      {
        id: 'galactic-bar',
        name: 'Galactic Bar',
        positionKpc: [6.2, 0.0, 0.0],
        kindCode: GalaxyHullKindCode.StellarCluster,
        isLandmark: true,
        confidence: 'confirmed',
      },
      {
        id: 'sagittarius-a-star',
        name: 'Sagittarius A*',
        positionKpc: [8.178, 0.0, 0.0],
        kindCode: GalaxyHullKindCode.StellarCluster,
        classification: 'black-hole',
        isLandmark: true,
        confidence: 'confirmed',
      },
      {
        id: 'hyades',
        name: 'Hyades',
        positionKpc: [-0.044, 0.0, -0.017],
        kindCode: GalaxyHullKindCode.StellarCluster,
        classification: 'stellar-cluster',
        isLandmark: true,
        confidence: 'confirmed',
      },
      {
        id: 'cluster-ngc-869',
        name: 'NGC 869',
        positionKpc: [-1.8, 1.4, -0.1],
        kindCode: GalaxyHullKindCode.StellarCluster,
        isLandmark: true,
        confidence: 'confirmed',
      },
    ];

    const summary = extractGalaxyBodies({
      candidates,
      focusPointKpc: FOCUS_ORIGIN_KPC,
      apertureRadiusKpc: 10,
      centerId: 'solar-quadrant',
      centerName: 'Solar Quadrant',
    });

    expect(summary.regions.map((r) => [r.id, r.reticleType, r.categoryLabel])).toEqual([
      ['perseus-arm', 'barycentre', 'Galactic Landmark'],
      ['galactic-bar', 'barycentre', 'Galactic Landmark'],
      ['sagittarius-a-star', 'black-hole', 'Galactic Landmark'],
      ['hyades', 'stellar-cluster', 'Stellar Cluster'],
      ['cluster-ngc-869', 'stellar-cluster', 'Stellar Cluster'],
    ]);
  });
});
