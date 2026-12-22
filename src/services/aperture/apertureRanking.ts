import { intersectsSphereAabb } from '../../utils/spatialHash';
import { getApertureActiveCutoff } from '../deviceTierService';
import {
  computeCandidateClosestPoint,
  computeInApertureAnchorPosition,
} from './apertureGeometry';
import { getCandidateItems, isApertureSpatialIndex } from './apertureSpatialIndex';
import type {
  ApertureCandidate,
  ApertureCandidateSource,
  ApertureEvaluationResult,
  ApertureRankingScratchBuffer,
  MutableRankedApertureItem,
  RankedApertureItem,
} from './apertureTypes';

export const LANDMARK_PROMINENCE_WEIGHT = 2.5;
export const MIN_PROMINENCE_RADIUS = 1e-4;

const EMPTY_RANKED_ITEMS: readonly RankedApertureItem[] = Object.freeze([]);
const EMPTY_ORDERED_IDS: readonly string[] = Object.freeze([]);

/** Input parameters for unit-agnostic aperture ranking. */
export interface RankApertureCandidatesOptions {
  readonly source: ApertureCandidateSource;
  readonly focus: readonly [number, number, number];
  readonly apertureRadius: number;
  readonly viewportWidthPx: number;
  readonly maxActiveEntities?: number;
  readonly scratch?: ApertureRankingScratchBuffer;
}

/** Computes angular-prominence score with landmark weight boost. */
export function computeAngularProminenceScore(
  characteristicRadius: number,
  distanceToFocus: number,
  isLandmark: boolean,
): number {
  const safeRadius = Number.isFinite(characteristicRadius) && characteristicRadius > 0 ? characteristicRadius : 0;
  const effRadius = Math.max(safeRadius, MIN_PROMINENCE_RADIUS);
  const safeDist = Number.isFinite(distanceToFocus) && distanceToFocus >= 0 ? distanceToFocus : effRadius;
  return (effRadius / Math.max(safeDist, effRadius)) * (isLandmark ? LANDMARK_PROMINENCE_WEIGHT : 1.0);
}

function compareRankedItems(a: RankedApertureItem, b: RankedApertureItem): number {
  if (a.distanceSq !== b.distanceSq) return a.distanceSq - b.distanceSq;
  if (a.centerDistanceSq !== b.centerDistanceSq) return a.centerDistanceSq - b.centerDistanceSq;
  if (a.item.isLandmark !== b.item.isLandmark) return a.item.isLandmark ? -1 : 1;
  if (a.item.confidenceCode !== b.item.confidenceCode) return b.item.confidenceCode - a.item.confidenceCode;
  return a.item.id < b.item.id ? -1 : a.item.id > b.item.id ? 1 : 0;
}

/** Allocates a reusable scratch buffer for zero-allocation per-frame aperture ranking. */
export function createApertureRankingScratch(): ApertureRankingScratchBuffer {
  return {
    candidateIndices: [],
    intersectingIndices: [],
    intersectingDistSq: [],
    intersectingClosest: [],
    closestPoint: [0, 0, 0],
    anchorPoint: [0, 0, 0],
    rankedPool: [],
    rankedItems: [],
    orderedIds: [],
    result: {
      rankedItems: EMPTY_RANKED_ITEMS,
      orderedIds: EMPTY_ORDERED_IDS,
      totalInApertureCount: 0,
      effectiveCutoff: 0,
    },
  };
}

const defaultScratch = createApertureRankingScratch();

function insertionSortRankedItems(items: MutableRankedApertureItem[], count: number): void {
  for (let i = 1; i < count; i++) {
    const key = items[i];
    if (!key) continue;
    let j = i - 1;
    while (j >= 0) {
      const curr = items[j];
      if (!curr || compareRankedItems(curr, key) <= 0) break;
      items[j + 1] = curr;
      j -= 1;
    }
    items[j + 1] = key;
  }
}

