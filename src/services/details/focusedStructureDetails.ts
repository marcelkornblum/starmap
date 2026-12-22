import { PC_PER_KPC } from '../../config/galacticConstants';
import { NEIGHBOURHOOD_HORIZON_CEILING_PC } from '../../config/galaxyPoseConstants';
import type { DataConfidence } from '../../types/astro';
import type { GalacticStructureRecord } from '../../types/astroStructures';
import type {
  FocusedEntityDetailsBase,
  FocusedStructureEntityDetails,
} from './detailsEntityTypes';
import type {
  StructuredDimensionsQuantity,
  StructuredDistanceQuantity,
  StructureSymbolType,
} from './detailsTelemetryTypes';

const MYR_PER_GYR = 1000;
const ROUND_2_SCALE = 100;

const STRUCTURE_TYPE_LABELS: Readonly<Record<string, string>> = {
  OpenCluster: 'Open Cluster',
  GlobularCluster: 'Globular Cluster',
  SupernovaRemnant: 'Supernova Remnant',
  InterstellarMedium: 'Interstellar Medium',
  EmissionNebula: 'Emission Nebula',
  DarkNebula: 'Dark Nebula',
  PlanetaryNebula: 'Planetary Nebula',
  DeepSkyLandmark: 'Galactic Landmark',
  MovingGroup: 'Moving Group',
  Pulsar: 'Pulsar',
};

const VALID_STRUCTURE_SYMBOLS: ReadonlySet<string> = new Set<string>([
  'stellar-cluster',
  'nebula',
  'ism',
  'supernova-remnant',
  'neutron-star',
  'pulsar',
  'black-hole',
  'barycentre',
] satisfies readonly StructureSymbolType[]);

function round2(value: number): number {
  return Math.round(value * ROUND_2_SCALE) / ROUND_2_SCALE;
}

function isStructureSymbolType(value: unknown): value is StructureSymbolType {
  return typeof value === 'string' && VALID_STRUCTURE_SYMBOLS.has(value);
}

/**
 * Resolves a human-readable British English label for a galactic structure type.
 */
export const resolveStructureTypeLabel = (structureType?: string): string => {
  if (!structureType) return 'Galactic Structure';
  return STRUCTURE_TYPE_LABELS[structureType] ?? structureType;
};

/**
 * Resolves the canonical reticle symbol classification for a galactic structure type string.
 */
export const resolveStructureSymbolType = (structureType?: string): StructureSymbolType => {
  if (!structureType) return 'stellar-cluster';
  const lower = structureType.toLowerCase();
  if (lower.includes('black-hole') || lower.includes('black hole')) return 'black-hole';
  if (lower.includes('barycentre') || lower.includes('landmark')) return 'barycentre';
  if (lower.includes('pulsar') || lower.includes('neutron')) return 'neutron-star';
  if (lower.includes('supernova') || lower.includes('remnant')) return 'supernova-remnant';
  if (lower.includes('interstellar') || lower.includes('ism')) return 'ism';
  if (lower.includes('nebula')) return 'nebula';
  return 'stellar-cluster';
};

function resolveDistanceTelemetry(
  distPc: number | undefined,
  sigmaPc: number | undefined,
): {
  readonly distance?: StructuredDistanceQuantity;
  readonly distanceUncertainty?: StructuredDistanceQuantity;
} {
  if (distPc === undefined || !Number.isFinite(distPc)) {
    return {};
  }
  const useKpc = distPc >= NEIGHBOURHOOD_HORIZON_CEILING_PC;
  const unit: 'kpc' | 'pc' = useKpc ? 'kpc' : 'pc';
  const distance: StructuredDistanceQuantity = {
    value: round2(useKpc ? distPc / PC_PER_KPC : distPc),
    unit,
  };
  if (sigmaPc === undefined || !Number.isFinite(sigmaPc) || sigmaPc <= 0) {
    return { distance };
  }
  const distanceUncertainty: StructuredDistanceQuantity = {
    value: round2(useKpc ? sigmaPc / PC_PER_KPC : sigmaPc),
    unit,
  };
  return { distance, distanceUncertainty };
}

function resolveRadiusTelemetry(
  radiusPc: number | undefined,
): StructuredDistanceQuantity | undefined {
  if (radiusPc === undefined || !Number.isFinite(radiusPc)) {
    return undefined;
  }
  if (radiusPc >= PC_PER_KPC) {
    return { value: round2(radiusPc / PC_PER_KPC), unit: 'kpc' };
  }
  return { value: round2(radiusPc), unit: 'pc' };
}

