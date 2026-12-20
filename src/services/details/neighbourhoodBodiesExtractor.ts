import { deriveEntityTier } from '../../utils/spatialMath';
import {
  PARSEC_TO_LY,
  computeEuclideanDistance3D,
} from '../../utils/transitDynamics';
import type { CompactSearchEntry } from '../../utils/compactDataTypes';
import type { DataConfidence } from '../../types/astro';
import type { InteractionTier } from '../../types/spatial';
import {
  GALAXY_CONFIDENCE_CANDIDATE,
  GALAXY_CONFIDENCE_CONFIRMED,
  GALAXY_CONFIDENCE_PROJECTED,
} from '../../utils/galaxyFieldCodec';
import {
  DEFAULT_ISM_HULL_CLASSIFICATION,
  resolveHullKindClassification,
} from '../galaxy/hullKindClassification';
import {
  buildMetricGuideHref,
  buildStarTypeGuideHref,
} from '../../content/guide';
import { buildTagNeighbourhoodHref } from '../search/searchUrls';
import {
  findFocusedEntryInCorpus,
  resolveReticleType,
} from '../search/searchCorpusHelpers';
import { toUrlSlug } from '../../utils/datasetLayerSlugs';
import { getApertureActiveCutoff } from '../deviceTierService';
import { decodeSystemHazards } from './detailsHazards';
import { buildNeighbourhoodSystemNavigationHref } from './detailsNavigation';
import { resolveGalacticInstrumentAperture } from './galacticAperture';
import { resolveNeighbourhoodFocusContext } from './neighbourhoodFocusResolver';
import type {
  GalaxyBodyRegionItem,
  NeighbourhoodBodiesSummary,
  NeighbourhoodBodySystemItem,
  NeighbourhoodIsmCandidateInput,
  StructuredMetricQuantity,
} from './detailsHierarchyTypes';
import type { ExtractNeighbourhoodBodiesInput } from './detailsNavigationTypes';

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
  readonly ismCandidates: readonly NeighbourhoodIsmCandidateInput[];
  readonly remainingIsmBudget: number;
  readonly excludedIds: ReadonlySet<string>;
  readonly referenceOrigin: readonly [number, number, number];
  readonly focusedSystemId?: string;
  readonly focusedSysSlug?: string;
  readonly selectedSet: ReadonlySet<string>;
  readonly currentSearch: string;
}): readonly GalaxyBodyRegionItem[] {
  const { ismCandidates, remainingIsmBudget, excludedIds, referenceOrigin, focusedSystemId, focusedSysSlug, selectedSet, currentSearch } = params;
  if (ismCandidates.length === 0 || remainingIsmBudget <= 0) return [];

  let focusedOrigin: GalaxyBodyRegionItem | null = null;
  const focusedPinned: GalaxyBodyRegionItem[] = [];
  const selectedPinned: GalaxyBodyRegionItem[] = [];
  const activeItems: GalaxyBodyRegionItem[] = [];
  const rankedItems: GalaxyBodyRegionItem[] = [];

  for (const candidate of ismCandidates) {
    const candidateSlug = toUrlSlug(candidate.id);
    if (excludedIds.has(candidate.id) || (candidateSlug && excludedIds.has(candidateSlug))) continue;

    const rawDistPc = computeEuclideanDistance3D(referenceOrigin, candidate.positionPc).distance;
    const distValue = rawDistPc <= 1e-3 ? 0 : roundPcMetric(rawDistPc);
    const isFocused = Boolean(focusedSystemId && (candidate.id === focusedSystemId || candidateSlug === focusedSysSlug));
    const isSelected = selectedSet.has(candidate.id) || (candidateSlug ? selectedSet.has(candidateSlug) : false);
    const tier: InteractionTier = isFocused ? 'focused' : isSelected ? 'selected' : 'active';
    const isFocusedOrigin = isFocused && distValue === 0 ? true : undefined;
    const { reticleType, categoryLabel } = resolveHullKindClassification(candidate.kindCode) ?? DEFAULT_ISM_HULL_CLASSIFICATION;
    const characteristicRadius: StructuredMetricQuantity | undefined =
      candidate.characteristicRadiusPc !== undefined && Number.isFinite(candidate.characteristicRadiusPc) && candidate.characteristicRadiusPc > 0
        ? { value: roundPcMetric(candidate.characteristicRadiusPc), unit: 'pc' }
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

    if (isFocusedOrigin && focusedOrigin === null) {
      focusedOrigin = item;
    } else {
      rankedItems.push(item);
      if (isFocused) focusedPinned.push(item);
      else if (isSelected) selectedPinned.push(item);
      else activeItems.push(item);
    }
  }

  const totalEligible = (focusedOrigin ? 1 : 0) + rankedItems.length;
  if (totalEligible <= remainingIsmBudget) {
    return focusedOrigin ? [focusedOrigin, ...rankedItems] : rankedItems;
  }

  const result: GalaxyBodyRegionItem[] = focusedOrigin ? [focusedOrigin] : [];
  for (const group of [focusedPinned, selectedPinned, activeItems]) {
    for (const item of group) {
      if (result.length >= remainingIsmBudget) return result;
      result.push(item);
    }
  }
  return result;
}

