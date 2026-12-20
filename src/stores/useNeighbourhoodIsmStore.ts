import { create } from 'zustand';
import { GALACTIC_FRAME } from '../config/referenceFrames';
import { areOrderedIdsEqual } from '../services/galaxy/galaxyApertureRanking';
import type { NeighbourhoodIsmBodyCandidate } from '../services/galaxy/neighbourhoodIsmPacker';
import type { SpatialEntityDefinition } from '../types/spatial';

export type { NeighbourhoodIsmBodyCandidate };

/** Snapshot payload committed into `useNeighbourhoodIsmStore`. */
export interface NeighbourhoodIsmSnapshotPayload {
  readonly rankedIsmCandidates: readonly NeighbourhoodIsmBodyCandidate[];
  readonly activeOrderedIsmIds: readonly string[];
  readonly activeIsmSpatialEntities: readonly SpatialEntityDefinition[];
  readonly pinnedIsmSpatialEntities: readonly SpatialEntityDefinition[];
  readonly totalInApertureIsmCount: number;
  readonly focusPointPc: readonly [number, number, number];
  readonly apertureRadiusPc: number;
  readonly revision: number;
}

/** Read-only state fields held by `useNeighbourhoodIsmStore`. */
export interface NeighbourhoodIsmState {
  readonly rankedIsmCandidates: readonly NeighbourhoodIsmBodyCandidate[];
  readonly activeOrderedIsmIds: readonly string[];
  readonly activeIsmSpatialEntities: readonly SpatialEntityDefinition[];
  readonly pinnedIsmSpatialEntities: readonly SpatialEntityDefinition[];
  readonly totalInApertureIsmCount: number;
  readonly focusPointPc: readonly [number, number, number];
  readonly apertureRadiusPc: number;
  readonly revision: number;
}

/** Store actions for updating or resetting Neighbourhood ISM state. */
export interface NeighbourhoodIsmActions {
  readonly commitIsmSnapshot: (snapshot: NeighbourhoodIsmSnapshotPayload) => void;
  readonly resetNeighbourhoodIsmStore: () => void;
}

/** Combined state and action contract for `useNeighbourhoodIsmStore`. */
export type NeighbourhoodIsmStore = NeighbourhoodIsmState & NeighbourhoodIsmActions;

const EMPTY_CANDIDATES: readonly NeighbourhoodIsmBodyCandidate[] = [];
const EMPTY_IDS: readonly string[] = [];
const EMPTY_ENTITIES: readonly SpatialEntityDefinition[] = [];
const DEFAULT_FOCUS_POINT_PC: readonly [number, number, number] = [0, 0, 0];

/** Default initial state for `useNeighbourhoodIsmStore`. */
export const INITIAL_NEIGHBOURHOOD_ISM_STATE: NeighbourhoodIsmState = {
  rankedIsmCandidates: EMPTY_CANDIDATES,
  activeOrderedIsmIds: EMPTY_IDS,
  activeIsmSpatialEntities: EMPTY_ENTITIES,
  pinnedIsmSpatialEntities: EMPTY_ENTITIES,
  totalInApertureIsmCount: 0,
  focusPointPc: DEFAULT_FOCUS_POINT_PC,
  apertureRadiusPc: GALACTIC_FRAME.radius,
  revision: 0,
};

function areTuplesEqual3(
  a: readonly [number, number, number],
  b: readonly [number, number, number],
): boolean {
  return a[0] === b[0] && a[1] === b[1] && a[2] === b[2];
}

function areCandidatesEqual(
  a: readonly NeighbourhoodIsmBodyCandidate[],
  b: readonly NeighbourhoodIsmBodyCandidate[],
): boolean {
  if (a === b) return true;
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    const itemA = a[i], itemB = b[i];
    if (!itemA || !itemB) return false;
    if (
      itemA.id !== itemB.id ||
      itemA.name !== itemB.name ||
      itemA.characteristicRadiusPc !== itemB.characteristicRadiusPc ||
      itemA.kindCode !== itemB.kindCode ||
      itemA.confidenceCode !== itemB.confidenceCode ||
      itemA.isLandmark !== itemB.isLandmark ||
      !areTuplesEqual3(itemA.positionPc, itemB.positionPc)
    ) {
      return false;
    }
  }
  return true;
}

