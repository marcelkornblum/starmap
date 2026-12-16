import { deriveEntityTier, doesSphereIntersectEllipsoidHull, doesSphereIntersectOrientedEllipsoid } from '../../utils/spatialMath';
import { PARSEC_TO_LY, computeEuclideanDistance3D } from '../../utils/transitDynamics';
import type { CompactSearchEntry } from '../../utils/compactDataTypes';
import type { IsmStructureRecord } from '../../types/ismOverlay';
import { buildMetricGuideHref, buildStarTypeGuideHref } from '../../content/guide';
import { buildTagNeighbourhoodHref } from '../search/searchUrls';
import { findFocusedEntryInCorpus, resolveReticleType } from '../search/searchCorpusHelpers';
import { toUrlSlug } from '../../utils/datasetLayerSlugs';
import { decodeSystemHazards } from './detailsHazards';
import { buildNeighbourhoodSystemNavigationHref } from './detailsNavigation';
import { resolveGalacticInstrumentAperture } from './galacticAperture';
import { resolveNeighbourhoodFocusContext } from './neighbourhoodFocusResolver';
import type { NeighbourhoodBodiesSummary, NeighbourhoodBodyIsmItem, NeighbourhoodBodySystemItem } from './detailsHierarchyTypes';
import type { ExtractNeighbourhoodBodiesInput } from './detailsNavigationTypes';

export const HULL_SEMI_AXIS_MARGIN = 0.92;
const EMPTY_SELECTED_IDS: ReadonlySet<string> = new Set<string>();

function roundPc(value: number): number {
  if (!Number.isFinite(value)) return 0;
  const rounded = Math.round(value * 100) / 100;
  return rounded === 0 ? 0 : rounded;
}

function compareByDistThenName<T extends { readonly id: string; readonly name: string }>(
  distById: ReadonlyMap<string, number>,
): (a: T, b: T) => number {
  return (a, b) => {
    const distA = distById.get(a.id) ?? 0;
    const distB = distById.get(b.id) ?? 0;
    if (Math.abs(distA - distB) > 1e-5) return distA - distB;
    return a.name < b.name ? -1 : a.name > b.name ? 1 : 0;
  };
}

/**
 * Evaluates 3D sphere-sphere intersection between the live instrument aperture sphere
 * and an ISM structure's bounding sphere without per-call heap allocations.
 */
export function isIsmSphereIntersectingAperture(
  centerPc: readonly [number, number, number],
  apertureRadiusPc: number,
  positionPc: readonly [number, number, number],
  structureRadiusPc: number,
): boolean {
  if (!Number.isFinite(apertureRadiusPc) || apertureRadiusPc <= 0) return false;
  const r = Number.isFinite(structureRadiusPc) && structureRadiusPc > 0 ? structureRadiusPc : 0;
  return doesSphereIntersectOrientedEllipsoid(
    centerPc[0], centerPc[1], centerPc[2], apertureRadiusPc,
    positionPc[0], positionPc[1], positionPc[2], r, r, r, 0,
  );
}

export interface ExtractOverlappingIsmStructuresInput {
  readonly centerCoordinatesPc: readonly [number, number, number];
  readonly referenceCoordinatesPc: readonly [number, number, number];
  readonly apertureRadiusPc: number;
  readonly ismStructures: readonly IsmStructureRecord[];
  readonly focusedEntityId?: string;
  readonly selectedEntityIds?: ReadonlySet<string> | readonly string[];
  readonly currentSearch?: string;
}

/**
 * Extracts and sorts ISM clouds and cavities overlapping the live instrument aperture,
 * using anisotropic ellipsoid intersection scaled by the rendered hull margin (0.92),
 * decoupled from stellar apertureIds and star-count cutoffs.
 */
