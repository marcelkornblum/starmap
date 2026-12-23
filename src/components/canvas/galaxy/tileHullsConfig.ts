import { NEIGHBOURHOOD_HORIZON_CEILING_PC } from '../../../config/galaxyPoseConstants';
import { getDeviceTierBudget } from '../../../services/deviceTierService';
import {
  DEFAULT_GALAXY_HASH_CELL_SIZE_PC,
  type GalaxySpatialHashGrid,
} from '../../../services/galaxy/galaxySpatialHash';
import {
  isGalaxyActiveTileEntity,
  type ActiveTileEntityPredicate,
} from '../../../services/galaxy/galaxyTileBatchCollection';
import { MAX_GALAXY_HULL_DRAW_CALLS } from '../../../services/galaxy/galaxyTileBatching';

export const MAX_NEIGHBOURHOOD_HULL_DRAW_CALLS = 4;
export const NEIGHBOURHOOD_ISM_CELL_SIZE_PC = 80;
const HORIZON_BUFFER_MULTIPLIER = 1.1;

export interface PinnedEntitySnapshot {
  readonly focusedId: string | null;
  readonly selectedId: string | null;
  readonly hoveredId: string | null;
  readonly selectedIds?: ReadonlySet<string>;
}

/** Per-scene configuration for the shared `GalaxyTileHullsLayer` and controller (pc). */
export interface TileHullsSceneConfig {
  readonly groupName: string;
  readonly defaultAperturePc: number;
  readonly defaultCamDistPc: number;
  readonly nearFadeRange: readonly [number, number];
  readonly zoomFadeRange: readonly [number, number];
  readonly cloudCloseOpacityScale: number;
  readonly cloudOpacityScale: number;
  readonly cavityCloseOpacityScale: number;
  readonly cavityOpacityScale: number;
  readonly sphereWidthSegments: number;
  readonly sphereHeightSegments: number;
  readonly constrainedSphereWidthSegments: number;
  readonly constrainedSphereHeightSegments: number;
  readonly maxDrawCalls: number;
  readonly spatialHashCellSizePc: number;
  readonly includeActiveEntity: ActiveTileEntityPredicate;
  readonly selectionEpsilonPc: number;
  readonly maxSelectionRadiusPc?: number;
  readonly getMaxResidentTiles?: () => number;
  readonly deferInvalidateDuringTransition: boolean;
  readonly shouldHideInstancedEllipsoids: (
    camDistPc: number,
    spatialGrid: GalaxySpatialHashGrid,
    pinned: PinnedEntitySnapshot,
  ) => boolean;
}

function isAnyPinnedIdInGrid(
  grid: GalaxySpatialHashGrid,
  pinned: PinnedEntitySnapshot,
): boolean {
  if (pinned.focusedId && grid.getItemIndexByIdOrSlug(pinned.focusedId) !== undefined) return true;
  if (pinned.selectedId && grid.getItemIndexByIdOrSlug(pinned.selectedId) !== undefined) return true;
  if (pinned.hoveredId && grid.getItemIndexByIdOrSlug(pinned.hoveredId) !== undefined) return true;
  if (pinned.selectedIds) {
    for (const sid of pinned.selectedIds) {
      if (grid.getItemIndexByIdOrSlug(sid) !== undefined) return true;
    }
  }
  return false;
}

export const GALAXY_TILE_HULLS_CONFIG: TileHullsSceneConfig = {
  groupName: 'galaxy-tile-hulls-layer',
  defaultAperturePc: 3_000,
  defaultCamDistPc: 28_000,
  nearFadeRange: [80, 350],
  zoomFadeRange: [550, 6_000],
  cloudCloseOpacityScale: 0.72,
  cloudOpacityScale: 1.0,
  cavityCloseOpacityScale: 0.72,
  cavityOpacityScale: 1.0,
  sphereWidthSegments: 12,
  sphereHeightSegments: 8,
  constrainedSphereWidthSegments: 8,
  constrainedSphereHeightSegments: 6,
  maxDrawCalls: MAX_GALAXY_HULL_DRAW_CALLS,
  spatialHashCellSizePc: DEFAULT_GALAXY_HASH_CELL_SIZE_PC,
  includeActiveEntity: isGalaxyActiveTileEntity,
  selectionEpsilonPc: 20,
  deferInvalidateDuringTransition: false,
  shouldHideInstancedEllipsoids: (camDistPc) => camDistPc >= 22_000,
};

export const NEIGHBOURHOOD_TILE_HULLS_CONFIG: TileHullsSceneConfig = {
  groupName: 'neighbourhood-ism-hulls-layer',
  defaultAperturePc: 10,
  defaultCamDistPc: 40,
  nearFadeRange: [1.5, 8.0],
  zoomFadeRange: [10, 120],
  cloudCloseOpacityScale: 0.56,
  cloudOpacityScale: 0.72,
  cavityCloseOpacityScale: 0.62,
  cavityOpacityScale: 0.72,
  sphereWidthSegments: 20,
  sphereHeightSegments: 14,
  constrainedSphereWidthSegments: 8,
  constrainedSphereHeightSegments: 6,
  maxDrawCalls: MAX_NEIGHBOURHOOD_HULL_DRAW_CALLS,
  spatialHashCellSizePc: NEIGHBOURHOOD_ISM_CELL_SIZE_PC,
  includeActiveEntity: ({ isRenderEligible }) => isRenderEligible,
  selectionEpsilonPc: 0.25,
  maxSelectionRadiusPc: NEIGHBOURHOOD_HORIZON_CEILING_PC * HORIZON_BUFFER_MULTIPLIER,
  getMaxResidentTiles: () => getDeviceTierBudget().lruCacheMaxSectors,
  deferInvalidateDuringTransition: true,
  shouldHideInstancedEllipsoids: (camDistPc, spatialGrid, pinned) => {
    const isIsmPinned = isAnyPinnedIdInGrid(spatialGrid, pinned);
    return !isIsmPinned && (camDistPc <= 9.0 || (pinned.focusedId !== null && camDistPc <= 28.0));
  },
};
