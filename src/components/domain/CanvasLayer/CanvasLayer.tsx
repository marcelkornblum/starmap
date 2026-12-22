import React, { Suspense, useEffect, useLayoutEffect } from 'react';
import type { JourneyChordLeg } from '../../canvas/cartography/journeyChordGeometry';
import type { SpatialEntityDefinition } from '../../canvas/entity/types';
import type { GalaxySceneData } from '../../../data/galaxySceneDataTypes';
import { useCanvasStageStore } from '../../../stores/useCanvasStageStore';
import { setStageCallbacks } from '../../../stores/canvasStageCallbacks';
import { useOptionalRouter, useSpaLocation } from '../../../hooks/useSpaLocation';
import { isSpatialRoutePathname } from '../../../utils/spatialRoute';
import type { SpatialScale } from '../../../utils/referenceFrameOrientation';
import { RootCanvasStageContext } from './RootCanvasStageContext';
import { canMountWebGLCanvas } from './webglSupport';
import { LazyCanvasWebGLHost, preloadWebGLHost } from './canvasWebGLHostLoader';
import './sceneEntryLoader';
import styles from './CanvasLayer.module.css';

export interface CanvasLayerProps {
  readonly scope: SpatialScale;
  readonly poseMode?: 'landing' | 'solar-quadrant';
  readonly targetId?: string;
  readonly centerId?: string;
  readonly centerCoordinates?: readonly [number, number, number];
  readonly suppressCenterTransition?: boolean;
  readonly selectedEntities?: readonly SpatialEntityDefinition[];
  readonly cameraAzimuthDeg?: number;
  readonly cameraElevationDeg?: number;
  readonly cameraDistance?: number;
  readonly journeyLegs?: readonly JourneyChordLeg[];
  readonly activeJourneyMethod?: string;
  readonly activeSystemName?: string;
  readonly focusedTargetName?: string;
  readonly routeWaypoints?: readonly string[];
  readonly galaxySceneData?: GalaxySceneData;
  readonly testId?: string;
  readonly isRootHost?: boolean;
  readonly onInspect?: (id: string) => void;
  readonly onSelect?: (id: string | null) => void;
  readonly onFocusChange?: (id: string | null) => void;
  readonly onPanCommit?: (coords: readonly [number, number, number]) => void;
  readonly onTouchPointerMissed?: () => boolean;
}

const useIsomorphicLayoutEffect =
  typeof window !== 'undefined' ? useLayoutEffect : useEffect;

