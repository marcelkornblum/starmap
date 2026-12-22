import { describe, expect, it } from 'vitest';
import { resolveFocusedTarget } from './focusedTargetResolver';

describe('focusedTargetResolver', () => {
  it('resolves star system targets and kind', () => {
    const target = resolveFocusedTarget({
      focusedEntity: { id: 'sol', name: 'Sol', position: [0, 0, 0] },
      corpus: [],
      urlSystemSlug: 'sol',
      urlPlanetSlug: null,
      urlFocusSlug: null,
      hasExplicitFocus: false,
      viewScope: 'neighbourhood',
    });

    expect(target.systemId).toBe('sol');
    expect(target.systemName).toBe('Sol');
    expect(target.focusedKind).toBe('system');
  });

  it('resolves planet target kind when explicitly focused in system view', () => {
    const target = resolveFocusedTarget({
      focusedEntity: { id: 'earth', name: 'Earth', position: [1, 0, 0] },
      corpus: [{ i: 'earth', n: 'Earth', p: [1, 0, 0], s: 'sol', k: 2 }],
      urlSystemSlug: 'sol',
      urlPlanetSlug: null,
      urlFocusSlug: 'earth',
      hasExplicitFocus: true,
      viewScope: 'system',
    });

    expect(target.focusedKind).toBe('planet');
    expect(target.resolvedName).toBe('Earth');
  });

  it('resolves planetless star systems with empty planets array without scanning unrelated corpus', () => {
    const unparentedOrOtherCorpus = [
      { i: 'hip-87937-b', n: "Barnard's Star b", p: [0, 0, 0] as [number, number, number], s: 'hip-87937', k: 2 },
      { i: 'orphan-planet', n: 'Rogue Planet', p: [5, 5, 5] as [number, number, number], k: 2 },
    ];
    const target = resolveFocusedTarget({
      focusedEntity: { id: 'hip-32349', name: 'Sirius', position: [-0.49, 2.47, -0.75], spectralType: 'A1V' },
      corpus: unparentedOrOtherCorpus,
      urlSystemSlug: 'hip-32349',
      urlPlanetSlug: null,
      urlFocusSlug: null,
      hasExplicitFocus: false,
      viewScope: 'neighbourhood',
    });

    expect(target.systemId).toBe('hip-32349');
    expect(target.systemName).toBe('Sirius');
    expect(target.planets).toEqual([]);
    expect(target.stars.length).toBeGreaterThan(0);
  });

  it('resolves structure targets from corpus k=5, bulk galactic IDs, or entityDetail records without misclassifying barycentre star systems', () => {
    const landmarkTarget = resolveFocusedTarget({
      focusedEntity: {
        id: 'perseus-arm',
        name: 'Perseus Spiral Arm',
        position: [-1.43, 1.38, 0.035],
        classification: 'barycentre',
      },
      corpus: [{ i: 'perseus-arm', k: 5, n: 'Perseus Spiral Arm' }],
      viewScope: 'galaxy',
    });
    expect(landmarkTarget.focusedKind).toBe('structure');

    const bulkStructureTarget = resolveFocusedTarget({
      focusedEntity: {
        id: 'radcliffe-wave',
        name: 'Radcliffe Wave',
        position: [0.1, -0.4, 0.02],
        classification: 'barycentre',
      },
      viewScope: 'galaxy',
    });
    expect(bulkStructureTarget.focusedKind).toBe('structure');

    const barycentreSystemTarget = resolveFocusedTarget({
      focusedEntity: {
        id: 'alpha-centauri-ab',
        name: 'Alpha Centauri AB',
        position: [0.96, -0.92, -0.01],
        classification: 'barycentre',
      },
      viewScope: 'neighbourhood',
    });
    expect(barycentreSystemTarget.focusedKind).toBe('system');

    const recordTarget = resolveFocusedTarget({
      focusedEntity: null,
      entityDetail: {
        kind: 'structure',
        record: {
          id: 'orion-nebula',
          name: 'Orion Nebula',
          type: 'EmissionNebula',
          x: -160,
          y: -380,
          z: -110,
          dist: 427,
          designations: ['M42'],
          description: 'Diffuse nebula.',
        },
      },
      urlFocusSlug: 'orion-nebula',
      viewScope: 'galaxy',
    });
    expect(recordTarget.focusedKind).toBe('structure');
    expect(recordTarget.systemName).toBe('Orion Nebula');
    expect(recordTarget.resolvedName).toBe('Orion Nebula');
  });

  it('classifies cold deep-linked solarBodyRecord minor bodies as minor-body even when absent from corpus', () => {
    const target = resolveFocusedTarget({
      focusedEntity: {
        id: 'pha-01566',
        name: '(1566) Icarus',
        position: [0, 0, 0],
        classification: 'terrestrial',
        parentBodyId: 'sol',
      },
      entityDetail: {
        kind: 'solar-body',
        record: {
          id: 'pha-01566',
          name: '(1566) Icarus',
          classification: 'AsteroidNEO',
          parentBodyId: 'sol',
          targetStarId: 'sol',
          meanRadiusKm: 0.7,
          reticleType: 'asteroid',
        },
      },
      urlSystemSlug: 'sol',
      urlFocusSlug: 'pha-01566',
      hasExplicitFocus: true,
      viewScope: 'system',
    });
    expect(target.focusedKind).toBe('minor-body');
    expect(target.resolvedName).toBe('(1566) Icarus');
  });

  it('honours precalculated structureRecord.reticleType on cold deep links', () => {
    const target = resolveFocusedTarget({
      focusedEntity: null,
      entityDetail: {
        kind: 'structure',
        record: {
          id: 'crab-pulsar',
          name: 'Crab Pulsar',
          type: 'Pulsar',
          reticleType: 'pulsar',
          x: -1950,
          y: -150,
          z: -200,
          dist: 1966,
          designations: ['PSR B0531+21'],
          description: 'Neutron star powering the Crab Nebula.',
        },
      },
      urlFocusSlug: 'crab-pulsar',
      viewScope: 'galaxy',
    });
    expect(target.focusedKind).toBe('structure');
    expect(target.reticleType).toBe('pulsar');
  });

  it.each([
    { id: 'local-bubble', type: 'InterstellarMedium' as const, reticleType: 'ism' as const },
    { id: 'orion-nebula', type: 'EmissionNebula' as const, reticleType: 'nebula' as const },
    { id: 'vela-snr', type: 'SupernovaRemnant' as const, reticleType: 'supernova-remnant' as const },
    { id: 'crab-pulsar', type: 'Pulsar' as const, reticleType: 'pulsar' as const },
  ])(
    'prefers structureRecord.reticleType over fallback focusedEntity and corpus entries without u on cold /neighbourhood?focus=$id',
    ({ id, type, reticleType }) => {
      const target = resolveFocusedTarget({
        focusedEntity: {
          id,
          name: id,
          position: [100, 0, 0],
          classification: 'stellar-cluster',
        },
        corpus: [{ i: id, k: 5, n: id, p: [100, 0, 0] }],
        entityDetail: {
          kind: 'structure',
          record: {
            id,
            name: id,
            type,
            reticleType,
            x: 100,
            y: 0,
            z: 0,
            dist: 100,
            designations: [],
            description: 'Cold deep-linked structure.',
          },
        },
        urlFocusSlug: id,
        viewScope: 'neighbourhood',
      });
      expect(target.focusedKind).toBe('structure');
      expect(target.reticleType).toBe(reticleType);
    },
  );
});
