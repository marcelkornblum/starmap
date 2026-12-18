import type {
  SystemManifest,
  SystemSummaryNode,
} from '../../src/types/astro';
import type {
  GalacticStructureRecord,
  SolarSystemBodyRecord,
} from '../../src/types/astroStructures';
import {
  ALL_36_BUCKETS,
  COMPACT_SCHEMA_VERSION,
} from '../../src/utils/compactDataConstants';
import type {
  CompactSearchEntry,
  SearchIndexEnvelope,
} from '../../src/utils/compactDataTypes';
import { toUrlSlug } from '../../src/utils/datasetLayerSlugs';
import { normalizeCleanKey } from '../../src/utils/nomenclature';
import {
  indexExoplanets,
  indexStarSystems,
  indexStructures,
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

export function getGalacticCatalogPrefixBucket(value: string): string {
  const clean = normalizeCleanKey(value);
  return clean[0] ?? '0';
}

function collectEntryPrefixBuckets(entry: CompactSearchEntry): Set<string> {
  const buckets = new Set<string>();
  buckets.add(getGalacticCatalogPrefixBucket(entry.n));
  buckets.add(getGalacticCatalogPrefixBucket(entry.i));
  if (entry.a) {
    for (const token of entry.a.split(' ')) {
      const lead = token[0];
      if (lead && /^[0-9a-z]$/.test(lead)) {
        buckets.add(lead);
      }
    }
  }
  return buckets;
}

export function buildSearchIndices(
  input: {
    systems: SystemSummaryNode[];
    manifests: SystemManifest[];
    structures: GalacticStructureRecord[];
    solarBodies: SolarSystemBodyRecord[];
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
  galacticCatalogByBucket: Map<string, SearchIndexEnvelope>;
} {
  const nowIso = generatedAt;
  const coreEntries: CompactSearchEntry[] = [];
  const starsEntries: CompactSearchEntry[] = [];
  const planetsEntries: CompactSearchEntry[] = [];
  const structuresEntries: CompactSearchEntry[] = [];
  const galacticCatalogEntries: CompactSearchEntry[] = [];
  const minorBodiesEntries: CompactSearchEntry[] = [];
  const layerEntries: CompactSearchEntry[] = input.layerEntries ? [...input.layerEntries] : [];

  indexStarSystems(input.systems, input.starAliasesById, coreEntries, starsEntries);
  indexExoplanets(input.manifests, input.starAliasesById, coreEntries, planetsEntries);
  indexSolarBodies(input.solarBodies, coreEntries, planetsEntries, minorBodiesEntries);
  indexStructures(input.structures, coreEntries, structuresEntries, galacticCatalogEntries);

  for (const layerEntry of layerEntries) {
    coreEntries.push(layerEntry);
  }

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
  for (const entry of structuresEntries) {
    if (
      isReferencedByLayer(entry) ||
      entry.i === 'local-bubble' ||
      entry.i === 'radcliffe-wave'
    ) {
      addStartupEntry(entry);
    }
  }
  for (const entry of layerEntries) {
    addStartupEntry(entry);
  }

  const bucketLists = new Map<string, CompactSearchEntry[]>();
  for (const bucket of ALL_36_BUCKETS) {
    bucketLists.set(bucket, []);
  }
  for (const entry of galacticCatalogEntries) {
    for (const bucket of collectEntryPrefixBuckets(entry)) {
      bucketLists.get(bucket)?.push(entry);
    }
  }

  const galacticCatalogByBucket = new Map<string, SearchIndexEnvelope>();
  for (const bucket of ALL_36_BUCKETS) {
    const entries = bucketLists.get(bucket) ?? [];
    galacticCatalogByBucket.set(
      bucket,
      buildSearchIndexEnvelope(
        `search-galactic-catalog-${bucket}`,
        `Galactic Structures Catalog (${bucket.toUpperCase()})`,
        entries,
        nowIso,
      ),
    );
  }

  return {
    startup: buildSearchIndexEnvelope('search-startup', 'Starmap Startup Focus & Layers Index', startupEntries, nowIso),
    core: buildSearchIndexEnvelope('search-core', 'Starmap Core Search Index', coreEntries, nowIso),
    stars: buildSearchIndexEnvelope('search-stars', 'Stars & Stellar Systems Search Index', starsEntries, nowIso),
    planets: buildSearchIndexEnvelope('search-planets', 'Planets, Exoplanets & Moons Search Index', planetsEntries, nowIso),
    structures: buildSearchIndexEnvelope('search-structures', 'Galactic Structures & Deep Sky Search Index', structuresEntries, nowIso),
    minorBodies: buildSearchIndexEnvelope('search-minor-bodies', 'Solar System Minor Bodies Search Index', minorBodiesEntries, nowIso),
    layers: buildSearchIndexEnvelope('search-layers', 'Curated Layers & Canons Search Index', layerEntries, nowIso),
    galacticCatalogByBucket,
  };
}
