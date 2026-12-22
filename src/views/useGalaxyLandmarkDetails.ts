import { useEffect, useMemo, useSyncExternalStore } from 'react';
import {
  GALACTIC_CENTRE_TARGET_ID,
  SOL_REFERENCE_TARGET,
} from '../config/referenceTargets';
import {
  fetchDetailRecord,
  fetchSolPrimaryShard,
  getCachedDetailRecord,
  getCachedSummaryNode,
  getDetailsRepositoryVersion,
  isSolPrimaryShardCached,
  subscribeDetailsRepository,
} from '../data/detailsRepository';
import type { GalaxyLandmarkDetailsData } from '../data/galaxySceneDataTypes';

/**
 * Hydrates Sol and Galactic Centre landmark records for `/galaxy` inside the view layer
 * and returns a memoised snapshot suitable for passing to `GalaxyScene`.
 * Failed or aborted loads preserve silent fallback semantics.
 */
export function useGalaxyLandmarkDetails(): GalaxyLandmarkDetailsData {
  const detailsVersion = useSyncExternalStore(
    subscribeDetailsRepository,
    getDetailsRepositoryVersion,
    getDetailsRepositoryVersion,
  );

  useEffect(() => {
    const needSolDetail = !getCachedDetailRecord(SOL_REFERENCE_TARGET.id);
    const needSolPrimary = needSolDetail && !isSolPrimaryShardCached();
    const needGalacticCentre = !getCachedDetailRecord(GALACTIC_CENTRE_TARGET_ID);
    if (!needSolDetail && !needSolPrimary && !needGalacticCentre) {
      return undefined;
    }
    const controller = new AbortController();
    if (needSolDetail) {
      void fetchDetailRecord({ id: SOL_REFERENCE_TARGET.id, kind: 'system' }, fetch, controller.signal).catch(() => undefined);
    }
    if (needSolPrimary) {
      void fetchSolPrimaryShard(fetch, controller.signal).catch(() => false);
    }
    if (needGalacticCentre) {
      void fetchDetailRecord({ id: GALACTIC_CENTRE_TARGET_ID, kind: 'structure' }, fetch, controller.signal).catch(() => undefined);
    }
    return () => {
      controller.abort();
    };
  }, [detailsVersion]);

  return useMemo<GalaxyLandmarkDetailsData>(() => {
    void detailsVersion;
    const solDetail = getCachedDetailRecord(SOL_REFERENCE_TARGET.id);
    const solSummary = getCachedSummaryNode(SOL_REFERENCE_TARGET.id);
    const solPrimaryBodyDetail = getCachedDetailRecord(`${SOL_REFERENCE_TARGET.id}-A`);
    const galacticCentreDetail = getCachedDetailRecord(GALACTIC_CENTRE_TARGET_ID);
    return {
      ...(solDetail ? { solDetail } : {}),
      ...(solSummary ? { solSummary } : {}),
      ...(solPrimaryBodyDetail ? { solPrimaryBodyDetail } : {}),
      ...(galacticCentreDetail ? { galacticCentreDetail } : {}),
    };
  }, [detailsVersion]);
}
