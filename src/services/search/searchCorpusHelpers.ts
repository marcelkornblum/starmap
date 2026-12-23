import { NEIGHBOURHOOD_HORIZON_CEILING_PC } from '../../config/galaxyPoseConstants';
import type { CelestialClassification } from '../../types/spatial';
import type { SearchCategoryKey } from '../../types/search';
import type { CompactSearchEntry } from '../../utils/compactDataTypes';
import { toUrlSlug } from '../../utils/datasetLayerSlugs';
import {
  buildCorpusSearchIndex,
  lookupInCorpusIndex,
  type CorpusSearchIndex,
} from './corpusIndexBuilder';
import type { SearchEntityKind } from './searchTypes';

/**
 * Pure predicate determining whether an entry represents a child body (planet, moon, fictional planet)
 * attached to a distinct host star system, rather than the host system itself.
 */
export const isChildOfHostSystem = (entryId: string, systemId?: string): boolean =>
  Boolean(systemId) && entryId !== systemId && !entryId.endsWith(`:${systemId}`);

/**
 * Pure predicate determining whether a search entry represents an artificial spacecraft / probe.
 * Reads precalculated `entry.u === 'construct'` or the `'spacecraft'` alias token.
 */
export const isArtificialSpacecraftEntry = (entry: CompactSearchEntry): boolean => {
  if (entry.u === 'construct') {
    return true;
  }
  return Boolean(entry.a && entry.a.split(' ').includes('spacecraft'));
};

/**
 * Dedicated hook for resolving the primary display title of a search result entry.
 * Centralizes title formatting so future localization or designation overrides have a single extension point.
 */
export const resolveResultDisplayTitle = (entry: CompactSearchEntry): string => {
  const trimmed = entry.n.trim();
  return trimmed.length > 0 ? trimmed : entry.i;
};

/**
 * Dedicated hook for resolving the parent star system display title of a search result entry.
 */
export const resolveResultSystemTitle = (
  entry: CompactSearchEntry,
  systemNameById: ReadonlyMap<string, string>,
): string | undefined => (entry.s ? systemNameById.get(entry.s) : undefined);

/**
 * Pure selector mapping a CompactSearchEntry's numeric kind code (`k`)
 * to one of the 5 canonical search result categories.
 */
export const resolveEntryCategory = (entry: CompactSearchEntry): SearchCategoryKey => {
  switch (entry.k) {
    case 2:
    case 3:
    case 4:
      return 'planets';
    case 5:
      return 'structures';
    case 6:
      return 'minor-bodies';
    case 7:
      return 'layers';
    default:
      return 'stars';
  }
};

/**
 * Pure selector mapping a CompactSearchEntry's numeric kind code (`k`)
 * to its fine-grained domain entity kind.
 */
export const resolveEntityKind = (entry: CompactSearchEntry): SearchEntityKind => {
  switch (entry.k) {
    case 2:
      return 'planet';
    case 3:
      return 'moon';
    case 4:
      return 'dwarf-planet';
    case 5:
      return 'galactic-structure';
    case 6:
      return 'minor-body';
    case 7:
      return !entry.s || entry.i === entry.w ? 'layer' : 'fictional-entry';
    default:
      return 'star-system';
  }
};

/**
 * Pure selector mapping a CompactSearchEntry to its canonical reticle taxonomy type (`CelestialClassification`).
 * Reads precalculated `entry.u` when present and falls back to category defaults.
 */
export const resolveReticleType = (entry: CompactSearchEntry): CelestialClassification => {
  if (entry.u) {
    return entry.u;
  }
  switch (entry.k) {
    case 0:
    case 1:
      return 'stellar-system';
    case 2:
    case 3:
    case 4:
      return 'terrestrial';
    case 5:
      return 'stellar-cluster';
    case 6:
      return isArtificialSpacecraftEntry(entry) ? 'construct' : 'terrestrial';
    default:
      return 'stellar-system';
  }
};

/**
 * Resolves whether a structure entry belongs to the macro `/galaxy` view or local `/neighbourhood`.
 */
export const resolveStructureSearchTargetView = (
  entry: CompactSearchEntry,
): 'galaxy' | 'neighbourhood' => {
  if (entry.V === 'g') {
    return 'galaxy';
  }
  if ((entry.r ?? 0) > NEIGHBOURHOOD_HORIZON_CEILING_PC) {
    return 'galaxy';
  }
  if (entry.p) {
    const distancePc = Math.hypot(entry.p[0], entry.p[1], entry.p[2]);
    if (distancePc > NEIGHBOURHOOD_HORIZON_CEILING_PC) {
      return 'galaxy';
    }
  }
  return 'neighbourhood';
};

/**
 * Returns or builds the WeakMap-cached corpus index for O(1) focus slug resolution.
 */
export const getOrBuildCorpusIndex = (
  corpus: readonly CompactSearchEntry[],
): CorpusSearchIndex =>
  buildCorpusSearchIndex(corpus, resolveEntryCategory, resolveResultDisplayTitle);

/**
 * Pure lookup finding the matching `CompactSearchEntry` in a corpus for a focused URL slug or ID.
 * Prefers direct star-system entries when multiple entries share the same slug.
 * Uses a WeakMap-cached O(1) corpus index to eliminate O(N) linear scans on render and focus updates.
 */
export const findFocusedEntryInCorpus = (
  focusSlug: string,
  corpus: readonly CompactSearchEntry[],
): CompactSearchEntry | undefined => {
  const targetSlug = toUrlSlug(focusSlug);
  const targetLower = focusSlug.trim().toLowerCase();
  if (!targetSlug && !targetLower) {
    return undefined;
  }
  if (corpus.length === 0) {
    return undefined;
  }

  const index = getOrBuildCorpusIndex(corpus);
  return (
    lookupInCorpusIndex(index, (i) => i.idMap, targetSlug, targetLower) ??
    lookupInCorpusIndex(index, (i) => i.nameMap, targetSlug, targetLower) ??
    lookupInCorpusIndex(index, (i) => i.segmentMap, targetSlug, undefined)
  );
};

/**
 * Resolves a route slug or entity identifier to its canonical host system catalogue ID
 * using the supplied search corpus, falling back to `targetId` when unmatched.
 */
export const resolveSystemIdFromCorpus = (
  targetId: string,
  corpus: readonly CompactSearchEntry[],
): string => {
  if (!targetId || corpus.length === 0) {
    return targetId;
  }
  const matched = findFocusedEntryInCorpus(targetId, corpus);
  return matched?.s ?? matched?.i ?? targetId;
};
