import { getApertureActiveCutoff } from '../deviceTierService';
import { computeInApertureAnchorPosition, computeSpatialItemClosestPoint } from './galaxyAreaIntersection';
import type { GalaxySpatialHashGrid, GalaxySpatialIndexItem } from './galaxySpatialHash';

export const LANDMARK_PROMINENCE_WEIGHT = 2.5;
export const MIN_PROMINENCE_RADIUS_KPC = 1e-4;
export const THROTTLE_INTERVAL_MS = 100;

/** Scored aperture candidate returned by `rankGalaxyApertureCandidates`. */
export interface GalaxyRankedApertureItem {
  readonly item: GalaxySpatialIndexItem;
  readonly distanceSq: number;
  readonly centerDistanceSq: number;
  readonly distanceToFocusKpc: number;
  readonly anchorPosition: readonly [number, number, number];
  readonly isAnchorClamped: boolean;
  readonly score: number;
}

interface MutableRankedApertureItem {
  item: GalaxySpatialIndexItem;
  distanceSq: number;
  centerDistanceSq: number;
  distanceToFocusKpc: number;
  readonly anchorPosition: [number, number, number];
  isAnchorClamped: boolean;
  score: number;
}

/** Reusable scratch buffer enabling zero-allocation `rankGalaxyApertureCandidates` ticks. */
export interface GalaxyApertureScratchBuffer {
  readonly candidateIndices: number[];
  readonly intersectingIndices: number[];
  readonly intersectingDistSq: number[];
  readonly intersectingClosest: number[];
  readonly closestPoint: [number, number, number];
  readonly anchorPoint: [number, number, number];
  readonly rankedPool: MutableRankedApertureItem[];
  readonly rankedItems: MutableRankedApertureItem[];
  readonly orderedIds: string[];
  readonly result: { rankedItems: readonly GalaxyRankedApertureItem[]; orderedIds: readonly string[]; totalInApertureCount: number; effectiveCutoff: number };
}

/** Input parameters for querying and ranking active galactic aperture entities. */
export interface RankGalaxyApertureOptions {
  readonly grid: GalaxySpatialHashGrid;
  readonly focusKpc: readonly [number, number, number];
  readonly apertureRadiusKpc: number;
  readonly viewportWidthPx?: number;
  readonly maxActiveEntities?: number;
  readonly scratch?: GalaxyApertureScratchBuffer;
}

/** Deterministic ranked aperture selection for `/galaxy` and `/neighbourhood` ISM overlays. */
export interface GalaxyApertureEvaluationResult {
  readonly rankedItems: readonly GalaxyRankedApertureItem[];
  readonly orderedIds: readonly string[];
  readonly totalInApertureCount: number;
  readonly effectiveCutoff: number;
}

/** Computes angular-prominence score with landmark weight boost. */
export function computeAngularProminenceScore(
  characteristicRadiusKpc: number,
  distanceToFocusKpc: number,
  isLandmark: boolean,
): number {
  const safeRadius = Number.isFinite(characteristicRadiusKpc) && characteristicRadiusKpc > 0 ? characteristicRadiusKpc : 0;
  const effRadius = Math.max(safeRadius, MIN_PROMINENCE_RADIUS_KPC);
  const safeDist = Number.isFinite(distanceToFocusKpc) && distanceToFocusKpc >= 0 ? distanceToFocusKpc : effRadius;
  return (effRadius / Math.max(safeDist, effRadius)) * (isLandmark ? LANDMARK_PROMINENCE_WEIGHT : 1.0);
}

function compareScoredCandidates(a: GalaxyRankedApertureItem, b: GalaxyRankedApertureItem): number {
  if (a.distanceSq !== b.distanceSq) return a.distanceSq - b.distanceSq;
  if (a.centerDistanceSq !== b.centerDistanceSq) return a.centerDistanceSq - b.centerDistanceSq;
  if (a.item.isLandmark !== b.item.isLandmark) return a.item.isLandmark ? -1 : 1;
  if (a.item.confidenceCode !== b.item.confidenceCode) return b.item.confidenceCode - a.item.confidenceCode;
  return a.item.entityId < b.item.entityId ? -1 : a.item.entityId > b.item.entityId ? 1 : 0;
}

const EMPTY_RANKED_ITEMS: readonly GalaxyRankedApertureItem[] = Object.freeze([]);
const EMPTY_ORDERED_IDS: readonly string[] = Object.freeze([]);

/** Allocates a reusable scratch buffer for zero-allocation per-frame aperture ranking. */
export function createGalaxyApertureScratch(): GalaxyApertureScratchBuffer {
  return {
    candidateIndices: [], intersectingIndices: [], intersectingDistSq: [], intersectingClosest: [],
    closestPoint: [0, 0, 0], anchorPoint: [0, 0, 0], rankedPool: [], rankedItems: [], orderedIds: [],
    result: { rankedItems: EMPTY_RANKED_ITEMS, orderedIds: EMPTY_ORDERED_IDS, totalInApertureCount: 0, effectiveCutoff: 0 },
  };
}

