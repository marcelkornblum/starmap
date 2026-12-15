import type {
  SystemManifest,
  SystemSummaryNode,
} from '../../src/types/astro';
import type {
  GalacticStructureRecord,
  SolarSystemBodyRecord,
} from '../../src/types/astroStructures';
import type { GalaxyRegionRecord } from '../../src/types/galaxyField';
import { COMPACT_SCHEMA_VERSION } from '../../src/utils/compactDataConstants';
import type {
  CompactSearchEntry,
  SearchIndexEnvelope,
} from '../../src/utils/compactDataTypes';
import { toUrlSlug } from '../../src/utils/datasetLayerSlugs';
import {
  indexExoplanets,
  indexGalaxyRegions,
  indexStarSystems,
  indexStructures,
  resolveGalaxyRegionOverrideIds,
} from './searchEntryIndexers';
import { indexSolarBodies } from './solarSearchIndexer';

export function buildSearchIndexEnvelope(
  id: string,
  name: string,
  entries: CompactSearchEntry[],
  timestamp: string,
): SearchIndexEnvelope {
  return {
    v: COMPACT_SCHEMA_VERSION,
    i: id,
    n: name,
    c: entries.length,
    t: timestamp,
    d: entries,
  };
}

function stripSearchAliases(entry: CompactSearchEntry): CompactSearchEntry {
  if (entry.a === undefined) {
    return entry;
  }
  const { a: _omitted, ...rest } = entry;
  return rest;
}

function dedupeSearchEntriesById(entries: CompactSearchEntry[]): CompactSearchEntry[] {
  const seen = new Set<string>();
  const deduped: CompactSearchEntry[] = [];
  for (const entry of entries) {
    if (seen.has(entry.i)) continue;
    seen.add(entry.i);
    deduped.push(entry);
  }
  return deduped;
}

export function buildSearchIndices(
  input: {
    systems: SystemSummaryNode[];
    manifests: SystemManifest[];
    structures: GalacticStructureRecord[];
    solarBodies: SolarSystemBodyRecord[];
    galaxyRegions?: readonly GalaxyRegionRecord[];
    starAliasesById?: Map<string, string[]>;
    layerEntries?: CompactSearchEntry[];
    referencedLayerIds?: ReadonlySet<string>;
  },
  generatedAt = '2026-01-01T00:00:00.000Z',
): {
  startup: SearchIndexEnvelope;
  core: SearchIndexEnvelope;
  stars: SearchIndexEnvelope;
  planets: SearchIndexEnvelope;
  structures: SearchIndexEnvelope;
  minorBodies: SearchIndexEnvelope;
  layers: SearchIndexEnvelope;
} {
  const nowIso = generatedAt;
  const coreEntries: CompactSearchEntry[] = [];
  const starsEntries: CompactSearchEntry[] = [];
  const planetsEntries: CompactSearchEntry[] = [];
  const structuresEntries: CompactSearchEntry[] = [];
  const minorBodiesEntries: CompactSearchEntry[] = [];
  const layerEntries: CompactSearchEntry[] = input.layerEntries ? [...input.layerEntries] : [];
  const galaxyRegions = input.galaxyRegions ?? [];
  const galaxyRegionOverrideIds = resolveGalaxyRegionOverrideIds(galaxyRegions);

  indexStarSystems(input.systems, input.starAliasesById, coreEntries, starsEntries);
  indexExoplanets(input.manifests, input.starAliasesById, coreEntries, planetsEntries);
  indexSolarBodies(input.solarBodies, coreEntries, planetsEntries, minorBodiesEntries);
  indexStructures(input.structures, coreEntries, structuresEntries, galaxyRegionOverrideIds);
  if (galaxyRegions.length > 0) {
    indexGalaxyRegions(galaxyRegions, input.structures, structuresEntries, coreEntries);
  }

  for (const layerEntry of layerEntries) {
    coreEntries.push(layerEntry);
  }

  const uniqueCoreEntries = dedupeSearchEntriesById(coreEntries);
  const uniqueStructuresEntries = dedupeSearchEntriesById(structuresEntries);

  const startupEntries: CompactSearchEntry[] = [];
  const seenStartupIds = new Set<string>();
  const addStartupEntry = (entry: CompactSearchEntry) => {
    if (seenStartupIds.has(entry.i)) return;
    seenStartupIds.add(entry.i);
    startupEntries.push(stripSearchAliases(entry));
  };

  const isReferencedByLayer = (entry: CompactSearchEntry): boolean => {
    const refs = input.referencedLayerIds;
    if (!refs || refs.size === 0) return false;
    if (refs.has(entry.i)) return true;
    const idSlug = toUrlSlug(entry.i);
    if (idSlug && refs.has(idSlug)) return true;
    const nameSlug = toUrlSlug(entry.n);
    if (nameSlug && refs.has(nameSlug)) return true;
    if (entry.a) {
      for (const token of entry.a.split(' ')) {
        if (token && refs.has(token)) return true;
      }
    }
    return false;
  };

  for (const entry of starsEntries) {
    if (entry.h === 1 || isReferencedByLayer(entry)) {
      addStartupEntry(entry);
    }
  }
  for (const entry of planetsEntries) {
    if (entry.h === 1 || isReferencedByLayer(entry)) {
      addStartupEntry(entry);
    }
  }
  for (const entry of minorBodiesEntries) {
    if (
      (entry.h === 1 && (Boolean(entry.o) || entry.u === 'construct')) ||
      isReferencedByLayer(entry)
    ) {
      addStartupEntry(entry);
    }
  }
  for (const entry of uniqueStructuresEntries) {
    if (isReferencedByLayer(entry)) {
      addStartupEntry(entry);
    }
  }
  for (const entry of layerEntries) {
    addStartupEntry(entry);
  }

  return {
    startup: buildSearchIndexEnvelope('search-startup', 'Starmap Startup Focus & Layers Index', startupEntries, nowIso),
    core: buildSearchIndexEnvelope('search-core', 'Starmap Core Search Index', uniqueCoreEntries, nowIso),
    stars: buildSearchIndexEnvelope('search-stars', 'Stars & Stellar Systems Search Index', starsEntries, nowIso),
    planets: buildSearchIndexEnvelope('search-planets', 'Planets, Exoplanets & Moons Search Index', planetsEntries, nowIso),
    structures: buildSearchIndexEnvelope('search-structures', 'Galactic Structures & Deep Sky Search Index', uniqueStructuresEntries, nowIso),
    minorBodies: buildSearchIndexEnvelope('search-minor-bodies', 'Solar System Minor Bodies Search Index', minorBodiesEntries, nowIso),
    layers: buildSearchIndexEnvelope('search-layers', 'Curated Layers & Canons Search Index', layerEntries, nowIso),
  };
}
