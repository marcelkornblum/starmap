import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useKeyboardShortcuts } from '../../../hooks/useKeyboardShortcuts';
import { extractUrlLayerId } from '../../../services/search/searchUrlSelection';
import { useUIStore } from '../../../stores/useUIStore';
import type { DatasetLayerIndexEntry } from '../../../types/datasetLayers';
import { findCanonLayerById } from '../../../utils/datasetLayerSlugs';
import { isDiscoverPathname } from '../../../utils/spatialRoute';
import { parseLayerQueryParam } from '../../../utils/url';

export function useSpatialKeyboardShortcuts(enabled: boolean): void {
  const options = useMemo(() => ({ enabled }), [enabled]);
  useKeyboardShortcuts(options);
}

export const DESKTOP_DOCK_BREAKPOINT_PX = 1280;

export interface ResolvePrimaryPanelsOptions {
  readonly detailsPanel?: React.ReactNode;
  readonly directionsPanel?: React.ReactNode;
  readonly isDetailsOpen?: boolean;
  readonly isDirectionsOpen?: boolean;
  readonly primaryPanelPriority?: 'details' | 'directions';
  readonly dualPanelPolicy?: 'auto' | 'single' | 'simultaneous';
  readonly isWideViewport?: boolean;
}

export interface ResolvePrimaryPanelsMetaResult {
  readonly content: React.ReactNode;
  readonly isShowingDetails: boolean;
}

export function resolvePrimaryPanelsMeta({
  detailsPanel,
  directionsPanel,
  isDetailsOpen = true,
  isDirectionsOpen = true,
  primaryPanelPriority = 'directions',
  dualPanelPolicy = 'auto',
  isWideViewport = false,
}: ResolvePrimaryPanelsOptions): ResolvePrimaryPanelsMetaResult {
  const showDetails = Boolean(detailsPanel && isDetailsOpen);
  const showDirections = Boolean(directionsPanel && isDirectionsOpen);

  if (!showDetails && !showDirections) {
    return { content: null, isShowingDetails: false };
  }
  if (showDetails && !showDirections) {
    return { content: detailsPanel, isShowingDetails: true };
  }
  if (!showDetails && showDirections) {
    return { content: directionsPanel, isShowingDetails: false };
  }

  const isSimultaneous =
    dualPanelPolicy === 'simultaneous' || (dualPanelPolicy === 'auto' && isWideViewport);

  if (isSimultaneous) {
    const content = React.createElement(
      React.Fragment,
      null,
      primaryPanelPriority === 'directions'
        ? React.createElement(React.Fragment, null, directionsPanel, detailsPanel)
        : React.createElement(React.Fragment, null, detailsPanel, directionsPanel),
    );
    return { content, isShowingDetails: true };
  }

  const isShowingDetails = primaryPanelPriority === 'details';
  return {
    content: isShowingDetails ? detailsPanel : directionsPanel,
    isShowingDetails,
  };
}

export function resolvePrimaryPanels(options: ResolvePrimaryPanelsOptions): React.ReactNode {
  return resolvePrimaryPanelsMeta(options).content;
}

function useViewportMediaQuery(
  query: string,
  fallbackMatches: (viewportWidth: number) => boolean,
): boolean {
  const [matches, setMatches] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    return typeof window.matchMedia === 'function'
      ? window.matchMedia(query).matches
      : fallbackMatches(window.innerWidth);
  });

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
      return;
    }
    const mql = window.matchMedia(query);
    const onChange = (event: MediaQueryListEvent) => {
      setMatches(event.matches);
    };
    if (typeof mql.addEventListener === 'function') {
      mql.addEventListener('change', onChange);
      return () => mql.removeEventListener('change', onChange);
    } else if (typeof mql.addListener === 'function') {
      mql.addListener(onChange);
      return () => mql.removeListener(onChange);
    }
  }, [query]);

  return matches;
}

export function useIsWideViewport(): boolean {
  return useViewportMediaQuery('(min-width: 1920px)', (width) => width >= 1920);
}

export function useIsMobileViewport(): boolean {
  return useViewportMediaQuery('(max-width: 767px)', (width) => width < 768);
}

