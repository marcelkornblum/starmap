
import { toCanonicalLayerSlug, toUrlSlug } from '../../utils/datasetLayerSlugs';
import { DEFAULT_ORIGIN_TARGETS } from '../../config/referenceTargets';
import type { SpatialScale } from '../../utils/referenceFrameOrientation';
import { filterNonLayerSelectValue } from './detailsCamera';

export type OrbitTargetView = SpatialScale;

const encodeQueryParam = (v: string): string =>
  encodeURIComponent(v)
    .replace(/%20/g, '+')
    .replace(/%3A/gi, ':')
    .replace(/%2C/gi, ',');

const buildOrbitQuerySuffix = (
  focusSlug: string | undefined,
  layerSlug: string | undefined,
  itemSlug: string,
  tag: string | undefined,
): string => {
  const parts: string[] = [];
  if (focusSlug) {
    parts.push(`focus=${encodeQueryParam(focusSlug)}`);
  }
  if (layerSlug) {
    parts.push(
      `select=layer:${encodeQueryParam(layerSlug)}`,
      `layer=${encodeQueryParam(layerSlug)}:${encodeQueryParam(itemSlug)}`,
    );
  } else if (tag) {
    parts.push(`select=tag:${encodeQueryParam(tag)}`);
  }
  return parts.length > 0 ? `?${parts.join('&')}` : '';
};

export interface EntityOrbitTargetInput {
  readonly id: string;
  readonly name?: string;
  readonly entityKind?: string;
  readonly systemId?: string;
  readonly systemName?: string;
  readonly parentBodyId?: string;
  readonly layerId?: string;
  readonly tagSlug?: string;
  readonly isSolarSystem?: boolean;
  readonly currentPathname?: string;
  readonly scale?: 'galaxy' | 'neighbourhood';
}

export interface EntityOrbitTargetResult {
  readonly targetView: OrbitTargetView;
  readonly href: string;
}

