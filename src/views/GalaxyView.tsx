import React, { useEffect } from 'react';
import { BodiesPanel, hasActiveBodiesSummary } from '../components/domain/BodiesPanel';
import { Breadcrumbs } from '../components/domain/Breadcrumbs';
import { CanvasLayer } from '../components/domain/CanvasLayer';
import { DetailsPanel } from '../components/domain/DetailsPanel';
import { DirectionsPanel } from '../components/domain/DirectionsPanel';
import { LayerCard } from '../components/domain/LayerCard';
import { Minimap } from '../components/domain/Minimap';
import { PreviewPanel } from '../components/domain/PreviewPanel';
import { Search } from '../components/domain/Search';
import { SearchResultItem } from '../components/domain/SearchResultItem';
import { SpatialShell } from '../components/domain/SpatialShell';
import type { CompactSearchEntry } from '../utils/compactDataTypes';
import { isDiscoverPathname, normalizeRoutePathname } from '../utils/spatialRoute';
import { SOL_REFERENCE_TARGET } from '../config/referenceTargets';
import { buildDiscoverBreadcrumbs } from '../services/details/detailsBreadcrumbs';
import { prefetchEntitySelection } from '../services/details/prefetchEntitySelection';
import { handleSpatialTouchPointerMissed } from './spatialTouchMiss';
import { useGalaxyViewModel } from './useGalaxyViewModel';

export interface GalaxyViewProps {
  readonly initialCorpus?: readonly CompactSearchEntry[];
  readonly locationPathname?: string;
  readonly locationSearch?: string;
}

const GALAXY_BREADCRUMBS = [{ label: 'Galaxy' }];
const GALAXY_BREADCRUMBS_NODE = <Breadcrumbs items={GALAXY_BREADCRUMBS} />;

const renderGalaxySearchResultItem = (
  result: React.ComponentProps<typeof SearchResultItem>['result'],
) => <SearchResultItem key={result.id} result={result} />;

export const GalaxyView: React.FC<GalaxyViewProps> = ({
  initialCorpus,
  locationPathname,
  locationSearch,
}) => {
  const {
    pathname,
    search,
    canvasEntities,
    cameraState,
    centerId,
    resolvedCenterCoordinates,
    activeJourney,
    activeLayerCard,
    focusedDetails,
    orbitalSchematic,
    focusedPreview,
    minimapOrientation,
    galaxyBodies,
    routeStops,
    handleHoverEntity,
    handleFocusChange,
    handleSelectSystem,
  } = useGalaxyViewModel({
    initialCorpus,
    locationPathname,
    locationSearch,
  });

  useEffect(() => {
    const t = setTimeout(
      () => prefetchEntitySelection(SOL_REFERENCE_TARGET.id, SOL_REFERENCE_TARGET.systemId),
      100,
    );
    return () => clearTimeout(t);
  }, []);

  const isDiscover = isDiscoverPathname(pathname);

  return (
    <SpatialShell
      testId="galaxy-view-root"
      activeWorkspace={isDiscover ? 'discover' : 'map'}
      canvas={
        <CanvasLayer
          scope="galaxy"
          selectedEntities={canvasEntities}
          centerId={centerId}
          centerCoordinates={resolvedCenterCoordinates}
          cameraAzimuthDeg={cameraState.az}
          cameraElevationDeg={cameraState.el}
          cameraDistance={cameraState.dist}
          journeyLegs={activeJourney?.chordLegs}
          activeJourneyMethod={
            activeJourney?.selectedOption?.id ??
            activeJourney?.options[0]?.id
          }
          onInspect={handleSelectSystem}
          onSelect={handleSelectSystem}
          onFocusChange={handleFocusChange}
          onTouchPointerMissed={handleSpatialTouchPointerMissed}
        />
      }
      breadcrumbs={
        isDiscover ? (
          <Breadcrumbs
            items={buildDiscoverBreadcrumbs(
              activeLayerCard,
              normalizeRoutePathname(pathname) !== '/discover',
            )}
          />
        ) : (
          GALAXY_BREADCRUMBS_NODE
        )
      }
      minimapOrientation={minimapOrientation}
      search={
        isDiscover ? undefined : (
          <Search.Root
            limitPerCategory={3}
            initialCorpus={initialCorpus}
            locationPathname={pathname}
            locationSearch={search}
          >
            <Search.Panel scope="galaxy" />
            <Search.Results
              searchViewPath="/search"
              renderItem={renderGalaxySearchResultItem}
            />
          </Search.Root>
        )
      }
      layerCard={isDiscover && activeLayerCard ? <LayerCard card={activeLayerCard} /> : undefined}
      detailsPanel={
        focusedDetails ? (
          <DetailsPanel
            details={focusedDetails}
            schematic={orbitalSchematic}
            preview={focusedPreview}
          />
        ) : undefined
      }
      directionsPanel={
        activeJourney && routeStops && routeStops.length >= 2 ? (
          <DirectionsPanel journey={activeJourney} />
        ) : undefined
      }
      preview={activeJourney ? <PreviewPanel preview={focusedPreview} /> : null}
      minimap={<Minimap orientation={minimapOrientation} />}
      hasActiveBodies={hasActiveBodiesSummary(galaxyBodies)}
      bodies={
        <BodiesPanel
          elements={galaxyBodies}
          onHoverEntity={handleHoverEntity}
        />
      }
    />
  );
};
