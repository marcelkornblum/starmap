import { SOL_REFERENCE_TARGET } from '../../config/referenceTargets';
import { MACRO_GALAXY_FRAME } from '../../config/referenceFrames';
import type { SearchCategoryKey } from '../../types/search';
import { toUrlSlug } from '../../utils/datasetLayerSlugs';
import type { SpatialScale } from '../../utils/referenceFrameOrientation';
import {
  computeBoundingSphereFraming,
  type SearchFramingBoundsOptions,
} from '../../utils/searchFraming';
import type { SearchTargetView } from './searchTypes';

const CO_LOCATED_EPSILON_PC = 1e-4;
const CO_LOCATED_EPSILON_KPC = 1e-5;
export const DEFAULT_SINGLE_RESULT_DISTANCE_KPC = 10.5;

export interface SearchFramingPolicyOptions extends SearchFramingBoundsOptions {
  readonly currentScope?: SpatialScale;
}

export type SearchFramingAction =
  | { readonly kind: 'none' }
  | {
      readonly kind: 'enter-scale';
      readonly targetScope: 'system' | 'planet';
      readonly targetId: string;
      readonly href: string;
    }
  | {
      readonly kind: 'frame-neighbourhood';
      readonly target: [number, number, number];
      readonly distance: number;
      readonly direction?: [number, number, number];
      readonly up?: [number, number, number];
      readonly unlockOrthographic?: boolean;
      readonly matchCount: number;
    }
  | {
      readonly kind: 'frame-galaxy';
      readonly target: [number, number, number];
      readonly distance: number;
      readonly matchCount: number;
      readonly targetId?: string;
      readonly href: string;
    };

export interface SearchFramingItem {
  readonly id: string;
  readonly category: SearchCategoryKey;
  readonly entityKind: string;
  readonly href: string;
  readonly targetView?: SearchTargetView;
  readonly scale?: 'galaxy' | 'neighbourhood';
  readonly position?: readonly [number, number, number];
  readonly isSolarSystem?: boolean;
  readonly systemId?: string;
  readonly parentBodyId?: string;
}

function isGalaxyScaleItem(item: SearchFramingItem): boolean {
  return item.scale === 'galaxy' || item.targetView === 'galaxy';
}

function isFinitePosition(
  pos: readonly [number, number, number] | undefined,
): pos is readonly [number, number, number] {
  return (
    pos !== undefined &&
    Number.isFinite(pos[0]) &&
    Number.isFinite(pos[1]) &&
    Number.isFinite(pos[2])
  );
}

function resolveHierarchicalScaleAction(
  spatialMatches: readonly SearchFramingItem[],
  currentScope?: SpatialScale,
): SearchFramingAction | null {
  const firstSpatialMatch = spatialMatches[0];
  if (!firstSpatialMatch) {
    return null;
  }

  const allSolarSystem = spatialMatches.every((item) => item.isSolarSystem === true);
  const parentPlanetSlugs = spatialMatches.map((item) =>
    item.parentBodyId ? toUrlSlug(item.parentBodyId) : '',
  );
  const firstParentPlanet = parentPlanetSlugs[0];
  const sharesPlanet =
    Boolean(firstParentPlanet) &&
    parentPlanetSlugs.every((slug) => slug === firstParentPlanet);

  if (
    sharesPlanet &&
    firstParentPlanet &&
    (allSolarSystem || currentScope === 'system' || currentScope === 'planet')
  ) {
    if (spatialMatches.length === 1) {
      return {
        kind: 'enter-scale',
        targetScope: 'planet',
        targetId: firstSpatialMatch.id,
        href: firstSpatialMatch.href,
      };
    }
    return {
      kind: 'enter-scale',
      targetScope: 'planet',
      targetId: firstParentPlanet,
      href: `/planet/${encodeURIComponent(firstParentPlanet)}`,
    };
  }

  const allNonStarBodies = spatialMatches.every(
    (item) => item.entityKind !== 'star-system',
  );
  const defaultSolSlug = toUrlSlug(SOL_REFERENCE_TARGET.id);
  const systemSlugs = spatialMatches.map((item) => {
    if (item.systemId) {
      return toUrlSlug(item.systemId);
    }
    return item.isSolarSystem === true ? defaultSolSlug : '';
  });
  const firstSystemSlug = systemSlugs[0];
  const sharesSystem =
    Boolean(firstSystemSlug) &&
    systemSlugs.every((slug) => slug === firstSystemSlug);

  if (
    allNonStarBodies &&
    sharesSystem &&
    firstSystemSlug &&
    (allSolarSystem || currentScope === 'planet')
  ) {
    if (spatialMatches.length === 1) {
      const targetScope: 'system' | 'planet' =
        firstSpatialMatch.href.startsWith('/planet/') ||
        firstSpatialMatch.entityKind === 'moon'
          ? 'planet'
          : 'system';
      return {
        kind: 'enter-scale',
        targetScope,
        targetId: firstSpatialMatch.id,
        href: firstSpatialMatch.href,
      };
    }
    return {
      kind: 'enter-scale',
      targetScope: 'system',
      targetId: firstSystemSlug,
      href: `/system/${encodeURIComponent(firstSystemSlug)}`,
    };
  }

  return null;
}

