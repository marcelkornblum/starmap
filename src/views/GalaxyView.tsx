import React, { useMemo } from 'react';
import { BodiesPanel, hasActiveBodiesSummary } from '../components/domain/BodiesPanel';
import { Breadcrumbs } from '../components/domain/Breadcrumbs';
import { CanvasLayer } from '../components/domain/CanvasLayer';
import { DetailsPanel } from '../components/domain/DetailsPanel';
import { Minimap } from '../components/domain/Minimap';
import { Search } from '../components/domain/Search';
import { SearchResultItem } from '../components/domain/SearchResultItem';
import { SpatialShell } from '../components/domain/SpatialShell';
import { buildGalaxyViewBreadcrumbs } from '../services/details/detailsBreadcrumbs';
import type { CompactSearchEntry } from '../utils/compactDataTypes';
import { handleSpatialTouchPointerMissed } from './spatialTouchMiss';
import { stripCameraSearchParams } from './stripCameraSearchParams';
import { useGalaxyViewModel } from './useGalaxyViewModel';

export interface GalaxyViewProps {
  readonly initialCorpus?: readonly CompactSearchEntry[];
  readonly locationPathname?: string;
  readonly locationSearch?: string;
}

const GALAXY_BREADCRUMBS_NODE = <Breadcrumbs items={buildGalaxyViewBreadcrumbs()} />;

const renderGalaxySearchResultItem = (
  result: React.ComponentProps<typeof SearchResultItem>['result'],
) => <SearchResultItem key={result.id} result={result} />;

/**
 * `/galaxy` View: Milky Way kiloparsec-scale cartography shell (`MACRO_GALAXY_FRAME`).
 */
export const GalaxyView: React.FC<GalaxyViewProps> = ({
  initialCorpus,
  locationPathname,
  locationSearch,
}) => {
  const {
    pathname,
    search,
    poseMode,
    effectiveCenterId,
    resolvedCenterCoordinates,
    suppressCenterTransition,
    cameraState,
    canvasEntities,
    focusedDetails,
    focusedPreview,
    galaxyBodies,
    minimapOrientation,
    galaxySceneData,
    handleHoverEntity,
    handleInspectEntity,
    handleSelectEntity,
    handleFocusChange,
    handlePanCommit,
  } = useGalaxyViewModel({ initialCorpus, locationPathname, locationSearch });

  const nonCameraSearch = useMemo(() => stripCameraSearchParams(search), [search]);

  const searchNode = useMemo(
    () => (
      <Search.Root
        limitPerCategory={3}
        initialCorpus={initialCorpus}
        locationPathname={pathname}
        locationSearch={nonCameraSearch}
      >
        <Search.Panel scope="galaxy" />
        <Search.Results
          searchViewPath="/search"
          renderItem={renderGalaxySearchResultItem}
        />
      </Search.Root>
    ),
    [initialCorpus, pathname, nonCameraSearch],
  );

  const canvasNode = useMemo(
    () => (
      <CanvasLayer
        scope="galaxy"
        poseMode={poseMode}
        selectedEntities={canvasEntities}
        centerId={effectiveCenterId}
        centerCoordinates={resolvedCenterCoordinates}
        suppressCenterTransition={suppressCenterTransition}
        cameraAzimuthDeg={cameraState.az}
        cameraElevationDeg={cameraState.el}
        cameraDistance={cameraState.dist}
        galaxySceneData={galaxySceneData}
        onInspect={handleInspectEntity}
        onSelect={handleSelectEntity}
        onFocusChange={handleFocusChange}
        onPanCommit={handlePanCommit}
        onTouchPointerMissed={handleSpatialTouchPointerMissed}
      />
    ),
    [
      poseMode,
      canvasEntities,
      effectiveCenterId,
      resolvedCenterCoordinates,
      suppressCenterTransition,
      cameraState.az,
      cameraState.el,
      cameraState.dist,
      galaxySceneData,
      handleInspectEntity,
      handleSelectEntity,
      handleFocusChange,
      handlePanCommit,
    ],
  );

  const detailsPanelNode = useMemo(
    () =>
      focusedDetails ? (
        <DetailsPanel details={focusedDetails} preview={focusedPreview} />
      ) : undefined,
    [focusedDetails, focusedPreview],
  );

  const minimapNode = useMemo(
    () => <Minimap orientation={minimapOrientation} />,
    [minimapOrientation],
  );

  const bodiesNode = useMemo(
    () => <BodiesPanel elements={galaxyBodies} onHoverEntity={handleHoverEntity} />,
    [galaxyBodies, handleHoverEntity],
  );

  return (
    <SpatialShell
      testId="galaxy-view-root"
      activeWorkspace="map"
      canvas={canvasNode}
      breadcrumbs={GALAXY_BREADCRUMBS_NODE}
      minimapOrientation={minimapOrientation}
      search={searchNode}
      detailsPanel={detailsPanelNode}
      minimap={minimapNode}
      hasActiveBodies={hasActiveBodiesSummary(galaxyBodies)}
      bodies={bodiesNode}
    />
  );
};
