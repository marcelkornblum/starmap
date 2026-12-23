import { computeActiveLabelIds } from '../../../services/aperture/apertureActiveLabels';
import { buildApertureCommitOutputs, hasClampedAnchorDrifted } from '../../../services/aperture/apertureCommitOutputs';
import { cloneApertureEvaluation } from '../../../services/aperture/apertureRanking';
import { areOrderedIdsEqual } from '../../../services/aperture/apertureThrottle';
import type {
  ApertureCandidateSource,
  ApertureEvaluationResult,
  ApertureLabelAnchor,
  PinnedEntityIds,
  RankedApertureItem,
} from '../../../services/aperture/apertureTypes';
import { resolveApertureActiveLabelLimitForViewportWidth } from '../../../services/deviceTierProfiles';
import { useApertureStore, type ApertureSnapshotPayload } from '../../../stores/useApertureStore';
import type { SpatialEntityDefinition } from '../../../types/spatial';
import { areSetsEqual } from '../entity/spatialEntityReducers';

export const DEFAULT_EVAL_EPSILON = 1e-4;
export const DEFAULT_FRAME_EPSILON_RATIO = 0.015;
export const EMPTY_ID_SET: ReadonlySet<string> = new Set<string>();

export function createEmptyEvaluation(effectiveCutoff: number): ApertureEvaluationResult {
  return {
    rankedItems: Object.freeze([]),
    orderedIds: Object.freeze([]),
    totalInApertureCount: 0,
    effectiveCutoff,
  };
}

export interface LastEvalState {
  hasEvaluated: boolean;
  focus: [number, number, number];
  radius: number | null;
  cutoff: number | null;
  revision: number;
  hydrated: boolean;
  focusedId: string | null;
  selectedIds: Set<string>;
  hoveredId: string | null;
  whileTransitioning: boolean;
}

export function createLastEvalState(): LastEvalState {
  return {
    hasEvaluated: false,
    focus: [0, 0, 0],
    radius: null,
    cutoff: null,
    revision: -1,
    hydrated: false,
    focusedId: null,
    selectedIds: new Set<string>(),
    hoveredId: null,
    whileTransitioning: false,
  };
}

export function arePinnedInputsUnchanged(
  ev: LastEvalState,
  focusedId: string | null,
  selectedIds: ReadonlySet<string>,
  hoveredId: string | null,
): boolean {
  return focusedId === ev.focusedId && hoveredId === ev.hoveredId && areSetsEqual(selectedIds, ev.selectedIds);
}

export function updateLastEvalState(
  ev: LastEvalState, focus: readonly [number, number, number], radius: number, cutoff: number,
  revision: number, isHydrated: boolean, pinned: PinnedEntityIds, isTransitioning: boolean,
): boolean {
  const hydrationChanged = ev.hydrated !== isHydrated;
  ev.whileTransitioning = isTransitioning;
  ev.focus[0] = focus[0]; ev.focus[1] = focus[1]; ev.focus[2] = focus[2];
  ev.hasEvaluated = true; ev.radius = radius; ev.cutoff = cutoff; ev.revision = revision;
  ev.hydrated = isHydrated; ev.focusedId = pinned.focusedId; ev.hoveredId = pinned.hoveredId;
  if (!areSetsEqual(pinned.selectedIds, ev.selectedIds)) {
    ev.selectedIds.clear();
    for (const id of pinned.selectedIds) ev.selectedIds.add(id);
  }
  return hydrationChanged;
}

export interface ApertureCommitSnapshot {
  readonly orderedIds: readonly string[];
  readonly activeLabelIds: readonly string[];
  readonly evaluation: ApertureEvaluationResult;
  readonly focusPoint: readonly [number, number, number];
  readonly apertureRadius: number;
  readonly viewportWidthPx: number;
  readonly sourceRevision: number;
  readonly isHydrated: boolean;
}

export function hasActiveLabelLimitChanged(
  lastSnapshot: ApertureCommitSnapshot | null,
  viewportWidthPx: number,
): boolean {
  if (lastSnapshot === null) return false;
  return (
    resolveApertureActiveLabelLimitForViewportWidth(lastSnapshot.viewportWidthPx) !==
    resolveApertureActiveLabelLimitForViewportWidth(viewportWidthPx)
  );
}

