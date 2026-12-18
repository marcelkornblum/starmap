import {
  fetchGalacticCatalogPrefixShard,
  fetchSearchShard,
  getCachedCorpusForFilter,
  getCachedGalacticCatalogPrefixShard,
  loadSearchCorpusForFilter,
  mergeSearchShards,
  resolveGalacticCatalogBucketForQuery,
} from '../../../data/searchRepository';
import type { GroupedSearchResults } from '../../../services/search/searchTypes';
import type { SearchCategoryFilter } from '../../../types/search';
import type { CompactSearchEntry } from '../../../utils/compactDataTypes';
import type { SpatialScale } from '../../../utils/referenceFrameOrientation';
import { searchCatalog } from './searchHelpers';

const MIN_GALACTIC_PREFIX_QUERY_LENGTH = 2;
const EMPTY_SEARCH_ENTRIES: readonly CompactSearchEntry[] = [];

export const resolveGalacticBucketIfEligible = (
  activeQuery: string,
  activeFilter: SearchCategoryFilter,
  activeScope?: SpatialScale,
): string | null => {
  if (activeQuery.trim().length < MIN_GALACTIC_PREFIX_QUERY_LENGTH) {
    return null;
  }
  if (
    activeFilter !== 'structures' &&
    activeFilter !== 'all' &&
    activeScope !== 'galaxy'
  ) {
    return null;
  }
  return resolveGalacticCatalogBucketForQuery(activeQuery);
};

export const expandSyncCorpusWithGalacticAndStars = async (
  syncCorpus: readonly CompactSearchEntry[],
  activeQuery: string,
  activeFilter: SearchCategoryFilter,
  limitPerCategory: number | undefined,
  cachedAllCorpus: readonly CompactSearchEntry[] | undefined,
  isCurrent: () => boolean,
  galacticBucket: string | null,
  needsStarsFallback: boolean,
  signal?: AbortSignal,
): Promise<{
  readonly results: GroupedSearchResults;
  readonly corpus: readonly CompactSearchEntry[];
} | null> => {
  let workingCorpus = syncCorpus;
  if (galacticBucket) {
    const prefixEntries = await fetchGalacticCatalogPrefixShard(
      galacticBucket,
      fetch,
      signal,
    ).catch(() => EMPTY_SEARCH_ENTRIES);
    if (!isCurrent() || signal?.aborted) return null;
    if (prefixEntries.length > 0) {
      workingCorpus = mergeSearchShards([workingCorpus, prefixEntries]);
    }
  }

  let computed = searchCatalog(workingCorpus, {
    query: activeQuery,
    filter: activeFilter,
    limitPerCategory,
    systemEntries: cachedAllCorpus,
  });

  if (needsStarsFallback && computed.totalMatches === 0) {
    try {
      const fullStars = await fetchSearchShard('stars', fetch, signal);
      if (!isCurrent() || signal?.aborted) return null;
      workingCorpus = mergeSearchShards([workingCorpus, fullStars]);
      computed = searchCatalog(workingCorpus, {
        query: activeQuery,
        filter: activeFilter,
        limitPerCategory,
        systemEntries: cachedAllCorpus,
      });
    } catch {
      return { results: computed, corpus: workingCorpus };
    }
  }

  return { results: computed, corpus: workingCorpus };
};

export interface SyncCorpusSearchResult {
  readonly results: GroupedSearchResults;
  readonly overrideCorpus?: readonly CompactSearchEntry[];
  readonly pendingExpansion: Promise<{
    readonly results: GroupedSearchResults;
    readonly corpus?: readonly CompactSearchEntry[];
  } | null> | null;
}

