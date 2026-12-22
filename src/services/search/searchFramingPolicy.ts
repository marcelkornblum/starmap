import { NEIGHBOURHOOD_HORIZON_CEILING_PC } from '../../config/galaxyPoseConstants';
import { MACRO_GALAXY_FRAME } from '../../config/referenceFrames';
import { SOL_REFERENCE_TARGET } from '../../config/referenceTargets';
import type { SearchCategoryKey } from '../../types/search';
import { toUrlSlug } from '../../utils/datasetLayerSlugs';
import {
  scaleScalarDataToWorld,
  scaleScalarWorldToData,
  scaleTupleDataToWorld,
} from '../../utils/frameScale';
import type { SpatialScale } from '../../utils/referenceFrameOrientation';
import {
  DEFAULT_GALAXY_SINGLE_RESULT_DISTANCE_PC,
  MIN_GALAXY_SEARCH_FRAMING_DISTANCE_PC,
  computeBoundingSphereFraming,
  type SearchFramingBoundsOptions,
} from '../../utils/searchFraming';

const CO_LOCATED_EPSILON_PC = 1e-4;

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
      readonly kind: 'frame-galaxy';
      readonly target: [number, number, number];
      readonly distance: number;
      readonly matchCount: number;
    }
  | {
      readonly kind: 'frame-neighbourhood';
      readonly target: [number, number, number];
      readonly distance: number;
      readonly direction?: [number, number, number];
      readonly up?: [number, number, number];
      readonly unlockOrthographic?: boolean;
      readonly matchCount: number;
    };

export interface SearchFramingItem {
  readonly id: string;
  readonly category: SearchCategoryKey;
  readonly entityKind: string;
  readonly href: string;
  readonly position?: readonly [number, number, number];
  readonly isSolarSystem?: boolean;
  readonly systemId?: string;
  readonly parentBodyId?: string;
}

type ClassifiedItemScale =
  | { readonly kind: 'unresolved' }
  | {
      readonly kind: 'resolved';
      readonly scale: 'planet';
      readonly parentPlanetSlug: string;
      readonly hostSystemSlug: string;
    }
  | {
      readonly kind: 'resolved';
      readonly scale: 'system';
      readonly hostSystemSlug: string;
    }
  | { readonly kind: 'resolved'; readonly scale: 'neighbourhood' | 'galaxy' };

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

function resolveHostSystemSlug(item: SearchFramingItem, solSlug: string): string {
  if (item.systemId) return toUrlSlug(item.systemId);
  return item.isSolarSystem === true ? solSlug : '';
}

function classifyNaturalScale(item: SearchFramingItem, solSlug: string): ClassifiedItemScale {
  if (item.category === 'structures') {
    if (!isFinitePosition(item.position)) return { kind: 'unresolved' };
    const distPc = Math.hypot(item.position[0], item.position[1], item.position[2]);
    return {
      kind: 'resolved',
      scale: distPc <= NEIGHBOURHOOD_HORIZON_CEILING_PC ? 'neighbourhood' : 'galaxy',
    };
  }

  if (item.entityKind === 'star-system' || item.category === 'stars') {
    const pos = isFinitePosition(item.position)
      ? item.position
      : item.isSolarSystem === true
        ? SOL_REFERENCE_TARGET.coordinatesPc
        : undefined;
    return pos ? { kind: 'resolved', scale: 'neighbourhood' } : { kind: 'unresolved' };
  }

  const isPlanetarySatellite =
    (item.entityKind === 'moon' || item.entityKind === 'ring' || item.href.startsWith('/planet/')) &&
    Boolean(item.parentBodyId);
  if (isPlanetarySatellite && item.parentBodyId) {
    const parentPlanetSlug = toUrlSlug(item.parentBodyId);
    if (!parentPlanetSlug) return { kind: 'unresolved' };
    return {
      kind: 'resolved',
      scale: 'planet',
      parentPlanetSlug,
      hostSystemSlug: resolveHostSystemSlug(item, solSlug),
    };
  }

  if (item.entityKind !== 'star-system' && item.category !== 'layers') {
    const hostSystemSlug = resolveHostSystemSlug(item, solSlug);
    if (!hostSystemSlug) return { kind: 'unresolved' };
    return { kind: 'resolved', scale: 'system', hostSystemSlug };
  }

  return { kind: 'unresolved' };
}

function frameInGalaxy(
  items: readonly SearchFramingItem[],
  options?: SearchFramingPolicyOptions,
): SearchFramingAction {
  const uniquePositions = extractUniqueSpatialPositions(items);
  const bounds = computeBoundingSphereFraming(uniquePositions, {
    ...options,
    fovDeg: options?.fovDeg ?? MACRO_GALAXY_FRAME.camera.baseFov,
    minDistance: options?.minDistance ?? MIN_GALAXY_SEARCH_FRAMING_DISTANCE_PC,
    singleResultDistance:
      options?.singleResultDistance ?? DEFAULT_GALAXY_SINGLE_RESULT_DISTANCE_PC,
    maxDistance: scaleScalarWorldToData(MACRO_GALAXY_FRAME.camera.maxDistance, MACRO_GALAXY_FRAME),
  });
  if (!bounds) return { kind: 'none' };
  return {
    kind: 'frame-galaxy',
    target: scaleTupleDataToWorld(bounds.target, MACRO_GALAXY_FRAME),
    distance: scaleScalarDataToWorld(bounds.distance, MACRO_GALAXY_FRAME),
    matchCount: uniquePositions.length,
  };
}

