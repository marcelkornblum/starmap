import type {
  GalaxyRegionKind,
  GalaxyRegionRecord,
} from '../../types/galaxyField';
import type { CelestialClassification } from '../../types/spatial';
import { buildCenterEntityHref } from './detailsCamera';
import type {
  FocusedGalaxyRegionEntityDetails,
  FocusedGalaxyRegionTelemetry,
} from './detailsEntityTypes';
import { computeGalaxyRegionSpanKpc } from './galaxyBodiesExtractor';

const GALAXY_REGION_RETICLE_MAP: Readonly<Record<GalaxyRegionKind, CelestialClassification>> = {
  origin: 'star',
  landmark: 'black-hole',
  bar: 'barycentre',
  arm: 'stellar-cluster',
  cloud: 'nebula',
  bubble: 'ism',
};

const DIVE_ACTION_LABEL = 'Zoom to Neighbourhood';

function roundKpc(value: number, decimals: 2 | 3): number {
  if (!Number.isFinite(value)) return 0;
  const factor = decimals === 3 ? 1000 : 100;
  const rounded = Math.round(value * factor) / factor;
  return rounded === 0 ? 0 : rounded;
}

/**
 * Builds a complete `FocusedGalaxyRegionEntityDetails` dossier for `<DetailsPanel />`
 * from a galactic macro-region record.
 */
export function buildFocusedGalaxyRegionDetails(
  region: GalaxyRegionRecord,
  currentSearch?: string,
): FocusedGalaxyRegionEntityDetails {
  const reticleType = GALAXY_REGION_RETICLE_MAP[region.kind];
  const centerHref = buildCenterEntityHref('galaxy', undefined, region.slug, currentSearch);
  const spanKpc = computeGalaxyRegionSpanKpc(region.hulls);
  const span = spanKpc !== undefined ? { value: spanKpc, unit: 'kpc' as const } : undefined;
  const hullCount = region.hulls?.length ?? 0;
  const diveTargetRoute = region.diveTargetRoute;
  const diveActionLabel = diveTargetRoute ? DIVE_ACTION_LABEL : undefined;

  const galaxyRegionTelemetry: FocusedGalaxyRegionTelemetry = {
    regionKind: region.kind,
    confidence: region.confidence,
    regime: region.regime,
    provenance: region.provenance,
    summary: region.summary,
    galactocentricRadius: {
      value: roundKpc(region.galactocentricRadiusKpc, 3),
      unit: 'kpc',
    },
    heliocentricDistance: {
      value: roundKpc(region.heliocentricDistanceKpc, 3),
      unit: 'kpc',
    },
    ...(span !== undefined ? { span } : {}),
    hullCount,
    coordinatesKpc: [
      region.positionKpc[0],
      region.positionKpc[1],
      region.positionKpc[2],
    ],
    ...(diveTargetRoute !== undefined ? { diveTargetRoute } : {}),
    ...(diveActionLabel !== undefined ? { diveActionLabel } : {}),
  };

  return {
    id: region.id,
    systemId: region.id,
    name: region.name,
    systemName: region.name,
    focusedKind: 'galaxy-region',
    reticleType,
    starCount: 0,
    planetCount: 0,
    planetCompositionBreakdown: [],
    planetCompositionSummary: '',
    hasHabitableCandidate: false,
    hazardCount: 0,
    hazards: [],
    hazardSummaryLabel: '0 hazards',
    systemSummary: region.summary,
    systemSummarySegments: region.summary ? [{ kind: 'text', text: region.summary }] : [],
    coordinatesPc: [0, 0, 0],
    sectorId: '',
    tags: [],
    systemDetailsHref: diveTargetRoute,
    directionsHref: centerHref ?? `/galaxy?focus=${encodeURIComponent(region.slug)}`,
    centerHref,
    stars: [],
    planets: [],
    canonAnnotations: [],
    galaxyRegionTelemetry,
  };
}
