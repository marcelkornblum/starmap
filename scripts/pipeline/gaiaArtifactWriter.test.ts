import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import type { ExoplanetRecord, StellarComponent, SystemManifest, SystemSummaryNode } from '../../src/types/astro';
import type { GalaxyShardsIndexManifest } from '../../src/types/galaxyShards';
import type { GuideExamplesSeedFile } from '../../src/types/guideData';
import { decodeGalaxyField } from '../../src/utils/galaxyFieldCodec';
import { decodeGalaxyTile } from '../../src/utils/galaxyTileCodec';
import { writePipelineArtifacts } from './gaiaArtifactWriter';
import { buildSolSystemManifest } from './solAndSummary';

function makeMinimalStarFixtures(): {
  sectorMap: Map<string, SystemSummaryNode[]>;
  cataloguedSummaries: SystemSummaryNode[];
  allSystemManifests: SystemManifest[];
  starAliasesById: Map<string, string[]>;
} {
  const solManifest = buildSolSystemManifest();
  const seed = JSON.parse(
    fs.readFileSync(path.resolve(process.cwd(), 'data/seed/guide-examples.json'), 'utf8'),
  ) as GuideExamplesSeedFile;

  const manifestsById = new Map<string, SystemManifest>([['sol', solManifest]]);
  const ensureSystem = (sysId: string, name?: string): SystemManifest => {
    const existing = manifestsById.get(sysId);
    if (existing) return existing;
    const created: SystemManifest = {
      id: sysId,
      name: name ?? sysId,
      x: 3.6,
      y: 0.4,
      z: 0.1,
      dist: 3.62,
      sectorId: 'sector_0_0_0',
      stars: [
        {
          id: sysId,
          name: name ?? sysId,
          componentDesignation: 'A',
          spectralType: 'G8V',
          mag: 3.5,
          absmag: 5.7,
        },
      ],
      planets: [],
    };
    manifestsById.set(sysId, created);
    return created;
  };

  ensureSystem('gaia-2452378776434477184', 'Tau Ceti');

  const allItems = [
    ...Object.values(seed.starTypes).flat(),
    ...Object.values(seed.planetTypes).flat(),
    ...Object.values(seed.metricTypes).flat(),
    ...Object.values(seed.hazardTypes).flat(),
  ];

  for (const item of allItems) {
    if (item.entityId === 'sol' || item.systemId === 'sol') continue;
    const sysId = item.systemId ?? item.entityId;
    const manifest = ensureSystem(sysId, sysId === 'gaia-2452378776434477184' ? 'Tau Ceti' : sysId);
    if (item.systemId && item.entityId !== item.systemId) {
      if (item.entityId.startsWith(item.systemId + '-')) {
        if (!manifest.stars.some((s) => s.id === item.entityId)) {
          const starComp: StellarComponent = {
            id: item.entityId,
            name: item.entityId,
            componentDesignation: item.entityId.slice(-1).toUpperCase(),
            spectralType: 'M5V',
            mag: 11.1,
            absmag: 15.5,
          };
          manifest.stars.push(starComp);
        }
      } else if (!manifest.planets.some((p) => p.id === item.entityId)) {
        const planet: ExoplanetRecord = {
          id: item.entityId,
          name: item.entityId,
          letter: item.entityId.slice(-1),
          composition: 'terrestrial',
          massMearth: 3.9,
          radiusRearth: 1.5,
          equilibriumTempK: 300,
          orbit: {
            semiMajorAxis: 0.55,
            eccentricity: 0.05,
            inclination: 0,
            ascendingNode: 0,
            argumentOfPeriapsis: 0,
            meanAnomaly: 0,
            periodDays: 162,
          },
        };
        manifest.planets.push(planet);
      }
    }
  }

  const allSystemManifests = Array.from(manifestsById.values());
  const cataloguedSummaries: SystemSummaryNode[] = allSystemManifests.map((m) => ({
    id: m.id,
    name: m.name,
    x: m.x,
    y: m.y,
    z: m.z,
    dist: m.dist ?? Math.hypot(m.x, m.y, m.z),
    mag: m.stars[0]?.mag ?? 4.0,
    absmag: m.stars[0]?.absmag ?? 5.0,
    spect: m.stars[0]?.spectralType ?? 'G2V',
    ci: 0.65,
    starCount: m.stars.length,
    planetCount: m.planets.length,
    sectorId: m.sectorId ?? 'sector_0_0_0',
    hasHabitableCandidate: false,
    classification: 'star',
    confidence: 'confirmed',
  }));

  const sectorMap = new Map<string, SystemSummaryNode[]>([['sector_0_0_0', cataloguedSummaries]]);
  return {
    sectorMap,
    cataloguedSummaries,
    allSystemManifests,
    starAliasesById: new Map<string, string[]>([['sol', ['Sun']]]),
  };
}