function frameInNeighbourhood(
  items: readonly SearchFramingItem[],
  options?: SearchFramingPolicyOptions,
): SearchFramingAction {
  const uniquePositions = extractUniqueSpatialPositions(items);
  const bounds = computeBoundingSphereFraming(uniquePositions, options);
  if (!bounds) return { kind: 'none' };
  return {
    kind: 'frame-neighbourhood',
    target: bounds.target,
    distance: bounds.distance,
    matchCount: uniquePositions.length,
  };
}

/**
 * Extracts finite, co-location-deduplicated 3D parsec positions from spatial framing items.
 */
export function extractUniqueSpatialPositions(
  items: readonly SearchFramingItem[],
): [number, number, number][] {
  const uniquePositions: [number, number, number][] = [];

  for (const item of items) {
    if (item.category === 'layers') {
      continue;
    }

    let pos: readonly [number, number, number] | undefined;
    if (isFinitePosition(item.position)) {
      pos = item.position;
    } else if (item.isSolarSystem === true) {
      pos = SOL_REFERENCE_TARGET.coordinatesPc;
    }

    if (!pos) {
      continue;
    }

    const isDuplicate = uniquePositions.some(
      (existing) =>
        Math.hypot(pos[0] - existing[0], pos[1] - existing[1], pos[2] - existing[2]) <=
        CO_LOCATED_EPSILON_PC,
    );
    if (!isDuplicate) {
      uniquePositions.push([pos[0], pos[1], pos[2]]);
    }
  }

  return uniquePositions;
}

/**
 * Unified 4-scale outermost-natural-scale search framing policy (`planet < system < neighbourhood < galaxy`).
 * Uses synchronous fields already in hand; if any result is unresolved, frames resolvable positions
 * at `currentScope` without navigating.
 */
export function resolveSearchFramingAction(
  fullMatches: readonly SearchFramingItem[],
  options?: SearchFramingPolicyOptions,
): SearchFramingAction {
  const spatialMatches = fullMatches.filter((item) => item.category !== 'layers');
  const firstMatch = spatialMatches[0];
  if (!firstMatch) {
    return { kind: 'none' };
  }

  const solSlug = toUrlSlug(SOL_REFERENCE_TARGET.id);
  const classified = spatialMatches.map((item) => classifyNaturalScale(item, solSlug));

  if (classified.some((entry) => entry.kind === 'unresolved')) {
    if (options?.currentScope === 'galaxy') return frameInGalaxy(fullMatches, options);
    if (options?.currentScope === 'system' || options?.currentScope === 'planet') {
      return { kind: 'none' };
    }
    return frameInNeighbourhood(fullMatches, options);
  }

  const resolved = classified as readonly Exclude<ClassifiedItemScale, { kind: 'unresolved' }>[];
  if (resolved.some((entry) => entry.scale === 'galaxy')) {
    return frameInGalaxy(fullMatches, options);
  }
  if (resolved.some((entry) => entry.scale === 'neighbourhood')) {
    return frameInNeighbourhood(fullMatches, options);
  }

  const allPlanet = resolved.every(
    (entry): entry is Extract<ClassifiedItemScale, { scale: 'planet' }> => entry.scale === 'planet',
  );
  if (allPlanet) {
    const firstParentSlug = resolved[0]?.parentPlanetSlug ?? '';
    if (firstParentSlug && resolved.every((entry) => entry.parentPlanetSlug === firstParentSlug)) {
      if (spatialMatches.length === 1) {
        return {
          kind: 'enter-scale',
          targetScope: 'planet',
          targetId: firstMatch.id,
          href: firstMatch.href,
        };
      }
      return {
        kind: 'enter-scale',
        targetScope: 'planet',
        targetId: firstParentSlug,
        href: `/planet/${encodeURIComponent(firstParentSlug)}`,
      };
    }
  }

  const firstSystemSlug =
    resolved[0] && 'hostSystemSlug' in resolved[0] ? resolved[0].hostSystemSlug : '';
  const allShareSystem =
    Boolean(firstSystemSlug) &&
    resolved.every(
      (entry) => 'hostSystemSlug' in entry && entry.hostSystemSlug === firstSystemSlug,
    );
  if (allShareSystem) {
    if (spatialMatches.length === 1) {
      const targetScope: 'system' | 'planet' =
        resolved[0]?.scale === 'planet' ? 'planet' : 'system';
      return {
        kind: 'enter-scale',
        targetScope,
        targetId: firstMatch.id,
        href: firstMatch.href,
      };
    }
    return {
      kind: 'enter-scale',
      targetScope: 'system',
      targetId: firstSystemSlug,
      href: `/system/${encodeURIComponent(firstSystemSlug)}`,
    };
  }

  return frameInNeighbourhood(fullMatches, options);
}