export const CanvasLayer: React.FC<CanvasLayerProps> = React.memo((props) => {
  const {
    scope,
    poseMode,
    targetId,
    centerId,
    centerCoordinates,
    suppressCenterTransition,
    selectedEntities,
    cameraAzimuthDeg,
    cameraElevationDeg,
    cameraDistance,
    journeyLegs,
    activeJourneyMethod,
    activeSystemName,
    focusedTargetName,
    routeWaypoints,
    galaxySceneData,
    testId,
    isRootHost = false,
    onInspect,
    onSelect,
    onFocusChange,
    onPanCommit,
    onTouchPointerMissed,
  } = props;

  const router = useOptionalRouter();
  const { pathname } = useSpaLocation(undefined, undefined, '/neighbourhood', false);
  const isRootCanvasMounted = useCanvasStageStore((s) => s.isRootCanvasMounted);
  const hasActiveSlot = useCanvasStageStore((s) => s.activeSlotCount > 0);
  const hasStageProps = useCanvasStageStore((s) => s.stageProps !== null);
  const mountSlot = useCanvasStageStore((s) => s.mountSlot);
  const unmountSlot = useCanvasStageStore((s) => s.unmountSlot);
  const setStageProps = useCanvasStageStore((s) => s.setStageProps);
  const hasRootHostContext = React.useContext(RootCanvasStageContext);

  const hasRegisteredRouter = router?.state !== undefined;
  const isSlot = (isRootCanvasMounted || hasRootHostContext) && !isRootHost;
  const isSpatialRoute = isSpatialRoutePathname(pathname);
  const isStageActive = router
    ? hasActiveSlot || ((hasStageProps || hasRegisteredRouter) && isSpatialRoute)
    : hasActiveSlot;
  const frameloop = isRootHost ? (isStageActive ? 'demand' : 'never') : 'demand';
  const isSpatialSceneMounted =
    !isRootHost || (isStageActive && (hasStageProps || hasRegisteredRouter));

  useIsomorphicLayoutEffect(() => {
    if (!isRootHost) {
      mountSlot();
      return () => {
        unmountSlot();
      };
    }
    return undefined;
  }, [isRootHost, mountSlot, unmountSlot]);

  useIsomorphicLayoutEffect(() => {
    if (!isRootHost) {
      setStageCallbacks({ onInspect, onSelect, onFocusChange, onPanCommit, onTouchPointerMissed });
      setStageProps({
        scope,
        poseMode,
        targetId,
        centerId,
        centerCoordinates,
        suppressCenterTransition,
        selectedEntities,
        cameraAzimuthDeg,
        cameraElevationDeg,
        cameraDistance,
        journeyLegs,
        activeJourneyMethod,
        activeSystemName,
        focusedTargetName,
        routeWaypoints,
        galaxySceneData,
      });
    }
  }, [
    isRootHost,
    scope,
    poseMode,
    targetId,
    centerId,
    centerCoordinates,
    suppressCenterTransition,
    selectedEntities,
    cameraAzimuthDeg,
    cameraElevationDeg,
    cameraDistance,
    journeyLegs,
    activeJourneyMethod,
    activeSystemName,
    focusedTargetName,
    routeWaypoints,
    galaxySceneData,
    onInspect,
    onSelect,
    onFocusChange,
    onPanCommit,
    onTouchPointerMissed,
    setStageProps,
  ]);

  const mountCanvas = !isSlot && canMountWebGLCanvas();

  useEffect(() => {
    if (mountCanvas) {
      preloadWebGLHost(scope);
    }
  }, [mountCanvas, scope]);

  const defaultTestId = isSlot ? 'canvas-layer-slot' : 'canvas-layer';
  const resolvedTestId = testId ?? defaultTestId;

  if (isSlot) {
    return (
      <div
        className={styles.canvasLayer}
        data-slot={isSlot ? 'true' : undefined}
        data-testid={resolvedTestId}
        data-scope={scope}
        data-pose-mode={poseMode}
        data-target-id={targetId}
        data-center-id={centerId}
        data-center-coords={
          centerCoordinates ? centerCoordinates.join(',') : undefined
        }
        data-camera-az={cameraAzimuthDeg}
        data-camera-el={cameraElevationDeg}
        data-camera-dist={cameraDistance}
        data-journey-legs-count={
          journeyLegs && journeyLegs.length > 0 ? journeyLegs.length : undefined
        }
        data-journey-method={activeJourneyMethod}
        aria-label={`${scope} 3D canvas layer`}
      />
    );
  }

  return (
    <div
      className={styles.canvasLayer}
      data-testid={resolvedTestId}
      data-scope={scope}
      data-pose-mode={poseMode}
      data-target-id={targetId}
      data-center-id={centerId}
      data-center-coords={
        centerCoordinates ? centerCoordinates.join(',') : undefined
      }
      data-camera-az={cameraAzimuthDeg}
      data-camera-el={cameraElevationDeg}
      data-camera-dist={cameraDistance}
      data-journey-legs-count={
        journeyLegs && journeyLegs.length > 0 ? journeyLegs.length : undefined
      }
      data-journey-method={activeJourneyMethod}
      aria-label={`${scope} 3D canvas layer`}
    >
      {mountCanvas && (
        <Suspense fallback={null}>
          <LazyCanvasWebGLHost
            scope={scope}
            poseMode={poseMode}
            targetId={targetId}
            centerId={centerId}
            centerCoordinates={centerCoordinates}
            suppressCenterTransition={suppressCenterTransition}
            selectedEntities={selectedEntities}
            cameraDistance={cameraDistance}
            galaxySceneData={galaxySceneData}
            frameloop={frameloop}
            isSpatialSceneMounted={isSpatialSceneMounted}
            onInspect={onInspect}
            onSelect={onSelect}
            onFocusChange={onFocusChange}
            onPanCommit={onPanCommit}
          />
        </Suspense>
      )}
    </div>
  );
});

CanvasLayer.displayName = 'CanvasLayer';
