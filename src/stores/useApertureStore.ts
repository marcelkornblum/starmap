import { create } from 'zustand';
import { areOrderedIdsEqual } from '../services/aperture/apertureThrottle';
import type { ApertureLabelAnchor, RankedApertureItem } from '../services/aperture/apertureTypes';
import type { SpatialEntityDefinition } from '../types/spatial';

/** Snapshot payload committed exclusively by `ApertureEngineController`. */
export interface ApertureSnapshotPayload {
  readonly scope: string;
  readonly rankedItems: readonly RankedApertureItem[];
  readonly activeOrderedIds: readonly string[];
  readonly activeSpatialEntities: readonly SpatialEntityDefinition[];
  readonly pinnedSpatialEntities: readonly SpatialEntityDefinition[];
  readonly labelAnchorsById: Readonly<Record<string, ApertureLabelAnchor>>;
  readonly totalInApertureCount: number;
  readonly effectiveCutoff: number;
  readonly viewportWidthPx: number;
  readonly focusPoint: readonly [number, number, number];
  readonly apertureRadius: number;
  readonly revision: number;
  readonly isHydrated: boolean;
}

/** Read-only state held by the unified `useApertureStore`. */
export interface ApertureStoreState extends Omit<ApertureSnapshotPayload, 'scope'> {
  readonly scope: string | null;
  readonly focusedOverrideEntity: SpatialEntityDefinition | null;
}

/** Store actions for updating or resetting unified aperture state. */
export interface ApertureStoreActions {
  readonly commitApertureSnapshot: (snapshot: ApertureSnapshotPayload) => void;
  readonly setFocusedOverrideEntity: (entity: SpatialEntityDefinition | null) => void;
  readonly resetApertureStore: (expectedScope?: string) => void;
}

export type ApertureStore = ApertureStoreState & ApertureStoreActions;

const EMPTY_RANKED_ITEMS: readonly RankedApertureItem[] = [];
const EMPTY_IDS: readonly string[] = [];
const EMPTY_ENTITIES: readonly SpatialEntityDefinition[] = [];
const EMPTY_LABEL_ANCHORS: Readonly<Record<string, ApertureLabelAnchor>> = Object.freeze({});
const DEFAULT_FOCUS_POINT: readonly [number, number, number] = [0, 0, 0];

export const INITIAL_APERTURE_STORE_STATE: ApertureStoreState = {
  scope: null,
  rankedItems: EMPTY_RANKED_ITEMS,
  activeOrderedIds: EMPTY_IDS,
  activeSpatialEntities: EMPTY_ENTITIES,
  pinnedSpatialEntities: EMPTY_ENTITIES,
  labelAnchorsById: EMPTY_LABEL_ANCHORS,
  totalInApertureCount: 0,
  effectiveCutoff: 0,
  viewportWidthPx: 0,
  focusPoint: DEFAULT_FOCUS_POINT,
  apertureRadius: 0,
  revision: 0,
  isHydrated: false,
  focusedOverrideEntity: null,
};

function areTuplesEqual3(
  a: readonly [number, number, number],
  b: readonly [number, number, number],
): boolean {
  return a[0] === b[0] && a[1] === b[1] && a[2] === b[2];
}

function extractPosTuple(pos: SpatialEntityDefinition['position']): readonly [number, number, number] {
  return Array.isArray(pos) ? [pos[0], pos[1], pos[2]] : [pos.x, pos.y, pos.z];
}

function areRankedItemsEqual(
  a: readonly RankedApertureItem[],
  b: readonly RankedApertureItem[],
): boolean {
  if (a === b) return true;
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    const itemA = a[i];
    const itemB = b[i];
    if (!itemA || !itemB) return false;
    if (
      itemA.item.id !== itemB.item.id ||
      itemA.item.name !== itemB.item.name ||
      itemA.item.sourceKind !== itemB.item.sourceKind ||
      itemA.item.characteristicRadius !== itemB.item.characteristicRadius ||
      itemA.item.kindCode !== itemB.item.kindCode ||
      itemA.item.classification !== itemB.item.classification ||
      itemA.item.confidence !== itemB.item.confidence ||
      itemA.item.confidenceCode !== itemB.item.confidenceCode ||
      itemA.item.isLandmark !== itemB.item.isLandmark ||
      itemA.isAnchorClamped !== itemB.isAnchorClamped ||
      !areTuplesEqual3(itemA.item.position, itemB.item.position) ||
      !areTuplesEqual3(itemA.anchorPosition, itemB.anchorPosition)
    ) {
      return false;
    }
  }
  return true;
}

