import { SOL_REFERENCE_TARGET } from '../config/referenceTargets';
import { resolveLayerItemMapHref } from '../services/layerCardNavigation';
import {
  findFocusedEntryInCorpus,
  resolveEntryCategory,
} from '../services/search/searchCorpusHelpers';
import {
  resolveSearchFramingAction,
  type SearchFramingAction,
  type SearchFramingItem,
  type SearchFramingPolicyOptions,
} from '../services/search/searchFramingPolicy';
import type {
  DatasetLayerEntry,
  DatasetLayerManifest,
} from '../types/datasetLayers';
import type { SearchCategoryKey } from '../types/search';
import type { CompactSearchEntry } from '../utils/compactDataTypes';
import { getOrderedLayerEntries } from '../utils/datasetLayerCodec';
import { toCanonicalLayerSlug, toUrlSlug } from '../utils/datasetLayerSlugs';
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

function stripNamespacePrefix(targetId: string): string {
  return targetId.includes(':')
    ? targetId.split(':').slice(1).join(':')
    : targetId;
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
    const cleanId = stripNamespacePrefix(entry.targetId);
    const itemSlug = toUrlSlug(cleanId);
    const systemSlug = entry.systemId ? toUrlSlug(entry.systemId) : '';

    const matchedEntry =
      findFocusedEntryInCorpus(entry.targetId, corpus) ??
      (cleanId !== entry.targetId
        ? findFocusedEntryInCorpus(cleanId, corpus)
        : undefined) ??
      (entry.systemId
        ? findFocusedEntryInCorpus(entry.systemId, corpus)
        : undefined);

    const isSolarSystem =
      matchedEntry?.z === 1 || systemSlug === solSlug || itemSlug === solSlug;

    const position =
      matchedEntry?.p ??
      (entry.systemId
        ? findFocusedEntryInCorpus(entry.systemId, corpus)?.p
        : undefined) ??
      (isSolarSystem ? SOL_REFERENCE_TARGET.coordinatesPc : undefined);

    const category = matchedEntry
      ? resolveEntryCategory(matchedEntry)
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

  return action;
}
