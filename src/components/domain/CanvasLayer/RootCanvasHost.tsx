import React, {
  useSyncExternalStore,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { useIsomorphicLayoutEffect } from '../../../hooks/useIsomorphicLayoutEffect';
import { useCanvasStageStore } from '../../../stores/useCanvasStageStore';
import {
  getStageCallbacks,
  subscribeStageCallbacks,
} from '../../../stores/canvasStageCallbacks';
import { useCameraStore } from '../../../stores/useCameraStore';
import { useUIStore } from '../../../stores/useUIStore';
import { computeOpticalCenterOffsetPx } from '../../../utils/viewportSafeRect';
import { useOptionalRouter, useSpaLocation } from '../../../hooks/useSpaLocation';
import {
  isSpatialRoutePathname,
  parseGalaxyPoseModeFromSearch,
  parseSpatialRouteTarget,
} from '../../../utils/spatialRoute';
import { CanvasLayer } from './CanvasLayer';
import { preloadWebGLHost } from './canvasWebGLHostLoader';
import { preloadTargetScaleEntry } from '../../../services/navigation/scalePreloader';
import styles from './RootCanvasHost.module.css';

export const RootCanvasHost: React.FC = () => {
  const hostRef = useRef<HTMLDivElement>(null);
  const router = useOptionalRouter();
  const { pathname } = useSpaLocation(undefined, undefined, '/neighbourhood', false);
  const setRootCanvasMounted = useCanvasStageStore((s) => s.setRootCanvasMounted);
  const hasActiveSlot = useCanvasStageStore((s) => s.activeSlotCount > 0);
  const stageProps = useCanvasStageStore((s) => s.stageProps);
  const hasStageProps = stageProps !== null;
  const hasRegisteredRouter = router?.state !== undefined;
  const isSpatialRoute = isSpatialRoutePathname(pathname);
  const initialRouteTarget = hasRegisteredRouter ? parseSpatialRouteTarget(pathname) : null;
  const isStageActive = router
    ? hasActiveSlot || ((hasStageProps || hasRegisteredRouter) && isSpatialRoute)
    : hasActiveSlot;
  const resolvedInitialScope = stageProps?.scope ?? initialRouteTarget?.scope ?? 'neighbourhood';
  const resolvedInitialTargetId = stageProps
    ? stageProps.targetId
    : initialRouteTarget?.targetId;
  const initialSearchStr =
    router?.state?.location?.searchStr ??
    (typeof window !== 'undefined' ? window.location.search : '');
  const resolvedPoseMode =
    stageProps?.poseMode ??
    (resolvedInitialScope === 'galaxy'
      ? parseGalaxyPoseModeFromSearch(initialSearchStr)
      : undefined);
  const shouldActivateCanvas = isStageActive || initialRouteTarget !== null;
  const [hasActivatedSpatialCanvas, setHasActivatedSpatialCanvas] =
    useState(shouldActivateCanvas);

  useIsomorphicLayoutEffect(() => {
    if (shouldActivateCanvas) {
      setHasActivatedSpatialCanvas(true);
      preloadWebGLHost(resolvedInitialScope);
    }
  }, [shouldActivateCanvas, resolvedInitialScope]);

  useEffect(() => {
    if (!hasActivatedSpatialCanvas || import.meta.env.MODE === 'test') return;
    let idleHandle: number | null = null;
    const idleTimer = setTimeout(() => {
      const runPreload = () => {
        void preloadTargetScaleEntry('system');
        void preloadTargetScaleEntry('planet');
      };
      if (typeof window !== 'undefined' && 'requestIdleCallback' in window) {
        idleHandle = window.requestIdleCallback(runPreload);
      } else {
        runPreload();
      }
    }, 5000);
    return () => {
      clearTimeout(idleTimer);
      if (idleHandle !== null && typeof window !== 'undefined' && 'cancelIdleCallback' in window) {
        window.cancelIdleCallback(idleHandle);
      }
    };
  }, [hasActivatedSpatialCanvas]);
  const { onInspect, onSelect, onFocusChange, onPanCommit } = useSyncExternalStore(
    subscribeStageCallbacks,
    getStageCallbacks,
    getStageCallbacks,
  );

  useIsomorphicLayoutEffect(() => {
    setRootCanvasMounted(true);
    return () => {
      setRootCanvasMounted(false);
    };
  }, [setRootCanvasMounted]);

  useIsomorphicLayoutEffect(() => {
    let lastSyncTime = 0;
    let trailingTimer: ReturnType<typeof setTimeout> | null = null;
    let pendingState: ReturnType<typeof useCameraStore.getState> | null = null;
    let isInitialMount = true;

    Promise.resolve().then(() => {
      isInitialMount = false;
    });

    const applyTelemetry = (
      state: ReturnType<typeof useCameraStore.getState>,
      prevState?: ReturnType<typeof useCameraStore.getState> | null,
    ) => {
      const el = hostRef.current;
      if (!el) return;
      if (state.mode !== prevState?.mode) {
        el.setAttribute('data-camera-mode', state.mode);
      }
      if (state.position !== prevState?.position) {
        el.setAttribute('data-camera-pos', state.position.map((v) => v.toFixed(2)).join(','));
      }
      if (state.target !== prevState?.target) {
        el.setAttribute('data-camera-target', state.target.map((v) => v.toFixed(2)).join(','));
      }
      if (state.focalDistance !== prevState?.focalDistance) {
        el.setAttribute('data-camera-dist', state.focalDistance.toFixed(2));
      }
    };

    applyTelemetry(useCameraStore.getState(), null);

    const unsubscribe = useCameraStore.subscribe((state, prevState) => {
      if (isInitialMount) {
        applyTelemetry(state, prevState);
        return;
      }

      const now = performance.now();
      if (lastSyncTime === 0 || now - lastSyncTime >= 80) {
        if (trailingTimer !== null) {
          clearTimeout(trailingTimer);
          trailingTimer = null;
        }
        lastSyncTime = now;
        pendingState = null;
        applyTelemetry(state, prevState);
      } else {
        pendingState = state;
        if (trailingTimer === null) {
          const delay = Math.max(0, 80 - (now - lastSyncTime));
          trailingTimer = setTimeout(() => {
            trailingTimer = null;
            if (pendingState) {
              lastSyncTime = performance.now();
              applyTelemetry(pendingState, null);
              pendingState = null;
            }
          }, delay);
        }
      }
    });

    return () => {
      unsubscribe();
      if (trailingTimer !== null) {
        clearTimeout(trailingTimer);
      }
    };
  }, []);

  const viewportSafeRect = useUIStore((s) => s.viewportSafeRect);

  useIsomorphicLayoutEffect(() => {
    const el = hostRef.current;
    if (!el) return;
    const fullW = viewportSafeRect
      ? viewportSafeRect.left + viewportSafeRect.width + viewportSafeRect.right
      : el.clientWidth;
    const fullH = viewportSafeRect
      ? viewportSafeRect.top + viewportSafeRect.height + viewportSafeRect.bottom
      : el.clientHeight;
    const { offsetX, offsetY } = computeOpticalCenterOffsetPx(viewportSafeRect);
    const safeCenterX = fullW > 0 ? fullW / 2 - offsetX : 0;
    const safeCenterY = fullH > 0 ? fullH / 2 - offsetY : 0;
    el.setAttribute('data-view-offset', `${offsetX.toFixed(2)},${offsetY.toFixed(2)}`);
    el.setAttribute('data-safe-center', `${safeCenterX.toFixed(2)},${safeCenterY.toFixed(2)}`);
  }, [viewportSafeRect]);

  const canvasLayerContent = useMemo(
    () => (
      <CanvasLayer
        isRootHost
        scope={resolvedInitialScope}
        poseMode={resolvedPoseMode}
        targetId={resolvedInitialTargetId}
        centerId={stageProps?.centerId}
        centerCoordinates={stageProps?.centerCoordinates}
        suppressCenterTransition={stageProps?.suppressCenterTransition}
        selectedEntities={stageProps?.selectedEntities}
        cameraAzimuthDeg={stageProps?.cameraAzimuthDeg}
        cameraElevationDeg={stageProps?.cameraElevationDeg}
        cameraDistance={stageProps?.cameraDistance}
        journeyLegs={stageProps?.journeyLegs}
        activeJourneyMethod={stageProps?.activeJourneyMethod}
        activeSystemName={stageProps?.activeSystemName}
        focusedTargetName={stageProps?.focusedTargetName}
        routeWaypoints={stageProps?.routeWaypoints}
        galaxySceneData={stageProps?.galaxySceneData}
        onInspect={onInspect}
        onSelect={onSelect}
        onFocusChange={onFocusChange}
        onPanCommit={onPanCommit}
      />
    ),
    [
      resolvedInitialScope,
      resolvedPoseMode,
      resolvedInitialTargetId,
      stageProps?.centerId,
      stageProps?.centerCoordinates,
      stageProps?.suppressCenterTransition,
      stageProps?.selectedEntities,
      stageProps?.cameraAzimuthDeg,
      stageProps?.cameraElevationDeg,
      stageProps?.cameraDistance,
      stageProps?.journeyLegs,
      stageProps?.activeJourneyMethod,
      stageProps?.activeSystemName,
      stageProps?.focusedTargetName,
      stageProps?.routeWaypoints,
      stageProps?.galaxySceneData,
      onInspect,
      onSelect,
      onFocusChange,
      onPanCommit,
    ],
  );

  return (
    <div
      ref={hostRef}
      className={styles.rootCanvasHost}
      data-testid="root-canvas-host"
      data-stage-inactive={!isStageActive ? 'true' : undefined}
      aria-hidden="true"
    >
      {hasActivatedSpatialCanvas ? canvasLayerContent : null}
    </div>
  );
};

RootCanvasHost.displayName = 'RootCanvasHost';