export interface ResolveSpatialShellDiscoverStateOptions {
  readonly mode: 'spatial' | 'document';
  readonly pathname: string;
  readonly locationSearch: string;
  readonly activeWorkspace?: 'map' | 'discover' | 'guide';
  readonly layerIndex: readonly DatasetLayerIndexEntry[];
}

export interface SpatialShellDiscoverState {
  readonly isDiscoverWorkspace: boolean;
  readonly activeLayerSlug: string | null;
  readonly showDiscoverBrowser: boolean;
}

export function resolveSpatialShellDiscoverState({
  mode,
  pathname,
  locationSearch,
  activeWorkspace,
  layerIndex,
}: ResolveSpatialShellDiscoverStateOptions): SpatialShellDiscoverState {
  const isDiscoverWorkspace = isDiscoverPathname(pathname) || activeWorkspace === 'discover';
  const rawLayerSlug =
    parseLayerQueryParam(new URLSearchParams(locationSearch).get('layer'))?.layerSlug ?? null;
  const resolvedUrlLayerEntry = rawLayerSlug
    ? findCanonLayerById(rawLayerSlug, layerIndex)
    : undefined;
  const activeLayerSlug = extractUrlLayerId(locationSearch, layerIndex);
  const hasResolvedOrLoadingLayer =
    rawLayerSlug !== null && (layerIndex.length === 0 || resolvedUrlLayerEntry !== undefined);
  const showDiscoverBrowser =
    mode === 'spatial' && isDiscoverWorkspace && !hasResolvedOrLoadingLayer;

  return {
    isDiscoverWorkspace,
    activeLayerSlug,
    showDiscoverBrowser,
  };
}

export function shouldCloseBodiesDrawerOnClick(
  target: EventTarget | null,
  viewportWidth: number,
): boolean {
  if (viewportWidth >= DESKTOP_DOCK_BREAKPOINT_PX) {
    return false;
  }
  const el = target && typeof (target as Element).closest === 'function' ? (target as Element) : null;
  if (!el) {
    return false;
  }
  if (el.closest('[data-bodies-select="true"]')) {
    return true;
  }
  const anchor = el.closest('a[href]');
  if (!anchor) {
    return false;
  }
  if (anchor.getAttribute('data-stretch-link') === 'true') {
    return true;
  }
  const href = anchor.getAttribute('href') ?? '';
  return !href.startsWith('/guide/') && !href.includes('/guide/');
}

export function useSpatialShellBodiesDrawerState(
  initialBodiesDrawerOpen: boolean | undefined,
  controlledBodiesOpen: boolean | undefined,
  onBodiesDrawerOpenChange: ((isOpen: boolean) => void) | undefined,
) {
  const activeDrawer = useUIStore((s) => s.activeDrawer);
  const setActiveDrawer = useUIStore((s) => s.setActiveDrawer);
  const [isLocallyOverridden, setIsLocallyOverridden] = useState(false);
  const [initialStoreDrawer] = useState(activeDrawer);

  useEffect(() => {
    if (controlledBodiesOpen === undefined && initialBodiesDrawerOpen !== undefined && !isLocallyOverridden) {
      setActiveDrawer(initialBodiesDrawerOpen ? 'bodies' : null);
    }
  }, [controlledBodiesOpen, initialBodiesDrawerOpen, isLocallyOverridden, setActiveDrawer]);

  const isBodiesDrawerOpen =
    controlledBodiesOpen !== undefined
      ? controlledBodiesOpen
      : initialBodiesDrawerOpen !== undefined && !isLocallyOverridden && activeDrawer === initialStoreDrawer
        ? initialBodiesDrawerOpen
        : activeDrawer === 'bodies';

  const setDrawerState = useCallback(
    (next: boolean) => {
      setIsLocallyOverridden(true);
      if (controlledBodiesOpen !== undefined) {
        onBodiesDrawerOpenChange?.(next);
      } else {
        setActiveDrawer(next ? 'bodies' : null);
        onBodiesDrawerOpenChange?.(next);
      }
    },
    [controlledBodiesOpen, onBodiesDrawerOpenChange, setActiveDrawer],
  );

  const handleToggle = useCallback(() => setDrawerState(!isBodiesDrawerOpen), [isBodiesDrawerOpen, setDrawerState]);
  const handleClose = useCallback(() => setDrawerState(false), [setDrawerState]);

  return { isBodiesDrawerOpen, handleToggle, handleClose };
}
