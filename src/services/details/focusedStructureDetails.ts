import { NEIGHBOURHOOD_HORIZON_CEILING_PC } from '../../config/galaxyPoseConstants';
import type { DataConfidence } from '../../types/astro';
import type { GalacticStructureRecord } from '../../types/astroStructures';
import { isStructureSymbolType } from '../../types/galaxyShards';
import {
  RADIUS_KPC_DISPLAY_THRESHOLD_PC,
  formatDimensionsPc,
  formatDistancePairPc,
  formatDistancePc,
} from '../../utils/unitsFormatter';
import type {
  FocusedEntityDetailsBase,
  FocusedStructureEntityDetails,
} from './detailsEntityTypes';
import type { StructureSymbolType } from './detailsTelemetryTypes';

const MYR_PER_GYR = 1_000;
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

function round2(value: number): number {
  return Math.round(value * ROUND_2_SCALE) / ROUND_2_SCALE;
}

/**
 * Resolves a human-readable British English label for a galactic structure type.
 */
export const resolveStructureTypeLabel = (structureType?: string): string => {
  if (!structureType) return 'Galactic Structure';
  return STRUCTURE_TYPE_LABELS[structureType] ?? structureType;
};

/**
 * Builds rich structured telemetry and astrophysical summary details for a galactic structure.
 */
export function buildFocusedStructureDetails(
  baseDetails: FocusedEntityDetailsBase,
  structureRecord?: GalacticStructureRecord,
): FocusedStructureEntityDetails {
  const structureType = structureRecord?.type ?? 'Galactic Structure';
  const structureTypeLabel = resolveStructureTypeLabel(structureRecord?.type);
  const symbolType: StructureSymbolType =
    structureRecord?.reticleType && isStructureSymbolType(structureRecord.reticleType)
      ? structureRecord.reticleType
      : 'stellar-cluster';
  const confidence: DataConfidence =
    structureRecord?.confidence ?? (structureRecord ? 'confirmed' : 'unverified');
  const sourceCitation = structureRecord?.sourceCitation?.trim() || undefined;
  const designations =
    structureRecord?.designations && structureRecord.designations.length > 0
      ? structureRecord.designations
      : undefined;
  const { distance, distanceUncertainty } = formatDistancePairPc(
    structureRecord?.dist,
    structureRecord?.distanceSigmaPc,
    { thresholdPc: NEIGHBOURHOOD_HORIZON_CEILING_PC },
  );
  const radius =
    structureRecord?.radiusPc !== undefined && Number.isFinite(structureRecord.radiusPc)
      ? formatDistancePc(structureRecord.radiusPc, { thresholdPc: RADIUS_KPC_DISPLAY_THRESHOLD_PC })
      : undefined;
  const dimensions = formatDimensionsPc(structureRecord?.semiAxesPc);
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
