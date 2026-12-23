import { useEffect, useMemo, useState } from 'react';
import { SOL_REFERENCE_TARGET } from '../config/referenceTargets';
import {
  fetchDetailRecord,
  fetchDetailsRoutingTable,
  fetchSummaryNode,
  getCachedDetailRecord,
  getCachedSummaryNode,
  isBulkGalacticStructureId,
} from '../data/detailsRepository';
import { appendExtraEntriesToCorpus } from '../services/details/activeStarsCorpus';
import { findFocusedEntryInCorpus } from '../services/search/searchCorpusHelpers';
import { extractUrlSelectSlugs } from '../services/search/searchUrlSelection';
import type { SystemSummaryNode } from '../types/astro';
import type { GalacticStructureRecord } from '../types/astroStructures';
import type { DatasetLayerIndexEntry } from '../types/datasetLayers';
import { SYSTEM_TAG_BITS } from '../utils/compactDataConstants';
import type { CompactSearchEntry, SearchSummaryTuple } from '../utils/compactDataTypes';
import { toUrlSlug } from '../utils/datasetLayerSlugs';
import { normalizeCleanKey } from '../utils/nomenclature';

const CANONICAL_ID_PREFIX_RE = /^(?:hip|gaia|hyg|exo)-/i;
const EMPTY_ENTRIES: readonly CompactSearchEntry[] = [];
const EMPTY_SLUGS: readonly string[] = [];

/**
 * Collects explicit `?center=`, `?focus=`, and `?select=` entity slugs that are not
 * yet resolved in the live aperture corpus.
 */
export function collectUnresolvedUrlSlugs(params: {
  readonly centerId?: string;
  readonly optimisticFocusSlug: string | null;
  readonly selectQuery: string;
  readonly layerIndex: readonly DatasetLayerIndexEntry[];
  readonly corpus: readonly CompactSearchEntry[];
}): readonly string[] {
  const candidates = new Set<string>();
  for (const raw of [params.centerId, params.optimisticFocusSlug]) {
    if (raw && raw !== 'search') {
      const normalized = toUrlSlug(raw);
      if (normalized && normalized !== 'search') candidates.add(normalized);
    }
  }
  if (params.selectQuery) {
    const { entitySlugs } = extractUrlSelectSlugs(params.selectQuery, params.layerIndex);
    for (const entitySlug of entitySlugs) {
      if (entitySlug && entitySlug !== 'search') candidates.add(entitySlug);
    }
  }
  if (candidates.size === 0) return EMPTY_SLUGS;
  const unresolved: string[] = [];
  for (const slug of candidates) {
    if (!findFocusedEntryInCorpus(slug, params.corpus)) unresolved.push(slug);
  }
  return unresolved.length > 0 ? unresolved : EMPTY_SLUGS;
}

/**
 * Merges fallback `CompactSearchEntry` records into the base aperture corpus without
 * duplicating any ID already present.
 */
export function mergeFallbackEntriesIntoCorpus(
  baseCorpus: readonly CompactSearchEntry[],
  fallbackEntries: readonly CompactSearchEntry[],
): readonly CompactSearchEntry[] {
  if (fallbackEntries.length === 0) {
    return baseCorpus;
  }
  const missing = fallbackEntries.filter(
    (entry) => !findFocusedEntryInCorpus(entry.i, baseCorpus),
  );
  return missing.length > 0
    ? appendExtraEntriesToCorpus(baseCorpus, missing)
    : baseCorpus;
}

function encodeNodeTagsMask(tags: SystemSummaryNode['tags']): number | undefined {
  if (!tags || tags.length === 0) return undefined;
  let mask = 0;
  for (const tag of tags) {
    const bit = SYSTEM_TAG_BITS[tag];
    if (bit !== undefined) mask |= bit;
  }
  return mask > 0 ? mask : undefined;
}

/**
 * Converts a hydrated `SystemSummaryNode` into a `CompactSearchEntry` suitable for
 * appending to the live search/aperture corpus during cold deep-link resolution.
 */