export function buildEntityOrbitTargetHref(
  input: EntityOrbitTargetInput,
): EntityOrbitTargetResult {
  const {
    id,
    name,
    entityKind,
    systemId,
    systemName,
    parentBodyId,
    layerId,
    tagSlug,
    currentPathname,
    scale,
  } = input;

  const isParentLayer =
    entityKind === 'layer' ||
    (layerId !== undefined &&
      (id === layerId || toCanonicalLayerSlug(id) === toCanonicalLayerSlug(layerId)));

  if (isParentLayer) {
    const layerSlug = toCanonicalLayerSlug(layerId || id);
    return {
      targetView: 'neighbourhood',
      href: `/discover?select=layer:${layerSlug}&layer=${layerSlug}`,
    };
  }

  const layerSlug = layerId ? toCanonicalLayerSlug(layerId) : undefined;
  const routePrefix = layerSlug ? '/discover' : '';
  const tag = tagSlug ? toUrlSlug(tagSlug.replace(/^tag:/i, '')) : undefined;
  const cleanId = id.includes(':') ? id.split(':').slice(1).join(':') : id;
  const targetSlug = toUrlSlug(name || cleanId || id);

  const isMoon =
    entityKind === 'moon' ||
    (Boolean(parentBodyId) && parentBodyId !== systemId);

  if (isMoon) {
    const parentPlanetSlug = toUrlSlug(parentBodyId ?? DEFAULT_ORIGIN_TARGETS.intraSystemOriginId);
    const moonSlug = targetSlug;
    return {
      targetView: 'planet',
      href: `${routePrefix}/planet/${encodeURIComponent(parentPlanetSlug)}${buildOrbitQuerySuffix(moonSlug, layerSlug, moonSlug, tag)}`,
    };
  }

  const isStructureKind =
    entityKind === 'structure' || entityKind === 'galactic-structure';

  if (scale === 'galaxy' && isStructureKind) {
    const galaxySlug = toUrlSlug(cleanId || id || name || '') || cleanId || id;
    return {
      targetView: 'galaxy',
      href: `/galaxy?focus=${encodeURIComponent(galaxySlug)}`,
    };
  }

  const isSystemOrStructure =
    entityKind === 'system' ||
    entityKind === 'star-system' ||
    isStructureKind ||
    id === systemId ||
    id.endsWith(`:${systemId}`) ||
    (!systemId && !parentBodyId && entityKind !== 'planet' && entityKind !== 'star');

  if (isSystemOrStructure) {
    const sysSlug = toUrlSlug(systemName ?? systemId ?? name ?? id);
    const itemSlug = toUrlSlug(systemName || cleanId || name || id);

    const currentSystemMatch =
      currentPathname && /^(?:\/discover)?\/system\/([^/?#]+)/i.exec(currentPathname.trim());
    const rawSysParam = currentSystemMatch?.[1];
    const decodedSys = (() => {
      if (!rawSysParam) return null;
      try {
        return decodeURIComponent(rawSysParam);
      } catch {
        return rawSysParam;
      }
    })();
    const currentSysSlug = decodedSys ? toUrlSlug(decodedSys) : null;
    const matchesCurrentSystem =
      currentSysSlug !== null &&
      (currentSysSlug === sysSlug ||
        currentSysSlug === toUrlSlug(systemId ?? '') ||
        currentSysSlug === toUrlSlug(id));

    if (matchesCurrentSystem) {
      const activeSystemSlug = currentSysSlug ?? sysSlug;
      return {
        targetView: 'system',
        href: `${routePrefix}/system/${encodeURIComponent(activeSystemSlug)}${buildOrbitQuerySuffix(undefined, layerSlug, itemSlug, tag)}`,
      };
    }

    return {
      targetView: 'neighbourhood',
      href: `${layerSlug ? '/discover' : '/neighbourhood'}${buildOrbitQuerySuffix(sysSlug, layerSlug, itemSlug, tag)}`,
    };
  }

  const sysSlug = toUrlSlug(systemName ?? systemId ?? name ?? id ?? DEFAULT_ORIGIN_TARGETS.interstellarOriginId);
  const itemSlug = targetSlug;
  return {
    targetView: 'system',
    href: `${routePrefix}/system/${encodeURIComponent(sysSlug)}${buildOrbitQuerySuffix(itemSlug, layerSlug, itemSlug, tag)}`,
  };
}

export const buildSystemDetailsHref = (systemNameOrId: string): string => {
  const slug = toUrlSlug(systemNameOrId);
  return `/system/${encodeURIComponent(slug || systemNameOrId.trim() || DEFAULT_ORIGIN_TARGETS.interstellarOriginId)}`;
};

export const buildSystemElementFocusHref = (
  systemNameOrId: string,
  elementNameOrId: string,
): string => {
  const baseHref = buildSystemDetailsHref(systemNameOrId);
  const focusSlug = toUrlSlug(elementNameOrId) || elementNameOrId.trim();
  if (!focusSlug) {
    return baseHref;
  }
  return `${baseHref}?focus=${encodeQueryParam(focusSlug)}`;
};

export const buildPlanetDetailsHref = (planetNameOrId: string): string => {
  const slug = toUrlSlug(planetNameOrId);
  return `/planet/${encodeURIComponent(slug || planetNameOrId.trim() || DEFAULT_ORIGIN_TARGETS.intraSystemOriginId)}`;
};

export const buildPlanetElementFocusHref = (
  planetNameOrId: string,
  elementNameOrId: string,
): string => {
  const baseHref = buildPlanetDetailsHref(planetNameOrId);
  const focusSlug = toUrlSlug(elementNameOrId) || elementNameOrId.trim();
  if (!focusSlug) {
    return baseHref;
  }
  return `${baseHref}?focus=${encodeQueryParam(focusSlug)}`;
};

const NEIGHBOURHOOD_NAV_PRESERVED_PARAMS = new Set([
  'q',
  'searchCategory',
  'select',
  'center',
  'x',
  'y',
  'z',
  'az',
  'el',
  'dist',
  'zoom',
  'route',
]);

export function buildNeighbourhoodSystemNavigationHref(
  systemId: string,
  currentSearch = '',
): string {
  const slug = toUrlSlug(systemId) || systemId.trim();

  if (
    !currentSearch ||
    (!currentSearch.includes('&') &&
      (currentSearch.startsWith('?focus=') || currentSearch.startsWith('focus=')))
  ) {
    return `/neighbourhood?focus=${encodeQueryParam(slug)}`;
  }

  const outParams = new URLSearchParams();
  outParams.set('focus', slug);

  const cleanSearch = currentSearch.startsWith('?')
    ? currentSearch.slice(1)
    : currentSearch;
  if (cleanSearch) {
    const inParams = new URLSearchParams(cleanSearch);
    for (const [key, val] of inParams.entries()) {
      if (!NEIGHBOURHOOD_NAV_PRESERVED_PARAMS.has(key)) {
        continue;
      }
      if (key === 'select') {
        const filtered = filterNonLayerSelectValue(val);
        if (filtered !== null) {
          outParams.append(key, filtered);
        }
      } else {
        outParams.append(key, val);
      }
    }
  }

  const qs = outParams.toString().replace(/%3A/gi, ':').replace(/%2C/gi, ',');
  return `/neighbourhood?${qs}`;
}


