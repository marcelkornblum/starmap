import React from 'react';
import type { GalaxyBodyRegionItem } from '../../../services/details/detailsHierarchyTypes';
import type { GalaxyConfidenceTier } from '../../../types/galaxyField';
import {
  Badge,
  Block,
  CelestialTitle,
  Cluster,
  Quantity,
  Stack,
} from '../../interface';
import styles from './BodiesGalaxyRegionRow.module.css';

const GALAXY_CONFIDENCE_LABELS: Readonly<Record<GalaxyConfidenceTier, string>> = {
  confirmed: 'Confirmed',
  candidate: 'Candidate',
  projected: 'Projected',
};

export interface BodiesGalaxyRegionRowProps {
  readonly region: GalaxyBodyRegionItem;
  readonly isItemFocused: boolean;
  readonly isItemSelected: boolean;
  readonly isItemHovered: boolean;
  readonly onHoverEntity?: (entityId: string | null) => void;
}

const areBodiesGalaxyRegionRowsEqual = (
  prev: BodiesGalaxyRegionRowProps,
  next: BodiesGalaxyRegionRowProps,
): boolean =>
  prev.isItemFocused === next.isItemFocused &&
  prev.isItemSelected === next.isItemSelected &&
  prev.isItemHovered === next.isItemHovered &&
  prev.onHoverEntity === next.onHoverEntity &&
  prev.region.id === next.region.id &&
  prev.region.slug === next.region.slug &&
  prev.region.name === next.region.name &&
  prev.region.kind === next.region.kind &&
  prev.region.reticleType === next.region.reticleType &&
  prev.region.confidence === next.region.confidence &&
  prev.region.regime === next.region.regime &&
  prev.region.href === next.region.href &&
  prev.region.isFocused === next.region.isFocused &&
  prev.region.isSelected === next.region.isSelected &&
  prev.region.distanceFromFocus.value === next.region.distanceFromFocus.value &&
  prev.region.distanceFromFocus.unit === next.region.distanceFromFocus.unit &&
  prev.region.heliocentricDistance.value === next.region.heliocentricDistance.value &&
  prev.region.galactocentricRadius.value === next.region.galactocentricRadius.value &&
  prev.region.span?.value === next.region.span?.value &&
  prev.region.span?.unit === next.region.span?.unit;

/**
 * Renders a single galactic macro region row inside `<BodiesPanel scope="galaxy" />`.
 */
export const BodiesGalaxyRegionRow = React.memo(function BodiesGalaxyRegionRow({
  region,
  isItemFocused,
  isItemSelected,
  isItemHovered,
  onHoverEntity,
}: BodiesGalaxyRegionRowProps) {
  return (
    <Block
      as="li"
      interactive
      selected={isItemSelected}
      padding="tight"
      data-testid="bodies-galaxy-region-item"
      data-region-id={region.id}
      data-region-kind={region.kind}
      data-focused={isItemFocused ? 'true' : undefined}
      data-hovered={isItemHovered ? 'true' : undefined}
      onMouseEnter={() => onHoverEntity?.(region.id)}
      onMouseLeave={() => onHoverEntity?.(null)}
      onFocus={() => onHoverEntity?.(region.id)}
      onBlur={() => onHoverEntity?.(null)}
    >
      <Stack gap="fib-1">
        <Cluster justify="between" align="center" gap="tight">
          <CelestialTitle
            type={region.reticleType}
            title={region.name}
            href={region.href}
            showTooltip={false}
            stretchLink={Boolean(region.href)}
            titleTestId="bodies-galaxy-region-link"
            symbolTestId="bodies-galaxy-region-reticle"
          />
          <span
            className={styles.distanceCell}
            data-focused={isItemFocused ? 'true' : undefined}
          >
            {isItemFocused && region.distanceFromFocus.value === 0 ? (
              <Cluster
                gap="tight"
                align="center"
                justify="end"
                data-testid="bodies-focused-origin-badge"
              >
                <Badge status="info">Focused</Badge>
                <Quantity
                  data-testid="bodies-galaxy-region-distance"
                  value={0}
                  unit={region.distanceFromFocus.unit}
                />
              </Cluster>
            ) : (
              <Quantity
                data-testid="bodies-galaxy-region-distance"
                value={region.distanceFromFocus.value}
                unit={region.distanceFromFocus.unit}
              />
            )}
          </span>
        </Cluster>
        <Cluster gap="tight" align="center">
          <Badge
            confidence={region.confidence}
            data-testid="bodies-galaxy-region-confidence"
          >
            {GALAXY_CONFIDENCE_LABELS[region.confidence]}
          </Badge>
          {region.span ? (
            <span className={styles.spanMeta}>
              <Quantity
                data-testid="bodies-galaxy-region-span"
                value={region.span.value}
                unit={region.span.unit}
              />
            </span>
          ) : null}
        </Cluster>
      </Stack>
    </Block>
  );
}, areBodiesGalaxyRegionRowsEqual);

BodiesGalaxyRegionRow.displayName = 'BodiesGalaxyRegionRow';
