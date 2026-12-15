import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { useSearch } from '@tanstack/react-router';
import { STANDARD_CAMERA_DISTANCES } from '../components/canvas/cartography/cartographyCamera';
import { useOptionalSpatialEntityStoreApi } from '../components/canvas/entity/SpatialEntityContext';
import { computeApertureRadius } from '../components/canvas/math/aperture';
import { MACRO_GALAXY_FRAME } from '../config/referenceFrames';
import {
  getCachedGalaxyRegionsCatalog,
  loadGalaxyRegionsCatalog,
} from '../data/galaxyRepository';
import { useOptionalRouter, useSpaLocation, type StarmapSearchParams } from '../hooks/useSpaLocation';
import { extractGalaxyBodiesSummary } from '../services/details/galaxyBodiesExtractor';
import { buildGalaxyMinimapOrientation } from '../services/details/galaxyMinimap';
import { buildFocusedGalaxyRegionDetails } from '../services/details/galaxyRegionDetails';
import { useCameraStore } from '../stores/useCameraStore';
import { useUIStore } from '../stores/useUIStore';
import type { GalaxyRegionRecord, GalaxyRegionsCatalog } from '../types/galaxyField';
import { toUrlSlug } from '../utils/datasetLayerSlugs';
import { setPendingSpatialNavigationHref } from '../utils/spatialRoute';
import { parseCenterCoordinatesString, resolveAppHref, serializeStarmapSearchParams } from '../utils/url';

export interface UseGalaxyViewModelParams {
  readonly locationPathname?: string;
  readonly locationSearch?: string;
}

const EMPTY_REGIONS: readonly GalaxyRegionRecord[] = [];
const DEFAULT_GALAXY_LANDING_DISTANCE_KPC = 52;
const RECENTER_TARGET_TOLERANCE_KPC = 1e-2;
const NOOP_UNSUBSCRIBE = () => {};
const SNAPSHOT_NULL = () => null;

function isThenable(value: unknown): value is PromiseLike<unknown> {
  return value !== null && (typeof value === 'object' || typeof value === 'function') && typeof (value as PromiseLike<unknown>).then === 'function';
}

function findRegionBySlugOrId(regions: readonly GalaxyRegionRecord[], rawKey: string | undefined): GalaxyRegionRecord | null {
  const trimmed = rawKey?.trim();
  if (!trimmed) return null;
  const slugKey = toUrlSlug(trimmed);
  for (const region of regions) {
    if (region.slug === trimmed || region.id === trimmed || (slugKey.length > 0 && (region.slug === slugKey || toUrlSlug(region.id) === slugKey))) {
      return region;
    }
  }
  return null;
}

function areCoordsEqual(a?: readonly [number, number, number], b?: readonly [number, number, number]): boolean {
  return a === b || Boolean(a && b && a[0] === b[0] && a[1] === b[1] && a[2] === b[2]);
}

function isCameraTargetOffCenter(target: readonly [number, number, number], centerCoordinates: readonly [number, number, number]): boolean {
  const distance = Math.hypot(target[0] - centerCoordinates[0], target[1] - centerCoordinates[1], target[2] - centerCoordinates[2]);
  return !Number.isFinite(distance) || distance > RECENTER_TARGET_TOLERANCE_KPC;
}

/**
 * View-model hook for `/galaxy`, coordinating region catalogue loading, `?focus=`/`?center=`
 * deep-links, `SpatialEntityStore` aperture subscriptions, `<BodiesPanel scope="galaxy" />`,
 * `<DetailsPanel />` dossiers, and cross-scale dives to `/neighbourhood`.
 */