const defaultScratch = createGalaxyApertureScratch();

function insertionSortRankedItems(items: MutableRankedApertureItem[], count: number): void {
  for (let i = 1; i < count; i++) {
    const key = items[i];
    if (!key) continue;
    let j = i - 1;
    while (j >= 0) {
      const curr = items[j];
      if (!curr || compareScoredCandidates(curr, key) <= 0) break;
      items[j + 1] = curr;
      j -= 1;
    }
    items[j + 1] = key;
  }
}

/** Materialises an immutable snapshot clone from a scratch evaluation result prior to store commit. */
export function cloneGalaxyApertureEvaluation(evaluation: GalaxyApertureEvaluationResult): GalaxyApertureEvaluationResult {
  if (evaluation.rankedItems.length === 0) {
    return { rankedItems: EMPTY_RANKED_ITEMS, orderedIds: EMPTY_ORDERED_IDS, totalInApertureCount: evaluation.totalInApertureCount, effectiveCutoff: evaluation.effectiveCutoff };
  }
  const rankedItems: GalaxyRankedApertureItem[] = [];
  const orderedIds: string[] = [];
  for (let i = 0; i < evaluation.rankedItems.length; i++) {
    const r = evaluation.rankedItems[i];
    if (!r) continue;
    rankedItems.push({
      item: r.item, distanceSq: r.distanceSq, centerDistanceSq: r.centerDistanceSq,
      distanceToFocusKpc: r.distanceToFocusKpc, anchorPosition: [r.anchorPosition[0], r.anchorPosition[1], r.anchorPosition[2]],
      isAnchorClamped: r.isAnchorClamped, score: r.score,
    });
    orderedIds.push(r.item.entityId);
  }
  return { rankedItems, orderedIds, totalInApertureCount: evaluation.totalInApertureCount, effectiveCutoff: evaluation.effectiveCutoff };
}

/** Queries broadphase AABB hits, tests exact 3D volume/shell overlap, and enforces the all-or-nothing cutoff. */
export function rankGalaxyApertureCandidates(options: RankGalaxyApertureOptions): GalaxyApertureEvaluationResult {
  const { grid, focusKpc, apertureRadiusKpc } = options;
  const scratch = options.scratch ?? defaultScratch;
  const effectiveCutoff = Math.max(0, options.maxActiveEntities ?? getApertureActiveCutoff(options.viewportWidthPx ?? 0));
  const safeAperture = Number.isFinite(apertureRadiusKpc) && apertureRadiusKpc >= 0 ? apertureRadiusKpc : 0;
  const apertureRadiusSq = safeAperture * safeAperture;
  const broadphaseCount = grid.queryAabbOverlappingSphereIndices(focusKpc, safeAperture, scratch.candidateIndices);

  let totalInApertureCount = 0;
  for (let i = 0; i < broadphaseCount; i++) {
    const idx = scratch.candidateIndices[i];
    if (idx === undefined) continue;
    const item = grid.items[idx];
    if (!item) continue;
    const dNearSq = computeSpatialItemClosestPoint(item, focusKpc, scratch.closestPoint);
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
    scratch.result.rankedItems = EMPTY_RANKED_ITEMS; scratch.result.orderedIds = EMPTY_ORDERED_IDS;
    scratch.result.totalInApertureCount = totalInApertureCount; scratch.result.effectiveCutoff = effectiveCutoff;
    return options.scratch
      ? scratch.result
      : { rankedItems: EMPTY_RANKED_ITEMS, orderedIds: EMPTY_ORDERED_IDS, totalInApertureCount, effectiveCutoff };
  }

  let rankedCount = 0;
  for (let i = 0; i < totalInApertureCount; i++) {
    const idx = scratch.intersectingIndices[i];
    const item = idx !== undefined ? grid.items[idx] : undefined;
    if (!item) continue;
    const dNearSq = scratch.intersectingDistSq[i] ?? 0;
    const base = i * 3;
    scratch.closestPoint[0] = scratch.intersectingClosest[base] ?? item.centerKpc[0];
    scratch.closestPoint[1] = scratch.intersectingClosest[base + 1] ?? item.centerKpc[1];
    scratch.closestPoint[2] = scratch.intersectingClosest[base + 2] ?? item.centerKpc[2];
    const isAnchorClamped = computeInApertureAnchorPosition(item.centerKpc, scratch.closestPoint, focusKpc, safeAperture, scratch.anchorPoint);
    const dcx = item.centerKpc[0] - focusKpc[0], dcy = item.centerKpc[1] - focusKpc[1], dcz = item.centerKpc[2] - focusKpc[2];
    const centerDistanceSq = dcx * dcx + dcy * dcy + dcz * dcz, distanceToFocusKpc = Math.sqrt(dNearSq);
    let slot = scratch.rankedPool[rankedCount];
    if (!slot) {
      slot = { item, distanceSq: 0, centerDistanceSq: 0, distanceToFocusKpc: 0, anchorPosition: [0, 0, 0], isAnchorClamped: false, score: 0 };
      scratch.rankedPool[rankedCount] = slot;
    }
    slot.item = item; slot.distanceSq = dNearSq; slot.centerDistanceSq = centerDistanceSq; slot.distanceToFocusKpc = distanceToFocusKpc;
    slot.anchorPosition[0] = scratch.anchorPoint[0]; slot.anchorPosition[1] = scratch.anchorPoint[1]; slot.anchorPosition[2] = scratch.anchorPoint[2];
    slot.isAnchorClamped = isAnchorClamped;
    slot.score = computeAngularProminenceScore(item.characteristicRadiusKpc, distanceToFocusKpc, item.isLandmark);
    scratch.rankedItems[rankedCount] = slot;
    rankedCount += 1;
  }
  scratch.rankedItems.length = rankedCount;
  insertionSortRankedItems(scratch.rankedItems, rankedCount);
  for (let i = 0; i < rankedCount; i++) {
    const entry = scratch.rankedItems[i];
    if (entry) scratch.orderedIds[i] = entry.item.entityId;
  }
  scratch.orderedIds.length = rankedCount;
  scratch.result.rankedItems = scratch.rankedItems; scratch.result.orderedIds = scratch.orderedIds;
  scratch.result.totalInApertureCount = totalInApertureCount; scratch.result.effectiveCutoff = effectiveCutoff;
  return options.scratch ? scratch.result : cloneGalaxyApertureEvaluation(scratch.result);
}

