import { getApertureActiveCutoff } from '../deviceTierService';
import type { GalaxySpatialHashGrid, GalaxySpatialIndexItem } from './galaxySpatialHash';

export const LANDMARK_PROMINENCE_WEIGHT = 2.5;
export const MIN_PROMINENCE_RADIUS_KPC = 1e-4;
export const THROTTLE_INTERVAL_MS = 100;

/** Scored aperture candidate returned by `rankGalaxyApertureCandidates`. */
export interface GalaxyRankedApertureItem {
  readonly item: GalaxySpatialIndexItem;
  readonly distanceToFocusKpc: number;
  readonly score: number;
}

/** Input parameters for querying and ranking active galactic aperture entities. */
export interface RankGalaxyApertureOptions {
  readonly grid: GalaxySpatialHashGrid;
  readonly focusKpc: readonly [number, number, number];
  readonly apertureRadiusKpc: number;
  readonly viewportWidthPx?: number;
  readonly maxActiveEntities?: number;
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
  if (a.score !== b.score) return b.score - a.score;
  return a.item.entityId < b.item.entityId ? -1 : a.item.entityId > b.item.entityId ? 1 : 0;
}

function scoreItem(
  item: GalaxySpatialIndexItem,
  focusKpc: readonly [number, number, number],
): GalaxyRankedApertureItem {
  const distanceToFocusKpc = Math.hypot(
    item.centerKpc[0] - focusKpc[0],
    item.centerKpc[1] - focusKpc[1],
    item.centerKpc[2] - focusKpc[2],
  );
  return {
    item,
    distanceToFocusKpc,
    score: computeAngularProminenceScore(item.characteristicRadiusKpc, distanceToFocusKpc, item.isLandmark),
  };
}

const EMPTY_RANKED_ITEMS: readonly GalaxyRankedApertureItem[] = Object.freeze([]);
const EMPTY_ORDERED_IDS: readonly string[] = Object.freeze([]);
const scratchCenterIndices: number[] = [];

/** Queries center-in-sphere hits and enforces Neighbourhood's all-or-nothing `effectiveCutoff` rule. */
export function rankGalaxyApertureCandidates(options: RankGalaxyApertureOptions): GalaxyApertureEvaluationResult {
  const { grid, focusKpc, apertureRadiusKpc } = options;
  const effectiveCutoff = Math.max(0, options.maxActiveEntities ?? getApertureActiveCutoff(options.viewportWidthPx));
  const totalInApertureCount = grid.queryCenterIndicesInSphere(
    focusKpc,
    apertureRadiusKpc,
    scratchCenterIndices,
  );

  if (effectiveCutoff === 0 || totalInApertureCount === 0 || totalInApertureCount > effectiveCutoff) {
    return {
      rankedItems: EMPTY_RANKED_ITEMS,
      orderedIds: EMPTY_ORDERED_IDS,
      totalInApertureCount,
      effectiveCutoff,
    };
  }

  const rankedItems: GalaxyRankedApertureItem[] = [];
  for (let i = 0; i < totalInApertureCount; i++) {
    const idx = scratchCenterIndices[i];
    const item = idx !== undefined ? grid.items[idx] : undefined;
    if (item) rankedItems.push(scoreItem(item, focusKpc));
  }
  rankedItems.sort(compareScoredCandidates);

  const orderedIds: string[] = [];
  for (let i = 0; i < rankedItems.length; i++) {
    const entry = rankedItems[i];
    if (entry) orderedIds.push(entry.item.entityId);
  }

  return { rankedItems, orderedIds, totalInApertureCount, effectiveCutoff };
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
