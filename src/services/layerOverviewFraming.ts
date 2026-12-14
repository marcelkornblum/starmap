import { SOL_REFERENCE_TARGET } from '../config/referenceTargets';
import { resolveLayerItemMapHref } from './layerCardNavigation';
import {
  findFocusedEntryInCorpus,
  resolveEntryCategory,
} from './search/searchCorpusHelpers';
import {
  extractUniqueSpatialPositions,
  resolveSearchFramingAction,
  type SearchFramingAction,
  type SearchFramingItem,
  type SearchFramingPolicyOptions,
} from './search/searchFramingPolicy';
import { computeEarthSkyFraming } from '../utils/earthSkyFraming';
import type {
  DatasetLayerEntry,
  DatasetLayerManifest,
} from '../types/datasetLayers';
import type { SearchCategoryKey } from '../types/search';
import type { CompactSearchEntry } from '../utils/compactDataTypes';
import { getOrderedLayerEntries } from '../utils/datasetLayerCodec';
import {
  stripLayerTargetPrefix,
  toCanonicalLayerSlug,
  toUrlSlug,
} from '../utils/datasetLayerSlugs';
import { serializeStarmapSearchParams } from '../utils/url';

function deriveFallbackCategory(
  targetType: DatasetLayerEntry['targetType'],
): SearchCategoryKey {
  if (targetType === 'planet' || targetType === 'moon') {
    return 'planets';
  }
  if (targetType === 'structure') {
    return 'structures';
  }
  return 'stars';
}

/**
 * Maps an ordered dataset layer manifest and search corpus into spatial framing items
 * compatible with the unified search framing policy.
 */
export function buildLayerOverviewFramingItems(
  layer: DatasetLayerManifest,
  corpus: readonly CompactSearchEntry[],
): SearchFramingItem[] {
  const solSlug = toUrlSlug(SOL_REFERENCE_TARGET.id);
  const orderedEntries = getOrderedLayerEntries(layer);

  return orderedEntries.map((entry) => {
    const cleanId = stripLayerTargetPrefix(entry.targetId);
    const itemSlug = toUrlSlug(cleanId);
    const systemSlug = entry.systemId ? toUrlSlug(entry.systemId) : '';

    const systemEntry =
      (entry.systemId
        ? findFocusedEntryInCorpus(entry.systemId, corpus)
        : undefined) ??
      (entry.resolvedName
        ? findFocusedEntryInCorpus(entry.resolvedName, corpus)
        : undefined);

    const directEntry =
      findFocusedEntryInCorpus(entry.targetId, corpus) ??
      (cleanId !== entry.targetId
        ? findFocusedEntryInCorpus(cleanId, corpus)
        : undefined);

    const isSolarSystem =
      directEntry?.z === 1 ||
      systemEntry?.z === 1 ||
      systemSlug === solSlug ||
      itemSlug === solSlug;

    const position =
      directEntry?.p ??
      systemEntry?.p ??
      (isSolarSystem ? SOL_REFERENCE_TARGET.coordinatesPc : undefined);

    const category = directEntry
      ? resolveEntryCategory(directEntry)
      : deriveFallbackCategory(entry.targetType);

    const entityKind =
      entry.targetType === 'system' ? 'star-system' : entry.targetType;

    return {
      id: itemSlug,
      category,
      entityKind,
      href: resolveLayerItemMapHref(entry, corpus),
      position,
      isSolarSystem,
      systemId: entry.systemId,
      parentBodyId: entry.parentBodyId,
    };
  });
}

/**
 * Converts an interactive map scale href (`/system/<slug>` or `/planet/<slug>`)
 * into a Discover overview scale href with `?select=layer:<slug>&layer=<slug>` only.
 */
export function toDiscoverOverviewScaleHref(
  mapScaleHref: string,
  layerId: string,
): string {
  const withoutHash = mapScaleHref.split('#')[0] ?? '';
  const pathname = withoutHash.split('?')[0] ?? '';
  const discoverPath =
    pathname.startsWith('/system/') || pathname.startsWith('/planet/')
      ? `/discover${pathname}`
      : pathname;

  const layerSlug = toCanonicalLayerSlug(layerId);
  const params = new URLSearchParams();
  params.set('select', `layer:${layerSlug}`);
  params.set('layer', layerSlug);

  const qs = serializeStarmapSearchParams(params);
  return qs ? `${discoverPath}?${qs}` : discoverPath;
}

/**
 * Resolves the camera/navigation framing action for opening a dataset layer overview.
 */
export function resolveLayerOverviewFramingAction(
  layer: DatasetLayerManifest,
  corpus: readonly CompactSearchEntry[],
  options?: SearchFramingPolicyOptions,
): SearchFramingAction {
  const items = buildLayerOverviewFramingItems(layer, corpus);
  const action = resolveSearchFramingAction(items, options);

  if (action.kind === 'enter-scale') {
    return {
      ...action,
      href: toDiscoverOverviewScaleHref(action.href, layer.layerId),
    };
  }

  if (
    layer.overviewCamera?.mode === 'earth-sky' &&
    action.kind === 'frame-neighbourhood'
  ) {
    const positions = extractUniqueSpatialPositions(items);
    const earthSky = computeEarthSkyFraming(positions, options);
    if (earthSky) {
      return {
        kind: 'frame-neighbourhood',
        target: earthSky.target,
        distance: earthSky.distance,
        direction: earthSky.direction,
        up: earthSky.up,
        unlockOrthographic: true,
        matchCount: earthSky.matchCount,
      };
    }
  }

  return action;
}