/** Compares two ordered entity ID arrays element-by-element without allocating sets. */
export function areOrderedIdsEqual(a: readonly string[], b: readonly string[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

/** Leading plus trailing-edge throttle controller capping aperture store commits at <= 10 Hz. */
export class GalaxyApertureThrottleController<
  T extends { readonly orderedIds: readonly string[] } = GalaxyApertureEvaluationResult,
> {
  private readonly onCommit: (snapshot: T) => void;
  private readonly intervalMs: number;
  private readonly now: () => number;
  private lastCommitTimeMs: number | null = null;
  private lastCommittedIds: readonly string[] | null = null;
  private pendingCandidate: T | null = null;
  private pendingForce = false;
  private trailingTimer: ReturnType<typeof setTimeout> | null = null;
  private disposed = false;

  constructor(
    onCommit: (snapshot: T) => void,
    intervalMs = THROTTLE_INTERVAL_MS,
    now: () => number = () => Date.now(),
  ) {
    this.onCommit = onCommit;
    this.intervalMs = Number.isFinite(intervalMs) && intervalMs > 0 ? intervalMs : THROTTLE_INTERVAL_MS;
    this.now = now;
  }

  /** Submits an evaluation snapshot, committing immediately on leading edge or scheduling trailing flush. */
  submit(snapshot: T, force = false): boolean {
    if (this.disposed) return false;
    const currentTimeMs = this.now();
    const canCommitLeading =
      this.lastCommitTimeMs === null || currentTimeMs - this.lastCommitTimeMs >= this.intervalMs;

    if (canCommitLeading) {
      if (this.trailingTimer !== null) {
        clearTimeout(this.trailingTimer);
        this.trailingTimer = null;
      }
      this.pendingCandidate = null;
      this.pendingForce = false;
      if (!force && this.lastCommittedIds !== null && areOrderedIdsEqual(this.lastCommittedIds, snapshot.orderedIds)) {
        return false;
      }
      this.lastCommitTimeMs = currentTimeMs;
      this.lastCommittedIds = snapshot.orderedIds;
      this.onCommit(snapshot);
      return true;
    }

    this.pendingCandidate = snapshot;
    this.pendingForce = this.pendingForce || force;
    if (this.trailingTimer === null) {
      const elapsedMs = currentTimeMs - (this.lastCommitTimeMs ?? currentTimeMs);
      this.trailingTimer = setTimeout(() => { this.flushTrailing(); }, Math.max(0, this.intervalMs - elapsedMs));
    }
    return false;
  }

  private flushTrailing(): void {
    this.trailingTimer = null;
    if (this.disposed || this.pendingCandidate === null) return;
    const next = this.pendingCandidate;
    const force = this.pendingForce;
    this.pendingCandidate = null;
    this.pendingForce = false;
    if (!force && this.lastCommittedIds !== null && areOrderedIdsEqual(this.lastCommittedIds, next.orderedIds)) return;
    this.lastCommitTimeMs = this.now();
    this.lastCommittedIds = next.orderedIds;
    this.onCommit(next);
  }

  /** Returns the most recently committed ordered entity ID array, if any. */
  getLastCommittedIds(): readonly string[] | null {
    return this.lastCommittedIds;
  }

  /** Cancels any pending trailing timer and prevents further commits. */
  dispose(): void {
    this.disposed = true;
    if (this.trailingTimer !== null) {
      clearTimeout(this.trailingTimer);
      this.trailingTimer = null;
    }
    this.pendingCandidate = null;
    this.pendingForce = false;
  }
}