export function summaryNodeToCompactSearchEntry(node: SystemSummaryNode): CompactSearchEntry {
  const summaryTuple: SearchSummaryTuple = node.hasHabitableCandidate
    ? [node.mag, node.spect || 'Unknown', node.planetCount, 1]
    : [node.mag, node.spect || 'Unknown', node.planetCount];

  const entry: CompactSearchEntry = {
    i: node.id,
    n: node.name || node.properName || node.id,
    m: summaryTuple,
    c: 'stars',
  };
  if (node.properName && node.properName !== node.name) {
    const properAlias = normalizeCleanKey(node.properName);
    if (properAlias.length > 0) entry.a = properAlias;
  }
  if (node.x !== 0 || node.y !== 0 || node.z !== 0) {
    entry.p = [node.x, node.y, node.z];
  }
  if (node.id === SOL_REFERENCE_TARGET.id) {
    entry.h = 1;
  }
  const tagsMask = encodeNodeTagsMask(node.tags);
  if (tagsMask !== undefined) {
    entry.g = tagsMask;
  }
  const counts = node.planetCompositionCounts;
  if (counts && ((counts[0] ?? 0) > 0 || (counts[1] ?? 0) > 0 || (counts[2] ?? 0) > 0 || (counts[3] ?? 0) > 0)) {
    entry.b = counts;
  }
  if (node.hazardMask && node.hazardMask > 0) {
    entry.H = node.hazardMask;
  }
  if (node.classification && node.classification !== 'star') {
    entry.u = node.classification;
  }
  return entry;
}

/**
 * Converts a decoded `GalacticStructureRecord` into a `CompactSearchEntry` carrying
 * parsec coordinates for cold deep-link fallback resolution.
 */
export function structureRecordToCompactSearchEntry(
  rec: GalacticStructureRecord,
): CompactSearchEntry {
  return {
    i: rec.id,
    n: rec.name,
    k: 5,
    c: 'structures',
    p: [rec.x, rec.y, rec.z],
    ...(rec.radiusPc !== undefined && rec.radiusPc > 0
      ? { r: rec.radiusPc }
      : {}),
  };
}

function resolveCachedSlugEntry(slug: string): CompactSearchEntry | undefined {
  if (CANONICAL_ID_PREFIX_RE.test(slug)) {
    const cached = getCachedSummaryNode(slug);
    return cached ? summaryNodeToCompactSearchEntry(cached) : undefined;
  }
  if (isBulkGalacticStructureId(slug)) {
    const cached = getCachedDetailRecord(slug);
    return cached?.kind === 'structure' ? structureRecordToCompactSearchEntry(cached.record) : undefined;
  }
  const cachedDetail = getCachedDetailRecord(slug);
  if (cachedDetail?.kind === 'structure') {
    return structureRecordToCompactSearchEntry(cachedDetail.record);
  }
  const cachedNode = getCachedSummaryNode(slug);
  return cachedNode ? summaryNodeToCompactSearchEntry(cachedNode) : undefined;
}

function mergeResolvedEntries(
  prev: ReadonlyMap<string, CompactSearchEntry>,
  additions: ReadonlyArray<readonly [string, CompactSearchEntry]>,
): ReadonlyMap<string, CompactSearchEntry> {
  if (additions.every(([slug]) => prev.has(slug))) return prev;
  const next = new Map(prev);
  for (const [slug, entry] of additions) {
    next.set(slug, entry);
  }
  return next;
}

/**
 * Resolves cold deep-link slugs (`hip-*`, `gaia-*`, `hyg-*`, `exo-*`, bulk galactic structure
 * prefixes, or IDs indexed in `details/routing.json`) without waiting for `stars.json`.
 */