export function extractNeighbourhoodBodies(
  input: ExtractNeighbourhoodBodiesInput,
): NeighbourhoodBodiesSummary {
  const { corpus = [], focusedEntity, selectedEntities = [], hoveredEntityId, cameraState, centerEntity, urlSystemSlug, currentSearch = '', aperture } = input;
  const instrumentAperture = aperture ?? resolveGalacticInstrumentAperture({ cameraState, corpus, focusedEntity, centerEntity, urlSystemSlug, maxActiveEntities: input.maxActiveEntities });
  const { focusedSystemId, focusedSystemName, focusedSystemCoords, focusedSysSlug } = resolveNeighbourhoodFocusContext(focusedEntity, urlSystemSlug, corpus);

  const selectedSet = new Set<string>();
  for (const sel of selectedEntities) {
    const matched = findFocusedEntryInCorpus(sel.id, corpus);
    const sysId = matched?.s ?? sel.id;
    selectedSet.add(sysId);
    selectedSet.add(toUrlSlug(sysId));
    selectedSet.add(sel.id);
    selectedSet.add(toUrlSlug(sel.id));
  }

  const candidateMap = new Map<
    string,
    {
      readonly id: string;
      readonly name: string;
      readonly coordinatesPc: readonly [number, number, number];
      readonly entry: CompactSearchEntry;
    }
  >();

  for (const id of instrumentAperture.apertureIds) {
    const sysSlug = instrumentAperture.systemsById.has(id) ? id : toUrlSlug(id);
    const sysData = instrumentAperture.systemsById.get(sysSlug);
    if (sysData) {
      candidateMap.set(sysSlug, sysData);
    }
  }

  const referenceOrigin =
    focusedSystemCoords ?? instrumentAperture.centerCoordinatesPc;
  const sortDistanceById = new Map<string, number>();
  const systems: NeighbourhoodBodySystemItem[] = [];

  for (const [sysSlug, sysData] of candidateMap.entries()) {
    const rawTier = deriveEntityTier(sysSlug, {
      focusedId: focusedSysSlug ?? null,
      selectedIds: selectedSet,
      apertureIds: instrumentAperture.apertureIds,
    });

    const tier =
      rawTier === 'passive' &&
      (sysData.id === focusedSystemId || selectedSet.has(sysData.id))
        ? deriveEntityTier(sysData.id, {
            focusedId: focusedSystemId ?? null,
            selectedIds: selectedSet,
            apertureIds: instrumentAperture.apertureIds,
          })
        : rawTier;

    if (tier === 'passive') {
      continue;
    }

    const entry = sysData.entry;
    const reticleType = resolveReticleType(entry);
    const spectralType = entry.m?.[1] && entry.m[1] !== 'Unknown' ? entry.m[1] : undefined;
    const starTypeGuideHref = spectralType ? buildStarTypeGuideHref(spectralType) : undefined;
    const planetCount =
      entry.m?.[2] ?? (entry.b ? (entry.b[0] ?? 0) + (entry.b[1] ?? 0) + (entry.b[2] ?? 0) + (entry.b[3] ?? 0) : 0);
    const hasHabitableCandidate = Boolean(
      entry.m?.[3] === 1 || entry.z === 1 || (entry.g !== undefined && (entry.g & 16) !== 0),
    );
    const habitableZoneGuideHref = hasHabitableCandidate ? buildTagNeighbourhoodHref('HabitableCandidate') : undefined;

    const hazards = decodeSystemHazards(entry.H ?? 0);
    const hazardCount = hazards.length;
    const hazardSummaryLabel = hazardCount <= 0 ? '0 hazards' : `${hazardCount} ${hazardCount === 1 ? 'hazard' : 'hazards'}`;
    const hasCriticalHazard = hazards.some((h) => h.severity === 'critical');

    const rawSortDist = computeEuclideanDistance3D(referenceOrigin, sysData.coordinatesPc).distance;
    sortDistanceById.set(sysData.id, rawSortDist);

    let distanceFromFocusPc: number | undefined;
    let distanceFromFocusLy: number | undefined;
    let distanceGuideHref: string | undefined;

    if (focusedSystemId && focusedSystemCoords) {
      const distPc = Math.round(rawSortDist * 100) / 100;
      const distLy = Math.round(distPc * PARSEC_TO_LY * 10) / 10;
      distanceFromFocusPc = distPc;
      distanceFromFocusLy = distLy;
      distanceGuideHref = buildMetricGuideHref('distance', sysData.id);
    }

    systems.push({
      id: sysData.id,
      name: sysData.name,
      href: buildNeighbourhoodSystemNavigationHref(sysData.id, currentSearch),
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
    if (Math.abs(distA - distB) > 1e-5) {
      return distA - distB;
    }
    return a.name < b.name ? -1 : a.name > b.name ? 1 : 0;
  });

  const excludedIsmIds = new Set<string>();
  for (const [slug, sysData] of candidateMap.entries()) {
    excludedIsmIds.add(slug);
    excludedIsmIds.add(sysData.id);
  }
  const ismRegions = buildIsmRegionItems({
    ismCandidates: input.ismCandidates ?? [],
    remainingIsmBudget: Math.max(0, (input.maxActiveEntities ?? getApertureActiveCutoff()) - systems.length),
    excludedIds: excludedIsmIds,
    referenceOrigin,
    focusedSystemId,
    focusedSysSlug,
    selectedSet,
    currentSearch,
  });

  return {
    scope: 'neighbourhood',
    centerId: instrumentAperture.centerId,
    centerName: instrumentAperture.centerName,
    centerCoordinatesPc: instrumentAperture.centerCoordinatesPc,
    apertureRadiusPc: instrumentAperture.apertureRadiusPc,
    apertureRadiusLy: instrumentAperture.apertureRadiusLy,
    ...(focusedSystemId ? { focusedSystemId } : {}),
    ...(focusedSystemName ? { focusedSystemName } : {}),
    ...(selectedEntities.length > 0 ? { selectedEntityIds: selectedEntities.map((e) => e.id) } : {}),
    hoveredEntityId: hoveredEntityId ?? null,
    systems,
    ...(ismRegions.length > 0 ? { ismRegions } : {}),
  };
}
