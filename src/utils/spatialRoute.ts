import type { SpatialScale } from './referenceFrameOrientation';

/** Top-level spatial workspace owning the active 3D stage. */
export type SpatialWorkspace = 'map' | 'discover';

/** Parsed spatial navigation target extracted from a route pathname. */
export type SpatialRouteTarget = {
  readonly scope: SpatialScale;
  readonly targetId?: string;
};

/** Spatial route target paired with its owning workspace (`'map'` or `'discover'`). */
export type SpatialNavigationTarget = SpatialRouteTarget & {
  readonly workspace: SpatialWorkspace;
};

function safeDecodeSlug(raw: string): string {
  try {
    return decodeURIComponent(raw);
  } catch {
    return raw;
  }
}

function extractPathSegments(pathname: string): string[] | null {
  const withoutQueryOrHash = (pathname.split('?')[0] ?? '').split('#')[0] ?? '';
  if (!withoutQueryOrHash) {
    return null;
  }

  return withoutQueryOrHash.split('/').filter((segment) => segment.length > 0);
}

function parseScopeAndSlug(
  scopeSegment: string | undefined,
  slug: string | undefined,
): SpatialRouteTarget | null {
  if (scopeSegment === 'system' && slug) {
    return { scope: 'system', targetId: safeDecodeSlug(slug) };
  }

  if (scopeSegment === 'planet' && slug) {
    return { scope: 'planet', targetId: safeDecodeSlug(slug) };
  }

  return null;
}

/**
 * Normalises a route pathname by stripping trailing slashes while preserving `'/'`.
 */
export function normalizeRoutePathname(pathname: string): string {
  return pathname.replace(/\/+$/, '') || '/';
}

/**
 * Returns `true` when `pathname` belongs to the `/discover` workspace route
 * (any pathname whose first non-empty segment after stripping query strings
 * and hash fragments is `'discover'`).
 */
export function isDiscoverPathname(pathname: string): boolean {
  const segments = extractPathSegments(pathname);
  return segments?.[0] === 'discover';
}

/**
 * Parses a SPA pathname into a spatial scale and optional target slug.
 * Returns `null` for non-spatial routes (e.g. `/guide`, `/search`) or incomplete paths.
 */
export function parseSpatialRouteTarget(pathname: string): SpatialRouteTarget | null {
  const segments = extractPathSegments(pathname);
  if (!segments) {
    return null;
  }
  if (segments.length === 0) {
    return { scope: 'neighbourhood' };
  }

  const [rootSegment, secondSegment, thirdSegment] = segments;

  if (rootSegment === 'discover') {
    if (segments.length === 1) {
      return { scope: 'neighbourhood' };
    }
    return parseScopeAndSlug(secondSegment, thirdSegment);
  }

  if (rootSegment === 'galaxy' && segments.length === 1) {
    return { scope: 'galaxy' };
  }

  if (rootSegment === 'neighbourhood') {
    return { scope: 'neighbourhood' };
  }

  return parseScopeAndSlug(rootSegment, secondSegment);
}

/**
 * Returns the workspace (`'discover'` or `'map'`) associated with `pathname`.
 * Empty-segment root `'/'` and `/discover*` routes resolve to `'discover'`; other paths resolve to `'map'`.
 */
export function parseSpatialWorkspace(pathname: string): SpatialWorkspace {
  const segments = extractPathSegments(pathname);
  if (segments !== null && segments.length === 0) {
    return 'discover';
  }
  return isDiscoverPathname(pathname) ? 'discover' : 'map';
}

/**
 * Parses a SPA pathname into a spatial scale, optional target slug, and owning workspace.
 * Returns `null` for non-spatial routes (e.g. `/guide`, `/search`) or incomplete paths.
 */
export function parseSpatialNavigationTarget(pathname: string): SpatialNavigationTarget | null {
  const target = parseSpatialRouteTarget(pathname);
  if (!target) {
    return null;
  }
  return {
    ...target,
    workspace: parseSpatialWorkspace(pathname),
  };
}

/**
 * Returns `true` when `pathname` corresponds to a spatial 3D route
 * (`/`, `/galaxy`, `/neighbourhood`, `/neighbourhood/...`, `/system/...`, `/planet/...`,
 * `/discover`, `/discover/system/...`, `/discover/planet/...`), ignoring trailing slashes,
 * query strings, and hash fragments.
 */
export function isSpatialRoutePathname(pathname: string): boolean {
  return parseSpatialRouteTarget(pathname) !== null;
}

/** Optional landing pose override for `/galaxy` routes. */
export type GalaxyPoseMode = 'landing' | 'solar-quadrant';

let pendingSpatialNavigationTarget: SpatialNavigationTarget | null = null;
let pendingSpatialNavigationPoseMode: GalaxyPoseMode | undefined;
const pendingRouteListeners = new Set<() => void>();

/**
 * Parses an optional `?pose=` query override (`'landing' | 'solar-quadrant'`) from a query string.
 */
export function parseGalaxyPoseModeFromSearch(search: string): GalaxyPoseMode | undefined {
  if (!search) return undefined;
  const queryStart = search.indexOf('?');
  const rawQuery = queryStart >= 0 ? search.slice(queryStart + 1) : search;
  if (!rawQuery) return undefined;
  const rawPose = new URLSearchParams(rawQuery.split('#')[0] ?? '').get('pose');
  if (rawPose === 'solar-quadrant' || rawPose === 'landing') {
    return rawPose;
  }
  return undefined;
}

function stripBasePath(pathname: string): string {
  const base = (import.meta.env?.BASE_URL ?? '/').replace(/\/+$/, '');
  if (base && base !== '/' && pathname.startsWith(base)) {
    return pathname.slice(base.length) || '/';
  }
  return pathname;
}

/**
 * Publishes an immediate pending spatial route target from an anchor href prior to
 * async router chunk loading, or clears it when given `null` or a non-spatial href.
 */
export function setPendingSpatialNavigationHref(href: string | null): void {
  const normalized = href === null ? null : stripBasePath(href);
  const nextNav = normalized === null ? null : parseSpatialNavigationTarget(normalized);
  const nextPoseMode =
    nextNav?.scope === 'galaxy' && normalized !== null
      ? parseGalaxyPoseModeFromSearch(normalized)
      : undefined;
  if (
    pendingSpatialNavigationTarget?.scope === nextNav?.scope &&
    pendingSpatialNavigationTarget?.targetId === nextNav?.targetId &&
    pendingSpatialNavigationTarget?.workspace === nextNav?.workspace &&
    pendingSpatialNavigationPoseMode === nextPoseMode
  ) {
    return;
  }
  pendingSpatialNavigationTarget = nextNav;
  pendingSpatialNavigationPoseMode = nextPoseMode;
  for (const listener of pendingRouteListeners) {
    listener();
  }
}

/**
 * Returns the latest pending spatial navigation target including its owning workspace,
 * or `null` when idle.
 */
export function getPendingSpatialNavigationTarget(): SpatialNavigationTarget | null {
  return pendingSpatialNavigationTarget;
}

/**
 * Returns the pending `/galaxy` pose override (`'solar-quadrant' | 'landing'`) if present.
 */
export function getPendingSpatialNavigationPoseMode(): GalaxyPoseMode | undefined {
  return pendingSpatialNavigationPoseMode;
}

/**
 * Subscribes to changes in the pending spatial navigation target.
 */
export function subscribePendingSpatialRoute(listener: () => void): () => void {
  pendingRouteListeners.add(listener);
  return () => {
    pendingRouteListeners.delete(listener);
  };
}