export interface PendingMicrotaskCommit {
  snapshot: ApertureCommitSnapshot | null;
  resyncOnly: boolean;
  activeSpatialEntities: SpatialEntityDefinition[];
  pinnedSpatialEntities: SpatialEntityDefinition[];
  sceneSpatialEntities: SpatialEntityDefinition[];
  labelAnchorsById: Readonly<Record<string, ApertureLabelAnchor>>;
}

export interface CommitTriggerResult {
  readonly idsChanged: boolean;
  readonly frameMoved: boolean;
  readonly anchorDrifted: boolean;
}

export function computeCommitTrigger(
  evaluation: ApertureEvaluationResult,
  source: ApertureCandidateSource,
  pinned: PinnedEntityIds,
  focus: readonly [number, number, number],
  apertureRadius: number,
  lastIds: readonly string[] | null,
  lastCommittedFocus: readonly [number, number, number] | null,
  lastCommittedRadius: number | null,
  lastCommittedPositions: ReadonlyMap<string, readonly [number, number, number]>,
  isTransitioning: boolean,
): CommitTriggerResult {
  const idsChanged = lastIds === null || !areOrderedIdsEqual(lastIds, evaluation.orderedIds);
  const frameMoved = !isTransitioning && hasApertureFrameMoved(
    lastCommittedFocus,
    lastCommittedRadius,
    focus,
    apertureRadius,
    Math.max(0.05, apertureRadius * DEFAULT_FRAME_EPSILON_RATIO),
  );
  const anchorDrifted = !isTransitioning && hasClampedAnchorDrifted(
    evaluation,
    source,
    pinned,
    focus,
    apertureRadius,
    lastCommittedPositions,
  );
  return { idsChanged, frameMoved, anchorDrifted };
}

export function areEntityIdListsEqual(
  a: readonly SpatialEntityDefinition[],
  prevIds: readonly string[],
): boolean {
  if (a.length !== prevIds.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (a[i]?.id !== prevIds[i]) return false;
  }
  return true;
}

function recordEntityGroupPositions(
  entities: readonly SpatialEntityDefinition[],
  labelAnchorsById: Readonly<Record<string, ApertureLabelAnchor>>,
  outMap: Map<string, readonly [number, number, number]>,
): void {
  for (let i = 0; i < entities.length; i++) {
    const e = entities[i];
    if (!e) continue;
    const anchor = labelAnchorsById[e.id]?.labelAnchor;
    if (anchor) outMap.set(e.id, [anchor[0], anchor[1], anchor[2]]);
    else if (Array.isArray(e.position)) outMap.set(e.id, [e.position[0], e.position[1], e.position[2]]);
  }
}

export function recordCommittedEntityPositions(
  activeEntities: readonly SpatialEntityDefinition[],
  pinnedEntities: readonly SpatialEntityDefinition[],
  labelAnchorsById: Readonly<Record<string, ApertureLabelAnchor>>,
  outMap: Map<string, readonly [number, number, number]>,
): void {
  outMap.clear();
  recordEntityGroupPositions(activeEntities, labelAnchorsById, outMap);
  recordEntityGroupPositions(pinnedEntities, labelAnchorsById, outMap);
}

export function hasApertureFrameMoved(
  prevFocus: readonly [number, number, number] | null, prevRadius: number | null,
  focus: readonly [number, number, number], radius: number, epsilon: number,
): boolean {
  if (prevFocus === null || prevRadius === null) return true;
  return (
    Math.abs(focus[0] - prevFocus[0]) > epsilon ||
    Math.abs(focus[1] - prevFocus[1]) > epsilon ||
    Math.abs(focus[2] - prevFocus[2]) > epsilon ||
    Math.abs(radius - prevRadius) > epsilon
  );
}

export function isFrameEvalUnchanged(
  ev: LastEvalState,
  focus: readonly [number, number, number],
  apertureRadius: number,
  cutoff: number,
  sourceRevision: number,
  isHydrated: boolean,
  evalEps: number,
): boolean {
  return (
    !ev.whileTransitioning &&
    ev.hasEvaluated &&
    ev.radius !== null &&
    ev.cutoff === cutoff &&
    ev.revision === sourceRevision &&
    ev.hydrated === isHydrated &&
    !hasApertureFrameMoved(ev.focus, ev.radius, focus, apertureRadius, evalEps)
  );
}

