import { NEIGHBOURHOOD_HORIZON_CEILING_PC } from '../../../config/galaxyPoseConstants';
import { getDeviceTierBudget } from '../../../services/deviceTierService';
import {
  DEFAULT_GALAXY_HASH_CELL_SIZE_PC,
  type GalaxySpatialHashGrid,
  type GalaxySpatialIndexItem,
} from '../../../services/galaxy/galaxySpatialHash';
import { MAX_GALAXY_HULL_DRAW_CALLS } from '../../../services/galaxy/galaxyTileBatching';
import { toUrlSlug } from '../../../utils/datasetLayerSlugs';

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
  readonly volumetricOnly: boolean;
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

function findGridItemByIdOrSlug(
  grid: GalaxySpatialHashGrid,
  idOrSlug: string,
): GalaxySpatialIndexItem | undefined {
  const directIdx = grid.getItemIndexById(idOrSlug);
  if (directIdx !== undefined) return grid.items[directIdx];
  const targetSlug = toUrlSlug(idOrSlug);
  if (!targetSlug) return undefined;
  for (let i = 0; i < grid.items.length; i++) {
    const item = grid.items[i];
    if (!item) continue;
    if (toUrlSlug(item.entityId) === targetSlug || toUrlSlug(item.name) === targetSlug) {
      return item;
    }
  }
  return undefined;
}

function isAnyPinnedIdInGrid(
  grid: GalaxySpatialHashGrid,
  pinned: PinnedEntitySnapshot,
): boolean {
  if (pinned.focusedId && findGridItemByIdOrSlug(grid, pinned.focusedId) !== undefined) return true;
  if (pinned.selectedId && findGridItemByIdOrSlug(grid, pinned.selectedId) !== undefined) return true;
  if (pinned.hoveredId && findGridItemByIdOrSlug(grid, pinned.hoveredId) !== undefined) return true;
  if (pinned.selectedIds) {
    for (const sid of pinned.selectedIds) {
      if (findGridItemByIdOrSlug(grid, sid) !== undefined) return true;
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
  volumetricOnly: false,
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
  volumetricOnly: true,
  selectionEpsilonPc: 0.25,
  maxSelectionRadiusPc: NEIGHBOURHOOD_HORIZON_CEILING_PC * HORIZON_BUFFER_MULTIPLIER,
  getMaxResidentTiles: () => getDeviceTierBudget().lruCacheMaxSectors,
  deferInvalidateDuringTransition: true,
  shouldHideInstancedEllipsoids: (camDistPc, spatialGrid, pinned) => {
    const isIsmPinned = isAnyPinnedIdInGrid(spatialGrid, pinned);
    return !isIsmPinned && (camDistPc <= 9.0 || (pinned.focusedId !== null && camDistPc <= 28.0));
  },
};
