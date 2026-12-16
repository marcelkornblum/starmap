import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { isIsmStructuresOverlay, type IsmStructuresOverlay } from '../../src/types/ismOverlay';
import type { EmpiricalNearbyCloudRecord } from './empiricalGalaxyCatalogs';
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

  it('propagates observational confidence ("candidate" and "projected") from seed entries and defaults omitted confidence to "confirmed"', () => {
    const entries: readonly GalacticStructureEntry[] = [
      {
        id: 'candidate-cloud',
        name: 'Candidate Cloud',
        type: 'InterstellarMedium',
        x: 2,
        y: -3,
        z: 1,
        dist: 3.74,
        radiusPc: 6,
        ismKind: 'cloud',
        confidence: 'candidate',
        designations: [],
        description: 'Candidate ISM cloud.',
      },
      {
        id: 'projected-bubble',
        name: 'Projected Bubble',
        type: 'InterstellarMedium',
        x: -10,
        y: 12,
        z: 4,
        dist: 16.12,
        radiusPc: 20,
        ismKind: 'bubble',
        confidence: 'projected',
        designations: [],
        description: 'Projected ISM bubble.',
      },
      {
        id: 'omitted-confidence-cloud',
        name: 'Omitted Confidence Cloud',
        type: 'InterstellarMedium',
        x: 0,
        y: 4,
        z: -2,
        dist: 4.47,
        radiusPc: 5,
        ismKind: 'cloud',
        designations: [],
        description: 'Defaults to confirmed.',
      },
    ];

    const overlay = buildIsmStructuresOverlay(entries);
    expect(isIsmStructuresOverlay(overlay)).toBe(true);
    expect(overlay.structures.map((s) => ({ id: s.id, confidence: s.confidence }))).toEqual([
      { id: 'candidate-cloud', confidence: 'candidate' },
      { id: 'projected-bubble', confidence: 'projected' },
      { id: 'omitted-confidence-cloud', confidence: 'confirmed' },
    ]);
  });

  it('merges Zucker 2020 and Chen 2020 empirical clouds after seed entries via options or positional args', () => {
    const zuckerCloud: EmpiricalNearbyCloudRecord = {
      id: 'zucker-2020-perseus',
      slug: 'zucker-2020-perseus',
      name: 'Perseus',
      positionPc: [-240, 95, -100],
      distPc: 276.81,
      radiusPc: 18,
      semiAxesPc: [18, 18, 18],
      yawDeg: 0,
      source: 'zucker-2020',
    };
    const chenCloud: EmpiricalNearbyCloudRecord = {
      id: 'chen-2020-cloud-1',
      slug: 'chen-2020-cloud-1',
      name: 'Molecular Cloud C1',
      positionPc: [380, 120, -40],
      distPc: 400.5,
      radiusPc: 12.5,
      semiAxesPc: [12.5, 12.5, 12.5],
      yawDeg: 0,
      source: 'chen-2020',
    };
    const chenCloudTen: EmpiricalNearbyCloudRecord = {
      id: 'chen-2020-cloud-10',
      slug: 'chen-2020-cloud-10',
      name: 'Molecular Cloud C10',
      positionPc: [-420, -180, 30],
      distPc: 457.93,
      radiusPc: 14,
      semiAxesPc: [14, 14, 14],
      yawDeg: 0,
      source: 'chen-2020',
    };

    const viaOptions = buildIsmStructuresOverlay({
      empiricalClouds: [zuckerCloud, chenCloud, chenCloudTen],
    });
    expect(isIsmStructuresOverlay(viaOptions)).toBe(true);
    expect(viaOptions.structures).toHaveLength(20);
    expect(viaOptions.structures.slice(17)).toEqual([
      {
        id: 'zucker-2020-perseus',
        slug: 'zucker-2020-perseus',
        name: 'Perseus',
        kind: 'cloud',
        type: 'InterstellarMedium',
        positionPc: [-240, 95, -100],
        radiusPc: 18,
        semiAxesPc: [18, 18, 18],
        yawDeg: 0,
        confidence: 'confirmed',
      },
      {
        id: 'chen-2020-cloud-1',
        slug: 'chen-2020-cloud-1',
        name: 'Molecular Cloud C1',
        kind: 'cloud',
        type: 'InterstellarMedium',
        positionPc: [380, 120, -40],
        radiusPc: 12.5,
        semiAxesPc: [12.5, 12.5, 12.5],
        yawDeg: 0,
        confidence: 'confirmed',
      },
      {
        id: 'chen-2020-cloud-10',
        slug: 'chen-2020-cloud-10',
        name: 'Molecular Cloud C10',
        kind: 'cloud',
        type: 'InterstellarMedium',
        positionPc: [-420, -180, 30],
        radiusPc: 14,
        semiAxesPc: [14, 14, 14],
        yawDeg: 0,
        confidence: 'confirmed',
      },
    ]);

    const viaPositional = buildIsmStructuresOverlay(undefined, [zuckerCloud, chenCloud, chenCloudTen]);
    expect(viaPositional).toEqual(viaOptions);
  });

  it('deduplicates empirical clouds by normalised name and 3D cloud overlap, without deduplicating against local-bubble', () => {
    const makeCloud = (
      id: string,
      name: string,
      positionPc: readonly [number, number, number],
      radiusPc: number,
      source: 'zucker-2020' | 'chen-2020' = 'zucker-2020',
    ): EmpiricalNearbyCloudRecord => ({
      id,
      slug: id,
      name,
      positionPc,
      distPc: Math.hypot(positionPc[0], positionPc[1], positionPc[2]),
      radiusPc,
      semiAxesPc: [radiusPc, radiusPc, radiusPc],
      yawDeg: 0,
      source,
    });

    const empiricalClouds: readonly EmpiricalNearbyCloudRecord[] = [
      // Name matches against seed clouds (even at distant coordinates) -> skipped
      makeCloud('zucker-2020-taurus', 'Taurus', [-200, 200, 0], 15),
      makeCloud('zucker-2020-rho-ophiuchi', 'Rho Ophiuchi', [200, -200, 0], 12),
      makeCloud('zucker-2020-lupus', 'Lupus', [250, -120, 40], 14),
      makeCloud('zucker-2020-chamaeleon', 'Chamaeleon', [180, -250, -60], 14),
      makeCloud('zucker-2020-pipe', 'Pipe', [260, 10, 20], 12),
      makeCloud('zucker-2020-coalsack', 'Coalsack', [160, -220, 10], 12),
      makeCloud('zucker-2020-corona-australis', 'Corona Australis', [210, -20, -70], 10),
      // Spatial overlap with seed Taurus Molecular Cloud ([-133.9, 17.9, -36.9], r=16):
      // threshold = 0.6 * (16 + 10) = 15.6 pc; offset by 10 pc -> skipped
      makeCloud('chen-2020-cloud-42', 'Molecular Cloud C42', [-123.9, 17.9, -36.9], 10, 'chen-2020'),
      // Well inside local-bubble ([20, 10, 20], r=165, kind='bubble'), far from small CLIC seed clouds -> MUST be kept!
      makeCloud('zucker-2020-inside-bubble', 'Local Cavity Cloudlet', [55, 10, 20], 10, 'zucker-2020'),
      // Distinct Zucker cloud -> kept
      makeCloud('zucker-2020-orion-a', 'Orion A', [-340, -190, -135], 15, 'zucker-2020'),
      // Chen cloud overlapping already-emitted Zucker Orion A (threshold = 0.6 * (15 + 10) = 15 pc; dist = 5 pc) -> skipped
      makeCloud('chen-2020-cloud-77', 'Molecular Cloud C77', [-335, -190, -135], 10, 'chen-2020'),
      // Distinct Chen cloud outside overlap threshold -> kept
      makeCloud('chen-2020-cloud-88', 'Molecular Cloud C88', [-380, -190, -135], 10, 'chen-2020'),
    ];

    const overlay = buildIsmStructuresOverlay({ empiricalClouds });
    expect(isIsmStructuresOverlay(overlay)).toBe(true);

    const addedIds = overlay.structures.slice(17).map((record) => record.id);
    expect(addedIds).toEqual([
      'zucker-2020-inside-bubble',
      'zucker-2020-orion-a',
      'chen-2020-cloud-88',
    ]);
  });

  it('isolates writeIsmStructuresOverlay when rawDir is empty or omitted and ingests TSVs when rawDir is provided', () => {
    const rawDir = path.join(tempRoot, 'raw');
    fs.mkdirSync(rawDir, { recursive: true });
    fs.writeFileSync(
      path.join(rawDir, 'zucker_2020_handbook_clouds.tsv'),
      [
        'Name\tGLON\tGLAT\td50',
        ' \tdeg\tdeg\tpc',
        '---\t---\t---\t---',
        'Perseus\t160.0\t-20.0\t294',
        'Taurus\t174.0\t-15.0\t140',
      ].join('\n'),
      'utf8',
    );
    fs.writeFileSync(
      path.join(rawDir, 'chen_2020_molecular_clouds.tsv'),
      [
        'ID\tGLON\tGLAT\tr\td0',
        ' \tdeg\tdeg\tpc\tpc',
        '---\t---\t---\t---\t---',
        '12\t120.0\t5.0\t8.5\t450',
      ].join('\n'),
      'utf8',
    );

    const isolatedDir = path.join(tempRoot, 'overlays-isolated');
    const isolatedSummary = writeIsmStructuresOverlay(isolatedDir, { rawDir: '' });
    expect(isolatedSummary.structureCount).toBe(17);

    const omittedDir = path.join(tempRoot, 'overlays-omitted');
    const omittedSummary = writeIsmStructuresOverlay(omittedDir);
    expect(omittedSummary.structureCount).toBe(17);

    const ingestedDir = path.join(tempRoot, 'overlays-ingested');
    const ingestedSummary = writeIsmStructuresOverlay(ingestedDir, { rawDir });
    // 17 seed entries + Perseus (Zucker) + Molecular Cloud C12 (Chen); Taurus (Zucker) deduplicated against seed
    expect(ingestedSummary.structureCount).toBe(19);

    const rawBytes = fs.readFileSync(path.join(ingestedDir, 'ism-structures.json'));
    expect(ingestedSummary.bytes).toBe(rawBytes.length);

    const parsed: unknown = JSON.parse(rawBytes.toString('utf8'));
    expect(isIsmStructuresOverlay(parsed)).toBe(true);
    const overlay: IsmStructuresOverlay | null = isIsmStructuresOverlay(parsed) ? parsed : null;
    expect(overlay?.structures.slice(17).map((s) => s.id)).toEqual([
      'zucker-2020-perseus',
      'chen-2020-cloud-12',
    ]);
  });
});
