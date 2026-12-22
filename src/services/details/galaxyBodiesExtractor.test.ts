import { describe, expect, it } from 'vitest';
import { GalaxyHullKindCode } from '../../utils/galaxyTileCodec';
import {
  GALAXY_CONFIDENCE_CANDIDATE,
  GALAXY_CONFIDENCE_CONFIRMED,
  GALAXY_CONFIDENCE_PROJECTED,
} from '../../config/galacticConstants';
import type { RankedApertureItem } from '../aperture/apertureTypes';
import type { DataConfidence } from '../../types/astro';
import type { CelestialClassification } from '../../types/spatial';
import { extractGalaxyBodies } from './galaxyBodiesExtractor';

const FOCUS_ORIGIN_KPC: readonly [number, number, number] = [0.4, 0.2, 0.0];

function makeRanked(params: {
  id: string;
  name: string;
  position: readonly [number, number, number];
  characteristicRadius?: number;
  kindCode?: number;
  classification?: CelestialClassification;
  confidence?: DataConfidence;
  confidenceCode?: number;
  isLandmark?: boolean;
}): RankedApertureItem {
  const r = params.characteristicRadius ?? 0;
  const [x, y, z] = params.position;
  return {
    item: {
      id: params.id,
      name: params.name,
      sourceKind: 'structure',
      position: params.position,
      characteristicRadius: r,
      aabb: [x - r, y - r, z - r, x + r, y + r, z + r],
      geometry: r > 0 ? { kind: 'sphere', radius: r } : { kind: 'point' },
      isLandmark: params.isLandmark ?? false,
      confidenceCode: params.confidenceCode ?? 0,
      ...(params.kindCode !== undefined ? { kindCode: params.kindCode } : {}),
      ...(params.classification ? { classification: params.classification } : {}),
      ...(params.confidence ? { confidence: params.confidence } : {}),
    },
    distanceSq: 0,
    centerDistanceSq: 0,
    distanceToFocus: 0,
    anchorPosition: params.position,
    isAnchorClamped: false,
    score: 1,
  };
}

