import { createApertureRankingScratch, rankApertureCandidates } from '../../../services/aperture/apertureRanking';
import { ApertureThrottleController, THROTTLE_INTERVAL_MS } from '../../../services/aperture/apertureThrottle';
import type { ApertureCandidateSource, ApertureEvaluationResult, ApertureLabelAnchor, ApertureRankingScratchBuffer, PinnedEntityIds } from '../../../services/aperture/apertureTypes';
import { getApertureActiveCutoff } from '../../../services/deviceTierService';
import { useApertureStore } from '../../../stores/useApertureStore';
import { useUIStore } from '../../../stores/useUIStore';
import type { SpatialEntityDefinition } from '../../../types/spatial';
import { areSetsEqual } from '../entity/spatialEntityReducers';
import type { SpatialEntityStore } from '../entity/SpatialEntityStore';
import {
  DEFAULT_EVAL_EPSILON, EMPTY_ID_SET, areEntityIdListsEqual, arePinnedInputsUnchanged,
  buildAndTrackCommitOutputs, computeCommitTrigger, createCommitSnapshot, createEmptyEvaluation,
  createLastEvalState, createResyncMicrotask, hasActiveLabelLimitChanged, isFrameEvalUnchanged,
  publishApertureProjection, updateLastEvalState,
  type ApertureCommitSnapshot, type LastEvalState, type PendingMicrotaskCommit,
} from './apertureEngineHelpers';

export interface ApertureEngineControllerOptions {
  readonly scope: string;
  readonly source: ApertureCandidateSource;
  readonly storeApi: SpatialEntityStore;
  readonly outerStore?: SpatialEntityStore;
  readonly sourceRevision?: number;
  readonly isHydrated?: boolean;
  readonly onCommittedActiveEntities?: (entities: SpatialEntityDefinition[]) => void;
  readonly onInvalidate?: () => void;
  readonly throttleMs?: number;
  readonly now?: () => number;
}

/**
 * Unified aperture engine controller shared across every scale (`galaxy`, `galactic`,
 * `system`, `planet`). Sole production writer of `apertureIds` and `useApertureStore` snapshots.
 */
export class ApertureEngineController {
  private readonly scope: string;
  private source: ApertureCandidateSource;
  private sourceRevision: number;
  private isHydrated: boolean;
  private storeApi: SpatialEntityStore;
  private outerStore: SpatialEntityStore | undefined;
  private onCommittedActiveEntities: ((entities: SpatialEntityDefinition[]) => void) | undefined;
  private onInvalidate: (() => void) | undefined;
  private readonly throttle: ApertureThrottleController<ApertureCommitSnapshot>;
  private readonly scratch: ApertureRankingScratchBuffer = createApertureRankingScratch();
  private lastCommittedSnapshot: ApertureCommitSnapshot | null = null;
  private lastCommittedFocus: readonly [number, number, number] | null = null;
  private lastCommittedRadius: number | null = null;
  private lastCommittedApertureSet: Set<string> | null = null;
  private lastCommittedActiveLabelSet: Set<string> | null = null;
  private lastCommittedActiveIds: readonly string[] = [];
  private lastCommittedPinnedIds: readonly string[] = [];
  private readonly lastCommittedPositions = new Map<string, readonly [number, number, number]>();
  private readonly lastEval: LastEvalState = createLastEvalState();
  private sourceDirty = true;
  private inFrameTick = false;
  private pendingMicrotask: PendingMicrotaskCommit | null = null;
  private microtaskScheduled = false;
  private disposed = false;
  private readonly flushMicrotaskCommit: () => void;