export const executeSyncCorpusSearch = (params: {
  readonly syncCorpus: readonly CompactSearchEntry[];
  readonly hasInitialCorpus: boolean;
  readonly activeQuery: string;
  readonly activeFilter: SearchCategoryFilter;
  readonly limitPerCategory: number | undefined;
  readonly cachedAllCorpus: readonly CompactSearchEntry[] | undefined;
  readonly activeScope: SpatialScale;
  readonly isCurrent: () => boolean;
  readonly signal?: AbortSignal;
}): SyncCorpusSearchResult => {
  const {
    syncCorpus,
    hasInitialCorpus,
    activeQuery,
    activeFilter,
    limitPerCategory,
    cachedAllCorpus,
    activeScope,
    isCurrent,
    signal,
  } = params;
  const galacticBucket = !hasInitialCorpus
    ? resolveGalacticBucketIfEligible(activeQuery, activeFilter, activeScope)
    : null;
  const cachedPrefixShard = galacticBucket
    ? getCachedGalacticCatalogPrefixShard(galacticBucket)
    : undefined;
  const effectiveSyncCorpus =
    cachedPrefixShard && cachedPrefixShard.length > 0
      ? mergeSearchShards([syncCorpus, cachedPrefixShard])
      : syncCorpus;

  const computed = searchCatalog(effectiveSyncCorpus, {
    query: activeQuery,
    filter: activeFilter,
    limitPerCategory,
    systemEntries: cachedAllCorpus,
  });

  const needsGalacticFetch = Boolean(galacticBucket && !cachedPrefixShard);
  const needsStarsFallback =
    !hasInitialCorpus &&
    activeFilter === 'all' &&
    computed.totalMatches === 0 &&
    activeQuery.trim().length >= 3;

  let pendingExpansion: SyncCorpusSearchResult['pendingExpansion'] = null;
  if (needsGalacticFetch) {
    pendingExpansion = expandSyncCorpusWithGalacticAndStars(
      effectiveSyncCorpus,
      activeQuery,
      activeFilter,
      limitPerCategory,
      cachedAllCorpus,
      isCurrent,
      galacticBucket,
      needsStarsFallback,
      signal,
    );
  } else if (needsStarsFallback) {
    pendingExpansion = expandStarsShardIfEmpty(
      effectiveSyncCorpus,
      activeQuery,
      activeFilter,
      limitPerCategory,
      cachedAllCorpus,
      isCurrent,
      signal,
    ).then((expanded) => (expanded ? { results: expanded } : null));
  }

  return {
    results: computed,
    overrideCorpus: effectiveSyncCorpus === syncCorpus ? undefined : effectiveSyncCorpus,
    pendingExpansion,
  };
};

export const expandStarsShardIfEmpty = async (
  syncCorpus: readonly CompactSearchEntry[],
  activeQuery: string,
  activeFilter: SearchCategoryFilter,
  limitPerCategory: number | undefined,
  cachedAllCorpus: readonly CompactSearchEntry[] | undefined,
  isCurrent: () => boolean,
  signal?: AbortSignal,
): Promise<GroupedSearchResults | null> => {
  try {
    const fullStars = await fetchSearchShard('stars', fetch, signal);
    if (!isCurrent() || signal?.aborted) return null;
    const expandedCorpus = mergeSearchShards([syncCorpus, fullStars]);
    return searchCatalog(expandedCorpus, {
      query: activeQuery,
      filter: activeFilter,
      limitPerCategory,
      systemEntries: cachedAllCorpus,
    });
  } catch {
    return null;
  }
};

export const fetchAndComputeAsyncSearch = async (
  activeQuery: string,
  activeFilter: SearchCategoryFilter,
  limitPerCategory: number | undefined,
  isCurrent: () => boolean,
  activeScope?: SpatialScale,
  signal?: AbortSignal,
): Promise<GroupedSearchResults | null> => {
  const galacticBucket = resolveGalacticBucketIfEligible(
    activeQuery,
    activeFilter,
    activeScope,
  );

  const [corpus, coreShard, galacticEntries] = await Promise.all([
    loadSearchCorpusForFilter(activeFilter, fetch, signal),
    activeFilter === 'all'
      ? Promise.resolve(undefined)
      : fetchSearchShard('core', fetch, signal).catch(() => undefined),
    galacticBucket
      ? fetchGalacticCatalogPrefixShard(galacticBucket, fetch, signal).catch(
          () => EMPTY_SEARCH_ENTRIES,
        )
      : Promise.resolve(EMPTY_SEARCH_ENTRIES),
  ]);
  if (!isCurrent() || signal?.aborted) return null;

  const baseCorpus =
    galacticEntries.length > 0 ? mergeSearchShards([corpus, galacticEntries]) : corpus;
  const systemEntries = coreShard ?? getCachedCorpusForFilter('all');
  let computed = searchCatalog(baseCorpus, {
    query: activeQuery,
    filter: activeFilter,
    limitPerCategory,
    systemEntries,
  });

  if (
    activeFilter === 'all' &&
    computed.totalMatches === 0 &&
    activeQuery.trim().length >= 3
  ) {
    const fullStars = await fetchSearchShard('stars', fetch, signal);
    if (!isCurrent() || signal?.aborted) return null;
    const expandedCorpus = mergeSearchShards([baseCorpus, fullStars]);
    computed = searchCatalog(expandedCorpus, {
      query: activeQuery,
      filter: activeFilter,
      limitPerCategory,
      systemEntries,
    });
  }

  return computed;
};