export function useGalaxyViewModel({
  locationPathname,
  locationSearch,
}: UseGalaxyViewModelParams = {}) {
  const router = useOptionalRouter();
  const storeApi = useOptionalSpatialEntityStoreApi();
  const { search } = useSpaLocation(locationPathname, locationSearch, '/galaxy');
  const routeSearch = useSearch({ strict: false }) as StarmapSearchParams | undefined;
  const searchParams = useMemo(() => new URLSearchParams(search), [search]);
  const isExplicitLocation = locationPathname !== undefined || locationSearch !== undefined;

  const focusParam =
    (isExplicitLocation ? searchParams.get('focus') : (routeSearch?.focus ?? searchParams.get('focus'))) ??
    undefined;
  const centerParam =
    (isExplicitLocation ? searchParams.get('center') : (routeSearch?.center ?? searchParams.get('center'))) ??
    undefined;

  const [regionsCatalog, setRegionsCatalog] = useState<GalaxyRegionsCatalog | null>(() => getCachedGalaxyRegionsCatalog());
  const [fallbackHoveredId, setFallbackHoveredId] = useState<string | null>(null);

  useEffect(() => {
    if (regionsCatalog !== null) return;
    const controller = new AbortController();
    void loadGalaxyRegionsCatalog(controller.signal)
      .then((catalog) => { if (!controller.signal.aborted) setRegionsCatalog(catalog); })
      .catch(() => { /* Non-fatal fallback: minimap and panels use frame defaults while offline/aborted. */ });
    return () => controller.abort();
  }, [regionsCatalog]);

  const subscribeStore = useCallback(
    (onStoreChange: () => void) => (storeApi ? storeApi.subscribe(onStoreChange) : NOOP_UNSUBSCRIBE),
    [storeApi],
  );
  const apertureCenter = useSyncExternalStore(subscribeStore, () => storeApi?.getState().apertureCenter ?? null, SNAPSHOT_NULL);
  const apertureRadius = useSyncExternalStore(subscribeStore, () => storeApi?.getState().apertureRadius ?? null, SNAPSHOT_NULL);
  const storeHoveredId = useSyncExternalStore(subscribeStore, () => storeApi?.getState().hoveredId ?? null, SNAPSHOT_NULL);
  const hoveredId = storeApi ? storeHoveredId : fallbackHoveredId;

  const regions = regionsCatalog?.regions ?? EMPTY_REGIONS;
  const focusedRegion = useMemo(() => findRegionBySlugOrId(regions, focusParam), [regions, focusParam]);
  const explicitCenterRegion = useMemo(() => findRegionBySlugOrId(regions, centerParam), [regions, centerParam]);
  const parsedCenterCoords = useMemo(() => parseCenterCoordinatesString(centerParam), [centerParam]);
  const centerRegion = explicitCenterRegion ?? (parsedCenterCoords ? null : focusedRegion);
  const centerId = centerRegion?.id;
  const centerCoordinates = centerRegion?.positionKpc ?? parsedCenterCoords;

  const [navTick, setNavTick] = useState(0);
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const bumpNavigationTick = () => setNavTick((n) => n + 1);
    const unsubRouter = router?.subscribe?.('onResolved', bumpNavigationTick);
    const unsubHistory = unsubRouter ? undefined : router?.history?.subscribe?.(bumpNavigationTick);
    window.addEventListener('popstate', bumpNavigationTick);
    window.addEventListener('starmap:locationchange', bumpNavigationTick);
    return () => {
      unsubRouter?.();
      unsubHistory?.();
      window.removeEventListener('popstate', bumpNavigationTick);
      window.removeEventListener('starmap:locationchange', bumpNavigationTick);
    };
  }, [router]);

  const routerLocation = router?.state?.location as
    | { readonly key?: string; readonly state?: { readonly __TSR_key?: string } }
    | undefined;
  const routerLocationKey = routerLocation?.state?.__TSR_key ?? routerLocation?.key ?? '';
  const locationKey = `${search}|${routerLocationKey}|${navTick}`;

  const prevCenterParamRef = useRef<string | undefined>(centerParam);
  const prevCenterCoordsRef = useRef<readonly [number, number, number] | undefined>(centerCoordinates);
  const prevLocationKeyRef = useRef<string>(locationKey);
  useEffect(() => {
    const prevParam = prevCenterParamRef.current;
    const prevCoords = prevCenterCoordsRef.current;
    const prevLocationKey = prevLocationKeyRef.current;
    prevCenterParamRef.current = centerParam;
    prevCenterCoordsRef.current = centerCoordinates;
    prevLocationKeyRef.current = locationKey;
    if (!centerParam || !centerCoordinates) return;
    const isNewCenterSameCoords =
      centerParam !== prevParam && areCoordsEqual(prevCoords, centerCoordinates);
    const isOffCenterOnNewLocation =
      Boolean(centerRegion) &&
      locationKey !== prevLocationKey &&
      isCameraTargetOffCenter(useCameraStore.getState().target, centerCoordinates);
    if (isNewCenterSameCoords || isOffCenterOnNewLocation) {
      useCameraStore.getState().triggerRecenter();
    }
  }, [centerParam, centerRegion, centerCoordinates, locationKey]);

  useEffect(() => {
    if (!storeApi) return;
    if (focusParam && regionsCatalog === null) return;
    const nextFocusedId = focusedRegion?.id ?? null;
    if (storeApi.getState().focusedId !== nextFocusedId) {
      storeApi.getState().setFocused(nextFocusedId);
    }
    if (nextFocusedId && useUIStore.getState().detailsDetent === 'collapsed') {
      useUIStore.getState().setDetailsDetent('peek');
    }
  }, [storeApi, focusParam, regionsCatalog, focusedRegion]);

  const focusedDetails = useMemo(() => (focusedRegion ? buildFocusedGalaxyRegionDetails(focusedRegion, search) : null), [focusedRegion, search]);
  const minimapOrientation = useMemo(() => buildGalaxyMinimapOrientation(regionsCatalog), [regionsCatalog]);
  const hasLiveAperture = apertureRadius !== null && Number.isFinite(apertureRadius) && apertureRadius > 0;
  const focusPoint = useMemo<readonly [number, number, number]>(
    () => (hasLiveAperture && apertureCenter ? apertureCenter : undefined) ?? centerCoordinates ?? regionsCatalog?.presets.landing.targetKpc ?? MACRO_GALAXY_FRAME.camera.defaultTarget,
    [hasLiveAperture, apertureCenter, centerCoordinates, regionsCatalog],
  );

  const apertureRadiusKpc = useMemo(() => {
    if (hasLiveAperture) return apertureRadius;
    const fallbackDist = centerCoordinates
      ? STANDARD_CAMERA_DISTANCES.galaxy
      : (regionsCatalog?.presets.landing.distanceKpc ?? DEFAULT_GALAXY_LANDING_DISTANCE_KPC);
    return computeApertureRadius(
      fallbackDist,
      MACRO_GALAXY_FRAME.radius,
      MACRO_GALAXY_FRAME.radius * MACRO_GALAXY_FRAME.referenceDistanceMultiplier,
      MACRO_GALAXY_FRAME.screenConstant,
      MACRO_GALAXY_FRAME.minApertureClampDistance,
    );
  }, [hasLiveAperture, apertureRadius, centerCoordinates, regionsCatalog]);

  const galaxyBodies = useMemo(
    () => extractGalaxyBodiesSummary({ regions, focusPoint, apertureRadiusKpc, focusedRegionId: focusedRegion?.id ?? null, hoveredRegionId: hoveredId }),
    [regions, focusPoint, apertureRadiusKpc, focusedRegion?.id, hoveredId],
  );

  const handleHoverEntity = useCallback(
    (id: string | null) => {
      if (storeApi) storeApi.getState().setHovered(id);
      else setFallbackHoveredId(id);
    },
    [storeApi],
  );

  const handleFocusChange = useCallback(
    (id: string | null) => {
      const matched = id ? findRegionBySlugOrId(regions, id) : null;
      const slug = id ? (matched?.slug ?? toUrlSlug(id)) : null;
      if (router && typeof router.navigate === 'function') {
        const navPromise = router.navigate({
          to: '/galaxy',
          search: (prev: StarmapSearchParams = {}) => {
            const next: StarmapSearchParams = { ...prev };
            if (slug) {
              next.focus = slug;
              delete next.center;
            } else {
              delete next.focus;
            }
            return next;
          },
          replace: true,
        });
        if (isThenable(navPromise)) void Promise.resolve(navPromise).catch(() => {});
        return;
      }
      if (router?.history?.replace) {
        const params = new URLSearchParams(router.state?.location?.searchStr ?? (typeof window !== 'undefined' ? window.location.search : ''));
        if (slug) {
          params.set('focus', slug);
          params.delete('center');
        } else {
          params.delete('focus');
        }
        const qs = serializeStarmapSearchParams(params);
        const nextHref = qs ? `/galaxy?${qs}` : '/galaxy';
        router.history.replace(resolveAppHref(nextHref) ?? nextHref);
      }
    },
    [regions, router],
  );

  const handleDiveToRoute = useCallback(
    (route: string) => {
      const resolved = resolveAppHref(route) ?? route;
      // Clear any stale saved neighbourhood pose so cross-scale dives always honour target framing.
      useCameraStore.getState().setSavedNeighbourhoodCamera(null);
      setPendingSpatialNavigationHref(resolved);
      const clearPendingMicrotask = () => queueMicrotask(() => setPendingSpatialNavigationHref(null));

      if (router && typeof router.navigate === 'function') {
        let navResult: unknown;
        try {
          navResult = router.navigate({ href: resolved });
        } catch (error) {
          setPendingSpatialNavigationHref(null);
          throw error;
        }
        if (isThenable(navResult)) {
          void Promise.resolve(navResult).finally(() => setPendingSpatialNavigationHref(null)).catch(() => {});
        } else {
          clearPendingMicrotask();
        }
      } else if (router?.history?.push) {
        try {
          router.history.push(resolved);
        } finally {
          clearPendingMicrotask();
        }
      }
    },
    [router],
  );

  return {
    focusedRegion, centerId, centerCoordinates, focusedDetails, minimapOrientation,
    galaxyBodies, hoveredId, handleHoverEntity, handleFocusChange, handleDiveToRoute,
  };
}