function resolveDimensionsTelemetry(
  semiAxesPc: readonly [number, number, number] | undefined,
): StructuredDimensionsQuantity | undefined {
  if (!semiAxesPc) {
    return undefined;
  }
  const [a, b, c] = semiAxesPc;
  if (!Number.isFinite(a) || !Number.isFinite(b) || !Number.isFinite(c)) {
    return undefined;
  }
  const useKpc = Math.max(a, b, c) >= PC_PER_KPC;
  const unit: 'kpc' | 'pc' = useKpc ? 'kpc' : 'pc';
  const scaled: readonly [number, number, number] = useKpc
    ? [round2(a / PC_PER_KPC), round2(b / PC_PER_KPC), round2(c / PC_PER_KPC)]
    : [round2(a), round2(b), round2(c)];
  return {
    value: `${scaled[0]} × ${scaled[1]} × ${scaled[2]}`,
    semiAxes: scaled,
    unit,
  };
}

/**
 * Builds rich structured telemetry and astrophysical summary details for a galactic structure.
 */
export function buildFocusedStructureDetails(
  baseDetails: FocusedEntityDetailsBase,
  structureRecord?: GalacticStructureRecord,
): FocusedStructureEntityDetails {
  const structureType = structureRecord?.type ?? 'Galactic Structure';
  const structureTypeLabel = resolveStructureTypeLabel(structureRecord?.type);
  const symbolType =
    structureRecord?.reticleType && isStructureSymbolType(structureRecord.reticleType)
      ? structureRecord.reticleType
      : resolveStructureSymbolType(structureRecord?.type);
  const confidence: DataConfidence =
    structureRecord?.confidence ?? (structureRecord ? 'confirmed' : 'unverified');
  const sourceCitation = structureRecord?.sourceCitation?.trim() || undefined;
  const designations =
    structureRecord?.designations && structureRecord.designations.length > 0
      ? structureRecord.designations
      : undefined;
  const { distance, distanceUncertainty } = resolveDistanceTelemetry(
    structureRecord?.dist,
    structureRecord?.distanceSigmaPc,
  );
  const radius = resolveRadiusTelemetry(structureRecord?.radiusPc);
  const dimensions = resolveDimensionsTelemetry(structureRecord?.semiAxesPc);
  const vlsr =
    structureRecord?.vlsrKms !== undefined && Number.isFinite(structureRecord.vlsrKms)
      ? { value: round2(structureRecord.vlsrKms), unit: 'km/s' as const }
      : undefined;
  const mass =
    structureRecord?.massSolar !== undefined && Number.isFinite(structureRecord.massSolar)
      ? { value: round2(structureRecord.massSolar), unit: 'M☉' as const }
      : undefined;
  const age =
    structureRecord?.ageMyr !== undefined && Number.isFinite(structureRecord.ageMyr)
      ? structureRecord.ageMyr >= MYR_PER_GYR
        ? { value: round2(structureRecord.ageMyr / MYR_PER_GYR), unit: 'Gyr' as const }
        : { value: round2(structureRecord.ageMyr), unit: 'Myr' as const }
      : undefined;
  const memberCount =
    structureRecord?.memberCount !== undefined && Number.isFinite(structureRecord.memberCount)
      ? Math.round(structureRecord.memberCount)
      : undefined;

  const description = structureRecord?.description?.trim();

  return {
    ...baseDetails,
    focusedKind: 'structure',
    ...(description
      ? {
          systemSummary: description,
          systemSummarySegments: [{ kind: 'text' as const, text: description }],
        }
      : {}),
    structureTelemetry: {
      structureType,
      structureTypeLabel,
      symbolType,
      confidence,
      ...(sourceCitation ? { sourceCitation } : {}),
      ...(designations ? { designations } : {}),
      ...(distance ? { distance } : {}),
      ...(distanceUncertainty ? { distanceUncertainty } : {}),
      ...(radius ? { radius } : {}),
      ...(structureRecord?.radiusPc !== undefined
        ? { radiusPc: structureRecord.radiusPc }
        : {}),
      ...(dimensions ? { dimensions } : {}),
      ...(structureRecord?.semiAxesPc ? { dimensionsPc: structureRecord.semiAxesPc } : {}),
      ...(vlsr ? { vlsr } : {}),
      ...(mass ? { mass } : {}),
      ...(age ? { age } : {}),
      ...(memberCount !== undefined ? { memberCount } : {}),
    },
  };
}
