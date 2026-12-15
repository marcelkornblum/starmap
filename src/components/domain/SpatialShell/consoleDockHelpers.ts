import { filterNonLayerSelectValue } from '../../../services/details/detailsCamera';
import {
  isDiscoverPathname,
  normalizeRoutePathname,
  parseSpatialNavigationTarget,
} from '../../../utils/spatialRoute';
import { filterSelectParamValue, serializeStarmapSearchParams } from '../../../utils/url';

export function isSpatialMapPath(pathname: string): boolean {
  const pathOnly = (pathname.split('?')[0] ?? '').split('#')[0] ?? '';
  const normalizedPathname = normalizeRoutePathname(pathOnly);
  return (
    normalizedPathname === '/galaxy' ||
    normalizedPathname.startsWith('/galaxy/') ||
    normalizedPathname === '/neighbourhood' ||
    normalizedPathname.startsWith('/system/') ||
    normalizedPathname.startsWith('/planet/')
  );
}

function filterNonSearchSelectValue(rawSelect: string): string | null {
  return filterSelectParamValue(rawSelect, (token) => token.toLowerCase() !== 'search');
}

function sanitizeHrefSearch(
  pathname: string,
  rawSearch: string,
  stripKeys: ReadonlySet<string>,
  filterSelect: (rawSelect: string) => string | null,
): string {
  const cleanSearch = rawSearch.startsWith('?') ? rawSearch.slice(1) : rawSearch;
  if (!cleanSearch) {
    return pathname;
  }
  const inParams = new URLSearchParams(cleanSearch);
  const outParams = new URLSearchParams();
  for (const [key, val] of inParams.entries()) {
    if (stripKeys.has(key) || val.length === 0) {
      continue;
    }
    if (key === 'select') {
      const filtered = filterSelect(val);
      if (filtered !== null) {
        outParams.append('select', filtered);
      }
    } else {
      outParams.append(key, val);
    }
  }
  const qs = serializeStarmapSearchParams(outParams);
  return qs ? `${pathname}?${qs}` : pathname;
}

const MAP_STRIPPED_PARAMS = new Set(['layer']);
const DISCOVER_STRIPPED_PARAMS = new Set(['q', 'searchCategory']);

/**
 * Strips layer-specific query state (`layer` and `layer:*` tokens in `select`)
 * before persisting `lastMapHref`, preserving literal `:` and `,` separators.
 */
export function sanitizeLastMapHref(pathname: string, rawSearch: string): string {
  const normalizedPathname = normalizeRoutePathname(pathname);
  return sanitizeHrefSearch(normalizedPathname, rawSearch, MAP_STRIPPED_PARAMS, filterNonLayerSelectValue);
}

/**
 * Strips ephemeral search query state (`q`, `searchCategory`, and `'search'` tokens
 * in `select`) before persisting `lastDiscoverHref`, preserving literal `:` and `,`.
 */
export function sanitizeLastDiscoverHref(pathname: string, rawSearch: string): string {
  const normalizedPathname = normalizeRoutePathname(pathname);
  return sanitizeHrefSearch(
    normalizedPathname,
    rawSearch,
    DISCOVER_STRIPPED_PARAMS,
    filterNonSearchSelectValue,
  );
}

export interface ResolveConsoleDockConfigOptions {
  readonly mode: 'spatial' | 'document';
  readonly activeWorkspace?: 'map' | 'discover' | 'guide';
  readonly companionMapHref?: string;
  readonly lastMapHref: string;
  readonly lastDiscoverHref?: string;
  readonly pathname: string;
  readonly locationSearch?: string;
}

const extractHrefPathname = (href: string): string | undefined => {
  const rawPathname = href.split('?')[0]?.split('#')[0];
  return rawPathname ? normalizeRoutePathname(rawPathname) : undefined;
};

export function resolveConsoleDockConfig({
  mode,
  activeWorkspace,
  companionMapHref,
  lastMapHref,
  lastDiscoverHref,
  pathname,
  locationSearch,
}: ResolveConsoleDockConfigOptions): {
  readonly activeItem: 'map' | 'discover' | 'guide';
  readonly mapHref: string;
  readonly discoverHref: string;
  readonly guideHref: string;
  readonly suppressActiveNavigation: boolean;
} {
  const normalizedPathname = normalizeRoutePathname(pathname);
  const isDiscoverRoute = isDiscoverPathname(normalizedPathname);
  const isDiscoverWorkspaceRoute =
    isDiscoverRoute ||
    (mode === 'spatial' &&
      parseSpatialNavigationTarget(normalizedPathname)?.workspace === 'discover');
  const isMapRoute = mode === 'spatial' && isSpatialMapPath(normalizedPathname);
  const isGuideRoute =
    normalizedPathname === '/guide' || normalizedPathname.startsWith('/guide/');

  const activeItem: 'map' | 'discover' | 'guide' =
    isDiscoverRoute || activeWorkspace === 'discover'
      ? 'discover'
      : (activeWorkspace ??
        (isDiscoverWorkspaceRoute
          ? 'discover'
          : mode === 'document' && isGuideRoute
            ? 'guide'
            : 'map'));

  const suppressActiveNavigation =
    activeItem === 'discover'
      ? isDiscoverRoute
      : activeItem === 'map'
        ? isMapRoute
        : isGuideRoute;

  let mapHref: string;
  if (isMapRoute) {
    if (locationSearch !== undefined) {
      mapHref = sanitizeLastMapHref(normalizedPathname, locationSearch);
    } else {
      mapHref =
        lastMapHref && extractHrefPathname(lastMapHref) === normalizedPathname
          ? lastMapHref
          : normalizedPathname;
    }
  } else if (activeItem === 'guide') {
    mapHref =
      lastMapHref && lastMapHref !== '/neighbourhood'
        ? lastMapHref
        : (companionMapHref ?? lastMapHref ?? '/neighbourhood');
  } else {
    mapHref = lastMapHref || '/neighbourhood';
  }

  let discoverHref: string;
  if (isDiscoverRoute) {
    if (locationSearch !== undefined) {
      discoverHref = sanitizeLastDiscoverHref(normalizedPathname, locationSearch);
    } else {
      discoverHref =
        lastDiscoverHref && extractHrefPathname(lastDiscoverHref) === normalizedPathname
          ? lastDiscoverHref
          : normalizedPathname;
    }
  } else {
    discoverHref = lastDiscoverHref || '/discover';
  }

  let guideHref = '/guide/star-types';
  if (isGuideRoute) {
    const trimmedSearch = locationSearch?.trim() ?? '';
    guideHref = trimmedSearch
      ? `${normalizedPathname}${trimmedSearch.startsWith('?') ? trimmedSearch : `?${trimmedSearch}`}`
      : normalizedPathname;
  }

  return {
    activeItem,
    mapHref,
    discoverHref,
    guideHref,
    suppressActiveNavigation,
  };
}
