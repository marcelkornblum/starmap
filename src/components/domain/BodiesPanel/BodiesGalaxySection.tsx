import React, { useCallback, useMemo } from 'react';
import {
  useOptionalSpatialEntityStoreApi,
  useSpatialEntityStore,
} from '../../canvas/entity/SpatialEntityContext';
import type { GalaxyBodiesSummary } from '../../../services/details/detailsHierarchyTypes';
import { Block, Heading, Stack } from '../../interface';
import { BodiesGalaxyRegionRow } from './BodiesGalaxyRegionRow';
import styles from './BodiesPanel.module.css';

export interface BodiesGalaxySectionProps {
  readonly elements: GalaxyBodiesSummary;
  readonly hoveredEntityId?: string | null;
  readonly onHoverEntity?: (entityId: string | null) => void;
}

/** Renders the `/galaxy` macro aperture list of intersecting Galactic regions and landmarks. */
export const BodiesGalaxySection = React.memo(function BodiesGalaxySection({
  elements,
  hoveredEntityId,
  onHoverEntity,
}: BodiesGalaxySectionProps) {
  const storeApi = useOptionalSpatialEntityStoreApi();
  const storeHoveredId = useSpatialEntityStore((state) => state.hoveredId);
  const activeHoveredId = hoveredEntityId !== undefined ? hoveredEntityId : storeHoveredId;
  const handleHoverEntity = useCallback(
    (id: string | null) => {
      storeApi?.getState().setHovered(id);
      onHoverEntity?.(id);
    },
    [storeApi, onHoverEntity],
  );

  const selectedEntityIds = elements.selectedEntityIds;
  const selectedSet = useMemo(() => new Set(selectedEntityIds ?? []), [selectedEntityIds]);
  const { centerId, apertureRadiusKpc, focusedEntityId, focusedEntityName, regions } = elements;

  return (
    <section
      aria-labelledby="bodies-panel-heading"
      data-testid="bodies-panel"
      data-scope="galaxy"
      data-center-id={centerId}
      data-aperture-radius-kpc={apertureRadiusKpc}
      className={styles.root}
    >
      <Heading as="h2" id="bodies-panel-heading" visuallyHidden>
        Galactic Regions &amp; Landmarks
      </Heading>

      {focusedEntityId && focusedEntityName ? (
        <p data-testid="bodies-distance-caption" className={styles.distanceCaption}>
          Distances from {focusedEntityName}
        </p>
      ) : null}

      <Stack as="ul" gap="fib-2" data-testid="bodies-galaxy-regions-list">
        {regions.length > 0 ? (
          regions.map((region) => (
            <BodiesGalaxyRegionRow
              key={region.id}
              region={region}
              isItemFocused={region.tier === 'focused'}
              isItemSelected={region.tier === 'selected' || selectedSet.has(region.id)}
              isItemHovered={(activeHoveredId ?? elements.hoveredEntityId) === region.id}
              onHoverEntity={handleHoverEntity}
            />
          ))
        ) : (
          <Block as="li" padding="tight" data-testid="bodies-galaxy-regions-empty">
            Pan or zoom to inspect Galactic regions
          </Block>
        )}
      </Stack>
    </section>
  );
});

BodiesGalaxySection.displayName = 'BodiesGalaxySection';
