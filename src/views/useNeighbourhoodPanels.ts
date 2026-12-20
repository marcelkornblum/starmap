import { useMemo, useState } from 'react';
import type { SpatialEntityDefinition } from '../types/spatial';
import { buildJourneyPlan } from '../services/journey/journeyBuilder';
import {
  extractUrlJourneyOptionId,
  extractUrlRouteStops,
} from '../services/journey/journeyProfilesAndUrls';
import { resolveActiveLayerCard } from '../services/layerCardService';
import { useSystemData } from '../hooks/useSystemData';
import { buildFocusedEntityDetails } from '../services/details/focusedEntityDetails';
import { buildFocusedPreviewSummary } from '../services/details/detailsPreview';
import { buildNeighbourhoodMinimapOrientation } from '../services/details/neighbourhoodMinimap';
import { buildOrbitalSchematic } from '../services/details/orbitalSchematicBuilder';
import { extractNeighbourhoodBodies } from '../services/details/neighbourhoodBodiesExtractor';
import { findFocusedEntryInCorpus } from '../services/search/searchCorpusHelpers';
import { appendExtraEntriesToCorpus } from '../services/details/activeStarsCorpus';
import type {
  GalacticInstrumentApertureResult,
  SceneCameraUrlState,
} from '../services/details/detailsNavigationTypes';
import type { DatasetLayerManifest } from '../types/datasetLayers';
import type { CompactSearchEntry } from '../utils/compactDataTypes';
import { toAnnotationLookupKey } from '../utils/datasetLayerSlugs';
import { isDiscoverPathname } from '../utils/spatialRoute';
import { getCachedDetailRecord } from '../data/detailsRepository';
import { useEntityAnnotations } from '../hooks/useLayerData';
import { useActiveStarsStore } from '../stores/useActiveStarsStore';
import { useNeighbourhoodIsmStore } from '../stores/useNeighbourhoodIsmStore';

export interface UseNeighbourhoodPanelsParams {
  readonly focusedEntity: SpatialEntityDefinition | null;
  readonly apertureCorpus: readonly CompactSearchEntry[];
  readonly targetSystemId: string;
  readonly urlFocusSlug: string | null;
  readonly hasExplicitFocus: boolean;
  readonly pathname: string;
  readonly search: string;
  readonly activeCorpus: readonly CompactSearchEntry[];
  readonly loadedLayers: readonly DatasetLayerManifest[];
  readonly layerParam: string | null;
  readonly cameraState: SceneCameraUrlState;
  readonly centerEntity: SpatialEntityDefinition | null;
  readonly selectedEntities: readonly SpatialEntityDefinition[];
  readonly instrumentAperture: GalacticInstrumentApertureResult;
  readonly route?: string;
}

export const stripFocusFromSearch = (rawSearch: string): string => {
  if (!rawSearch || rawSearch === '?') {
    return '';
  }
  if (!rawSearch.includes('focus=')) {
    return rawSearch;
  }
  const clean = rawSearch.startsWith('?') ? rawSearch.slice(1) : rawSearch;
  const params = new URLSearchParams(clean);
  params.delete('focus');
  const serialized = params.toString();
  if (!serialized) {
    return '';
  }
  return `?${serialized.replace(/%3A/gi, ':').replace(/%2C/gi, ',')}`;
};