function collectBroadphaseIndices(
  source: ApertureCandidateSource,
  focus: readonly [number, number, number],
  apertureRadius: number,
  outIndices: number[],
): number {
  if (isApertureSpatialIndex(source)) {
    return source.queryAabbOverlappingSphereIndices(focus, apertureRadius, outIndices);
  }
  const radiusSq = apertureRadius * apertureRadius;
  const [fx, fy, fz] = focus;
  let count = 0;
  for (let i = 0; i < source.length; i++) {
    const item = source[i];
    if (!item) continue;
    if (item.geometry.kind === 'point') {
      const dx = item.position[0] - fx, dy = item.position[1] - fy, dz = item.position[2] - fz;
      if (dx * dx + dy * dy + dz * dz > radiusSq) continue;
    } else if (!intersectsSphereAabb(fx, fy, fz, radiusSq, item.aabb)) {
      continue;
    }
    outIndices[count] = i;
    count += 1;
  }
  outIndices.length = count;
  return count;
}

/** Materialises an immutable snapshot clone from a scratch evaluation result prior to store commit. */
export function cloneApertureEvaluation(evaluation: ApertureEvaluationResult): ApertureEvaluationResult {
  if (evaluation.rankedItems.length === 0) {
    return {
      rankedItems: EMPTY_RANKED_ITEMS,
      orderedIds: EMPTY_ORDERED_IDS,
      totalInApertureCount: evaluation.totalInApertureCount,
      effectiveCutoff: evaluation.effectiveCutoff,
    };
  }
  const rankedItems: RankedApertureItem[] = [];
  const orderedIds: string[] = [];
  for (let i = 0; i < evaluation.rankedItems.length; i++) {
    const r = evaluation.rankedItems[i];
    if (!r) continue;
    rankedItems.push({
      item: r.item,
      distanceSq: r.distanceSq,
      centerDistanceSq: r.centerDistanceSq,
      distanceToFocus: r.distanceToFocus,
      anchorPosition: [r.anchorPosition[0], r.anchorPosition[1], r.anchorPosition[2]],
      isAnchorClamped: r.isAnchorClamped,
      score: r.score,
    });
    orderedIds.push(r.item.id);
  }
  return {
    rankedItems,
    orderedIds,
    totalInApertureCount: evaluation.totalInApertureCount,
    effectiveCutoff: evaluation.effectiveCutoff,
  };
}

/**
 * Evaluates closest-point volume overlap (centre-in-sphere `dSq <= rSq` for points),
 * enforces the all-or-nothing viewport-width cutoff, and ranks active candidates deterministically.
 */
