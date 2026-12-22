import type { GalaxyApertureBodyCandidate } from '../../../services/details/galaxyBodiesExtractor';
import { getApertureActiveCutoff } from '../../../services/deviceTierService';
import {
  GalaxyApertureThrottleController, THROTTLE_INTERVAL_MS, areOrderedIdsEqual,
  cloneGalaxyApertureEvaluation, createGalaxyApertureScratch, rankGalaxyApertureCandidates,
  type GalaxyApertureEvaluationResult, type GalaxyApertureScratchBuffer,
} from '../../../services/galaxy/galaxyApertureRanking';
import type { GalaxySpatialHashGrid } from '../../../services/galaxy/galaxySpatialHash';
import { useGalaxyApertureStore } from '../../../stores/useGalaxyApertureStore';
import { useUIStore } from '../../../stores/useUIStore';
import type { SpatialEntityDefinition } from '../../../types/spatial';
import { areSetsEqual, type SpatialEntityStore } from '../entity';
import {
  buildGalaxyApertureCommitOutputs,
  hasGalaxyClampedAnchorDrifted,
  type PinnedEntityIds,
} from './galaxyApertureSyncHelpers';

const APERTURE_EVAL_EPSILON_KPC = 1e-4;
const APERTURE_FRAME_EPSILON_KPC = 0.05;

interface GalaxyApertureCommitSnapshot {
  readonly orderedIds: readonly string[];
  readonly evaluation: GalaxyApertureEvaluationResult;
  readonly focusPointKpc: readonly [number, number, number];
  readonly apertureRadiusKpc: number;
}

interface PendingMicrotaskCommit {
  snapshot: GalaxyApertureCommitSnapshot | null;
  rankedCandidates: readonly GalaxyApertureBodyCandidate[] | null;
  activeSpatialEntities: SpatialEntityDefinition[];
}

const EMPTY_ID_SET: ReadonlySet<string> = new Set<string>();

/** Throttled spatial-hash aperture controller synchronising `/galaxy` scene reticles and `useGalaxyApertureStore`. */
export class GalaxyApertureSyncController {
  private grid: GalaxySpatialHashGrid;
  private landmarkById: ReadonlyMap<string, SpatialEntityDefinition>;
  private storeApi: SpatialEntityStore;
  private onCommittedActiveEntities: ((entities: SpatialEntityDefinition[]) => void) | undefined;
  private onInvalidate: (() => void) | undefined;
  private readonly throttle: GalaxyApertureThrottleController<GalaxyApertureCommitSnapshot>;
  private readonly rankingScratch: GalaxyApertureScratchBuffer = createGalaxyApertureScratch();
  private readonly scratchPinnedIds: { focusedId: string | null; selectedIds: ReadonlySet<string>; hoveredId: string | null } = {
    focusedId: null, selectedIds: EMPTY_ID_SET, hoveredId: null,
  };
  private lastCommittedFocusKpc: readonly [number, number, number] | null = null;
  private lastCommittedRadiusKpc: number | null = null;
  private lastCommittedSnapshot: GalaxyApertureCommitSnapshot | null = null;
  private readonly lastEvaluatedFocusKpc: [number, number, number] = [0, 0, 0];
  private hasEvaluatedFocus = false;
  private lastEvaluatedRadiusKpc: number | null = null;
  private lastEvaluatedCutoff: number | null = null;
  private lastEvaluatedFocusedId: string | null = null;
  private lastEvaluatedSelectedIds = new Set<string>();
  private currentHoveredId: string | null = null;
  private lastCommittedActiveIds: readonly string[] = [];
  private readonly lastCommittedPositionById = new Map<string, readonly [number, number, number]>();
  private lastEvaluatedWhileTransitioning = false;
  private indexDirty = true;
  private inFrameTick = false;
  private pendingMicrotaskCommit: PendingMicrotaskCommit | null = null;
  private commitMicrotaskScheduled = false;
  private disposed = false;
  private readonly flushMicrotaskCommit: () => void;

  constructor(grid: GalaxySpatialHashGrid, landmarkById: ReadonlyMap<string, SpatialEntityDefinition>, storeApi: SpatialEntityStore) {
    this.grid = grid; this.landmarkById = landmarkById; this.storeApi = storeApi;
    this.throttle = new GalaxyApertureThrottleController<GalaxyApertureCommitSnapshot>((snapshot) => { this.applyCommit(snapshot); }, THROTTLE_INTERVAL_MS);
    this.flushMicrotaskCommit = () => {
      this.commitMicrotaskScheduled = false;
      if (this.disposed || !this.pendingMicrotaskCommit) return;
      const pending = this.pendingMicrotaskCommit;
      this.pendingMicrotaskCommit = null;
      if (pending.snapshot && pending.rankedCandidates) {
        this.commitToStoresAndReact(pending.snapshot, pending.rankedCandidates, pending.activeSpatialEntities);
      } else {
        this.onCommittedActiveEntities?.(pending.activeSpatialEntities);
        this.onInvalidate?.();
      }
    };
  }