export function createCommitSnapshot(
  evaluation: ApertureEvaluationResult,
  focus: readonly [number, number, number],
  apertureRadius: number,
  viewportWidthPx: number,
  sourceRevision: number,
  isHydrated: boolean,
): ApertureCommitSnapshot {
  const cloned = cloneApertureEvaluation(evaluation);
  return {
    orderedIds: cloned.orderedIds,
    activeLabelIds: computeActiveLabelIds(cloned.rankedItems, viewportWidthPx),
    evaluation: cloned,
    focusPoint: [focus[0], focus[1], focus[2]],
    apertureRadius,
    viewportWidthPx,
    sourceRevision,
    isHydrated,
  };
}

export function createResyncMicrotask(): PendingMicrotaskCommit {
  return { snapshot: null, resyncOnly: true, activeSpatialEntities: [], pinnedSpatialEntities: [], sceneSpatialEntities: [], labelAnchorsById: {} };
}

export function buildAndTrackCommitOutputs(
  snapshot: ApertureCommitSnapshot,
  source: ApertureCandidateSource,
  pinned: PinnedEntityIds,
  lastPositions: Map<string, readonly [number, number, number]>,
): {
  readonly activeSpatialEntities: SpatialEntityDefinition[];
  readonly pinnedSpatialEntities: SpatialEntityDefinition[];
  readonly sceneSpatialEntities: SpatialEntityDefinition[];
  readonly labelAnchorsById: Readonly<Record<string, ApertureLabelAnchor>>;
  readonly activeIds: string[];
  readonly pinnedIds: string[];
} {
  const outputs = buildApertureCommitOutputs(snapshot.evaluation, source, pinned, snapshot.focusPoint, snapshot.apertureRadius);
  recordCommittedEntityPositions(outputs.activeSpatialEntities, outputs.pinnedSpatialEntities, outputs.labelAnchorsById, lastPositions);
  return {
    ...outputs,
    activeIds: outputs.activeSpatialEntities.map((e) => e.id),
    pinnedIds: outputs.pinnedSpatialEntities.map((e) => e.id),
  };
}

export function publishApertureProjection(
  scope: string,
  snapshot: ApertureCommitSnapshot,
  activeSpatialEntities: readonly SpatialEntityDefinition[],
  pinnedSpatialEntities: readonly SpatialEntityDefinition[],
  sceneSpatialEntities: SpatialEntityDefinition[],
  labelAnchorsById: Readonly<Record<string, ApertureLabelAnchor>>,
  onCommittedActiveEntities: ((entities: SpatialEntityDefinition[]) => void) | undefined,
  onInvalidate: (() => void) | undefined,
): void {
  onCommittedActiveEntities?.(sceneSpatialEntities);
  useApertureStore.getState().commitApertureSnapshot(
    toApertureStorePayload(scope, snapshot, activeSpatialEntities, pinnedSpatialEntities, labelAnchorsById),
  );
  onInvalidate?.();
}

export function toApertureStorePayload(
  scope: string,
  snapshot: ApertureCommitSnapshot,
  activeSpatialEntities: readonly SpatialEntityDefinition[],
  pinnedSpatialEntities: readonly SpatialEntityDefinition[],
  labelAnchorsById: Readonly<Record<string, ApertureLabelAnchor>>,
): ApertureSnapshotPayload {
  const rankedItems: readonly RankedApertureItem[] = snapshot.evaluation.rankedItems;
  return {
    scope,
    rankedItems,
    activeOrderedIds: snapshot.orderedIds,
    activeSpatialEntities,
    pinnedSpatialEntities,
    labelAnchorsById,
    totalInApertureCount: snapshot.evaluation.totalInApertureCount,
    effectiveCutoff: snapshot.evaluation.effectiveCutoff,
    viewportWidthPx: snapshot.viewportWidthPx,
    focusPoint: snapshot.focusPoint,
    apertureRadius: snapshot.apertureRadius,
    revision: snapshot.sourceRevision,
    isHydrated: snapshot.isHydrated,
  };
}
