import fs from 'node:fs';
import path from 'node:path';
import type {
  SystemManifest,
  SystemSummaryNode,
} from '../../src/types/astro';
import type { SectorPartitionManifest } from '../../src/types/astroCoordinates';
import type {
  GalacticStructureRecord,
  SolarSystemBodyRecord,
} from '../../src/types/astroStructures';
import { LAYER_MANIFESTS } from '../../content/layers';
import { encodeBinarySector } from '../../src/utils/binarySectorCodec';
import { COMPACT_SCHEMA_VERSION } from '../../src/utils/compactDataConstants';
import { ALL_EMPIRICAL_GALAXY_SOURCES_MASK } from '../../src/utils/galaxyFieldCodec';
import { buildHybridSummariesAndDetails } from './compactDataEncoder';
import { buildSearchIndices } from './searchIndexBuilder';
import {
  buildEntityAnnotationBuckets,
  buildLayerIndexManifest,
  encodeLayerManifest,
} from './datasetLayerEncoder';
import {
  applyResolvedNamesToLayers,
  buildSearchEntriesFromLayers,
  collectUnresolvedLayerTargets,
} from './datasetLayerSearchBuilder';
import { DEFAULT_SECTOR_SIZE_PC, getSectorBounds } from '../../src/utils/sectorMath';
import { loadAllGalacticStructures } from './galacticStructures';
import {
  DEFAULT_EMPIRICAL_GALAXY_SOURCE_PATHS,
  type EmpiricalGalaxySourcePaths,
} from './surveys/surveyPaths';
import { buildEmpiricalGalaxyFields } from './galaxyField';
import { buildSyntheticFixtureGalaxyArtifacts } from './fixtures/syntheticGalaxyFixtures';
import {
  buildGalaxySpatialShards,
  consolidateGalacticAndIsmCatalog,
} from './galaxyShards';
import { resolveBuildTimestampIso } from './seedCatalogs';
import { loadAllSolarSystemBodies } from './solarBodies';
import { buildSolSystemManifest } from './solAndSummary';
import { writeGuideAndBaselinesArtifacts } from './guideAndBaselinesEmitter';
import {
  cleanStaleDataArtifacts,
  writeHashedDataManifest,
} from './dataManifestWriter';
import type { BuildPipelineOptions } from './types';

export interface WritePipelineArtifactsParams {
  options?: BuildPipelineOptions;
  sectorMap: Map<string, SystemSummaryNode[]>;
  cataloguedSummaries: SystemSummaryNode[];
  allSystemManifests: SystemManifest[];
  starAliasesById: Map<string, string[]>;
  multiStarConsolidationResult?: {
    consolidatedCount: number;
    totalSystemsReduced: number;
    absorbedIdToPrimary: Map<string, { id: string; name: string }>;
  };
}

const MAX_STARTUP_SEARCH_BYTES = 1_572_864;

function cleanDirMatchingExtensions(dirPath: string, extensions: readonly string[]): void {
  if (!fs.existsSync(dirPath)) return;
  for (const entry of fs.readdirSync(dirPath, { withFileTypes: true })) {
    if (entry.isFile() && extensions.some((ext) => entry.name.endsWith(ext))) {
      fs.unlinkSync(path.join(dirPath, entry.name));
    }
  }
}

function writeGalaxyOutputs(
  resolvedDataDir: string,
  payload: {
    readonly macroBuffer: Uint8Array;
    readonly localBuffer: Uint8Array;
    readonly shardsIndexJson: string;
    readonly tileBuffers: ReadonlyMap<string, Uint8Array>;
  },
): void {
  const galaxyDir = path.join(resolvedDataDir, 'galaxy');
  const shardsDir = path.join(galaxyDir, 'shards');
  fs.mkdirSync(galaxyDir, { recursive: true });
  fs.mkdirSync(shardsDir, { recursive: true });
  cleanDirMatchingExtensions(galaxyDir, ['.bin', '.json']);
  cleanDirMatchingExtensions(shardsDir, ['.bin', '.json']);

  fs.writeFileSync(path.join(resolvedDataDir, 'galaxy/macro-disc-density.bin'), payload.macroBuffer);
  fs.writeFileSync(path.join(resolvedDataDir, 'galaxy/local-tomography-density.bin'), payload.localBuffer);
  fs.writeFileSync(path.join(resolvedDataDir, 'galaxy/shards/index.json'), payload.shardsIndexJson, 'utf-8');
  for (const [logicalPath, buffer] of payload.tileBuffers.entries()) {
    const outPath = path.join(resolvedDataDir, logicalPath);
    fs.mkdirSync(path.dirname(outPath), { recursive: true });
    fs.writeFileSync(outPath, buffer);
  }
}

