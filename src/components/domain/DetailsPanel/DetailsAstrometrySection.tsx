import { Fragment } from 'react';
import { PC_PER_KPC } from '../../../config/galacticConstants';
import { NEIGHBOURHOOD_HORIZON_CEILING_PC } from '../../../config/galaxyPoseConstants';
import { buildMetricGuideHref } from '../../../content/guide';
import type { FocusedEntityKind } from '../../../services/details/detailsEntityTypes';
import { buildTagNeighbourhoodHref } from '../../../services/search/searchUrls';
import { Badge, Block, CollapsibleSection, Datum, Stack, Unit } from '../../interface';

const ROUND_3_SCALE = 1000;

function round3(value: number): number {
  return Math.round(value * ROUND_3_SCALE) / ROUND_3_SCALE;
}

export interface DetailsAstrometrySectionProps {
  readonly entityId: string;
  readonly systemId: string;
  readonly sectorId: string;
  readonly coordinatesPc: readonly [number, number, number] | readonly number[];
  readonly tags?: readonly string[];
  readonly focusedKind?: FocusedEntityKind;
}

export const DetailsAstrometrySection = ({
  entityId,
  systemId,
  sectorId,
  coordinatesPc,
  tags = [],
  focusedKind,
}: DetailsAstrometrySectionProps) => {
  const isStructure = focusedKind === 'structure';
  const distancePc = Math.hypot(
    coordinatesPc[0] ?? 0,
    coordinatesPc[1] ?? 0,
    coordinatesPc[2] ?? 0,
  );
  const useKpc = isStructure && distancePc >= NEIGHBOURHOOD_HORIZON_CEILING_PC;
  const coordLabel = useKpc ? 'Coordinates (Galactic kpc)' : 'Coordinates (Galactic pc)';
  const coordUnit = useKpc ? 'kpc' : 'pc';
  const formattedCoords = useKpc
    ? coordinatesPc.map((c) => round3(c / PC_PER_KPC)).join(', ')
    : `${coordinatesPc[0]}, ${coordinatesPc[1]}, ${coordinatesPc[2]}`;

  return (
    <CollapsibleSection
      title="Astrometry"
      headingId="details-astrometry-heading"
      data-testid="details-astrometry-section"
    >
      <Block padding="tight">
        <Stack gap="fib-1" data-testid="details-astrometry-list">
          {!isStructure ? (
            <Datum
              label="System ID"
              valueTestId="details-astrometry-system-id"
              value={systemId}
            />
          ) : null}
          {!isStructure ? (
            <Datum
              label="Sector"
              valueTestId="details-astrometry-sector"
              value={sectorId}
            />
          ) : null}
          <Datum
            label={coordLabel}
            valueTestId="details-astrometry-coords"
            value={formattedCoords}
            unit={
              <Unit>
                <a
                  href={buildMetricGuideHref('galactic-coordinates', entityId)}
                  data-testid="details-metric-unit-link"
                >
                  {coordUnit}
                </a>
              </Unit>
            }
          />
          {tags.length > 0 ? (
            <Datum
              label="Tags"
              valueTestId="details-astrometry-tags"
              value={
                <>
                  {tags.map((tag, index) => (
                    <Fragment key={tag}>
                      {index > 0 ? ' ' : null}
                      <Badge
                        status={
                          tag === 'HabitableCandidate' ? 'nominal' : 'neutral'
                        }
                      >
                        <a
                          href={buildTagNeighbourhoodHref(tag)}
                          data-testid="details-astrometry-tag-link"
                        >
                          {tag}
                        </a>
                      </Badge>
                    </Fragment>
                  ))}
                </>
              }
            />
          ) : null}
        </Stack>
      </Block>
    </CollapsibleSection>
  );
};
