import { useCallback, useEffect, useMemo, useSyncExternalStore } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { useSearch } from '@tanstack/react-router';
import {
  useSpatialEntityStore,
  useSpatialEntityStoreApi,
} from '../components/canvas/entity/SpatialEntityContext';
import { PC_PER_KPC } from '../config/galaxyPoseConstants';
import { SOL_REFERENCE_TARGET } from '../config/referenceTargets';
import {
  fetchDetailRecord,
  getCachedDetailRecord,
  getDetailsRepositoryVersion,
  subscribeDetailsRepository,
} from '../data/detailsRepository';
import { useOptionalRouter, useSpaLocation, type StarmapSearchParams } from '../hooks/useSpaLocation';
import { extractUrlSceneCameraState } from '../services/details/detailsCamera';
import { buildGalaxyMinimapOrientation } from '../services/details/galaxyMinimap';
import { useCameraStore } from '../stores/useCameraStore';
import type { SpatialEntityDefinition } from '../types/spatial';
import { toUrlSlug } from '../utils/datasetLayerSlugs';
import { BoundedLruCache } from '../utils/lruCache';
import {
  parseGalaxyPoseModeFromSearch,
  setPendingSpatialNavigationHref,
  type GalaxyPoseMode,
} from '../utils/spatialRoute';
import { useScaleCenterResolution } from './useColdLoadCenterId';

export interface UseGalaxyViewModelParams {
  readonly locationPathname?: string;
  readonly locationSearch?: string;
}

const EMPTY_SELECTED_ENTITIES: readonly SpatialEntityDefinition[] = [];
const COORD_TUPLE_CACHE = new BoundedLruCache<string, readonly [number, number, number]>(64);

