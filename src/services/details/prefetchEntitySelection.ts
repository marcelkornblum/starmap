import {
  fetchDetailRecord,
  fetchSummaryNode,
  getCachedDetailRecord,
  getCachedSummaryNode,
  type DetailRecordKind,
} from '../../data/detailsRepository';
import {
  areEntityAnnotationsCached,
  fetchEntityAnnotations,
} from '../../data/layerRepository';
import { toAnnotationLookupKey, toUrlSlug } from '../../utils/datasetLayerSlugs';

let hoverPrefetchTimer: ReturnType<typeof setTimeout> | null = null;

/** Maps a search item kind and Solar System flag to a repository `DetailRecordKind` when known. */
export function resolveSearchDetailKind(
  entityKind: string | undefined,
  isSolarSystem?: boolean,
): DetailRecordKind | undefined {
  if (entityKind === 'galactic-structure') return 'structure';
  if (entityKind === 'minor-body') return 'minor-body';
  if (entityKind === 'star-system') return 'system';
  if (isSolarSystem && (entityKind === 'planet' || entityKind === 'moon' || entityKind === 'dwarf-planet')) {
    return 'solar-body';
  }
  return undefined;
}

export function cancelHoverPrefetch(): void {
  if (hoverPrefetchTimer !== null) {
    clearTimeout(hoverPrefetchTimer);
    hoverPrefetchTimer = null;
  }
}

export function scheduleHoverPrefetch(
  entityId: string | null | undefined,
  systemId?: string | null,
  delayMs = 80,
  forceInTest = false,
  kind?: DetailRecordKind,
): void {
  cancelHoverPrefetch();
  if (typeof window === 'undefined' && !forceInTest) return;
  if (!forceInTest && import.meta.env.MODE === 'test') return;

  hoverPrefetchTimer = setTimeout(() => {
    hoverPrefetchTimer = null;
    prefetchEntitySelection(entityId, systemId, forceInTest, kind);
  }, delayMs);
}

export function prefetchEntitySelection(
  entityId: string | null | undefined,
  systemId?: string | null,
  forceInTest = false,
  kind?: DetailRecordKind,
): void {
  if (typeof window === 'undefined' && !forceInTest) return;
  if (!forceInTest && import.meta.env.MODE === 'test') return;

  const rawTarget = (entityId ?? '').trim();
  const rawSys = (systemId ?? rawTarget).trim();
  if (!rawSys) return;

  const isDistinctTarget = Boolean(rawTarget && rawTarget !== rawSys);
  const sysKind = isDistinctTarget ? undefined : kind;
  const skipSysSummary =
    sysKind === 'structure' || sysKind === 'minor-body' || sysKind === 'solar-body';
  const sysIds = Array.from(new Set([rawSys, toUrlSlug(rawSys)].filter(Boolean)));
  for (const id of sysIds) {
    if (!getCachedDetailRecord(id)) {
      void fetchDetailRecord(sysKind ? { id, kind: sysKind } : { id }).catch(() => undefined);
    }
    if (!skipSysSummary && !getCachedSummaryNode(id)) {
      void fetchSummaryNode(id).catch(() => undefined);
    }
  }

  if (isDistinctTarget && !getCachedDetailRecord(rawTarget)) {
    void fetchDetailRecord(kind ? { id: rawTarget, kind } : { id: rawTarget }).catch(
      () => undefined,
    );
  }

  const lookupIds = [
    toAnnotationLookupKey(rawTarget || rawSys),
    rawSys,
    toUrlSlug(rawSys),
  ].filter(Boolean);
  if (!areEntityAnnotationsCached(lookupIds)) {
    void fetchEntityAnnotations(lookupIds).catch(() => undefined);
  }
}
