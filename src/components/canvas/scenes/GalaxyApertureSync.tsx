import React, { useEffect, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import type { GalaxyApertureBodyCandidate } from '../../../services/details/galaxyBodiesExtractor';
import { getApertureActiveCutoff } from '../../../services/deviceTierService';
import {
  GalaxyApertureThrottleController, THROTTLE_INTERVAL_MS, areOrderedIdsEqual,
  rankGalaxyApertureCandidates, type GalaxyApertureEvaluationResult,
} from '../../../services/galaxy/galaxyApertureRanking';
import type { GalaxySpatialHashGrid } from '../../../services/galaxy/galaxySpatialHash';
import { useGalaxyApertureStore } from '../../../stores/useGalaxyApertureStore';
import { useIsomorphicLayoutEffect } from '../../../hooks/useIsomorphicLayoutEffect';
import { useLazyRef } from '../../../hooks/useLazyRef';
import type { CelestialSymbolType } from '../../../types/astro';
import type { CelestialClassification, SpatialEntityDefinition } from '../../../types/spatial';
import { useSpatialEntityStoreApi, type SpatialEntityStore } from '../entity';
import { FRAME_PRIORITY } from '../engineConfig';
import { useSpatialFrameSafe } from '../instrument/spatialFrameContext';

const APERTURE_EVAL_EPSILON_KPC = 1e-4;
const APERTURE_FRAME_EPSILON_KPC = 0.05;
const LANDMARK_MIN_PROMINENCE_KPC = 0.35;
export const MAX_GALAXY_SCENE_ENTITIES = 12;

export interface GalaxyApertureSyncProps {
  readonly grid: GalaxySpatialHashGrid;
  readonly landmarkById: ReadonlyMap<string, SpatialEntityDefinition>;
  readonly onCommittedActiveEntities?: (entities: SpatialEntityDefinition[]) => void;
}

interface GalaxyApertureCommitSnapshot {
  readonly orderedIds: readonly string[];
  readonly evaluation: GalaxyApertureEvaluationResult;
  readonly focusPointKpc: readonly [number, number, number];
  readonly apertureRadiusKpc: number;
}

const SYMBOL_TYPES: ReadonlySet<string> = new Set<CelestialSymbolType>([
  'star', 'stellar-system', 'multiple-system', 'brown-dwarf', 'white-dwarf', 'neutron-star',
  'pulsar', 'hazard', 'black-hole', 'barycentre', 'stellar-cluster', 'construct', 'spacecraft',
  'terrestrial', 'super-earth', 'gas-giant', 'ice-giant', 'dwarf-planet', 'moon', 'asteroid',
  'comet', 'belt', 'asteroid-belt', 'kuiper-belt', 'kuiper-belt-object', 'oort-cloud',
  'debris-disk', 'nebula', 'ism', 'supernova-remnant', 'habitable-zone',
]);

function isCelestialSymbolType(value: unknown): value is CelestialSymbolType { return typeof value === 'string' && SYMBOL_TYPES.has(value); }

function resolveCandidateSymbol(base: SpatialEntityDefinition | undefined): CelestialSymbolType | undefined {
  const raw = base?.data?.reticleType;
  return isCelestialSymbolType(raw) ? raw : base?.classification;
}

interface PinnedEntityIds { readonly focusedId: string | null; readonly selectedId: string | null; readonly hoveredId: string | null; }

function buildCommitOutputs(
  evaluation: GalaxyApertureEvaluationResult,
  landmarkById: ReadonlyMap<string, SpatialEntityDefinition>,
  pinned: PinnedEntityIds,
  includeCandidates: boolean,
): { readonly rankedCandidates: readonly GalaxyApertureBodyCandidate[]; readonly activeSpatialEntities: SpatialEntityDefinition[] } {
  const rankedCandidates: GalaxyApertureBodyCandidate[] = [];
  const activeSpatialEntities: SpatialEntityDefinition[] = [];
  for (let i = 0; i < evaluation.rankedItems.length; i++) {
    const ranked = evaluation.rankedItems[i];
    if (!ranked) continue;
    const { item, alwaysShowActiveLabel } = ranked;
    const base = landmarkById.get(item.entityId);
    if (includeCandidates) {
      const candidateSymbol = resolveCandidateSymbol(base);
      rankedCandidates.push({
        id: item.entityId, name: base?.name ?? item.name, positionKpc: item.centerKpc,
        ...(item.characteristicRadiusKpc > 0 ? { characteristicRadiusKpc: item.characteristicRadiusKpc } : {}),
        ...(item.kindCode >= 0 ? { kindCode: item.kindCode } : {}),
        ...(candidateSymbol ? { classification: candidateSymbol } : {}),
        ...(item.confidenceCode > 0 ? { confidenceCode: item.confidenceCode } : {}),
        isLandmark: item.isLandmark,
      });
    }
    const isPinned = item.entityId === pinned.focusedId || item.entityId === pinned.selectedId || item.entityId === pinned.hoveredId;
    if (i < MAX_GALAXY_SCENE_ENTITIES || isPinned) {
      const classification: CelestialClassification = base?.classification ?? (item.isLandmark ? 'barycentre' : 'stellar-cluster');
      activeSpatialEntities.push({
        id: item.entityId, name: base?.name ?? item.name, position: [item.centerKpc[0], item.centerKpc[1], item.centerKpc[2]],
        classification, ...(base?.spectralType ? { spectralType: base.spectralType } : {}),
        ...(base?.multiplicity !== undefined ? { multiplicity: base.multiplicity } : {}),
        ...(base?.planets ? { planets: base.planets } : {}),
        ...(alwaysShowActiveLabel ? { alwaysShowActiveLabel: true } : {}),
      });
    }
  }
  return { rankedCandidates, activeSpatialEntities };
}

class GalaxyApertureSyncController {
  private grid: GalaxySpatialHashGrid;
  private landmarkById: ReadonlyMap<string, SpatialEntityDefinition>;
  private storeApi: SpatialEntityStore;
  private readonly scratchQueryIndices: number[];
  private onCommittedActiveEntities: ((entities: SpatialEntityDefinition[]) => void) | undefined;
  private onInvalidate: (() => void) | undefined;
  private readonly throttle: GalaxyApertureThrottleController<GalaxyApertureCommitSnapshot>;
  private lastCommittedFocusKpc: readonly [number, number, number] | null = null;
  private lastCommittedRadiusKpc: number | null = null;
  private lastCommittedSnapshot: GalaxyApertureCommitSnapshot | null = null;
  private readonly lastEvaluatedFocusKpc: [number, number, number] = [0, 0, 0];
  private hasEvaluatedFocus = false;
  private lastEvaluatedRadiusKpc: number | null = null;
  private lastEvaluatedCutoff: number | null = null;
  private lastEvaluatedFocusedId: string | null = null;
  private lastEvaluatedSelectedId: string | null = null;
  private currentHoveredId: string | null = null;
  private lastCommittedActiveIds: readonly string[] = [];
  private indexDirty = true;
  private disposed = false;

  constructor(grid: GalaxySpatialHashGrid, landmarkById: ReadonlyMap<string, SpatialEntityDefinition>, storeApi: SpatialEntityStore, scratchQueryIndices: number[]) {
    this.grid = grid; this.landmarkById = landmarkById; this.storeApi = storeApi; this.scratchQueryIndices = scratchQueryIndices;
    this.throttle = new GalaxyApertureThrottleController<GalaxyApertureCommitSnapshot>((snapshot) => { this.applyCommit(snapshot); }, THROTTLE_INTERVAL_MS);
  }

  syncRefs(storeApi: SpatialEntityStore, onCommittedActiveEntities: ((entities: SpatialEntityDefinition[]) => void) | undefined, onInvalidate: (() => void) | undefined): void {
    this.storeApi = storeApi; this.onCommittedActiveEntities = onCommittedActiveEntities; this.onInvalidate = onInvalidate;
  }

  updateIndex(grid: GalaxySpatialHashGrid, landmarkById: ReadonlyMap<string, SpatialEntityDefinition>): void {
    this.grid = grid; this.landmarkById = landmarkById; this.indexDirty = true; this.hasEvaluatedFocus = false;
  }

  tickAperture(focusTuple: readonly [number, number, number], apertureRadiusKpc: number, viewportWidthPx: number | undefined, pinnedFocusedId: string | null, pinnedSelectedId: string | null, pinnedHoveredId: string | null): void {
    if (this.disposed) return;
    this.currentHoveredId = pinnedHoveredId;
    const cutoff = getApertureActiveCutoff(viewportWidthPx);
    const prev = this.lastEvaluatedFocusKpc;
    if (
      !this.indexDirty && this.hasEvaluatedFocus && this.lastEvaluatedRadiusKpc !== null &&
      cutoff === this.lastEvaluatedCutoff && pinnedFocusedId === this.lastEvaluatedFocusedId && pinnedSelectedId === this.lastEvaluatedSelectedId &&
      Math.abs(focusTuple[0] - prev[0]) <= APERTURE_EVAL_EPSILON_KPC && Math.abs(focusTuple[1] - prev[1]) <= APERTURE_EVAL_EPSILON_KPC &&
      Math.abs(focusTuple[2] - prev[2]) <= APERTURE_EVAL_EPSILON_KPC && Math.abs(apertureRadiusKpc - this.lastEvaluatedRadiusKpc) <= APERTURE_EVAL_EPSILON_KPC
    ) return;
    this.indexDirty = false;
    prev[0] = focusTuple[0]; prev[1] = focusTuple[1]; prev[2] = focusTuple[2];
    this.hasEvaluatedFocus = true; this.lastEvaluatedRadiusKpc = apertureRadiusKpc; this.lastEvaluatedCutoff = cutoff;
    this.lastEvaluatedFocusedId = pinnedFocusedId; this.lastEvaluatedSelectedId = pinnedSelectedId;
    const evaluation = rankGalaxyApertureCandidates({
      grid: this.grid, focusKpc: focusTuple, apertureRadiusKpc, maxActiveEntities: cutoff,
      focusedEntityId: pinnedFocusedId, selectedEntityId: pinnedSelectedId,
      landmarkMinProminenceRadiusKpc: LANDMARK_MIN_PROMINENCE_KPC, scratchIndices: this.scratchQueryIndices,
    });
    const lastIds = this.throttle.getLastCommittedIds();
    const idsChanged = lastIds === null || !areOrderedIdsEqual(lastIds, evaluation.orderedIds);
    if (!idsChanged) {
      const pf = this.lastCommittedFocusKpc, pr = this.lastCommittedRadiusKpc;
      const frameMoved = pf === null || pr === null ||
        Math.abs(focusTuple[0] - pf[0]) > APERTURE_FRAME_EPSILON_KPC || Math.abs(focusTuple[1] - pf[1]) > APERTURE_FRAME_EPSILON_KPC ||
        Math.abs(focusTuple[2] - pf[2]) > APERTURE_FRAME_EPSILON_KPC || Math.abs(apertureRadiusKpc - pr) > APERTURE_FRAME_EPSILON_KPC;
      if (!frameMoved) return;
    }
    this.throttle.submit({ orderedIds: evaluation.orderedIds, evaluation, focusPointKpc: [focusTuple[0], focusTuple[1], focusTuple[2]], apertureRadiusKpc }, !idsChanged);
  }

  private getPinnedIds(hoveredId: string | null): PinnedEntityIds {
    const storeState = this.storeApi.getState();
    const overrideEntity = useGalaxyApertureStore.getState().focusedOverrideEntity;
    return { focusedId: overrideEntity ? overrideEntity.id : storeState.focusedId, selectedId: storeState.selectedId, hoveredId };
  }

  onHoveredIdChanged(hoveredId: string | null): void {
    if (this.disposed) return;
    this.currentHoveredId = hoveredId;
    const snapshot = this.lastCommittedSnapshot;
    if (!snapshot) return;
    const { activeSpatialEntities } = buildCommitOutputs(snapshot.evaluation, this.landmarkById, this.getPinnedIds(hoveredId), false);
    const unchanged =
      activeSpatialEntities.length === this.lastCommittedActiveIds.length &&
      activeSpatialEntities.every((e, i) => e.id === this.lastCommittedActiveIds[i]);
    if (unchanged) return;
    this.lastCommittedActiveIds = activeSpatialEntities.map((e) => e.id);
    this.onCommittedActiveEntities?.(activeSpatialEntities);
    this.onInvalidate?.();
  }

  private applyCommit(snapshot: GalaxyApertureCommitSnapshot): void {
    if (this.disposed) return;
    this.lastCommittedSnapshot = snapshot;
    this.lastCommittedFocusKpc = snapshot.focusPointKpc;
    this.lastCommittedRadiusKpc = snapshot.apertureRadiusKpc;
    const store = this.storeApi.getState();
    const { rankedCandidates, activeSpatialEntities } = buildCommitOutputs(snapshot.evaluation, this.landmarkById, this.getPinnedIds(this.currentHoveredId), true);
    this.lastCommittedActiveIds = activeSpatialEntities.map((e) => e.id);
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
    this.throttle.dispose();
  }
}

/**
 * Evaluates `/galaxy` `GalaxySpatialHashGrid` membership inside `useFrame` with zero hot-path
 * heap allocations and synchronises scene reticles and `<BodiesPanel scope="galaxy" />` at `<= 10 Hz`.
 */
export const GalaxyApertureSync: React.FC<GalaxyApertureSyncProps> = React.memo(
  ({ grid, landmarkById, onCommittedActiveEntities }) => {
    const frameCtx = useSpatialFrameSafe();
    const storeApi = useSpatialEntityStoreApi();
    const invalidate = useThree((s) => s.invalidate);
    const scratchQueryIndicesRef = useLazyRef<number[]>(() => []);
    const scratchFocusTupleRef = useLazyRef<[number, number, number]>(() => [0, 0, 0]);
    const controllerRef = useRef<GalaxyApertureSyncController | null>(null);
    const latestRefs = useRef({ grid, landmarkById, storeApi, onCommittedActiveEntities, invalidate });

    useIsomorphicLayoutEffect(() => {
      latestRefs.current.grid = grid;
      latestRefs.current.landmarkById = landmarkById;
      latestRefs.current.storeApi = storeApi;
      latestRefs.current.onCommittedActiveEntities = onCommittedActiveEntities;
      latestRefs.current.invalidate = invalidate;
      controllerRef.current?.syncRefs(storeApi, onCommittedActiveEntities, invalidate);
    });

    useIsomorphicLayoutEffect(() => {
      const refs = latestRefs.current;
      const controller = new GalaxyApertureSyncController(
        refs.grid, refs.landmarkById, refs.storeApi, scratchQueryIndicesRef.current,
      );
      controller.syncRefs(refs.storeApi, refs.onCommittedActiveEntities, refs.invalidate);
      controllerRef.current = controller;
      return () => {
        controller.dispose();
        if (controllerRef.current === controller) controllerRef.current = null;
      };
    }, [scratchQueryIndicesRef]);

    useEffect(() => {
      controllerRef.current?.updateIndex(grid, landmarkById);
      invalidate?.();
    }, [grid, landmarkById, invalidate]);

    useEffect(() => {
      return storeApi.subscribe((state, prev) => {
        if (state.hoveredId !== prev.hoveredId) controllerRef.current?.onHoveredIdChanged(state.hoveredId);
      });
    }, [storeApi]);

    useFrame((r3fState) => {
      const frameState = frameCtx?.frameRef?.current;
      const controller = controllerRef.current;
      if (!frameState || !controller) return;
      const fp = frameState.focusPoint;
      const focusTuple = scratchFocusTupleRef.current;
      focusTuple[0] = fp.x; focusTuple[1] = fp.y; focusTuple[2] = fp.z;
      const storeState = storeApi.getState();
      const overrideEntity = useGalaxyApertureStore.getState().focusedOverrideEntity;
      const pinnedFocusedId = overrideEntity ? overrideEntity.id : storeState.focusedId;
      controller.tickAperture(
        focusTuple, frameState.apertureRadius, r3fState?.size?.width,
        pinnedFocusedId, storeState.selectedId, storeState.hoveredId,
      );
    }, FRAME_PRIORITY.entityAperture);

    return null;
  },
);

GalaxyApertureSync.displayName = 'GalaxyApertureSync';
