import React from 'react';
import type { BodiesPanelSummary } from '../../../services/details/detailsHierarchyTypes';
import {
  Badge,
  Block,
  CelestialBadge,
  CelestialTitle,
  Cluster,
  HazardBadge,
  Quantity,
  SpectralBadge,
  Stack,
  Unit,
} from '../../interface';

export type NeighbourhoodSystemItem = Extract<
  NonNullable<BodiesPanelSummary>,
  { scope: 'neighbourhood' }
>['systems'][number];

export interface BodiesNeighbourhoodSystemRowProps {
  readonly sys: NeighbourhoodSystemItem;
  readonly isItemFocused: boolean;
  readonly isItemSelected: boolean;
  readonly isItemHovered: boolean;
  readonly onHoverEntity?: (entityId: string | null) => void;
}

const areBodiesNeighbourhoodSystemRowsEqual = (
  prev: BodiesNeighbourhoodSystemRowProps,
  next: BodiesNeighbourhoodSystemRowProps,
): boolean =>
  prev.isItemFocused === next.isItemFocused &&
  prev.isItemSelected === next.isItemSelected &&
  prev.isItemHovered === next.isItemHovered &&
  prev.onHoverEntity === next.onHoverEntity &&
  prev.sys.id === next.sys.id &&
  prev.sys.name === next.sys.name &&
  prev.sys.href === next.sys.href &&
  prev.sys.tier === next.sys.tier &&
  prev.sys.reticleType === next.sys.reticleType &&
  prev.sys.spectralType === next.sys.spectralType &&
  prev.sys.starTypeGuideHref === next.sys.starTypeGuideHref &&
  prev.sys.planetCount === next.sys.planetCount &&
  prev.sys.hasHabitableCandidate === next.sys.hasHabitableCandidate &&
  prev.sys.habitableZoneGuideHref === next.sys.habitableZoneGuideHref &&
  prev.sys.hazardCount === next.sys.hazardCount &&
  prev.sys.hasCriticalHazard === next.sys.hasCriticalHazard &&
  prev.sys.hazardSummaryLabel === next.sys.hazardSummaryLabel &&
  prev.sys.distanceFromFocusPc === next.sys.distanceFromFocusPc &&
  prev.sys.distanceFromFocusLy === next.sys.distanceFromFocusLy &&
  prev.sys.distanceGuideHref === next.sys.distanceGuideHref;

export const BodiesNeighbourhoodSystemRow = React.memo(function BodiesNeighbourhoodSystemRow({
  sys,
  isItemFocused,
  isItemSelected,
  isItemHovered,
  onHoverEntity,
}: BodiesNeighbourhoodSystemRowProps) {
  return (
    <Block
      as="li"
      interactive
      selected={isItemSelected}
      padding="tight"
      data-testid="bodies-neighbourhood-system-item"
      data-system-id={sys.id}
      data-tier={sys.tier}
      data-focused={isItemFocused ? 'true' : undefined}
      data-hovered={isItemHovered ? 'true' : undefined}
      onMouseEnter={() => onHoverEntity?.(sys.id)}
      onMouseLeave={() => onHoverEntity?.(null)}
      onFocus={() => onHoverEntity?.(sys.id)}
      onBlur={() => onHoverEntity?.(null)}
    >
      <Stack gap="fib-1">
        <Cluster justify="between" align="center" gap="tight">
          <CelestialTitle
            type={sys.reticleType}
            title={sys.name}
            href={sys.href}
            showTooltip={false}
            stretchLink={Boolean(sys.href)}
            titleTestId="bodies-neighbourhood-system-link"
            symbolTestId="bodies-neighbourhood-system-reticle"
          />
          {sys.distanceFromFocusPc !== undefined ? (
            sys.tier === 'focused' && sys.distanceFromFocusPc === 0 ? (
              <Cluster gap="tight" align="center" justify="end" data-testid="bodies-focused-origin-badge">
                <Badge status="info">Focused</Badge>
                <Quantity value={0} unit="pc" />
              </Cluster>
            ) : (
              <Cluster gap="tight" align="center" justify="end" data-testid="bodies-system-distance">
                <Quantity
                  value={sys.distanceFromFocusPc}
                  unit={
                    <Unit>
                      {sys.distanceGuideHref ? (
                        <a href={sys.distanceGuideHref} data-testid="bodies-distance-unit-link">
                          pc
                        </a>
                      ) : (
                        'pc'
                      )}
                    </Unit>
                  }
                />
                <Quantity value={sys.distanceFromFocusLy} unit="ly" />
              </Cluster>
            )
          ) : null}
        </Cluster>
        <Cluster gap="tight" align="center">
          {sys.spectralType && sys.starTypeGuideHref ? (
            <SpectralBadge
              spectralType={sys.spectralType}
              href={sys.starTypeGuideHref}
              data-testid="bodies-neighbourhood-system-spectral-link"
            />
          ) : null}
          <Quantity
            data-testid="bodies-neighbourhood-system-planets"
            value={sys.planetCount}
            unit={sys.planetCount === 1 ? 'planet' : 'planets'}
          />
          {sys.hasHabitableCandidate && sys.habitableZoneGuideHref ? (
            <CelestialBadge
              type="habitable-zone"
              href={sys.habitableZoneGuideHref}
              data-testid="bodies-neighbourhood-system-hz-link"
            />
          ) : null}
          {sys.hazardCount > 0 ? (
            <HazardBadge
              label={sys.hazardSummaryLabel ?? ''}
              severity={sys.hasCriticalHazard ? 'critical' : 'caution'}
              data-testid="bodies-neighbourhood-system-hazard"
            />
          ) : null}
        </Cluster>
      </Stack>
    </Block>
  );
}, areBodiesNeighbourhoodSystemRowsEqual);