function areEntitiesEqual(
  a: readonly SpatialEntityDefinition[],
  b: readonly SpatialEntityDefinition[],
): boolean {
  if (a === b) return true;
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    const entA = a[i];
    const entB = b[i];
    if (!entA || !entB) return false;
    if (
      entA.id !== entB.id ||
      entA.name !== entB.name ||
      entA.classification !== entB.classification ||
      entA.spectralType !== entB.spectralType ||
      entA.multiplicity !== entB.multiplicity ||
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

function areLabelAnchorsEqual(
  a: Readonly<Record<string, ApertureLabelAnchor>>,
  b: Readonly<Record<string, ApertureLabelAnchor>>,
): boolean {
  if (a === b) return true;
  const keysA = Object.keys(a);
  const keysB = Object.keys(b);
  if (keysA.length !== keysB.length) return false;
  for (let i = 0; i < keysA.length; i++) {
    const key = keysA[i];
    if (!key) continue;
    const entryA = a[key];
    const entryB = b[key];
    if (
      !entryA ||
      !entryB ||
      entryA.isAnchorClamped !== entryB.isAnchorClamped ||
      !areTuplesEqual3(entryA.labelAnchor, entryB.labelAnchor)
    ) {
      return false;
    }
  }
  return true;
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
    areTuplesEqual3(extractPosTuple(a.position), extractPosTuple(b.position))
  );
}

/**
 * Single aperture snapshot store shared across all four scales (`galaxy`, `galactic`,
 * `system`, `planet`).
 */
export const useApertureStore = create<ApertureStore>()((set) => ({
  ...INITIAL_APERTURE_STORE_STATE,

  commitApertureSnapshot: (snapshot) =>
    set((state) => {
      const scopeUnchanged = state.scope === snapshot.scope;
      const idsUnchanged = areOrderedIdsEqual(state.activeOrderedIds, snapshot.activeOrderedIds);
      const focusUnchanged = areTuplesEqual3(state.focusPoint, snapshot.focusPoint);
      const radiusUnchanged = state.apertureRadius === snapshot.apertureRadius;
      const revisionUnchanged = state.revision === snapshot.revision;
      const totalUnchanged = state.totalInApertureCount === snapshot.totalInApertureCount;
      const cutoffUnchanged = state.effectiveCutoff === snapshot.effectiveCutoff;
      const widthUnchanged = state.viewportWidthPx === snapshot.viewportWidthPx;
      const hydratedUnchanged = state.isHydrated === snapshot.isHydrated;
      const rankedUnchanged = areRankedItemsEqual(state.rankedItems, snapshot.rankedItems);
      const activeUnchanged = areEntitiesEqual(state.activeSpatialEntities, snapshot.activeSpatialEntities);
      const pinnedUnchanged = areEntitiesEqual(state.pinnedSpatialEntities, snapshot.pinnedSpatialEntities);
      const anchorsUnchanged = areLabelAnchorsEqual(state.labelAnchorsById, snapshot.labelAnchorsById);

      if (
        scopeUnchanged &&
        idsUnchanged &&
        focusUnchanged &&
        radiusUnchanged &&
        revisionUnchanged &&
        totalUnchanged &&
        cutoffUnchanged &&
        widthUnchanged &&
        hydratedUnchanged &&
        rankedUnchanged &&
        activeUnchanged &&
        pinnedUnchanged &&
        anchorsUnchanged
      ) {
        return state;
      }

      return {
        scope: snapshot.scope,
        rankedItems: rankedUnchanged ? state.rankedItems : snapshot.rankedItems,
        activeOrderedIds: idsUnchanged ? state.activeOrderedIds : snapshot.activeOrderedIds,
        activeSpatialEntities: activeUnchanged ? state.activeSpatialEntities : snapshot.activeSpatialEntities,
        pinnedSpatialEntities: pinnedUnchanged ? state.pinnedSpatialEntities : snapshot.pinnedSpatialEntities,
        labelAnchorsById: anchorsUnchanged ? state.labelAnchorsById : snapshot.labelAnchorsById,
        totalInApertureCount: snapshot.totalInApertureCount,
        effectiveCutoff: snapshot.effectiveCutoff,
        viewportWidthPx: snapshot.viewportWidthPx,
        focusPoint: focusUnchanged
          ? state.focusPoint
          : [snapshot.focusPoint[0], snapshot.focusPoint[1], snapshot.focusPoint[2]],
        apertureRadius: snapshot.apertureRadius,
        revision: snapshot.revision,
        isHydrated: snapshot.isHydrated,
      };
    }),

  setFocusedOverrideEntity: (focusedOverrideEntity) =>
    set((state) =>
      areOverrideEntitiesEqual(state.focusedOverrideEntity, focusedOverrideEntity)
        ? state
        : { focusedOverrideEntity },
    ),

  resetApertureStore: (expectedScope) =>
    set((state) => {
      if (expectedScope !== undefined && state.scope !== expectedScope) {
        return state;
      }
      return { ...INITIAL_APERTURE_STORE_STATE };
    }),
}));
