import { useCallback, useEffect, useMemo, useRef, useSyncExternalStore } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { useSearch } from '@tanstack/react-router';
import { useSpatialEntityStore, useSpatialEntityStoreApi } from '../components/canvas/entity/SpatialEntityContext';
import { MACRO_GALAXY_FRAME } from '../config/referenceFrames';
import { SOL_REFERENCE_TARGET } from '../config/referenceTargets';
import {
  fetchDetailRecord, fetchSummaryNode, getCachedDetailRecord, getCachedSummaryNode,
  getDetailsRepositoryVersion, subscribeDetailsRepository,
} from '../data/detailsRepository';
import { getCachedCorpusForFilter, subscribeSearchRepository } from '../data/searchRepository';
import type { GalaxySceneData } from '../data/galaxySceneDataTypes';
import { useSearchCorpus } from '../hooks/useSearchCorpus';
import { useOptionalRouter, useSpaLocation, type StarmapSearchParams } from '../hooks/useSpaLocation';
import { extractUrlSceneCameraState } from '../services/details/detailsCamera';
import { buildGalaxyMinimapOrientation } from '../services/details/galaxyMinimap';
import { findFocusedEntryInCorpus } from '../services/search/searchCorpusHelpers';
import type { RankedApertureItem } from '../services/aperture/apertureTypes';
import { useApertureStore } from '../stores/useApertureStore';
import { useCameraStore } from '../stores/useCameraStore';
import { useCanvasStageStore } from '../stores/useCanvasStageStore';
import { useUIStore } from '../stores/useUIStore';
import type { SpatialEntityDefinition } from '../types/spatial';
import type { CompactSearchEntry } from '../utils/compactDataTypes';
import { toUrlSlug } from '../utils/datasetLayerSlugs';
import { scaleEntityDataToWorld, scaleTupleDataToWorld, scaleTupleWorldToData } from '../utils/frameScale';
import { useScaleCenterResolution } from './useColdLoadCenterId';
import { useGalaxyFieldData } from './useGalaxyFieldData';
import { useGalaxyLandmarkDetails } from './useGalaxyLandmarkDetails';
import { useMapPanUrlSync } from './useMapPanUrlSync';
import {
  buildGalaxyBodiesPanelSummary, buildGalaxyFocusedPanelData, internGalaxyCoords,
  isStarSystemInspectionTarget, navigateToNeighbourhoodTarget, readRouterSearchStringParam,
  resolveGalaxyFocusedEntity, resolveGalaxyPoseMode, syncSpatialStoreFocus, syncSpatialStoreHover,
} from './galaxyViewModelHelpers';

export interface UseGalaxyViewModelParams {
  readonly initialCorpus?: readonly CompactSearchEntry[];
  readonly locationPathname?: string;
  readonly locationSearch?: string;
}

const EMPTY_CORPUS: readonly CompactSearchEntry[] = [];
const EMPTY_SELECTED_ENTITIES: readonly SpatialEntityDefinition[] = [];
const EMPTY_RANKED_ITEMS: readonly RankedApertureItem[] = [];
const DEFAULT_FOCUS_POINT_PC: readonly [number, number, number] = [0, 0, 0];

/**
 * View-model hook for `/galaxy`, resolving pose mode, cold-load `/galaxy?focus=<slug>` hydration,
 * `<DetailsPanel />`, lockstep `<BodiesPanel scope="galaxy" />`, minimap orientation, and SPA navigation.
 */
