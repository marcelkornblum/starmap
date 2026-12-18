import type { SearchCategoryKey } from '../../types/search';
import type { CompactSearchEntry } from '../../utils/compactDataTypes';
import { getMergedCorpusParts } from '../details/activeStarsCorpus';

export interface CorpusSearchIndex {
  readonly idMap: Map<string, CompactSearchEntry>;
  readonly nameMap: Map<string, CompactSearchEntry>;
  readonly segmentMap: Map<string, CompactSearchEntry>;
  readonly base?: CorpusSearchIndex;
}

const corpusIndexCache = new WeakMap<
  readonly CompactSearchEntry[],
  CorpusSearchIndex
>();

const ALREADY_SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

const computeCorpusSlug = (value: string): string => {
  if (!value) return '';
  if (ALREADY_SLUG_RE.test(value)) return value;
  return value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
};

const isStarEntry = (
  entry: CompactSearchEntry,
  getCategory: (entry: CompactSearchEntry) => SearchCategoryKey,
): boolean => entry.c === 'stars' || getCategory(entry) === 'stars';

const hasStarInChain = (
  baseIndex: CorpusSearchIndex | undefined,
  key: string,
  getCategory: (entry: CompactSearchEntry) => SearchCategoryKey,
  includeSegments = false,
): boolean => {
  let curr = baseIndex;
  while (curr) {
    const idMatch = curr.idMap.get(key);
    if (idMatch && isStarEntry(idMatch, getCategory)) {
      return true;
    }
    const nameMatch = curr.nameMap.get(key);
    if (nameMatch && isStarEntry(nameMatch, getCategory)) {
      return true;
    }
    if (includeSegments) {
      const segMatch = curr.segmentMap.get(key);
      if (segMatch && isStarEntry(segMatch, getCategory)) {
        return true;
      }
    }
    curr = curr.base;
  }
  return false;
};

const setNonStarIfUnclaimed = (
  map: Map<string, CompactSearchEntry>,
  key: string,
  entry: CompactSearchEntry,
  baseIndex: CorpusSearchIndex | undefined,
  getCategory: (entry: CompactSearchEntry) => SearchCategoryKey,
  includeSegments = false,
): void => {
  if (!key || map.has(key) || hasStarInChain(baseIndex, key, getCategory, includeSegments)) {
    return;
  }
  map.set(key, entry);
};

const extractParentheticalSegments = (displayTitle: string): string[] => {
  if (!displayTitle.includes('(')) {
    return [];
  }
  return displayTitle
    .split(/[()]/)
    .map((segment) => computeCorpusSlug(segment))
    .filter((segment) => segment.length > 0);
};

const populateCorpusIndexMaps = (
  entries: readonly CompactSearchEntry[],
  idMap: Map<string, CompactSearchEntry>,
  nameMap: Map<string, CompactSearchEntry>,
  segmentMap: Map<string, CompactSearchEntry>,
  getCategory: (entry: CompactSearchEntry) => SearchCategoryKey,
  getDisplayTitle: (entry: CompactSearchEntry) => string,
  baseIndex?: CorpusSearchIndex,
): void => {
  const stars: CompactSearchEntry[] = [];
  const nonStars: CompactSearchEntry[] = [];

  for (const entry of entries) {
    if (isStarEntry(entry, getCategory)) {
      stars.push(entry);
    } else {
      nonStars.push(entry);
    }
  }

  for (const entry of nonStars) {
    const idLower = entry.i.toLowerCase();
    const idSlug = computeCorpusSlug(entry.i);
    setNonStarIfUnclaimed(idMap, idLower, entry, baseIndex, getCategory);
    setNonStarIfUnclaimed(idMap, idSlug, entry, baseIndex, getCategory);

    const displayTitle = getDisplayTitle(entry);
    const nameSlug = computeCorpusSlug(displayTitle);
    const nameLower = displayTitle.trim().toLowerCase();
    setNonStarIfUnclaimed(nameMap, nameSlug, entry, baseIndex, getCategory);
    setNonStarIfUnclaimed(nameMap, nameLower, entry, baseIndex, getCategory);

    for (const seg of extractParentheticalSegments(displayTitle)) {
      setNonStarIfUnclaimed(segmentMap, seg, entry, baseIndex, getCategory, true);
    }
  }

  for (const entry of stars) {
    const idLower = entry.i.toLowerCase();
    const idSlug = computeCorpusSlug(entry.i);
    if (idLower) idMap.set(idLower, entry);
    if (idSlug) idMap.set(idSlug, entry);

    const displayTitle = getDisplayTitle(entry);
    const nameSlug = computeCorpusSlug(displayTitle);
    const nameLower = displayTitle.trim().toLowerCase();
    if (nameSlug) nameMap.set(nameSlug, entry);
    if (nameLower) nameMap.set(nameLower, entry);

    for (const seg of extractParentheticalSegments(displayTitle)) {
      const existing = segmentMap.get(seg);
      if (!existing || !isStarEntry(existing, getCategory)) {
        segmentMap.set(seg, entry);
      }
    }
  }
};

/**
 * Builds or returns the WeakMap-cached corpus lookup index, incrementally indexing
 * merged extras of all categories while preserving star-preferred tie-breaking.
 */
export const buildCorpusSearchIndex = (
  corpus: readonly CompactSearchEntry[],
  getCategory: (entry: CompactSearchEntry) => SearchCategoryKey,
  getDisplayTitle: (entry: CompactSearchEntry) => string,
): CorpusSearchIndex => {
  const cached = corpusIndexCache.get(corpus);
  if (cached) {
    return cached;
  }

  const parts = getMergedCorpusParts(corpus);
  const baseIndex = parts
    ? buildCorpusSearchIndex(parts.base, getCategory, getDisplayTitle)
    : undefined;
  const idMap = new Map<string, CompactSearchEntry>();
  const nameMap = new Map<string, CompactSearchEntry>();
  const segmentMap = new Map<string, CompactSearchEntry>();

  populateCorpusIndexMaps(
    parts ? parts.extras : corpus,
    idMap,
    nameMap,
    segmentMap,
    getCategory,
    getDisplayTitle,
    baseIndex,
  );

  const index: CorpusSearchIndex = baseIndex
    ? { idMap, nameMap, segmentMap, base: baseIndex }
    : { idMap, nameMap, segmentMap };
  corpusIndexCache.set(corpus, index);
  return index;
};

/**
 * Walks the corpus index chain (`extras` -> `base`) looking up a slug or lowercased key.
 */
export const lookupInCorpusIndex = (
  index: CorpusSearchIndex,
  selector: (idx: CorpusSearchIndex) => Map<string, CompactSearchEntry>,
  slug?: string,
  lower?: string,
): CompactSearchEntry | undefined => {
  let curr: CorpusSearchIndex | undefined = index;
  while (curr) {
    const map = selector(curr);
    const match = (slug ? map.get(slug) : undefined) ?? (lower ? map.get(lower) : undefined);
    if (match) return match;
    curr = curr.base;
  }
  return undefined;
};