describe('galaxyBodiesExtractor', () => {
  it('preserves ranked angular-prominence order and promotes focused origin at distance zero first', () => {
    const rankedItems = [
      makeRanked({ id: 'Perseus Arm Ridge', name: 'Perseus Arm Ridge', position: [2.4, 0.2, 0.0], characteristicRadius: 1.5, classification: 'barycentre', confidence: 'confirmed' }),
      makeRanked({ id: 'radcliffe-wave', name: 'Radcliffe Wave', position: [0.65, 0.2, 0.0], characteristicRadius: 0.42, kindCode: GalaxyHullKindCode.RadcliffeSpine, confidenceCode: GALAXY_CONFIDENCE_CONFIRMED }),
      makeRanked({ id: 'local-bubble-core', name: 'Local Bubble Core', position: [0.4, 0.2, 0.0], characteristicRadius: 0.145, kindCode: GalaxyHullKindCode.CavityBubble, confidenceCode: GALAXY_CONFIDENCE_CANDIDATE }),
    ];

    const summary = extractGalaxyBodies({
      rankedItems,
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
    expect(summary.regions.map((region) => region.id)).toEqual([
      'local-bubble-core',
      'Perseus Arm Ridge',
      'radcliffe-wave',
    ]);
    expect(summary.regions[0]).toMatchObject({
      id: 'local-bubble-core', tier: 'focused', isFocusedOrigin: true,
      distanceFromFocus: { value: 0, unit: 'kpc' }, characteristicRadius: { value: 145, unit: 'pc' },
      href: '/galaxy?focus=local-bubble-core',
    });
    expect(summary.regions[1]).toMatchObject({
      id: 'Perseus Arm Ridge', tier: 'active',
      distanceFromFocus: { value: 2, unit: 'kpc' }, characteristicRadius: { value: 1.5, unit: 'kpc' },
    });
    expect(summary.regions[2]).toMatchObject({
      id: 'radcliffe-wave', tier: 'selected',
      distanceFromFocus: { value: 250, unit: 'pc' }, characteristicRadius: { value: 420, unit: 'pc' },
    });
  });

  it('keeps ranked prominence order when focusedEntityId has non-zero distance', () => {
    const rankedItems = [
      makeRanked({ id: 'carina-arm', name: 'Carina Arm', position: [1.5, 0.2, 0.0], classification: 'barycentre', confidence: 'confirmed' }),
      makeRanked({ id: 'orion-cloud', name: 'Orion Cloud', position: [0.8, 0.2, 0.0], kindCode: GalaxyHullKindCode.MolecularCloud, confidenceCode: GALAXY_CONFIDENCE_CANDIDATE }),
    ];

    const summary = extractGalaxyBodies({
      rankedItems, focusPointKpc: FOCUS_ORIGIN_KPC, apertureRadiusKpc: 3.0,
      centerId: 'solar-quadrant', centerName: 'Solar Quadrant',
      focusedEntityId: 'orion-cloud', focusedEntityName: 'Orion Cloud',
    });

    expect(summary.regions.map((region) => region.id)).toEqual(['carina-arm', 'orion-cloud']);
    expect(summary.regions[1]?.tier).toBe('focused');
    expect(summary.regions[1]?.distanceFromFocus).toEqual({ value: 400, unit: 'pc' });
  });

  it('formats distanceFromFocus and characteristicRadius across pc/kpc thresholds', () => {
    const rankedItems = [
      makeRanked({ id: 'boundary-dist-kpc', name: 'Boundary 0.5 kpc', position: [0.9, 0.2, 0.0], characteristicRadius: 1.0, kindCode: GalaxyHullKindCode.HiiRegion, confidenceCode: GALAXY_CONFIDENCE_CONFIRMED }),
      makeRanked({ id: 'sub-threshold-dist', name: 'Sub 0.5 kpc', position: [0.89, 0.2, 0.0], characteristicRadius: 0.999, kindCode: GalaxyHullKindCode.LocalIsmCloud, confidenceCode: GALAXY_CONFIDENCE_PROJECTED }),
      makeRanked({ id: 'zero-radius', name: 'Zero Radius', position: [1.634, 0.2, 0.0], characteristicRadius: 0, classification: 'stellar-system' }),
    ];

    const summary = extractGalaxyBodies({
      rankedItems, focusPointKpc: FOCUS_ORIGIN_KPC, apertureRadiusKpc: 5.0,
      centerId: 'solar-quadrant', centerName: 'Solar Quadrant',
    });

    expect(summary.regions[0]?.distanceFromFocus).toEqual({ value: 0.5, unit: 'kpc' });
    expect(summary.regions[0]?.characteristicRadius).toEqual({ value: 1, unit: 'kpc' });
    expect(summary.regions[1]?.distanceFromFocus).toEqual({ value: 490, unit: 'pc' });
    expect(summary.regions[1]?.characteristicRadius).toEqual({ value: 999, unit: 'pc' });
    expect(summary.regions[2]?.distanceFromFocus).toEqual({ value: 1.23, unit: 'kpc' });
    expect(summary.regions[2]?.characteristicRadius).toBeUndefined();
  });

  it('maps all GalaxyHullKindCode values, classifications, and confidence codes deterministically', () => {
    const rankedItems = [
      makeRanked({ id: 'mc', name: 'MC', position: [0.4, 0.2, 0.0], kindCode: GalaxyHullKindCode.MolecularCloud, confidenceCode: GALAXY_CONFIDENCE_CONFIRMED }),
      makeRanked({ id: 'hii', name: 'HII', position: [0.4, 0.2, 0.0], kindCode: GalaxyHullKindCode.HiiRegion, confidenceCode: GALAXY_CONFIDENCE_CANDIDATE }),
      makeRanked({ id: 'cav', name: 'Cavity', position: [0.4, 0.2, 0.0], kindCode: GalaxyHullKindCode.CavityBubble, confidenceCode: GALAXY_CONFIDENCE_PROJECTED }),
      makeRanked({ id: 'snr', name: 'SNR', position: [0.4, 0.2, 0.0], kindCode: GalaxyHullKindCode.SupernovaRemnant }),
      makeRanked({ id: 'cluster', name: 'Cluster', position: [0.4, 0.2, 0.0], kindCode: GalaxyHullKindCode.StellarCluster, confidence: 'confirmed' }),
      makeRanked({ id: 'radcliffe', name: 'Radcliffe', position: [0.4, 0.2, 0.0], kindCode: GalaxyHullKindCode.RadcliffeSpine, confidence: 'candidate' }),
      makeRanked({ id: 'clic', name: 'CLIC', position: [0.4, 0.2, 0.0], kindCode: GalaxyHullKindCode.LocalIsmCloud, confidence: 'projected' }),
      makeRanked({ id: 'landmark', name: 'Landmark', position: [0.4, 0.2, 0.0] }),
      makeRanked({ id: 'star-sys', name: 'Star System', position: [0.4, 0.2, 0.0], classification: 'stellar-system', confidence: 'confirmed' }),
    ];

    const summary = extractGalaxyBodies({
      rankedItems, focusPointKpc: FOCUS_ORIGIN_KPC, apertureRadiusKpc: 2.0,
      centerId: 'solar-quadrant', centerName: 'Solar Quadrant',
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
      rankedItems: [], focusPointKpc: [0, 0, 0], apertureRadiusKpc: 5,
      centerId: 'galactic-centre', centerName: 'Galactic Centre',
    });
    expect(summary.regions).toEqual([]);
  });

  it('resolves canonical orientation landmarks to Galactic Landmark instead of Stellar Cluster', () => {
    const rankedItems = [
      makeRanked({ id: 'perseus-arm', name: 'Perseus Spiral Arm', position: [-1.43, 1.38, 0.035], kindCode: GalaxyHullKindCode.StellarCluster, classification: 'barycentre', isLandmark: true, confidence: 'confirmed' }),
      makeRanked({ id: 'galactic-bar', name: 'Galactic Bar', position: [6.2, 0.0, 0.0], kindCode: GalaxyHullKindCode.StellarCluster, isLandmark: true, confidence: 'confirmed' }),
      makeRanked({ id: 'sagittarius-a-star', name: 'Sagittarius A*', position: [8.178, 0.0, 0.0], kindCode: GalaxyHullKindCode.StellarCluster, classification: 'black-hole', isLandmark: true, confidence: 'confirmed' }),
      makeRanked({ id: 'hyades', name: 'Hyades', position: [-0.044, 0.0, -0.017], kindCode: GalaxyHullKindCode.StellarCluster, classification: 'stellar-cluster', isLandmark: true, confidence: 'confirmed' }),
      makeRanked({ id: 'cluster-ngc-869', name: 'NGC 869', position: [-1.8, 1.4, -0.1], kindCode: GalaxyHullKindCode.StellarCluster, isLandmark: true, confidence: 'confirmed' }),
    ];

    const summary = extractGalaxyBodies({
      rankedItems, focusPointKpc: FOCUS_ORIGIN_KPC, apertureRadiusKpc: 10,
      centerId: 'solar-quadrant', centerName: 'Solar Quadrant',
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
