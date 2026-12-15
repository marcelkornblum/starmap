import { beforeEach, describe, expect, it, vi } from 'vitest';
import { runSearchCorpusPrewarm } from './searchCorpusPrewarm';
import { createSpatialEntityStore } from '../../canvas/entity/SpatialEntityStore';
import * as searchRepo from '../../../data/searchRepository';
import type { CompactSearchEntry } from '../../../utils/compactDataTypes';

const SAMPLE_ENTRIES: CompactSearchEntry[] = [
  { i: 'sol', n: 'Sol', m: [-26.74, 'G2V', 8, 1], h: 1 },
  { i: 'tau-ceti', n: 'Tau Ceti', m: [3.49, 'G8V', 4, 1] },
];

describe('searchCorpusPrewarm', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('aborts early and returns undefined if isCancelled returns true', async () => {
    vi.spyOn(searchRepo, 'loadSearchCorpusForFilter').mockResolvedValue(SAMPLE_ENTRIES);

    const store = createSpatialEntityStore();
    const updateResultsSpy = vi.fn();
    const setStatusSpy = vi.fn();

    const result = await runSearchCorpusPrewarm({
      initialFilter: 'all',
      activeSearch: '',
      initialQuery: '',
      syncUrl: false,
      store,
      layerIndex: [],
      loadedLayers: [],
      resolveCurrentFocusSlug: () => null,
      updateResultsAndSelection: updateResultsSpy,
      setStatus: setStatusSpy,
      fallbackFocusIdRef: { current: null },
      isCancelled: () => true,
    });

    expect(result).toBeUndefined();
    expect(updateResultsSpy).not.toHaveBeenCalled();
    expect(setStatusSpy).not.toHaveBeenCalled();
  });

  it('prewarms corpus, runs search when start query >= 3 chars, updates results and status', async () => {
    vi.spyOn(searchRepo, 'loadSearchCorpusForFilter').mockResolvedValue(SAMPLE_ENTRIES);

    const store = createSpatialEntityStore();
    const updateResultsSpy = vi.fn();
    const setStatusSpy = vi.fn();

    const result = await runSearchCorpusPrewarm({
      initialFilter: 'all',
      activeSearch: '',
      initialQuery: 'Tau',
      syncUrl: false,
      store,
      layerIndex: [],
      loadedLayers: [],
      resolveCurrentFocusSlug: () => null,
      updateResultsAndSelection: updateResultsSpy,
      setStatus: setStatusSpy,
      fallbackFocusIdRef: { current: null },
      isCancelled: () => false,
    });

    expect(result).toBeDefined();
    expect(updateResultsSpy).toHaveBeenCalled();
    expect(setStatusSpy).toHaveBeenCalledWith('ready');
  });

  it('fetches extra shards if initialFocusSlug is not found in base corpus', async () => {
    vi.spyOn(searchRepo, 'loadSearchCorpusForFilter').mockResolvedValue([SAMPLE_ENTRIES[0]]);
    const fetchShardSpy = vi.spyOn(searchRepo, 'fetchSearchShard').mockResolvedValue([SAMPLE_ENTRIES[1]]);

    const store = createSpatialEntityStore();
    const updateResultsSpy = vi.fn();
    const setStatusSpy = vi.fn();

    const result = await runSearchCorpusPrewarm({
      initialFilter: 'all',
      activeSearch: '?focus=tau-ceti',
      initialQuery: '',
      syncUrl: false,
      store,
      layerIndex: [],
      loadedLayers: [],
      resolveCurrentFocusSlug: () => 'tau-ceti',
      updateResultsAndSelection: updateResultsSpy,
      setStatus: setStatusSpy,
      fallbackFocusIdRef: { current: null },
      isCancelled: () => false,
    });

    expect(fetchShardSpy).toHaveBeenCalled();
    expect(result).toBeDefined();
  });

  it('falls back to structures shard on neighbourhood when initialFocusSlug stays unmatched after planets and stars, and skips shard fallback off-neighbourhood', async () => {
    vi.spyOn(searchRepo, 'loadSearchCorpusForFilter').mockResolvedValue([SAMPLE_ENTRIES[0]]);
    const structureEntry: CompactSearchEntry = {
      i: 'test-nebula-cluster',
      n: 'Test Nebula Cluster',
      k: 5,
      p: [12, 4, 1],
    };
    const fetchShardSpy = vi
      .spyOn(searchRepo, 'fetchSearchShard')
      .mockImplementation(async (shardName) => {
        if (shardName === 'structures') {
          return [structureEntry];
        }
        return [];
      });

    const store = createSpatialEntityStore();
    const result = await runSearchCorpusPrewarm({
      initialFilter: 'all',
      activeSearch: '?focus=test-nebula-cluster',
      initialQuery: '',
      syncUrl: true,
      activeScope: 'neighbourhood',
      store,
      layerIndex: [],
      loadedLayers: [],
      resolveCurrentFocusSlug: () => 'test-nebula-cluster',
      updateResultsAndSelection: vi.fn(),
      setStatus: vi.fn(),
      fallbackFocusIdRef: { current: null },
      isCancelled: () => false,
    });

    expect(fetchShardSpy).toHaveBeenCalledWith('planets');
    expect(fetchShardSpy).toHaveBeenCalledWith('stars');
    expect(fetchShardSpy).toHaveBeenCalledWith('structures');
    expect(result?.some((entry) => entry.i === 'test-nebula-cluster')).toBe(true);
    expect(store.getState().focusedId).toBe('test-nebula-cluster');

    // Off-neighbourhood route (e.g. galaxy) does not fetch neighbourhood shards for focus
    fetchShardSpy.mockClear();
    const galaxyStore = createSpatialEntityStore();
    await runSearchCorpusPrewarm({
      initialFilter: 'all',
      activeSearch: '?focus=test-galaxy-region',
      initialQuery: '',
      syncUrl: true,
      activeScope: 'galaxy',
      store: galaxyStore,
      layerIndex: [],
      loadedLayers: [],
      resolveCurrentFocusSlug: () => 'test-galaxy-region',
      updateResultsAndSelection: vi.fn(),
      setStatus: vi.fn(),
      fallbackFocusIdRef: { current: null },
      isCancelled: () => false,
    });
    expect(fetchShardSpy).not.toHaveBeenCalled();
  });

  it('loads only startup shard on passive mount with empty query and non-search route', async () => {
    const loadSpy = vi
      .spyOn(searchRepo, 'loadSearchCorpusForFilter')
      .mockResolvedValue(SAMPLE_ENTRIES);

    const store = createSpatialEntityStore();
    await runSearchCorpusPrewarm({
      initialFilter: 'all',
      activeSearch: '',
      initialQuery: '',
      syncUrl: true,
      isSearchRoute: false,
      store,
      layerIndex: [],
      loadedLayers: [],
      resolveCurrentFocusSlug: () => null,
      updateResultsAndSelection: vi.fn(),
      setStatus: vi.fn(),
      fallbackFocusIdRef: { current: null },
      isCancelled: () => false,
    });

    expect(loadSpy).toHaveBeenCalledWith('startup');
  });

  it('respects URL searchCategory filter on cold load when syncUrl is true and initialFilter is all', async () => {
    const loadSpy = vi
      .spyOn(searchRepo, 'loadSearchCorpusForFilter')
      .mockResolvedValue(SAMPLE_ENTRIES);
    vi.spyOn(searchRepo, 'fetchSearchShard').mockResolvedValue(SAMPLE_ENTRIES);

    const store = createSpatialEntityStore();
    const updateResultsSpy = vi.fn();

    await runSearchCorpusPrewarm({
      initialFilter: 'all',
      activeSearch: '?q=Tau&searchCategory=stars',
      initialQuery: '',
      syncUrl: true,
      isSearchRoute: true,
      store,
      layerIndex: [],
      loadedLayers: [],
      resolveCurrentFocusSlug: () => null,
      updateResultsAndSelection: updateResultsSpy,
      setStatus: vi.fn(),
      fallbackFocusIdRef: { current: null },
      isCancelled: () => false,
    });

    expect(loadSpy).toHaveBeenCalledWith('stars');
    expect(updateResultsSpy).toHaveBeenCalled();
    expect(updateResultsSpy.mock.calls[0]?.[0]?.filter).toBe('stars');
  });
});
