import { useCallback, useEffect, useMemo, useState } from 'react';
import { useSpatialEntityStoreApi } from '../components/canvas/entity/SpatialEntityContext';
import { EARTH_REFERENCE_TARGET } from '../config/referenceTargets';
import { buildJourneyPlan } from '../services/journey/journeyBuilder';
import {
  extractUrlJourneyOptionId,
  extractUrlRouteStops,
} from '../services/journey/journeyProfilesAndUrls';
import { resolveActiveLayerCard } from '../services/layerCardService';
import { buildFocusedPreviewSummary } from '../services/details/detailsPreview';
import { buildPlanetaryBodiesSummary } from '../services/details/planetaryBodiesSummary';
import { buildPlanetMinimapOrientation } from '../services/details/planetMinimap';
import { buildOrbitalSchematic } from '../services/details/orbitalSchematicBuilder';
import { buildPlanetViewBreadcrumbs } from '../services/details/detailsBreadcrumbs';
import { extractUrlSceneCameraState } from '../services/details/detailsCamera';
import { useParams, useSearch } from '@tanstack/react-router';
import { toUrlSlug } from '../utils/datasetLayerSlugs';
import { isDiscoverPathname } from '../utils/spatialRoute';
import { getCachedDetailRecord } from '../data/detailsRepository';
import {
  useOptionalRouter,
  useSpaLocation,
  type StarmapSearchParams,
} from '../hooks/useSpaLocation';
import { useCameraStore } from '../stores/useCameraStore';
import { useUIStore } from '../stores/useUIStore';
import { buildDiscoverClearFocusSearch, buildMapExitSearch } from './discoverViewHelpers';
import {
  useResolvedPlanetDetails,
  type UseResolvedPlanetDetailsProps,
} from './useResolvedPlanetDetails';
import { useScaleCenterResolution } from './useColdLoadCenterId';
import { useLayerOverviewFraming } from './useLayerOverviewFraming';

