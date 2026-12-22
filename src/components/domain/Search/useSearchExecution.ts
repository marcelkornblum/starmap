import { useCallback, useEffect, useRef, useState } from 'react';
import { getCachedCorpusForFilter } from '../../../data/searchRepository';
import { escalateSearchBackgroundWarmup } from '../../../data/searchBackgroundWarmup';
import type { GroupedSearchResults, SearchResultItem } from '../../../services/search/searchTypes';
import type { SearchCategoryFilter } from '../../../types/search';
import type { CompactSearchEntry } from '../../../utils/compactDataTypes';
import type { SearchExecutionStatus } from './SearchContext';
import { SEARCH_MIN_QUERY_LENGTH, searchCatalog } from './searchHelpers';
import { syncSearchUrlParams } from './searchUrlSync';
import { syncSelectedSystemsToStore } from './searchStoreSync';
import {
  executeSyncCorpusSearch,
  fetchAndComputeAsyncSearch,
} from './asyncSearchExecutor';
import type { UseSearchExecutionOptions, UseSearchExecutionReturn } from './searchExecutionTypes';
import {
  prefetchEntitySelection,
  resolveSearchDetailKind,
} from '../../../services/details/prefetchEntitySelection';
import { useOptionalRouter } from '../../../hooks/useSpaLocation';
import { parseSpatialRouteTarget } from '../../../utils/spatialRoute';

