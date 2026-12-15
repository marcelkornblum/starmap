import { memo } from 'react';
import type { FocusedGalaxyRegionTelemetry } from '../../../services/details/detailsEntityTypes';
import type { GalaxyDataRegime } from '../../../types/galaxyField';
import {
  Badge,
  Block,
  CollapsibleSection,
  Datum,
  Quantity,
  Stack,
} from '../../interface';
import styles from './DetailsGalaxyRegionSection.module.css';

const DATA_REGIME_LABELS: Readonly<Record<GalaxyDataRegime, string>> = {
  empirical: 'Empirical',
  'radio-kinematic': 'Radio-Kinematic',
  parametric: 'Parametric',
};

export interface DetailsGalaxyRegionSectionProps {
  readonly telemetry?: FocusedGalaxyRegionTelemetry | null;
}

/**
 * Renders macro-scale galactic telemetry, data regime, observational confidence,
 * and provenance for a focused galactic region inside `<DetailsPanel />`.
 */
export const DetailsGalaxyRegionSection = memo(function DetailsGalaxyRegionSection({
  telemetry,
}: DetailsGalaxyRegionSectionProps) {
  if (!telemetry) {
    return null;
  }

  return (
    <CollapsibleSection
      title="Galactic Region Telemetry"
      headingId="details-galaxy-region-heading"
      data-testid="details-galaxy-region-section"
    >
      <Block padding="tight">
        <Stack gap="fib-1" data-testid="details-galaxy-region-list">
          <Datum
            label="Heliocentric Distance"
            value={
              <Quantity
                data-testid="details-galaxy-region-heliocentric"
                value={telemetry.heliocentricDistance.value}
                unit={telemetry.heliocentricDistance.unit}
              />
            }
          />
          <Datum
            label="Galactocentric Radius"
            value={
              <Quantity
                data-testid="details-galaxy-region-galactocentric"
                value={telemetry.galactocentricRadius.value}
                unit={telemetry.galactocentricRadius.unit}
              />
            }
          />
          {telemetry.span !== undefined ? (
            <Datum
              label="Extent"
              value={
                <Quantity
                  data-testid="details-galaxy-region-span"
                  value={telemetry.span.value}
                  unit={telemetry.span.unit}
                />
              }
            />
          ) : null}
          <Datum
            label="Coordinates (Galactic kpc)"
            value={
              <Quantity
                data-testid="details-galaxy-region-coords"
                value={`${telemetry.coordinatesKpc[0]}, ${telemetry.coordinatesKpc[1]}, ${telemetry.coordinatesKpc[2]}`}
                unit="kpc"
              />
            }
          />
          <Datum
            label="Data Regime"
            valueTestId="details-galaxy-region-regime"
            value={DATA_REGIME_LABELS[telemetry.regime]}
          />
          <Datum
            label="Confidence"
            valueTestId="details-galaxy-region-confidence"
            value={<Badge confidence={telemetry.confidence} />}
          />
          <Datum
            label="Provenance"
            valueTestId="details-galaxy-region-provenance"
            value={
              <span className={styles.provenanceText}>
                {telemetry.provenance}
              </span>
            }
          />
        </Stack>
      </Block>
    </CollapsibleSection>
  );
});

DetailsGalaxyRegionSection.displayName = 'DetailsGalaxyRegionSection';