function internCoords(
  coords: readonly [number, number, number] | undefined,
): readonly [number, number, number] | undefined {
  if (!coords) return undefined;
  const key = `${coords[0]},${coords[1]},${coords[2]}`;
  const existing = COORD_TUPLE_CACHE.get(key);
  if (existing) return existing;
  COORD_TUPLE_CACHE.set(key, coords);
  return coords;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function readRouterSearchStringParam(rawSearch: unknown, key: string): string | undefined {
  if (!isRecord(rawSearch)) return undefined;
  const value = rawSearch[key];
  return typeof value === 'string' && value.length > 0 ? value : undefined;
}

function scalePcToKpc(coords: readonly [number, number, number]): readonly [number, number, number] {
  return [coords[0] / PC_PER_KPC, coords[1] / PC_PER_KPC, coords[2] / PC_PER_KPC];
}

function clearPendingNavWhenSettled(navResult: unknown): void {
  if (isThenable(navResult)) {
    void Promise.resolve(navResult).finally(() => { setPendingSpatialNavigationHref(null); }).catch(() => {});
    return;
  }
  queueMicrotask(() => { setPendingSpatialNavigationHref(null); });
}

function isThenable(value: unknown): value is PromiseLike<unknown> {
  return (
    value !== null &&
    (typeof value === 'object' || typeof value === 'function') &&
    'then' in value &&
    typeof value.then === 'function'
  );
}

/**
 * View-model hook for `/galaxy`, resolving pose mode, URL center/focus/dist overrides,
 * minimap orientation, and SPA navigation (including Sol dive into `/neighbourhood?center=sol`).
 */
export function useGalaxyViewModel({
  locationPathname,
  locationSearch,
}: UseGalaxyViewModelParams) {
  const router = useOptionalRouter();
  const storeApi = useSpatialEntityStoreApi();
  const storeSelected = useSpatialEntityStore(
    useShallow((state) => {
      const ids = state.selectedIds?.size
        ? state.selectedIds
        : state.selectedId
          ? [state.selectedId]
          : null;
      if (!ids) return EMPTY_SELECTED_ENTITIES;
      const list: SpatialEntityDefinition[] = [];
      for (const id of ids) {
        const ent = state.entities[id];
        if (ent) list.push(ent);
      }
      return list.length > 0 ? list : EMPTY_SELECTED_ENTITIES;
    }),
  );

  const { pathname, search } = useSpaLocation(locationPathname, locationSearch, '/galaxy');
  const routeSearch: unknown = useSearch({ strict: false });
  const searchParams = useMemo(() => new URLSearchParams(search), [search]);
  const isExplicitLocation = locationPathname !== undefined || locationSearch !== undefined;

  const readParam = (key: keyof StarmapSearchParams): string | undefined =>
    (isExplicitLocation
      ? searchParams.get(key)
      : (readRouterSearchStringParam(routeSearch, key) ?? searchParams.get(key))) ?? undefined;

  const rawPose = isExplicitLocation
    ? parseGalaxyPoseModeFromSearch(search)
    : (parseGalaxyPoseModeFromSearch(
        `?pose=${encodeURIComponent(readRouterSearchStringParam(routeSearch, 'pose') ?? '')}`,
      ) ?? parseGalaxyPoseModeFromSearch(search));
  const poseMode: GalaxyPoseMode = rawPose === 'solar-quadrant' ? 'solar-quadrant' : 'landing';

  const focus = readParam('focus');
  const center = readParam('center');
  const urlFocusSlug = focus ? toUrlSlug(focus) || null : null;
  const cameraState = useMemo(() => extractUrlSceneCameraState(search), [search]);

  const { effectiveCenterId, resolvedCenterCoordinates: parsedCenterCoordinates } =
    useScaleCenterResolution({
      center,
      cameraState,
      urlFocusSlug,
      clearPendingOnUrlSync: false,
    });

  const detailsVersion = useSyncExternalStore(
    subscribeDetailsRepository,
    getDetailsRepositoryVersion,
    getDetailsRepositoryVersion,
  );

  const storeCenterCoords = useSyncExternalStore(
    storeApi.subscribe,
    () => {
      if (!effectiveCenterId) return undefined;
      const storeState = storeApi.getState();
      const resolvedId = storeState.resolveEntityId(effectiveCenterId) ?? effectiveCenterId;
      const pos = storeState.entities[resolvedId]?.position;
      if (!pos) return undefined;
      const tuple: readonly [number, number, number] = Array.isArray(pos) ? [pos[0], pos[1], pos[2]] : [pos.x, pos.y, pos.z];
      const isNonZero = tuple[0] !== 0 || tuple[1] !== 0 || tuple[2] !== 0;
      return resolvedId !== SOL_REFERENCE_TARGET.id && !isNonZero ? undefined : internCoords(tuple);
    },
    () => undefined,
  );

  useEffect(() => {
    if (!effectiveCenterId || parsedCenterCoordinates || storeCenterCoords || effectiveCenterId === SOL_REFERENCE_TARGET.id || getCachedDetailRecord(effectiveCenterId)) {
      return undefined;
    }
    const controller = new AbortController();
    void fetchDetailRecord(effectiveCenterId, fetch, controller.signal).catch(() => undefined);
    return () => controller.abort();
  }, [effectiveCenterId, parsedCenterCoordinates, storeCenterCoords, detailsVersion]);

  const resolvedCenterCoordinates = useMemo(() => {
    void detailsVersion;
    if (parsedCenterCoordinates) return internCoords(parsedCenterCoordinates);
    if (!effectiveCenterId) return undefined;
    if (storeCenterCoords) return storeCenterCoords;
    if (effectiveCenterId === SOL_REFERENCE_TARGET.id) return internCoords(scalePcToKpc(SOL_REFERENCE_TARGET.coordinatesPc));
    const detail = getCachedDetailRecord(effectiveCenterId);
    if (detail?.kind === 'structure' || detail?.kind === 'system') {
      return internCoords(scalePcToKpc([detail.record.x, detail.record.y, detail.record.z]));
    }
    return undefined;
  }, [parsedCenterCoordinates, effectiveCenterId, storeCenterCoords, detailsVersion]);

  const minimapOrientation = useMemo(
    () =>
      buildGalaxyMinimapOrientation({
        poseMode,
        effectiveCenterId,
        resolvedCenterCoordinates,
        cameraState,
      }),
    [poseMode, effectiveCenterId, resolvedCenterCoordinates, cameraState],
  );

  const handleFocusOrSelect = useCallback(
    (id: string | null) => {
      const cam = useCameraStore.getState();
      const slug = id ? toUrlSlug(id) || id : null;
      if (id && slug) {
        cam.recordCanvasFocus([slug, id]);
        cam.setPendingCenterSlug(null);
      } else {
        cam.clearCanvasFocus();
        cam.setPendingCenterSlug(null);
      }
      if (!router || typeof router.navigate !== 'function') return;
      void Promise.resolve(
        router.navigate({
          to: '/galaxy',
          search: (prev: StarmapSearchParams = {}) => {
            if (slug) {
              return { ...prev, focus: slug };
            }
            const next = { ...prev };
            delete next.focus;
            return next;
          },
          replace: true,
        }),
      ).catch(() => {});
    },
    [router],
  );

  const handleInspectEntity = useCallback(
    (id: string) => {
      const slug = toUrlSlug(id) || id;
      if (slug === SOL_REFERENCE_TARGET.id) {
        const cam = useCameraStore.getState();
        cam.setSavedNeighbourhoodCamera(null);
        cam.clearCanvasFocus();
        cam.setPendingCenterSlug(null);
        cam.setInFlightFocusSlug(undefined);
        const targetHref = `/neighbourhood?center=${SOL_REFERENCE_TARGET.id}`;
        if (router && typeof router.navigate === 'function') {
          setPendingSpatialNavigationHref(targetHref);
          let navResult: unknown;
          try {
            navResult = router.navigate({
              to: '/neighbourhood',
              search: { center: SOL_REFERENCE_TARGET.id },
            });
          } catch (error) {
            setPendingSpatialNavigationHref(null);
            throw error;
          }
          clearPendingNavWhenSettled(navResult);
        } else if (router?.history?.push) {
          setPendingSpatialNavigationHref(targetHref);
          try {
            router.history.push(targetHref);
          } finally {
            queueMicrotask(() => setPendingSpatialNavigationHref(null));
          }
        }
        return;
      }

      handleFocusOrSelect(slug);
    },
    [router, handleFocusOrSelect],
  );

  return {
    pathname,
    search,
    poseMode,
    effectiveCenterId,
    resolvedCenterCoordinates,
    cameraState,
    canvasEntities: storeSelected.length > 0 ? storeSelected : undefined,
    minimapOrientation,
    handleInspectEntity,
    handleSelectEntity: handleFocusOrSelect,
    handleFocusChange: handleFocusOrSelect,
  };
}
