import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { useIsomorphicLayoutEffect } from '../hooks/useIsomorphicLayoutEffect';
import type { AppRouterAdapter, StarmapSearchParams } from '../hooks/useSpaLocation';
import { formatCenterCoordString } from '../utils/url';

export interface UseMapPanUrlSyncParams {
  readonly router: AppRouterAdapter | undefined;
  readonly currentCenterParam: string | undefined;
  readonly resolvedCenterCoordinates: readonly [number, number, number] | undefined;
}

export interface UseMapPanUrlSyncResult {
  readonly handlePanCommit: (coords: readonly [number, number, number]) => void;
  readonly suppressCenterTransition: boolean;
}

interface PendingPanState {
  readonly coordStr: string;
  readonly originCenter: string | undefined;
  seenInUrl: boolean;
}

interface PendingPanLatch {
  readonly subscribe: (listener: () => void) => () => void;
  readonly getSnapshot: () => PendingPanState | null;
  readonly set: (next: PendingPanState) => void;
  readonly markSeen: () => void;
  readonly clearSilent: () => void;
}

function createPendingPanLatch(): PendingPanLatch {
  let current: PendingPanState | null = null;
  const listeners = new Set<() => void>();
  return {
    subscribe: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    getSnapshot: () => current,
    set: (next) => {
      current = next;
      for (const listener of listeners) listener();
    },
    markSeen: () => {
      if (current) current.seenInUrl = true;
    },
    clearSilent: () => {
      current = null;
    },
  };
}

/**
 * Owns map pan URL `?center=` updates and echo suppression inside view models so canvas
 * camera controllers remain free of router dependencies.
 */
export function useMapPanUrlSync({
  router,
  currentCenterParam,
  resolvedCenterCoordinates,
}: UseMapPanUrlSyncParams): UseMapPanUrlSyncResult {
  const [latch] = useState(createPendingPanLatch);
  const pendingPan = useSyncExternalStore(latch.subscribe, latch.getSnapshot, latch.getSnapshot);
  const currentCenterRef = useRef<string | undefined>(currentCenterParam);

  useIsomorphicLayoutEffect(() => {
    currentCenterRef.current = currentCenterParam;
  }, [currentCenterParam]);

  const handlePanCommit = useCallback(
    (coords: readonly [number, number, number]) => {
      if (!router || typeof router.navigate !== 'function') return;
      const coordStr = formatCenterCoordString(coords[0], coords[1], coords[2]);
      if (
        router.state?.location?.search?.center === coordStr ||
        currentCenterRef.current === coordStr
      ) {
        return;
      }

      latch.set({
        coordStr,
        originCenter: currentCenterRef.current,
        seenInUrl: false,
      });

      void Promise.resolve(
        router.navigate({
          to: '.',
          search: (prev: StarmapSearchParams = {}) => ({ ...prev, center: coordStr }),
          replace: true,
        }),
      ).catch(() => {});
    },
    [router, latch],
  );

  const matchesPending =
    pendingPan !== null &&
    currentCenterParam === pendingPan.coordStr &&
    resolvedCenterCoordinates !== undefined &&
    formatCenterCoordString(
      resolvedCenterCoordinates[0],
      resolvedCenterCoordinates[1],
      resolvedCenterCoordinates[2],
    ) === pendingPan.coordStr;

  useEffect(() => {
    const active = latch.getSnapshot();
    if (!active) return;
    if (matchesPending) {
      latch.markSeen();
      return;
    }
    if (active.seenInUrl || currentCenterParam !== active.originCenter) {
      latch.clearSilent();
    }
  }, [latch, matchesPending, currentCenterParam]);

  useEffect(() => () => latch.clearSilent(), [latch]);

  return {
    handlePanCommit,
    suppressCenterTransition: matchesPending,
  };
}
