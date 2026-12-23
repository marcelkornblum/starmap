import { describe, expect, it, vi, beforeEach } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';
import * as spaLocationModule from '../../../hooks/useSpaLocation';
import * as prefetchModule from '../../../services/details/prefetchEntitySelection';
import * as searchRepo from '../../../data/searchRepository';
import { useSearchExecution } from './useSearchExecution';
import { createSpatialEntityStore } from '../../canvas/entity/SpatialEntityStore';
import type { CompactSearchEntry } from '../../../utils/compactDataTypes';

const TEST_CORPUS: readonly CompactSearchEntry[] = [
  { i: 'sol', n: 'Sol', m: [-26.74, 'G2V', 8, 1], h: 1, a: 'sol' },
  { i: 'tau-ceti', n: 'Tau Ceti', m: [3.49, 'G8V', 4, 1], h: 1, a: 'tau ceti' },
];

describe('useSearchExecution', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('initialises with given query and filter and returns search results in sync mode', () => {
    const store = createSpatialEntityStore();
    const searchRootRef = { current: document.createElement('div') };
    const setIsFocused = vi.fn();

    const { result } = renderHook(() =>
      useSearchExecution({
        initialQuery: 'Sol',
        initialFilter: 'all',
        initialCorpus: TEST_CORPUS,
        syncUrl: false,
        isSync: true,
        effectiveDebounceMs: 0,
        activeSearch: '',
        store,
        layerIndex: [],
        loadedLayers: [],
        searchRootRef,
        setIsFocused,
      }),
    );

    expect(result.current.query).toBe('Sol');
    expect(result.current.filter).toBe('all');
    expect(result.current.status).toBe('ready');
    expect(result.current.results.totalMatches).toBeGreaterThanOrEqual(1);
    expect(result.current.results.groups.stars.items.some((i) => i.id === 'sol')).toBe(true);
  });

  it('updates query and executes search immediately in sync mode', () => {
    const store = createSpatialEntityStore();
    const searchRootRef = { current: document.createElement('div') };
    const setIsFocused = vi.fn();

    const { result } = renderHook(() =>
      useSearchExecution({
        initialQuery: '',
        initialFilter: 'all',
        initialCorpus: TEST_CORPUS,
        syncUrl: false,
        isSync: true,
        effectiveDebounceMs: 0,
        activeSearch: '',
        store,
        layerIndex: [],
        loadedLayers: [],
        searchRootRef,
        setIsFocused,
      }),
    );

    act(() => {
      result.current.setQuery('Tau Ceti');
    });

    expect(result.current.query).toBe('Tau Ceti');
    expect(result.current.results.groups.stars.items.some((i) => i.id === 'tau-ceti')).toBe(true);
  });

  it('updates filter and filters results', () => {
    const store = createSpatialEntityStore();
    const searchRootRef = { current: document.createElement('div') };
    const setIsFocused = vi.fn();

    const { result } = renderHook(() =>
      useSearchExecution({
        initialQuery: 'Tau Ceti',
        initialFilter: 'all',
        initialCorpus: TEST_CORPUS,
        syncUrl: false,
        isSync: true,
        effectiveDebounceMs: 0,
        activeSearch: '',
        store,
        layerIndex: [],
        loadedLayers: [],
        searchRootRef,
        setIsFocused,
      }),
    );

    act(() => {
      result.current.setFilter('planets');
    });

    expect(result.current.filter).toBe('planets');
    // Tau Ceti is a star, so under planets filter it should have 0 items
    expect(result.current.results.groups.planets.items).toHaveLength(0);
  });

  it('dismisses search and unfocuses via dismissSearch', () => {
    const store = createSpatialEntityStore();
    const searchRootRef = { current: document.createElement('div') };
    const setIsFocused = vi.fn();

    const { result } = renderHook(() =>
      useSearchExecution({
        initialQuery: 'Sol',
        initialFilter: 'all',
        initialCorpus: TEST_CORPUS,
        syncUrl: false,
        isSync: true,
        effectiveDebounceMs: 0,
        activeSearch: '',
        store,
        layerIndex: [],
        loadedLayers: [],
        searchRootRef,
        setIsFocused,
      }),
    );

    act(() => {
      result.current.dismissSearch();
    });

    expect(setIsFocused).toHaveBeenCalledWith(false);
  });

  it('dismisses search synchronously when selecting a search result item', () => {
    const store = createSpatialEntityStore();
    store.getState().setSelectedIds(['sol']);
    const searchRootRef = { current: document.createElement('div') };
    const setIsFocused = vi.fn();
    const onSelectResult = vi.fn();

    const { result } = renderHook(() =>
      useSearchExecution({
        initialQuery: 'Sol',
        initialFilter: 'all',
        initialCorpus: TEST_CORPUS,
        syncUrl: false,
        isSync: true,
        effectiveDebounceMs: 0,
        activeSearch: '',
        store,
        layerIndex: [],
        loadedLayers: [],
        searchRootRef,
        setIsFocused,
        onSelectResult,
      }),
    );

    const mockItem = {
      id: 'tau-ceti',
      name: 'Tau Ceti',
      category: 'stars' as const,
      entityKind: 'star-system' as const,
      reticleType: 'stellar-system' as const,
      targetView: 'neighbourhood' as const,
      href: '/neighbourhood?focus=tau-ceti',
      score: 1.0,
    };

    act(() => {
      result.current.dismissSearch(mockItem);
    });

    expect(setIsFocused).toHaveBeenCalledWith(false);
    expect(result.current.query).toBe('');
    expect(result.current.status).toBe('idle');
    expect(result.current.errorMessage).toBeNull();
    expect(store.getState().selectedIds.size).toBe(0);
    expect(onSelectResult).toHaveBeenCalledWith(mockItem);
  });

  it('prefetches top hit entity selection when query is 3 or more characters', () => {
    const prefetchSpy = vi.spyOn(prefetchModule, 'prefetchEntitySelection');
    const store = createSpatialEntityStore();
    const searchRootRef = { current: document.createElement('div') };
    const setIsFocused = vi.fn();

    const { result } = renderHook(() =>
      useSearchExecution({
        initialQuery: '',
        initialFilter: 'all',
        initialCorpus: TEST_CORPUS,
        syncUrl: false,
        isSync: true,
        effectiveDebounceMs: 0,
        activeSearch: '',
        store,
        layerIndex: [],
        loadedLayers: [],
        searchRootRef,
        setIsFocused,
      }),
    );

    act(() => {
      result.current.setQuery('Tau');
    });

    expect(prefetchSpy).toHaveBeenCalledWith('tau-ceti', undefined, undefined, 'system');
  });

  it('records lastSelfWrittenSearchRef when setQuery and setFilter sync URL params', () => {
    const navigateSpy = vi.fn().mockResolvedValue(undefined);
    vi.spyOn(spaLocationModule, 'useOptionalRouter').mockReturnValue({
      navigate: navigateSpy,
      state: { location: { pathname: '/neighbourhood', searchStr: '' } },
    } as never);

    const store = createSpatialEntityStore();
    const searchRootRef = { current: document.createElement('div') };
    const lastSelfWrittenSearchRef = { current: null };

    const { result } = renderHook(() =>
      useSearchExecution({
        initialQuery: '',
        initialFilter: 'all',
        initialCorpus: TEST_CORPUS,
        syncUrl: true,
        isSync: true,
        effectiveDebounceMs: 0,
        activePathname: '/neighbourhood',
        activeSearch: '',
        store,
        layerIndex: [],
        loadedLayers: [],
        searchRootRef,
        setIsFocused: vi.fn(),
        lastSelfWrittenSearchRef,
      }),
    );

    act(() => {
      result.current.setQuery('Tau');
    });

    expect(lastSelfWrittenSearchRef.current).toEqual({
      pathname: '/neighbourhood',
      q: 'Tau',
      cat: '',
      layer: '',
    });

    act(() => {
      result.current.setFilter('stars');
    });

    expect(lastSelfWrittenSearchRef.current).toEqual({
      pathname: '/neighbourhood',
      q: 'Tau',
      cat: 'stars',
      layer: '',
    });
  });

  it('merges on-demand galactic-catalog prefix shard entries into cached sync corpus results', async () => {
    vi.spyOn(searchRepo, 'getCachedCorpusForFilter').mockImplementation((filter) =>
      filter === 'structures' || filter === 'all' ? TEST_CORPUS : undefined,
    );
    vi.spyOn(searchRepo, 'getCachedGalacticCatalogPrefixShard').mockReturnValue(undefined);
    const prefixSpy = vi
      .spyOn(searchRepo, 'fetchGalacticCatalogPrefixShard')
      .mockResolvedValue([
        {
          i: 'westerlund-1',
          k: 5,
          n: 'Westerlund 1',
          p: [3200, -2400, -50],
          V: 'g',
        },
      ]);

    const store = createSpatialEntityStore();
    const searchRootRef = { current: document.createElement('div') };

    const { result } = renderHook(() =>
      useSearchExecution({
        initialQuery: '',
        initialFilter: 'structures',
        syncUrl: false,
        isSync: true,
        effectiveDebounceMs: 0,
        activePathname: '/galaxy',
        activeSearch: '',
        store,
        layerIndex: [],
        loadedLayers: [],
        searchRootRef,
        setIsFocused: vi.fn(),
      }),
    );

    act(() => {
      result.current.setQuery('Westerlund');
    });

    await waitFor(() => {
      expect(
        result.current.results.groups.structures.items.some((i) => i.id === 'westerlund-1'),
      ).toBe(true);
    });
    expect(prefixSpy).toHaveBeenCalledWith('w', fetch, expect.any(AbortSignal));
  });

  it('aborts in-flight search AbortSignal on unmount', () => {
    vi.spyOn(searchRepo, 'getCachedCorpusForFilter').mockReturnValue(undefined);
    let capturedSignal: AbortSignal | undefined;
    vi.spyOn(searchRepo, 'loadSearchCorpusForFilter').mockImplementation(
      (_filter, _fetcher, signal) => {
        capturedSignal = signal;
        return new Promise(() => {});
      },
    );
    vi.spyOn(searchRepo, 'fetchGalacticCatalogPrefixShard').mockImplementation(
      () => new Promise(() => {}),
    );

    const store = createSpatialEntityStore();
    const searchRootRef = { current: document.createElement('div') };

    const { result, unmount } = renderHook(() =>
      useSearchExecution({
        initialQuery: '',
        initialFilter: 'all',
        syncUrl: false,
        isSync: true,
        effectiveDebounceMs: 0,
        activePathname: '/galaxy',
        activeSearch: '',
        store,
        layerIndex: [],
        loadedLayers: [],
        searchRootRef,
        setIsFocused: vi.fn(),
      }),
    );

    act(() => {
      result.current.setQuery('Westerlund');
    });

    expect(capturedSignal).toBeInstanceOf(AbortSignal);
    expect(capturedSignal?.aborted).toBe(false);

    unmount();
    expect(capturedSignal?.aborted).toBe(true);
  });
});