export function useNeighbourhoodPanels({
  focusedEntity,
  apertureCorpus,
  targetSystemId,
  urlFocusSlug,
  hasExplicitFocus,
  pathname,
  search,
  activeCorpus,
  loadedLayers,
  layerParam,
  cameraState,
  centerEntity,
  selectedEntities,
  instrumentAperture,
  route,
}: UseNeighbourhoodPanelsParams) {
  const canonLookupIds = useMemo(
    () => [toAnnotationLookupKey(focusedEntity?.id ?? targetSystemId), targetSystemId],
    [focusedEntity?.id, targetSystemId],
  );
  const canonRecords = useEntityAnnotations(canonLookupIds);

  const focusedEntityId = focusedEntity?.id ?? '';
  const { systemSummary, systemDetail, focusedDetail, detailsVersion } = useSystemData(
    targetSystemId,
    focusedEntityId,
  );

  const focusedExtraEntry = useMemo(() => {
    if (activeCorpus.length === 0) return undefined;
    const lookup = focusedEntity?.id || urlFocusSlug || targetSystemId;
    if (!lookup || findFocusedEntryInCorpus(lookup, activeCorpus)) {
      return undefined;
    }
    return findFocusedEntryInCorpus(lookup, apertureCorpus);
  }, [activeCorpus, apertureCorpus, focusedEntity?.id, urlFocusSlug, targetSystemId]);

  const detailsCorpus = useMemo(() => {
    if (activeCorpus.length === 0) return apertureCorpus;
    return focusedExtraEntry
      ? appendExtraEntriesToCorpus(activeCorpus, [focusedExtraEntry])
      : activeCorpus;
  }, [activeCorpus, apertureCorpus, focusedExtraEntry]);

  const focusedDetails = useMemo(
    () =>
      buildFocusedEntityDetails({
        focusedEntity,
        corpus: detailsCorpus,
        summaryNode: systemSummary,
        systemDetail,
        entityDetail: focusedDetail,
        urlSystemSlug: urlFocusSlug,
        hasExplicitFocus,
        canonRecords,
        viewScope: 'neighbourhood',
        currentPathname: pathname,
        currentSearch: search,
      }),
    [
      focusedEntity,
      detailsCorpus,
      systemSummary,
      systemDetail,
      focusedDetail,
      urlFocusSlug,
      hasExplicitFocus,
      canonRecords,
      pathname,
      search,
    ],
  );

  const selectedEntityIds = useMemo(
    () => selectedEntities.map((e) => e.id),
    [selectedEntities],
  );

  const [epochMs] = useState(() => Math.floor(Date.now() / 60_000) * 60_000);
  const getDetailRecord = useMemo(
    () => (id: string) => {
      void detailsVersion;
      return getCachedDetailRecord(id);
    },
    [detailsVersion],
  );

  const orbitalSchematic = useMemo(
    () =>
      buildOrbitalSchematic({
        focusedDetails,
        systemDetail,
        focusedDetail,
        corpus: detailsCorpus,
        selectedEntityIds,
        epochMs,
        getDetailRecord,
      }),
    [
      focusedDetails,
      systemDetail,
      focusedDetail,
      detailsCorpus,
      selectedEntityIds,
      epochMs,
      getDetailRecord,
    ],
  );

  const focusedPreview = useMemo(
    () => buildFocusedPreviewSummary(focusedDetails, focusedDetail, orbitalSchematic),
    [focusedDetails, focusedDetail, orbitalSchematic],
  );

  const nonFocusSearch = useMemo(() => stripFocusFromSearch(search), [search]);
  const rankedIsmCandidates = useNeighbourhoodIsmStore((s) => s.rankedIsmCandidates);
  const totalInApertureIsmCount = useNeighbourhoodIsmStore((s) => s.totalInApertureIsmCount);
  const isStarsHydrated = useActiveStarsStore((s) => s.isHydrated);

  const neighbourhoodBodies = useMemo(
    () =>
      extractNeighbourhoodBodies({
        corpus: apertureCorpus,
        focusedEntity,
        selectedEntities,
        cameraState,
        centerEntity,
        urlSystemSlug: urlFocusSlug,
        hasExplicitFocus,
        currentSearch: nonFocusSearch,
        aperture: instrumentAperture,
        ismCandidates: rankedIsmCandidates,
        totalInApertureIsmCount,
        isHydrated: isStarsHydrated,
      }),
    [
      apertureCorpus,
      focusedEntity,
      selectedEntities,
      cameraState,
      centerEntity,
      urlFocusSlug,
      hasExplicitFocus,
      nonFocusSearch,
      instrumentAperture,
      rankedIsmCandidates,
      totalInApertureIsmCount,
      isStarsHydrated,
    ],
  );

  const minimapOrientation = useMemo(
    () =>
      buildNeighbourhoodMinimapOrientation(
        focusedEntity,
        selectedEntities,
        focusedDetails,
        cameraState,
        centerEntity,
      ),
    [focusedEntity, selectedEntities, focusedDetails, cameraState, centerEntity],
  );

  const { routeStops, activeJourney } = useMemo(() => {
    if (!route && !search.includes('route=')) {
      return { routeStops: null, activeJourney: null };
    }
    const routeSearchQuery = route ? `?route=${encodeURIComponent(route)}` : search;
    const stops = extractUrlRouteStops(routeSearchQuery, 'neighbourhood');
    const optionId = extractUrlJourneyOptionId(routeSearchQuery);
    const journey = stops
      ? buildJourneyPlan({
          stops,
          selectedOptionId: optionId,
          corpus: activeCorpus,
          viewScope: 'neighbourhood',
          currentPathname: pathname,
          currentSearch: search,
        })
      : null;
    return { routeStops: stops, activeJourney: journey };
  }, [route, search, activeCorpus, pathname]);

  const isDiscover = isDiscoverPathname(pathname);
  const activeLayerCard = useMemo(
    () =>
      isDiscover
        ? resolveActiveLayerCard({
            layerParam,
            currentPathname: pathname,
            currentSearch: search,
            corpus: activeCorpus,
            layers: loadedLayers,
          })
        : null,
    [isDiscover, layerParam, pathname, search, activeCorpus, loadedLayers],
  );

  return {
    focusedDetails,
    focusedPreview,
    neighbourhoodBodies,
    minimapOrientation,
    activeJourney,
    orbitalSchematic,
    activeLayerCard,
    routeStops,
  };
}
