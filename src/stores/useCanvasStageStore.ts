import { create } from 'zustand';
import type { GalaxySceneData } from '../data/galaxySceneDataTypes';
import type {
  JourneyChordLeg,
  SpatialEntityDefinition,
} from '../types/spatial';
import type { SpatialScale } from '../utils/referenceFrameOrientation';
import { resetStageCallbacks } from './canvasStageCallbacks';

export interface CanvasStageData<
  TEntity = SpatialEntityDefinition,
  TLeg = JourneyChordLeg,
> {
  readonly scope: SpatialScale;
  readonly poseMode?: 'landing' | 'solar-quadrant';
  readonly targetId?: string;
  readonly centerId?: string;
  readonly centerCoordinates?: readonly [number, number, number];
  readonly suppressCenterTransition?: boolean;
  readonly selectedEntities?: readonly TEntity[];
  readonly cameraAzimuthDeg?: number;
  readonly cameraElevationDeg?: number;
  readonly cameraDistance?: number;
  readonly journeyLegs?: readonly TLeg[];
  readonly activeJourneyMethod?: string;
  readonly activeSystemName?: string;
  readonly focusedTargetName?: string;
  readonly routeWaypoints?: readonly string[];
  readonly galaxySceneData?: GalaxySceneData;
}

export interface ActiveSceneEntityStoreReader {
  readonly getState: () => {
    readonly entities: Record<string, SpatialEntityDefinition>;
    readonly resolveEntityId: (idOrSlug: string) => string | null;
  };
  readonly subscribe: (listener: () => void) => () => void;
}

export interface CanvasStageState {
  readonly isRootCanvasMounted: boolean;
  readonly activeSlotCount: number;
  readonly stageProps: CanvasStageData | null;
  readonly activeSceneStore: ActiveSceneEntityStoreReader | null;
}

export interface CanvasStageActions {
  readonly setRootCanvasMounted: (mounted: boolean) => void;
  readonly setActiveSceneStore: (store: ActiveSceneEntityStoreReader | null) => void;
  readonly mountSlot: () => void;
  readonly unmountSlot: () => void;
  readonly setStageProps: (props: CanvasStageData) => void;
  readonly clearStageProps: () => void;
  readonly resetCanvasStageStore: () => void;
}

export type CanvasStageStore = CanvasStageState & CanvasStageActions;

export const INITIAL_CANVAS_STAGE_STATE: CanvasStageState = {
  isRootCanvasMounted: false,
  activeSlotCount: 0,
  stageProps: null,
  activeSceneStore: null,
};

function sanitizeStageProps(props: CanvasStageData | (CanvasStageData & Record<string, unknown>)): CanvasStageData {
  const {
    scope,
    poseMode,
    targetId,
    centerId,
    centerCoordinates,
    suppressCenterTransition,
    selectedEntities,
    cameraAzimuthDeg,
    cameraElevationDeg,
    cameraDistance,
    journeyLegs,
    activeJourneyMethod,
    activeSystemName,
    focusedTargetName,
    routeWaypoints,
    galaxySceneData,
  } = props;

  return {
    scope,
    ...(poseMode !== undefined ? { poseMode } : {}),
    ...(targetId !== undefined ? { targetId } : {}),
    ...(centerId !== undefined ? { centerId } : {}),
    ...(centerCoordinates !== undefined ? { centerCoordinates } : {}),
    ...(suppressCenterTransition !== undefined ? { suppressCenterTransition } : {}),
    ...(selectedEntities !== undefined ? { selectedEntities } : {}),
    ...(cameraAzimuthDeg !== undefined ? { cameraAzimuthDeg } : {}),
    ...(cameraElevationDeg !== undefined ? { cameraElevationDeg } : {}),
    ...(cameraDistance !== undefined ? { cameraDistance } : {}),
    ...(journeyLegs !== undefined ? { journeyLegs } : {}),
    ...(activeJourneyMethod !== undefined ? { activeJourneyMethod } : {}),
    ...(activeSystemName !== undefined ? { activeSystemName } : {}),
    ...(focusedTargetName !== undefined ? { focusedTargetName } : {}),
    ...(routeWaypoints !== undefined ? { routeWaypoints } : {}),
    ...(galaxySceneData !== undefined ? { galaxySceneData } : {}),
  };
}

function areEntityPositionsEqual(
  a: SpatialEntityDefinition['position'] | undefined,
  b: SpatialEntityDefinition['position'] | undefined,
): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  const ax = Array.isArray(a) ? a[0] : a.x;
  const ay = Array.isArray(a) ? a[1] : a.y;
  const az = Array.isArray(a) ? a[2] : a.z;
  const bx = Array.isArray(b) ? b[0] : b.x;
  const by = Array.isArray(b) ? b[1] : b.y;
  const bz = Array.isArray(b) ? b[2] : b.z;
  return ax === bx && ay === by && az === bz;
}

