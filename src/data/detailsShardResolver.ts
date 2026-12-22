import { COMPACT_SOLAR_BODY_TAG, SOL_REFERENCE_TARGET } from '../config/referenceTargets';
import type { ExoplanetRecord, SystemManifest } from '../types/astro';
import type {
  GalacticStructureRecord,
  SolarSystemBodyRecord,
} from '../types/astroStructures';
import { decodeSystemManifest, getShardKey } from '../utils/compactDataCodec';
import type { CompactDetailRecord } from '../utils/compactDataTypes';
import {
  decodeGalacticStructure,
  decodeSolarSystemBody,
} from '../utils/compactEntityDecoder';
import { formatSectorId } from '../utils/sectorMath';
import { fetchDetailsRoutingTable } from './detailsRouting';
import { getCachedSummaryNode } from './detailsSummaryCache';
import {
  fetchGalacticCatalogPrefixShard,
  fetchSearchShard,
  getCachedSearchEntryById,
  resolveGalacticCatalogBucketForQuery,
} from './searchRepository';

export type DetailRecordKind = 'system' | 'structure' | 'solar-body' | 'minor-body';

export interface DetailRecordLookup {
  readonly id: string;
  readonly kind?: DetailRecordKind;
}

export type DecodedDetailRecord =
  | { readonly kind: 'system'; readonly record: SystemManifest }
  | { readonly kind: 'structure'; readonly record: GalacticStructureRecord }
  | { readonly kind: 'solar-body'; readonly record: SolarSystemBodyRecord };

export const SECTOR_SHARD_PREFIX = 'details/sectors/';
export const SOL_PRIMARY_SHARD = 'details/sol-primary.json';

export const resolveStructureShardPath = (id: string): string =>
  `details/structures/${getShardKey(id)}.json`;

export const resolveMinorBodyShardPath = (id: string): string =>
  `details/sol-minor/${getShardKey(id)}.json`;

export function extractSectorIdFromShardPath(shardPath: string): string | undefined {
  if (!shardPath.startsWith(SECTOR_SHARD_PREFIX) || !shardPath.endsWith('.json')) {
    return undefined;
  }
  return shardPath.slice(SECTOR_SHARD_PREFIX.length, -'.json'.length);
}

/**
 * Pure decoder converting a `CompactDetailRecord` into its strongly-typed domain representation.
 */
export const decodeDetailRecord = (
  compact: CompactDetailRecord,
  id: string,
  fallbackSectorId?: string,
): DecodedDetailRecord => {
  if (compact.t === 'str') {
    return { kind: 'structure', record: decodeGalacticStructure(compact, id) };
  }
  if (compact.t === COMPACT_SOLAR_BODY_TAG) {
    return { kind: 'solar-body', record: decodeSolarSystemBody(compact, id) };
  }
  return { kind: 'system', record: decodeSystemManifest(compact, id, fallbackSectorId) };
};

export function findCachedExoplanet(
  sysDetail: DecodedDetailRecord | undefined,
  planetId: string,
): ExoplanetRecord | undefined {
  if (sysDetail?.kind !== 'system') {
    return undefined;
  }
  return sysDetail.record.planets.find((p) => p.id === planetId);
}

/**
 * Resolves a detail shard path synchronously from explicit `kind`, cached summary nodes,
 * or cached search entries without relying on ID prefix lists.
 */
export function resolveFastDetailShardPath(lookup: DetailRecordLookup): string | undefined {
  const { id, kind } = lookup;
  if (kind === 'structure') {
    return resolveStructureShardPath(id);
  }
  if (kind === 'minor-body') {
    return resolveMinorBodyShardPath(id);
  }
  if (kind === 'solar-body') {
    return SOL_PRIMARY_SHARD;
  }

  const cachedSummary = getCachedSummaryNode(id);
  if (cachedSummary) {
    return `${SECTOR_SHARD_PREFIX}${cachedSummary.sectorId}.json`;
  }

  const searchEntry = getCachedSearchEntryById(id);
  if (!searchEntry) {
    return undefined;
  }

  if (searchEntry.k === undefined || searchEntry.k === 1) {
    if (searchEntry.p) {
      const sectorId = formatSectorId(searchEntry.p[0], searchEntry.p[1], searchEntry.p[2]);
      return `${SECTOR_SHARD_PREFIX}${sectorId}.json`;
    }
    if (searchEntry.h === 1 || id === SOL_REFERENCE_TARGET.id) {
      return `${SECTOR_SHARD_PREFIX}${formatSectorId(0, 0, 0)}.json`;
    }
  } else if (searchEntry.k === 2) {
    if (searchEntry.s === SOL_REFERENCE_TARGET.id || searchEntry.h === 1) {
      return SOL_PRIMARY_SHARD;
    }
  } else if (searchEntry.k === 3 || searchEntry.k === 4 || searchEntry.k === 6) {
    return searchEntry.B === 1 ? resolveMinorBodyShardPath(id) : SOL_PRIMARY_SHARD;
  } else if (searchEntry.k === 5) {
    return resolveStructureShardPath(id);
  }

  return undefined;
}

/**
 * Lazily resolves an unknown cold deep-link slug via `details/routing.json`, then
 * `search/galactic-catalog.<bucket>.json` (structures), then `search/minor-bodies.json`.
 */
export async function resolveColdLinkShardPath(
  id: string,
  fetchImpl: typeof fetch,
  signal?: AbortSignal,
): Promise<string | undefined> {
  const routing = await fetchDetailsRoutingTable(fetchImpl, signal);
  const code = routing?.d[id];
  if (code !== undefined) {
    if (code === -1) return SOL_PRIMARY_SHARD;
    if (code === -2) return resolveStructureShardPath(id);
    if (code === -3) return resolveMinorBodyShardPath(id);
    if (code >= 0) {
      const sectorId = routing?.k[code];
      return sectorId ? `${SECTOR_SHARD_PREFIX}${sectorId}.json` : undefined;
    }
  }

  const bucket = resolveGalacticCatalogBucketForQuery(id);
  if (bucket) {
    const catalogEntries = await fetchGalacticCatalogPrefixShard(bucket, fetchImpl, signal).catch(
      (err: unknown) => {
        if (signal?.aborted) throw err;
        return undefined;
      },
    );
    const matchedStructure = catalogEntries?.find((entry) => entry.i === id && entry.k === 5);
    if (matchedStructure) {
      return resolveStructureShardPath(id);
    }
  }

  const minorEntries = await fetchSearchShard('minor-bodies', fetchImpl, signal).catch(
    (err: unknown) => {
      if (signal?.aborted) throw err;
      return undefined;
    },
  );
  const matchedMinor = minorEntries?.find((entry) => entry.i === id);
  if (matchedMinor) {
    return matchedMinor.B === 1 ? resolveMinorBodyShardPath(id) : SOL_PRIMARY_SHARD;
  }

  return undefined;
}
