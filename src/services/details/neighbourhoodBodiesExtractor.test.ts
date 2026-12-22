import { describe, expect, it } from 'vitest';
import { extractNeighbourhoodBodies } from './neighbourhoodBodiesExtractor';
import { resolveGalacticInstrumentAperture } from './galacticAperture';
import { GalaxyHullKindCode } from '../../utils/galaxyTileCodec';
import {
  GALAXY_CONFIDENCE_CANDIDATE,
  GALAXY_CONFIDENCE_CONFIRMED,
  GALAXY_CONFIDENCE_PROJECTED,
} from '../../config/galacticConstants';
import type { CompactSearchEntry } from '../../utils/compactDataTypes';
import type { NeighbourhoodIsmCandidateInput } from './detailsHierarchyTypes';

const SAMPLE_NEIGHBOURHOOD_CORPUS: readonly CompactSearchEntry[] = [
  {
    i: 'sol',
    n: 'Sol',
    p: [0, 0, 0],
    m: [-26.74, 'G2V', 8, 1],
    h: 1,
    c: 'stars',
  },
  {
    i: 'alpha-centauri',
    n: 'Alpha Centauri',
    p: [0.95, -0.93, -0.02],
    m: [-0.27, 'G2V', 1, 1],
    c: 'stars',
  },
  {
    i: 'barnard-star',
    n: "Barnard's Star",
    p: [1.52, 0.92, 0.45],
    m: [9.54, 'M4V', 0],
    c: 'stars',
  },
  {
    i: 'tau-ceti',
    n: 'Tau Ceti',
    p: [-1.03, 0.13, -3.5],
    m: [3.5, 'G8V', 4, 1],
    c: 'stars',
  },
  {
    i: 'distant-star',
    n: 'Distant Star',
    p: [50, 0, 0],
    m: [6.0, 'K0V', 0],
    c: 'stars',
  },
  {
    i: 'tau-ceti-e',
    k: 2,
    n: 'Tau Ceti e',
    s: 'tau-ceti',
    p: [-1.03, 0.13, -3.5],
    z: 1,
  },
];

