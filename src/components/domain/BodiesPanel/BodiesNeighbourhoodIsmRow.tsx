import React from 'react';
import type { NeighbourhoodBodyIsmItem } from '../../../services/details/detailsHierarchyTypes';
import {
  Badge,
  Block,
  CelestialTitle,
  Cluster,
  Quantity,
  Stack,
} from '../../interface';
import styles from './BodiesNeighbourhoodIsmRow.module.css';

export interface BodiesNeighbourhoodIsmRowProps {
  readonly structure: NeighbourhoodBodyIsmItem;
  readonly isItemFocused: boolean;
  readonly isItemSelected: boolean;
  readonly isItemHovered: boolean;
  readonly onHoverEntity?: (entityId: string | null) => void;
}

const areBodiesNeighbourhoodIsmRowsEqual = (
  prev: BodiesNeighbourhoodIsmRowProps,
  next: BodiesNeighbourhoodIsmRowProps,
): boolean =>
  prev.isItemFocused === next.isItemFocused &&
  prev.isItemSelected === next.isItemSelected &&
  prev.isItemHovered === next.isItemHovered &&
  prev.onHoverEntity === next.onHoverEntity &&
  prev.structure.id === next.structure.id &&
  prev.structure.slug === next.structure.slug &&
  prev.structure.name === next.structure.name &&
  prev.structure.kind === next.structure.kind &&
  prev.structure.confidence === next.structure.confidence &&
  prev.structure.href === next.structure.href &&
  prev.structure.isFocused === next.structure.isFocused &&
  prev.structure.isSelected === next.structure.isSelected &&
  prev.structure.distanceFromFocus.value === next.structure.distanceFromFocus.value &&
  prev.structure.distanceFromFocus.unit === next.structure.distanceFromFocus.unit &&
  prev.structure.extent.value === next.structure.extent.value &&
  prev.structure.extent.unit === next.structure.extent.unit;

/**
 * Renders a single overlapping interstellar medium cloud or cavity row
 * inside `<BodiesPanel scope="neighbourhood" />`.
 */
export const BodiesNeighbourhoodIsmRow = React.memo(({
  structure,
  isItemFocused,
  isItemSelected,
  isItemHovered,
  onHoverEntity,
}: BodiesNeighbourhoodIsmRowProps) => (
  <Block
    as="li"
    interactive
    selected={isItemFocused || isItemSelected}
    padding="tight"
    data-testid="bodies-neighbourhood-ism-item"
    data-ism-id={structure.id}
    data-ism-kind={structure.kind}
    data-focused={isItemFocused ? 'true' : undefined}
    data-hovered={isItemHovered ? 'true' : undefined}
    onMouseEnter={() => onHoverEntity?.(structure.id)}
    onMouseLeave={() => onHoverEntity?.(null)}
    onFocus={() => onHoverEntity?.(structure.id)}
    onBlur={() => onHoverEntity?.(null)}
  >
    <Stack gap="fib-1">
      <Cluster justify="between" align="center" gap="tight">
        <CelestialTitle
          type="ism"
          title={structure.name}
          href={structure.href}
          showTooltip={false}
          stretchLink={Boolean(structure.href)}
          titleTestId="bodies-neighbourhood-ism-link"
          symbolTestId="bodies-neighbourhood-ism-reticle"
        />
        <span
          className={styles.distanceCell}
          data-focused={isItemFocused ? 'true' : undefined}
        >
          {isItemFocused && structure.distanceFromFocus.value === 0 ? (
            <Cluster
              gap="tight"
              align="center"
              justify="end"
              data-testid="bodies-focused-origin-badge"
            >
              <Badge status="info">Focused</Badge>
              <Quantity
                data-testid="bodies-neighbourhood-ism-distance"
                value={structure.distanceFromFocus.value}
                unit={structure.distanceFromFocus.unit}
              />
            </Cluster>
          ) : (
            <Quantity
              data-testid="bodies-neighbourhood-ism-distance"
              value={structure.distanceFromFocus.value}
              unit={structure.distanceFromFocus.unit}
            />
          )}
        </span>
      </Cluster>
      <Cluster gap="tight" align="center">
        <Badge
          confidence={structure.confidence}
          data-testid="bodies-neighbourhood-ism-confidence"
        />
        <span
          className={styles.kindMeta}
          data-testid="bodies-neighbourhood-ism-kind"
        >
          {structure.kind === 'bubble' ? 'Cavity' : 'Cloud'}
        </span>
        <span className={styles.extentMeta}>
          <Quantity
            data-testid="bodies-neighbourhood-ism-extent"
            value={structure.extent.value}
            unit={structure.extent.unit}
          />
        </span>
      </Cluster>
    </Stack>
  </Block>
), areBodiesNeighbourhoodIsmRowsEqual);

BodiesNeighbourhoodIsmRow.displayName = 'BodiesNeighbourhoodIsmRow';
