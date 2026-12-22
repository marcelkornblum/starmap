import { useEffect, useMemo } from 'react';
import {
  useSpatialEntityStore,
  useSpatialEntityStoreApi,
} from '../components/canvas/entity/SpatialEntityContext';
import type { SpatialEntityDefinition } from '../types/spatial';
import { SOL_REFERENCE_TARGET } from '../config/referenceTargets';
import type { DecodedDetailRecord } from '../data/detailsRepository';
import {
  escalateSearchBackgroundWarmup,
  scheduleSearchBackgroundWarmup,
} from '../data/searchBackgroundWarmup';
import { useSystemData } from '../hooks/useSystemData';
import { useSearchCorpus } from '../hooks/useSearchCorpus';
import { buildFocusedEntityDetails } from '../services/details/focusedEntityDetails';
import { resolveCelestialClassification } from '../services/galaxy/hullKindClassification';
import { buildPreservedContextSearch } from '../services/details/detailsCamera';
import type { FocusedEntityDetails } from '../services/details/detailsEntityTypes';
import { useParams, useSearch } from '@tanstack/react-router';
import { findFocusedEntryInCorpus } from '../services/search/searchCorpusHelpers';
import { resolveFocusedEntityFromCorpus } from '../services/search/searchSelection';
import type { CompactSearchEntry } from '../utils/compactDataTypes';
import { toAnnotationLookupKey, toUrlSlug } from '../utils/datasetLayerSlugs';
import { parseSpatialRouteTarget } from '../utils/spatialRoute';
import type { DecodedEntityAnnotation } from '../utils/datasetLayerTypes';
import { useEntityAnnotations } from '../hooks/useLayerData';
import {
  useSpaLocation,
  type StarmapSearchParams,
} from '../hooks/useSpaLocation';

export interface UseResolvedSystemDetailsProps {
  readonly initialCorpus?: readonly CompactSearchEntry[];
  readonly locationPathname?: string;
  readonly locationSearch?: string;
  readonly systemId?: string;
}

export interface ResolvedSystemDetailsResult {
  readonly focusedDetails: FocusedEntityDetails | null;
  readonly systemContextDetails: FocusedEntityDetails | null;
  readonly focusedEntity: SpatialEntityDefinition | null;
  readonly focusedEntityId?: string;
  readonly activeCorpus: readonly CompactSearchEntry[];
  readonly canonRecords: readonly DecodedEntityAnnotation[];
  readonly urlSystemSlug: string | null;
  readonly hasExplicitFocus: boolean;
  readonly focusedDetail: DecodedDetailRecord | undefined;
  readonly systemDetail: DecodedDetailRecord | undefined;
  readonly detailsVersion?: number;
  readonly isFocusInThisSystem: boolean;
  readonly isFocusLookupPending: boolean;
  readonly targetSystemId: string;
  readonly isStartupLoading: boolean;
}

const EMPTY_CORPUS: readonly CompactSearchEntry[] = [];