  constructor(options: ApertureEngineControllerOptions) {
    this.scope = options.scope;
    this.source = options.source;
    this.sourceRevision = options.sourceRevision ?? 0;
    this.isHydrated = options.isHydrated ?? true;
    this.storeApi = options.storeApi;
    this.outerStore = options.outerStore;
    this.onCommittedActiveEntities = options.onCommittedActiveEntities;
    this.onInvalidate = options.onInvalidate;
    this.throttle = new ApertureThrottleController<ApertureCommitSnapshot>(
      (snapshot) => { this.applyCommit(snapshot); },
      options.throttleMs ?? THROTTLE_INTERVAL_MS,
      options.now,
    );
    this.flushMicrotaskCommit = () => {
      this.microtaskScheduled = false;
      if (this.disposed || !this.pendingMicrotask) return;
      const pending = this.pendingMicrotask;
      this.pendingMicrotask = null;
      if (pending.snapshot) {
        this.commitToStores(pending.snapshot, pending.activeSpatialEntities, pending.pinnedSpatialEntities, pending.sceneSpatialEntities, pending.labelAnchorsById);
        return;
      }
      if (pending.resyncOnly) {
        this.writeApertureIds();
        this.onInvalidate?.();
        return;
      }
      if (this.lastCommittedSnapshot) {
        publishApertureProjection(
          this.scope, this.lastCommittedSnapshot, pending.activeSpatialEntities,
          pending.pinnedSpatialEntities, pending.sceneSpatialEntities, pending.labelAnchorsById, this.onCommittedActiveEntities, this.onInvalidate,
        );
      } else {
        this.onCommittedActiveEntities?.(pending.sceneSpatialEntities);
        this.onInvalidate?.();
      }
    };
  }

  syncRefs(
    storeApi: SpatialEntityStore,
    outerStore: SpatialEntityStore | undefined,
    onCommittedActiveEntities: ((entities: SpatialEntityDefinition[]) => void) | undefined,
    onInvalidate: (() => void) | undefined,
  ): void {
    this.storeApi = storeApi;
    this.outerStore = outerStore;
    this.onCommittedActiveEntities = onCommittedActiveEntities;
    this.onInvalidate = onInvalidate;
  }

  updateSource(source: ApertureCandidateSource, sourceRevision: number, isHydrated: boolean): void {
    this.source = source;
    this.sourceRevision = sourceRevision;
    this.isHydrated = isHydrated;
    this.sourceDirty = true;
    this.lastEval.hasEvaluated = false;
    this.throttle.cancelPending();
  }

  matchesCommittedApertureIds(ids: ReadonlySet<string>, activeLabelIds?: ReadonlySet<string>): boolean {
    if (this.lastCommittedApertureSet === null) return true;
    if (!areSetsEqual(ids, this.lastCommittedApertureSet)) return false;
    if (activeLabelIds === undefined || this.lastCommittedActiveLabelSet === null) return true;
    return areSetsEqual(activeLabelIds, this.lastCommittedActiveLabelSet);
  }

  resyncIfOutOfSync(): void {
    if (this.disposed || this.lastCommittedApertureSet === null || !this.lastCommittedSnapshot) return;
    const { apertureIds, activeLabelIds } = this.storeApi.getState();
    if (this.matchesCommittedApertureIds(apertureIds, activeLabelIds) || this.pendingMicrotask) return;
    this.pendingMicrotask = createResyncMicrotask();
    this.scheduleMicrotask();
  }

  private getPinnedIds(): PinnedEntityIds {
    const storeState = this.storeApi.getState();
    const overrideEntity = useApertureStore.getState().focusedOverrideEntity;
    return {
      focusedId: overrideEntity ? overrideEntity.id : storeState.focusedId,
      selectedIds: storeState.selectedIds ?? EMPTY_ID_SET,
      hoveredId: storeState.hoveredId,
    };
  }

  private evaluateForFrame(focus: readonly [number, number, number], apertureRadius: number, viewportWidthPx: number): ApertureEvaluationResult {
    if (!this.isHydrated) return createEmptyEvaluation(getApertureActiveCutoff(viewportWidthPx));
    return rankApertureCandidates({ source: this.source, focus, apertureRadius, viewportWidthPx, scratch: this.scratch });
  }

  private recordEvalState(
    focus: readonly [number, number, number], radius: number, cutoff: number, pinned: PinnedEntityIds, isTransitioning: boolean,
  ): boolean {
    this.sourceDirty = false;
    return updateLastEvalState(this.lastEval, focus, radius, cutoff, this.sourceRevision, this.isHydrated, pinned, isTransitioning);
  }

