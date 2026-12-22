import { describe, expect, it } from 'vitest';
import {
  GALAXY_CONFIDENCE_CANDIDATE,
  GALAXY_CONFIDENCE_CONFIRMED,
  GALAXY_CONFIDENCE_PROJECTED,
} from '../../config/galacticConstants';
import type { CompactSearchEntry } from '../../utils/compactDataTypes';
import { GalaxyHullKindCode } from '../../utils/galaxyTileCodec';
import type { RankedApertureItem } from '../aperture/apertureTypes';
import { extractNeighbourhoodBodies } from './neighbourhoodBodiesExtractor';

const SAMPLE_NEIGHBOURHOOD_CORPUS: readonly CompactSearchEntry[] = [
  { i: 'sol', n: 'Sol', p: [0, 0, 0], m: [-26.74, 'G2V', 8, 1], h: 1, c: 'stars' },
  { i: 'alpha-centauri', n: 'Alpha Centauri', p: [0.95, -0.93, -0.02], m: [-0.27, 'G2V', 1, 1], c: 'stars' },
  { i: 'barnard-star', n: "Barnard's Star", p: [1.52, 0.92, 0.45], m: [9.54, 'M4V', 0], c: 'stars' },
  { i: 'tau-ceti', n: 'Tau Ceti', p: [-1.03, 0.13, -3.5], m: [3.5, 'G8V', 4, 1], c: 'stars' },
  { i: 'tau-ceti-e', k: 2, n: 'Tau Ceti e', s: 'tau-ceti', p: [-1.03, 0.13, -3.5], z: 1 },
];

function makeStarRanked(id: string, name: string, position: readonly [number, number, number]): RankedApertureItem {
  return {
    item: {
      id, name, sourceKind: 'star', position, characteristicRadius: 0,
      aabb: [position[0], position[1], position[2], position[0], position[1], position[2]],
      geometry: { kind: 'point' }, isLandmark: false, confidenceCode: GALAXY_CONFIDENCE_CONFIRMED,
    },
    distanceSq: 0, centerDistanceSq: 0, distanceToFocus: 0,
    anchorPosition: position, isAnchorClamped: false, score: 1,
  };
}

function makeIsmRanked(
  id: string, name: string, position: readonly [number, number, number],
  characteristicRadius = 0, kindCode?: number, confidenceCode = 0,
  classification?: RankedApertureItem['item']['classification'],
): RankedApertureItem {
  return {
    item: {
      id, name, sourceKind: 'ism', position, characteristicRadius,
      aabb: [position[0] - characteristicRadius, position[1] - characteristicRadius, position[2] - characteristicRadius, position[0] + characteristicRadius, position[1] + characteristicRadius, position[2] + characteristicRadius],
      geometry: characteristicRadius > 0 ? { kind: 'sphere', radius: characteristicRadius } : { kind: 'point' },
      isLandmark: false, confidenceCode,
      ...(kindCode !== undefined ? { kindCode } : {}),
      ...(classification ? { classification } : {}),
    },
    distanceSq: 0, centerDistanceSq: 0, distanceToFocus: 0,
    anchorPosition: position, isAnchorClamped: false, score: 1,
  };
}

const DEFAULT_STAR_ITEMS: readonly RankedApertureItem[] = [
  makeStarRanked('sol', 'Sol', [0, 0, 0]),
  makeStarRanked('alpha-centauri', 'Alpha Centauri', [0.95, -0.93, -0.02]),
  makeStarRanked('barnard-star', "Barnard's Star", [1.52, 0.92, 0.45]),
  makeStarRanked('tau-ceti', 'Tau Ceti', [-1.03, 0.13, -3.5]),
];

