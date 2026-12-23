import { useEffect, useRef } from 'react';
import { GALACTIC_UP, isGalacticUpVector } from '../config/galacticConstants';
import {
  isAlreadyAtTarget,
  navigateWithPendingClear,
  parseEnterScaleHref,
} from '../components/domain/Search/searchFramingHelpers';
import type { AppRouterAdapter } from '../hooks/useSpaLocation';
import {
  computeCeilingMaxCameraDistancePc,
  getDeviceTierBudget,
} from '../services/deviceTierService';
import type { ActiveLayerCardModel } from '../services/layerCardNavigation';
import { resolveLayerOverviewFramingAction } from '../services/layerOverviewFraming';
import type { SearchFramingAction } from '../services/search/searchFramingPolicy';
import { useCameraStore } from '../stores/useCameraStore';
import { useUIStore } from '../stores/useUIStore';
import type { DatasetLayerManifest } from '../types/datasetLayers';
import type { CompactSearchEntry } from '../utils/compactDataTypes';
import {
  findCanonLayerById,
  toCanonicalLayerSlug,
} from '../utils/datasetLayerSlugs';
import { isInitialUntouchedPose } from '../utils/orientationProjectionMath';
import { MIN_SEARCH_FRAMING_DISTANCE_PC } from '../utils/searchFraming';
import { parseSpatialRouteTarget } from '../utils/spatialRoute';
import { resolveAppHref } from '../utils/url';

const FALLBACK_VIEWPORT_WIDTH = 1440;
const FALLBACK_VIEWPORT_HEIGHT = 900;

interface LastFramedOverview {
  readonly key: string;
  readonly kind: 'enter-scale' | 'frame-neighbourhood';
  readonly matchCount: number;
  readonly usedCustomUp?: boolean;
}

export interface UseLayerOverviewFramingParams {
  readonly isDiscover: boolean;
  readonly activeLayerCard: ActiveLayerCardModel | null;
  readonly loadedLayers: readonly DatasetLayerManifest[];
  readonly corpus: readonly CompactSearchEntry[];
  readonly isCorpusLoading?: boolean;
  readonly pathname: string;
  readonly search: string;
  readonly router: AppRouterAdapter | undefined;
}

/**
 * Frames or scales the active 3D stage when entering a Discover layer overview.
 */
