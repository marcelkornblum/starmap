import type {
  FocusedMinorBodyTelemetry,
  FocusedStructureTelemetry,
  StructuredDistanceQuantity,
} from '../../../services/details/detailsTelemetryTypes';
import { buildMetricGuideHref } from '../../../content/guide';
import {
  Badge,
  Block,
  CelestialBadge,
  Cluster,
  CollapsibleSection,
  Datum,
  Stack,
  Unit,
} from '../../interface';

export interface DetailsMinorBodyTelemetrySectionProps {
  readonly minorBodyTelemetry?: FocusedMinorBodyTelemetry | null;
}

export const DetailsMinorBodyTelemetrySection = ({
  minorBodyTelemetry,
}: DetailsMinorBodyTelemetrySectionProps) => {
  if (!minorBodyTelemetry) {
    return null;
  }

  return (
    <CollapsibleSection
      title="Body Telemetry"
      headingId="details-minor-body-telemetry-heading"
      data-testid="details-minor-body-telemetry-section"
    >
      <Block padding="tight">
        <Stack gap="fib-1" data-testid="details-minor-body-telemetry-list">
          <Datum
            label="Classification"
            valueTestId="details-minor-body-telemetry-class"
            value={
              <CelestialBadge
                type={minorBodyTelemetry.classification}
                showLabel
              />
            }
          />
          {minorBodyTelemetry.parentBodyName ? (
            <Datum
              label="Host System"
              valueTestId="details-minor-body-telemetry-parent"
              value={minorBodyTelemetry.parentBodyName}
            />
          ) : null}
        </Stack>
      </Block>
    </CollapsibleSection>
  );
};

export interface DetailsStructureTelemetryRowsProps {
  readonly structureTelemetry: FocusedStructureTelemetry;
  readonly entityId: string;
  readonly compact?: boolean;
  readonly testId?: string;
}

function resolveStructureRadius(
  structureTelemetry: FocusedStructureTelemetry,
): StructuredDistanceQuantity | undefined {
  if (structureTelemetry.radius) {
    return structureTelemetry.radius;
  }
  if (structureTelemetry.radiusPc !== undefined) {
    return { value: structureTelemetry.radiusPc, unit: 'pc' };
  }
  return undefined;
}

/**
 * Renders structured telemetry Datum rows for a galactic structure in compact (Partial) or full (Full) mode.
 */
