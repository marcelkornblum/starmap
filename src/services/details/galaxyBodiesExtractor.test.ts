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

const FOCUS_ORIGIN_PC: readonly [number, number, number] = [400, 200, 0];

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
      makeRanked({ id: 'Perseus Arm Ridge', name: 'Perseus Arm Ridge', position: [2_400, 200, 0], characteristicRadius: 1_500, classification: 'barycentre', confidence: 'confirmed' }),
      makeRanked({ id: 'radcliffe-wave', name: 'Radcliffe Wave', position: [650, 200, 0], characteristicRadius: 420, kindCode: GalaxyHullKindCode.RadcliffeSpine, confidenceCode: GALAXY_CONFIDENCE_CONFIRMED }),
      makeRanked({ id: 'local-bubble-core', name: 'Local Bubble Core', position: [400, 200, 0], characteristicRadius: 145, kindCode: GalaxyHullKindCode.CavityBubble, confidenceCode: GALAXY_CONFIDENCE_CANDIDATE }),
    ];

    const summary = extractGalaxyBodies({
      rankedItems,
      focusPointPc: FOCUS_ORIGIN_PC,
      apertureRadiusPc: 4_500,
      centerId: 'local-bubble-core',
      centerName: 'Local Bubble Core',
      focusedEntityId: 'local-bubble-core',
      focusedEntityName: 'Local Bubble Core',
      selectedEntityIds: ['radcliffe-wave'],
      hoveredEntityId: 'perseus-arm-ridge',
    });

    expect(summary.scope).toBe('galaxy');
    expect(summary.apertureRadiusPc).toBe(4_500);
    expect(summary.centerCoordinatesPc).toEqual(FOCUS_ORIGIN_PC);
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
      makeRanked({ id: 'carina-arm', name: 'Carina Arm', position: [1_500, 200, 0], classification: 'barycentre', confidence: 'confirmed' }),
      makeRanked({ id: 'orion-cloud', name: 'Orion Cloud', position: [800, 200, 0], kindCode: GalaxyHullKindCode.MolecularCloud, confidenceCode: GALAXY_CONFIDENCE_CANDIDATE }),
    ];

    const summary = extractGalaxyBodies({
      rankedItems, focusPointPc: FOCUS_ORIGIN_PC, apertureRadiusPc: 3_000,
      centerId: 'solar-quadrant', centerName: 'Solar Quadrant',
      focusedEntityId: 'orion-cloud', focusedEntityName: 'Orion Cloud',
    });

    expect(summary.regions.map((region) => region.id)).toEqual(['carina-arm', 'orion-cloud']);
    expect(summary.regions[1]?.tier).toBe('focused');
    expect(summary.regions[1]?.distanceFromFocus).toEqual({ value: 400, unit: 'pc' });
  });

  it('formats distanceFromFocus and characteristicRadius across pc/kpc thresholds', () => {
    const rankedItems = [
      makeRanked({ id: 'boundary-dist-kpc', name: 'Boundary 0.5 kpc', position: [900, 200, 0], characteristicRadius: 1_000, kindCode: GalaxyHullKindCode.HiiRegion, confidenceCode: GALAXY_CONFIDENCE_CONFIRMED }),
      makeRanked({ id: 'sub-threshold-dist', name: 'Sub 0.5 kpc', position: [890, 200, 0], characteristicRadius: 999, kindCode: GalaxyHullKindCode.LocalIsmCloud, confidenceCode: GALAXY_CONFIDENCE_PROJECTED }),
      makeRanked({ id: 'zero-radius', name: 'Zero Radius', position: [1_634, 200, 0], characteristicRadius: 0, classification: 'stellar-system' }),
    ];

    const summary = extractGalaxyBodies({
      rankedItems, focusPointPc: FOCUS_ORIGIN_PC, apertureRadiusPc: 5_000,
      centerId: 'solar-quadrant', centerName: 'Solar Quadrant',
    });

    expect(summary.regions[0]?.distanceFromFocus).toEqual({ value: 0.5, unit: 'kpc' });
    expect(summary.regions[0]?.characteristicRadius).toEqual({ value: 1, unit: 'kpc' });
    expect(summary.regions[1]?.distanceFromFocus).toEqual({ value: 490, unit: 'pc' });
    expect(summary.regions[1]?.characteristicRadius).toEqual({ value: 999, unit: 'pc' });
    expect(summary.regions[2]?.distanceFromFocus).toEqual({ value: 1.23, unit: 'kpc' });
    expect(summary.regions[2]?.characteristicRadius).toBeUndefined();
  });

  it('reads stored classification directly and applies kindCode sublabels strictly for ism', () => {
    const rankedItems = [
      makeRanked({ id: 'mc', name: 'MC', position: [400, 200, 0], classification: 'ism', kindCode: GalaxyHullKindCode.MolecularCloud, confidenceCode: GALAXY_CONFIDENCE_CONFIRMED }),
      makeRanked({ id: 'hii', name: 'HII', position: [400, 200, 0], classification: 'nebula', kindCode: GalaxyHullKindCode.HiiRegion, confidenceCode: GALAXY_CONFIDENCE_CANDIDATE }),
      makeRanked({ id: 'cav', name: 'Cavity', position: [400, 200, 0], classification: 'ism', kindCode: GalaxyHullKindCode.CavityBubble, confidenceCode: GALAXY_CONFIDENCE_PROJECTED }),
      makeRanked({ id: 'snr', name: 'SNR', position: [400, 200, 0], classification: 'supernova-remnant', kindCode: GalaxyHullKindCode.SupernovaRemnant }),
      makeRanked({ id: 'cluster', name: 'Cluster', position: [400, 200, 0], classification: 'stellar-cluster', kindCode: GalaxyHullKindCode.StellarCluster, confidence: 'confirmed' }),
      makeRanked({ id: 'radcliffe', name: 'Radcliffe', position: [400, 200, 0], classification: 'ism', kindCode: GalaxyHullKindCode.RadcliffeSpine, confidence: 'candidate' }),
      makeRanked({ id: 'clic', name: 'CLIC', position: [400, 200, 0], classification: 'ism', kindCode: GalaxyHullKindCode.LocalIsmCloud, confidence: 'projected' }),
      makeRanked({ id: 'untyped', name: 'Untyped', position: [400, 200, 0], kindCode: GalaxyHullKindCode.MolecularCloud }),
      makeRanked({ id: 'star-sys', name: 'Star System', position: [400, 200, 0], classification: 'stellar-system', confidence: 'confirmed' }),
    ];

    const summary = extractGalaxyBodies({
      rankedItems, focusPointPc: FOCUS_ORIGIN_PC, apertureRadiusPc: 2_000,
      centerId: 'solar-quadrant', centerName: 'Solar Quadrant',
    });

    expect(summary.regions.map((r) => [r.reticleType, r.categoryLabel, r.confidence])).toEqual([
      ['ism', 'Molecular Cloud', 'confirmed'],
      ['nebula', 'Nebula', 'candidate'],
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
      rankedItems: [], focusPointPc: [0, 0, 0], apertureRadiusPc: 5_000,
      centerId: 'galactic-centre', centerName: 'Galactic Centre',
    });
    expect(summary.regions).toEqual([]);
  });

  it('uses precalculated landmark classification directly without prefix inference', () => {
    const rankedItems = [
      makeRanked({ id: 'perseus-arm', name: 'Perseus Spiral Arm', position: [-1_430, 1_380, 35], kindCode: GalaxyHullKindCode.StellarCluster, classification: 'barycentre', isLandmark: true, confidence: 'confirmed' }),
      makeRanked({ id: 'galactic-bar', name: 'Galactic Bar', position: [6_200, 0, 0], kindCode: GalaxyHullKindCode.StellarCluster, classification: 'barycentre', isLandmark: true, confidence: 'confirmed' }),
      makeRanked({ id: 'sagittarius-a-star', name: 'Sagittarius A*', position: [8_178, 0, 0], kindCode: GalaxyHullKindCode.StellarCluster, classification: 'black-hole', isLandmark: true, confidence: 'confirmed' }),
      makeRanked({ id: 'hyades', name: 'Hyades', position: [-44, 0, -17], kindCode: GalaxyHullKindCode.StellarCluster, classification: 'stellar-cluster', isLandmark: true, confidence: 'confirmed' }),
      makeRanked({ id: 'cluster-ngc-869', name: 'NGC 869', position: [-1_800, 1_400, -100], kindCode: GalaxyHullKindCode.StellarCluster, classification: 'stellar-cluster', isLandmark: false, confidence: 'confirmed' }),
    ];

    const summary = extractGalaxyBodies({
      rankedItems, focusPointPc: FOCUS_ORIGIN_PC, apertureRadiusPc: 10_000,
      centerId: 'solar-quadrant', centerName: 'Solar Quadrant',
    });

    expect(summary.regions.map((r) => [r.id, r.reticleType, r.categoryLabel])).toEqual([
      ['perseus-arm', 'barycentre', 'Galactic Landmark'],
      ['galactic-bar', 'barycentre', 'Galactic Landmark'],
      ['sagittarius-a-star', 'black-hole', 'Black Hole'],
      ['hyades', 'stellar-cluster', 'Stellar Cluster'],
      ['cluster-ngc-869', 'stellar-cluster', 'Stellar Cluster'],
    ]);
  });
});
