import { useCallback, useEffect, useMemo, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { useParams, useSearch } from '@tanstack/react-router';
import { useSpatialEntityStore, useSpatialEntityStoreApi } from '../components/canvas/entity/SpatialEntityContext';
import type { SpatialEntityDefinition } from '../types/spatial';
import { SOL_REFERENCE_TARGET } from '../config/referenceTargets';
import { buildJourneyPlan } from '../services/journey/journeyBuilder';
import { extractUrlJourneyOptionId, extractUrlRouteStops } from '../services/journey/journeyProfilesAndUrls';
import { resolveActiveLayerCard } from '../services/layerCardService';
import { buildFocusedPreviewSummary } from '../services/details/detailsPreview';
import { buildSystemBodiesSummary } from '../services/details/systemBodiesSummary';
import { buildSystemMinimapOrientation } from '../services/details/systemMinimap';
import { buildOrbitalSchematic } from '../services/details/orbitalSchematicBuilder';
import { buildSystemViewBreadcrumbs } from '../services/details/detailsBreadcrumbs';
import { extractUrlSceneCameraState } from '../services/details/detailsCamera';
import { resolveSelectedSystemsFromUrlSelect } from '../services/search/searchUrlSelectionResolvers';
import { toUrlSlug } from '../utils/datasetLayerSlugs';
import { isDiscoverPathname } from '../utils/spatialRoute';
import { useLayerIndex, useLoadedLayerManifests } from '../hooks/useLayerData';
import { getCachedDetailRecord } from '../data/detailsRepository';
import { useOptionalRouter, useSpaLocation, type StarmapSearchParams } from '../hooks/useSpaLocation';
import { useCameraStore } from '../stores/useCameraStore';
import { useUIStore } from '../stores/useUIStore';
import { buildDiscoverClearFocusSearch, buildMapExitSearch } from './discoverViewHelpers';
import { useResolvedSystemDetails, type UseResolvedSystemDetailsProps } from './useResolvedSystemDetails';
import { useSystemOutOfScopeGuard } from './useSystemOutOfScopeGuard';
import { useScaleCenterResolution } from './useColdLoadCenterId';
import { useLayerOverviewFraming } from './useLayerOverviewFraming';

const EMPTY_SELECTED_ENTITIES: readonly SpatialEntityDefinition[] = [];
const EMPTY_SELECTED_IDS: readonly string[] = [];

export function useSystemViewModel(props: UseResolvedSystemDetailsProps) {
  const { locationPathname, locationSearch, systemId: propSystemId } = props;
  const router = useOptionalRouter();
  const storeApi = useSpatialEntityStoreApi();
  const storeSelected = useSpatialEntityStore(
    useShallow((state) => {
      const hasSet = state.selectedIds && state.selectedIds.size > 0;
      if (!hasSet && !state.selectedId) return EMPTY_SELECTED_ENTITIES;
      const list: SpatialEntityDefinition[] = [];
      if (hasSet) {
        for (const id of state.selectedIds) {
          const ent = state.entities[id];
          if (ent) list.push(ent);
        }
      } else if (state.selectedId) {
        const ent = state.entities[state.selectedId];
        if (ent) list.push(ent);
      }
      return list.length > 0 ? list : EMPTY_SELECTED_ENTITIES;
    }),
  );

  const {
    focusedDetails,
    systemContextDetails,
    focusedEntity,
    focusedEntityId,
    activeCorpus,
    canonRecords,
    urlSystemSlug,
    focusedDetail,
    systemDetail,
    detailsVersion,
    isFocusInThisSystem,
    isFocusLookupPending,
    targetSystemId,
    isStartupLoading,
  } = useResolvedSystemDetails(props, true);

  const { pathname, search } = useSpaLocation(
    locationPathname,
    locationSearch,
    SOL_REFERENCE_TARGET.href,
  );

  const routeParams = useParams({ strict: false }) as Record<string, string | undefined> | undefined;
  const routeSearch = useSearch({ strict: false }) as StarmapSearchParams | undefined;

  const isExplicitLocation = locationPathname !== undefined || locationSearch !== undefined;
  const searchParams = useMemo(() => new URLSearchParams(search), [search]);
  const param = (key: keyof StarmapSearchParams) =>
    (isExplicitLocation ? searchParams.get(key) : (routeSearch?.[key] ?? searchParams.get(key))) ?? undefined;
  const [focus, select, layer, route, center] = (['focus', 'select', 'layer', 'route', 'center'] as const).map(param);

  const rawSystemId = isExplicitLocation
    ? propSystemId
    : (routeParams?.systemId ?? propSystemId);
  const targetId = toUrlSlug(rawSystemId ?? '') || urlSystemSlug || SOL_REFERENCE_TARGET.id;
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

  const breadcrumbs = useMemo(
    () => buildSystemViewBreadcrumbs(systemContextDetails, urlSystemSlug),
    [systemContextDetails, urlSystemSlug],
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

  const handleSelectEntity = useCallback(
    (id: string | null) => {
      const cam = useCameraStore.getState();
      if (id) {
        const slug = toUrlSlug(id);
        cam.recordCanvasFocus(slug ? [slug, id] : [id]);
        cam.setPendingCenterSlug(null);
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
              ? '/system/$systemId'
              : isDiscoverPath
                ? '/discover/system/$systemId'
                : '/system/$systemId',
          params: { systemId: targetId },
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

  const layerIndex = useLayerIndex();
  const layerManifestQuery = layer || select ? search : '';
  const loadedLayers = useLoadedLayerManifests(layerManifestQuery);

  const selectQuery = select ? `?select=${encodeURIComponent(select)}` : '';
  const selectedEntities = useMemo(() => {
    if (storeSelected.length > 0) return storeSelected;
    if (!selectQuery) return EMPTY_SELECTED_ENTITIES;
    const resolved = resolveSelectedSystemsFromUrlSelect(
      selectQuery,
      activeCorpus,
      layerIndex,
      loadedLayers,
    );
    return resolved.length > 0 ? resolved : EMPTY_SELECTED_ENTITIES;
  }, [storeSelected, selectQuery, activeCorpus, layerIndex, loadedLayers]);

  const urlExplicitSelectSlugs = useMemo(() => {
    const raw = select ?? '';
    if (!raw) return EMPTY_SELECTED_IDS;
    const slugs = raw
      .split(',')
      .map((s: string) => s.trim())
      .filter((s: string) => s.length > 0 && !s.includes(':'));
    return slugs.length > 0 ? slugs : EMPTY_SELECTED_IDS;
  }, [select]);

  const selectedEntityIds = useMemo(() => {
    if (selectedEntities.length === 0 && urlExplicitSelectSlugs.length === 0) {
      return EMPTY_SELECTED_IDS;
    }
    const ids = new Set(selectedEntities.map((e) => e.id));
    for (const slug of urlExplicitSelectSlugs) {
      ids.add(slug);
    }
    return ids.size > 0 ? Array.from(ids) : EMPTY_SELECTED_IDS;
  }, [selectedEntities, urlExplicitSelectSlugs]);

  useSystemOutOfScopeGuard({
    urlSystemSlug,
    activeCorpus,
    urlFocusSlug,
    isFocusInThisSystem,
    isFocusLookupPending,
    center,
    targetSystemId,
    systemDetail,
    pathname,
  });

  const [epochMs] = useState(() => Math.floor(Date.now() / 60_000) * 60_000);
  const getDetailRecord = useMemo(
    () => (id: string) => {
      void detailsVersion;
      return getCachedDetailRecord(id);
    },
    [detailsVersion],
  );

  const systemBodies = useMemo(
    () => buildSystemBodiesSummary({ details: systemContextDetails, corpus: activeCorpus, canonRecords, selectedEntityIds, focusedEntityId }),
    [systemContextDetails, activeCorpus, canonRecords, selectedEntityIds, focusedEntityId],
  );

  const orbitalSchematic = useMemo(
    () => buildOrbitalSchematic({ focusedDetails, systemDetail, focusedDetail, corpus: activeCorpus, selectedEntityIds, epochMs, getDetailRecord }),
    [focusedDetails, systemDetail, focusedDetail, activeCorpus, selectedEntityIds, epochMs, getDetailRecord],
  );

  const focusedPreview = useMemo(
    () => buildFocusedPreviewSummary(focusedDetails, focusedDetail, orbitalSchematic),
    [focusedDetails, focusedDetail, orbitalSchematic],
  );

  const minimapOrientation = useMemo(
    () => systemBodies ? buildSystemMinimapOrientation(systemBodies, orbitalSchematic, systemContextDetails ?? focusedDetails, focusedEntity, selectedEntities, cameraState) : null,
    [systemBodies, orbitalSchematic, systemContextDetails, focusedDetails, focusedEntity, selectedEntities, cameraState],
  );

  const { routeStops, activeJourney } = useMemo(() => {
    if (!route && !search.includes('route=')) {
      return { routeStops: null, activeJourney: null };
    }
    const routeSearchQuery = route ? `?route=${encodeURIComponent(route)}` : search;
    const stops = extractUrlRouteStops(routeSearchQuery, 'system');
    const optionId = extractUrlJourneyOptionId(routeSearchQuery);
    const journey = stops
      ? buildJourneyPlan({
          stops,
          selectedOptionId: optionId,
          corpus: activeCorpus,
          viewScope: 'system',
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

  return {
    pathname, search, targetId, effectiveCenterId, resolvedCenterCoordinates,
    cameraState, activeJourney, activeLayerCard, focusedDetails, orbitalSchematic,
    focusedPreview, minimapOrientation, systemBodies, routeStops, resolvedBreadcrumbs,
    handleSelectEntity,
  };
}