export function rankApertureCandidates(
  options: RankApertureCandidatesOptions,
): ApertureEvaluationResult {
  const { source, focus, apertureRadius, viewportWidthPx } = options;
  const scratch = options.scratch ?? defaultScratch;
  const rawMax =
    options.maxActiveEntities !== undefined && Number.isFinite(options.maxActiveEntities)
      ? options.maxActiveEntities
      : getApertureActiveCutoff(viewportWidthPx);
  const effectiveCutoff = Math.max(0, rawMax);
  const safeAperture = Number.isFinite(apertureRadius) && apertureRadius >= 0 ? apertureRadius : 0;
  const apertureRadiusSq = safeAperture * safeAperture;
  const items: readonly ApertureCandidate[] = getCandidateItems(source);
  const broadphaseCount = collectBroadphaseIndices(source, focus, safeAperture, scratch.candidateIndices);

  let totalInApertureCount = 0;
  for (let i = 0; i < broadphaseCount; i++) {
    const idx = scratch.candidateIndices[i];
    if (idx === undefined) continue;
    const item = items[idx];
    if (!item) continue;
    const dNearSq = computeCandidateClosestPoint(item, focus, scratch.closestPoint);
    if (dNearSq <= apertureRadiusSq) {
      scratch.intersectingIndices[totalInApertureCount] = idx;
      scratch.intersectingDistSq[totalInApertureCount] = dNearSq;
      const base = totalInApertureCount * 3;
      scratch.intersectingClosest[base] = scratch.closestPoint[0];
      scratch.intersectingClosest[base + 1] = scratch.closestPoint[1];
      scratch.intersectingClosest[base + 2] = scratch.closestPoint[2];
      totalInApertureCount += 1;
    }
  }

  if (effectiveCutoff === 0 || totalInApertureCount === 0 || totalInApertureCount > effectiveCutoff) {
    scratch.result.rankedItems = EMPTY_RANKED_ITEMS;
    scratch.result.orderedIds = EMPTY_ORDERED_IDS;
    scratch.result.totalInApertureCount = totalInApertureCount;
    scratch.result.effectiveCutoff = effectiveCutoff;
    return options.scratch
      ? scratch.result
      : {
          rankedItems: EMPTY_RANKED_ITEMS,
          orderedIds: EMPTY_ORDERED_IDS,
          totalInApertureCount,
          effectiveCutoff,
        };
  }

  let rankedCount = 0;
  for (let i = 0; i < totalInApertureCount; i++) {
    const idx = scratch.intersectingIndices[i];
    const item = idx !== undefined ? items[idx] : undefined;
    if (!item) continue;
    const dNearSq = scratch.intersectingDistSq[i] ?? 0;
    let isAnchorClamped = false;
    if (item.geometry.kind === 'point') {
      scratch.anchorPoint[0] = item.position[0];
      scratch.anchorPoint[1] = item.position[1];
      scratch.anchorPoint[2] = item.position[2];
    } else {
      const base = i * 3;
      scratch.closestPoint[0] = scratch.intersectingClosest[base] ?? item.position[0];
      scratch.closestPoint[1] = scratch.intersectingClosest[base + 1] ?? item.position[1];
      scratch.closestPoint[2] = scratch.intersectingClosest[base + 2] ?? item.position[2];
      isAnchorClamped = computeInApertureAnchorPosition(
        item.position,
        scratch.closestPoint,
        focus,
        safeAperture,
        scratch.anchorPoint,
      );
    }
    const dcx = item.position[0] - focus[0], dcy = item.position[1] - focus[1], dcz = item.position[2] - focus[2];
    const centerDistanceSq = dcx * dcx + dcy * dcy + dcz * dcz;
    const distanceToFocus = Math.sqrt(dNearSq);
    let slot = scratch.rankedPool[rankedCount];
    if (!slot) {
      slot = {
        item,
        distanceSq: 0,
        centerDistanceSq: 0,
        distanceToFocus: 0,
        anchorPosition: [0, 0, 0],
        isAnchorClamped: false,
        score: 0,
      };
      scratch.rankedPool[rankedCount] = slot;
    }
    slot.item = item;
    slot.distanceSq = dNearSq;
    slot.centerDistanceSq = centerDistanceSq;
    slot.distanceToFocus = distanceToFocus;
    slot.anchorPosition[0] = scratch.anchorPoint[0];
    slot.anchorPosition[1] = scratch.anchorPoint[1];
    slot.anchorPosition[2] = scratch.anchorPoint[2];
    slot.isAnchorClamped = isAnchorClamped;
    slot.score = computeAngularProminenceScore(item.characteristicRadius, distanceToFocus, item.isLandmark);
    scratch.rankedItems[rankedCount] = slot;
    rankedCount += 1;
  }
  scratch.rankedItems.length = rankedCount;
  insertionSortRankedItems(scratch.rankedItems, rankedCount);
  for (let i = 0; i < rankedCount; i++) {
    const entry = scratch.rankedItems[i];
    if (entry) scratch.orderedIds[i] = entry.item.id;
  }
  scratch.orderedIds.length = rankedCount;
  scratch.result.rankedItems = scratch.rankedItems;
  scratch.result.orderedIds = scratch.orderedIds;
  scratch.result.totalInApertureCount = totalInApertureCount;
  scratch.result.effectiveCutoff = effectiveCutoff;
  return options.scratch ? scratch.result : cloneApertureEvaluation(scratch.result);
}