export const DetailsStructureTelemetryRows = ({
  structureTelemetry,
  entityId,
  compact = false,
  testId = 'details-structure-telemetry-list',
}: DetailsStructureTelemetryRowsProps) => {
  const resolvedRadius = resolveStructureRadius(structureTelemetry);
  const typeLabel = structureTelemetry.structureTypeLabel ?? structureTelemetry.structureType;
  const { distance, distanceUncertainty, dimensions } = structureTelemetry;
  const distanceValue = distance
    ? distanceUncertainty && distanceUncertainty.unit === distance.unit
      ? `${distance.value} ± ${distanceUncertainty.value}`
      : distance.value
    : undefined;
  const metricHref = buildMetricGuideHref('galactic-coordinates', entityId);

  const testIdFor = (suffix: string) =>
    compact ? undefined : `details-structure-telemetry-${suffix}`;

  return (
    <Stack gap="fib-1" data-testid={testId}>
      <Datum
        label="Structure Type"
        valueTestId={testIdFor('type')}
        value={
          <Cluster gap="tight" align="center">
            <CelestialBadge type={structureTelemetry.symbolType} />
            <Badge status="info">{typeLabel}</Badge>
          </Cluster>
        }
      />
      {structureTelemetry.confidence ? (
        <Datum
          label={compact ? 'Confidence' : 'Observational Confidence'}
          valueTestId={testIdFor('confidence')}
          confidence={structureTelemetry.confidence}
          value={
            <Badge confidence={structureTelemetry.confidence}>
              {structureTelemetry.confidence}
            </Badge>
          }
        />
      ) : null}
      {!compact && structureTelemetry.sourceCitation ? (
        <Datum
          label="Source Survey"
          valueTestId={testIdFor('source')}
          value={structureTelemetry.sourceCitation}
        />
      ) : null}
      {distance && distanceValue !== undefined ? (
        <Datum
          label={compact ? 'Distance' : 'Heliocentric Distance'}
          valueTestId={testIdFor('distance')}
          value={distanceValue}
          unit={
            <Unit>
              <a href={metricHref} data-testid="details-metric-unit-link">
                {distance.unit}
              </a>
            </Unit>
          }
        />
      ) : null}
      {dimensions ? (
        <Datum
          label="Dimensions"
          valueTestId={testIdFor('dimensions')}
          value={dimensions.value}
          unit={
            <Unit>
              <a href={metricHref} data-testid="details-metric-unit-link">
                {dimensions.unit}
              </a>
            </Unit>
          }
        />
      ) : null}
      {resolvedRadius && (!compact || !dimensions) ? (
        <Datum
          label="Radius"
          valueTestId={testIdFor('radius')}
          value={resolvedRadius.value}
          unit={
            <Unit>
              <a href={metricHref} data-testid="details-metric-unit-link">
                {resolvedRadius.unit}
              </a>
            </Unit>
          }
        />
      ) : null}
      {compact && structureTelemetry.sourceCitation ? (
        <Datum
          label="Source Survey"
          valueTestId={testIdFor('source')}
          value={structureTelemetry.sourceCitation}
        />
      ) : null}
      {!compact && structureTelemetry.vlsr ? (
        <Datum
          label="Radial Velocity (VLSR)"
          valueTestId="details-structure-telemetry-vlsr"
          value={structureTelemetry.vlsr.value}
          unit={<Unit>{structureTelemetry.vlsr.unit}</Unit>}
        />
      ) : null}
      {!compact && structureTelemetry.mass ? (
        <Datum
          label="Mass"
          valueTestId="details-structure-telemetry-mass"
          value={structureTelemetry.mass.value}
          unit={
            <Unit>
              <a
                href={buildMetricGuideHref('stellar-mass', entityId)}
                data-testid="details-metric-unit-link"
              >
                {structureTelemetry.mass.unit}
              </a>
            </Unit>
          }
        />
      ) : null}
      {!compact && structureTelemetry.age ? (
        <Datum
          label="Age"
          valueTestId="details-structure-telemetry-age"
          value={structureTelemetry.age.value}
          unit={<Unit>{structureTelemetry.age.unit}</Unit>}
        />
      ) : null}
      {!compact && structureTelemetry.memberCount !== undefined ? (
        <Datum
          label="Member Stars"
          valueTestId="details-structure-telemetry-members"
          value={structureTelemetry.memberCount}
        />
      ) : null}
      {!compact && structureTelemetry.designations && structureTelemetry.designations.length > 0 ? (
        <Datum
          label="Designations"
          valueTestId="details-structure-telemetry-designations"
          value={structureTelemetry.designations.join(', ')}
        />
      ) : null}
    </Stack>
  );
};

export interface DetailsStructureTelemetrySectionProps {
  readonly structureTelemetry?: FocusedStructureTelemetry | null;
  readonly entityId: string;
}

export const DetailsStructureTelemetrySection = ({
  structureTelemetry,
  entityId,
}: DetailsStructureTelemetrySectionProps) => {
  if (!structureTelemetry) {
    return null;
  }

  return (
    <CollapsibleSection
      title="Structure Telemetry"
      headingId="details-structure-telemetry-heading"
      data-testid="details-structure-telemetry-section"
    >
      <Block padding="tight">
        <DetailsStructureTelemetryRows
          structureTelemetry={structureTelemetry}
          entityId={entityId}
        />
      </Block>
    </CollapsibleSection>
  );
};
