import { getApertureActiveCutoff } from '../deviceTierService';
import type { GalaxySpatialHashGrid, GalaxySpatialIndexItem } from './galaxySpatialHash';

export const LANDMARK_PROMINENCE_WEIGHT = 2.5;
export const MIN_PROMINENCE_RADIUS_KPC = 1e-4;
export const MAX_GALAXY_ALWAYS_LABELLED_ENTITIES = 8;
export const THROTTLE_INTERVAL_MS = 100;

/** Scored and labelled aperture candidate returned by `rankGalaxyApertureCandidates`. */
export interface GalaxyRankedApertureItem {
  readonly item: GalaxySpatialIndexItem;
  readonly distanceToFocusKpc: number;
  readonly score: number;
  readonly alwaysShowActiveLabel: boolean;
}

/** Input parameters for querying and ranking active galactic aperture entities. */
export interface RankGalaxyApertureOptions {
  readonly grid: GalaxySpatialHashGrid;
  readonly focusKpc: readonly [number, number, number];
  readonly apertureRadiusKpc: number;
  readonly viewportWidthPx?: number;
  readonly maxActiveEntities?: number;
  readonly focusedEntityId?: string | null;
  readonly selectedEntityId?: string | null;
  readonly onlyLabelLandmarks?: boolean;
  readonly landmarkMinProminenceRadiusKpc?: number;
  readonly scratchIndices?: number[];
}

/** Deterministic ranked aperture selection and auto-label assignment for `/galaxy`. */
export interface GalaxyApertureEvaluationResult {
  readonly rankedItems: readonly GalaxyRankedApertureItem[];
  readonly orderedIds: readonly string[];
  readonly alwaysLabelledIds: readonly string[];
  readonly totalInApertureCount: number;
  readonly effectiveCutoff: number;
}

