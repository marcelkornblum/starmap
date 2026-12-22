import { createElement, type ReactNode } from 'react';
import { SOL_REFERENCE_TARGET } from '../../../config/referenceTargets';
import type { GalaxySceneData } from '../../../data/galaxySceneDataTypes';
import { useCameraStore } from '../../../stores/useCameraStore';
import { useUIStore } from '../../../stores/useUIStore';
import { toUrlSlug } from '../../../utils/datasetLayerSlugs';
import type { SpatialScale } from '../../../utils/referenceFrameOrientation';
import { parseSpatialNavigationTarget } from '../../../utils/spatialRoute';
import type { SpatialEntityDefinition } from '../../canvas/entity/types';
import { clearPendingCrossScaleArrival } from '../../canvas/instrument/crossScaleArrivalState';
import { resetCrossScaleInstrumentFade } from '../../canvas/instrument/crossScaleFadeState';
import {
  clearCrossScalePlanePreview,
  resetCrossScaleSceneScale,
} from '../../canvas/instrument/crossScaleVisualState';
import {
  getLoadedGalacticScene,
  getLoadedMacroGalaxyScene,
  getLoadedPlanetaryScene,
  getLoadedSystemScene,
  LazyGalacticSceneContent,
  LazyMacroGalaxySceneContent,
  LazyPlanetarySceneContent,
  LazySystemSceneContent,
} from './sceneEntryLoader';

export {
  resolveDepartureTarget,
  resolveEntityPosition,
  resolveTargetPlaneMetadata,
  snapshotPreDiveCameraForScope,
  snapshotPreDiveGalaxyCamera,
  snapshotPreDiveNeighbourhoodCamera,
} from './crossScaleTargetHelpers';

export interface SpatialStageSceneProps {
  readonly scope: SpatialScale;
  readonly poseMode?: 'landing' | 'solar-quadrant';
  readonly targetId?: string;
  readonly centerId?: string;
  readonly centerCoordinates?: readonly [number, number, number];
  readonly suppressCenterTransition?: boolean;
  readonly selectedEntities?: readonly SpatialEntityDefinition[];
  readonly cameraDistance?: number;
  readonly galaxySceneData?: GalaxySceneData;
  readonly isSpatialSceneMounted: boolean;
  readonly onInspect?: (id: string) => void;
  readonly onSelect?: (id: string | null) => void;
  readonly onFocusChange?: (id: string | null) => void;
  readonly onPanCommit?: (coords: readonly [number, number, number]) => void;
}

/**
 * Returns `true` when two scene targets represent the same mounted scene identity.
 */
export function isMatchingSceneTarget(
  aScope: SpatialScale,
  aTargetId: string | undefined,
  bScope: SpatialScale,
  bTargetId: string | undefined,
): boolean {
  return (
    aScope === bScope &&
    (aScope === 'galaxy' || aScope === 'neighbourhood' || aTargetId === bTargetId)
  );
}

/**
 * Returns `true` when `searchOrHref` specifies `?center=<sol>` (case-insensitive slug match).
 */
export function hasSolCenterSearchParam(searchOrHref: string | undefined): boolean {
  if (!searchOrHref) return false;
  const queryStart = searchOrHref.indexOf('?');
  const rawQuery = queryStart >= 0 ? searchOrHref.slice(queryStart + 1) : searchOrHref;
  const cleanQuery = rawQuery.split('#')[0] ?? '';
  if (!cleanQuery) return false;
  const rawCenter = new URLSearchParams(cleanQuery).get('center');
  return rawCenter ? (toUrlSlug(rawCenter) || rawCenter) === SOL_REFERENCE_TARGET.id : false;
}

function isSolNeighbourhoodLocation(loc: unknown): boolean {
  if (typeof loc !== 'object' || loc === null) return false;
  const rec = loc as Record<string, unknown>;
  const pathname = typeof rec.pathname === 'string' ? rec.pathname : undefined;
  if (!pathname || parseSpatialNavigationTarget(pathname)?.scope !== 'neighbourhood') {
    return false;
  }
  const searchStr = typeof rec.searchStr === 'string' ? rec.searchStr : undefined;
  if (hasSolCenterSearchParam(searchStr)) return true;
  if (typeof rec.search === 'object' && rec.search !== null) {
    const centerVal = (rec.search as Record<string, unknown>).center;
    if (typeof centerVal === 'string') {
      return (toUrlSlug(centerVal) || centerVal) === SOL_REFERENCE_TARGET.id;
    }
  }
  return false;
}

/**
 * Clears `savedNeighbourhoodCamera` centrally when transitioning from `galaxy` into
 * `neighbourhood` centred on Sol (either via entity inspect or `<Minimap>` link).
 */