function areSelectedEntitySummariesEqual(
  a: SpatialEntityDefinition | undefined,
  b: SpatialEntityDefinition | undefined,
): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  return (
    a.id === b.id &&
    a.name === b.name &&
    a.classification === b.classification &&
    a.spectralType === b.spectralType &&
    areEntityPositionsEqual(a.position, b.position)
  );
}

export const areStagePropsEqual = (
  a: CanvasStageData | null,
  b: CanvasStageData,
): boolean => {
  if (a === b) return true;
  if (!a) return false;
  if (
    a.scope !== b.scope ||
    a.poseMode !== b.poseMode ||
    a.targetId !== b.targetId ||
    a.centerId !== b.centerId ||
    a.suppressCenterTransition !== b.suppressCenterTransition ||
    a.cameraAzimuthDeg !== b.cameraAzimuthDeg ||
    a.cameraElevationDeg !== b.cameraElevationDeg ||
    a.cameraDistance !== b.cameraDistance ||
    a.activeJourneyMethod !== b.activeJourneyMethod ||
    a.activeSystemName !== b.activeSystemName ||
    a.focusedTargetName !== b.focusedTargetName
  ) {
    return false;
  }

  if (a.centerCoordinates !== b.centerCoordinates) {
    if (!a.centerCoordinates || !b.centerCoordinates) return false;
    if (
      a.centerCoordinates[0] !== b.centerCoordinates[0] ||
      a.centerCoordinates[1] !== b.centerCoordinates[1] ||
      a.centerCoordinates[2] !== b.centerCoordinates[2]
    ) {
      return false;
    }
  }

  if (a.selectedEntities !== b.selectedEntities) {
    if (!a.selectedEntities || !b.selectedEntities) return false;
    if (a.selectedEntities.length !== b.selectedEntities.length) return false;
    for (let i = 0; i < a.selectedEntities.length; i++) {
      if (!areSelectedEntitySummariesEqual(a.selectedEntities[i], b.selectedEntities[i])) {
        return false;
      }
    }
  }

  if (a.routeWaypoints !== b.routeWaypoints) {
    if (!a.routeWaypoints || !b.routeWaypoints) return false;
    if (a.routeWaypoints.length !== b.routeWaypoints.length) return false;
    for (let i = 0; i < a.routeWaypoints.length; i++) {
      if (a.routeWaypoints[i] !== b.routeWaypoints[i]) return false;
    }
  }

  if (a.journeyLegs !== b.journeyLegs) {
    if (!a.journeyLegs || !b.journeyLegs) return false;
    if (a.journeyLegs.length !== b.journeyLegs.length) return false;
    for (let i = 0; i < a.journeyLegs.length; i++) {
      const legA = a.journeyLegs[i];
      const legB = b.journeyLegs[i];
      if (
        !legA ||
        !legB ||
        legA.id !== legB.id ||
        legA.fromId !== legB.fromId ||
        legA.toId !== legB.toId
      ) {
        return false;
      }
    }
  }

  if (a.galaxySceneData !== b.galaxySceneData) {
    const ga = a.galaxySceneData;
    const gb = b.galaxySceneData;
    if (!ga || !gb) return false;
    if (
      ga.macroField !== gb.macroField ||
      ga.localField !== gb.localField ||
      ga.midplaneSlice !== gb.midplaneSlice
    ) {
      return false;
    }
    if (ga.landmarkDetails !== gb.landmarkDetails) {
      const la = ga.landmarkDetails;
      const lb = gb.landmarkDetails;
      if (!la || !lb) return false;
      if (
        la.solDetail !== lb.solDetail ||
        la.solSummary !== lb.solSummary ||
        la.solPrimaryBodyDetail !== lb.solPrimaryBodyDetail ||
        la.galacticCentreDetail !== lb.galacticCentreDetail
      ) {
        return false;
      }
    }
  }

  return true;
};

export const useCanvasStageStore = create<CanvasStageStore>()((set) => ({
  ...INITIAL_CANVAS_STAGE_STATE,
  setRootCanvasMounted: (isRootCanvasMounted: boolean) => set({ isRootCanvasMounted }),
  setActiveSceneStore: (activeSceneStore: ActiveSceneEntityStoreReader | null) =>
    set((state) => (state.activeSceneStore === activeSceneStore ? state : { activeSceneStore })),
  mountSlot: () => set((state) => ({ activeSlotCount: state.activeSlotCount + 1 })),
  unmountSlot: () =>
    set((state) => ({ activeSlotCount: Math.max(0, state.activeSlotCount - 1) })),
  setStageProps: (props: CanvasStageData) =>
    set((state) => {
      const sanitized = sanitizeStageProps(props);
      if (areStagePropsEqual(state.stageProps, sanitized)) {
        return state;
      }
      return { stageProps: sanitized };
    }),
  clearStageProps: () => {
    resetStageCallbacks();
    set({ stageProps: null });
  },
  resetCanvasStageStore: () => {
    resetStageCallbacks();
    set({ ...INITIAL_CANVAS_STAGE_STATE });
  },
}));
