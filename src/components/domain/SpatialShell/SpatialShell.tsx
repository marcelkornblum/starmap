import React, { memo, type ReactNode, useCallback, useEffect, useMemo, useRef } from 'react';
import { Button, Panel } from '../../interface';
import { useIsomorphicLayoutEffect } from '../../../hooks/useIsomorphicLayoutEffect';
import { useLayerIndex } from '../../../hooks/useLayerData';
import { useReducedMotion } from '../../../hooks/useReducedMotion';
import { useSpaLocation } from '../../../hooks/useSpaLocation';
import type { MinimapOrientationSummary } from '../../../services/details/detailsNavigationTypes';
import { useUIStore } from '../../../stores/useUIStore';
import { isDiscoverPathname } from '../../../utils/spatialRoute';
import { ConsoleDock } from '../ConsoleDock';
import { DiscoverPanel } from '../DiscoverPanel';
import { VisorScalePill } from '../VisorScalePill';
import { BodiesOrbitalIcon, SpatialShellBodiesDrawer } from './spatialShellBodiesDrawer';
import {
  isSpatialMapPath,
  resolveConsoleDockConfig,
  sanitizeLastDiscoverHref,
  sanitizeLastMapHref,
} from './consoleDockHelpers';
import {
  resolvePrimaryPanelsMeta,
  resolveSpatialShellDiscoverState,
  useIsMobileViewport,
  useIsWideViewport,
  useSpatialKeyboardShortcuts,
  useSpatialShellBodiesDrawerState,
} from './spatialShellHelpers';
import { useViewportSafeRectObserver } from './useViewportSafeRectObserver';
import styles from './SpatialShell.module.css';

export interface SpatialShellProps {
  readonly testId?: string;
  readonly mode?: 'spatial' | 'document';
  readonly activeWorkspace?: 'map' | 'discover' | 'guide';
  readonly companionMapHref?: string;
  readonly minimapOrientation?: MinimapOrientationSummary | null;
  readonly canvas?: React.ReactNode;
  readonly breadcrumbs?: React.ReactNode;
  readonly search?: React.ReactNode;
  readonly layerCard?: React.ReactNode;
  readonly detailsPanel?: React.ReactNode;
  readonly directionsPanel?: React.ReactNode;
  readonly preview?: React.ReactNode;
  readonly minimap?: React.ReactNode;
  readonly bodies?: React.ReactNode;
  readonly hasActiveBodies?: boolean;
  readonly initialBodiesDrawerOpen?: boolean;
  readonly isBodiesDrawerOpen?: boolean;
  readonly onBodiesDrawerOpenChange?: (isOpen: boolean) => void;
  readonly children?: React.ReactNode;
  readonly [key: `data-${string}`]: string | undefined;
}

