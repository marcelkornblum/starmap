import { describe, expect, it } from 'vitest';
import type { FocusedEntityDetailsBase } from './detailsEntityTypes';
import { buildFocusedStructureDetails } from './focusedStructureDetails';

const BASE: FocusedEntityDetailsBase = {
  id: 'test-structure',
  name: 'Test Structure',
  systemId: 'test-structure',
  systemName: 'Test Structure',
  reticleType: 'stellar-cluster',
  starCount: 0,
  planetCount: 0,
  planetCompositionBreakdown: [],
  planetCompositionSummary: '',
  hasHabitableCandidate: false,
  hazardCount: 0,
  hazards: [],
  hazardSummaryLabel: '0 hazards',
  systemSummary: '',
  systemSummarySegments: [],
  coordinatesPc: [0, 0, 0],
  sectorId: '',
  tags: [],
  directionsHref: '',
  stars: [],
  planets: [],
  canonAnnotations: [],
};

describe('focusedStructureDetails', () => {
  it('builds structure entity details correctly and defaults symbolType to stellar-cluster when reticleType is absent', () => {
    const details = buildFocusedStructureDetails(BASE, {
      id: 'm13',
      name: 'M13',
      type: 'GlobularCluster',
      radiusPc: 25,
      dist: 100,
      designations: [],
      description: 'Globular cluster M13',
      x: 0,
      y: 0,
      z: 0,
    });
    expect(details.focusedKind).toBe('structure');
    expect(details.structureTelemetry.structureType).toBe('GlobularCluster');
    expect(details.structureTelemetry.structureTypeLabel).toBe('Globular Cluster');
    expect(details.structureTelemetry.symbolType).toBe('stellar-cluster');
    expect(details.structureTelemetry.radiusPc).toBe(25);
    expect(details.structureTelemetry.radius).toEqual({ value: 25, unit: 'pc' });
    expect(details.structureTelemetry.distance).toEqual({ value: 100, unit: 'pc' });
    expect(details.systemSummary).toBe('Globular cluster M13');
    expect(details.systemSummarySegments).toEqual([{ kind: 'text', text: 'Globular cluster M13' }]);
  });

  it('uses precalculated reticleType directly and maps GalacticStructureRecord types to British English labels', () => {
    const cases = [
      ['OpenCluster', 'Open Cluster', 'stellar-cluster'],
      ['GlobularCluster', 'Globular Cluster', 'stellar-cluster'],
      ['SupernovaRemnant', 'Supernova Remnant', 'supernova-remnant'],
      ['InterstellarMedium', 'Interstellar Medium', 'ism'],
      ['EmissionNebula', 'Emission Nebula', 'nebula'],
      ['DarkNebula', 'Dark Nebula', 'nebula'],
      ['PlanetaryNebula', 'Planetary Nebula', 'nebula'],
      ['DeepSkyLandmark', 'Galactic Landmark', 'barycentre'],
      ['MovingGroup', 'Moving Group', 'stellar-cluster'],
      ['Pulsar', 'Pulsar', 'pulsar'],
    ] as const;

    for (const [type, expectedLabel, reticleType] of cases) {
      const result = buildFocusedStructureDetails(BASE, {
        id: 'test-structure',
        name: 'Test Structure',
        type,
        reticleType,
        dist: 120,
        designations: [],
        description: 'Test',
        x: 0,
        y: 0,
        z: 0,
      });
      expect(result.structureTelemetry.structureTypeLabel).toBe(expectedLabel);
      expect(result.structureTelemetry.symbolType).toBe(reticleType);
    }

    const withBlackHole = buildFocusedStructureDetails(BASE, {
      id: 'sgr-a',
      name: 'Sagittarius A*',
      type: 'DeepSkyLandmark',
      reticleType: 'black-hole',
      dist: 8_178,
      designations: [],
      description: 'SMBH',
      x: 8_178,
      y: 0,
      z: 0,
    });
    expect(withBlackHole.structureTelemetry.symbolType).toBe('black-hole');
  });

  it('builds structured quantities via unitsFormatter with kpc/pc, Myr/Gyr, sigma, dimensions, vlsr, mass, confidence, and citations', () => {
    const macro = buildFocusedStructureDetails(
      { ...BASE, id: 'cmz', name: 'Central Molecular Zone', coordinatesPc: [8_178, 0, -15] },
      {
        id: 'cmz',
        name: 'Central Molecular Zone',
        type: 'InterstellarMedium',
        reticleType: 'ism',
        x: 8_178,
        y: 0,
        z: -15,
        dist: 8_178.4,
        distanceSigmaPc: 245,
        radiusPc: 1_250,
        semiAxesPc: [1_250, 820, 410],
        vlsrKms: -6.54,
        massSolar: 30_000_000,
        ageMyr: 1_250,
        memberCount: 420,
        designations: ['CMZ', 'Galactic Centre Gas Ring'],
        description: 'Dense molecular gas ring orbiting Sagittarius A*.',
        sourceCitation: 'Henshaw et al. 2023',
        confidence: 'candidate',
      },
    );

    expect(macro.structureTelemetry.confidence).toBe('candidate');
    expect(macro.structureTelemetry.sourceCitation).toBe('Henshaw et al. 2023');
    expect(macro.structureTelemetry.designations).toEqual(['CMZ', 'Galactic Centre Gas Ring']);
    expect(macro.structureTelemetry.distance).toEqual({ value: 8.18, unit: 'kpc' });
    expect(macro.structureTelemetry.distanceUncertainty).toEqual({ value: 0.25, unit: 'kpc' });
    expect(macro.structureTelemetry.radius).toEqual({ value: 1.25, unit: 'kpc' });
    expect(macro.structureTelemetry.dimensions).toEqual({
      value: '1.25 × 0.82 × 0.41',
      semiAxes: [1.25, 0.82, 0.41],
      unit: 'kpc',
    });
    expect(macro.structureTelemetry.vlsr).toEqual({ value: -6.54, unit: 'km/s' });
    expect(macro.structureTelemetry.mass).toEqual({ value: 30_000_000, unit: 'M☉' });
    expect(macro.structureTelemetry.age).toEqual({ value: 1.25, unit: 'Gyr' });
    expect(macro.structureTelemetry.memberCount).toBe(420);

    const local = buildFocusedStructureDetails(BASE, {
      id: 'hyades',
      name: 'Hyades',
      type: 'OpenCluster',
      reticleType: 'stellar-cluster',
      x: -44.3,
      y: 0.3,
      z: -17.1,
      dist: 47.5,
      distanceSigmaPc: 1.25,
      radiusPc: 5.7,
      semiAxesPc: [120, 80, 45],
      ageMyr: 625,
      designations: ['Melotte 25'],
      description: 'Nearest open cluster.',
    });

    expect(local.structureTelemetry.confidence).toBe('confirmed');
    expect(local.structureTelemetry.distance).toEqual({ value: 47.5, unit: 'pc' });
    expect(local.structureTelemetry.distanceUncertainty).toEqual({ value: 1.25, unit: 'pc' });
    expect(local.structureTelemetry.radius).toEqual({ value: 5.7, unit: 'pc' });
    expect(local.structureTelemetry.dimensions).toEqual({
      value: '120 × 80 × 45',
      semiAxes: [120, 80, 45],
      unit: 'pc',
    });
    expect(local.structureTelemetry.age).toEqual({ value: 625, unit: 'Myr' });
  });
});