function extractPosTuple(pos: SpatialEntityDefinition['position']): readonly [number, number, number] {
  return Array.isArray(pos) ? [pos[0], pos[1], pos[2]] : [pos.x, pos.y, pos.z];
}

function areEntitiesEqual(
  a: readonly SpatialEntityDefinition[],
  b: readonly SpatialEntityDefinition[],
): boolean {
  if (a === b) return true;
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    const entA = a[i], entB = b[i];
    if (!entA || !entB) return false;
    if (
      entA.id !== entB.id ||
      entA.name !== entB.name ||
      entA.classification !== entB.classification ||
      entA.data?.reticleType !== entB.data?.reticleType ||
      entA.data?.radiusPc !== entB.data?.radiusPc ||
      entA.data?.isIsmStructure !== entB.data?.isIsmStructure ||
      !areTuplesEqual3(extractPosTuple(entA.position), extractPosTuple(entB.position))
    ) {
      return false;
    }
  }
  return true;
}

/**
 * Zustand store bridging `/neighbourhood` LOD 2 ISM aperture evaluation with HUD panels
 * and scene label overlays.
 */
export const useNeighbourhoodIsmStore = create<NeighbourhoodIsmStore>()((set) => ({
  ...INITIAL_NEIGHBOURHOOD_ISM_STATE,

  commitIsmSnapshot: (snapshot) =>
    set((state) => {
      const nextPinned = snapshot.pinnedIsmSpatialEntities;
      const idsUnchanged = areOrderedIdsEqual(state.activeOrderedIsmIds, snapshot.activeOrderedIsmIds);
      const focusUnchanged = areTuplesEqual3(state.focusPointPc, snapshot.focusPointPc);
      const radiusUnchanged = state.apertureRadiusPc === snapshot.apertureRadiusPc;
      const revisionUnchanged = state.revision === snapshot.revision;
      const totalUnchanged = state.totalInApertureIsmCount === snapshot.totalInApertureIsmCount;
      const candidatesUnchanged = areCandidatesEqual(state.rankedIsmCandidates, snapshot.rankedIsmCandidates);
      const entitiesUnchanged = areEntitiesEqual(state.activeIsmSpatialEntities, snapshot.activeIsmSpatialEntities);
      const pinnedUnchanged = areEntitiesEqual(state.pinnedIsmSpatialEntities, nextPinned);

      if (
        idsUnchanged &&
        focusUnchanged &&
        radiusUnchanged &&
        revisionUnchanged &&
        totalUnchanged &&
        candidatesUnchanged &&
        entitiesUnchanged &&
        pinnedUnchanged
      ) {
        return state;
      }

      return {
        rankedIsmCandidates: candidatesUnchanged ? state.rankedIsmCandidates : snapshot.rankedIsmCandidates,
        activeOrderedIsmIds: idsUnchanged ? state.activeOrderedIsmIds : snapshot.activeOrderedIsmIds,
        activeIsmSpatialEntities: entitiesUnchanged ? state.activeIsmSpatialEntities : snapshot.activeIsmSpatialEntities,
        pinnedIsmSpatialEntities: pinnedUnchanged ? state.pinnedIsmSpatialEntities : nextPinned,
        totalInApertureIsmCount: snapshot.totalInApertureIsmCount,
        focusPointPc: focusUnchanged
          ? state.focusPointPc
          : [snapshot.focusPointPc[0], snapshot.focusPointPc[1], snapshot.focusPointPc[2]],
        apertureRadiusPc: snapshot.apertureRadiusPc,
        revision: snapshot.revision,
      };
    }),

  resetNeighbourhoodIsmStore: () => set({ ...INITIAL_NEIGHBOURHOOD_ISM_STATE }),
}));