export const SpatialShell = memo(function SpatialShell({
  testId = 'spatial-shell-root',
  mode = 'spatial',
  activeWorkspace,
  companionMapHref,
  minimapOrientation,
  canvas,
  breadcrumbs,
  search,
  layerCard,
  detailsPanel,
  directionsPanel,
  preview,
  minimap,
  bodies,
  hasActiveBodies,
  initialBodiesDrawerOpen,
  isBodiesDrawerOpen: controlledBodiesOpen,
  onBodiesDrawerOpenChange,
  children,
  ...rest
}: SpatialShellProps): ReactNode {
  const { pathname, search: locationSearch } = useSpaLocation();
  const layerIndex = useLayerIndex();

  const lastMapHref = useUIStore((s) => s.lastMapHref);
  const lastDiscoverHref = useUIStore((s) => s.lastDiscoverHref);

  const isDetailsOpen = useUIStore((s) => s.isDetailsOpen);
  const isDirectionsOpen = useUIStore((s) => s.isDirectionsOpen);
  const primaryPanelPriority = useUIStore((s) => s.primaryPanelPriority);
  const dualPanelPolicy = useUIStore((s) => s.dualPanelPolicy);
  const prefersReducedMotion = useReducedMotion();
  const isWideViewport = useIsWideViewport();
  const isMobileViewport = useIsMobileViewport();

  const shellRef = useRef<HTMLElement>(null);
  const topBarRef = useRef<HTMLElement>(null);
  const discoverRegionRef = useRef<HTMLDivElement>(null);
  const floatingLeftRef = useRef<HTMLDivElement>(null);
  const bodiesRegionRef = useRef<HTMLElement>(null);
  const controlsRegionRef = useRef<HTMLDivElement>(null);
  const minimapRegionRef = useRef<HTMLDivElement>(null);

  const { isDiscoverWorkspace, activeLayerSlug, showDiscoverBrowser } = useMemo(
    () => resolveSpatialShellDiscoverState({ mode, pathname, locationSearch, activeWorkspace, layerIndex }),
    [mode, pathname, locationSearch, activeWorkspace, layerIndex],
  );

  useEffect(() => {
    if (mode !== 'spatial') return;
    if (isSpatialMapPath(pathname)) {
      useUIStore.getState().setLastMapHref(sanitizeLastMapHref(pathname, locationSearch));
    } else if (isDiscoverPathname(pathname)) {
      useUIStore.getState().setLastDiscoverHref(sanitizeLastDiscoverHref(pathname, locationSearch));
    }
  }, [mode, pathname, locationSearch]);

  useIsomorphicLayoutEffect(() => {
    const applyInFlightAttr = (inFlight: boolean) => {
      const attrValue = inFlight && !prefersReducedMotion ? 'true' : 'false';
      shellRef.current?.setAttribute('data-camera-in-flight', attrValue);
      discoverRegionRef.current?.setAttribute('data-camera-retracted', attrValue);
      floatingLeftRef.current?.setAttribute('data-camera-retracted', attrValue);
      minimapRegionRef.current?.setAttribute('data-camera-retracted', attrValue);
    };
    applyInFlightAttr(useUIStore.getState().isCameraTransitioning);
    let prev = useUIStore.getState().isCameraTransitioning;
    return useUIStore.subscribe((state) => {
      if (state.isCameraTransitioning !== prev) {
        prev = state.isCameraTransitioning;
        applyInFlightAttr(state.isCameraTransitioning);
      }
    });
  }, [prefersReducedMotion, showDiscoverBrowser]);

  const { isBodiesDrawerOpen, handleToggle, handleClose } = useSpatialShellBodiesDrawerState(
    initialBodiesDrawerOpen, controlledBodiesOpen, onBodiesDrawerOpenChange,
  );
  const resolvedHasActiveBodies = hasActiveBodies ?? Boolean(bodies);

  useSpatialKeyboardShortcuts(mode === 'spatial');
  useViewportSafeRectObserver(
    { shellRef, topBarRef, discoverRegionRef, floatingLeftRef, bodiesRegionRef, controlsRegionRef },
    isBodiesDrawerOpen,
    showDiscoverBrowser,
    Boolean(layerCard),
  );

  const dockConfig = useMemo(
    () =>
      resolveConsoleDockConfig({
        mode, activeWorkspace, companionMapHref, lastMapHref, lastDiscoverHref, pathname, locationSearch,
      }),
    [mode, activeWorkspace, companionMapHref, lastMapHref, lastDiscoverHref, pathname, locationSearch],
  );

  const handleNavigateItem = useCallback(() => {
    if (isBodiesDrawerOpen) handleClose();
  }, [isBodiesDrawerOpen, handleClose]);

  const effectiveDetailsPanel = isDiscoverWorkspace && isMobileViewport ? undefined : detailsPanel;

  const { content: resolvedPrimaryFloat } = resolvePrimaryPanelsMeta({
    detailsPanel: effectiveDetailsPanel, directionsPanel, isDetailsOpen, isDirectionsOpen,
    primaryPanelPriority, dualPanelPolicy, isWideViewport,
  });

  const resolvedPreview = resolvedPrimaryFloat ? null : preview;

  const ssrInFlightAttr =
    typeof window === 'undefined'
      ? useUIStore.getState().isCameraTransitioning && !prefersReducedMotion
        ? 'true'
        : 'false'
      : undefined;

  return (
    <main
      {...rest}
      ref={shellRef}
      className={styles.spatialShell}
      data-spatial-shell
      data-testid={testId}
      data-mode={mode}
      data-discover-browser={showDiscoverBrowser ? 'true' : undefined}
      data-bodies-drawer-open={isBodiesDrawerOpen ? 'true' : 'false'}
      data-camera-in-flight={ssrInFlightAttr}
    >
      <div className={styles.dockRegion} data-spatial-region="console-dock">
        <ConsoleDock
          activeItem={dockConfig.activeItem}
          mapHref={dockConfig.mapHref}
          discoverHref={dockConfig.discoverHref}
          guideHref={dockConfig.guideHref}
          suppressActiveNavigation={dockConfig.suppressActiveNavigation}
          onNavigateItem={handleNavigateItem}
        />
      </div>

      {mode === 'document' ? (
        <div className={styles.documentRegion} data-spatial-region="document">
          {children}
        </div>
      ) : (
        <>
          <div className={styles.stage} data-detent-stage="true">
            <div className={styles.canvasRegion} data-spatial-region="canvas">
              {canvas}
            </div>
            <div className={styles.stageViewport}>
              <div className={styles.leftColumn}>
                <header ref={topBarRef} className={styles.topBar} data-spatial-region="top-bar">
                  <div className={styles.visorTopRow} data-spatial-region="visor-top-row">
                    <div className={styles.breadcrumbsRegion} data-spatial-region="breadcrumbs">
                      {breadcrumbs}
                    </div>
                  </div>
                  <div className={styles.visorDiscoveryRow} data-spatial-region="visor-discovery-row">
                    <div className={styles.searchRegion} data-spatial-region="search">
                      {search}
                    </div>
                    {bodies ? (
                      <div className={styles.bodiesTriggerRegion} data-spatial-region="bodies-trigger">
                        <Button
                          size="sm"
                          variant="subtle"
                          selected={isBodiesDrawerOpen}
                          data-testid="spatial-shell-bodies-toggle"
                          aria-label="Objects in View"
                          aria-expanded={isBodiesDrawerOpen}
                          disabled={!resolvedHasActiveBodies && !isBodiesDrawerOpen}
                          onClick={handleToggle}
                        >
                          <BodiesOrbitalIcon />
                        </Button>
                      </div>
                    ) : null}
                  </div>
                </header>
                <div className={styles.mobileBottomOverlay}>
                  <div className={styles.visorScaleRow}>
                    <div className={styles.visorScaleRegion} data-spatial-region="visor-scale">
                      {minimapOrientation ? <VisorScalePill orientation={minimapOrientation} /> : null}
                    </div>
                  </div>
                  <div
                    ref={floatingLeftRef}
                    className={styles.floatingLeft}
                    data-spatial-region="floating-left"
                    data-camera-retracted={ssrInFlightAttr}
                  >
                    {!showDiscoverBrowser ? (
                      <>
                        {resolvedPrimaryFloat}
                        {resolvedPreview}
                      </>
                    ) : null}
                  </div>
                </div>
              </div>
              {showDiscoverBrowser ? (
                <div
                  ref={discoverRegionRef}
                  className={styles.discoverRegion}
                  data-spatial-region="discover"
                  data-camera-retracted={ssrInFlightAttr}
                >
                  <Panel padding="none">
                    <DiscoverPanel activeLayerSlug={activeLayerSlug} />
                  </Panel>
                </div>
              ) : null}
              <div
                ref={minimapRegionRef}
                className={styles.minimapRegion}
                data-spatial-region="minimap"
                data-camera-retracted={ssrInFlightAttr}
              >
                {minimap}
              </div>
              {bodies ? (
                <SpatialShellBodiesDrawer
                  bodies={bodies}
                  bodiesRegionRef={bodiesRegionRef}
                  isBodiesDrawerOpen={isBodiesDrawerOpen}
                  onClose={handleClose}
                />
              ) : null}
            </div>
            <div
              ref={controlsRegionRef}
              className={styles.bottomControlsRegion}
              data-spatial-region="layer-card"
            >
              {layerCard}
            </div>
          </div>
          {children}
        </>
      )}
    </main>
  );
});

SpatialShell.displayName = 'SpatialShell';
