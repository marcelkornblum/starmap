import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { isIsmStructuresOverlay } from '../../src/types/ismOverlay';
import type { GalacticStructureEntry } from './seedCatalogs';
import { buildIsmStructuresOverlay, writeIsmStructuresOverlay } from './ismStructures';

interface GalaxyRegionsSeedSubset {
  readonly regions: ReadonlyArray<{
    readonly id: string;
    readonly kind: string;
    readonly positionKpc: readonly [number, number, number];
    readonly hulls?: ReadonlyArray<{
      readonly id: string;
      readonly positionKpc: readonly [number, number, number];
      readonly semiAxesKpc: readonly [number, number, number];
      readonly yawDeg: number;
    }>;
  }>;
}

describe('ismStructures', () => {
  let tempRoot: string;

  beforeEach(() => {
    tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'starmap-ism-structures-'));
  });

  afterEach(() => {
    if (tempRoot && fs.existsSync(tempRoot)) {
      fs.rmSync(tempRoot, { recursive: true, force: true });
    }
  });

  it('emits all 17 InterstellarMedium entries (1 bubble + 16 clouds) from default seed catalogue', () => {
    const overlay = buildIsmStructuresOverlay();

    expect(isIsmStructuresOverlay(overlay)).toBe(true);
    expect(overlay.v).toBe(1);
    expect(overlay.structures).toHaveLength(17);

    const bubbles = overlay.structures.filter((s) => s.kind === 'bubble');
    const clouds = overlay.structures.filter((s) => s.kind === 'cloud');
    expect(bubbles).toHaveLength(1);
    expect(clouds).toHaveLength(16);

    for (const record of overlay.structures) {
      expect(record.type).toBe('InterstellarMedium');
      expect(record.confidence).toBe('confirmed');
      expect(record.slug).toBe(record.id);
    }
  });

  it('aligns local-bubble coordinates, semiAxesPc, and yawDeg identically with galaxy-regions.json (GV-011 continuity)', () => {
    const galaxyRegionsPath = path.resolve(process.cwd(), 'data/seed/galaxy-regions.json');
    const galaxyRegions = JSON.parse(
      fs.readFileSync(galaxyRegionsPath, 'utf8'),
    ) as GalaxyRegionsSeedSubset;

    const overlay = buildIsmStructuresOverlay();
    const bubble = overlay.structures.find((s) => s.kind === 'bubble');
    expect(bubble).toBeDefined();

    const galaxyBubble = galaxyRegions.regions.find((r) => r.id === bubble?.id);
    expect(galaxyBubble).toBeDefined();
    expect(galaxyBubble?.hulls?.[0]).toBeDefined();

    const hull = galaxyBubble!.hulls![0]!;
    expect(bubble!.positionPc).toEqual([
      galaxyBubble!.positionKpc[0] * 1000,
      galaxyBubble!.positionKpc[1] * 1000,
      galaxyBubble!.positionKpc[2] * 1000,
    ]);
    expect(bubble!.semiAxesPc).toEqual([
      hull.semiAxesKpc[0] * 1000,
      hull.semiAxesKpc[1] * 1000,
      hull.semiAxesKpc[2] * 1000,
    ]);
    expect(bubble!.yawDeg).toBe(hull.yawDeg);
  });

  it('filters non-ISM or incomplete entries and applies semiAxesPc / yawDeg defaults cleanly', () => {
    const customEntries: readonly GalacticStructureEntry[] = [
      {
        id: 'cluster-skip',
        name: 'Cluster Skip',
        type: 'OpenCluster',
        x: 10,
        y: 20,
        z: 30,
        dist: 37.4,
        radiusPc: 5,
        ismKind: 'cloud',
        designations: [],
        description: 'Should be skipped because type is OpenCluster.',
      },
      {
        id: 'missing-kind-skip',
        name: 'Missing Kind Skip',
        type: 'InterstellarMedium',
        x: 1,
        y: 2,
        z: 3,
        dist: 3.7,
        radiusPc: 4,
        designations: [],
        description: 'Should be skipped because ismKind is missing.',
      },
      {
        id: 'zero-radius-skip',
        name: 'Zero Radius Skip',
        type: 'InterstellarMedium',
        x: 1,
        y: 2,
        z: 3,
        dist: 3.7,
        radiusPc: 0,
        ismKind: 'cloud',
        designations: [],
        description: 'Should be skipped because radiusPc <= 0.',
      },
      {
        id: 'defaulted-cloud',
        name: 'Defaulted Cloud',
        type: 'InterstellarMedium',
        x: 5,
        y: -6,
        z: 7,
        dist: 10.5,
        radiusPc: 3.25,
        ismKind: 'cloud',
        designations: [],
        description: 'Uses defaulted semiAxesPc and yawDeg.',
      },
      {
        id: 'explicit-bubble',
        name: 'Explicit Bubble',
        type: 'InterstellarMedium',
        x: 12,
        y: 34,
        z: -56,
        dist: 66.6,
        radiusPc: 40,
        ismKind: 'bubble',
        semiAxesPc: [45, 35, 25],
        yawDeg: 18,
        designations: [],
        description: 'Uses explicit semiAxesPc and yawDeg.',
      },
    ];

    const overlay = buildIsmStructuresOverlay(customEntries);
    expect(isIsmStructuresOverlay(overlay)).toBe(true);
    expect(overlay.structures).toEqual([
      {
        id: 'defaulted-cloud',
        slug: 'defaulted-cloud',
        name: 'Defaulted Cloud',
        kind: 'cloud',
        type: 'InterstellarMedium',
        positionPc: [5, -6, 7],
        radiusPc: 3.25,
        semiAxesPc: [3.25, 3.25, 3.25],
        yawDeg: 0,
        confidence: 'confirmed',
      },
      {
        id: 'explicit-bubble',
        slug: 'explicit-bubble',
        name: 'Explicit Bubble',
        kind: 'bubble',
        type: 'InterstellarMedium',
        positionPc: [12, 34, -56],
        radiusPc: 40,
        semiAxesPc: [45, 35, 25],
        yawDeg: 18,
        confidence: 'confirmed',
      },
    ]);
  });

  it('writes valid overlays/ism-structures.json and returns accurate structureCount and byte size', () => {
    const overlaysDir = path.join(tempRoot, 'overlays');
    const summary = writeIsmStructuresOverlay(overlaysDir);

    const outPath = path.join(overlaysDir, 'ism-structures.json');
    expect(fs.existsSync(outPath)).toBe(true);

    const rawBytes = fs.readFileSync(outPath);
    expect(summary).toEqual({
      structureCount: 17,
      bytes: rawBytes.length,
    });

    const parsed: unknown = JSON.parse(rawBytes.toString('utf8'));
    expect(isIsmStructuresOverlay(parsed)).toBe(true);
  });
});