export function clearSavedNeighbourhoodCameraIfSolDive(params: {
  readonly fromScope: SpatialScale;
  readonly toScope: SpatialScale;
  readonly centerId?: string;
  readonly spaPathname?: string;
  readonly spaSearch?: string;
  readonly routerState?: unknown;
}): boolean {
  if (params.fromScope !== 'galaxy' || params.toScope !== 'neighbourhood') {
    return false;
  }
  const isExplicitSol = params.centerId === SOL_REFERENCE_TARGET.id;
  const isSpaSol =
    Boolean(params.spaPathname) &&
    parseSpatialNavigationTarget(params.spaPathname ?? '')?.scope === 'neighbourhood' &&
    hasSolCenterSearchParam(params.spaSearch);
  let isRouterSol = false;
  if (typeof params.routerState === 'object' && params.routerState !== null) {
    const stateRec = params.routerState as Record<string, unknown>;
    const candidate = stateRec.pendingLocation ?? stateRec.location;
    isRouterSol = isSolNeighbourhoodLocation(candidate);
  }
  if (!isExplicitSol && !isSpaSol && !isRouterSol) {
    return false;
  }
  useCameraStore.getState().setSavedNeighbourhoodCamera(null);
  return true;
}

/**
 * Resets all module-level cross-scale visual and transition states cleanly.
 */
export function resetAllCrossScaleVisualState(): void {
  resetCrossScaleSceneScale();
  resetCrossScaleInstrumentFade();
  clearCrossScalePlanePreview();
  clearPendingCrossScaleArrival();
  useUIStore.getState().setCameraTransitioning(false);
}

/**
 * Resolves committed stage props for a swap, synthesising target props when the router
 * advances ahead of lazy-loaded route props.
 */
export function resolveStageSwapProps<T extends SpatialStageSceneProps>(
  latestProps: T | undefined,
  props: T,
  committedProps: T,
  doPropsMatchRequested: boolean,
  requestedScope: SpatialScale,
  requestedTargetId: string | undefined,
  requestedPoseMode?: 'landing' | 'solar-quadrant',
): T {
  if (latestProps) return latestProps;
  if (doPropsMatchRequested) return props;
  return {
    ...committedProps,
    scope: requestedScope,
    targetId: requestedTargetId,
    centerId: undefined,
    centerCoordinates: undefined,
    suppressCenterTransition: undefined,
    poseMode: requestedScope === 'galaxy' ? requestedPoseMode : undefined,
  };
}

/**
 * Creates the active spatial scene element for the committed stage props.
 */
export function renderCommittedSpatialScene(committedProps: SpatialStageSceneProps): ReactNode {
  if (!committedProps.isSpatialSceneMounted) return null;

  if (committedProps.scope === 'galaxy') {
    const GalaxySceneComponent = getLoadedMacroGalaxyScene() ?? LazyMacroGalaxySceneContent;
    return createElement(GalaxySceneComponent, {
      initialSelectedId: committedProps.centerId ?? null,
      poseMode: committedProps.poseMode,
      centerCoordinates: committedProps.centerCoordinates,
      suppressCenterTransition: committedProps.suppressCenterTransition,
      centerId: committedProps.centerId,
      cameraDistance: committedProps.cameraDistance,
      additionalEntities: committedProps.selectedEntities,
      galaxySceneData: committedProps.galaxySceneData,
      onInspectEntity: committedProps.onInspect,
      onSelectEntity: committedProps.onSelect,
      onFocusChange: committedProps.onFocusChange,
      onPanCommit: committedProps.onPanCommit,
    });
  }

  if (committedProps.scope === 'neighbourhood') {
    const GalacticSceneComponent = getLoadedGalacticScene() ?? LazyGalacticSceneContent;
    return createElement(GalacticSceneComponent, {
      initialSelectedId: committedProps.centerId ?? null,
      centerCoordinates: committedProps.centerCoordinates,
      suppressCenterTransition: committedProps.suppressCenterTransition,
      centerId: committedProps.centerId,
      cameraDistance: committedProps.cameraDistance,
      additionalEntities: committedProps.selectedEntities,
      onInspectSystem: committedProps.onInspect,
      onSelectSystem: committedProps.onSelect,
      onFocusChange: committedProps.onFocusChange,
      onPanCommit: committedProps.onPanCommit,
    });
  }

  if (committedProps.scope === 'system' && committedProps.targetId) {
    const SystemSceneComponent = getLoadedSystemScene() ?? LazySystemSceneContent;
    return createElement(SystemSceneComponent, {
      key: committedProps.targetId,
      systemId: committedProps.targetId,
      centerId: committedProps.centerId,
      centerCoordinates: committedProps.centerCoordinates,
      onInspectPlanet: committedProps.onInspect,
      onSelectEntity: committedProps.onSelect,
    });
  }

  if (committedProps.scope === 'planet' && committedProps.targetId) {
    const PlanetarySceneComponent = getLoadedPlanetaryScene() ?? LazyPlanetarySceneContent;
    return createElement(PlanetarySceneComponent, {
      key: committedProps.targetId,
      planetId: committedProps.targetId,
      centerId: committedProps.centerId,
      centerCoordinates: committedProps.centerCoordinates,
      onInspectSatellite: committedProps.onInspect,
      onSelectEntity: committedProps.onSelect,
    });
  }

  return null;
}