describe('neighbourhoodBodiesExtractor', () => {
  it('filters strictly to non-passive systems (focused, selected, active) and excludes passive background stars', () => {
    const summary = extractNeighbourhoodBodies({
      corpus: SAMPLE_NEIGHBOURHOOD_CORPUS,
      focusedEntity: {
        id: 'sol',
        name: 'Sol',
        position: [0, 0, 0],
        classification: 'stellar-system',
      },
    });

    expect(summary.scope).toBe('neighbourhood');
    expect(summary.focusedSystemId).toBe('sol');
    expect(summary.focusedSystemName).toBe('Sol');
    const systemIds = summary.systems.map((s) => s.id);
    expect(systemIds).toContain('sol');
    expect(systemIds).toContain('alpha-centauri');
    expect(systemIds).toContain('barnard-star');
    expect(systemIds).toContain('tau-ceti');
    expect(systemIds).not.toContain('distant-star');
    expect(summary.systems.every((s) => s.tier === 'focused' || s.tier === 'selected' || s.tier === 'active')).toBe(true);
  });

  it('promotes systems in selectedEntities to selected tier when inside aperture and excludes off-aperture selections', () => {
    const summary = extractNeighbourhoodBodies({
      corpus: SAMPLE_NEIGHBOURHOOD_CORPUS,
      selectedEntities: [
        {
          id: 'alpha-centauri',
          name: 'Alpha Centauri',
          position: [0.95, -0.93, -0.02],
          classification: 'stellar-system',
        },
        {
          id: 'distant-star',
          name: 'Distant Star',
          position: [50, 0, 0],
          classification: 'stellar-system',
        },
      ],
    });

    const alpha = summary.systems.find((s) => s.id === 'alpha-centauri');
    expect(alpha).toBeDefined();
    expect(alpha?.tier).toBe('selected');

    const distant = summary.systems.find((s) => s.id === 'distant-star');
    expect(distant).toBeUndefined();
  });

  it('sorts systems ascending by distance from focused system and populates focus-relative distances', () => {
    const summary = extractNeighbourhoodBodies({
      corpus: SAMPLE_NEIGHBOURHOOD_CORPUS,
      focusedEntity: {
        id: 'sol',
        name: 'Sol',
        position: [0, 0, 0],
        classification: 'stellar-system',
      },
    });

    expect(summary.systems[0]?.id).toBe('sol');
    expect(summary.systems[0]?.distanceFromFocusPc).toBe(0);
    expect(summary.systems[0]?.distanceFromFocusLy).toBe(0);

    expect(summary.systems[1]?.id).toBe('alpha-centauri');
    expect(summary.systems[1]?.distanceFromFocusPc).toBe(1.33);
    expect(summary.systems[1]?.distanceFromFocusLy).toBe(4.3);
    expect(summary.systems[1]?.distanceGuideHref).toBe('/guide/metrics/distance?focus=alpha-centauri');

    expect(summary.systems[2]?.id).toBe('barnard-star');
    expect(summary.systems[2]?.distanceFromFocusPc).toBe(1.83);

    expect(summary.systems[3]?.id).toBe('tau-ceti');
    expect(summary.systems[3]?.distanceFromFocusPc).toBe(3.65);
  });

  it('resolves parent system slug when child planet/star is focused on NeighbourhoodView', () => {
    const summary = extractNeighbourhoodBodies({
      corpus: SAMPLE_NEIGHBOURHOOD_CORPUS,
      focusedEntity: {
        id: 'tau-ceti-e',
        name: 'Tau Ceti e',
        position: [-1.03, 0.13, -3.5],
        classification: 'terrestrial',
      },
    });

    expect(summary.focusedSystemId).toBe('tau-ceti');
    expect(summary.focusedSystemName).toBe('Tau Ceti');
    const tauCetiItem = summary.systems.find((s) => s.id === 'tau-ceti');
    expect(tauCetiItem?.tier).toBe('focused');
    expect(tauCetiItem?.distanceFromFocusPc).toBe(0);
  });

  it('omits distances when no system is focused and sorts ascending from aperture center', () => {
    const summary = extractNeighbourhoodBodies({
      corpus: SAMPLE_NEIGHBOURHOOD_CORPUS,
    });

    expect(summary.focusedSystemId).toBeUndefined();
    expect(summary.focusedSystemName).toBeUndefined();
    for (const sys of summary.systems) {
      expect(sys.distanceFromFocusPc).toBeUndefined();
      expect(sys.distanceFromFocusLy).toBeUndefined();
      expect(sys.distanceGuideHref).toBeUndefined();
    }
    expect(summary.systems[0]?.id).toBe('sol');
  });

  it('strips layer:* select tokens while preserving non-layer query parameters like center and dist on system navigation href', () => {
    const summary = extractNeighbourhoodBodies({
      corpus: SAMPLE_NEIGHBOURHOOD_CORPUS,
      currentSearch: '?select=layer:halo&center=sol&dist=20',
    });

    const alpha = summary.systems.find((s) => s.id === 'alpha-centauri');
    expect(alpha?.href).toBe('/neighbourhood?focus=alpha-centauri&center=sol&dist=20');
  });

  it('extractNeighbourhoodBodies reuses precomputed aperture directly', () => {
    const liveAperture = resolveGalacticInstrumentAperture({
      cameraState: { dist: 100, zoom: 2 },
      corpus: SAMPLE_NEIGHBOURHOOD_CORPUS,
    });

    const summary = extractNeighbourhoodBodies({
      corpus: SAMPLE_NEIGHBOURHOOD_CORPUS,
      aperture: liveAperture,
    });

    expect(summary.apertureRadiusPc).toBe(liveAperture.apertureRadiusPc);
    expect(summary.centerCoordinatesPc).toEqual(liveAperture.centerCoordinatesPc);
    expect(summary.ismRegions).toBeUndefined();
  });

  it('extracts ismCandidates into ismRegions with mapped classification, confidence, rounded distances, and avoids duplicating system IDs', () => {
    const ismCandidates: readonly NeighbourhoodIsmCandidateInput[] = [
      {
        id: 'sol',
        name: 'Duplicate Sol',
        positionPc: [0, 0, 0],
        kindCode: GalaxyHullKindCode.LocalIsmCloud,
      },
      {
        id: 'coalsack-nebula',
        name: 'Coalsack Nebula',
        positionPc: [180.4, 0, 0],
        characteristicRadiusPc: 12.4,
        kindCode: GalaxyHullKindCode.MolecularCloud,
        confidenceCode: GALAXY_CONFIDENCE_CANDIDATE,
      },
      {
        id: 'gum-nebula',
        name: 'Gum Nebula',
        positionPc: [0, 4.34, 0],
        characteristicRadiusPc: 3.76,
        kindCode: GalaxyHullKindCode.HiiRegion,
        confidenceCode: GALAXY_CONFIDENCE_PROJECTED,
      },
      {
        id: 'vela-snr',
        name: 'Vela Supernova Remnant',
        positionPc: [0, 0, 250],
        kindCode: GalaxyHullKindCode.SupernovaRemnant,
        confidenceCode: GALAXY_CONFIDENCE_CONFIRMED,
      },
      {
        id: 'radcliffe-wave',
        name: 'Radcliffe Wave',
        positionPc: [0, 300, 0],
        kindCode: GalaxyHullKindCode.RadcliffeSpine,
      },
    ];

    const summary = extractNeighbourhoodBodies({
      corpus: SAMPLE_NEIGHBOURHOOD_CORPUS,
      focusedEntity: {
        id: 'sol',
        name: 'Sol',
        position: [0, 0, 0],
        classification: 'stellar-system',
      },
      selectedEntities: [
        {
          id: 'gum-nebula',
          name: 'Gum Nebula',
          position: [0, 4.34, 0],
        },
      ],
      ismCandidates,
      maxActiveEntities: 10,
    });

    expect(summary.ismRegions).toHaveLength(4);
    expect(summary.ismRegions?.map((r) => r.id)).toEqual([
      'coalsack-nebula',
      'gum-nebula',
      'vela-snr',
      'radcliffe-wave',
    ]);

    expect(summary.ismRegions?.[0]).toMatchObject({
      id: 'coalsack-nebula',
      name: 'Coalsack Nebula',
      href: '/neighbourhood?focus=coalsack-nebula',
      tier: 'active',
      reticleType: 'nebula',
      categoryLabel: 'Molecular Cloud',
      confidence: 'candidate',
      distanceFromFocus: { value: 180, unit: 'pc' },
      characteristicRadius: { value: 12, unit: 'pc' },
    });

    expect(summary.ismRegions?.[1]).toMatchObject({
      id: 'gum-nebula',
      tier: 'selected',
      reticleType: 'nebula',
      categoryLabel: 'H II Region',
      confidence: 'projected',
      distanceFromFocus: { value: 4.3, unit: 'pc' },
      characteristicRadius: { value: 3.8, unit: 'pc' },
    });

    expect(summary.ismRegions?.[2]).toMatchObject({
      id: 'vela-snr',
      reticleType: 'supernova-remnant',
      categoryLabel: 'Supernova Remnant',
      confidence: 'confirmed',
    });

    expect(summary.ismRegions?.[3]).toMatchObject({
      id: 'radcliffe-wave',
      reticleType: 'ism',
      categoryLabel: 'Radcliffe Wave',
      confidence: 'unverified',
    });
  });

  it('enforces all-or-nothing combined stars + ISM cutoff (clears both systems and ismRegions when combined > effectiveMaxActive or !isHydrated)', () => {
    const ismCandidates: readonly NeighbourhoodIsmCandidateInput[] = [
      {
        id: 'local-bubble',
        name: 'Local Bubble',
        positionPc: [10, 0, 0],
        kindCode: GalaxyHullKindCode.CavityBubble,
      },
      {
        id: 'clic-lic',
        name: 'Local Interstellar Cloud',
        positionPc: [2, 0, 0],
        kindCode: GalaxyHullKindCode.LocalIsmCloud,
      },
      {
        id: 'extra-cloud',
        name: 'Extra Cloud',
        positionPc: [15, 0, 0],
      },
    ];

    const overSummary = extractNeighbourhoodBodies({
      corpus: SAMPLE_NEIGHBOURHOOD_CORPUS,
      ismCandidates,
      totalInApertureIsmCount: 3,
      maxActiveEntities: 6,
    });
    expect(overSummary.systems).toEqual([]);
    expect(overSummary.ismRegions).toBeUndefined();

    const unhydratedSummary = extractNeighbourhoodBodies({
      corpus: SAMPLE_NEIGHBOURHOOD_CORPUS,
      ismCandidates,
      totalInApertureIsmCount: 3,
      maxActiveEntities: 10,
      isHydrated: false,
    });
    expect(unhydratedSummary.systems).toEqual([]);
    expect(unhydratedSummary.ismRegions).toBeUndefined();

    const withinSummary = extractNeighbourhoodBodies({
      corpus: SAMPLE_NEIGHBOURHOOD_CORPUS,
      ismCandidates,
      totalInApertureIsmCount: 3,
      maxActiveEntities: 7,
    });
    expect(withinSummary.systems).toHaveLength(4);
    expect(withinSummary.ismRegions).toHaveLength(3);
  });

  it('promotes focused origin ISM region to index 0 while preserving remaining ranked order', () => {
    const ismCandidates: readonly NeighbourhoodIsmCandidateInput[] = [
      {
        id: 'first-cloud',
        name: 'First Cloud',
        positionPc: [20, 0, 0],
        kindCode: GalaxyHullKindCode.MolecularCloud,
      },
      {
        id: 'local-bubble',
        name: 'Local Bubble',
        positionPc: [5, 0, 0],
        kindCode: GalaxyHullKindCode.CavityBubble,
        confidenceCode: GALAXY_CONFIDENCE_CONFIRMED,
      },
      {
        id: 'third-cloud',
        name: 'Third Cloud',
        positionPc: [30, 0, 0],
        kindCode: GalaxyHullKindCode.LocalIsmCloud,
      },
    ];

    const summary = extractNeighbourhoodBodies({
      corpus: SAMPLE_NEIGHBOURHOOD_CORPUS,
      focusedEntity: {
        id: 'local-bubble',
        name: 'Local Bubble',
        position: [5, 0, 0],
      },
      ismCandidates,
      maxActiveEntities: 10,
    });

    expect(summary.ismRegions?.map((r) => r.id)).toEqual([
      'local-bubble',
      'first-cloud',
      'third-cloud',
    ]);
    expect(summary.ismRegions?.[0]?.isFocusedOrigin).toBe(true);
    expect(summary.ismRegions?.[0]?.tier).toBe('focused');
    expect(summary.ismRegions?.[0]?.distanceFromFocus).toEqual({ value: 0, unit: 'pc' });
  });

  it('clears ismRegions alongside systems when inApertureStarCount + totalInApertureIsmCount > effectiveMaxActive even if ismCandidates has pinned items', () => {
    const ismCandidates: readonly NeighbourhoodIsmCandidateInput[] = [
      {
        id: 'local-bubble',
        name: 'Local Bubble',
        positionPc: [20, 10, 20],
        kindCode: GalaxyHullKindCode.CavityBubble,
      },
    ];

    const summary = extractNeighbourhoodBodies({
      corpus: SAMPLE_NEIGHBOURHOOD_CORPUS,
      cameraState: { x: 0, y: 0, z: 0, dist: 35 },
      focusedEntity: {
        id: 'local-bubble',
        name: 'Local Bubble',
        position: [20, 10, 20],
        classification: 'ism',
      },
      ismCandidates,
      totalInApertureIsmCount: 1,
      maxActiveEntities: 4,
    });

    expect(summary.systems).toEqual([]);
    expect(summary.ismRegions).toBeUndefined();
  });
});