interface ScoredCandidate {
  readonly item: GalaxySpatialIndexItem;
  readonly distanceToFocusKpc: number;
  readonly score: number;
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

function compareScoredCandidates(a: ScoredCandidate, b: ScoredCandidate): number {
  if (a.score !== b.score) return b.score - a.score;
  return a.item.entityId < b.item.entityId ? -1 : a.item.entityId > b.item.entityId ? 1 : 0;
}

function scoreItem(
  item: GalaxySpatialIndexItem,
  focusKpc: readonly [number, number, number],
  landmarkMinProminenceRadiusKpc?: number,
): ScoredCandidate {
  const distanceToFocusKpc = Math.hypot(
    item.centerKpc[0] - focusKpc[0],
    item.centerKpc[1] - focusKpc[1],
    item.centerKpc[2] - focusKpc[2],
  );
  const effectiveRadiusKpc =
    item.isLandmark &&
    item.characteristicRadiusKpc <= 0 &&
    landmarkMinProminenceRadiusKpc !== undefined &&
    landmarkMinProminenceRadiusKpc > 0
      ? landmarkMinProminenceRadiusKpc
      : item.characteristicRadiusKpc;
  return {
    item,
    distanceToFocusKpc,
    score: computeAngularProminenceScore(effectiveRadiusKpc, distanceToFocusKpc, item.isLandmark),
  };
}

function retainPinnedCandidates(
  selected: ScoredCandidate[],
  allCandidates: readonly ScoredCandidate[],
  grid: GalaxySpatialHashGrid,
  focusKpc: readonly [number, number, number],
  cutoff: number,
  pinnedIds: ReadonlySet<string>,
  landmarkMinProminenceRadiusKpc?: number,
): void {
  if (cutoff <= 0 || pinnedIds.size === 0) return;

  const selectedIdSet = new Set<string>(selected.map((entry) => entry.item.entityId));
  const candidateById = new Map<string, ScoredCandidate>();
  for (let i = 0; i < allCandidates.length; i++) {
    const candidate = allCandidates[i];
    if (candidate && pinnedIds.has(candidate.item.entityId)) candidateById.set(candidate.item.entityId, candidate);
  }

  for (const pinnedId of pinnedIds) {
    if (selectedIdSet.has(pinnedId)) continue;
    let candidate = candidateById.get(pinnedId);
    if (!candidate) {
      const idx = grid.getItemIndexById(pinnedId);
      const item = idx !== undefined ? grid.items[idx] : undefined;
      if (!item) continue;
      candidate = scoreItem(item, focusKpc, landmarkMinProminenceRadiusKpc);
    }
    if (selected.length < cutoff) {
      selected.push(candidate);
      selectedIdSet.add(pinnedId);
      continue;
    }
    for (let i = selected.length - 1; i >= 0; i--) {
      const existing = selected[i];
      if (existing && !pinnedIds.has(existing.item.entityId)) {
        selectedIdSet.delete(existing.item.entityId);
        selected[i] = candidate;
        selectedIdSet.add(pinnedId);
        break;
      }
    }
  }
  selected.sort(compareScoredCandidates);
}

/** Queries the 3D spatial hash, ranks hits by angular prominence, clamps to viewport cutoff, and assigns top-8 persistent labels. */
export function rankGalaxyApertureCandidates(options: RankGalaxyApertureOptions): GalaxyApertureEvaluationResult {
  const { grid, focusKpc, apertureRadiusKpc } = options;
  const effectiveCutoff = Math.max(0, options.maxActiveEntities ?? getApertureActiveCutoff(options.viewportWidthPx));
  const scratchIndices = options.scratchIndices ?? [];
  const totalInApertureCount = grid.querySphere(focusKpc[0], focusKpc[1], focusKpc[2], apertureRadiusKpc, scratchIndices);

  if (effectiveCutoff === 0) {
    return { rankedItems: [], orderedIds: [], alwaysLabelledIds: [], totalInApertureCount, effectiveCutoff };
  }

  const scored: ScoredCandidate[] = [];
  for (let i = 0; i < totalInApertureCount; i++) {
    const itemIndex = scratchIndices[i];
    const item = itemIndex !== undefined ? grid.items[itemIndex] : undefined;
    if (item) scored.push(scoreItem(item, focusKpc, options.landmarkMinProminenceRadiusKpc));
  }

  scored.sort(compareScoredCandidates);
  const selected = scored.slice(0, effectiveCutoff);

  const pinnedIds = new Set<string>();
  if (options.focusedEntityId) pinnedIds.add(options.focusedEntityId);
  if (options.selectedEntityId) pinnedIds.add(options.selectedEntityId);
  retainPinnedCandidates(
    selected,
    scored,
    grid,
    focusKpc,
    effectiveCutoff,
    pinnedIds,
    options.landmarkMinProminenceRadiusKpc,
  );

  const labelSet = new Set<string>();
  for (let i = 0; i < selected.length && labelSet.size < MAX_GALAXY_ALWAYS_LABELLED_ENTITIES; i++) {
    const entry = selected[i];
    if (entry?.item.isLandmark) labelSet.add(entry.item.entityId);
  }
  if (options.onlyLabelLandmarks !== true) {
    for (let i = 0; i < selected.length && labelSet.size < MAX_GALAXY_ALWAYS_LABELLED_ENTITIES; i++) {
      const entry = selected[i];
      if (entry && !labelSet.has(entry.item.entityId)) labelSet.add(entry.item.entityId);
    }
  }

  const rankedItems: GalaxyRankedApertureItem[] = [];
  const orderedIds: string[] = [];
  const alwaysLabelledIds: string[] = [];
  for (let i = 0; i < selected.length; i++) {
    const entry = selected[i];
    if (!entry) continue;
    const alwaysShowActiveLabel = labelSet.has(entry.item.entityId);
    rankedItems.push({ ...entry, alwaysShowActiveLabel });
    orderedIds.push(entry.item.entityId);
    if (alwaysShowActiveLabel) alwaysLabelledIds.push(entry.item.entityId);
  }

  return { rankedItems, orderedIds, alwaysLabelledIds, totalInApertureCount, effectiveCutoff };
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