export function useRoutingSummaryFallback(
  unresolvedSlugs: readonly string[],
  fetchImpl: typeof fetch = fetch,
): readonly CompactSearchEntry[] {
  const slugsKey = unresolvedSlugs.join('\0');

  const normalizedSlugs = useMemo(() => {
    if (!slugsKey) return EMPTY_SLUGS;
    const seen = new Set<string>();
    const list: string[] = [];
    for (const raw of slugsKey.split('\0')) {
      const slug = raw.trim().toLowerCase();
      if (slug && !seen.has(slug)) {
        seen.add(slug);
        list.push(slug);
      }
    }
    return list.length > 0 ? list : EMPTY_SLUGS;
  }, [slugsKey]);

  const [resolvedBySlug, setResolvedBySlug] = useState<ReadonlyMap<string, CompactSearchEntry>>(
    () => new Map(),
  );

  useEffect(() => {
    if (normalizedSlugs.length === 0) return undefined;
    const controller = new AbortController();

    const resolveSlugs = async () => {
      try {
        const candidateSlugs: string[] = [];
        const structureSlugs: string[] = [];
        const unprefixedSlugs: string[] = [];

        for (const slug of normalizedSlugs) {
          if (CANONICAL_ID_PREFIX_RE.test(slug)) {
            if (!getCachedSummaryNode(slug)) candidateSlugs.push(slug);
          } else if (isBulkGalacticStructureId(slug)) {
            if (!getCachedDetailRecord(slug)) structureSlugs.push(slug);
          } else if (!getCachedSummaryNode(slug) && getCachedDetailRecord(slug)?.kind !== 'structure') {
            unprefixedSlugs.push(slug);
          }
        }

        if (unprefixedSlugs.length > 0) {
          const routing = await fetchDetailsRoutingTable(fetchImpl, controller.signal).catch(() => null);
          if (controller.signal.aborted) return;
          if (routing) {
            for (const slug of unprefixedSlugs) {
              if (routing.s && Object.prototype.hasOwnProperty.call(routing.s, slug)) {
                candidateSlugs.push(slug);
              } else if (routing.d && Object.prototype.hasOwnProperty.call(routing.d, slug) && routing.d[slug] === -2) {
                structureSlugs.push(slug);
              }
            }
          }
        }

        if ((candidateSlugs.length === 0 && structureSlugs.length === 0) || controller.signal.aborted) {
          return;
        }

        const results = await Promise.allSettled([
          ...candidateSlugs.map(async (slug): Promise<readonly [string, CompactSearchEntry] | undefined> => {
            const node = await fetchSummaryNode(slug, fetchImpl, controller.signal);
            return node ? [slug, summaryNodeToCompactSearchEntry(node)] : undefined;
          }),
          ...structureSlugs.map(async (slug): Promise<readonly [string, CompactSearchEntry] | undefined> => {
            const detail = await fetchDetailRecord(slug, fetchImpl, controller.signal);
            return detail?.kind === 'structure'
              ? [slug, structureRecordToCompactSearchEntry(detail.record)]
              : undefined;
          }),
        ]);

        if (controller.signal.aborted) return;
        const additions: Array<readonly [string, CompactSearchEntry]> = [];
        for (const res of results) {
          if (res.status === 'fulfilled' && res.value) additions.push(res.value);
        }
        if (additions.length > 0) {
          setResolvedBySlug((prev) => mergeResolvedEntries(prev, additions));
        }
      } catch {
        // Ignore transient network failures during cold deep-link fallback.
      }
    };

    void resolveSlugs();
    return () => {
      controller.abort();
    };
  }, [normalizedSlugs, fetchImpl]);

  return useMemo(() => {
    if (normalizedSlugs.length === 0) return EMPTY_ENTRIES;
    const entries: CompactSearchEntry[] = [];
    const seenIds = new Set<string>();
    for (const slug of normalizedSlugs) {
      const entry = resolvedBySlug.get(slug) ?? resolveCachedSlugEntry(slug);
      if (entry && !seenIds.has(entry.i)) {
        seenIds.add(entry.i);
        entries.push(entry);
      }
    }
    return entries.length > 0 ? entries : EMPTY_ENTRIES;
  }, [normalizedSlugs, resolvedBySlug]);
}