export function extractOverlappingIsmStructures(
  params: ExtractOverlappingIsmStructuresInput,
): readonly NeighbourhoodBodyIsmItem[] {
  const {
    centerCoordinatesPc,
    referenceCoordinatesPc,
    apertureRadiusPc,
    ismStructures,
    focusedEntityId,
    selectedEntityIds,
    currentSearch = '',
  } = params;
  if (ismStructures.length === 0 || !Number.isFinite(apertureRadiusPc) || apertureRadiusPc <= 0) return [];

  const selectedSet = selectedEntityIds instanceof Set
    ? selectedEntityIds
    : Array.isArray(selectedEntityIds) && selectedEntityIds.length > 0
      ? new Set(selectedEntityIds)
      : EMPTY_SELECTED_IDS;
  const focusedSlug = focusedEntityId !== undefined ? toUrlSlug(focusedEntityId) : undefined;
  const items: NeighbourhoodBodyIsmItem[] = [];
  const rawDistById = new Map<string, number>();

  for (let i = 0; i < ismStructures.length; i++) {
    const structure = ismStructures[i];
    if (!structure || !doesSphereIntersectEllipsoidHull(
      centerCoordinatesPc[0], centerCoordinatesPc[1], centerCoordinatesPc[2],
      apertureRadiusPc, structure, HULL_SEMI_AXIS_MARGIN,
    )) {
      continue;
    }

    const rawDist = computeEuclideanDistance3D(referenceCoordinatesPc, structure.positionPc).distance;
    rawDistById.set(structure.id, rawDist);
    const maxDiameterPc = Math.max(structure.semiAxesPc[0], structure.semiAxesPc[1], structure.semiAxesPc[2]) * 2;
    const isFocused = focusedEntityId !== undefined && (
      focusedEntityId === structure.id || focusedEntityId === structure.slug ||
      focusedSlug === structure.slug || focusedSlug === toUrlSlug(structure.id)
    );
    const isSelected = selectedSet.has(structure.id) || selectedSet.has(structure.slug) || selectedSet.has(toUrlSlug(structure.id));

    items.push({
      id: structure.id,
      slug: structure.slug,
      name: structure.name,
      kind: structure.kind,
      confidence: structure.confidence,
      distanceFromFocus: { value: roundPc(rawDist), unit: 'pc' },
      extent: { value: roundPc(maxDiameterPc), unit: 'pc' },
      href: buildNeighbourhoodSystemNavigationHref(structure.slug, currentSearch),
      isFocused,
      isSelected,
    });
  }

  items.sort(compareByDistThenName(rawDistById));
  return items;
}

