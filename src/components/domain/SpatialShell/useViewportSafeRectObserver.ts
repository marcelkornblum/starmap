import { type RefObject, useEffect, useRef } from 'react';
import { useUIStore } from '../../../stores/useUIStore';
import type { ViewportSafeRect } from '../../../utils/viewportSafeRect';
import {
  getRemainingCanvasClickDeferMs,
  measureSpatialShellSafeRect,
} from './viewportSafeRectDomHelpers';

const POST_FLIGHT_SETTLE_DELAY_MS = 180;

export interface SpatialShellRegionRefs {
  readonly shellRef: RefObject<HTMLElement | null>;
  readonly topBarRef: RefObject<HTMLElement | null>;
  readonly discoverRegionRef?: RefObject<HTMLElement | null>;
  readonly floatingLeftRef: RefObject<HTMLElement | null>;
  readonly bodiesRegionRef: RefObject<HTMLElement | null>;
  readonly controlsRegionRef?: RefObject<HTMLElement | null>;
}

/**
 * Observes active HUD region refs inside SpatialShell and publishes the
 * unobstructed 3D viewport safe rectangle to useUIStore.
 */
export function useViewportSafeRectObserver(
  refs: SpatialShellRegionRefs,
  isBodiesDrawerOpen: boolean,
  isDiscoverBrowserVisible?: boolean,
  hasControlsContent?: boolean,
): void {
  const {
    shellRef,
    topBarRef,
    discoverRegionRef,
    floatingLeftRef,
    bodiesRegionRef,
    controlsRegionRef,
  } = refs;

  const isBodiesDrawerOpenRef = useRef(isBodiesDrawerOpen);
  const measureRef = useRef<(() => void) | null>(null);
  const scheduleMeasureRef = useRef<(() => void) | null>(null);
  const syncObserversRef = useRef<(() => void) | null>(null);
  const hasMountedDrawerEffectRef = useRef(false);
  const hasMountedRegionsEffectRef = useRef(false);

  useEffect(() => {
    const shellEl = shellRef.current;
    if (!shellEl) return;

    let rafId: number | null = null;
    let settleTimerId: ReturnType<typeof setTimeout> | null = null;
    let clickDeferTimerId: ReturnType<typeof setTimeout> | null = null;
    let pendingClickSafeRect: ViewportSafeRect | null = null;
    let deferredUntilSettle = false;

    const clearClickDeferTimer = () => {
      if (clickDeferTimerId !== null) {
        clearTimeout(clickDeferTimerId);
        clickDeferTimerId = null;
      }
      pendingClickSafeRect = null;
    };

    const scheduleClickDeferFlush = (delayMs: number) => {
      if (clickDeferTimerId !== null) {
        clearTimeout(clickDeferTimerId);
      }
      clickDeferTimerId = setTimeout(() => {
        clickDeferTimerId = null;
        const nextRect = pendingClickSafeRect;
        if (!nextRect) return;
        const remaining = getRemainingCanvasClickDeferMs(
          useUIStore.getState().lastCanvasEntityClickAt,
        );
        if (remaining > 0) {
          scheduleClickDeferFlush(remaining);
          return;
        }
        pendingClickSafeRect = null;
        if (useUIStore.getState().isCameraTransitioning) {
          deferredUntilSettle = true;
          return;
        }
        useUIStore.getState().setViewportSafeRect(nextRect);
      }, delayMs);
    };

    const publishSafeRect = (safeRect: ViewportSafeRect) => {
      const remainingMs = getRemainingCanvasClickDeferMs(
        useUIStore.getState().lastCanvasEntityClickAt,
      );
      if (remainingMs <= 0) {
        clearClickDeferTimer();
        useUIStore.getState().setViewportSafeRect(safeRect);
        return;
      }
      pendingClickSafeRect = safeRect;
      scheduleClickDeferFlush(remainingMs);
    };

    const measure = () => {
      const safeRect = measureSpatialShellSafeRect({
        shellEl,
        topBarEl: topBarRef.current,
        discoverEl: discoverRegionRef?.current ?? null,
        floatingLeftEl: floatingLeftRef.current,
        bodiesEl: bodiesRegionRef.current,
        controlsEl: controlsRegionRef?.current ?? null,
        isBodiesDrawerOpen: isBodiesDrawerOpenRef.current,
        detailsDetent: useUIStore.getState().detailsDetent,
      });
      publishSafeRect(safeRect);
    };

    const scheduleMeasure = () => {
      if (useUIStore.getState().isCameraTransitioning) {
        deferredUntilSettle = true;
        return;
      }
      if (rafId !== null) return;
      if (typeof requestAnimationFrame === 'function') {
        rafId = requestAnimationFrame(() => {
          rafId = null;
          if (useUIStore.getState().isCameraTransitioning) {
            deferredUntilSettle = true;
            return;
          }
          measure();
        });
      } else {
        measure();
      }
    };

    const resizeObserver =
      typeof ResizeObserver === 'function' ? new ResizeObserver(() => scheduleMeasure()) : null;

    const syncResizeObservers = () => {
      if (!resizeObserver) return;
      resizeObserver.disconnect();
      resizeObserver.observe(shellEl);

      const topBarEl = topBarRef.current;
      const discoverEl = discoverRegionRef?.current ?? null;
      const floatingLeftEl = floatingLeftRef.current;
      const bodiesEl = bodiesRegionRef.current;
      const controlsEl = controlsRegionRef?.current ?? null;

      if (topBarEl) resizeObserver.observe(topBarEl);
      if (discoverEl) resizeObserver.observe(discoverEl);
      if (floatingLeftEl) {
        resizeObserver.observe(floatingLeftEl);
        for (const child of Array.from(floatingLeftEl.children)) {
          resizeObserver.observe(child);
        }
      }
      if (bodiesEl) resizeObserver.observe(bodiesEl);
      if (controlsEl) resizeObserver.observe(controlsEl);
    };

    const mutationObserver =
      typeof MutationObserver === 'function'
        ? new MutationObserver(() => {
            syncResizeObservers();
            scheduleMeasure();
          })
        : null;

    if (floatingLeftRef.current) {
      mutationObserver?.observe(floatingLeftRef.current, {
        childList: true,
        subtree: false,
      });
    }
    if (controlsRegionRef?.current) {
      mutationObserver?.observe(controlsRegionRef.current, {
        childList: true,
        subtree: false,
      });
    }

    let prevDetailsDetent = useUIStore.getState().detailsDetent;
    let prevInFlight = useUIStore.getState().isCameraTransitioning;
    let prevClickAt = useUIStore.getState().lastCanvasEntityClickAt;
    const unsubscribeDetent = useUIStore.subscribe((state) => {
      if (state.detailsDetent !== prevDetailsDetent) {
        prevDetailsDetent = state.detailsDetent;
        scheduleMeasure();
      }
      if (state.lastCanvasEntityClickAt !== prevClickAt) {
        const wasPending = prevClickAt !== null;
        prevClickAt = state.lastCanvasEntityClickAt;
        if (wasPending && state.lastCanvasEntityClickAt === null) {
          const hadPendingClickDefer =
            clickDeferTimerId !== null || pendingClickSafeRect !== null;
          clearClickDeferTimer();
          if (hadPendingClickDefer) {
            scheduleMeasure();
          }
        }
      }
      if (prevInFlight && !state.isCameraTransitioning) {
        prevInFlight = false;
        if (deferredUntilSettle) {
          deferredUntilSettle = false;
          if (settleTimerId !== null) {
            clearTimeout(settleTimerId);
          }
          settleTimerId = setTimeout(() => {
            settleTimerId = null;
            scheduleMeasure();
          }, POST_FLIGHT_SETTLE_DELAY_MS);
        }
      } else {
        if (state.isCameraTransitioning && settleTimerId !== null) {
          clearTimeout(settleTimerId);
          settleTimerId = null;
          deferredUntilSettle = true;
        }
        prevInFlight = state.isCameraTransitioning;
      }
    });

    const handleTransitionEnd = (event: Event) => {
      if ('propertyName' in event && (event as TransitionEvent).propertyName === 'opacity') {
        return;
      }
      scheduleMeasure();
    };
    shellEl.addEventListener('transitionend', handleTransitionEnd);

    if (typeof window !== 'undefined') {
      window.addEventListener('resize', scheduleMeasure);
    }

    measureRef.current = measure;
    scheduleMeasureRef.current = scheduleMeasure;
    syncObserversRef.current = syncResizeObservers;
    syncResizeObservers();
    measure();

    return () => {
      measureRef.current = null;
      scheduleMeasureRef.current = null;
      syncObserversRef.current = null;
      if (rafId !== null && typeof cancelAnimationFrame === 'function') {
        cancelAnimationFrame(rafId);
      }
      if (settleTimerId !== null) {
        clearTimeout(settleTimerId);
      }
      clearClickDeferTimer();
      unsubscribeDetent();
      shellEl.removeEventListener('transitionend', handleTransitionEnd);
      resizeObserver?.disconnect();
      mutationObserver?.disconnect();
      if (typeof window !== 'undefined') {
        window.removeEventListener('resize', scheduleMeasure);
      }
      useUIStore.getState().setViewportSafeRect(null);
    };
  }, [
    shellRef,
    topBarRef,
    discoverRegionRef,
    floatingLeftRef,
    bodiesRegionRef,
    controlsRegionRef,
  ]);

  useEffect(() => {
    isBodiesDrawerOpenRef.current = isBodiesDrawerOpen;
    if (!hasMountedDrawerEffectRef.current) {
      hasMountedDrawerEffectRef.current = true;
      return;
    }
    scheduleMeasureRef.current?.();
  }, [isBodiesDrawerOpen]);

  useEffect(() => {
    if (!hasMountedRegionsEffectRef.current) {
      hasMountedRegionsEffectRef.current = true;
      return;
    }
    syncObserversRef.current?.();
    if (!useUIStore.getState().isCameraTransitioning) {
      measureRef.current?.();
    }
    scheduleMeasureRef.current?.();
  }, [isDiscoverBrowserVisible, hasControlsContent]);
}