describe('neighbourhoodBodiesExtractor', () => {
  it('projects rankedItems directly into systems sorted by distance from focus', () => {
    const summary = extractNeighbourhoodBodies({
      corpus: SAMPLE_NEIGHBOURHOOD_CORPUS,
      rankedItems: DEFAULT_STAR_ITEMS,
      focusedEntity: { id: 'sol', name: 'Sol', position: [0, 0, 0], classification: 'stellar-system' },
    });

    expect(summary.scope).toBe('neighbourhood');
    expect(summary.focusedSystemId).toBe('sol');
    expect(summary.systems.map((s) => s.id)).toEqual(['sol', 'alpha-centauri', 'barnard-star', 'tau-ceti']);
    expect(summary.systems[0]?.distanceFromFocusPc).toBe(0);
    expect(summary.systems[1]?.distanceFromFocusPc).toBe(1.33);
    expect(summary.systems[1]?.distanceFromFocusLy).toBe(4.3);
    expect(summary.systems[1]?.distanceGuideHref).toBe('/guide/metrics/distance?focus=alpha-centauri');
    expect(summary.systems[2]?.distanceFromFocusPc).toBe(1.83);
    expect(summary.systems[3]?.distanceFromFocusPc).toBe(3.65);
  });

  it('promotes selected ranked systems and maps parent system slug when a child planet is focused', () => {
    const summary = extractNeighbourhoodBodies({
      corpus: SAMPLE_NEIGHBOURHOOD_CORPUS,
      rankedItems: DEFAULT_STAR_ITEMS,
      focusedEntity: { id: 'tau-ceti-e', name: 'Tau Ceti e', position: [-1.03, 0.13, -3.5], classification: 'terrestrial' },
      selectedEntities: [{ id: 'alpha-centauri', name: 'Alpha Centauri', position: [0.95, -0.93, -0.02], classification: 'stellar-system' }],
    });

    expect(summary.focusedSystemId).toBe('tau-ceti');
    expect(summary.systems.find((s) => s.id === 'tau-ceti')?.tier).toBe('focused');
    expect(summary.systems.find((s) => s.id === 'alpha-centauri')?.tier).toBe('selected');
  });

  it('omits focus distances when no system is focused and strips layer:* select tokens from href', () => {
    const summary = extractNeighbourhoodBodies({
      corpus: SAMPLE_NEIGHBOURHOOD_CORPUS,
      rankedItems: DEFAULT_STAR_ITEMS,
      currentSearch: '?select=layer:halo&center=sol&dist=20',
    });

    expect(summary.focusedSystemId).toBeUndefined();
    for (const sys of summary.systems) {
      expect(sys.distanceFromFocusPc).toBeUndefined();
    }
    expect(summary.systems.find((s) => s.id === 'alpha-centauri')?.href).toBe('/neighbourhood?focus=alpha-centauri&center=sol&dist=20');
  });

  it('splits ISM rankedItems into ismRegions with mapped classification, confidence, and deduplication against star IDs', () => {
    const rankedItems = [
      ...DEFAULT_STAR_ITEMS,
      makeIsmRanked('sol', 'Duplicate Sol', [0, 0, 0], 0, GalaxyHullKindCode.LocalIsmCloud),
      makeIsmRanked('coalsack-nebula', 'Coalsack Nebula', [180.4, 0, 0], 12.4, GalaxyHullKindCode.MolecularCloud, GALAXY_CONFIDENCE_CANDIDATE, 'ism'),
      makeIsmRanked('gum-nebula', 'Gum Nebula', [0, 4.34, 0], 3.76, GalaxyHullKindCode.HiiRegion, GALAXY_CONFIDENCE_PROJECTED, 'nebula'),
      makeIsmRanked('vela-snr', 'Vela Supernova Remnant', [0, 0, 250], 0, GalaxyHullKindCode.SupernovaRemnant, GALAXY_CONFIDENCE_CONFIRMED, 'supernova-remnant'),
      makeIsmRanked('radcliffe-wave', 'Radcliffe Wave', [0, 300, 0], 0, GalaxyHullKindCode.RadcliffeSpine, 0, 'ism'),
    ];

    const summary = extractNeighbourhoodBodies({
      corpus: SAMPLE_NEIGHBOURHOOD_CORPUS,
      rankedItems,
      focusedEntity: { id: 'sol', name: 'Sol', position: [0, 0, 0], classification: 'stellar-system' },
      selectedEntities: [{ id: 'gum-nebula', name: 'Gum Nebula', position: [0, 4.34, 0] }],
    });

    expect(summary.ismRegions?.map((r) => r.id)).toEqual(['coalsack-nebula', 'gum-nebula', 'vela-snr', 'radcliffe-wave']);
    expect(summary.ismRegions?.[0]).toMatchObject({
      reticleType: 'ism', categoryLabel: 'Molecular Cloud', confidence: 'candidate',
      distanceFromFocus: { value: 180, unit: 'pc' }, characteristicRadius: { value: 12, unit: 'pc' },
    });
    expect(summary.ismRegions?.[1]).toMatchObject({
      tier: 'selected', reticleType: 'nebula', categoryLabel: 'Nebula', confidence: 'projected',
      distanceFromFocus: { value: 4.3, unit: 'pc' }, characteristicRadius: { value: 3.8, unit: 'pc' },
    });
    expect(summary.ismRegions?.[2]).toMatchObject({ reticleType: 'supernova-remnant', confidence: 'confirmed' });
    expect(summary.ismRegions?.[3]).toMatchObject({ reticleType: 'ism', confidence: 'unverified' });
  });

  it('honours stored candidate.classification and applies kindCode sublabel only for ism', () => {
    const precalculatedCloud = makeIsmRanked('cloud-1', 'Cloud 1', [10, 0, 0], 5, GalaxyHullKindCode.MolecularCloud, GALAXY_CONFIDENCE_CONFIRMED);
    const additionalCloud = makeIsmRanked('cloud-2', 'Cloud 2', [12, 0, 0], 4, undefined, GALAXY_CONFIDENCE_CONFIRMED);
    const nebulaCloud = makeIsmRanked('cloud-3', 'Cloud 3', [14, 0, 0], 4, GalaxyHullKindCode.MolecularCloud, GALAXY_CONFIDENCE_CONFIRMED);
    const rankedItems: RankedApertureItem[] = [
      { ...precalculatedCloud, item: { ...precalculatedCloud.item, classification: 'ism' } },
      { ...additionalCloud, item: { ...additionalCloud.item, classification: 'nebula' } },
      { ...nebulaCloud, item: { ...nebulaCloud.item, classification: 'nebula' } },
    ];

    const summary = extractNeighbourhoodBodies({
      corpus: SAMPLE_NEIGHBOURHOOD_CORPUS,
      rankedItems,
    });
    expect(summary.ismRegions?.[0]).toMatchObject({ id: 'cloud-1', reticleType: 'ism', categoryLabel: 'Molecular Cloud' });
    expect(summary.ismRegions?.[1]).toMatchObject({ id: 'cloud-2', reticleType: 'nebula', categoryLabel: 'Nebula' });
    expect(summary.ismRegions?.[2]).toMatchObject({ id: 'cloud-3', reticleType: 'nebula', categoryLabel: 'Nebula' });
  });

  it('returns empty systems and omits ismRegions when rankedItems is empty (over cutoff or unhydrated)', () => {
    const summary = extractNeighbourhoodBodies({
      corpus: SAMPLE_NEIGHBOURHOOD_CORPUS,
      rankedItems: [],
      focusPointPc: [0, 0, 0],
      apertureRadiusPc: 25,
    });
    expect(summary.systems).toEqual([]);
    expect(summary.ismRegions).toBeUndefined();
    expect(summary.apertureRadiusPc).toBe(25);
  });

  it('promotes focused origin ISM region to index 0 while preserving remaining ranked order', () => {
    const rankedItems = [
      makeIsmRanked('first-cloud', 'First Cloud', [20, 0, 0], 0, GalaxyHullKindCode.MolecularCloud),
      makeIsmRanked('local-bubble', 'Local Bubble', [5, 0, 0], 0, GalaxyHullKindCode.CavityBubble, GALAXY_CONFIDENCE_CONFIRMED),
      makeIsmRanked('third-cloud', 'Third Cloud', [30, 0, 0], 0, GalaxyHullKindCode.LocalIsmCloud),
    ];

    const summary = extractNeighbourhoodBodies({
      corpus: SAMPLE_NEIGHBOURHOOD_CORPUS,
      rankedItems,
      focusedEntity: { id: 'local-bubble', name: 'Local Bubble', position: [5, 0, 0] },
    });

    expect(summary.ismRegions?.map((r) => r.id)).toEqual(['local-bubble', 'first-cloud', 'third-cloud']);
    expect(summary.ismRegions?.[0]?.isFocusedOrigin).toBe(true);
    expect(summary.ismRegions?.[0]?.tier).toBe('focused');
    expect(summary.ismRegions?.[0]?.distanceFromFocus).toEqual({ value: 0, unit: 'pc' });
  });
});
