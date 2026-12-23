import React from 'react';
import type {
  GalaxyBodyRegionItem,
  StructuredMetricQuantity,
} from '../../../../services/details/detailsHierarchyTypes';
import {
  Badge,
  Block,
  CelestialTitle,
  Cluster,
  ConfidencePip,
  Quantity,
  Stack,
  Unit,
} from '../../../interface';
import styles from './BodiesGalaxyRegionRow.module.css';

export interface BodiesGalaxyRegionRowProps {
  readonly region: GalaxyBodyRegionItem;
  readonly isItemFocused: boolean;
  readonly isItemSelected: boolean;
  readonly isItemHovered: boolean;
  readonly onHoverEntity?: (entityId: string | null) => void;
}

function areQuantitiesEqual(
  a: StructuredMetricQuantity | undefined,
  b: StructuredMetricQuantity | undefined,
): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  return a.value === b.value && a.unit === b.unit;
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
  prev.region.name === next.region.name &&
  prev.region.href === next.region.href &&
  prev.region.tier === next.region.tier &&
  prev.region.reticleType === next.region.reticleType &&
  prev.region.categoryLabel === next.region.categoryLabel &&
  prev.region.confidence === next.region.confidence &&
  prev.region.isFocusedOrigin === next.region.isFocusedOrigin &&
  areQuantitiesEqual(prev.region.distanceFromFocus, next.region.distanceFromFocus) &&
  areQuantitiesEqual(prev.region.characteristicRadius, next.region.characteristicRadius);

/** Renders a single galactic region, landmark, or Interstellar Medium row inside `<BodiesPanel scope="galaxy" />` and `<BodiesPanel scope="neighbourhood" />`. */
export const BodiesGalaxyRegionRow = React.memo(function BodiesGalaxyRegionRow({
  region,
  isItemFocused,
  isItemSelected,
  isItemHovered,
  onHoverEntity,
}: BodiesGalaxyRegionRowProps) {
  const isOrigin =
    Boolean(region.isFocusedOrigin) ||
    (region.tier === 'focused' && region.distanceFromFocus.value === 0);

  return (
    <Block
      as="li"
      interactive
      selected={isItemSelected}
      padding="tight"
      data-testid="bodies-galaxy-region-item"
      data-region-id={region.id}
      data-tier={region.tier}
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
          <span className={styles.metrics}>
            {isOrigin ? (
              <Cluster
                gap="tight"
                align="center"
                justify="end"
                data-testid="bodies-focused-origin-badge"
              >
                <Badge status="info">Focused</Badge>
                <Quantity
                  value={region.distanceFromFocus.value}
                  unit={<Unit>{region.distanceFromFocus.unit}</Unit>}
                />
              </Cluster>
            ) : (
              <Cluster
                gap="tight"
                align="center"
                justify="end"
                data-testid="bodies-galaxy-region-distance"
              >
                <Quantity
                  value={region.distanceFromFocus.value}
                  unit={<Unit>{region.distanceFromFocus.unit}</Unit>}
                />
              </Cluster>
            )}
          </span>
        </Cluster>
        <Cluster justify="between" align="center" gap="tight">
          <Cluster gap="tight" align="center">
            <Badge status="neutral">{region.categoryLabel}</Badge>
            {region.characteristicRadius ? (
              <span className={styles.metrics}>
                <Quantity
                  data-testid="bodies-galaxy-region-radius"
                  value={region.characteristicRadius.value}
                  unit={<Unit>{region.characteristicRadius.unit}</Unit>}
                />
              </span>
            ) : null}
          </Cluster>
          <span className={styles.confidenceControl}>
            <ConfidencePip confidence={region.confidence} size="sm" />
          </span>
        </Cluster>
      </Stack>
    </Block>
  );
}, areBodiesGalaxyRegionRowsEqual);

BodiesGalaxyRegionRow.displayName = 'BodiesGalaxyRegionRow';