/**
 * Extracts finite, co-location-deduplicated 3D positions from spatial framing items
 * for a single coordinate unit (`'galaxy'` in kpc or `'neighbourhood'` in pc), never mixing scales.
 */
export function extractUniqueSpatialPositions(
  items: readonly SearchFramingItem[],
  scale?: 'galaxy' | 'neighbourhood',
): [number, number, number][] {
  const firstSpatial = items.find((item) => item.category !== 'layers');
  const resolvedScale: 'galaxy' | 'neighbourhood' =
    scale ?? (firstSpatial && isGalaxyScaleItem(firstSpatial) ? 'galaxy' : 'neighbourhood');
  const epsilon =
    resolvedScale === 'galaxy' ? CO_LOCATED_EPSILON_KPC : CO_LOCATED_EPSILON_PC;
  const uniquePositions: [number, number, number][] = [];

  for (const item of items) {
    if (item.category === 'layers') {
      continue;
    }
    const itemIsGalaxy = isGalaxyScaleItem(item);
    if ((resolvedScale === 'galaxy') !== itemIsGalaxy) {
      continue;
    }

    let pos: readonly [number, number, number] | undefined;
    if (isFinitePosition(item.position)) {
      pos = item.position;
    } else if (resolvedScale === 'neighbourhood' && item.isSolarSystem === true) {
      pos = SOL_REFERENCE_TARGET.coordinatesPc;
    }

    if (!pos) {
      continue;
    }

    const isDuplicate = uniquePositions.some(
      (existing) =>
        Math.hypot(pos[0] - existing[0], pos[1] - existing[1], pos[2] - existing[2]) <=
        epsilon,
    );
    if (!isDuplicate) {
      uniquePositions.push([pos[0], pos[1], pos[2]]);
    }
  }

  return uniquePositions;
}

function resolveGalaxyFramingAction(
  galaxyMatches: readonly SearchFramingItem[],
  options?: SearchFramingPolicyOptions,
): SearchFramingAction {
  const uniquePositions = extractUniqueSpatialPositions(galaxyMatches, 'galaxy');
  const firstMatch = galaxyMatches[0];
  const firstPos = uniquePositions[0];
  if (!firstMatch || !firstPos) {
    return { kind: 'none' };
  }

  const minDistance = MACRO_GALAXY_FRAME.camera.minDistance;
  const maxDistance = MACRO_GALAXY_FRAME.camera.maxDistance;
  const singleDistance = Math.max(
    minDistance,
    Math.min(maxDistance, DEFAULT_SINGLE_RESULT_DISTANCE_KPC),
  );

  if (uniquePositions.length === 1) {
    return {
      kind: 'frame-galaxy',
      target: [firstPos[0], firstPos[1], firstPos[2]],
      distance: singleDistance,
      matchCount: 1,
      ...(galaxyMatches.length === 1 ? { targetId: firstMatch.id } : {}),
      href: galaxyMatches.length === 1 ? firstMatch.href : '/galaxy',
    };
  }

  const bounds = computeBoundingSphereFraming(uniquePositions, {
    ...options,
    fovDeg: MACRO_GALAXY_FRAME.camera.baseFov,
    minDistance,
    maxDistance,
  });
  if (!bounds) {
    return { kind: 'none' };
  }

  return {
    kind: 'frame-galaxy',
    target: bounds.target,
    distance: bounds.distance,
    matchCount: uniquePositions.length,
    href: '/galaxy',
  };
}

/**
 * Resolves the settled-typing camera/navigation framing action for an untruncated search
 * match list, using Lowest-Common-Container scale resolution, macro-galaxy framing, or
 * galactic bounding sphere (`FS-003`).
 */
export function resolveSearchFramingAction(
  fullMatches: readonly SearchFramingItem[],
  options?: SearchFramingPolicyOptions,
): SearchFramingAction {
  const spatialMatches = fullMatches.filter((item) => item.category !== 'layers');
  const galaxyMatches = spatialMatches.filter(isGalaxyScaleItem);
  const firstSpatial = spatialMatches[0];
  const shouldFrameGalaxy =
    galaxyMatches.length > 0 &&
    (options?.currentScope === 'galaxy' ||
      galaxyMatches.length === spatialMatches.length ||
      (firstSpatial !== undefined && isGalaxyScaleItem(firstSpatial)));

  if (shouldFrameGalaxy) {
    return resolveGalaxyFramingAction(galaxyMatches, options);
  }

  const neighbourhoodMatches = spatialMatches.filter((item) => !isGalaxyScaleItem(item));
  const hierarchicalAction = resolveHierarchicalScaleAction(
    neighbourhoodMatches,
    options?.currentScope,
  );
  if (hierarchicalAction) {
    return hierarchicalAction;
  }

  const uniquePositions = extractUniqueSpatialPositions(
    neighbourhoodMatches,
    'neighbourhood',
  );

  const bounds = computeBoundingSphereFraming(uniquePositions, options);
  if (!bounds) {
    return { kind: 'none' };
  }

  return {
    kind: 'frame-neighbourhood',
    target: bounds.target,
    distance: bounds.distance,
    matchCount: uniquePositions.length,
  };
}
