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
  readonly onHoverEntity?: (entityId: string | null) => void;
}

const formatDistancePc = (value: number): number =>
  Number.isFinite(value) ? Math.round(value * 100) / 100 : 0;

const formatExtentPc = (diameterPc: number): number =>
  Number.isFinite(diameterPc) ? Math.round(diameterPc * 100) / 100 : 0;

const areBodiesNeighbourhoodIsmRowsEqual = (
  prev: BodiesNeighbourhoodIsmRowProps,
  next: BodiesNeighbourhoodIsmRowProps,
): boolean =>
  prev.onHoverEntity === next.onHoverEntity &&
  prev.structure.id === next.structure.id &&
  prev.structure.slug === next.structure.slug &&
  prev.structure.name === next.structure.name &&
  prev.structure.kind === next.structure.kind &&
  prev.structure.confidence === next.structure.confidence &&
  prev.structure.distancePc === next.structure.distancePc &&
  prev.structure.radiusPc === next.structure.radiusPc &&
  prev.structure.href === next.structure.href &&
  prev.structure.isFocused === next.structure.isFocused;

/**
 * Renders a single overlapping interstellar medium cloud or cavity row
 * inside `<BodiesPanel scope="neighbourhood" />`.
 */
export const BodiesNeighbourhoodIsmRow = React.memo(function BodiesNeighbourhoodIsmRow({
  structure,
  onHoverEntity,
}: BodiesNeighbourhoodIsmRowProps) {
  return (
    <Block
      as="li"
      interactive
      padding="tight"
      selected={structure.isFocused}
      data-testid={`bodies-neighbourhood-ism-row-${structure.id}`}
      data-ism-kind={structure.kind}
      data-focused={structure.isFocused ? 'true' : undefined}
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
            data-focused={structure.isFocused ? 'true' : undefined}
          >
            <Quantity
              data-testid="bodies-neighbourhood-ism-distance"
              value={formatDistancePc(structure.distancePc)}
              unit="pc"
            />
          </span>
        </Cluster>
        <Cluster gap="tight" align="center">
          <Badge
            confidence={structure.confidence}
            data-testid="bodies-neighbourhood-ism-confidence"
          />
          <Badge
            status="info"
            data-testid="bodies-neighbourhood-ism-kind"
          >
            {structure.kind === 'bubble' ? 'Cavity' : 'Cloud'}
          </Badge>
          <span className={styles.extentMeta}>
            <Quantity
              data-testid="bodies-neighbourhood-ism-extent"
              value={formatExtentPc(structure.radiusPc * 2)}
              unit="pc"
            />
          </span>
        </Cluster>
      </Stack>
    </Block>
  );
}, areBodiesNeighbourhoodIsmRowsEqual);

BodiesNeighbourhoodIsmRow.displayName = 'BodiesNeighbourhoodIsmRow';
