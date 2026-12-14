import { DEFAULT_ORIGIN_TARGETS } from '../config/referenceTargets';
import type { ObservationalConfidence } from '../types/astro';
import type {
  DatasetLayerEntry,
  DatasetLayerKind,
  DatasetLayerManifest,
  DatasetLayerSourceMeta,
} from '../types/datasetLayers';
import type { CompactSearchEntry } from '../utils/compactDataTypes';
import {
  stripLayerTargetPrefix,
  toCanonicalLayerSlug,
  toUrlSlug,
} from '../utils/datasetLayerSlugs';
import { serializeStarmapSearchParams } from '../utils/url';
import type { OrbitTargetView } from './details/detailsNavigation';
import {
  findFocusedEntryInCorpus,
  resolveResultDisplayTitle,
} from './search/searchCorpusHelpers';

export interface LayerCardStepLink {
  readonly index: number;
  readonly itemSlug: string;
  readonly title: string;
  readonly href: string;
  readonly isActive: boolean;
}

export interface ActiveLayerOverviewCardModel {
  readonly mode: 'overview';
  readonly layerId: string;
  readonly layerSlug: string;
  readonly title: string;
  readonly subtitle?: string;
  readonly kind: DatasetLayerKind;
  readonly kindLabel: string;
  readonly description: string;
  readonly itemCount: number;
  readonly source?: DatasetLayerSourceMeta;
  readonly firstItemTitle?: string;
  readonly startHref: string;
  readonly prevHref: string;
  readonly prevLabel: string;
  readonly prevSubtitle?: string;
  readonly nextHref: string;
  readonly nextLabel: string;
  readonly nextSubtitle?: string;
  readonly steps: readonly LayerCardStepLink[];
  readonly closeHref: string;
}

export interface ActiveLayerItemCardModel {
  readonly mode: 'item';
  readonly layerId: string;
  readonly layerSlug: string;
  readonly layerTitle: string;
  readonly subtitle?: string;
  readonly kind: DatasetLayerKind;
  readonly kindLabel: string;
  readonly overviewHref: string;
  readonly stepIndex: number;
  readonly totalItems: number;
  readonly itemSlug: string;
  readonly itemTitle: string;
  readonly text: string;
  readonly confidence?: ObservationalConfidence;
  readonly prevHref: string;
  readonly prevLabel: string;
  readonly prevSubtitle?: string;
  readonly nextHref: string;
  readonly nextLabel: string;
  readonly nextSubtitle?: string;
  readonly steps: readonly LayerCardStepLink[];
  readonly inspectMapHref: string;
  readonly closeHref: string;
}

export type ActiveLayerCardModel =
  | ActiveLayerOverviewCardModel
  | ActiveLayerItemCardModel;

export interface LayerItemTargetResult {
  readonly itemSlug: string;
  readonly targetView: OrbitTargetView;
  readonly href: string;
}

export interface ResolveActiveLayerCardInput {
  readonly layerParam?: string | null;
  readonly currentPathname: string;
  readonly currentSearch: string;
  readonly corpus?: readonly CompactSearchEntry[];
  readonly layers: readonly DatasetLayerManifest[];
}

/**
 * Minimal layer identity needed to build an item target href.
 */
export interface LayerItemTargetLayer {
  readonly layerId: string;
}

/**
 * Entry-like fields needed to build an item target href. Satisfied by both
 * `DatasetLayerEntry` (manifests) and `DecodedEntityAnnotation` (by-entity shards).
 */
export interface LayerItemTargetFields {
  readonly targetId: string;
  readonly targetType: DatasetLayerEntry['targetType'];
  readonly systemId: string;
  readonly inUniverseName?: string;
  readonly resolvedName?: string;
  readonly subtitle?: string;
  readonly parentBodyId?: string;
}

const SYSTEM_SCOPED_TARGET_TYPES: ReadonlySet<string> = new Set(['planet', 'star']);

interface LayerItemTargetContext {
  readonly itemSlug: string;
  readonly focusSlug: string;
  readonly centerSlug: string;
  readonly targetView: OrbitTargetView;
  readonly discoverPathname: string;
  readonly mapPathname: string;
}

