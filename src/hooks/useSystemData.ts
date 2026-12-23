import { useEffect, useSyncExternalStore } from 'react';
import { SOL_REFERENCE_TARGET } from '../config/referenceTargets';
import {
  fetchSolPrimaryShard,
  getDetailsRepositoryVersion,
  isSolPrimaryShardCached,
  subscribeDetailsRepository,
  type DecodedDetailRecord,
  type DetailRecordKind,
} from '../data/detailsRepository';
import type { SystemSummaryNode } from '../types/astro';
import { useEntityDetails } from './useEntityDetails';

export interface UseSystemDataResult {
  readonly systemSummary: SystemSummaryNode | undefined;
  readonly systemDetail: DecodedDetailRecord | undefined;
  readonly focusedDetail: DecodedDetailRecord | undefined;
  readonly isLoading: boolean;
  readonly isFocusedLoading: boolean;
  readonly detailsVersion?: number;
}

export function useSystemData(
  systemId: string | null | undefined,
  focusedEntityId?: string | null,
  focusedKind?: DetailRecordKind,
): UseSystemDataResult {
  const needsDistinctFocused = Boolean(
    focusedEntityId && focusedEntityId !== systemId,
  );

  const {
    detail: systemDetail,
    summary: systemSummary,
    isLoading: isSystemLoading,
  } = useEntityDetails(systemId, needsDistinctFocused ? undefined : focusedKind);

  const {
    detail: distinctFocusedDetail,
    isLoading: isFocusedLoading,
  } = useEntityDetails(needsDistinctFocused ? focusedEntityId : null, focusedKind);

  const detailsVersion = useSyncExternalStore(
    subscribeDetailsRepository,
    getDetailsRepositoryVersion,
    getDetailsRepositoryVersion,
  );

  useEffect(() => {
    if (systemId !== SOL_REFERENCE_TARGET.id || isSolPrimaryShardCached()) {
      return undefined;
    }
    const controller = new AbortController();
    void fetchSolPrimaryShard(fetch, controller.signal).catch(() => false);
    return () => {
      controller.abort();
    };
  }, [systemId, detailsVersion]);

  const focusedDetail = needsDistinctFocused ? distinctFocusedDetail : systemDetail;
  const distinctFocusedPending = needsDistinctFocused && isFocusedLoading;
  const isLoading = isSystemLoading || distinctFocusedPending;

  return {
    systemSummary,
    systemDetail,
    focusedDetail,
    isLoading,
    isFocusedLoading: distinctFocusedPending,
    detailsVersion,
  };
}
