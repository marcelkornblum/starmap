import React, { useMemo } from 'react';
import { BodiesPanel, hasActiveBodiesSummary } from '../components/domain/BodiesPanel';
import { Breadcrumbs } from '../components/domain/Breadcrumbs';
import { CanvasLayer } from '../components/domain/CanvasLayer';
import { DetailsPanel } from '../components/domain/DetailsPanel';
import { Minimap } from '../components/domain/Minimap';
import { SpatialShell } from '../components/domain/SpatialShell';
import { handleSpatialTouchPointerMissed } from './spatialTouchMiss';
import { useGalaxyViewModel } from './useGalaxyViewModel';

export interface GalaxyViewProps {
  readonly locationPathname?: string;
  readonly locationSearch?: string;
}

const GALAXY_BREADCRUMBS = [{ label: 'Galaxy' }] as const;
const GALAXY_BREADCRUMBS_NODE = <Breadcrumbs items={GALAXY_BREADCRUMBS} />;

/**
 * Kiloparsec-scale Milky Way overview route (`/galaxy`) hosted inside the persistent SpatialShell.
 */
export const GalaxyView: React.FC<GalaxyViewProps> = ({
  locationPathname,
  locationSearch,
}) => {
  const {
    centerId,
    centerCoordinates,
    focusedDetails,
    minimapOrientation,
    galaxyBodies,
    hoveredId,
    handleHoverEntity,
    handleFocusChange,
    handleDiveToRoute,
  } = useGalaxyViewModel({
    locationPathname,
    locationSearch,
  });

  const minimapNode = useMemo(
    () => <Minimap orientation={minimapOrientation} />,
    [minimapOrientation],
  );

  return (
    <SpatialShell
      testId="galaxy-view-root"
      activeWorkspace="map"
      canvas={
        <CanvasLayer
          scope="galaxy"
          centerId={centerId}
          centerCoordinates={centerCoordinates}
          onSelect={handleFocusChange}
          onFocusChange={handleFocusChange}
          onDiveToRoute={handleDiveToRoute}
          onTouchPointerMissed={handleSpatialTouchPointerMissed}
        />
      }
      breadcrumbs={GALAXY_BREADCRUMBS_NODE}
      minimapOrientation={minimapOrientation}
      minimap={minimapNode}
      detailsPanel={
        focusedDetails ? (
          <DetailsPanel details={focusedDetails} isOpen={Boolean(focusedDetails)} />
        ) : null
      }
      hasActiveBodies={hasActiveBodiesSummary(galaxyBodies)}
      bodies={
        <BodiesPanel
          elements={galaxyBodies}
          hoveredEntityId={hoveredId}
          onHoverEntity={handleHoverEntity}
        />
      }
    />
  );
};

export default GalaxyView;