export function useLayerOverviewFraming({
  isDiscover,
  activeLayerCard,
  loadedLayers,
  corpus,
  isCorpusLoading,
  pathname,
  search,
  router,
}: UseLayerOverviewFramingParams): void {
  const lastFramedRef = useRef<LastFramedOverview | null>(null);
  const hasActiveCustomUpRef = useRef<boolean>(false);
  const locationRef = useRef({ pathname, search, router });

  useEffect(() => {
    locationRef.current = { pathname, search, router };
  }, [pathname, search, router]);

  const activeMode = activeLayerCard?.mode ?? null;
  const activeLayerId = activeLayerCard?.layerId ?? null;
  const activeLayerSlug = activeLayerCard?.layerSlug ?? null;

  useEffect(() => {
    if (!isDiscover || !activeLayerId) {
      const hadCustomUp =
        lastFramedRef.current?.usedCustomUp === true || hasActiveCustomUpRef.current;
      lastFramedRef.current = null;
      hasActiveCustomUpRef.current = false;
      if (
        parseSpatialRouteTarget(pathname)?.scope === 'neighbourhood' &&
        !useUIStore.getState().isCameraTransitioning
      ) {
        const cam = useCameraStore.getState();
        if (
          !cam.isLocked &&
          cam.mode === 'perspective' &&
          cam.pendingSearchFrame === null &&
          !isGalacticUpVector(cam.up) &&
          (hadCustomUp || !isInitialUntouchedPose(cam.position, cam.target, cam.up))
        ) {
          cam.requestSearchFrame(
            cam.target,
            Math.max(cam.focalDistance, MIN_SEARCH_FRAMING_DISTANCE_PC),
            { up: GALACTIC_UP },
          );
        }
      }
      return;
    }

    if (activeMode !== 'overview') {
      lastFramedRef.current = null;
      return;
    }

    if (isCorpusLoading) {
      return;
    }

    const layer = findCanonLayerById(activeLayerId, loadedLayers);
    if (!layer) {
      return;
    }

    const layerSlug = activeLayerSlug || toCanonicalLayerSlug(layer.layerId);
    const currentScope = parseSpatialRouteTarget(pathname)?.scope;
    const overviewKey = `${currentScope ?? 'neighbourhood'}:${layerSlug}`;

    const resolveAction = (): SearchFramingAction => {
      const safeRect = useUIStore.getState().viewportSafeRect;
      const maxDistance = computeCeilingMaxCameraDistancePc(getDeviceTierBudget());
      const viewportWidth =
        typeof window !== 'undefined' && window.innerWidth > 0
          ? window.innerWidth
          : FALLBACK_VIEWPORT_WIDTH;
      const viewportHeight =
        typeof window !== 'undefined' && window.innerHeight > 0
          ? window.innerHeight
          : FALLBACK_VIEWPORT_HEIGHT;

      return resolveLayerOverviewFramingAction(layer, corpus, {
        viewportWidth,
        viewportHeight,
        safeRect,
        maxDistance,
        currentScope,
      });
    };

    const action = resolveAction();
    if (action.kind === 'none') {
      return;
    }

    if (action.kind === 'enter-scale') {
      if (
        lastFramedRef.current?.key === overviewKey &&
        lastFramedRef.current.kind === 'enter-scale'
      ) {
        return;
      }
      lastFramedRef.current = {
        key: overviewKey,
        kind: 'enter-scale',
        matchCount: 1,
      };
      hasActiveCustomUpRef.current = false;
      const {
        pathname: currentPathname,
        search: currentSearch,
        router: currentRouter,
      } = locationRef.current;
      if (!isAlreadyAtTarget(currentPathname, currentSearch, action.href)) {
        const resolvedHref = resolveAppHref(action.href) ?? action.href;
        if (parseEnterScaleHref(resolvedHref).pathname !== currentPathname) {
          useCameraStore.getState().markSearchFocusForViewTransition();
        }
        navigateWithPendingClear(currentRouter, resolvedHref);
      }
      return;
    }

    if (action.kind !== 'frame-neighbourhood') {
      return;
    }

    if (
      lastFramedRef.current?.key === overviewKey &&
      lastFramedRef.current.kind === 'frame-neighbourhood' &&
      action.matchCount <= lastFramedRef.current.matchCount
    ) {
      return;
    }

    const applyNeighbourhoodFraming = (
      nextAction: Extract<SearchFramingAction, { kind: 'frame-neighbourhood' }>,
    ): void => {
      const usedCustomUp = nextAction.up !== undefined && !isGalacticUpVector(nextAction.up);
      lastFramedRef.current = {
        key: overviewKey,
        kind: 'frame-neighbourhood',
        matchCount: nextAction.matchCount,
        usedCustomUp,
      };
      hasActiveCustomUpRef.current = usedCustomUp;
      const hasFrameOptions =
        nextAction.direction !== undefined ||
        nextAction.up !== undefined ||
        nextAction.unlockOrthographic !== undefined;
      if (hasFrameOptions) {
        useCameraStore.getState().requestSearchFrame(nextAction.target, nextAction.distance, {
          ...(nextAction.direction !== undefined ? { direction: nextAction.direction } : {}),
          ...(nextAction.up !== undefined ? { up: nextAction.up } : {}),
          ...(nextAction.unlockOrthographic !== undefined
            ? { unlockOrthographic: nextAction.unlockOrthographic }
            : {}),
        });
      } else {
        useCameraStore
          .getState()
          .requestSearchFrame(nextAction.target, nextAction.distance);
      }
      if (currentScope !== 'neighbourhood') {
        const rawOverviewHref = `/discover?select=layer:${layerSlug}&layer=${layerSlug}`;
        const resolvedOverviewHref =
          resolveAppHref(rawOverviewHref) ?? rawOverviewHref;
        useCameraStore.getState().markSearchFocusForViewTransition();
        navigateWithPendingClear(locationRef.current.router, resolvedOverviewHref);
      }
    };

    if (
      currentScope === 'neighbourhood' &&
      useUIStore.getState().isCameraTransitioning
    ) {
      let active = true;
      const unsubscribe = useUIStore.subscribe((state) => {
        if (!active || state.isCameraTransitioning) {
          return;
        }
        active = false;
        unsubscribe();
        const recomputed = resolveAction();
        if (recomputed.kind === 'frame-neighbourhood') {
          if (
            lastFramedRef.current?.key === overviewKey &&
            lastFramedRef.current.kind === 'frame-neighbourhood' &&
            recomputed.matchCount <= lastFramedRef.current.matchCount
          ) {
            return;
          }
          applyNeighbourhoodFraming(recomputed);
        }
      });
      return () => {
        active = false;
        unsubscribe();
      };
    }

    applyNeighbourhoodFraming(action);
  }, [
    isDiscover,
    activeMode,
    activeLayerId,
    activeLayerSlug,
    loadedLayers,
    corpus,
    isCorpusLoading,
    pathname,
  ]);
}
