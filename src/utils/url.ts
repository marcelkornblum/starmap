import { toCanonicalLayerSlug, toUrlSlug } from './datasetLayerSlugs';

export const STAR_TYPES_GUIDE_PATH = '/guide/star-types' as const;
export const PLANET_TYPES_GUIDE_PATH = '/guide/planet-types' as const;
export const METRICS_GUIDE_PATH = '/guide/metrics' as const;
export const HAZARDS_GUIDE_PATH = '/guide/hazards' as const;
export const LEGEND_GUIDE_PATH = '/guide/legend' as const;

/**
 * Resolves a public asset path against the application's base URL (import.meta.env.BASE_URL).
 */
export const resolveDataUrl = (path: string): string => {
  const base = import.meta.env?.BASE_URL ?? '/';
  return `${base}${path.replace(/^\//, '')}`;
};

/**
 * Resolves an application route path against the application's base URL (import.meta.env.BASE_URL).
 */
export const resolveAppHref = (href?: string | null): string | undefined => {
  if (href === undefined || href === null) {
    return undefined;
  }
  if (!href) {
    return href;
  }
  if (
    href.startsWith('#') ||
    href.startsWith('http://') ||
    href.startsWith('https://') ||
    href.startsWith('mailto:') ||
    href.startsWith('tel:')
  ) {
    return href;
  }
  const base = (import.meta.env?.BASE_URL ?? '/').replace(/\/+$/, '');
  if (!base || base === '/') {
    return href.startsWith('/') ? href : `/${href}`;
  }
  const cleanHref = href.startsWith('/') ? href : `/${href}`;
  if (cleanHref === base || cleanHref.startsWith(`${base}/`) || cleanHref.startsWith(`${base}?`)) {
    return cleanHref;
  }
  return `${base}${cleanHref}`;
};

/**
 * Builds the URL to the Star Type Guide view for a given spectral class.
 */
export const buildStarTypeGuideHref = (spectralType: string): string => {
  const trimmed = spectralType.trim();
  if (!trimmed || trimmed === 'Unknown') {
    return STAR_TYPES_GUIDE_PATH;
  }
  return `${STAR_TYPES_GUIDE_PATH}/${encodeURIComponent(trimmed)}`;
};

/**
 * Builds the URL to the Planet Type Guide view for a given planetary composition class.
 */
export const buildPlanetTypeGuideHref = (planetType?: string): string => {
  if (!planetType) {
    return PLANET_TYPES_GUIDE_PATH;
  }
  const trimmed = planetType.trim();
  if (!trimmed || trimmed === 'Unknown') {
    return PLANET_TYPES_GUIDE_PATH;
  }
  return `${PLANET_TYPES_GUIDE_PATH}/${encodeURIComponent(trimmed)}`;
};

/**
 * Builds the URL to the Telemetry Metrics Guide view for a given metric.
 */
export const buildMetricGuideHref = (
  metricId?: string,
  focusId?: string,
): string => {
  if (!metricId) {
    return METRICS_GUIDE_PATH;
  }
  const trimmed = metricId.trim();
  if (!trimmed || trimmed === 'Unknown') {
    return METRICS_GUIDE_PATH;
  }
  const baseHref = `${METRICS_GUIDE_PATH}/${encodeURIComponent(trimmed)}`;
  const trimmedFocus = focusId?.trim();
  if (trimmedFocus) {
    return `${baseHref}?focus=${encodeURIComponent(trimmedFocus)}`;
  }
  return baseHref;
};

/**
 * Builds the URL to the Environmental Hazards Guide view.
 */
export const buildHazardGuideHref = (hazardCode?: string): string => {
  if (!hazardCode) {
    return HAZARDS_GUIDE_PATH;
  }
  const trimmed = hazardCode.trim().toLowerCase();
  if (!trimmed || trimmed === 'unknown') {
    return HAZARDS_GUIDE_PATH;
  }
  return `${HAZARDS_GUIDE_PATH}/${encodeURIComponent(trimmed)}`;
};

/**
 * Pure parser extracting `{ layerSlug, itemSlug? }` from a URL `?layer=` query parameter.
 */
export function parseLayerQueryParam(
  rawLayerParam?: string | null,
): { layerSlug: string; itemSlug?: string } | null {
  if (!rawLayerParam || typeof rawLayerParam !== 'string') {
    return null;
  }
  const trimmed = rawLayerParam.trim();
  if (!trimmed) {
    return null;
  }

  const withoutPrefix = trimmed.replace(/^(?:layer|overlay):/i, '');
  const colonIndex = withoutPrefix.indexOf(':');

  if (colonIndex === -1) {
    const layerSlug = toCanonicalLayerSlug(withoutPrefix);
    return layerSlug ? { layerSlug } : null;
  }

  const layerPart = withoutPrefix.slice(0, colonIndex);
  const itemPart = withoutPrefix.slice(colonIndex + 1);

  const layerSlug = toCanonicalLayerSlug(layerPart);
  if (!layerSlug) {
    return null;
  }

  const itemSlug = toUrlSlug(itemPart);
  return itemSlug ? { layerSlug, itemSlug } : { layerSlug };
}

/**
 * Formats a 3D coordinate tuple as a `"x,y,z"` URL `?center=` string rounded to one decimal place.
 */
export function formatCenterCoordString(x: number, y: number, z: number): string {
  return `${x.toFixed(1)},${y.toFixed(1)},${z.toFixed(1)}`;
}

/**
 * Parses a `"x,y,z"` coordinate string (per DEC-R014a) into a 3D tuple.
 * Returns `undefined` for entity slugs or malformed strings.
 */
export function parseCenterCoordinatesString(
  value?: string | null,
): [number, number, number] | undefined {
  if (!value || typeof value !== 'string') return undefined;
  const parts = value.split(',');
  if (parts.length !== 3) return undefined;
  const rawX = parts[0]?.trim();
  const rawY = parts[1]?.trim();
  const rawZ = parts[2]?.trim();
  if (!rawX || !rawY || !rawZ) return undefined;
  const x = Number(rawX);
  const y = Number(rawY);
  const z = Number(rawZ);
  if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) return undefined;
  return [x, y, z];
}

/**
 * Pure predicate checking whether a URL search string contains an explicit single-entity `?focus=<slug>` parameter.
 */
export const hasExplicitFocusParam = (searchString: string): boolean => {
  const params = new URLSearchParams(searchString);
  const focusParam = params.get('focus');
  if (!focusParam) {
    return false;
  }
  return toUrlSlug(focusParam).length > 0;
};

/**
 * Restores literal `:` and `,` delimiters in an encoded URL query string per RFC 3986 §3.4.
 */
export const preserveStarmapSearchDelimiters = (queryString: string): string =>
  queryString.replace(/%3A/gi, ':').replace(/%2C/gi, ',');

/**
 * Serialises `URLSearchParams` whilst preserving literal `:` and `,` delimiters.
 */
export const serializeStarmapSearchParams = (params: URLSearchParams): string =>
  preserveStarmapSearchDelimiters(params.toString());

/**
 * Filters comma-separated `?select=` tokens using `keepToken`, trimming whitespace
 * and returning `null` when no tokens remain.
 */
export const filterSelectParamValue = (
  rawSelect: string,
  keepToken: (token: string) => boolean,
): string | null => {
  const kept = rawSelect
    .split(',')
    .map((token) => token.trim())
    .filter((token) => token.length > 0 && keepToken(token));
  return kept.length > 0 ? kept.join(',') : null;
};
