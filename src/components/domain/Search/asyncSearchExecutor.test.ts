import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  expandStarsShardIfEmpty,
  fetchAndComputeAsyncSearch,
} from './asyncSearchExecutor';
import * as searchRepo from '../../../data/searchRepository';
import type { CompactSearchEntry } from '../../../utils/compactDataTypes';

const SAMPLE_STAR: CompactSearchEntry = {
  i: 'sol',
  n: 'Sol',
  m: [-26.74, 'G2V', 8, 1],
  h: 1,
};

const EXTRA_STAR: CompactSearchEntry = {
  i: 'tau-ceti',
  n: 'Tau Ceti',
  m: [3.49, 'G8V', 4, 1],
  h: 1,
};

describe('asyncSearchExecutor', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  describe('expandStarsShardIfEmpty', () => {
    it('returns null if isCurrent returns false after fetching stars', async () => {
      vi.spyOn(searchRepo, 'fetchSearchShard').mockResolvedValue([EXTRA_STAR]);

      const res = await expandStarsShardIfEmpty(
        [SAMPLE_STAR],
        'Tau Ceti',
        'all',
        undefined,
        undefined,
        () => false, // not current
      );

      expect(res).toBeNull();
    });

    it('expands corpus and computes search when isCurrent returns true', async () => {
      vi.spyOn(searchRepo, 'fetchSearchShard').mockResolvedValue([EXTRA_STAR]);

      const res = await expandStarsShardIfEmpty(
        [SAMPLE_STAR],
        'Tau Ceti',
        'all',
        undefined,
        undefined,
        () => true,
      );

      expect(res).not.toBeNull();
      expect(res?.totalMatches).toBeGreaterThanOrEqual(1);
      expect(res?.groups.stars.items.some((i) => i.id === 'tau-ceti')).toBe(true);
    });

    it('returns null when fetchSearchShard rejects', async () => {
      vi.spyOn(searchRepo, 'fetchSearchShard').mockRejectedValue(new Error('Network failure'));

      const res = await expandStarsShardIfEmpty(
        [SAMPLE_STAR],
        'Tau Ceti',
        'all',
        undefined,
        undefined,
        () => true,
      );

      expect(res).toBeNull();
    });
  });

  describe('fetchAndComputeAsyncSearch', () => {
    it('fetches corpus and computes catalog search', async () => {
      vi.spyOn(searchRepo, 'loadSearchCorpusForFilter').mockResolvedValue([SAMPLE_STAR, EXTRA_STAR]);
      vi.spyOn(searchRepo, 'fetchSearchShard').mockResolvedValue([SAMPLE_STAR]);

      const res = await fetchAndComputeAsyncSearch(
        'Tau Ceti',
        'stars',
        undefined,
        () => true,
      );

      expect(res).not.toBeNull();
      expect(res?.groups.stars.items.some((i) => i.id === 'tau-ceti')).toBe(true);
    });

    it('returns null if isCurrent returns false after loading corpus', async () => {
      vi.spyOn(searchRepo, 'loadSearchCorpusForFilter').mockResolvedValue([SAMPLE_STAR]);

      const res = await fetchAndComputeAsyncSearch(
        'Tau Ceti',
        'all',
        undefined,
        () => false,
      );

      expect(res).toBeNull();
    });

    it('expands stars shard if totalMatches is 0 and filter is "all" with query length >= 3', async () => {
      vi.spyOn(searchRepo, 'loadSearchCorpusForFilter').mockResolvedValue([SAMPLE_STAR]);
      vi.spyOn(searchRepo, 'fetchGalacticCatalogPrefixShard').mockRejectedValue(new Error('Missing fixture'));
      const fetchShardSpy = vi.spyOn(searchRepo, 'fetchSearchShard').mockResolvedValue([EXTRA_STAR]);

      const res = await fetchAndComputeAsyncSearch(
        'Tau Ceti',
        'all',
        undefined,
        () => true,
      );

      expect(fetchShardSpy).toHaveBeenCalledWith('stars', fetch, undefined);
      expect(res?.groups.stars.items.some((i) => i.id === 'tau-ceti')).toBe(true);
    });

    it('loads galactic-catalog prefix shard for structures, all, or galaxy scope and merges results', async () => {
      const galacticCloud: CompactSearchEntry = {
        i: 'orion-molecular-cloud',
        k: 5,
        n: 'Orion Molecular Cloud',
        p: [0, 0, -412],
      };
      vi.spyOn(searchRepo, 'loadSearchCorpusForFilter').mockResolvedValue([SAMPLE_STAR]);
      vi.spyOn(searchRepo, 'fetchSearchShard').mockResolvedValue([SAMPLE_STAR]);
      const prefixSpy = vi
        .spyOn(searchRepo, 'fetchGalacticCatalogPrefixShard')
        .mockResolvedValue([galacticCloud]);

      const res = await fetchAndComputeAsyncSearch(
        'Orion',
        'structures',
        undefined,
        () => true,
      );

      expect(prefixSpy).toHaveBeenCalledWith('o', fetch, undefined);
      expect(res?.groups.structures.items.some((i) => i.id === 'orion-molecular-cloud')).toBe(true);

      prefixSpy.mockClear();
      const galaxyScopeRes = await fetchAndComputeAsyncSearch(
        'Orion',
        'stars',
        undefined,
        () => true,
        'galaxy',
      );
      expect(prefixSpy).toHaveBeenCalledWith('o', fetch, undefined);
      expect(galaxyScopeRes?.totalMatches).toBe(0);

      prefixSpy.mockClear();
      await fetchAndComputeAsyncSearch('Orion', 'planets', undefined, () => true, 'neighbourhood');
      expect(prefixSpy).not.toHaveBeenCalled();
    });

    it('forwards AbortSignal to corpus, core shard, prefix shard, and stars fallback loaders', async () => {
      const controller = new AbortController();
      const corpusSpy = vi.spyOn(searchRepo, 'loadSearchCorpusForFilter').mockResolvedValue([SAMPLE_STAR]);
      const shardSpy = vi.spyOn(searchRepo, 'fetchSearchShard').mockResolvedValue([EXTRA_STAR]);
      const prefixSpy = vi
        .spyOn(searchRepo, 'fetchGalacticCatalogPrefixShard')
        .mockResolvedValue([]);

      await fetchAndComputeAsyncSearch(
        'Tau Ceti',
        'all',
        undefined,
        () => true,
        'galaxy',
        controller.signal,
      );

      expect(corpusSpy).toHaveBeenCalledWith('all', fetch, controller.signal);
      expect(prefixSpy).toHaveBeenCalledWith('t', fetch, controller.signal);
      expect(shardSpy).toHaveBeenCalledWith('stars', fetch, controller.signal);
    });
  });
});