export function useGalaxyViewModel({ initialCorpus, locationPathname, locationSearch }: UseGalaxyViewModelParams) {
  const router = useOptionalRouter();
  const storeApi = useSpatialEntityStoreApi();
  const activeSceneStore = useCanvasStageStore((s) => s.activeSceneStore);
  const storeFocusedId = useSpatialEntityStore((state) => state.focusedId);
  const storeHoveredId = useSpatialEntityStore((state) => state.hoveredId);
  const storeSelected = useSpatialEntityStore(
    useShallow((state) => {
      const ids = state.selectedIds?.size ? state.selectedIds : state.selectedId ? [state.selectedId] : null;
      if (!ids) return EMPTY_SELECTED_ENTITIES;
      const list: SpatialEntityDefinition[] = [];
      for (const id of ids) {
        const ent = state.entities[id];
        if (ent) list.push(ent);
      }
      return list.length > 0 ? list : EMPTY_SELECTED_ENTITIES;
    }),
  );

  const { corpus: startupCorpus } = useSearchCorpus('startup', initialCorpus);
  const cachedAllCorpus = useSyncExternalStore(
    subscribeSearchRepository, () => getCachedCorpusForFilter('all'), () => getCachedCorpusForFilter('all'),
  );
  const activeCorpus = (initialCorpus ? startupCorpus : (cachedAllCorpus ?? startupCorpus)) ?? EMPTY_CORPUS;

  const rankedItems = useApertureStore((s) => (s.scope === 'galaxy' ? s.rankedItems : EMPTY_RANKED_ITEMS));
  const apertureFocusPointPc = useApertureStore((s) => (s.scope === 'galaxy' ? s.focusPoint : DEFAULT_FOCUS_POINT_PC));
  const apertureRadiusPc = useApertureStore((s) => (s.scope === 'galaxy' ? s.apertureRadius : 0));

  const { pathname, search } = useSpaLocation(locationPathname, locationSearch, '/galaxy');
  const routeSearch: unknown = useSearch({ strict: false });
  const searchParams = useMemo(() => new URLSearchParams(search), [search]);
  const isExplicitLocation = locationPathname !== undefined || locationSearch !== undefined;
  const readParam = (key: keyof StarmapSearchParams): string | undefined =>
    (isExplicitLocation ? searchParams.get(key) : (readRouterSearchStringParam(routeSearch, key) ?? searchParams.get(key))) ?? undefined;

  const poseMode = resolveGalaxyPoseMode(isExplicitLocation, search, routeSearch);
  const focus = readParam('focus');
  const center = readParam('center');
  const urlFocusSlug = focus ? toUrlSlug(focus) || null : null;
  const cameraState = useMemo(() => extractUrlSceneCameraState(search), [search]);
  const centerFocusSlug = poseMode === 'solar-quadrant' ? null : urlFocusSlug;

  const { effectiveCenterId, resolvedCenterCoordinates: parsedCenterCoordinates } =
    useScaleCenterResolution({ center, cameraState, urlFocusSlug: centerFocusSlug, clearPendingOnUrlSync: false });
  const detailsVersion = useSyncExternalStore(
    subscribeDetailsRepository, getDetailsRepositoryVersion, getDetailsRepositoryVersion,
  );

  const matchedCenterEntry = useMemo(
    () => (effectiveCenterId ? findFocusedEntryInCorpus(effectiveCenterId, activeCorpus) : undefined),
    [effectiveCenterId, activeCorpus],
  );
  const canonicalCenterId = matchedCenterEntry?.i ?? effectiveCenterId;

  const storeCenterCoordsPc = useSyncExternalStore(
    storeApi.subscribe,
    () => {
      if (!effectiveCenterId) return undefined;
      const storeState = storeApi.getState();
      const resolvedId =
        (canonicalCenterId ? storeState.resolveEntityId(canonicalCenterId) : null) ??
        storeState.resolveEntityId(effectiveCenterId) ?? canonicalCenterId ?? effectiveCenterId;
      const ent = storeState.entities[resolvedId];
      if (!ent || ent.data?.isPlaceholder === true) return undefined;
      const tp = ent.data?.truePosition;
      const pos = Array.isArray(tp) && tp.length >= 3 && typeof tp[0] === 'number' && typeof tp[1] === 'number' && typeof tp[2] === 'number' ? tp : ent.position;
      const tuple: readonly [number, number, number] = Array.isArray(pos) ? [pos[0], pos[1], pos[2]] : [pos.x, pos.y, pos.z];
      const isNonZero = tuple[0] !== 0 || tuple[1] !== 0 || tuple[2] !== 0;
      return resolvedId !== SOL_REFERENCE_TARGET.id && !isNonZero ? undefined : internGalaxyCoords(tuple);
    },
    () => undefined,
  );

  useEffect(() => {
    const fetchId = canonicalCenterId ?? effectiveCenterId;
    if (!fetchId || parsedCenterCoordinates || storeCenterCoordsPc || fetchId === SOL_REFERENCE_TARGET.id ||
        getCachedDetailRecord(fetchId) || (effectiveCenterId && getCachedDetailRecord(effectiveCenterId))) {
      return undefined;
    }
    const controller = new AbortController();
    void fetchDetailRecord({ id: fetchId, ...(matchedCenterEntry?.k === 5 ? { kind: 'structure' as const } : {}) }, fetch, controller.signal).catch(() => undefined);
    return () => controller.abort();
  }, [canonicalCenterId, effectiveCenterId, matchedCenterEntry, parsedCenterCoordinates, storeCenterCoordsPc, detailsVersion]);

  const resolvedCenterCoordinatesPc = useMemo(() => {
    void detailsVersion;
    if (parsedCenterCoordinates) return internGalaxyCoords(scaleTupleWorldToData(parsedCenterCoordinates, MACRO_GALAXY_FRAME));
    if (!effectiveCenterId) return undefined;
    if (effectiveCenterId === SOL_REFERENCE_TARGET.id || canonicalCenterId === SOL_REFERENCE_TARGET.id) {
      return internGalaxyCoords(SOL_REFERENCE_TARGET.coordinatesPc);
    }
    const detail = (canonicalCenterId ? getCachedDetailRecord(canonicalCenterId) : undefined) ?? getCachedDetailRecord(effectiveCenterId);
    if (detail?.kind === 'structure' || detail?.kind === 'system') {
      return internGalaxyCoords([detail.record.x, detail.record.y, detail.record.z]);
    }
    const summary = (canonicalCenterId ? getCachedSummaryNode(canonicalCenterId) : undefined) ?? getCachedSummaryNode(effectiveCenterId);
    if (summary) return internGalaxyCoords([summary.x, summary.y, summary.z]);
    if (matchedCenterEntry?.p) return internGalaxyCoords(matchedCenterEntry.p);
    return storeCenterCoordsPc;
  }, [parsedCenterCoordinates, effectiveCenterId, canonicalCenterId, matchedCenterEntry, storeCenterCoordsPc, detailsVersion]);

  const resolvedCenterCoordinates = useMemo(
    () => (resolvedCenterCoordinatesPc ? internGalaxyCoords(scaleTupleDataToWorld(resolvedCenterCoordinatesPc, MACRO_GALAXY_FRAME)) : undefined),
    [resolvedCenterCoordinatesPc],
  );

  const effectiveLookupSlug = urlFocusSlug ?? (!router ? storeFocusedId : null);

  useEffect(() => {
    if (!effectiveLookupSlug) return undefined;
    const matchedEntry = findFocusedEntryInCorpus(effectiveLookupSlug, activeCorpus);
    const canonicalSlug = matchedEntry?.i ?? effectiveLookupSlug;
    const cachedDetail = getCachedDetailRecord(canonicalSlug) ?? getCachedDetailRecord(effectiveLookupSlug);
    const cachedSummary = getCachedSummaryNode(canonicalSlug) ?? getCachedSummaryNode(effectiveLookupSlug);
    const isStructure = matchedEntry?.k === 5 || cachedDetail?.kind === 'structure';
    const needDetail = !cachedDetail;
    const needSummary = !isStructure && !cachedSummary;
    if (!needDetail && !needSummary) return undefined;
    const controller = new AbortController();
    if (needDetail) void fetchDetailRecord({ id: canonicalSlug, ...(isStructure ? { kind: 'structure' as const } : {}) }, fetch, controller.signal).catch(() => undefined);
    if (needSummary) void fetchSummaryNode(canonicalSlug, fetch, controller.signal).catch(() => undefined);
    return () => controller.abort();
  }, [effectiveLookupSlug, activeCorpus]);

  const focusedEntity = useMemo(() => {
    void detailsVersion;
    return resolveGalaxyFocusedEntity({ lookupSlug: effectiveLookupSlug, activeSceneStore, outerStore: storeApi, rankedItems, activeCorpus });
  }, [effectiveLookupSlug, activeSceneStore, storeApi, rankedItems, activeCorpus, detailsVersion]);

  const prevUrlFocusSlugRef = useRef<string | null>(urlFocusSlug);
  useEffect(() => {
    if (urlFocusSlug) {
      useApertureStore.getState().setFocusedOverrideEntity(focusedEntity);
      const focusTargetId = focusedEntity?.id ?? urlFocusSlug;
      syncSpatialStoreFocus(storeApi, focusedEntity, focusTargetId);
      syncSpatialStoreFocus(activeSceneStore, focusedEntity ? scaleEntityDataToWorld(focusedEntity, MACRO_GALAXY_FRAME) : null, focusTargetId);
      const ui = useUIStore.getState();
      if (!ui.isDetailsOpen) ui.setDetailsOpen(true);
      if (ui.detailsDetent === 'collapsed') ui.setDetailsDetent('peek');
    } else {
      useApertureStore.getState().setFocusedOverrideEntity(null);
      if (prevUrlFocusSlugRef.current !== null) {
        syncSpatialStoreFocus(storeApi, null, null);
        syncSpatialStoreFocus(activeSceneStore, null, null);
      }
    }
    prevUrlFocusSlugRef.current = urlFocusSlug;
  }, [urlFocusSlug, focusedEntity, storeApi, activeSceneStore]);

  useEffect(() => () => {
    useApertureStore.getState().setFocusedOverrideEntity(null);
    useCameraStore.getState().setPendingCenterSlug(null);
    useCameraStore.getState().setInFlightFocusSlug(undefined);
    syncSpatialStoreFocus(storeApi, null, null);
  }, [storeApi]);

  const { focusedDetails, focusedPreview } = useMemo(() => {
    void detailsVersion;
    return buildGalaxyFocusedPanelData({ focusedEntity, effectiveLookupSlug, urlFocusSlug, activeCorpus, pathname, search });
  }, [focusedEntity, effectiveLookupSlug, urlFocusSlug, activeCorpus, pathname, search, detailsVersion]);

  const galaxyBodies = useMemo(
    () => buildGalaxyBodiesPanelSummary({
      rankedItems, apertureFocusPointPc, apertureRadiusPc, effectiveCenterId, poseMode,
      resolvedCenterCoordinatesPc, focusedEntity, urlFocusSlug,
      focusedDetailsName: focusedDetails?.name, storeSelected, storeHoveredId,
    }),
    [rankedItems, apertureFocusPointPc, apertureRadiusPc, effectiveCenterId, poseMode, resolvedCenterCoordinatesPc, focusedEntity, urlFocusSlug, focusedDetails?.name, storeSelected, storeHoveredId],
  );

  const { macroField, localField, midplaneSlice } = useGalaxyFieldData();
  const landmarkDetails = useGalaxyLandmarkDetails();
  const galaxySceneData = useMemo<GalaxySceneData>(
    () => ({ macroField, localField, midplaneSlice, landmarkDetails }),
    [macroField, localField, midplaneSlice, landmarkDetails],
  );

  const minimapOrientation = useMemo(
    () => buildGalaxyMinimapOrientation({ poseMode, effectiveCenterId, resolvedCenterCoordinatesPc, cameraState }),
    [poseMode, effectiveCenterId, resolvedCenterCoordinatesPc, cameraState],
  );

  const handleHoverEntity = useCallback((id: string | null) => {
    syncSpatialStoreHover(storeApi, id);
    syncSpatialStoreHover(useCanvasStageStore.getState().activeSceneStore, id);
  }, [storeApi]);

  const handleFocusOrSelect = useCallback((id: string | null) => {
    const cam = useCameraStore.getState();
    const slug = id ? toUrlSlug(id) || id : null;
    if (id && slug) {
      cam.recordCanvasFocus([slug, id]);
      cam.setPendingCenterSlug(null);
      const ui = useUIStore.getState();
      if (ui.detailsDetent === 'collapsed') ui.setDetailsDetent('peek');
      if (!ui.isDetailsOpen) ui.setDetailsOpen(true);
    } else {
      cam.clearCanvasFocus();
      cam.setPendingCenterSlug(null);
    }
    if (!router || typeof router.navigate !== 'function') return;
    void Promise.resolve(router.navigate({
      to: '/galaxy',
      search: (prev: StarmapSearchParams = {}) => {
        if (slug) return { ...prev, focus: slug };
        const next = { ...prev };
        delete next.focus;
        return next;
      },
      replace: true,
    })).catch(() => {});
  }, [router]);

  const handleInspectEntity = useCallback((id: string) => {
    const slug = toUrlSlug(id) || id;
    if (isStarSystemInspectionTarget(id, slug, focusedDetails, activeCorpus)) {
      navigateToNeighbourhoodTarget(router, slug);
      return;
    }
    handleFocusOrSelect(slug);
  }, [router, handleFocusOrSelect, focusedDetails, activeCorpus]);

  const { handlePanCommit, suppressCenterTransition } = useMapPanUrlSync({
    router,
    currentCenterParam: center ?? cameraState.center,
    resolvedCenterCoordinates,
  });

  return {
    pathname, search, poseMode, effectiveCenterId, resolvedCenterCoordinates, suppressCenterTransition, cameraState,
    canvasEntities: storeSelected.length > 0 ? storeSelected : undefined,
    focusedDetails, focusedPreview, galaxyBodies, minimapOrientation, galaxySceneData,
    handleHoverEntity, handleInspectEntity, handleSelectEntity: handleFocusOrSelect, handleFocusChange: handleFocusOrSelect, handlePanCommit,
  };
}
