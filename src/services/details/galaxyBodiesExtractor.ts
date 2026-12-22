import {
  GALAXY_CONFIDENCE_CANDIDATE,
  GALAXY_CONFIDENCE_CONFIRMED,
  GALAXY_CONFIDENCE_PROJECTED,
} from '../../config/galacticConstants';
import type { CelestialSymbolType, DataConfidence } from '../../types/astro';
import type { InteractionTier } from '../../types/spatial';
import { toUrlSlug } from '../../utils/datasetLayerSlugs';
import { computeEuclideanDistance3D } from '../../utils/transitDynamics';
import {
  DISTANCE_KPC_DISPLAY_THRESHOLD_PC,
  RADIUS_KPC_DISPLAY_THRESHOLD_PC,
  formatDistancePc,
} from '../../utils/unitsFormatter';
import type { ApertureCandidate, RankedApertureItem } from '../aperture/apertureTypes';
import { resolveHullKindClassification } from '../galaxy/hullKindClassification';
import type {
  GalaxyBodiesSummary,
  GalaxyBodyRegionItem,
  StructuredMetricQuantity,
} from './detailsHierarchyTypes';

/** Input parameters for building a `/galaxy` `GalaxyBodiesSummary` from `useApertureStore` (pc). */
export interface ExtractGalaxyBodiesInput {
  readonly rankedItems: readonly RankedApertureItem[];
  readonly focusPointPc: readonly [number, number, number];
  readonly apertureRadiusPc: number;
  readonly centerId: string;
  readonly centerName: string;
  readonly centerCoordinatesPc?: readonly [number, number, number];
  readonly focusedEntityId?: string | null;
  readonly focusedEntityName?: string;
  readonly selectedEntityIds?: readonly string[];
  readonly hoveredEntityId?: string | null;
}

interface ClassificationResolution {
  readonly reticleType: CelestialSymbolType;
  readonly categoryLabel: string;
}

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

function formatCharacteristicRadius(
  radiusPc: number | undefined,
): StructuredMetricQuantity | undefined {
  if (radiusPc === undefined || !Number.isFinite(radiusPc) || radiusPc <= 0) {
    return undefined;
  }
  return formatDistancePc(radiusPc, {
    thresholdPc: RADIUS_KPC_DISPLAY_THRESHOLD_PC,
    decimals: radiusPc >= RADIUS_KPC_DISPLAY_THRESHOLD_PC ? 2 : 0,
  });
}

function resolveRegionClassification(candidate: ApertureCandidate): ClassificationResolution {
  if (candidate.isLandmark && candidate.classification === 'barycentre') {
    return { reticleType: 'barycentre', categoryLabel: 'Galactic Landmark' };
  }
  const fromKind = resolveHullKindClassification(candidate.kindCode);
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

function resolveRegionConfidence(candidate: ApertureCandidate): DataConfidence {
  if (candidate.confidence) return candidate.confidence;
  if (candidate.confidenceCode === GALAXY_CONFIDENCE_CONFIRMED) return 'confirmed';
  if (candidate.confidenceCode === GALAXY_CONFIDENCE_CANDIDATE) return 'candidate';
  if (candidate.confidenceCode === GALAXY_CONFIDENCE_PROJECTED) return 'projected';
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
  if (!targetId) return false;
  if (candidateId === targetId) return true;
  const candidateSlug = toUrlSlug(candidateId);
  return targetSlug.length > 0 && candidateSlug === targetSlug;
}

/** Extracts a `GalaxyBodiesSummary` (pc) from unified `RankedApertureItem` snapshot items. */
export function extractGalaxyBodies(input: ExtractGalaxyBodiesInput): GalaxyBodiesSummary {
  const {
    rankedItems,
    focusPointPc,
    apertureRadiusPc,
    centerId,
    centerName,
    centerCoordinatesPc = focusPointPc,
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
      if (slug) selectedSet.add(slug);
    }
  }

  let focusedOriginItem: GalaxyBodyRegionItem | null = null;
  const remainingItems: GalaxyBodyRegionItem[] = [];

  for (const ranked of rankedItems) {
    const candidate = ranked.item;
    const rawDistPc = computeEuclideanDistance3D(focusPointPc, candidate.position).distance;
    const distanceFromFocus = formatDistancePc(rawDistPc, {
      thresholdPc: DISTANCE_KPC_DISPLAY_THRESHOLD_PC,
      decimals: rawDistPc >= DISTANCE_KPC_DISPLAY_THRESHOLD_PC ? 2 : 0,
      zeroUnit: 'kpc',
    });
    const characteristicRadius = formatCharacteristicRadius(candidate.characteristicRadius);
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

    if (isFocusedOrigin && focusedOriginItem === null) focusedOriginItem = item;
    else remainingItems.push(item);
  }

  const regions: readonly GalaxyBodyRegionItem[] = focusedOriginItem
    ? [focusedOriginItem, ...remainingItems]
    : remainingItems;

  return {
    scope: 'galaxy',
    centerId,
    centerName,
    centerCoordinatesPc,
    apertureRadiusPc,
    ...(focusedEntityId ? { focusedEntityId } : {}),
    ...(focusedEntityName ? { focusedEntityName } : {}),
    ...(selectedEntityIds && selectedEntityIds.length > 0 ? { selectedEntityIds } : {}),
    hoveredEntityId,
    regions,
  };
}
