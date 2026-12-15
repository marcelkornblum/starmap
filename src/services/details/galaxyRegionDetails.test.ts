import { describe, expect, it } from 'vitest';
import type { GalaxyRegionKind, GalaxyRegionRecord } from '../../types/galaxyField';
import type { CelestialClassification } from '../../types/spatial';
import { extractGalaxyBodiesSummary } from './galaxyBodiesExtractor';
import { buildFocusedGalaxyRegionDetails } from './galaxyRegionDetails';

function makeRegion(
  overrides: Partial<GalaxyRegionRecord> & Pick<GalaxyRegionRecord, 'id' | 'slug' | 'name' | 'kind'>,
): GalaxyRegionRecord {
  return {
    positionKpc: [1.5, -2.25, 0.05],
    galactocentricRadiusKpc: 6.42,
    heliocentricDistanceKpc: 2.71,
    confidence: 'candidate',
    regime: 'radio-kinematic',
    provenance: 'Reid et al. 2019 VLBI maser parallaxes',
    summary: 'Test galactic macro region.',
    ...overrides,
  };
}

describe('buildFocusedGalaxyRegionDetails', () => {
  it('maps each GalaxyRegionKind to its canonical CelestialClassification reticleType', () => {
    const cases: readonly (readonly [GalaxyRegionKind, CelestialClassification])[] = [
      ['origin', 'star'],
      ['landmark', 'black-hole'],
      ['bar', 'barycentre'],
      ['arm', 'stellar-cluster'],
      ['cloud', 'nebula'],
      ['bubble', 'ism'],
    ];

    for (const [kind, expectedReticle] of cases) {
      const details = buildFocusedGalaxyRegionDetails(
        makeRegion({ id: `reg-${kind}`, slug: `reg-${kind}`, name: `Region ${kind}`, kind }),
      );
      expect(details.focusedKind).toBe('galaxy-region');
      expect(details.reticleType).toBe(expectedReticle);
      expect(details.galaxyRegionTelemetry.regionKind).toBe(kind);
    }
  });

  it('computes kpc distances, hullCount, and pairwise bounding span rounded to 2 d.p. with BodiesPanel parity', () => {
    const multiHullRegion = makeRegion({
      id: 'test-arm',
      slug: 'test-arm',
      name: 'Test Arm',
      kind: 'arm',
      positionKpc: [0.5, 1.25, -0.02],
      galactocentricRadiusKpc: 7.1234,
      heliocentricDistanceKpc: 1.3456,
      hulls: [
        { id: 'h1', positionKpc: [0, 1, 0], semiAxesKpc: [0.4, 1.113, 0.2], yawDeg: 10, renderHull: true },
        { id: 'h2', positionKpc: [1, 2, 0], semiAxesKpc: [1.824, 0.5, 0.3], yawDeg: -15, renderHull: true },
      ],
    });
    const withHulls = buildFocusedGalaxyRegionDetails(multiHullRegion);
    const bodiesSummary = extractGalaxyBodiesSummary({
      regions: [multiHullRegion],
      focusPoint: [0.5, 1.25, -0.02],
      apertureRadiusKpc: 5,
    });

    expect(withHulls.galaxyRegionTelemetry.galactocentricRadius).toEqual({ value: 7.123, unit: 'kpc' });
    expect(withHulls.galaxyRegionTelemetry.heliocentricDistance).toEqual({ value: 1.346, unit: 'kpc' });
    expect(withHulls.galaxyRegionTelemetry.span).toEqual({ value: 4.35, unit: 'kpc' });
    expect(bodiesSummary.regions[0]?.span).toEqual(withHulls.galaxyRegionTelemetry.span);
    expect(withHulls.galaxyRegionTelemetry.hullCount).toBe(2);
    expect(withHulls.galaxyRegionTelemetry.coordinatesKpc).toEqual([0.5, 1.25, -0.02]);

    const withoutHulls = buildFocusedGalaxyRegionDetails(
      makeRegion({
        id: 'test-origin',
        slug: 'test-origin',
        name: 'Test Origin',
        kind: 'origin',
        hulls: [],
      }),
    );
    expect(withoutHulls.galaxyRegionTelemetry.span).toBeUndefined();
    expect(withoutHulls.galaxyRegionTelemetry.hullCount).toBe(0);
  });

  it('builds galaxy centerHref preserving allowed query params and sets diveActionLabel only when diveTargetRoute is present', () => {
    const withDive = buildFocusedGalaxyRegionDetails(
      makeRegion({
        id: 'test-origin',
        slug: 'test-origin',
        name: 'Test Origin',
        kind: 'origin',
        diveTargetRoute: '/neighbourhood',
      }),
      '?focus=other&x=1&y=2&z=3&layer=canon&select=layer:canon,tag:arm&route=a,b&q=origin',
    );

    expect(withDive.centerHref).toBe(
      '/galaxy?center=test-origin&focus=test-origin&select=tag:arm&route=a,b&q=origin',
    );
    expect(withDive.systemDetailsHref).toBe('/neighbourhood');
    expect(withDive.galaxyRegionTelemetry.diveTargetRoute).toBe('/neighbourhood');
    expect(withDive.galaxyRegionTelemetry.diveActionLabel).toBe('Zoom to Neighbourhood');

    const withoutDive = buildFocusedGalaxyRegionDetails(
      makeRegion({
        id: 'test-cloud',
        slug: 'test-cloud',
        name: 'Test Cloud',
        kind: 'cloud',
      }),
    );

    expect(withoutDive.centerHref).toBe('/galaxy?center=test-cloud&focus=test-cloud');
    expect(withoutDive.systemDetailsHref).toBeUndefined();
    expect(withoutDive.galaxyRegionTelemetry.diveTargetRoute).toBeUndefined();
    expect(withoutDive.galaxyRegionTelemetry.diveActionLabel).toBeUndefined();
  });
});
