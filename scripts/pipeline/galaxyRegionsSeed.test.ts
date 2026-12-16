import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

interface SeedStructure {
  id: string;
  name: string;
  x: number;
  y: number;
  z: number;
  radiusPc?: number;
}

interface SeedRegionHull {
  id: string;
  positionKpc: [number, number, number];
  semiAxesKpc: [number, number, number];
  yawDeg: number;
  renderHull: boolean;
  density?: number;
  voidStrength?: number;
}

interface SeedRegion {
  id: string;
  slug: string;
  name: string;
  kind: 'origin' | 'arm' | 'bar' | 'cloud' | 'bubble' | 'landmark';
  positionKpc: [number, number, number];
  hulls?: SeedRegionHull[];
  confidence: 'confirmed' | 'candidate' | 'projected';
  regime: 'empirical' | 'radio-kinematic' | 'parametric';
  provenance: string;
  summary: string;
  diveTargetRoute?: string;
  galactocentricRadiusKpc?: number;
  heliocentricDistanceKpc?: number;
}

interface SeedArm {
  id: string;
  name: string;
  pitchDeg: number;
  refRadiusKpc: number;
  refAngleDeg: number;
  halfWidthKpc: number;
  peakWeight: number;
  startRadiusKpc: number;
  endRadiusKpc: number;
  angleSpanDeg: number;
}

interface GalaxyRegionsSeed {
  v: number;
  frameMeta: {
    originId: string;
    galacticCenterKpc: [number, number, number];
    discOuterCutoffKpc: number;
  };
  presets: Record<
    string,
    {
      id: string;
      label: string;
      targetKpc: [number, number, number];
      distanceKpc: number;
      azimuthDeg: number;
      elevationDeg: number;
    }
  >;
  parametricModel: {
    discScaleLengthKpc: number;
    discScaleHeightKpc: number;
    bar: {
      centerKpc: [number, number, number];
      angleDeg: number;
      semiAxesKpc: [number, number, number];
      peakWeight: number;
      coreRadiusKpc: number;
    };
    arms: SeedArm[];
  };
  regions: SeedRegion[];
}

const ROOT_DIR = process.cwd();
const REGIONS_SEED_PATH = path.join(ROOT_DIR, 'data', 'seed', 'galaxy-regions.json');
const STRUCTURES_SEED_PATH = path.join(ROOT_DIR, 'data', 'seed', 'galactic-structures.json');

function loadRegionsSeed(): GalaxyRegionsSeed {
  return JSON.parse(fs.readFileSync(REGIONS_SEED_PATH, 'utf8')) as GalaxyRegionsSeed;
}

function loadStructuresSeed(): SeedStructure[] {
  return JSON.parse(fs.readFileSync(STRUCTURES_SEED_PATH, 'utf8')) as SeedStructure[];
}