export const useSearchExecution = ({
  initialQuery,
  initialFilter,
  initialCorpus,
  limitPerCategory,
  syncUrl,
  isSync,
  effectiveDebounceMs,
  activePathname,
  activeSearch,
  store,
  layerIndex,
  loadedLayers,
  onSelectResult,
  searchRootRef,
  setIsFocused,
  lastSelfWrittenSearchRef,
}: UseSearchExecutionOptions): UseSearchExecutionReturn => {
  const router = useOptionalRouter();
  const activeScope = parseSpatialRouteTarget(activePathname ?? '')?.scope ?? 'neighbourhood';
  const [query, setQueryState] = useState<string>(initialQuery);
  const [filter, setFilterState] = useState<SearchCategoryFilter>(initialFilter);

  const initialAvailableCorpus =
    initialCorpus ?? getCachedCorpusForFilter(filter);
  const initialSystemEntries = getCachedCorpusForFilter('all');

  const [status, setStatus] = useState<SearchExecutionStatus>(() =>
    initialAvailableCorpus && query.trim().length > 0 ? 'ready' : 'idle',
  );
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const [results, setResults] = useState<GroupedSearchResults>(() =>
    searchCatalog(initialAvailableCorpus && query.trim().length > 0 ? initialAvailableCorpus : [], {
      query,
      filter,
      limitPerCategory,
      systemEntries: initialSystemEntries,
    }),
  );

  const requestSeqRef = useRef<number>(0);
  const activeAbortControllerRef = useRef<AbortController | null>(null);
  const deferredSearchTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const layerDataRef = useRef({ layerIndex, loadedLayers });
  useEffect(() => {
    layerDataRef.current = { layerIndex, loadedLayers };
  });

  useEffect(() => () => {
    activeAbortControllerRef.current?.abort();
    activeAbortControllerRef.current = null;
    if (deferredSearchTimerRef.current !== null) {
      clearTimeout(deferredSearchTimerRef.current);
      deferredSearchTimerRef.current = null;
    }
  }, []);

  const updateResultsAndSelection = useCallback(
    (
      nextResults: GroupedSearchResults,
      overrideSearch?: string,
      overrideCorpus?: readonly CompactSearchEntry[],
    ): void => {
      setResults(nextResults);

      if (nextResults.query.trim().length >= 3) {
        const topHit =
          nextResults.groups.stars.items[0] ??
          nextResults.groups.planets.items[0] ??
          nextResults.groups['minor-bodies'].items[0] ??
          nextResults.groups.structures.items[0];
        if (topHit) {
          prefetchEntitySelection(
            topHit.id,
            topHit.systemId,
            undefined,
            resolveSearchDetailKind(topHit.entityKind, topHit.isSolarSystem),
          );
        }
      }

      const effectiveSearch = overrideSearch ?? activeSearch;
      const effectiveCorpus =
        overrideCorpus ??
        initialCorpus ??
        getCachedCorpusForFilter('all') ??
        getCachedCorpusForFilter(nextResults.filter) ??
        [];

      syncSelectedSystemsToStore(
        store,
        nextResults,
        effectiveSearch,
        effectiveCorpus,
        layerDataRef.current.layerIndex,
        layerDataRef.current.loadedLayers,
        activeScope,
      );
    },
    [activeScope, activeSearch, initialCorpus, store],
  );

  const submitSearch = useCallback(
    async (
      overrideQuery?: string,
      overrideFilter?: SearchCategoryFilter,
    ): Promise<void> => {
      const requestedQuery = overrideQuery ?? query;
      const activeQuery =
        requestedQuery.trim().length >= SEARCH_MIN_QUERY_LENGTH ? requestedQuery : '';
      const activeFilter = overrideFilter ?? filter;
      const currentSeq = ++requestSeqRef.current;
      activeAbortControllerRef.current?.abort();

      if (!activeQuery.trim()) {
        activeAbortControllerRef.current = null;
        updateResultsAndSelection(searchCatalog([], { query: '', filter: activeFilter, limitPerCategory }));
        setStatus('idle');
        setErrorMessage(null);
        return;
      }

      const controller = new AbortController();
      activeAbortControllerRef.current = controller;
      const isCurrent = () => requestSeqRef.current === currentSeq && !controller.signal.aborted;
      const syncCorpus = initialCorpus ?? getCachedCorpusForFilter(activeFilter);
      const cachedAllCorpus = getCachedCorpusForFilter('all');

      if (syncCorpus) {
        const syncResult = executeSyncCorpusSearch({
          syncCorpus, hasInitialCorpus: Boolean(initialCorpus),
          activeQuery, activeFilter, limitPerCategory, cachedAllCorpus,
          activeScope, isCurrent, signal: controller.signal,
        });
        updateResultsAndSelection(syncResult.results, undefined, syncResult.overrideCorpus);
        setStatus('ready');
        setErrorMessage(null);
        if (syncResult.pendingExpansion) {
          void syncResult.pendingExpansion.then((expanded) => {
            if (expanded && isCurrent()) updateResultsAndSelection(expanded.results, undefined, expanded.corpus);
          });
        }
        return;
      }

      setStatus('loading');
      setErrorMessage(null);

      try {
        const computed = await fetchAndComputeAsyncSearch(
          activeQuery, activeFilter, limitPerCategory, isCurrent, activeScope, controller.signal,
        );
        if (computed && isCurrent()) {
          updateResultsAndSelection(computed);
          setStatus('ready');
        }
      } catch (err: unknown) {
        if (!isCurrent()) return;
        const message = err instanceof Error ? err.message : 'Unable to execute catalog search.';
        setErrorMessage(message);
        setStatus('error');
      }
    },
    [activeScope, filter, initialCorpus, limitPerCategory, query, updateResultsAndSelection],
  );

  const setQuery = useCallback(
    (nextQuery: string): void => {
      setQueryState(nextQuery);
      if (nextQuery.trim().length > 0) {
        setIsFocused(true);
        if (!initialCorpus) {
          escalateSearchBackgroundWarmup();
        }
      }

      if (deferredSearchTimerRef.current !== null) {
        clearTimeout(deferredSearchTimerRef.current);
        deferredSearchTimerRef.current = null;
      }

      const searchQuery =
        nextQuery.trim().length >= SEARCH_MIN_QUERY_LENGTH ? nextQuery : '';
      const executeSync = searchQuery.length === 0 || isSync;

      if (executeSync) {
        if (syncUrl) syncSearchUrlParams(nextQuery, filter, router, activePathname ?? '', activeSearch, lastSelfWrittenSearchRef);
        void submitSearch(searchQuery, filter);
        return;
      }

      deferredSearchTimerRef.current = setTimeout(() => {
        deferredSearchTimerRef.current = null;
        if (syncUrl) syncSearchUrlParams(nextQuery, filter, router, activePathname ?? '', activeSearch, lastSelfWrittenSearchRef);
        void submitSearch(searchQuery, filter);
      }, effectiveDebounceMs);
    },
    [activePathname, activeSearch, effectiveDebounceMs, filter, initialCorpus, isSync, lastSelfWrittenSearchRef, router, setIsFocused, submitSearch, syncUrl],
  );

  const setFilter = useCallback(
    (nextFilter: SearchCategoryFilter): void => {
      if (deferredSearchTimerRef.current !== null) {
        clearTimeout(deferredSearchTimerRef.current);
        deferredSearchTimerRef.current = null;
      }
      if (!initialCorpus) {
        escalateSearchBackgroundWarmup({
          includeMinorBodies: nextFilter === 'all' || nextFilter === 'minor-bodies',
        });
      }
      setFilterState(nextFilter);
      if (syncUrl) syncSearchUrlParams(query, nextFilter, router, activePathname ?? '', activeSearch, lastSelfWrittenSearchRef);
      void submitSearch(query, nextFilter);
    },
    [activePathname, activeSearch, initialCorpus, lastSelfWrittenSearchRef, query, router, submitSearch, syncUrl],
  );

  const dismissSearch = useCallback(
    (item?: SearchResultItem): void => {
      if (deferredSearchTimerRef.current !== null) {
        clearTimeout(deferredSearchTimerRef.current);
        deferredSearchTimerRef.current = null;
      }
      if (
        typeof document !== 'undefined' &&
        searchRootRef.current &&
        document.activeElement instanceof HTMLElement &&
        searchRootRef.current.contains(document.activeElement)
      ) {
        document.activeElement.blur();
      }
      if (item) {
        ++requestSeqRef.current;
        activeAbortControllerRef.current?.abort();
        activeAbortControllerRef.current = null;
        setQueryState('');
        setIsFocused(false);
        setStatus('idle');
        setErrorMessage(null);
        setResults(searchCatalog([], { query: '', filter, limitPerCategory }));
        if (!item.href.includes('select=')) {
          store.getState().setSelectedIds([]);
        }
        if (onSelectResult) onSelectResult(item);
        return;
      }
      setQueryState('');
      setIsFocused(false);
      if (syncUrl) syncSearchUrlParams('', filter, router, activePathname ?? '', activeSearch, lastSelfWrittenSearchRef);
      void submitSearch('', filter);
    },
    [activePathname, activeSearch, filter, lastSelfWrittenSearchRef, limitPerCategory, onSelectResult, router, searchRootRef, setIsFocused, store, submitSearch, syncUrl],
  );

  return {
    query, setQueryState,
    filter, setFilterState,
    status, setStatus,
    errorMessage, setErrorMessage,
    results, setResults,
    updateResultsAndSelection,
    submitSearch,
    setQuery, setFilter, dismissSearch,
  };
};
