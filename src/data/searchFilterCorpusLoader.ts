import type { SearchCategoryFilter } from '../types/search';
import type { CompactSearchEntry } from '../utils/compactDataTypes';
import type { BoundedLruCache } from '../utils/lruCache';
import { notifySearchListeners } from './searchShardEvents';

export type SearchShardName =
  | 'startup'
  | 'core'
  | 'stars'
  | 'planets'
  | 'structures'
  | 'minor-bodies'
  | 'layers';

export type SearchCorpusScope = SearchCategoryFilter | 'startup';

/**
 * Merges multiple search entry arrays while deduplicating by entity ID (`entry.i`).
 */
export const mergeSearchShards = (
  shards: readonly (readonly CompactSearchEntry[])[],
): readonly CompactSearchEntry[] => {
  const merged: CompactSearchEntry[] = [];
  const seenIds = new Set<string>();

  for (const shard of shards) {
    for (const entry of shard) {
      if (!seenIds.has(entry.i)) {
        seenIds.add(entry.i);
        merged.push(entry);
      }
    }
  }

  return merged;
};

/**
 * Synchronously resolves the already-loaded search corpus for a filter from shard caches.
 */
export const resolveCachedCorpusForFilter = (
  filter: SearchCorpusScope,
  resolvedShardCache: BoundedLruCache<SearchShardName, readonly CompactSearchEntry[]>,
  resolvedFilterCache: BoundedLruCache<SearchCorpusScope, readonly CompactSearchEntry[]>,
): readonly CompactSearchEntry[] | undefined => {
  const cachedFilterCorpus = resolvedFilterCache.get(filter);
  if (cachedFilterCorpus) {
    return cachedFilterCorpus;
  }

  if (filter === 'startup') {
    const startup = resolvedShardCache.get('startup');
    const stars = resolvedShardCache.get('stars');
    const planets = resolvedShardCache.get('planets');
    const minorBodies = resolvedShardCache.get('minor-bodies');
    const core = resolvedShardCache.get('core');
    const structures = resolvedShardCache.get('structures');

    if (stars || planets || structures || minorBodies || core) {
      const layersToMerge: (readonly CompactSearchEntry[])[] = [];
      if (startup) layersToMerge.push(startup);
      if (core) layersToMerge.push(core);
      if (structures) layersToMerge.push(structures);
      if (stars) layersToMerge.push(stars);
      if (planets) layersToMerge.push(planets);
      if (minorBodies) layersToMerge.push(minorBodies);
      if (layersToMerge.length > 0) {
        const [firstLayer] = layersToMerge;
        const upgraded =
          layersToMerge.length === 1 && firstLayer ? firstLayer : mergeSearchShards(layersToMerge);
        resolvedFilterCache.set('startup', upgraded);
        return upgraded;
      }
    }

    if (startup) {
      resolvedFilterCache.set('startup', startup);
    }
    return startup;
  }

  if (filter !== 'all') {
    const shard = resolvedShardCache.get(filter);
    if (shard) {
      resolvedFilterCache.set(filter, shard);
    }
    return shard;
  }

  const core = resolvedShardCache.get('core');
  const structures = resolvedShardCache.get('structures');
  const minorBodies = resolvedShardCache.get('minor-bodies');
  if (core && structures && minorBodies) {
    const merged = mergeSearchShards([core, structures, minorBodies]);
    resolvedFilterCache.set('all', merged);
    return merged;
  }

  const stars = resolvedShardCache.get('stars');
  const planets = resolvedShardCache.get('planets');
  const layers = resolvedShardCache.get('layers');
  if (stars && planets && structures && layers && minorBodies) {
    const merged = mergeSearchShards([stars, planets, structures, layers, minorBodies]);
    resolvedFilterCache.set('all', merged);
    return merged;
  }

  return undefined;
};

/**
 * Loads the search corpus for a filter scope (`'startup'`, `'all'`, or a category shard).
 */
export const loadCorpusForFilterScope = async (
  filter: SearchCorpusScope,
  resolvedShardCache: BoundedLruCache<SearchShardName, readonly CompactSearchEntry[]>,
  resolvedFilterCache: BoundedLruCache<SearchCorpusScope, readonly CompactSearchEntry[]>,
  fetchShard: (
    shard: SearchShardName,
    fetcher?: typeof fetch,
    signal?: AbortSignal,
  ) => Promise<readonly CompactSearchEntry[]>,
  fetcher: typeof fetch = fetch,
  signal?: AbortSignal,
): Promise<readonly CompactSearchEntry[]> => {
  if (fetcher === fetch) {
    const cached = resolveCachedCorpusForFilter(
      filter,
      resolvedShardCache,
      resolvedFilterCache,
    );
    if (cached) {
      return cached;
    }
  }

  if (filter === 'startup' || filter !== 'all') {
    const shard = await fetchShard(filter, fetcher, signal);
    if (fetcher === fetch) {
      resolvedFilterCache.set(filter, shard);
      notifySearchListeners();
    }
    return shard;
  }

  const [core, structures, minorBodies] = await Promise.all([
    fetchShard('core', fetcher, signal),
    fetchShard('structures', fetcher, signal),
    fetchShard('minor-bodies', fetcher, signal),
  ]);

  const merged = mergeSearchShards([core, structures, minorBodies]);
  if (fetcher === fetch) {
    resolvedFilterCache.set('all', merged);
    notifySearchListeners();
  }
  return merged;
};