export function extractNeighbourhoodBodies(
  input: ExtractNeighbourhoodBodiesInput,
): NeighbourhoodBodiesSummary {
  const {
    corpus = [],
    focusedEntity,
    selectedEntities = [],
    hoveredEntityId,
    cameraState,
    centerEntity,
    urlSystemSlug,
    currentSearch = '',
    aperture,
    ismStructures = [],
  } = input;

  const instrumentAperture = aperture ?? resolveGalacticInstrumentAperture({
    cameraState, corpus, focusedEntity, centerEntity, urlSystemSlug, maxActiveEntities: input.maxActiveEntities,
  });

  const { focusedSystemId, focusedSystemName, focusedSystemCoords, focusedSysSlug } =
    resolveNeighbourhoodFocusContext(focusedEntity, urlSystemSlug, corpus);

  const focusedTargetKey = focusedEntity ? focusedEntity.id : (urlSystemSlug ?? undefined);
  const focusedTargetSlug = focusedTargetKey ? toUrlSlug(focusedTargetKey) : undefined;
  const matchedFocusedIsm = focusedTargetKey !== undefined
    ? ismStructures.find((s) =>
        s.id === focusedTargetKey || s.slug === focusedTargetKey ||
        (focusedTargetSlug !== undefined && (s.slug === focusedTargetSlug || toUrlSlug(s.id) === focusedTargetSlug)),
      )
    : undefined;

  const effectiveFocusedSystemId = matchedFocusedIsm ? undefined : focusedSystemId;
  const effectiveFocusedSystemName = matchedFocusedIsm ? undefined : focusedSystemName;
  const effectiveFocusedSysSlug = matchedFocusedIsm ? undefined : focusedSysSlug;
  const focusedReferenceCoords = matchedFocusedIsm
    ? (focusedEntity ? (focusedSystemCoords ?? matchedFocusedIsm.positionPc) : matchedFocusedIsm.positionPc)
    : focusedSystemCoords;
  const hasFocusedTarget = Boolean(effectiveFocusedSystemId || matchedFocusedIsm);

  const selectedSet = new Set<string>();
  for (const sel of selectedEntities) {
    const matched = findFocusedEntryInCorpus(sel.id, corpus);
    const sysId = matched?.s ?? sel.id;
    selectedSet.add(sysId);
    selectedSet.add(toUrlSlug(sysId));
    selectedSet.add(sel.id);
    selectedSet.add(toUrlSlug(sel.id));
  }

  const candidateMap = new Map<string, {
    readonly id: string;
    readonly name: string;
    readonly coordinatesPc: readonly [number, number, number];
    readonly entry: CompactSearchEntry;
  }>();
  for (const id of instrumentAperture.apertureIds) {
    const sysSlug = instrumentAperture.systemsById.has(id) ? id : toUrlSlug(id);
    const sysData = instrumentAperture.systemsById.get(sysSlug);
    if (sysData) candidateMap.set(sysSlug, sysData);
  }

  const referenceOrigin = focusedReferenceCoords ?? instrumentAperture.centerCoordinatesPc;
  const sortDistanceById = new Map<string, number>();
  const systems: NeighbourhoodBodySystemItem[] = [];

  for (const [sysSlug, sysData] of candidateMap.entries()) {
    const rawTier = deriveEntityTier(sysSlug, {
      focusedId: effectiveFocusedSysSlug ?? null, selectedIds: selectedSet, apertureIds: instrumentAperture.apertureIds,
    });
    const tier = rawTier === 'passive' && (sysData.id === effectiveFocusedSystemId || selectedSet.has(sysData.id))
      ? deriveEntityTier(sysData.id, {
          focusedId: effectiveFocusedSystemId ?? null, selectedIds: selectedSet, apertureIds: instrumentAperture.apertureIds,
        })
      : rawTier;
    if (tier === 'passive') continue;

    const entry = sysData.entry;
    const reticleType = resolveReticleType(entry);
    const spectralType = entry.m?.[1] && entry.m[1] !== 'Unknown' ? entry.m[1] : undefined;
    const starTypeGuideHref = spectralType ? buildStarTypeGuideHref(spectralType) : undefined;
    const planetCount = entry.m?.[2] ?? (entry.b
      ? (entry.b[0] ?? 0) + (entry.b[1] ?? 0) + (entry.b[2] ?? 0) + (entry.b[3] ?? 0)
      : 0);
    const hasHabitableCandidate = Boolean(entry.m?.[3] === 1 || entry.z === 1 || (entry.g !== undefined && (entry.g & 16) !== 0));
    const habitableZoneGuideHref = hasHabitableCandidate ? buildTagNeighbourhoodHref('HabitableCandidate') : undefined;
    const hazards = decodeSystemHazards(entry.H ?? 0);
    const hazardCount = hazards.length;
    const hazardSummaryLabel = hazardCount <= 0 ? '0 hazards' : `${hazardCount} ${hazardCount === 1 ? 'hazard' : 'hazards'}`;
    const hasCriticalHazard = hazards.some((h) => h.severity === 'critical');

    const rawSortDist = computeEuclideanDistance3D(referenceOrigin, sysData.coordinatesPc).distance;
    sortDistanceById.set(sysData.id, rawSortDist);

    const distanceFromFocusPc = hasFocusedTarget && focusedReferenceCoords ? roundPc(rawSortDist) : undefined;
    const distanceFromFocusLy = distanceFromFocusPc !== undefined
      ? Math.round(distanceFromFocusPc * PARSEC_TO_LY * 10) / 10
      : undefined;
    const distanceGuideHref = distanceFromFocusPc !== undefined
      ? buildMetricGuideHref('distance', sysData.id)
      : undefined;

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

  systems.sort(compareByDistThenName(sortDistanceById));

  const overlappingIsmStructures = extractOverlappingIsmStructures({
    centerCoordinatesPc: instrumentAperture.centerCoordinatesPc,
    referenceCoordinatesPc: referenceOrigin,
    apertureRadiusPc: instrumentAperture.apertureRadiusPc,
    ismStructures,
    focusedEntityId: matchedFocusedIsm?.id ?? focusedEntity?.id ?? effectiveFocusedSystemId,
    selectedEntityIds: selectedSet,
    currentSearch,
  });

  return {
    scope: 'neighbourhood',
    centerId: instrumentAperture.centerId,
    centerName: instrumentAperture.centerName,
    centerCoordinatesPc: instrumentAperture.centerCoordinatesPc,
    apertureRadiusPc: instrumentAperture.apertureRadiusPc,
    apertureRadiusLy: instrumentAperture.apertureRadiusLy,
    ...(effectiveFocusedSystemId ? { focusedSystemId: effectiveFocusedSystemId } : {}),
    ...(effectiveFocusedSystemName ? { focusedSystemName: effectiveFocusedSystemName } : {}),
    ...(selectedEntities.length > 0 ? { selectedEntityIds: selectedEntities.map((e) => e.id) } : {}),
    hoveredEntityId: hoveredEntityId ?? null,
    systems,
    ismStructures: overlappingIsmStructures,
  };
}
