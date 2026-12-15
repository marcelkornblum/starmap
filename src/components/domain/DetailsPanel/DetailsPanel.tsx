import { memo, useCallback } from 'react';
import type { FocusedEntityDetails } from '../../../services/details/detailsEntityTypes';
import type { FocusedPreviewSummary } from '../../../services/details/detailsNavigationTypes';
import type { OrbitalSchematicSummary } from '../../../services/details/detailsHierarchyTypes';
import { DetentSheet, type DetentLevel } from '../../interface/surfaces/DetentSheet';
import { useUIStore } from '../../../stores/useUIStore';
import { DetailsActionControls } from './DetailsActionControls';
import { DetailsHazardsSection } from './DetailsCanonSection';
import { DetailsIdentityHeader } from './DetailsIdentityHeader';
import { DetailsQuickTelemetrySection } from './DetailsQuickTelemetrySection';
import { DetailsTelemetrySections } from './DetailsTelemetrySections';
import { PreviewPanel } from '../PreviewPanel';
import { DetailsDeferredPartialLower } from './DetailsDeferredSections';

export interface DetailsPanelProps {
  readonly details: FocusedEntityDetails | null;
  readonly activeDetent?: DetentLevel;
  readonly schematic?: OrbitalSchematicSummary | null;
  readonly preview?: FocusedPreviewSummary | null;
  readonly isOpen?: boolean;
  readonly onDetentChange?: (detent: DetentLevel) => void;
}

/**
 * Domain Component (`<DetailsPanel>`): accepts a single `FocusedEntityDetails | null`
 * domain property (`details`), returns `null` when nothing is focused, and decomposes
 * the focused entity's data into the 3 detent areas (`Peek`, `Partial`, `Full`).
 */
export const DetailsPanel = memo(function DetailsPanel({
  details,
  activeDetent: propActiveDetent,
  schematic,
  preview,
  isOpen,
  onDetentChange,
}: DetailsPanelProps) {
  const subscribedDetent = useUIStore((s) => s.detailsDetent);
  const setDetailsDetent = useUIStore((s) => s.setDetailsDetent);
  const storeDetent =
    typeof window === 'undefined'
      ? useUIStore.getState().detailsDetent
      : subscribedDetent;

  const handleDetentChange = useCallback(
    (nextDetent: DetentLevel) => {
      setDetailsDetent(nextDetent);
      onDetentChange?.(nextDetent);
    },
    [setDetailsDetent, onDetentChange]
  );

  const effectiveIsOpen = isOpen !== undefined ? isOpen : storeDetent !== 'collapsed';
  if (!effectiveIsOpen || !details) {
    return null;
  }

  const effectiveDetent: DetentLevel =
    propActiveDetent ?? (storeDetent === 'collapsed' ? 'peek' : storeDetent);

  const {
    id,
    systemId,
    name,
    systemName,
    focusedKind,
    spectralType,
    reticleType,
    starCount,
    stars,
    planets,
    orbitingBodies,
    planetTelemetry,
    systemSummarySegments,
    canonAnnotations = [],
  } = details;

  const isSystemFocus = focusedKind === 'system';
  const isGalaxyRegion = focusedKind === 'galaxy-region';

  const peekContent = (
    <DetailsIdentityHeader
      name={name}
      systemName={systemName}
      reticleType={reticleType}
      focusedKind={focusedKind}
      spectralType={spectralType}
      starCount={starCount}
      isHabitableCandidate={planetTelemetry?.isHabitableCandidate}
      systemSummarySegments={systemSummarySegments}
      galaxyConfidence={
        details.focusedKind === 'galaxy-region'
          ? details.galaxyRegionTelemetry.confidence
          : undefined
      }
      galaxySummary={
        details.focusedKind === 'galaxy-region'
          ? details.galaxyRegionTelemetry.summary
          : undefined
      }
      preview={preview ? <PreviewPanel preview={preview} headingAs="h4" /> : undefined}
    />
  );

  const peekActions = (
    <DetailsActionControls
      id={id}
      directionsHref={details.directionsHref}
      centerHref={details.centerHref}
      systemDetailsHref={
        details.focusedKind === 'galaxy-region'
          ? details.galaxyRegionTelemetry.diveTargetRoute
          : details.systemDetailsHref
      }
      zoomToLabel={
        details.focusedKind === 'galaxy-region'
          ? details.galaxyRegionTelemetry.diveActionLabel
          : undefined
      }
      coordinatesPc={
        details.focusedKind === 'galaxy-region'
          ? details.galaxyRegionTelemetry.coordinatesKpc
          : details.coordinatesPc
      }
    />
  );

  const partialContent = isGalaxyRegion ? undefined : (
    <>
      <DetailsDeferredPartialLower
        canonAnnotations={canonAnnotations}
        focusedKind={focusedKind}
        isSystemFocus={isSystemFocus}
        schematic={schematic}
        orbitingBodies={orbitingBodies}
        stars={stars}
        planets={planets}
        disks={details.disks}
        systemNameOrId={systemName || systemId}
      />
      <DetailsHazardsSection hazards={details.hazards} />
      <DetailsQuickTelemetrySection details={details} />
    </>
  );

  const fullContent = <DetailsTelemetrySections details={details} />;

  return (
    <DetentSheet
      testIdPrefix="details"
      heading="Details"
      headingId="details-panel-heading"
      activeDetent={effectiveDetent}
      onDetentChange={handleDetentChange}
      data-entity-id={id}
      data-system-id={isGalaxyRegion ? undefined : systemId}
      data-focused-kind={focusedKind}
      peek={peekContent}
      peekActions={peekActions}
      partial={partialContent}
      full={fullContent}
    />
  );
});

DetailsPanel.displayName = 'DetailsPanel';
