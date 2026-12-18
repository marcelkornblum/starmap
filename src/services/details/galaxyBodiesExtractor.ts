import { PC_PER_KPC } from '../../config/galaxyPoseConstants';
import type { CelestialSymbolType, DataConfidence } from '../../types/astro';
import { isBulkGalacticStructureId } from '../../types/galaxyShards';
import type { InteractionTier } from '../../types/spatial';
import { toUrlSlug } from '../../utils/datasetLayerSlugs';
import {
  GALAXY_CONFIDENCE_CANDIDATE,
  GALAXY_CONFIDENCE_CONFIRMED,
  GALAXY_CONFIDENCE_PROJECTED,
} from '../../utils/galaxyFieldCodec';
import { GalaxyHullKindCode } from '../../utils/galaxyTileCodec';
import { computeEuclideanDistance3D } from '../../utils/transitDynamics';
import type {
  GalaxyBodiesSummary,
  GalaxyBodyRegionItem,
  StructuredMetricQuantity,
} from './detailsHierarchyTypes';

const DISTANCE_KPC_THRESHOLD = 0.5;
const RADIUS_KPC_THRESHOLD = 1.0;
const TWO_DECIMAL_SCALE = 100;
const ZERO_DISTANCE_EPSILON_KPC = 1e-6;

/** Ranked galactic aperture candidate supplied to `extractGalaxyBodies`. */
export interface GalaxyApertureBodyCandidate {
  readonly id: string;
  readonly name: string;
  readonly positionKpc: readonly [number, number, number];
  readonly characteristicRadiusKpc?: number;
  readonly kindCode?: number;
  readonly classification?: CelestialSymbolType;
  readonly confidence?: DataConfidence;
  readonly confidenceCode?: number;
  readonly isLandmark?: boolean;
}

/** Input parameters for building a `/galaxy` `GalaxyBodiesSummary`. */
export interface ExtractGalaxyBodiesInput {
  readonly candidates: readonly GalaxyApertureBodyCandidate[];
  readonly focusPointKpc: readonly [number, number, number];
  readonly apertureRadiusKpc: number;
  readonly centerId: string;
  readonly centerName: string;
  readonly centerCoordinatesKpc?: readonly [number, number, number];
  readonly focusedEntityId?: string | null;
  readonly focusedEntityName?: string;
  readonly selectedEntityIds?: readonly string[];
  readonly hoveredEntityId?: string | null;
}

interface ClassificationResolution {
  readonly reticleType: CelestialSymbolType;
  readonly categoryLabel: string;
}

const HULL_KIND_MAP: ReadonlyMap<number, ClassificationResolution> = new Map([
  [GalaxyHullKindCode.MolecularCloud, { reticleType: 'nebula', categoryLabel: 'Molecular Cloud' }],
  [GalaxyHullKindCode.HiiRegion, { reticleType: 'nebula', categoryLabel: 'H II Region' }],
  [GalaxyHullKindCode.CavityBubble, { reticleType: 'ism', categoryLabel: 'Superbubble Cavity' }],
  [GalaxyHullKindCode.SupernovaRemnant, { reticleType: 'supernova-remnant', categoryLabel: 'Supernova Remnant' }],
  [GalaxyHullKindCode.StellarCluster, { reticleType: 'stellar-cluster', categoryLabel: 'Stellar Cluster' }],
  [GalaxyHullKindCode.RadcliffeSpine, { reticleType: 'ism', categoryLabel: 'Radcliffe Wave' }],
  [GalaxyHullKindCode.LocalIsmCloud, { reticleType: 'ism', categoryLabel: 'Local ISM Cloud' }],
]);

const CLASSIFICATION_LABELS: ReadonlyMap<CelestialSymbolType, string> = new Map([
  ['star', 'Star System'],
  ['stellar-system', 'Star System'],
  ['multiple-system', 'Star System'],
  ['brown-dwarf', 'Star System'],
  ['white-dwarf', 'Star System'],
  ['stellar-cluster', 'Stellar Cluster'],
  ['supernova-remnant', 'Supernova Remnant'],
  ['nebula', 'Nebula'],
  ['ism', 'Interstellar Medium'],
  ['pulsar', 'Pulsar'],
  ['neutron-star', 'Neutron Star'],
  ['black-hole', 'Black Hole'],
  ['hazard', 'Relativistic Hazard'],
  ['barycentre', 'Spiral Arm / Landmark'],
]);

function roundTwoDecimals(value: number): number {
  return Math.round(value * TWO_DECIMAL_SCALE) / TWO_DECIMAL_SCALE;
}

function formatDistanceFromFocus(distKpc: number): StructuredMetricQuantity {
  if (!Number.isFinite(distKpc) || distKpc <= ZERO_DISTANCE_EPSILON_KPC) {
    return { value: 0, unit: 'kpc' };
  }
  if (distKpc >= DISTANCE_KPC_THRESHOLD) {
    return { value: roundTwoDecimals(distKpc), unit: 'kpc' };
  }
  return { value: Math.round(distKpc * PC_PER_KPC), unit: 'pc' };
}

function formatCharacteristicRadius(
  radiusKpc: number | undefined,
): StructuredMetricQuantity | undefined {
  if (radiusKpc === undefined || !Number.isFinite(radiusKpc) || radiusKpc <= 0) {
    return undefined;
  }
  if (radiusKpc >= RADIUS_KPC_THRESHOLD) {
    return { value: roundTwoDecimals(radiusKpc), unit: 'kpc' };
  }
  return { value: Math.round(radiusKpc * PC_PER_KPC), unit: 'pc' };
}

