import { describe, expect, it } from 'vitest';
import type { GalaxyRegionHull, GalaxyRegionRecord } from '../../types/galaxyField';
import {
  GALAXY_APERTURE_QUANTISATION_KPC,
  collectGalaxyApertureRegionIds,
  computeGalaxyRegionSpanKpc,
  doesSphereIntersectEllipsoidHull,
  doesSphereIntersectGalaxyRegion,
  extractGalaxyBodiesSummary,
  quantiseGalaxyKpc,
} from './galaxyBodiesExtractor';

function makeRegion(
  overrides: Partial<GalaxyRegionRecord> & Pick<GalaxyRegionRecord, 'id' | 'name' | 'kind'>,
): GalaxyRegionRecord {
  return {
    slug: overrides.slug ?? overrides.id,
    positionKpc: [0, 0, 0],
    galactocentricRadiusKpc: 8.178,
    heliocentricDistanceKpc: 0,
    confidence: 'confirmed',
    regime: 'empirical',
    provenance: 'Synthetic test provenance',
    summary: 'Synthetic test summary',
    ...overrides,
  };
}

describe('galaxyBodiesExtractor', () => {
  describe('quantiseGalaxyKpc', () => {
    it('exports the 0.02 kpc quantisation step', () => {
      expect(GALAXY_APERTURE_QUANTISATION_KPC).toBe(0.02);
    });

    it('quantises finite values to nearest 0.02 kpc without floating-point drift', () => {
      expect(quantiseGalaxyKpc(0)).toBe(0);
      expect(Object.is(quantiseGalaxyKpc(-0.005), -0)).toBe(false);
      expect(quantiseGalaxyKpc(0.009)).toBe(0);
      expect(quantiseGalaxyKpc(0.011)).toBe(0.02);
      expect(quantiseGalaxyKpc(0.14)).toBe(0.14);
      expect(quantiseGalaxyKpc(0.62)).toBe(0.62);
      expect(quantiseGalaxyKpc(1.234)).toBe(1.24);
      expect(quantiseGalaxyKpc(-0.031)).toBe(-0.04);
    });

    it('returns 0 for non-finite inputs', () => {
      expect(quantiseGalaxyKpc(Number.NaN)).toBe(0);
      expect(quantiseGalaxyKpc(Number.POSITIVE_INFINITY)).toBe(0);
      expect(quantiseGalaxyKpc(Number.NEGATIVE_INFINITY)).toBe(0);
    });
  });

  describe('doesSphereIntersectEllipsoidHull', () => {
    const rotatedBarHull: GalaxyRegionHull = {
      id: 'hull-bar',
      positionKpc: [4, 2, 0],
      semiAxesKpc: [3.0, 1.0, 0.5],
      yawDeg: 45,
      renderHull: true,
    };

    it('returns true when sphere centre is inside the ellipsoid, even at zero radius', () => {
      expect(doesSphereIntersectEllipsoidHull(4, 2, 0, 0, rotatedBarHull)).toBe(true);
      expect(doesSphereIntersectEllipsoidHull(5.2, 3.2, 0.1, 0, rotatedBarHull)).toBe(true);
    });

    it('respects yawDeg rotation in the XY plane when testing exterior points', () => {
      const cos45 = Math.SQRT1_2;
      // 3.3 kpc along the 45-deg major axis (0.3 kpc outside major tip rx=3.0)
      const tipNearX = 4 + 3.3 * cos45;
      const tipNearY = 2 + 3.3 * cos45;
      expect(doesSphereIntersectEllipsoidHull(tipNearX, tipNearY, 0, 0.35, rotatedBarHull)).toBe(true);
      expect(doesSphereIntersectEllipsoidHull(tipNearX, tipNearY, 0, 0.25, rotatedBarHull)).toBe(false);

      // 1.3 kpc along the 135-deg minor axis (0.3 kpc outside minor flank ry=1.0)
      const flankNearX = 4 - 1.3 * cos45;
      const flankNearY = 2 + 1.3 * cos45;
      expect(doesSphereIntersectEllipsoidHull(flankNearX, flankNearY, 0, 0.35, rotatedBarHull)).toBe(true);
      expect(doesSphereIntersectEllipsoidHull(flankNearX, flankNearY, 0, 0.25, rotatedBarHull)).toBe(false);
    });

    it('computes exact closest-point distance for off-axis diagonal points along outward normal', () => {
      const alignedHull: GalaxyRegionHull = {
        id: 'hull-aligned',
        positionKpc: [0, 0, 0],
        semiAxesKpc: [4, 1, 1],
        yawDeg: 0,
        renderHull: true,
      };
      // Analytic point on ellipsoid surface at theta = pi/4: (4*cos, 1*sin, 0)
      const cosT = Math.SQRT1_2;
      const sinT = Math.SQRT1_2;
      const px = 4 * cosT;
      const py = 1 * sinT;
      // Outward unit normal at (px, py, 0) is proportional to (px/16, py/1, 0)
      const gx = px / 16;
      const gy = py;
      const gLen = Math.hypot(gx, gy);
      const exactDist = 0.55;
      const sx = px + exactDist * (gx / gLen);
      const sy = py + exactDist * (gy / gLen);

      expect(doesSphereIntersectEllipsoidHull(sx, sy, 0, 0.56, alignedHull)).toBe(true);
      expect(doesSphereIntersectEllipsoidHull(sx, sy, 0, 0.54, alignedHull)).toBe(false);
    });

    it('returns false for negative or non-finite sphere radius or bounding-box miss', () => {
      expect(doesSphereIntersectEllipsoidHull(4, 2, 0, -0.1, rotatedBarHull)).toBe(false);
      expect(doesSphereIntersectEllipsoidHull(4, 2, 0, Number.NaN, rotatedBarHull)).toBe(false);
      expect(doesSphereIntersectEllipsoidHull(20, 2, 0, 1, rotatedBarHull)).toBe(false);
    });
  });

  describe('doesSphereIntersectGalaxyRegion', () => {
    it('supports 1:N hulls[] and returns true if any hull intersects', () => {
      const multiHullRegion = makeRegion({
        id: 'multi-cloud',
        name: 'Multi Cloud',
        kind: 'cloud',
        positionKpc: [0, 0, 0],
        hulls: [
          {
            id: 'hull-a',
            positionKpc: [0, 5, 0],
            semiAxesKpc: [0.3, 0.5, 0.2],
            yawDeg: 0,
            renderHull: true,
          },
          {
            id: 'hull-b',
            positionKpc: [0, -2, 0],
            semiAxesKpc: [0.4, 0.6, 0.2],
            yawDeg: 30,
            renderHull: true,
          },
        ],
      });

      expect(doesSphereIntersectGalaxyRegion(0, -2.5, 0, 0.2, multiHullRegion)).toBe(true);
      expect(doesSphereIntersectGalaxyRegion(0, 0, 0, 0.5, multiHullRegion)).toBe(false);
    });

    it('falls back to point-anchor distance when hulls are absent or empty', () => {
      const pointRegion = makeRegion({
        id: 'point-anchor',
        name: 'Point Anchor',
        kind: 'landmark',
        positionKpc: [3, 4, 0],
        hulls: [],
      });

      expect(doesSphereIntersectGalaxyRegion(0, 0, 0, 5, pointRegion)).toBe(true);
      expect(doesSphereIntersectGalaxyRegion(0, 0, 0, 4.99, pointRegion)).toBe(false);
    });
  });

  describe('collectGalaxyApertureRegionIds', () => {
    it('clears and repopulates caller-supplied Set<string> without allocating a new Set', () => {
      const regions: GalaxyRegionRecord[] = [
        makeRegion({ id: 'reg-near', name: 'Near', kind: 'origin', positionKpc: [0.2, 0, 0] }),
        makeRegion({
          id: 'reg-hull',
          name: 'Hull',
          kind: 'bubble',
          positionKpc: [1.0, 0, 0],
          hulls: [
            {
              id: 'h1',
              positionKpc: [1.0, 0, 0],
              semiAxesKpc: [0.6, 0.4, 0.4],
              yawDeg: 0,
              renderHull: true,
            },
          ],
        }),
        makeRegion({ id: 'reg-far', name: 'Far', kind: 'arm', positionKpc: [8, 0, 0] }),
      ];

      const out = new Set<string>(['stale-id']);
      const returned = collectGalaxyApertureRegionIds(regions, 0, 0, 0, 0.5, out);

      expect(returned).toBe(out);
      expect(Array.from(out)).toEqual(['reg-near', 'reg-hull']);
    });
  });

  describe('extractGalaxyBodiesSummary', () => {
    const sampleRegions: GalaxyRegionRecord[] = [
      makeRegion({
        id: 'reg-origin',
        slug: 'reg-origin',
        name: 'Origin Marker',
        kind: 'origin',
        positionKpc: [0, 0, 0],
        heliocentricDistanceKpc: 0,
        galactocentricRadiusKpc: 8.178,
        confidence: 'confirmed',
        regime: 'empirical',
      }),
      makeRegion({
        id: 'reg-landmark',
        slug: 'reg-landmark/core',
        name: 'Core Landmark',
        kind: 'landmark',
        positionKpc: [0.8, 0, 0],
        heliocentricDistanceKpc: 0.8,
        galactocentricRadiusKpc: 7.378,
        confidence: 'confirmed',
        regime: 'empirical',
      }),
      makeRegion({
        id: 'reg-bar',
        slug: 'reg-bar',
        name: 'Bar Envelope',
        kind: 'bar',
        positionKpc: [1.5, 0, 0],
        heliocentricDistanceKpc: 1.5,
        galactocentricRadiusKpc: 6.678,
        confidence: 'candidate',
        regime: 'parametric',
        hulls: [
          {
            id: 'h-bar',
            positionKpc: [1.5, 0, 0],
            semiAxesKpc: [0.9, 0.3, 0.2],
            yawDeg: 0,
            renderHull: false,
          },
        ],
      }),
      makeRegion({
        id: 'reg-arm',
        slug: 'reg-arm',
        name: 'Spiral Segment',
        kind: 'arm',
        positionKpc: [0.5, 0, 0],
        heliocentricDistanceKpc: 0.5,
        galactocentricRadiusKpc: 7.678,
        confidence: 'projected',
        regime: 'radio-kinematic',
      }),
      makeRegion({
        id: 'reg-cloud',
        slug: 'reg-cloud',
        name: 'Filament Cloud',
        kind: 'cloud',
        positionKpc: [0.3, 0.2, 0],
        heliocentricDistanceKpc: 0.36,
        galactocentricRadiusKpc: 7.88,
        confidence: 'confirmed',
        regime: 'empirical',
        hulls: [
          {
            id: 'h-cloud-1',
            positionKpc: [0.3, 0.5, 0],
            semiAxesKpc: [0.1, 0.3, 0.1],
            yawDeg: 0,
            renderHull: true,
          },
          {
            id: 'h-cloud-2',
            positionKpc: [0.3, -0.1, 0],
            semiAxesKpc: [0.1, 0.2, 0.1],
            yawDeg: 0,
            renderHull: true,
          },
        ],
      }),
      makeRegion({
        id: 'reg-bubble',
        slug: 'reg-bubble',
        name: 'Cavity Shell',
        kind: 'bubble',
        positionKpc: [0.1, 0, 0],
        heliocentricDistanceKpc: 0.1,
        galactocentricRadiusKpc: 8.078,
        confidence: 'candidate',
        regime: 'empirical',
        hulls: [
          {
            id: 'h-bubble',
            positionKpc: [0.1, 0, 0],
            semiAxesKpc: [0.25, 0.2, 0.2],
            yawDeg: 0,
            renderHull: true,
          },
        ],
      }),
      makeRegion({
        id: 'reg-outside',
        slug: 'reg-outside',
        name: 'Distant Structure',
        kind: 'arm',
        positionKpc: [12, 0, 0],
        heliocentricDistanceKpc: 12,
        galactocentricRadiusKpc: 4,
        confidence: 'projected',
        regime: 'parametric',
      }),
    ];

    it('quantises focusPoint and apertureRadiusKpc at 0.02 kpc, filters overlapping regions, maps reticles and quantities, and sorts ascending', () => {
      const summary = extractGalaxyBodiesSummary({
        regions: sampleRegions,
        focusPoint: [0.009, -0.008, 0.004],
        apertureRadiusKpc: 0.809,
        focusedRegionId: 'reg-origin',
        selectedRegionIds: ['reg-cloud'],
        hoveredRegionId: 'reg-bubble',
      });

      expect(summary.scope).toBe('galaxy');
      expect(summary.focusPointKpc).toEqual([0, 0, 0]);
      expect(summary.apertureRadiusKpc).toBe(0.8);
      expect(summary.focusedRegionId).toBe('reg-origin');
      expect(summary.focusedRegionName).toBe('Origin Marker');
      expect(summary.selectedEntityIds).toEqual(['reg-cloud']);
      expect(summary.hoveredEntityId).toBe('reg-bubble');

      expect(summary.regions.map((r) => r.id)).toEqual([
        'reg-origin',
        'reg-bubble',
        'reg-cloud',
        'reg-arm',
        'reg-landmark',
        'reg-bar',
      ]);

      const [origin, bubble, cloud, arm, landmark, bar] = summary.regions;
      if (!origin || !bubble || !cloud || !arm || !landmark || !bar) {
        throw new Error('Expected 6 overlapping regions');
      }

      expect(origin.reticleType).toBe('star');
      expect(origin.isFocused).toBe(true);
      expect(origin.isSelected).toBe(false);
      expect(origin.href).toBe('/galaxy?focus=reg-origin');
      expect(origin.distanceFromFocus).toEqual({ value: 0, unit: 'kpc' });
      expect(origin.heliocentricDistance).toEqual({ value: 0, unit: 'kpc' });
      expect(origin.galactocentricRadius).toEqual({ value: 8.178, unit: 'kpc' });
      expect(origin.span).toBeUndefined();

      expect(bubble.reticleType).toBe('ism');
      expect(bubble.span).toEqual({ value: 0.5, unit: 'kpc' });

      expect(cloud.reticleType).toBe('nebula');
      expect(cloud.isSelected).toBe(true);
      expect(cloud.span).toEqual({ value: 1.1, unit: 'kpc' });

      expect(arm.reticleType).toBe('stellar-cluster');
      expect(arm.span).toBeUndefined();

      expect(landmark.reticleType).toBe('black-hole');
      expect(landmark.href).toBe('/galaxy?focus=reg-landmark%2Fcore');

      expect(bar.reticleType).toBe('barycentre');
      expect(bar.span).toEqual({ value: 1.8, unit: 'kpc' });
    });

    it('returns empty regions list when nothing overlaps the quantised aperture', () => {
      const summary = extractGalaxyBodiesSummary({
        regions: sampleRegions,
        focusPoint: [50, 50, 50],
        apertureRadiusKpc: 0.2,
      });

      expect(summary.scope).toBe('galaxy');
      expect(summary.regions).toEqual([]);
      expect(summary.focusedRegionId).toBeUndefined();
    });
  });

  describe('computeGalaxyRegionSpanKpc', () => {
    it('computes pairwise bounding extent rounded to 2 d.p. and returns undefined for empty or undefined hulls', () => {
      expect(computeGalaxyRegionSpanKpc(undefined)).toBeUndefined();
      expect(computeGalaxyRegionSpanKpc([])).toBeUndefined();
      expect(
        computeGalaxyRegionSpanKpc([
          { id: 'h1', positionKpc: [0, 1, 0], semiAxesKpc: [0.4, 1.113, 0.2], yawDeg: 10, renderHull: true },
          { id: 'h2', positionKpc: [1, 2, 0], semiAxesKpc: [1.824, 0.5, 0.3], yawDeg: -15, renderHull: true },
        ]),
      ).toBe(4.35);
    });
  });
});
