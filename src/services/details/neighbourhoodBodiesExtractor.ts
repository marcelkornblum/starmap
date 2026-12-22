import {
  GALAXY_CONFIDENCE_CANDIDATE,
  GALAXY_CONFIDENCE_CONFIRMED,
  GALAXY_CONFIDENCE_PROJECTED,
} from '../../config/galacticConstants';
import { buildMetricGuideHref, buildStarTypeGuideHref } from '../../content/guide';
import type { DataConfidence } from '../../types/astro';
import type { CelestialClassification, InteractionTier } from '../../types/spatial';
import { toUrlSlug } from '../../utils/datasetLayerSlugs';
import { PARSEC_TO_LY, computeEuclideanDistance3D } from '../../utils/transitDynamics';
import type { RankedApertureItem } from '../aperture/apertureTypes';
import {
  DEFAULT_ISM_HULL_CLASSIFICATION,
  resolveHullKindClassification,
} from '../galaxy/hullKindClassification';
import { findFocusedEntryInCorpus, resolveReticleType } from '../search/searchCorpusHelpers';
import { buildTagNeighbourhoodHref } from '../search/searchUrls';
import { getOrBuildCorpusStarSystems } from './corpusStarSystems';
import { decodeSystemHazards } from './detailsHazards';
import type {
  GalaxyBodyRegionItem,
  NeighbourhoodBodiesSummary,
  NeighbourhoodBodySystemItem,
  StructuredMetricQuantity,
} from './detailsHierarchyTypes';
import { buildNeighbourhoodSystemNavigationHref } from './detailsNavigation';
import type { ExtractNeighbourhoodBodiesInput } from './detailsNavigationTypes';
import { resolveGalacticApertureCenterMetadata } from './galacticAperture';
import { resolveNeighbourhoodFocusContext } from './neighbourhoodFocusResolver';

function resolveIsmConfidence(confidenceCode: number | undefined): DataConfidence {
  if (confidenceCode === GALAXY_CONFIDENCE_CONFIRMED) return 'confirmed';
  if (confidenceCode === GALAXY_CONFIDENCE_CANDIDATE) return 'candidate';
  if (confidenceCode === GALAXY_CONFIDENCE_PROJECTED) return 'projected';
  return 'unverified';
}

function roundPcMetric(value: number): number {
  return value < 10 ? Math.round(value * 10) / 10 : Math.round(value);
}

function buildIsmRegionItems(params: {
  readonly ismRanked: readonly RankedApertureItem[];
  readonly excludedIds: ReadonlySet<string>;
  readonly referenceOrigin: readonly [number, number, number];
  readonly focusedSystemId?: string;
  readonly focusedSysSlug?: string;
  readonly selectedSet: ReadonlySet<string>;
  readonly currentSearch: string;
}): readonly GalaxyBodyRegionItem[] {
  const { ismRanked, excludedIds, referenceOrigin, focusedSystemId, focusedSysSlug, selectedSet, currentSearch } = params;
  if (ismRanked.length === 0) return [];

  let focusedOrigin: GalaxyBodyRegionItem | null = null;
  const remainingItems: GalaxyBodyRegionItem[] = [];

  for (const ranked of ismRanked) {
    const candidate = ranked.item;
    const candidateSlug = toUrlSlug(candidate.id);
    if (excludedIds.has(candidate.id) || (candidateSlug && excludedIds.has(candidateSlug))) continue;

    const rawDistPc = computeEuclideanDistance3D(referenceOrigin, candidate.position).distance;
    const distValue = rawDistPc <= 1e-3 ? 0 : roundPcMetric(rawDistPc);
    const isFocused = Boolean(
      focusedSystemId && (candidate.id === focusedSystemId || candidateSlug === focusedSysSlug),
    );
    const isSelected =
      selectedSet.has(candidate.id) || (candidateSlug ? selectedSet.has(candidateSlug) : false);
    const tier: InteractionTier = isFocused ? 'focused' : isSelected ? 'selected' : 'active';
    const isFocusedOrigin = isFocused && distValue === 0 ? true : undefined;
    const fromKind = resolveHullKindClassification(candidate.kindCode);
    const reticleType =
      candidate.classification ??
      fromKind?.reticleType ??
      DEFAULT_ISM_HULL_CLASSIFICATION.reticleType;
    const categoryLabel =
      fromKind?.categoryLabel ?? DEFAULT_ISM_HULL_CLASSIFICATION.categoryLabel;
    const characteristicRadius: StructuredMetricQuantity | undefined =
      Number.isFinite(candidate.characteristicRadius) && candidate.characteristicRadius > 0
        ? { value: roundPcMetric(candidate.characteristicRadius), unit: 'pc' }
        : undefined;

    const item: GalaxyBodyRegionItem = {
      id: candidate.id,
      name: candidate.name,
      href: buildNeighbourhoodSystemNavigationHref(candidate.id, currentSearch),
      tier,
      reticleType,
      categoryLabel,
      confidence: resolveIsmConfidence(candidate.confidenceCode),
      distanceFromFocus: { value: distValue, unit: 'pc' },
      ...(characteristicRadius ? { characteristicRadius } : {}),
      ...(isFocusedOrigin ? { isFocusedOrigin } : {}),
    };

    if (isFocusedOrigin && focusedOrigin === null) focusedOrigin = item;
    else remainingItems.push(item);
  }

  return focusedOrigin ? [focusedOrigin, ...remainingItems] : remainingItems;
}

