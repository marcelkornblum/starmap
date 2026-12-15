import { memo, type ReactNode } from 'react';
import type { CelestialClassification } from '../../../types/spatial';
import type { GalaxyConfidenceTier } from '../../../types/galaxyField';
import type { SystemSummarySegment } from '../../../services/details/detailsEntityTypes';
import { buildStarTypeGuideHref } from '../../../content/guide';
import { buildTagNeighbourhoodHref } from '../../../services/search/searchUrls';
import {
  Badge,
  Block,
  CelestialBadge,
  CelestialTitle,
  Cluster,
  DetentSheetMidStage,
  Quantity,
  SpectralBadge,
  Stack,
} from '../../interface';
import { renderSystemSummarySegments } from './systemSummarySegments';
import styles from './DetailsIdentityHeader.module.css';

export interface DetailsIdentityHeaderProps {
  readonly name: string;
  readonly systemName: string;
  readonly reticleType: CelestialClassification;
  readonly focusedKind: string;
  readonly spectralType?: string;
  readonly starCount?: number;
  readonly isHabitableCandidate?: boolean;
  readonly systemSummarySegments?: readonly SystemSummarySegment[];
  readonly galaxyConfidence?: GalaxyConfidenceTier;
  readonly galaxySummary?: string;
  readonly preview?: ReactNode;
}

export const DetailsIdentityHeader = memo(function DetailsIdentityHeader({
  name,
  systemName,
  reticleType,
  focusedKind,
  spectralType,
  starCount,
  isHabitableCandidate,
  systemSummarySegments,
  galaxyConfidence,
  galaxySummary,
  preview,
}: DetailsIdentityHeaderProps) {
  const isSystemFocus = focusedKind === 'system';
  const isGalaxyRegion = focusedKind === 'galaxy-region';
  const hasMidStage = isGalaxyRegion
    ? Boolean(galaxySummary || preview)
    : systemSummarySegments !== undefined || Boolean(preview);

  return (
    <Block padding="loose" data-testid="details-peek-header">
      <Stack gap="fib-3">
        <Cluster gap="tight" align="center" data-overview-title-row="true">
          <span className={styles.entityTitle}>
            <CelestialTitle
              type={reticleType}
              title={name}
              as="strong"
              size="md"
              titleTestId="details-peek-name"
              symbolTestId="details-reticle-type"
            />
          </span>
          {isGalaxyRegion && galaxyConfidence ? (
            <Badge
              confidence={galaxyConfidence}
              data-testid="details-galaxy-confidence"
            />
          ) : null}
          {!isGalaxyRegion && name !== systemName ? (
            <Badge status="neutral" data-testid="details-peek-system-name">
              {systemName}
            </Badge>
          ) : null}
          {!isGalaxyRegion && (isSystemFocus || focusedKind === 'star') && spectralType ? (
            <SpectralBadge
              spectralType={spectralType}
              href={buildStarTypeGuideHref(spectralType)}
              data-testid="details-spectral-badge"
            />
          ) : null}
          {!isGalaxyRegion && isSystemFocus ? (
            <Quantity
              data-testid="details-star-count"
              value={starCount}
              unit={starCount === 1 ? 'star' : 'stars'}
            />
          ) : null}
          {!isGalaxyRegion && isHabitableCandidate ? (
            <CelestialBadge
              type="habitable-zone"
              href={buildTagNeighbourhoodHref('HabitableCandidate')}
              showLabel
              data-testid="details-planet-habitable-link"
            />
          ) : null}
        </Cluster>
        {hasMidStage ? (
          <DetentSheetMidStage testId="details-overview-mid-stage">
            <Stack gap="fib-3">
              {isGalaxyRegion && galaxySummary ? (
                <p className={styles.summaryText} data-testid="details-system-summary">
                  {galaxySummary}
                </p>
              ) : !isGalaxyRegion && systemSummarySegments !== undefined ? (
                <p className={styles.summaryText} data-testid="details-system-summary">
                  {renderSystemSummarySegments(systemSummarySegments)}
                </p>
              ) : null}
              {preview}
            </Stack>
          </DetentSheetMidStage>
        ) : null}
      </Stack>
    </Block>
  );
});

DetailsIdentityHeader.displayName = 'DetailsIdentityHeader';
