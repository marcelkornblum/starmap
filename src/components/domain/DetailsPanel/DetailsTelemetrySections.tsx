import { memo } from 'react';
import type { FocusedEntityDetails } from '../../../services/details/detailsEntityTypes';
import { DetailsAstrometrySection } from './DetailsAstrometrySection';
import { DetailsDiskTelemetrySection } from './DetailsDiskTelemetrySection';
import { DetailsGalaxyRegionSection } from './DetailsGalaxyRegionSection';
import {
  DetailsMinorBodyTelemetrySection,
  DetailsStructureTelemetrySection,
} from './DetailsOtherTelemetrySections';
import { DetailsPlanetTelemetrySection } from './DetailsPlanetTelemetrySection';
import { DetailsStarTelemetrySection } from './DetailsStarTelemetrySection';

export {
  DetailsAstrometrySection,
  DetailsDiskTelemetrySection,
  DetailsGalaxyRegionSection,
  DetailsMinorBodyTelemetrySection,
  DetailsPlanetTelemetrySection,
  DetailsStarTelemetrySection,
  DetailsStructureTelemetrySection,
};

export interface DetailsTelemetrySectionsProps {
  readonly details: FocusedEntityDetails;
}

export const DetailsTelemetrySections = memo(function DetailsTelemetrySections({
  details,
}: DetailsTelemetrySectionsProps) {
  if (details.focusedKind === 'galaxy-region') {
    return (
      <DetailsGalaxyRegionSection telemetry={details.galaxyRegionTelemetry} />
    );
  }

  const {
    id,
    systemId,
    sectorId,
    coordinatesPc,
    tags,
    starTelemetry,
    planetTelemetry,
    diskTelemetry,
    minorBodyTelemetry,
    structureTelemetry,
  } = details;

  return (
    <>
      <DetailsStarTelemetrySection
        starTelemetry={starTelemetry}
        entityId={id}
      />
      <DetailsPlanetTelemetrySection
        planetTelemetry={planetTelemetry}
        entityId={id}
      />
      <DetailsDiskTelemetrySection
        diskTelemetry={diskTelemetry}
        entityId={id}
      />
      <DetailsMinorBodyTelemetrySection
        minorBodyTelemetry={minorBodyTelemetry}
      />
      <DetailsStructureTelemetrySection
        structureTelemetry={structureTelemetry}
        entityId={id}
      />
      <DetailsAstrometrySection
        entityId={id}
        systemId={systemId}
        sectorId={sectorId}
        coordinatesPc={coordinatesPc}
        tags={tags}
      />
    </>
  );
});

DetailsTelemetrySections.displayName = 'DetailsTelemetrySections';