  /** Synchronously evaluates and writes the initial aperture snapshot on mount (replacing viewport seeds). */
  seedInitial(focus: readonly [number, number, number], apertureRadius: number, viewportWidthPx: number): void {
    if (this.disposed) return;
    const cutoff = getApertureActiveCutoff(viewportWidthPx);
    this.recordEvalState(focus, apertureRadius, cutoff, this.getPinnedIds(), false);
    const evaluation = this.evaluateForFrame(focus, apertureRadius, viewportWidthPx);
    this.throttle.commitImmediate(
      createCommitSnapshot(evaluation, focus, apertureRadius, viewportWidthPx, this.sourceRevision, this.isHydrated),
    );
  }

  /** Evaluates aperture membership in `useFrame` with zero steady-state allocations and microtask commits. */
  tickFrame(
    focus: readonly [number, number, number], apertureRadius: number, viewportWidthPx: number,
    pinnedFocusedId: string | null, pinnedSelectedIds: ReadonlySet<string>, pinnedHoveredId: string | null,
  ): void {
    if (this.disposed) return;
    this.inFrameTick = true;
    try {
      const cutoff = getApertureActiveCutoff(viewportWidthPx);
      const isTransitioning = useUIStore.getState().isCameraTransitioning;
      const ev = this.lastEval;
      const pinnedUnchanged = arePinnedInputsUnchanged(ev, pinnedFocusedId, pinnedSelectedIds, pinnedHoveredId);
      if (isTransitioning && ev.hasEvaluated && !this.sourceDirty && pinnedUnchanged) { ev.whileTransitioning = true; return; }
      const evalEps = Math.max(DEFAULT_EVAL_EPSILON, apertureRadius * 1e-5);
      const { apertureIds, activeLabelIds } = this.storeApi.getState();
      const storeOutOfSync = !this.matchesCommittedApertureIds(apertureIds, activeLabelIds);
      if (
        !storeOutOfSync && !this.sourceDirty && pinnedUnchanged &&
        isFrameEvalUnchanged(ev, focus, apertureRadius, cutoff, this.sourceRevision, this.isHydrated, evalEps) &&
        !hasActiveLabelLimitChanged(this.lastCommittedSnapshot, viewportWidthPx)
      ) return;
      const pinned: PinnedEntityIds = { focusedId: pinnedFocusedId, selectedIds: pinnedSelectedIds, hoveredId: pinnedHoveredId };
      const hydrationChanged = this.recordEvalState(focus, apertureRadius, cutoff, pinned, isTransitioning);
      const evaluation = this.evaluateForFrame(focus, apertureRadius, viewportWidthPx);
      const { idsChanged, frameMoved, anchorDrifted } = computeCommitTrigger(
        evaluation, this.source, pinned, focus, apertureRadius, this.throttle.getLastCommittedIds(),
        this.lastCommittedFocus, this.lastCommittedRadius, this.lastCommittedPositions, isTransitioning,
      );
      const cutoffChanged =
        (this.lastCommittedSnapshot !== null && this.lastCommittedSnapshot.evaluation.effectiveCutoff !== cutoff) ||
        hasActiveLabelLimitChanged(this.lastCommittedSnapshot, viewportWidthPx);
      if (!idsChanged && !storeOutOfSync && !hydrationChanged && !frameMoved && !anchorDrifted && !cutoffChanged) {
        if (!pinnedUnchanged) this.rebuildActiveEntities();
        return;
      }
      const force = storeOutOfSync || hydrationChanged || !idsChanged || cutoffChanged;
      this.throttle.submit(createCommitSnapshot(evaluation, focus, apertureRadius, viewportWidthPx, this.sourceRevision, this.isHydrated), force);
    } finally {
      this.inFrameTick = false;
    }
  }