/**
 * Projects the unified aperture engine's committed `rankedItems` snapshot directly into
 * `<BodiesPanel scope="neighbourhood" />` without recomputing aperture membership or cutoffs.
 */
export function extractNeighbourhoodBodies(
  input: ExtractNeighbourhoodBodiesInput,
): NeighbourhoodBodiesSummary {
  const {
    rankedItems = [],
    focusPointPc,
    apertureRadiusPc,
    corpus = [],
    focusedEntity,
    selectedEntities = [],
    hoveredEntityId,
    cameraState,
    centerEntity,
    urlSystemSlug,
    currentSearch = '',
  } = input;

  const centerMeta = resolveGalacticApertureCenterMetadata({
    cameraState,
    corpus,
    focusedEntity,
    centerEntity,
    urlSystemSlug,
    liveApertureCenterPc: focusPointPc ?? null,
    liveApertureRadiusPc: apertureRadiusPc ?? null,
  });
  const { focusedSystemId, focusedSystemName, focusedSystemCoords, focusedSysSlug } =
    resolveNeighbourhoodFocusContext(focusedEntity, urlSystemSlug, corpus);

  const selectedSet = new Set<string>();
  for (const sel of selectedEntities) {
    const matched = findFocusedEntryInCorpus(sel.id, corpus);
    const sysId = matched?.s ?? sel.id;
    selectedSet.add(sysId);
    selectedSet.add(toUrlSlug(sysId));
    selectedSet.add(sel.id);
    selectedSet.add(toUrlSlug(sel.id));
  }

  const { systemsById } = getOrBuildCorpusStarSystems(corpus);
  const referenceOrigin = focusedSystemCoords ?? centerMeta.centerCoordinatesPc;
  const sortDistanceById = new Map<string, number>();
  const excludedIsmIds = new Set<string>();
  const systems: NeighbourhoodBodySystemItem[] = [];
  const ismRanked: RankedApertureItem[] = [];

  for (let i = 0; i < rankedItems.length; i++) {
    const ranked = rankedItems[i];
    if (!ranked) continue;
    const candidate = ranked.item;
    if (candidate.sourceKind === 'ism') {
      ismRanked.push(ranked);
      continue;
    }

    const idSlug = toUrlSlug(candidate.id);
    const nameSlug = candidate.name ? toUrlSlug(candidate.name) : '';
    const sysData =
      systemsById.get(candidate.id) ??
      (idSlug ? systemsById.get(idSlug) : undefined) ??
      (nameSlug ? systemsById.get(nameSlug) : undefined);

    excludedIsmIds.add(candidate.id);
    if (idSlug) excludedIsmIds.add(idSlug);
    if (sysData) excludedIsmIds.add(sysData.id);

    const isFocused = Boolean(
      (focusedSystemId && (candidate.id === focusedSystemId || sysData?.id === focusedSystemId)) ||
        (focusedSysSlug && (idSlug === focusedSysSlug || toUrlSlug(sysData?.id ?? '') === focusedSysSlug)),
    );
    const isSelected =
      selectedSet.has(candidate.id) ||
      (idSlug ? selectedSet.has(idSlug) : false) ||
      (sysData ? selectedSet.has(sysData.id) : false);
    const tier: 'focused' | 'selected' | 'active' = isFocused
      ? 'focused'
      : isSelected
        ? 'selected'
        : 'active';

    const entry = sysData?.entry;
    const reticleType: CelestialClassification = entry
      ? resolveReticleType(entry)
      : (candidate.classification ?? candidate.entity?.classification ?? 'star');
    const spectralType = entry?.m?.[1] && entry.m[1] !== 'Unknown'
      ? entry.m[1]
      : candidate.entity?.spectralType;
    const starTypeGuideHref = spectralType ? buildStarTypeGuideHref(spectralType) : undefined;
    const planetCount = entry
      ? (entry.m?.[2] ?? (entry.b ? (entry.b[0] ?? 0) + (entry.b[1] ?? 0) + (entry.b[2] ?? 0) + (entry.b[3] ?? 0) : 0))
      : (candidate.entity?.planets?.length ?? 0);
    const hasHabitableCandidate = entry
      ? Boolean(entry.m?.[3] === 1 || entry.z === 1 || (entry.g !== undefined && (entry.g & 16) !== 0))
      : false;
    const habitableZoneGuideHref = hasHabitableCandidate
      ? buildTagNeighbourhoodHref('HabitableCandidate')
      : undefined;

    const hazards = entry ? decodeSystemHazards(entry.H ?? 0) : [];
    const hazardCount = hazards.length;
    const hazardSummaryLabel =
      hazardCount <= 0 ? '0 hazards' : `${hazardCount} ${hazardCount === 1 ? 'hazard' : 'hazards'}`;
    const hasCriticalHazard = hazards.some((h) => h.severity === 'critical');

    const coords = sysData?.coordinatesPc ?? candidate.position;
    const rawSortDist = computeEuclideanDistance3D(referenceOrigin, coords).distance;
    sortDistanceById.set(candidate.id, rawSortDist);

    let distanceFromFocusPc: number | undefined;
    let distanceFromFocusLy: number | undefined;
    let distanceGuideHref: string | undefined;

    if (focusedSystemId && focusedSystemCoords) {
      const distPc = Math.round(rawSortDist * 100) / 100;
      distanceFromFocusPc = distPc;
      distanceFromFocusLy = Math.round(distPc * PARSEC_TO_LY * 10) / 10;
      distanceGuideHref = buildMetricGuideHref('distance', candidate.id);
    }

    systems.push({
      id: candidate.id,
      name: sysData?.name ?? candidate.name,
      href: buildNeighbourhoodSystemNavigationHref(candidate.id, currentSearch),
      tier,
      reticleType,
      ...(spectralType ? { spectralType } : {}),
      ...(starTypeGuideHref ? { starTypeGuideHref } : {}),
      planetCount,
      hasHabitableCandidate,
      ...(habitableZoneGuideHref ? { habitableZoneGuideHref } : {}),
      hazardCount,
      hazardSummaryLabel,
      hasCriticalHazard,
      ...(distanceFromFocusPc !== undefined ? { distanceFromFocusPc } : {}),
      ...(distanceFromFocusLy !== undefined ? { distanceFromFocusLy } : {}),
      ...(distanceGuideHref ? { distanceGuideHref } : {}),
    });
  }

  systems.sort((a, b) => {
    const distA = sortDistanceById.get(a.id) ?? 0;
    const distB = sortDistanceById.get(b.id) ?? 0;
    if (Math.abs(distA - distB) > 1e-5) return distA - distB;
    return a.name < b.name ? -1 : a.name > b.name ? 1 : 0;
  });

  const ismRegions = buildIsmRegionItems({
    ismRanked,
    excludedIds: excludedIsmIds,
    referenceOrigin,
    focusedSystemId,
    focusedSysSlug,
    selectedSet,
    currentSearch,
  });

  return {
    scope: 'neighbourhood',
    centerId: centerMeta.centerId,
    centerName: centerMeta.centerName,
    centerCoordinatesPc: centerMeta.centerCoordinatesPc,
    apertureRadiusPc: centerMeta.apertureRadiusPc,
    apertureRadiusLy: centerMeta.apertureRadiusLy,
    ...(focusedSystemId ? { focusedSystemId } : {}),
    ...(focusedSystemName ? { focusedSystemName } : {}),
    ...(selectedEntities.length > 0 ? { selectedEntityIds: selectedEntities.map((e) => e.id) } : {}),
    hoveredEntityId: hoveredEntityId ?? null,
    systems,
    ...(ismRegions.length > 0 ? { ismRegions } : {}),
  };
}
