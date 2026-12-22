import { useCallback, useEffect, useState, useSyncExternalStore } from 'react';
import {
  fetchDetailRecord,
  fetchSummaryNode,
  getCachedDetailRecord,
  getCachedSummaryNode,
  subscribeDetailsRepository,
  type DecodedDetailRecord,
  type DetailRecordKind,
} from '../data/detailsRepository';
import type { SystemSummaryNode } from '../types/astro';

export interface UseEntityDetailsResult {
  readonly detail: DecodedDetailRecord | undefined;
  readonly summary: SystemSummaryNode | undefined;
  readonly isLoading: boolean;
}

/**
 * Reactive hook providing decoded detail and summary records for a celestial entity (AUD-087 & DEC-R042).
 * Resolves synchronously on initial render if already cached in memory.
 * Subscribes to cache updates via useSyncExternalStore and automatically cancels
 * in-flight AbortSignal on unmount or entityId change.
 */
export function useEntityDetails(
  entityId: string | null | undefined,
  kind?: DetailRecordKind,
): UseEntityDetailsResult {
  const isNonSystemKind = kind === 'structure' || kind === 'minor-body' || kind === 'solar-body';
  const getDetailSnapshot = useCallback(
    () => (entityId ? getCachedDetailRecord(entityId) : undefined),
    [entityId],
  );
  const getSummarySnapshot = useCallback(
    () => (entityId && !isNonSystemKind ? getCachedSummaryNode(entityId) : undefined),
    [entityId, isNonSystemKind],
  );

  const detail = useSyncExternalStore(subscribeDetailsRepository, getDetailSnapshot);
  const summary = useSyncExternalStore(subscribeDetailsRepository, getSummarySnapshot);

  const [completedId, setCompletedId] = useState<string | null>(null);

  const isCached =
    !entityId || Boolean(detail && (isNonSystemKind || detail.kind !== 'system' || Boolean(summary)));

  const isPending = Boolean(entityId && !isCached && completedId !== entityId);

  useEffect(() => {
    if (!entityId) return undefined;

    const cachedDetail = getCachedDetailRecord(entityId);
    const cachedSummary = isNonSystemKind ? undefined : getCachedSummaryNode(entityId);
    if (cachedDetail && (isNonSystemKind || cachedDetail.kind !== 'system' || cachedSummary)) {
      return undefined;
    }

    const controller = new AbortController();
    const needDetail = !cachedDetail;
    const needSummary = !isNonSystemKind && !cachedSummary && (!cachedDetail || cachedDetail.kind === 'system');
    const lookup = kind ? { id: entityId, kind } : { id: entityId };

    void Promise.all([
      needDetail ? fetchDetailRecord(lookup, fetch, controller.signal) : Promise.resolve(undefined),
      needSummary ? fetchSummaryNode(entityId, fetch, controller.signal) : Promise.resolve(undefined),
    ])
      .catch(() => undefined)
      .finally(() => {
        if (!controller.signal.aborted) {
          const nowDetail = getCachedDetailRecord(entityId);
          const nowSummary = isNonSystemKind ? undefined : getCachedSummaryNode(entityId);
          const nowCached = Boolean(
            nowDetail && (isNonSystemKind || nowDetail.kind !== 'system' || Boolean(nowSummary)),
          );
          if (!nowCached) setCompletedId(entityId);
        }
      });

    return () => {
      controller.abort();
    };
  }, [entityId, kind, isNonSystemKind]);

  return { detail, summary, isLoading: isPending };
}