export function writePipelineArtifacts(params: WritePipelineArtifactsParams): {
  galacticCount: number;
  solarBodiesCount: number;
} {
  const {
    options, sectorMap, cataloguedSummaries, allSystemManifests, starAliasesById,
    multiStarConsolidationResult,
  } = params;

  console.log('Writing partitions, shards, and multi-layer overlays...');
  const nowIso = resolveBuildTimestampIso();
  const referencedLayerIds = new Set<string>();
  for (const layer of LAYER_MANIFESTS) {
    for (const entry of Object.values(layer.entries)) {
      referencedLayerIds.add(entry.targetId);
      if (entry.systemId) referencedLayerIds.add(entry.systemId);
      if (entry.parentBodyId) referencedLayerIds.add(entry.parentBodyId);
    }
  }

  // 1. Stage empirical galaxy fields, catalog consolidation, spatial shards, and Solar bodies in memory
  // before deleting or overwriting any existing public/data/ artefacts.
  let galacticCount = 0;
  let allStructures: GalacticStructureRecord[] = [];
  let galaxyWritePayload: {
    readonly macroBuffer: Uint8Array;
    readonly localBuffer: Uint8Array;
    readonly shardsIndexJson: string;
    readonly tileBuffers: ReadonlyMap<string, Uint8Array>;
  } | null = null;

  if (options?.dataDir && options.fixtureMode !== true) {
    const empiricalPaths: EmpiricalGalaxySourcePaths = {
      ...DEFAULT_EMPIRICAL_GALAXY_SOURCE_PATHS,
      ...options.empiricalGalaxyPaths,
    };
    const fieldsResult = buildEmpiricalGalaxyFields(empiricalPaths);
    if (fieldsResult.sourceDigestBitmask !== ALL_EMPIRICAL_GALAXY_SOURCES_MASK) {
      throw new Error(
        `Incomplete empirical galaxy fields bitmask: 0x${fieldsResult.sourceDigestBitmask.toString(16)}`,
      );
    }
    const consolidated = consolidateGalacticAndIsmCatalog({
      structurePaths: options,
      empiricalPaths,
      layerReferencedIds: referencedLayerIds,
      enforceEmpiricalAssertions: true,
    });
    const shards = buildGalaxySpatialShards({
      hulls: consolidated.hulls,
      totalEntities: consolidated.structures.length,
      sourceDigestBitmask: fieldsResult.sourceDigestBitmask,
      generatedAt: nowIso,
    });
    galaxyWritePayload = {
      macroBuffer: fieldsResult.macroBuffer,
      localBuffer: fieldsResult.localBuffer,
      shardsIndexJson: JSON.stringify(shards.manifest),
      tileBuffers: shards.tileBuffers,
    };
    allStructures = consolidated.structures;
    galacticCount = allStructures.length;
  } else if (options?.dataDir && options.fixtureMode === true) {
    allStructures = loadAllGalacticStructures(options);
    galacticCount = allStructures.length;
    const fixtureGalaxy = buildSyntheticFixtureGalaxyArtifacts({
      structures: allStructures,
      generatedAt: nowIso,
    });
    galaxyWritePayload = {
      macroBuffer: fixtureGalaxy.macroBuffer,
      localBuffer: fixtureGalaxy.localBuffer,
      shardsIndexJson: JSON.stringify(fixtureGalaxy.manifest),
      tileBuffers: fixtureGalaxy.tileBuffers,
    };
  } else if (options?.overlaysDir || options?.detailsDir || options?.searchDir) {
    allStructures = loadAllGalacticStructures(options);
    galacticCount = allStructures.length;
  }

  let solarBodiesCount = 0;
  let primarySolarBodies: SolarSystemBodyRecord[] = [];
  let minorSolarBodies: SolarSystemBodyRecord[] = [];
  let allSolarBodies: SolarSystemBodyRecord[] = [];
  if (options?.detailsDir || options?.searchDir || options?.overlaysDir || options?.dataDir) {
    const { primaryBodies, phaAsteroids, distantAsteroids, comets } = loadAllSolarSystemBodies(options);
    primarySolarBodies = primaryBodies;
    minorSolarBodies = [...phaAsteroids, ...distantAsteroids, ...comets];
    allSolarBodies = [...primarySolarBodies, ...minorSolarBodies];
    solarBodiesCount = allSolarBodies.length;
  }

  const hybrid =
    options?.summariesDir || options?.detailsDir
      ? buildHybridSummariesAndDetails({
          systems: cataloguedSummaries,
          manifests: allSystemManifests,
          structures: allStructures,
          primarySolarBodies,
          minorSolarBodies,
        })
      : null;

  const realNames = new Map<string, string>();
  for (const sys of cataloguedSummaries) realNames.set(sys.id, sys.name);
  for (const man of allSystemManifests) for (const pl of man.planets) realNames.set(pl.id, pl.name);
  for (const st of allStructures) realNames.set(st.id, st.name);
  for (const body of allSolarBodies) realNames.set(body.id, body.name);
  if (multiStarConsolidationResult) {
    for (const [absorbedId, prim] of multiStarConsolidationResult.absorbedIdToPrimary.entries()) {
      realNames.set(absorbedId, prim.name);
    }
  }

  const layersWithResolvedNames = applyResolvedNamesToLayers(LAYER_MANIFESTS, realNames);
  const unresolvedTargets = collectUnresolvedLayerTargets(LAYER_MANIFESTS, realNames);
  if (unresolvedTargets.length > 0) {
    console.warn(`[layers] Warning: ${unresolvedTargets.length} layer entries have neither inUniverseName nor a resolved real-sky name:`, unresolvedTargets);
  }

  const stagedSearch = (() => {
    if (!options?.searchDir) return null;
    const coordsById = new Map<string, [number, number, number]>();
    for (const sys of cataloguedSummaries) coordsById.set(sys.id, [sys.x, sys.y, sys.z]);
    for (const man of allSystemManifests) for (const pl of man.planets) coordsById.set(pl.id, [man.x, man.y, man.z]);
    for (const st of allStructures) coordsById.set(st.id, [st.x, st.y, st.z]);
    const layerEntries = buildSearchEntriesFromLayers(layersWithResolvedNames, coordsById, realNames);

    const indices = buildSearchIndices({
      systems: cataloguedSummaries, manifests: allSystemManifests,
      structures: allStructures, solarBodies: allSolarBodies,
      starAliasesById, layerEntries, referencedLayerIds,
    }, nowIso);

    const startupJson = JSON.stringify(indices.startup);
    const startupBytes = Buffer.byteLength(startupJson, 'utf8');
    if (startupBytes > MAX_STARTUP_SEARCH_BYTES) {
      throw new Error(
        `search/startup.json size ${startupBytes} bytes exceeds strict budget (${MAX_STARTUP_SEARCH_BYTES} bytes)`,
      );
    }
    return { indices, startupJson };
  })();

  // 2. Clean stale artefacts only after all empirical & in-memory staging checks succeed
  if (options?.dataDir) {
    cleanStaleDataArtifacts(path.resolve(options.dataDir));
  }

  // 3. Write spatial sector partitions (Binary .bin ONLY)
  if (options?.partitionsDir) {
    const dir = path.resolve(options.partitionsDir);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    for (const entry of fs.readdirSync(dir)) {
      if (entry.endsWith('.json')) fs.unlinkSync(path.join(dir, entry));
    }

    for (const [sectorId, systems] of sectorMap.entries()) {
      const bounds = getSectorBounds(sectorId, DEFAULT_SECTOR_SIZE_PC) || {
        min: { x: 0, y: 0, z: 0 }, max: { x: 0, y: 0, z: 0 },
      };
      const manifest: SectorPartitionManifest = { sectorId, bounds, count: systems.length, systems };
      fs.writeFileSync(path.join(dir, `${sectorId}.bin`), encodeBinarySector(manifest));
    }
  }

  // 4. Write GALX v3 fields and GTIL v2 spatial shards
  if (options?.dataDir && galaxyWritePayload) {
    writeGalaxyOutputs(path.resolve(options.dataDir), galaxyWritePayload);
  }

  // 5. Write hybrid spatial + domain shards for summaries/ and details/
  if (hybrid) {
    if (options?.summariesDir) {
      const dir = path.resolve(options.summariesDir);
      if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
      cleanDirMatchingExtensions(dir, ['.json']);
      for (const [sectorId, env] of hybrid.summariesBySector.entries()) {
        fs.writeFileSync(path.join(dir, `${sectorId}.json`), JSON.stringify(env), 'utf-8');
      }
    }

    if (options?.detailsDir) {
      const dir = path.resolve(options.detailsDir);
      const sectorsDir = path.join(dir, 'sectors');
      const minorDir = path.join(dir, 'sol-minor');
      const structuresDir = path.join(dir, 'structures');
      fs.mkdirSync(sectorsDir, { recursive: true });
      fs.mkdirSync(minorDir, { recursive: true });
      fs.mkdirSync(structuresDir, { recursive: true });

      cleanDirMatchingExtensions(dir, ['.json']);
      cleanDirMatchingExtensions(sectorsDir, ['.json']);
      cleanDirMatchingExtensions(minorDir, ['.json']);
      cleanDirMatchingExtensions(structuresDir, ['.json']);

      for (const [sectorId, env] of hybrid.detailSectorsBySector.entries()) {
        fs.writeFileSync(path.join(sectorsDir, `${sectorId}.json`), JSON.stringify(env), 'utf-8');
      }
      fs.writeFileSync(path.join(dir, 'sol-primary.json'), JSON.stringify(hybrid.solPrimary), 'utf-8');
      for (const [bucket, env] of hybrid.solMinorByBucket.entries()) {
        fs.writeFileSync(path.join(minorDir, `${bucket}.json`), JSON.stringify(env), 'utf-8');
      }
      for (const [bucket, env] of hybrid.structuresByBucket.entries()) {
        fs.writeFileSync(path.join(structuresDir, `${bucket}.json`), JSON.stringify(env), 'utf-8');
      }
      fs.writeFileSync(path.join(dir, 'routing.json'), JSON.stringify(hybrid.routing), 'utf-8');
    }
  }

  // 6. Write Dataset Layer Shards & By-Entity Annotations
  if (options?.overlaysDir) {
    const layersDir = path.join(path.resolve(options.overlaysDir), 'layers');
    if (!fs.existsSync(layersDir)) fs.mkdirSync(layersDir, { recursive: true });
    fs.writeFileSync(path.join(layersDir, 'index.json'), JSON.stringify(buildLayerIndexManifest(layersWithResolvedNames)), 'utf-8');
    for (const layer of layersWithResolvedNames) {
      fs.writeFileSync(path.join(layersDir, `${layer.layerId}.json`), JSON.stringify(encodeLayerManifest(layer)), 'utf-8');
    }

    const byEntityDir = path.join(layersDir, 'by-entity');
    if (!fs.existsSync(byEntityDir)) fs.mkdirSync(byEntityDir, { recursive: true });
    const annotationBuckets = buildEntityAnnotationBuckets(layersWithResolvedNames);
    for (let bucketIndex = 0; bucketIndex < 36; bucketIndex++) {
      const bucket = bucketIndex.toString(36);
      const entities = annotationBuckets[bucket] ?? {};
      fs.writeFileSync(path.join(byEntityDir, `${bucket}.json`), JSON.stringify({ v: COMPACT_SCHEMA_VERSION, i: bucket, c: Object.keys(entities).length, d: entities }), 'utf-8');
    }
  }

  // 7. Write Dual-Tier, Category-Sharded & Prefix-Bucketed Search Indices
  if (options?.searchDir && stagedSearch) {
    const dir = path.resolve(options.searchDir);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    cleanDirMatchingExtensions(dir, ['.json']);

    fs.writeFileSync(path.join(dir, 'startup.json'), stagedSearch.startupJson, 'utf-8');
    const indexFiles: [string, unknown][] = [
      ['core.json', stagedSearch.indices.core],
      ['stars.json', stagedSearch.indices.stars],
      ['planets.json', stagedSearch.indices.planets],
      ['structures.json', stagedSearch.indices.structures],
      ['minor-bodies.json', stagedSearch.indices.minorBodies],
      ['layers.json', stagedSearch.indices.layers],
    ];
    for (const [file, val] of indexFiles) {
      fs.writeFileSync(path.join(dir, file), JSON.stringify(val), 'utf-8');
    }
    for (const [bucket, env] of stagedSearch.indices.galacticCatalogByBucket.entries()) {
      fs.writeFileSync(path.join(dir, `galactic-catalog.${bucket}.json`), JSON.stringify(env), 'utf-8');
    }
  }

  // 8. Write reference-baselines.json and guide-examples.json, then content-hash active shards into manifest.json
  if (options?.dataDir) {
    const resolvedDataDir = path.resolve(options.dataDir);
    const solManifest =
      allSystemManifests.find((m) => m.id === 'sol') ?? buildSolSystemManifest();
    writeGuideAndBaselinesArtifacts({
      outDir: resolvedDataDir,
      solManifest,
      solarBodies: allSolarBodies,
      allSummaries: cataloguedSummaries,
      systemManifests: allSystemManifests,
      generatedAt: nowIso,
    });
    writeHashedDataManifest(resolvedDataDir, nowIso);
  }

  return { galacticCount, solarBodiesCount };
}