  /** Rebuilds active, pinned, and scene entity projections when focus, selection, or hover changes. */
  rebuildActiveEntities(): void {
    if (this.disposed || !this.lastCommittedSnapshot) return;
    const snapshot = this.lastCommittedSnapshot;
    const out = buildAndTrackCommitOutputs(snapshot, this.source, this.getPinnedIds(), this.lastCommittedPositions);
    if (
      areEntityIdListsEqual(out.activeSpatialEntities, this.lastCommittedActiveIds) &&
      areEntityIdListsEqual(out.pinnedSpatialEntities, this.lastCommittedPinnedIds)
    ) return;
    this.lastCommittedActiveIds = out.activeIds;
    this.lastCommittedPinnedIds = out.pinnedIds;
    if (this.pendingMicrotask) {
      if (this.inFrameTick) {
        this.pendingMicrotask.activeSpatialEntities = out.activeSpatialEntities;
        this.pendingMicrotask.pinnedSpatialEntities = out.pinnedSpatialEntities;
        this.pendingMicrotask.sceneSpatialEntities = out.sceneSpatialEntities;
        this.pendingMicrotask.labelAnchorsById = out.labelAnchorsById;
        this.pendingMicrotask.resyncOnly = false;
        this.scheduleMicrotask();
        return;
      }
      if (this.pendingMicrotask.snapshot === null) {
        this.pendingMicrotask = null;
      }
    } else if (this.inFrameTick) {
      this.pendingMicrotask = {
        snapshot: null, resyncOnly: false, activeSpatialEntities: out.activeSpatialEntities,
        pinnedSpatialEntities: out.pinnedSpatialEntities, sceneSpatialEntities: out.sceneSpatialEntities, labelAnchorsById: out.labelAnchorsById,
      };
      this.scheduleMicrotask();
      return;
    }
    publishApertureProjection(
      this.scope, snapshot, out.activeSpatialEntities, out.pinnedSpatialEntities,
      out.sceneSpatialEntities, out.labelAnchorsById, this.onCommittedActiveEntities, this.onInvalidate,
    );
  }

  private applyCommit(snapshot: ApertureCommitSnapshot): void {
    if (this.disposed) return;
    this.lastCommittedSnapshot = snapshot;
    this.lastCommittedFocus = snapshot.focusPoint;
    this.lastCommittedRadius = snapshot.apertureRadius;
    const out = buildAndTrackCommitOutputs(snapshot, this.source, this.getPinnedIds(), this.lastCommittedPositions);
    this.lastCommittedActiveIds = out.activeIds;
    this.lastCommittedPinnedIds = out.pinnedIds;
    if (this.inFrameTick) {
      this.pendingMicrotask = {
        snapshot, resyncOnly: false, activeSpatialEntities: out.activeSpatialEntities,
        pinnedSpatialEntities: out.pinnedSpatialEntities, sceneSpatialEntities: out.sceneSpatialEntities, labelAnchorsById: out.labelAnchorsById,
      };
      this.scheduleMicrotask();
      return;
    }
    this.pendingMicrotask = null;
    this.commitToStores(snapshot, out.activeSpatialEntities, out.pinnedSpatialEntities, out.sceneSpatialEntities, out.labelAnchorsById);
  }

  private scheduleMicrotask(): void {
    if (this.microtaskScheduled) return;
    this.microtaskScheduled = true;
    queueMicrotask(this.flushMicrotaskCommit);
  }

  private writeApertureIds(): void {
    if (!this.lastCommittedApertureSet) return;
    const nextIds = this.lastCommittedApertureSet;
    const nextLabelIds = this.lastCommittedActiveLabelSet ?? new Set<string>();
    this.storeApi.getState().setApertureIds(nextIds, nextLabelIds);
    if (this.outerStore && this.outerStore !== this.storeApi) this.outerStore.getState().setApertureIds(nextIds, nextLabelIds);
  }

  private commitToStores(
    snapshot: ApertureCommitSnapshot,
    activeSpatialEntities: SpatialEntityDefinition[],
    pinnedSpatialEntities: SpatialEntityDefinition[],
    sceneSpatialEntities: SpatialEntityDefinition[],
    labelAnchorsById: Readonly<Record<string, ApertureLabelAnchor>>,
  ): void {
    this.lastCommittedApertureSet = new Set(snapshot.orderedIds);
    this.lastCommittedActiveLabelSet = new Set(snapshot.activeLabelIds);
    this.writeApertureIds();
    publishApertureProjection(
      this.scope, snapshot, activeSpatialEntities, pinnedSpatialEntities,
      sceneSpatialEntities, labelAnchorsById, this.onCommittedActiveEntities, this.onInvalidate,
    );
  }

  dispose(): void {
    this.disposed = true;
    this.pendingMicrotask = null;
    this.microtaskScheduled = false;
    this.onCommittedActiveEntities = undefined;
    this.onInvalidate = undefined;
    this.throttle.dispose();
  }
}
