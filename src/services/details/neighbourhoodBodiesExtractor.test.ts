import { describe, expect, it } from 'vitest';
import {
  extractNeighbourhoodBodies,
  extractOverlappingIsmStructures,
  isIsmSphereIntersectingAperture,
} from './neighbourhoodBodiesExtractor';
import { resolveGalacticInstrumentAperture } from './galacticAperture';
import type { CompactSearchEntry } from '../../utils/compactDataTypes';
import type { IsmStructureRecord } from '../../types/ismOverlay';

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
  });

  describe('decoupled volumetric sphere-sphere ISM extraction', () => {
    const makeIsmRecord = (
      id: string,
      positionPc: readonly [number, number, number],
      radiusPc: number,
      overrides: Partial<IsmStructureRecord> = {},
    ): IsmStructureRecord => ({
      id,
      slug: id,
      name: `Test ${id}`,
      kind: 'cloud',
      type: 'InterstellarMedium',
      positionPc,
      radiusPc,
      semiAxesPc: [radiusPc, radiusPc, radiusPc],
      yawDeg: 0,
      confidence: 'confirmed',
      ...overrides,
    });

    it('evaluates sphere-sphere intersection boundaries cleanly', () => {
      expect(isIsmSphereIntersectingAperture([0, 0, 0], 10, [14, 0, 0], 5)).toBe(true);
      expect(isIsmSphereIntersectingAperture([0, 0, 0], 10, [15, 0, 0], 5)).toBe(true);
      expect(isIsmSphereIntersectingAperture([0, 0, 0], 10, [15.01, 0, 0], 5)).toBe(false);
      expect(isIsmSphereIntersectingAperture([0, 0, 0], 0, [0, 0, 0], 5)).toBe(false);
      expect(isIsmSphereIntersectingAperture([0, 0, 0], -2, [0, 0, 0], 5)).toBe(false);
      expect(isIsmSphereIntersectingAperture([0, 0, 0], Number.NaN, [0, 0, 0], 5)).toBe(false);
    });

    it('extractOverlappingIsmStructures filters by sphere overlap, sorts by distance then name, and propagates focus/href', () => {
      const structures: readonly IsmStructureRecord[] = [
        makeIsmRecord('ism-far-out', [30, 0, 0], 5),
        makeIsmRecord('ism-b', [8, 0, 0], 4, { name: 'Cloud Beta' }),
        makeIsmRecord('ism-a', [0, 8, 0], 4, { name: 'Cloud Alpha' }),
        makeIsmRecord('ism-bubble', [1, 0, 0], 12, {
          slug: 'cavity-bubble',
          name: 'Cavity Bubble',
          kind: 'bubble',
          confidence: 'candidate',
        }),
      ];

      const items = extractOverlappingIsmStructures({
        centerCoordinatesPc: [0, 0, 0],
        referenceCoordinatesPc: [0, 0, 0],
        apertureRadiusPc: 10,
        ismStructures: structures,
        focusedEntityId: 'cavity-bubble',
        currentSearch: '?select=layer:ism&center=sol&dist=20',
      });

      expect(items.map((item) => item.id)).toEqual(['ism-bubble', 'ism-a', 'ism-b']);
      expect(items[0]).toEqual({
        id: 'ism-bubble',
        slug: 'cavity-bubble',
        name: 'Cavity Bubble',
        kind: 'bubble',
        confidence: 'candidate',
        distancePc: 1,
        radiusPc: 12,
        href: '/neighbourhood?focus=cavity-bubble&center=sol&dist=20',
        isFocused: true,
      });
      expect(items[1]?.isFocused).toBe(false);
      expect(items[1]?.distancePc).toBe(8);
    });

    it('retains overlapping ISM structures in extractNeighbourhoodBodies even when apertureIds is empty from stellar cutoff', () => {
      const denseCorpus: readonly CompactSearchEntry[] = Array.from(
        { length: 120 },
        (_, i): CompactSearchEntry => ({
          i: `dense-star-${i}`,
          n: `Dense Star ${i}`,
          p: [0.05 * i, 0, 0],
          m: [5, 'G2V', 0],
          c: 'stars',
        }),
      );
      const aperture = resolveGalacticInstrumentAperture({
        corpus: denseCorpus,
        liveApertureCenterPc: [0, 0, 0],
        liveApertureRadiusPc: 10,
        maxActiveEntities: 40,
      });

      expect(aperture.apertureIds.size).toBe(0);

      const ismStructures: readonly IsmStructureRecord[] = [
        makeIsmRecord('ism-overlapping', [12, 0, 0], 3, { name: 'Overlapping Cloud' }),
        makeIsmRecord('ism-outside', [20, 0, 0], 3, { name: 'Outside Cloud' }),
      ];

      const summary = extractNeighbourhoodBodies({
        corpus: denseCorpus,
        aperture,
        focusedEntity: {
          id: 'dense-star-10',
          name: 'Dense Star 10',
          position: [0.5, 0, 0],
          classification: 'star',
        },
        ismStructures,
      });

      expect(summary.systems).toEqual([]);
      expect(summary.ismStructures).toHaveLength(1);
      expect(summary.ismStructures?.[0]?.id).toBe('ism-overlapping');
      expect(summary.ismStructures?.[0]?.distancePc).toBe(11.5);
    });
  });
});
