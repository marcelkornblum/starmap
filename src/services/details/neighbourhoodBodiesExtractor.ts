import { deriveEntityTier } from '../../utils/spatialMath';
import {
  PARSEC_TO_LY,
  computeEuclideanDistance3D,
} from '../../utils/transitDynamics';
import type { CompactSearchEntry } from '../../utils/compactDataTypes';
import type { IsmStructureRecord } from '../../types/ismOverlay';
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
import { decodeSystemHazards } from './detailsHazards';
import { buildNeighbourhoodSystemNavigationHref } from './detailsNavigation';
import { resolveGalacticInstrumentAperture } from './galacticAperture';
import { resolveNeighbourhoodFocusContext } from './neighbourhoodFocusResolver';
import type {
  NeighbourhoodBodiesSummary,
  NeighbourhoodBodyIsmItem,
  NeighbourhoodBodySystemItem,
} from './detailsHierarchyTypes';
import type { ExtractNeighbourhoodBodiesInput } from './detailsNavigationTypes';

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
  if (!Number.isFinite(apertureRadiusPc) || apertureRadiusPc <= 0) {
    return false;
  }
  const effectiveStructureRadius =
    Number.isFinite(structureRadiusPc) && structureRadiusPc > 0
      ? structureRadiusPc
      : 0;
  const dx = positionPc[0] - centerPc[0];
  const dy = positionPc[1] - centerPc[1];
  const dz = positionPc[2] - centerPc[2];
  const combinedRadius = apertureRadiusPc + effectiveStructureRadius;
  return dx * dx + dy * dy + dz * dz <= combinedRadius * combinedRadius;
}

export interface ExtractOverlappingIsmStructuresInput {
  readonly centerCoordinatesPc: readonly [number, number, number];
  readonly referenceCoordinatesPc: readonly [number, number, number];
  readonly apertureRadiusPc: number;
  readonly ismStructures: readonly IsmStructureRecord[];
  readonly focusedEntityId?: string;
  readonly currentSearch?: string;
}

/**
 * Extracts and sorts ISM clouds and cavities overlapping the live instrument aperture,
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
    currentSearch = '',
  } = params;

  if (
    ismStructures.length === 0 ||
    !Number.isFinite(apertureRadiusPc) ||
    apertureRadiusPc <= 0
  ) {
    return [];
  }

  const items: NeighbourhoodBodyIsmItem[] = [];
  const rawDistById = new Map<string, number>();

  for (let i = 0; i < ismStructures.length; i++) {
    const structure = ismStructures[i];
    if (
      !structure ||
      !isIsmSphereIntersectingAperture(
        centerCoordinatesPc,
        apertureRadiusPc,
        structure.positionPc,
        structure.radiusPc,
      )
    ) {
      continue;
    }

    const rawDist = computeEuclideanDistance3D(
      referenceCoordinatesPc,
      structure.positionPc,
    ).distance;
    rawDistById.set(structure.id, rawDist);

    const distancePc = Math.round(rawDist * 100) / 100;
    items.push({
      id: structure.id,
      slug: structure.slug,
      name: structure.name,
      kind: structure.kind,
      confidence: structure.confidence,
      distancePc,
      radiusPc: structure.radiusPc,
      href: buildNeighbourhoodSystemNavigationHref(structure.slug, currentSearch),
      isFocused:
        focusedEntityId !== undefined &&
        (focusedEntityId === structure.id || focusedEntityId === structure.slug),
    });
  }

  items.sort((a, b) => {
    const distA = rawDistById.get(a.id) ?? 0;
    const distB = rawDistById.get(b.id) ?? 0;
    if (Math.abs(distA - distB) > 1e-5) {
      return distA - distB;
    }
    return a.name < b.name ? -1 : a.name > b.name ? 1 : 0;
  });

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

  const instrumentAperture =
    aperture ??
    resolveGalacticInstrumentAperture({
      cameraState,
      corpus,
      focusedEntity,
      centerEntity,
      urlSystemSlug,
      maxActiveEntities: input.maxActiveEntities,
    });

  const {
    focusedSystemId,
    focusedSystemName,
    focusedSystemCoords,
    focusedSysSlug,
  } = resolveNeighbourhoodFocusContext(focusedEntity, urlSystemSlug, corpus);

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
    const spectralType =
      entry.m?.[1] && entry.m[1] !== 'Unknown' ? entry.m[1] : undefined;
    const starTypeGuideHref = spectralType
      ? buildStarTypeGuideHref(spectralType)
      : undefined;
    const planetCount =
      entry.m?.[2] ??
      (entry.b
        ? (entry.b[0] ?? 0) +
          (entry.b[1] ?? 0) +
          (entry.b[2] ?? 0) +
          (entry.b[3] ?? 0)
        : 0);
    const hasHabitableCandidate = Boolean(
      entry.m?.[3] === 1 ||
        entry.z === 1 ||
        (entry.g !== undefined && (entry.g & 16) !== 0),
    );
    const habitableZoneGuideHref = hasHabitableCandidate
      ? buildTagNeighbourhoodHref('HabitableCandidate')
      : undefined;

    const hazards = decodeSystemHazards(entry.H ?? 0);
    const hazardCount = hazards.length;
    const hazardSummaryLabel =
      hazardCount <= 0
        ? '0 hazards'
        : `${hazardCount} ${hazardCount === 1 ? 'hazard' : 'hazards'}`;
    const hasCriticalHazard = hazards.some((h) => h.severity === 'critical');

    const rawSortDist = computeEuclideanDistance3D(
      referenceOrigin,
      sysData.coordinatesPc,
    ).distance;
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

  const overlappingIsmStructures = extractOverlappingIsmStructures({
    centerCoordinatesPc: instrumentAperture.centerCoordinatesPc,
    referenceCoordinatesPc: referenceOrigin,
    apertureRadiusPc: instrumentAperture.apertureRadiusPc,
    ismStructures,
    focusedEntityId: focusedEntity?.id ?? focusedSystemId,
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
    ...(selectedEntities.length > 0
      ? { selectedEntityIds: selectedEntities.map((e) => e.id) }
      : {}),
    hoveredEntityId: hoveredEntityId ?? null,
    systems,
    ismStructures: overlappingIsmStructures,
  };
}