describe('data/seed/galaxy-regions.json seed validation', () => {
  it('exists and defines version 1 frameMeta, pruned presets, and parametricModel', () => {
    expect(fs.existsSync(REGIONS_SEED_PATH)).toBe(true);
    const seed = loadRegionsSeed();

    expect(seed.v).toBe(1);
    expect(seed.frameMeta).toEqual({
      originId: 'sol',
      galacticCenterKpc: [8.178, 0, 0],
      discOuterCutoffKpc: 16.5,
    });

    expect(Object.keys(seed.presets).sort()).toEqual(['landing', 'solarQuadrant']);
    expect(seed.presets.landing).toEqual({
      id: 'landing',
      label: 'Galactic Overview',
      targetKpc: [8.178, 0, 0],
      distanceKpc: 52,
      azimuthDeg: 22,
      elevationDeg: 38,
    });
    expect(seed.presets.solarQuadrant).toEqual({
      id: 'solarQuadrant',
      label: 'Solar Quadrant',
      targetKpc: [0.4, 0.2, 0],
      distanceKpc: 10.5,
      azimuthDeg: 24,
      elevationDeg: 34,
    });

    expect(seed.parametricModel.discScaleLengthKpc).toBe(3.2);
    expect(seed.parametricModel.discScaleHeightKpc).toBe(0.28);
    expect(seed.parametricModel.bar).toEqual({
      centerKpc: [8.178, 0, 0],
      angleDeg: -27,
      semiAxesKpc: [4.1, 1.35, 0.55],
      peakWeight: 1.35,
      coreRadiusKpc: 1.25,
    });
    expect(seed.parametricModel.arms.map((arm) => arm.id)).toEqual([
      'scutum-centaurus',
      'perseus-arm',
      'sagittarius-carina',
      'norma-outer',
      'local-arm',
    ]);
    for (const arm of seed.parametricModel.arms) {
      expect(typeof arm.pitchDeg).toBe('number');
      expect(typeof arm.refRadiusKpc).toBe('number');
      expect(typeof arm.refAngleDeg).toBe('number');
      expect(typeof arm.halfWidthKpc).toBe('number');
      expect(typeof arm.peakWeight).toBe('number');
      expect(typeof arm.startRadiusKpc).toBe('number');
      expect(typeof arm.endRadiusKpc).toBe('number');
      expect(typeof arm.angleSpanDeg).toBe('number');
    }
  });

  it('has unique region ids, slugs, and hull ids, and omits precalculated radial distances', () => {
    const seed = loadRegionsSeed();
    const seenIds = new Set<string>();
    const seenSlugs = new Set<string>();
    const seenHullIds = new Set<string>();

    expect(seed.regions.length).toBeGreaterThanOrEqual(27);

    for (const region of seed.regions) {
      expect(region.id).toBeTruthy();
      expect(region.slug).toBeTruthy();
      expect(region.name).toBeTruthy();
      expect(['origin', 'arm', 'bar', 'cloud', 'bubble', 'landmark']).toContain(region.kind);
      expect(['confirmed', 'candidate', 'projected']).toContain(region.confidence);
      expect(['empirical', 'radio-kinematic', 'parametric']).toContain(region.regime);
      expect(region.provenance.trim().length).toBeGreaterThan(0);
      expect(region.summary.trim().length).toBeGreaterThan(0);
      expect(region.positionKpc).toHaveLength(3);
      expect(region.galactocentricRadiusKpc).toBeUndefined();
      expect(region.heliocentricDistanceKpc).toBeUndefined();

      expect(seenIds.has(region.id)).toBe(false);
      seenIds.add(region.id);
      expect(seenSlugs.has(region.slug)).toBe(false);
      seenSlugs.add(region.slug);

      if (region.hulls) {
        for (const hull of region.hulls) {
          expect(hull.id).toBeTruthy();
          expect(seenHullIds.has(hull.id)).toBe(false);
          seenHullIds.add(hull.id);
          expect(hull.positionKpc).toHaveLength(3);
          expect(hull.semiAxesKpc).toHaveLength(3);
          expect(typeof hull.yawDeg).toBe('number');
          expect(typeof hull.renderHull).toBe('boolean');
        }
      }
    }
  });

  it('sets diveTargetRoute strictly on sol origin region', () => {
    const seed = loadRegionsSeed();
    const sol = seed.regions.find((r) => r.id === 'sol');
    expect(sol).toBeDefined();
    expect(sol?.kind).toBe('origin');
    expect(sol?.positionKpc).toEqual([0, 0, 0]);
    expect(sol?.diveTargetRoute).toBe('/neighbourhood?center=sol');

    const otherDiveRoutes = seed.regions.filter((r) => r.id !== 'sol' && r.diveTargetRoute !== undefined);
    expect(otherDiveRoutes).toEqual([]);
  });

  it('deduplicates sagittarius-a-star and local-bubble against data/seed/galactic-structures.json', () => {
    const seed = loadRegionsSeed();
    const structures = loadStructuresSeed();

    const sgrStructure = structures.find((s) => s.id === 'sagittarius-a-star');
    const sgrRegion = seed.regions.find((r) => r.id === 'sagittarius-a-star');
    expect(sgrStructure).toBeDefined();
    expect(sgrRegion).toBeDefined();
    expect(sgrRegion?.positionKpc).toEqual([
      sgrStructure!.x / 1000,
      sgrStructure!.y / 1000,
      sgrStructure!.z / 1000,
    ]);
    expect(sgrRegion?.positionKpc).toEqual([8.178, 0, 0]);

    const bubbleStructure = structures.find((s) => s.id === 'local-bubble');
    const bubbleRegion = seed.regions.find((r) => r.id === 'local-bubble');
    expect(bubbleStructure).toBeDefined();
    expect(bubbleRegion).toBeDefined();
    expect(bubbleRegion?.kind).toBe('bubble');
    expect(bubbleRegion?.positionKpc).toEqual([
      bubbleStructure!.x / 1000,
      bubbleStructure!.y / 1000,
      bubbleStructure!.z / 1000,
    ]);
    expect(bubbleRegion?.positionKpc).toEqual([0.02, 0.01, 0.02]);
    const radiusKpc = (bubbleStructure!.radiusPc ?? 0) / 1000;
    expect(radiusKpc).toBe(0.165);
    expect(bubbleRegion?.hulls).toHaveLength(1);
    expect(bubbleRegion?.hulls?.[0]?.semiAxesKpc).toEqual([0.165, 0.165, 0.165]);
    expect(bubbleRegion?.hulls?.[0]?.renderHull).toBe(true);
    expect(typeof bubbleRegion?.hulls?.[0]?.voidStrength).toBe('number');
  });

  it('unifies radcliffe-north and radcliffe-south under radcliffe-wave with 1:N hulls[] and includes all 5 arms, 10 bubbles, and 9 clouds', () => {
    const seed = loadRegionsSeed();

    const arms = seed.regions.filter((r) => r.kind === 'arm');
    expect(arms).toHaveLength(5);
    expect(arms.map((a) => a.id)).toEqual([
      'scutum-centaurus',
      'perseus-arm',
      'sagittarius-carina',
      'norma-outer',
      'local-arm',
    ]);

    const bubbles = seed.regions.filter((r) => r.kind === 'bubble');
    expect(bubbles).toHaveLength(10);
    for (const bubble of bubbles) {
      expect(bubble.hulls?.length).toBeGreaterThanOrEqual(1);
      for (const hull of bubble.hulls ?? []) {
        expect(hull.renderHull).toBe(true);
        expect(typeof hull.voidStrength).toBe('number');
      }
    }

    const clouds = seed.regions.filter((r) => r.kind === 'cloud');
    expect(clouds).toHaveLength(9);
    for (const cloud of clouds) {
      expect(cloud.hulls?.length).toBeGreaterThanOrEqual(1);
      for (const hull of cloud.hulls ?? []) {
        expect(hull.renderHull).toBe(true);
        expect(typeof hull.density).toBe('number');
      }
    }

    const radcliffe = clouds.find((c) => c.id === 'radcliffe-wave');
    expect(radcliffe).toBeDefined();
    expect(radcliffe?.hulls?.map((h) => h.id)).toEqual(['radcliffe-north', 'radcliffe-south']);

    const bar = seed.regions.find((r) => r.id === 'galactic-bar');
    expect(bar?.kind).toBe('bar');
    expect(bar?.hulls?.[0]?.renderHull).toBe(false);
  });

  it('enforces Track 05 literature provenance and empirical survey coverage across all regions', () => {
    const seed = loadRegionsSeed();
    const citationPattern = /\(\d{4}\)|\b(?:IAU|Gaia DR3|eROSITA|VGPS|WISE|CO)\b/;

    for (const region of seed.regions) {
      expect(region.provenance.trim().length).toBeGreaterThan(0);
      expect(region.provenance).toMatch(citationPattern);
    }

    const localBubble = seed.regions.find((r) => r.id === 'local-bubble');
    expect(localBubble).toBeDefined();
    expect(localBubble?.regime).toBe('empirical');
    expect(localBubble?.confidence).toBe('confirmed');
    expect(localBubble?.provenance).toContain('Zucker et al. (2022)');
    expect(localBubble?.provenance).toContain("O'Neill et al. (2024)");

    const allProvenance = seed.regions.map((r) => r.provenance).join('\n');
    const requiredSurveys = [
      'Reid et al. (2019)',
      'Miville-Deschênes et al. (2017)',
      'Anderson et al. (2014)',
      'Vergely et al. (2022)',
      'Zucker et al. (2022)',
      "O'Neill et al. (2024)",
      'Gaia DR3',
    ];
    for (const survey of requiredSurveys) {
      expect(allProvenance).toContain(survey);
    }
    expect(allProvenance).not.toContain('Edenhofer et al. (2024)');

    const spiralArmIds = [
      'scutum-centaurus',
      'perseus-arm',
      'sagittarius-carina',
      'norma-outer',
      'local-arm',
    ];
    for (const armId of spiralArmIds) {
      const arm = seed.regions.find((r) => r.id === armId);
      expect(arm?.provenance).toContain('Reid et al. (2019)');
    }

    const localDustRegionIds = [
      'local-bubble',
      'loop-i',
      'orion-eridanus',
      'gum-superbubble',
      'cygnus-x-cavity',
      'carina-cavity',
      'radcliffe-wave',
      'aquila-rift',
      'perseus-arm-gas',
    ];
    const dustSurveyPattern = /Vergely et al\. \(2022\)|O'Neill et al\. \(2024\)/;
    for (const regionId of localDustRegionIds) {
      const region = seed.regions.find((r) => r.id === regionId);
      expect(region?.provenance).toMatch(dustSurveyPattern);
    }
  });

  it('enforces GV-008 regime and confidence honesty for parametric and far-side regions', () => {
    const seed = loadRegionsSeed();

    for (const region of seed.regions) {
      if (
        region.confidence === 'projected' ||
        region.kind === 'bar' ||
        /\bparametric\b|\bextrapolat/i.test(`${region.summary} ${region.provenance}`)
      ) {
        expect(region.regime).not.toBe('empirical');
      }

      if (region.regime === 'parametric') {
        expect(region.confidence).not.toBe('confirmed');
      }

      if (region.positionKpc[0] > 10) {
        expect(region.confidence).not.toBe('confirmed');
        expect(region.regime).not.toBe('empirical');
      }
    }

    const galacticBar = seed.regions.find((r) => r.id === 'galactic-bar');
    expect(galacticBar?.regime).toBe('parametric');
    expect(galacticBar?.confidence).toBe('candidate');

    const w43 = seed.regions.find((r) => r.id === 'w43-starburst');
    expect(w43?.confidence).toBe('confirmed');
  });
});
