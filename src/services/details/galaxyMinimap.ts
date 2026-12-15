import { MACRO_GALAXY_FRAME } from '../../config/referenceFrames';
import type { GalaxyRegionsCatalog } from '../../types/galaxyField';
import type {
  MinimapMarkerItem,
  MinimapOrientationSummary,
} from './detailsNavigationTypes';

const DEFAULT_GALAXY_LANDING_DISTANCE_KPC = 52;
const DEFAULT_GALAXY_LANDING_AZIMUTH_DEG = 22;
const DEFAULT_GALAXY_LANDING_ELEVATION_DEG = 38;

/**
 * Builds the `MinimapOrientationSummary` for the `/galaxy` route from the loaded
 * galaxy regions catalogue, falling back to `MACRO_GALAXY_FRAME` defaults while loading.
 */
export function buildGalaxyMinimapOrientation(
  catalog: GalaxyRegionsCatalog | null,
): MinimapOrientationSummary {
  const landingPreset = catalog?.presets.landing;
  const originRegion = catalog?.regions.find((region) => region.kind === 'origin') ?? null;

  const markers: MinimapMarkerItem[] = catalog
    ? catalog.regions
        .filter((region) => region.kind === 'origin' || region.kind === 'landmark')
        .map((region) => ({
          id: region.id,
          name: region.name,
          kind: region.kind,
          role: region.kind === 'origin' ? 'origin' : 'anchor',
          href: `/galaxy?focus=${encodeURIComponent(region.slug)}`,
          coordinatesPc: region.positionKpc,
          distanceFromOriginPc: region.heliocentricDistanceKpc,
        }))
    : [];

  return {
    scope: 'galaxy',
    anchorId: MACRO_GALAXY_FRAME.id,
    anchorName: MACRO_GALAXY_FRAME.name,
    systemId: originRegion?.id ?? catalog?.frameMeta.originId ?? MACRO_GALAXY_FRAME.id,
    systemName: originRegion?.name ?? MACRO_GALAXY_FRAME.name,
    coordinatesPc: landingPreset?.targetKpc ?? MACRO_GALAXY_FRAME.camera.defaultTarget,
    cameraAzimuthDeg: landingPreset?.azimuthDeg ?? DEFAULT_GALAXY_LANDING_AZIMUTH_DEG,
    cameraElevationDeg: landingPreset?.elevationDeg ?? DEFAULT_GALAXY_LANDING_ELEVATION_DEG,
    cameraDistance: landingPreset?.distanceKpc ?? DEFAULT_GALAXY_LANDING_DISTANCE_KPC,
    focusedMarker: null,
    selectedMarkers: [],
    markers,
  };
}
