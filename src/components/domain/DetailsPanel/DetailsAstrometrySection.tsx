import { Fragment } from 'react';
import { buildMetricGuideHref } from '../../../content/guide';
import { buildTagNeighbourhoodHref } from '../../../services/search/searchUrls';
import { Badge, Block, CollapsibleSection, Datum, Stack, Unit } from '../../interface';

export interface DetailsAstrometrySectionProps {
  readonly entityId: string;
  readonly systemId: string;
  readonly sectorId: string;
  readonly coordinatesPc: readonly [number, number, number] | readonly number[];
  readonly tags?: readonly string[];
}

export const DetailsAstrometrySection = ({
  entityId,
  systemId,
  sectorId,
  coordinatesPc,
  tags = [],
}: DetailsAstrometrySectionProps) => {
  return (
    <CollapsibleSection
      title="Astrometry"
      headingId="details-astrometry-heading"
      data-testid="details-astrometry-section"
    >
      <Block padding="tight">
        <Stack gap="fib-1" data-testid="details-astrometry-list">
          <Datum
            label="System ID"
            valueTestId="details-astrometry-system-id"
            value={systemId}
          />
          <Datum
            label="Sector"
            valueTestId="details-astrometry-sector"
            value={sectorId}
          />
          <Datum
            label="Coordinates (Galactic pc)"
            valueTestId="details-astrometry-coords"
            value={`${coordinatesPc[0]}, ${coordinatesPc[1]}, ${coordinatesPc[2]}`}
            unit={
              <Unit>
                <a
                  href={buildMetricGuideHref('galactic-coordinates', entityId)}
                  data-testid="details-metric-unit-link"
                >
                  pc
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
