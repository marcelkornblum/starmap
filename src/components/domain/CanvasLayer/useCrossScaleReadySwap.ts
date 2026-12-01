import { useCallback, useEffect, useRef, useSyncExternalStore } from 'react';
import { useOptionalRouter, useSpaLocation } from '../../../hooks/useSpaLocation';
import type { SpatialScale } from '../../../utils/referenceFrameOrientation';
import {
  getPendingSpatialNavigationTarget,
  parseSpatialNavigationTarget,
  setPendingSpatialNavigationHref,
  subscribePendingSpatialRoute,
  type SpatialWorkspace,
} from '../../../utils/spatialRoute';
import { isMatchingSceneTarget } from './crossScaleStageHelpers';

const READY_SWAP_FALLBACK_TIMEOUT_MS = 800;

function extractPendingLocationPathname(state: unknown): string | undefined {
  if (typeof state !== 'object' || state === null || !('pendingLocation' in state)) {
    return undefined;
  }
  const pending = state.pendingLocation;
  if (typeof pending !== 'object' || pending === null || !('pathname' in pending)) {
    return undefined;
  }
  return typeof pending.pathname === 'string' ? pending.pathname : undefined;
}

export function useRequestedSpatialTarget(
  fallbackScope: SpatialScale,
  fallbackTargetId: string | undefined,
  isSpatialSceneMounted: boolean,
): {
  readonly router: ReturnType<typeof useOptionalRouter>;
  readonly requestedScope: SpatialScale;
  readonly requestedTargetId: string | undefined;
  readonly requestedWorkspace: SpatialWorkspace;
} {
  const router = useOptionalRouter();
  const location = useSpaLocation();
  const pendingIntentTarget = useSyncExternalStore(
    subscribePendingSpatialRoute,
    getPendingSpatialNavigationTarget,
    getPendingSpatialNavigationTarget,
  );
  const currentLocationTarget = parseSpatialNavigationTarget(location.pathname);
  const pendingLocationPathname = extractPendingLocationPathname(router?.state);
  const pendingLocationTarget = pendingLocationPathname
    ? parseSpatialNavigationTarget(pendingLocationPathname)
    : null;
  const routeTarget =
    router && isSpatialSceneMounted
      ? (pendingIntentTarget ?? pendingLocationTarget ?? currentLocationTarget)
      : null;

  useEffect(() => {
    if (
      pendingIntentTarget &&
      currentLocationTarget &&
      pendingIntentTarget.workspace === currentLocationTarget.workspace &&
      isMatchingSceneTarget(
        currentLocationTarget.scope,
        currentLocationTarget.targetId,
        pendingIntentTarget.scope,
        pendingIntentTarget.targetId,
      )
    ) {
      setPendingSpatialNavigationHref(null);
    }
  }, [pendingIntentTarget, currentLocationTarget]);

  return {
    router,
    requestedScope: routeTarget?.scope ?? fallbackScope,
    requestedTargetId: routeTarget ? routeTarget.targetId : fallbackTargetId,
    requestedWorkspace: routeTarget?.workspace ?? 'map',
  };
}

export interface CrossScaleReadySwapController {
  readonly clearPendingReadySwap: () => void;
  readonly flushPendingReadySwap: () => void;
  readonly scheduleReadySwap: (
    commitSwap: () => void,
    shouldWaitForProps: () => boolean,
    isTokenCurrent: () => boolean,
  ) => void;
}

/**
 * Coordinates the optional post-Stage-1 swap hold so router HUD props and the 3D scene
 * commit atomically in a single swap, falling back after 800ms if route props stall.
 */
export function useCrossScaleReadySwap(): CrossScaleReadySwapController {
  const pendingReadySwapRef = useRef<(() => void) | null>(null);
  const pendingSwapTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const clearPendingReadySwap = useCallback(() => {
    if (pendingSwapTimerRef.current !== null) {
      clearTimeout(pendingSwapTimerRef.current);
      pendingSwapTimerRef.current = null;
    }
    pendingReadySwapRef.current = null;
  }, []);

  const flushPendingReadySwap = useCallback(() => {
    const runSwap = pendingReadySwapRef.current;
    if (!runSwap) return;
    clearPendingReadySwap();
    runSwap();
  }, [clearPendingReadySwap]);

  const scheduleReadySwap = useCallback(
    (
      commitSwap: () => void,
      shouldWaitForProps: () => boolean,
      isTokenCurrent: () => boolean,
    ) => {
      if (!isTokenCurrent()) return;
      if (!shouldWaitForProps()) {
        commitSwap();
        return;
      }
      clearPendingReadySwap();
      pendingReadySwapRef.current = () => {
        if (!isTokenCurrent()) return;
        commitSwap();
      };
      pendingSwapTimerRef.current = setTimeout(() => {
        pendingSwapTimerRef.current = null;
        flushPendingReadySwap();
      }, READY_SWAP_FALLBACK_TIMEOUT_MS);
    },
    [clearPendingReadySwap, flushPendingReadySwap],
  );

  useEffect(() => clearPendingReadySwap, [clearPendingReadySwap]);

  return {
    clearPendingReadySwap,
    flushPendingReadySwap,
    scheduleReadySwap,
  };
}
