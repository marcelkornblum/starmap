import { create } from 'zustand';
import { MACRO_GALAXY_FRAME } from '../config/referenceFrames';
import type { GalaxyApertureBodyCandidate } from '../services/details/galaxyBodiesExtractor';
import { areOrderedIdsEqual } from '../services/galaxy/galaxyApertureRanking';
import type { SpatialEntityDefinition } from '../types/spatial';

export interface GalaxyApertureSnapshotPayload {
  readonly rankedCandidates: readonly GalaxyApertureBodyCandidate[];
  readonly activeOrderedIds: readonly string[];
  readonly focusPointKpc: readonly [number, number, number];
  readonly apertureRadiusKpc: number;
}

export interface GalaxyApertureState {
  readonly rankedCandidates: readonly GalaxyApertureBodyCandidate[];
  readonly activeOrderedIds: readonly string[];
  readonly focusPointKpc: readonly [number, number, number];
  readonly apertureRadiusKpc: number;
  readonly focusedOverrideEntity: SpatialEntityDefinition | null;
}

export interface GalaxyApertureActions {
  readonly commitApertureSnapshot: (snapshot: GalaxyApertureSnapshotPayload) => void;
  readonly setFocusedOverrideEntity: (entity: SpatialEntityDefinition | null) => void;
  readonly resetGalaxyApertureStore: () => void;
}

export type GalaxyApertureStore = GalaxyApertureState & GalaxyApertureActions;

const EMPTY_RANKED_CANDIDATES: readonly GalaxyApertureBodyCandidate[] = [];
const EMPTY_ORDERED_IDS: readonly string[] = [];
const DEFAULT_FOCUS_POINT_KPC: readonly [number, number, number] = [0, 0, 0];

export const INITIAL_GALAXY_APERTURE_STATE: GalaxyApertureState = {
  rankedCandidates: EMPTY_RANKED_CANDIDATES,
  activeOrderedIds: EMPTY_ORDERED_IDS,
  focusPointKpc: DEFAULT_FOCUS_POINT_KPC,
  apertureRadiusKpc: MACRO_GALAXY_FRAME.radius,
  focusedOverrideEntity: null,
};

function areTuplesEqual3(
  a: readonly [number, number, number],
  b: readonly [number, number, number],
): boolean {
  return a[0] === b[0] && a[1] === b[1] && a[2] === b[2];
}

function areCandidatesEqual(
  a: readonly GalaxyApertureBodyCandidate[],
  b: readonly GalaxyApertureBodyCandidate[],
): boolean {
  if (a === b) return true;
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    const itemA = a[i];
    const itemB = b[i];
    if (!itemA || !itemB) return false;
    if (
      itemA.id !== itemB.id ||
      itemA.name !== itemB.name ||
      itemA.characteristicRadiusKpc !== itemB.characteristicRadiusKpc ||
      itemA.kindCode !== itemB.kindCode ||
      itemA.classification !== itemB.classification ||
      itemA.confidence !== itemB.confidence ||
      itemA.confidenceCode !== itemB.confidenceCode ||
      itemA.isLandmark !== itemB.isLandmark ||
      !areTuplesEqual3(itemA.positionKpc, itemB.positionKpc)
    ) {
      return false;
    }
  }
  return true;
}

function extractEntityPositionTuple(
  pos: SpatialEntityDefinition['position'],
): readonly [number, number, number] {
  return Array.isArray(pos) ? [pos[0], pos[1], pos[2]] : [pos.x, pos.y, pos.z];
}

function areOverrideEntitiesEqual(
  a: SpatialEntityDefinition | null,
  b: SpatialEntityDefinition | null,
): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  return (
    a.id === b.id &&
    a.name === b.name &&
    a.classification === b.classification &&
    a.spectralType === b.spectralType &&
    a.multiplicity === b.multiplicity &&
    a.alwaysShowActiveLabel === b.alwaysShowActiveLabel &&
    areTuplesEqual3(
      extractEntityPositionTuple(a.position),
      extractEntityPositionTuple(b.position),
    )
  );
}

/**
 * Zustand store bridging `/galaxy` 3D spatial-hash aperture commits (`GalaxyScene`)
 * with HUD panels (`useGalaxyViewModel` -> `<BodiesPanel scope="galaxy" />`) and
 * URL-hydrated focus overrides (`focusedOverrideEntity`).
 */
export const useGalaxyApertureStore = create<GalaxyApertureStore>()((set) => ({
  ...INITIAL_GALAXY_APERTURE_STATE,

  commitApertureSnapshot: (snapshot) =>
    set((state) => {
      const idsUnchanged = areOrderedIdsEqual(state.activeOrderedIds, snapshot.activeOrderedIds);
      const focusUnchanged = areTuplesEqual3(state.focusPointKpc, snapshot.focusPointKpc);
      const radiusUnchanged = state.apertureRadiusKpc === snapshot.apertureRadiusKpc;
      const candidatesUnchanged = areCandidatesEqual(
        state.rankedCandidates,
        snapshot.rankedCandidates,
      );

      if (idsUnchanged && focusUnchanged && radiusUnchanged && candidatesUnchanged) {
        return state;
      }

      return {
        rankedCandidates: candidatesUnchanged ? state.rankedCandidates : snapshot.rankedCandidates,
        activeOrderedIds: idsUnchanged ? state.activeOrderedIds : snapshot.activeOrderedIds,
        focusPointKpc: focusUnchanged
          ? state.focusPointKpc
          : [
              snapshot.focusPointKpc[0],
              snapshot.focusPointKpc[1],
              snapshot.focusPointKpc[2],
            ],
        apertureRadiusKpc: snapshot.apertureRadiusKpc,
      };
    }),

  setFocusedOverrideEntity: (focusedOverrideEntity) =>
    set((state) =>
      areOverrideEntitiesEqual(state.focusedOverrideEntity, focusedOverrideEntity)
        ? state
        : { focusedOverrideEntity },
    ),

  resetGalaxyApertureStore: () => set({ ...INITIAL_GALAXY_APERTURE_STATE }),
}));