describe('gaiaArtifactWriter', () => {
  const tempDirs: string[] = [];

  function makeTempDir(): string {
    const dir = fs.mkdtempSync(path.join('/tmp', 'starmap-test-writer-'));
    tempDirs.push(dir);
    return dir;
  }

  afterEach(() => {
    for (const dir of tempDirs.splice(0)) {
      if (fs.existsSync(dir)) {
        fs.rmSync(dir, { recursive: true, force: true });
      }
    }
  });

  it('emits hashed GALX v3 fields, GTIL v2 LOD 0/1/2 shards, hybrid details, and manifest in fixtureMode', () => {
    const dataDir = makeTempDir();
    const fixtures = makeMinimalStarFixtures();

    const result = writePipelineArtifacts({
      ...fixtures,
      options: {
        dataDir,
        partitionsDir: path.join(dataDir, 'partitions'),
        overlaysDir: path.join(dataDir, 'overlays'),
        summariesDir: path.join(dataDir, 'summaries'),
        detailsDir: path.join(dataDir, 'details'),
        searchDir: path.join(dataDir, 'search'),
        compactFormat: true,
        fixtureMode: true,
        cantatGaudinPath: '',
        harrisGlobularsPath: '',
        atnfPulsarsPath: '',
        openNgcPath: '',
        mpcPhaPath: '',
        mpcDistantPath: '',
        mpcCometsPath: '',
      },
    });

    expect(result.galacticCount).toBeGreaterThan(0);
    expect(result.solarBodiesCount).toBeGreaterThan(0);

    const manifestPath = path.join(dataDir, 'manifest.json');
    expect(fs.existsSync(manifestPath)).toBe(true);
    const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8')) as {
      v: number;
      files: Record<string, string>;
    };
    expect(manifest.files['galaxy/macro-disc-density.bin']).toBeDefined();
    expect(manifest.files['galaxy/local-tomography-density.bin']).toBeDefined();
    expect(manifest.files['galaxy/shards/index.json']).toBeDefined();
    expect(manifest.files['details/sol-primary.json']).toBeDefined();
    expect(manifest.files['details/routing.json']).toBeDefined();
    expect(manifest.files['details/sectors/sector_0_0_0.json']).toBeDefined();
    expect(manifest.files['search/startup.json']).toBeDefined();

    const macroBytes = fs.readFileSync(path.join(dataDir, manifest.files['galaxy/macro-disc-density.bin']!));
    const localBytes = fs.readFileSync(path.join(dataDir, manifest.files['galaxy/local-tomography-density.bin']!));
    expect(decodeGalaxyField(macroBytes).version).toBe(3);
    expect(decodeGalaxyField(localBytes).version).toBe(3);

    const shardsManifest = JSON.parse(
      fs.readFileSync(path.join(dataDir, manifest.files['galaxy/shards/index.json']!), 'utf8'),
    ) as GalaxyShardsIndexManifest;
    expect(shardsManifest.tiles.length).toBeGreaterThan(0);
    const firstTileRel = manifest.files[shardsManifest.tiles[0]!.logicalPath]!;
    const decodedTile = decodeGalaxyTile(fs.readFileSync(path.join(dataDir, firstTileRel)));
    expect(decodedTile.lod).toBe(shardsManifest.tiles[0]!.lod);
  });

  it('stages empirical builds before cleaning dataDir so failed empirical runs leave pre-existing files untouched', () => {
    const dataDir = makeTempDir();
    const galaxyDir = path.join(dataDir, 'galaxy');
    const structuresDir = path.join(dataDir, 'details', 'structures');
    fs.mkdirSync(galaxyDir, { recursive: true });
    fs.mkdirSync(structuresDir, { recursive: true });

    const existingMacroPath = path.join(galaxyDir, 'macro-disc-density.deadbeef.bin');
    const existingStructurePath = path.join(structuresDir, '0.deadbeef.json');
    const existingManifestPath = path.join(dataDir, 'manifest.json');
    fs.writeFileSync(existingMacroPath, Buffer.from([1, 2, 3, 4]));
    fs.writeFileSync(existingStructurePath, '{"v":2,"i":"0","c":0,"d":{}}');
    fs.writeFileSync(existingManifestPath, '{"v":2,"files":{}}');

    const fixtures = makeMinimalStarFixtures();
    expect(() =>
      writePipelineArtifacts({
        ...fixtures,
        options: {
          dataDir,
          partitionsDir: path.join(dataDir, 'partitions'),
          overlaysDir: path.join(dataDir, 'overlays'),
          summariesDir: path.join(dataDir, 'summaries'),
          detailsDir: path.join(dataDir, 'details'),
          searchDir: path.join(dataDir, 'search'),
          compactFormat: true,
          fixtureMode: false,
          empiricalGalaxyPaths: {
            vergelyLallementVotPath: path.join(dataDir, 'missing-lallement.vot'),
          },
        },
      }),
    ).toThrow();

    expect(fs.existsSync(existingMacroPath)).toBe(true);
    expect(fs.existsSync(existingStructurePath)).toBe(true);
    expect(fs.existsSync(existingManifestPath)).toBe(true);
  });
});