function resolveLayerItemTargetContext(
  entry: LayerItemTargetFields,
  corpus?: readonly CompactSearchEntry[],
  currentPathname?: string,
): LayerItemTargetContext {
  const cleanId = stripLayerTargetPrefix(entry.targetId);
  const itemSlug = toUrlSlug(cleanId);

  const resolvedSystemEntry = corpus
    ? (entry.systemId
        ? findFocusedEntryInCorpus(entry.systemId, corpus)
        : undefined) ??
      (entry.resolvedName
        ? findFocusedEntryInCorpus(entry.resolvedName, corpus)
        : undefined)
    : undefined;

  const systemName = resolvedSystemEntry
    ? resolveResultDisplayTitle(resolvedSystemEntry)
    : undefined;

  const sysSlug = toUrlSlug(systemName || entry.systemId || cleanId);

  const isMoonTarget =
    entry.targetType === 'moon' ||
    (Boolean(entry.parentBodyId) && entry.parentBodyId !== entry.systemId);
  const isInPlaceSystemPath = Boolean(
    currentPathname?.startsWith('/discover/system/') ||
      currentPathname?.startsWith('/system/'),
  );
  const isStarOrPlanetTarget =
    SYSTEM_SCOPED_TARGET_TYPES.has(entry.targetType) ||
    (isInPlaceSystemPath && Boolean(entry.systemId));

  if (isMoonTarget) {
    const parentPlanetSlug = toUrlSlug(
      entry.parentBodyId ?? DEFAULT_ORIGIN_TARGETS.intraSystemOriginId,
    );
    const encodedParent = encodeURIComponent(parentPlanetSlug);
    return {
      itemSlug,
      focusSlug: itemSlug,
      centerSlug: itemSlug,
      targetView: 'planet',
      discoverPathname: `/discover/planet/${encodedParent}`,
      mapPathname: `/planet/${encodedParent}`,
    };
  }

  if (isStarOrPlanetTarget) {
    const encodedSys = encodeURIComponent(sysSlug);
    return {
      itemSlug,
      focusSlug: itemSlug,
      centerSlug: itemSlug,
      targetView: 'system',
      discoverPathname: `/discover/system/${encodedSys}`,
      mapPathname: `/system/${encodedSys}`,
    };
  }

  const isSystemTarget =
    entry.targetType === 'system' || entry.targetId === entry.systemId;
  const focusSlug =
    corpus &&
    resolvedSystemEntry &&
    isSystemTarget &&
    !findFocusedEntryInCorpus(cleanId, corpus)
      ? toUrlSlug(resolvedSystemEntry.i)
      : itemSlug;

  return {
    itemSlug,
    focusSlug,
    centerSlug: sysSlug,
    targetView: 'neighbourhood',
    discoverPathname: '/discover',
    mapPathname: '/neighbourhood',
  };
}

/**
 * Pure helper resolving the orbit-context navigation target href and view for a layer entry.
 */
export function resolveLayerItemTargetHref(
  layer: LayerItemTargetLayer,
  entry: LayerItemTargetFields,
  corpus?: readonly CompactSearchEntry[],
  currentPathname?: string,
): LayerItemTargetResult {
  const layerSlug = toCanonicalLayerSlug(layer.layerId);
  const { itemSlug, focusSlug, centerSlug, targetView, discoverPathname } =
    resolveLayerItemTargetContext(entry, corpus, currentPathname);

  const params = new URLSearchParams();
  params.set('center', centerSlug);
  params.set('focus', focusSlug);
  params.set('select', `layer:${layerSlug}`);
  params.set('layer', `${layerSlug}:${itemSlug}`);

  const qs = serializeStarmapSearchParams(params);
  const href = `${discoverPathname}?${qs}`;

  return {
    itemSlug,
    targetView,
    href,
  };
}

/**
 * Pure helper resolving the layer-free interactive map href (`/neighbourhood`,
 * `/system/<sysSlug>`, or `/planet/<parentPlanetSlug>`) with only `center` and `focus`.
 */
export function resolveLayerItemMapHref(
  entry: LayerItemTargetFields,
  corpus?: readonly CompactSearchEntry[],
  currentPathname?: string,
): string {
  const { focusSlug, centerSlug, mapPathname } = resolveLayerItemTargetContext(
    entry,
    corpus,
    currentPathname,
  );

  const params = new URLSearchParams();
  params.set('center', centerSlug);
  params.set('focus', focusSlug);

  const qs = serializeStarmapSearchParams(params);
  return `${mapPathname}?${qs}`;
}

/**
 * Pure helper building the close/dismiss href returning cleanly to `/discover`.
 */
export function buildLayerCloseHref(): string {
  return '/discover';
}

export function resolveLayerKindLabel(kind: DatasetLayerKind): string {
  switch (kind) {
    case 'scientific-overlay':
      return 'Scientific Layer';
    case 'fictional-canon':
      return 'Fictional Canon';
    case 'custom-user':
      return 'Custom Layer';
  }
}