  syncRefs(storeApi: SpatialEntityStore, onCommittedActiveEntities: ((entities: SpatialEntityDefinition[]) => void) | undefined, onInvalidate: (() => void) | undefined): void {
    this.storeApi = storeApi; this.onCommittedActiveEntities = onCommittedActiveEntities; this.onInvalidate = onInvalidate;
  }

  updateIndex(grid: GalaxySpatialHashGrid, landmarkById: ReadonlyMap<string, SpatialEntityDefinition>): void {
    this.grid = grid; this.landmarkById = landmarkById; this.indexDirty = true; this.hasEvaluatedFocus = false;
  }

  tickAperture(focusTuple: readonly [number, number, number], apertureRadiusKpc: number, viewportWidthPx: number | undefined, pinnedFocusedId: string | null, pinnedSelectedIds: ReadonlySet<string>, pinnedHoveredId: string | null): void {
    if (this.disposed) return;
    this.inFrameTick = true;
    try {
      this.currentHoveredId = pinnedHoveredId;
      const cutoff = getApertureActiveCutoff(viewportWidthPx ?? 0);
      const prev = this.lastEvaluatedFocusKpc;
      const pinnedUnchanged =
        pinnedFocusedId === this.lastEvaluatedFocusedId &&
        areSetsEqual(pinnedSelectedIds, this.lastEvaluatedSelectedIds);
      const isTransitioning = useUIStore.getState().isCameraTransitioning;
      if (isTransitioning && this.hasEvaluatedFocus && !this.indexDirty && pinnedUnchanged) {
        this.lastEvaluatedWhileTransitioning = true;
        return;
      }
      if (
        !this.indexDirty && !this.lastEvaluatedWhileTransitioning &&
        this.hasEvaluatedFocus && this.lastEvaluatedRadiusKpc !== null &&
        cutoff === this.lastEvaluatedCutoff && pinnedUnchanged &&
        Math.abs(focusTuple[0] - prev[0]) <= APERTURE_EVAL_EPSILON_KPC && Math.abs(focusTuple[1] - prev[1]) <= APERTURE_EVAL_EPSILON_KPC &&
        Math.abs(focusTuple[2] - prev[2]) <= APERTURE_EVAL_EPSILON_KPC && Math.abs(apertureRadiusKpc - this.lastEvaluatedRadiusKpc) <= APERTURE_EVAL_EPSILON_KPC
      ) return;
      this.indexDirty = false;
      this.lastEvaluatedWhileTransitioning = isTransitioning;
      prev[0] = focusTuple[0]; prev[1] = focusTuple[1]; prev[2] = focusTuple[2];
      this.hasEvaluatedFocus = true; this.lastEvaluatedRadiusKpc = apertureRadiusKpc; this.lastEvaluatedCutoff = cutoff;
      this.lastEvaluatedFocusedId = pinnedFocusedId;
      if (!areSetsEqual(pinnedSelectedIds, this.lastEvaluatedSelectedIds)) {
        this.lastEvaluatedSelectedIds.clear();
        for (const id of pinnedSelectedIds) this.lastEvaluatedSelectedIds.add(id);
      }
      const evaluation = rankGalaxyApertureCandidates({
        grid: this.grid, focusKpc: focusTuple, apertureRadiusKpc, maxActiveEntities: cutoff, scratch: this.rankingScratch,
      });
      const lastIds = this.throttle.getLastCommittedIds();
      const idsChanged = lastIds === null || !areOrderedIdsEqual(lastIds, evaluation.orderedIds);
      const pf = this.lastCommittedFocusKpc, pr = this.lastCommittedRadiusKpc;
      const frameMoved = !isTransitioning && (
        pf === null || pr === null ||
        Math.abs(focusTuple[0] - pf[0]) > APERTURE_FRAME_EPSILON_KPC || Math.abs(focusTuple[1] - pf[1]) > APERTURE_FRAME_EPSILON_KPC ||
        Math.abs(focusTuple[2] - pf[2]) > APERTURE_FRAME_EPSILON_KPC || Math.abs(apertureRadiusKpc - pr) > APERTURE_FRAME_EPSILON_KPC
      );
      const anchorDrifted = !isTransitioning && hasGalaxyClampedAnchorDrifted(
        evaluation, this.grid, this.populateScratchPinnedIds(pinnedHoveredId), focusTuple, apertureRadiusKpc, this.lastCommittedPositionById,
      );
      if (!idsChanged) {
        if (!pinnedUnchanged && !frameMoved && !anchorDrifted) {
          this.rebuildActiveEntities(this.currentHoveredId);
          return;
        }
        if (!frameMoved && !anchorDrifted) return;
      }
      const clonedEvaluation = cloneGalaxyApertureEvaluation(evaluation);
      this.throttle.submit({
        orderedIds: clonedEvaluation.orderedIds, evaluation: clonedEvaluation,
        focusPointKpc: [focusTuple[0], focusTuple[1], focusTuple[2]], apertureRadiusKpc,
      }, !idsChanged);
    } finally {
      this.inFrameTick = false;
    }
  }