function resolveRegionClassification(
  candidate: GalaxyApertureBodyCandidate,
): ClassificationResolution {
  const isCanonicalLandmark =
    Boolean(candidate.isLandmark) && !isBulkGalacticStructureId(candidate.id);
  if (
    isCanonicalLandmark &&
    candidate.classification !== 'stellar-cluster' &&
    (candidate.classification === 'barycentre' ||
      candidate.kindCode === GalaxyHullKindCode.StellarCluster)
  ) {
    return {
      reticleType: candidate.classification ?? 'barycentre',
      categoryLabel: 'Galactic Landmark',
    };
  }

  const fromKind =
    candidate.kindCode !== undefined
      ? HULL_KIND_MAP.get(candidate.kindCode)
      : undefined;

  if (fromKind) {
    return {
      reticleType: candidate.classification ?? fromKind.reticleType,
      categoryLabel: fromKind.categoryLabel,
    };
  }

  const reticleType: CelestialSymbolType = candidate.classification ?? 'barycentre';
  const categoryLabel =
    (candidate.isLandmark && !candidate.classification
      ? 'Spiral Arm / Landmark'
      : CLASSIFICATION_LABELS.get(reticleType)) ?? 'Spiral Arm / Landmark';

  return { reticleType, categoryLabel };
}

function resolveRegionConfidence(
  candidate: GalaxyApertureBodyCandidate,
): DataConfidence {
  if (candidate.confidence) {
    return candidate.confidence;
  }
  if (candidate.confidenceCode === GALAXY_CONFIDENCE_CONFIRMED) {
    return 'confirmed';
  }
  if (candidate.confidenceCode === GALAXY_CONFIDENCE_CANDIDATE) {
    return 'candidate';
  }
  if (candidate.confidenceCode === GALAXY_CONFIDENCE_PROJECTED) {
    return 'projected';
  }
  return 'unverified';
}

function buildGalaxyFocusHref(id: string): string {
  const slug = toUrlSlug(id) || id;
  return `/galaxy?focus=${encodeURIComponent(slug)}`;
}

function matchesEntityId(
  candidateId: string,
  targetId: string | null | undefined,
  targetSlug: string,
): boolean {
  if (!targetId) {
    return false;
  }
  if (candidateId === targetId) {
    return true;
  }
  const candidateSlug = toUrlSlug(candidateId);
  return targetSlug.length > 0 && candidateSlug === targetSlug;
}

/** Extracts a `GalaxyBodiesSummary` from ranked `/galaxy` aperture candidates while preserving prominence order. */
export function extractGalaxyBodies(
  input: ExtractGalaxyBodiesInput,
): GalaxyBodiesSummary {
  const {
    candidates,
    focusPointKpc,
    apertureRadiusKpc,
    centerId,
    centerName,
    centerCoordinatesKpc = focusPointKpc,
    focusedEntityId,
    focusedEntityName,
    selectedEntityIds,
    hoveredEntityId = null,
  } = input;

  const focusedSlug = focusedEntityId ? toUrlSlug(focusedEntityId) : '';
  const selectedSet = new Set<string>();
  if (selectedEntityIds) {
    for (const id of selectedEntityIds) {
      selectedSet.add(id);
      const slug = toUrlSlug(id);
      if (slug) {
        selectedSet.add(slug);
      }
    }
  }

  let focusedOriginItem: GalaxyBodyRegionItem | null = null;
  const remainingItems: GalaxyBodyRegionItem[] = [];

  for (const candidate of candidates) {
    const rawDistKpc = computeEuclideanDistance3D(focusPointKpc, candidate.positionKpc).distance;
    const distanceFromFocus = formatDistanceFromFocus(rawDistKpc);
    const characteristicRadius = formatCharacteristicRadius(candidate.characteristicRadiusKpc);
    const { reticleType, categoryLabel } = resolveRegionClassification(candidate);
    const confidence = resolveRegionConfidence(candidate);

    const isFocused = matchesEntityId(candidate.id, focusedEntityId, focusedSlug);
    const candidateSlug = toUrlSlug(candidate.id);
    const isSelected =
      selectedSet.has(candidate.id) || (candidateSlug.length > 0 && selectedSet.has(candidateSlug));
    const tier: InteractionTier = isFocused ? 'focused' : isSelected ? 'selected' : 'active';
    const isFocusedOrigin = isFocused && distanceFromFocus.value === 0 ? true : undefined;

    const item: GalaxyBodyRegionItem = {
      id: candidate.id,
      name: candidate.name,
      href: buildGalaxyFocusHref(candidate.id),
      tier,
      reticleType,
      categoryLabel,
      confidence,
      distanceFromFocus,
      ...(characteristicRadius ? { characteristicRadius } : {}),
      ...(isFocusedOrigin ? { isFocusedOrigin } : {}),
    };

    if (isFocusedOrigin && focusedOriginItem === null) {
      focusedOriginItem = item;
    } else {
      remainingItems.push(item);
    }
  }

  const regions: readonly GalaxyBodyRegionItem[] = focusedOriginItem
    ? [focusedOriginItem, ...remainingItems]
    : remainingItems;

  return {
    scope: 'galaxy',
    centerId,
    centerName,
    centerCoordinatesKpc,
    apertureRadiusKpc,
    ...(focusedEntityId ? { focusedEntityId } : {}),
    ...(focusedEntityName ? { focusedEntityName } : {}),
    ...(selectedEntityIds && selectedEntityIds.length > 0
      ? { selectedEntityIds }
      : {}),
    hoveredEntityId,
    regions,
  };
}