export function useResolvedSystemDetails(
  { initialCorpus, locationPathname, locationSearch, systemId: propSystemId }: UseResolvedSystemDetailsProps,
  _shouldFetchShards = false,
): ResolvedSystemDetailsResult {
  const storeApi = useSpatialEntityStoreApi();
  const focusedId = useSpatialEntityStore((state) => state.focusedId);

  const { pathname, search } = useSpaLocation(
    locationPathname,
    locationSearch,
    SOL_REFERENCE_TARGET.href,
  );

  const routeParams = useParams({ strict: false }) as Record<string, string | undefined> | undefined;
  const routeSearch = useSearch({ strict: false }) as StarmapSearchParams | undefined;

  const isExplicitLocation = locationPathname !== undefined || locationSearch !== undefined;
  const rawSystemId = isExplicitLocation
    ? propSystemId
    : (routeParams?.systemId ?? propSystemId);
  const routeTarget = parseSpatialRouteTarget(pathname);
  const fallbackSlug =
    routeTarget?.scope === 'system' && routeTarget.targetId
      ? toUrlSlug(routeTarget.targetId)
      : null;
  const urlSystemSlug = toUrlSlug(rawSystemId ?? '') || fallbackSlug || null;

  const searchParams = useMemo(() => new URLSearchParams(search), [search]);
  const focusParam = isExplicitLocation
    ? (searchParams.get('focus') ?? undefined)
    : (routeSearch?.focus ?? searchParams.get('focus') ?? undefined);
  const urlFocusSlug = focusParam ? toUrlSlug(focusParam) || null : null;
  const hasExplicitFocus = Boolean(focusParam && urlFocusSlug && urlFocusSlug.length > 0);

  const { corpus, isLoading: isStartupLoading } = useSearchCorpus('startup', initialCorpus);
  const activeCorpus = corpus ?? EMPTY_CORPUS;

  const urlSystemEntry = useMemo(
    () =>
      urlSystemSlug
        ? findFocusedEntryInCorpus(urlSystemSlug, activeCorpus)
        : undefined,
    [urlSystemSlug, activeCorpus],
  );

  useEffect(() => {
    if (initialCorpus || !corpus) return;
    if (urlSystemSlug && !urlSystemEntry) {
      escalateSearchBackgroundWarmup();
    } else {
      scheduleSearchBackgroundWarmup();
    }
  }, [initialCorpus, corpus, urlSystemSlug, urlSystemEntry]);
  const targetSystemId = useMemo(
    () =>
      urlSystemEntry?.s ??
      urlSystemEntry?.i ??
      urlSystemSlug ??
      '',
    [urlSystemEntry, urlSystemSlug],
  );

  const { systemSummary, systemDetail, focusedDetail, isFocusedLoading, detailsVersion } = useSystemData(
    targetSystemId,
    urlFocusSlug ?? '',
  );
  const isFocusLookupPending = Boolean(urlFocusSlug && isFocusedLoading && !focusedDetail);

  const isFocusInThisSystem = useMemo(() => {
    if (!urlFocusSlug) return false;
    if (urlFocusSlug === urlSystemSlug || urlFocusSlug === toUrlSlug(targetSystemId)) return true;
    const matchesSolarBody =
      focusedDetail?.kind === 'solar-body' &&
      (focusedDetail.record.targetStarId === targetSystemId ||
        toUrlSlug(focusedDetail.record.targetStarId ?? '') === urlSystemSlug ||
        focusedDetail.record.parentBodyId === targetSystemId ||
        toUrlSlug(focusedDetail.record.parentBodyId ?? '') === urlSystemSlug ||
        (systemDetail?.kind === 'system' &&
          systemDetail.record.planets.some(
            (p) =>
              p.id === focusedDetail.record.parentBodyId ||
              toUrlSlug(p.id) === toUrlSlug(focusedDetail.record.parentBodyId ?? ''),
          )));
    if (matchesSolarBody) return true;
    if (systemDetail?.kind === 'system') {
      const rec = systemDetail.record;
      return (
        toUrlSlug(rec.id) === urlFocusSlug ||
        toUrlSlug(rec.name) === urlFocusSlug ||
        rec.stars.some((s) => s.id === urlFocusSlug || toUrlSlug(s.id) === urlFocusSlug || toUrlSlug(s.name) === urlFocusSlug) ||
        rec.planets.some((p) => p.id === urlFocusSlug || toUrlSlug(p.id) === urlFocusSlug || toUrlSlug(p.name) === urlFocusSlug) ||
        rec.planets.some((p) => p.satellites?.some((sat) => sat.id === urlFocusSlug || toUrlSlug(sat.id) === urlFocusSlug || toUrlSlug(sat.name) === urlFocusSlug)) ||
        Boolean(rec.disks?.some((d) => d.id === urlFocusSlug || toUrlSlug(d.id) === urlFocusSlug || toUrlSlug(d.name) === urlFocusSlug))
      );
    }
    if (activeCorpus.length > 0) {
      const entry = findFocusedEntryInCorpus(urlFocusSlug, activeCorpus);
      return Boolean(
        entry &&
          (entry.i === targetSystemId ||
            toUrlSlug(entry.i) === urlSystemSlug ||
            entry.s === targetSystemId ||
            (entry.s && toUrlSlug(entry.s) === urlSystemSlug)),
      );
    }
    return true;
  }, [urlFocusSlug, urlSystemSlug, targetSystemId, activeCorpus, systemDetail, focusedDetail]);

  const urlFocusEntity = useMemo((): SpatialEntityDefinition | null => {
    if (!urlFocusSlug || !isFocusInThisSystem) return null;
    const corpusEntity = resolveFocusedEntityFromCorpus(urlFocusSlug, activeCorpus);
    if (corpusEntity) return corpusEntity;
    if (focusedDetail?.kind === 'solar-body') {
      const rec = focusedDetail.record;
      return {
        id: rec.id,
        name: rec.name,
        position: [0, 0, 0],
        classification: resolveCelestialClassification(rec.reticleType, 'terrestrial'),
        parentBodyId: rec.parentBodyId ?? targetSystemId,
        ...(rec.reticleType ? { data: { reticleType: rec.reticleType } } : {}),
      };
    }
    return null;
  }, [urlFocusSlug, isFocusInThisSystem, activeCorpus, focusedDetail, targetSystemId]);

  const rawStoreFocused = focusedId
    ? (storeApi.getState().entities[focusedId] ?? null)
    : null;

  const isStoreFocusedInCurrentSystem =
    rawStoreFocused && urlSystemSlug
      ? toUrlSlug(rawStoreFocused.id) === urlSystemSlug ||
        toUrlSlug(rawStoreFocused.name) === urlSystemSlug ||
        toUrlSlug(rawStoreFocused.parentBodyId ?? '') === urlSystemSlug ||
        rawStoreFocused.parentBodyId === urlSystemSlug ||
        rawStoreFocused.id === urlSystemSlug
      : false;

  const storeFocusedEntity = isStoreFocusedInCurrentSystem ? rawStoreFocused : null;
  const explicitFocusedEntity = urlFocusSlug
    ? (urlFocusEntity ?? storeFocusedEntity)
    : storeFocusedEntity;

  const focusedEntity = explicitFocusedEntity;

  const matchingDisk =
    !explicitFocusedEntity &&
    urlFocusSlug &&
    systemDetail?.kind === 'system'
      ? systemDetail.record.disks?.find((d) => {
          const dSlug = toUrlSlug(d.id);
          const nameSlug = toUrlSlug(d.name);
          return dSlug === urlFocusSlug || nameSlug === urlFocusSlug;
        })
      : undefined;

  useEffect(() => {
    if (!urlFocusSlug) {
      const currentFocusedId = storeApi.getState().focusedId;
      if (
        currentFocusedId &&
        toUrlSlug(currentFocusedId) !== urlSystemSlug &&
        currentFocusedId !== urlSystemSlug &&
        currentFocusedId !== targetSystemId
      ) {
        storeApi.getState().setFocused(null);
      }
    }
  }, [urlSystemSlug, urlFocusSlug, targetSystemId, storeApi]);

  const canonLookupIds = useMemo(
    () => [
      toAnnotationLookupKey(
        matchingDisk?.id ?? focusedEntity?.id ?? targetSystemId,
      ),
      targetSystemId,
    ],
    [matchingDisk?.id, focusedEntity?.id, targetSystemId],
  );

  const canonRecords = useEntityAnnotations(canonLookupIds);

  const effectiveUrlFocusSlug = isFocusInThisSystem ? urlFocusSlug : null;
  const preservedContextSearch = useMemo(
    () => buildPreservedContextSearch(searchParams),
    [searchParams],
  );

  const systemContextDetails = useMemo(
    () =>
      buildFocusedEntityDetails({
        focusedEntity,
        corpus: activeCorpus,
        summaryNode: systemSummary,
        systemDetail,
        entityDetail: focusedDetail,
        urlSystemSlug,
        urlFocusSlug: effectiveUrlFocusSlug,
        hasExplicitFocus: Boolean(hasExplicitFocus && isFocusInThisSystem),
        canonRecords,
        viewScope: 'system',
        currentPathname: pathname,
        currentSearch: preservedContextSearch,
      }),
    [
      focusedEntity,
      activeCorpus,
      systemSummary,
      systemDetail,
      focusedDetail,
      urlSystemSlug,
      effectiveUrlFocusSlug,
      hasExplicitFocus,
      isFocusInThisSystem,
      canonRecords,
      pathname,
      preservedContextSearch,
    ],
  );

  const focusedDetails = (focusedEntity && (urlFocusSlug ? isFocusInThisSystem : true)) || matchingDisk ? systemContextDetails : null;

  return {
    focusedDetails,
    systemContextDetails,
    focusedEntity,
    focusedEntityId: focusedEntity?.id ?? matchingDisk?.id,
    activeCorpus,
    canonRecords,
    urlSystemSlug,
    hasExplicitFocus,
    focusedDetail,
    systemDetail,
    detailsVersion,
    isFocusInThisSystem,
    isFocusLookupPending,
    targetSystemId,
    isStartupLoading,
  };
}