  private populateScratchPinnedIds(hoveredId: string | null): PinnedEntityIds {
    const storeState = this.storeApi.getState();
    const overrideEntity = useGalaxyApertureStore.getState().focusedOverrideEntity;
    this.scratchPinnedIds.focusedId = overrideEntity ? overrideEntity.id : storeState.focusedId;
    this.scratchPinnedIds.selectedIds = storeState.selectedIds;
    this.scratchPinnedIds.hoveredId = hoveredId;
    return this.scratchPinnedIds;
  }

  private getPinnedIds(hoveredId: string | null): PinnedEntityIds {
    const p = this.populateScratchPinnedIds(hoveredId);
    return { focusedId: p.focusedId, selectedIds: p.selectedIds, hoveredId: p.hoveredId };
  }

  onHoveredIdChanged(hoveredId: string | null): void {
    if (this.disposed) return;
    this.currentHoveredId = hoveredId;
    this.rebuildActiveEntities(hoveredId);
  }

  private recordCommittedPositions(entities: readonly SpatialEntityDefinition[]): void {
    this.lastCommittedPositionById.clear();
    for (let i = 0; i < entities.length; i++) {
      const e = entities[i];
      if (e && Array.isArray(e.position)) {
        this.lastCommittedPositionById.set(e.id, [e.position[0], e.position[1], e.position[2]]);
      }
    }
  }

  rebuildActiveEntities(hoveredId: string | null = this.currentHoveredId): void {
    if (this.disposed) return;
    const snapshot = this.lastCommittedSnapshot;
    if (!snapshot) return;
    const { activeSpatialEntities } = buildGalaxyApertureCommitOutputs(
      snapshot.evaluation, this.grid, this.landmarkById, this.getPinnedIds(hoveredId),
      snapshot.focusPointKpc, snapshot.apertureRadiusKpc, false,
    );
    const unchanged =
      activeSpatialEntities.length === this.lastCommittedActiveIds.length &&
      activeSpatialEntities.every((e, i) => e.id === this.lastCommittedActiveIds[i]);
    if (unchanged) return;
    this.lastCommittedActiveIds = activeSpatialEntities.map((e) => e.id);
    this.recordCommittedPositions(activeSpatialEntities);
    if (this.inFrameTick) {
      if (this.pendingMicrotaskCommit) {
        this.pendingMicrotaskCommit.activeSpatialEntities = activeSpatialEntities;
      } else {
        this.pendingMicrotaskCommit = { snapshot: null, rankedCandidates: null, activeSpatialEntities };
      }
      this.scheduleMicrotaskCommit();
      return;
    }
    if (this.pendingMicrotaskCommit) {
      this.pendingMicrotaskCommit.activeSpatialEntities = activeSpatialEntities;
    }
    this.onCommittedActiveEntities?.(activeSpatialEntities);
    this.onInvalidate?.();
  }

  private applyCommit(snapshot: GalaxyApertureCommitSnapshot): void {
    if (this.disposed) return;
    this.lastCommittedSnapshot = snapshot;
    this.lastCommittedFocusKpc = snapshot.focusPointKpc;
    this.lastCommittedRadiusKpc = snapshot.apertureRadiusKpc;
    const { rankedCandidates, activeSpatialEntities } = buildGalaxyApertureCommitOutputs(
      snapshot.evaluation, this.grid, this.landmarkById, this.getPinnedIds(this.currentHoveredId),
      snapshot.focusPointKpc, snapshot.apertureRadiusKpc, true,
    );
    this.lastCommittedActiveIds = activeSpatialEntities.map((e) => e.id);
    this.recordCommittedPositions(activeSpatialEntities);
    if (this.inFrameTick) {
      this.pendingMicrotaskCommit = { snapshot, rankedCandidates, activeSpatialEntities };
      this.scheduleMicrotaskCommit();
      return;
    }
    this.pendingMicrotaskCommit = null;
    this.commitToStoresAndReact(snapshot, rankedCandidates, activeSpatialEntities);
  }

  private scheduleMicrotaskCommit(): void {
    if (this.commitMicrotaskScheduled) return;
    this.commitMicrotaskScheduled = true;
    queueMicrotask(this.flushMicrotaskCommit);
  }

  private commitToStoresAndReact(
    snapshot: GalaxyApertureCommitSnapshot,
    rankedCandidates: readonly GalaxyApertureBodyCandidate[],
    activeSpatialEntities: SpatialEntityDefinition[],
  ): void {
    const store = this.storeApi.getState();
    store.setApertureIds(new Set(snapshot.orderedIds));
    store.setApertureFrame(snapshot.focusPointKpc, snapshot.apertureRadiusKpc);
    this.onCommittedActiveEntities?.(activeSpatialEntities);
    useGalaxyApertureStore.getState().commitApertureSnapshot({
      rankedCandidates, activeOrderedIds: snapshot.orderedIds,
      focusPointKpc: snapshot.focusPointKpc, apertureRadiusKpc: snapshot.apertureRadiusKpc,
    });
    this.onInvalidate?.();
  }

  dispose(): void {
    this.disposed = true;
    this.pendingMicrotaskCommit = null;
    this.commitMicrotaskScheduled = false;
    this.onCommittedActiveEntities = undefined;
    this.onInvalidate = undefined;
    this.throttle.dispose();
  }
}