export function usePlanetViewModel(props: UseResolvedPlanetDetailsProps) {
  const { locationPathname, locationSearch, planetId: propPlanetId } = props;
  const {
    focusedDetails,
    systemContextDetails,
    planetEntityDetail,
    systemDetail,
    focusedDetail,
    detailsVersion,
    canonRecords,
    selectedEntityIds,
    selectedEntities,
    activeCorpus,
    loadedLayers,
    urlPlanetSlug,
    focusedEntity,
    isStartupLoading,
  } = useResolvedPlanetDetails(props, true);

  const router = useOptionalRouter();
  const storeApi = useSpatialEntityStoreApi();
  const { pathname, search } = useSpaLocation(
    locationPathname,
    locationSearch,
    EARTH_REFERENCE_TARGET.href,
  );

  const routeParams = useParams({ strict: false }) as Record<string, string | undefined> | undefined;
  const routeSearch = useSearch({ strict: false }) as StarmapSearchParams | undefined;

  const isExplicitLocation = locationPathname !== undefined || locationSearch !== undefined;
  const searchParams = useMemo(() => new URLSearchParams(search), [search]);
  const param = (key: keyof StarmapSearchParams) =>
    (isExplicitLocation ? searchParams.get(key) : (routeSearch?.[key] ?? searchParams.get(key))) ?? undefined;
  const [focus, layer, route, center] = (['focus', 'layer', 'route', 'center'] as const).map(param);

  const rawPlanetId = isExplicitLocation
    ? propPlanetId
    : (routeParams?.planetId ?? propPlanetId);
  const targetId = toUrlSlug(rawPlanetId ?? '') || urlPlanetSlug || EARTH_REFERENCE_TARGET.id;
  const urlFocusSlug = focus ? toUrlSlug(focus) || null : null;
  const cameraState = useMemo(() => extractUrlSceneCameraState(search), [search]);
  const { effectiveCenterId, resolvedCenterCoordinates } = useScaleCenterResolution({
    center,
    cameraState,
    urlFocusSlug,
  });

  useEffect(() => {
    if (!urlFocusSlug || !focusedEntity) return;
    const store = storeApi.getState();
    if (!store.entities[focusedEntity.id]) {
      store.registerEntity(focusedEntity);
    }
    if (store.focusedId !== focusedEntity.id) {
      store.setFocused(focusedEntity.id);
    }
    if (useUIStore.getState().detailsDetent === 'collapsed') {
      useUIStore.getState().setDetailsDetent('peek');
    }
  }, [urlFocusSlug, focusedEntity, storeApi]);

  const planetaryBodies = useMemo(
    () =>
      buildPlanetaryBodiesSummary({
        details: systemContextDetails,
        urlPlanetSlug,
        planetEntityDetail,
        corpus: activeCorpus,
        canonRecords,
        selectedEntityIds,
        focusedEntityId: focusedEntity?.id,
      }),
    [
      systemContextDetails,
      urlPlanetSlug,
      planetEntityDetail,
      activeCorpus,
      canonRecords,
      selectedEntityIds,
      focusedEntity,
    ],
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
        focusedDetail: focusedDetail ?? planetEntityDetail,
        corpus: activeCorpus,
        selectedEntityIds,
        epochMs,
        getDetailRecord,
      }),
    [
      focusedDetails,
      systemDetail,
      focusedDetail,
      planetEntityDetail,
      activeCorpus,
      selectedEntityIds,
      epochMs,
      getDetailRecord,
    ],
  );

  const focusedPreview = useMemo(
    () => buildFocusedPreviewSummary(focusedDetails, focusedDetail, orbitalSchematic),
    [focusedDetails, focusedDetail, orbitalSchematic],
  );

  const minimapOrientation = useMemo(
    () =>
      planetaryBodies
        ? buildPlanetMinimapOrientation(
            planetaryBodies,
            focusedEntity,
            selectedEntities,
            cameraState,
            focusedDetails?.planeInclinationDeg,
          )
        : null,
    [
      planetaryBodies,
      focusedEntity,
      selectedEntities,
      cameraState,
      focusedDetails?.planeInclinationDeg,
    ],
  );

  const breadcrumbs = useMemo(
    () =>
      buildPlanetViewBreadcrumbs(
        focusedDetails,
        planetaryBodies,
        urlPlanetSlug,
      ),
    [focusedDetails, planetaryBodies, urlPlanetSlug],
  );

  const lastNeighbourhoodSearch = useCameraStore((s) => s.lastNeighbourhoodSearch);
  const resolvedBreadcrumbs = useMemo(() => {
    if (!lastNeighbourhoodSearch) return breadcrumbs;
    const query = lastNeighbourhoodSearch.startsWith('?')
      ? lastNeighbourhoodSearch
      : `?${lastNeighbourhoodSearch}`;
    return breadcrumbs.map((item) =>
      item.label === 'Neighbourhood' ? { ...item, href: `/neighbourhood${query}` } : item,
    );
  }, [breadcrumbs, lastNeighbourhoodSearch]);

  const { routeStops, activeJourney } = useMemo(() => {
    if (!route && !search.includes('route=')) {
      return { routeStops: null, activeJourney: null };
    }
    const routeSearchQuery = route ? `?route=${encodeURIComponent(route)}` : search;
    const stops = extractUrlRouteStops(routeSearchQuery, 'planet');
    const routeOptionId = extractUrlJourneyOptionId(routeSearchQuery);
    const journey = stops
      ? buildJourneyPlan({
          stops,
          selectedOptionId: routeOptionId,
          corpus: activeCorpus,
          viewScope: 'planet',
          currentPathname: pathname,
          currentSearch: search,
        })
      : null;
    return { routeStops: stops, activeJourney: journey };
  }, [route, search, activeCorpus, pathname]);

  const isDiscover = isDiscoverPathname(pathname);
  const layerParam = isDiscover ? (layer ?? searchParams.get('layer')) : null;
  const layerCardSearch = layerParam ? search : '';
  const activeLayerCard = useMemo(
    () =>
      isDiscover && layerParam
        ? resolveActiveLayerCard({
            layerParam,
            currentPathname: pathname,
            currentSearch: layerCardSearch,
            corpus: activeCorpus,
            layers: loadedLayers,
          })
        : null,
    [isDiscover, layerParam, pathname, layerCardSearch, activeCorpus, loadedLayers],
  );

  useLayerOverviewFraming({
    isDiscover,
    activeLayerCard,
    loadedLayers,
    corpus: activeCorpus,
    isCorpusLoading: isStartupLoading,
    pathname,
    search,
    router,
  });

  const handleSelectEntity = useCallback(
    (id: string | null) => {
      const cam = useCameraStore.getState();
      if (id) {
        const slug = toUrlSlug(id);
        cam.recordCanvasFocus(slug ? [slug, id] : [id]);
        cam.setPendingCenterSlug(null);
        if (useUIStore.getState().detailsDetent === 'collapsed') {
          useUIStore.getState().setDetailsDetent('peek');
        }
      } else {
        cam.clearCanvasFocus();
        cam.setPendingCenterSlug(null);
      }
      if (!router || typeof router.navigate !== 'function') {
        return;
      }
      const currentPathname = router.state?.location?.pathname ?? pathname;
      const isDiscoverPath = isDiscoverPathname(currentPathname);
      void Promise.resolve(
        router.navigate({
          to:
            id !== null
              ? '/planet/$planetId'
              : isDiscoverPath
                ? '/discover/planet/$planetId'
                : '/planet/$planetId',
          params: { planetId: targetId },
          search: (prev: StarmapSearchParams = {}) =>
            id !== null
              ? buildMapExitSearch(prev, id)
              : buildDiscoverClearFocusSearch(prev),
          replace: !(id !== null && isDiscoverPath),
        }),
      ).catch(() => {});
    },
    [router, pathname, targetId],
  );

  return {
    pathname,
    search,
    targetId,
    effectiveCenterId,
    resolvedCenterCoordinates,
    cameraState,
    activeJourney,
    activeLayerCard,
    focusedDetails,
    orbitalSchematic,
    focusedPreview,
    minimapOrientation,
    planetaryBodies,
    routeStops,
    resolvedBreadcrumbs,
    handleSelectEntity,
  };
}
