import type {
  GalaxyShardsIndexManifest,
  GalaxyTileAabbKpc,
} from '../../types/galaxyShards';

const LOD0_FAR_CAMERA_THRESHOLD_KPC = 18.0;
const LOD0_FAR_ENTER_RADIUS_KPC = 28.0;
const LOD0_MIN_ENTER_RADIUS_KPC = 8.5;
const LOD0_APERTURE_MULTIPLIER = 1.45;
const LOD1_ENTER_CAMERA_DISTANCE_KPC = 12.0;
const LOD1_EXIT_CAMERA_DISTANCE_KPC = 13.8;
const LOD1_MIN_ENTER_RADIUS_KPC = 1.5;
const LOD1_APERTURE_MULTIPLIER = 1.25;
const LOD2_ENTER_CAMERA_DISTANCE_KPC = 2.4;
const LOD2_EXIT_CAMERA_DISTANCE_KPC = 2.85;
const LOD2_MIN_ENTER_RADIUS_KPC = 0.65;
const LOD2_APERTURE_MULTIPLIER = 1.15;
const SPATIAL_HYSTERESIS_EXIT_MULTIPLIER = 1.15;

export interface GalaxyLodBandState {
  lod1Active: boolean;
  lod2Active: boolean;
}

/** Computes Euclidean distance from a point to the nearest point on a tile AABB in kiloparsecs. */
export function distanceToAabbKpc(
  x: number,
  y: number,
  z: number,
  boundsKpc: GalaxyTileAabbKpc,
): number {
  const cx = Math.min(Math.max(x, boundsKpc[0]), boundsKpc[3]);
  const cy = Math.min(Math.max(y, boundsKpc[1]), boundsKpc[4]);
  const cz = Math.min(Math.max(z, boundsKpc[2]), boundsKpc[5]);
  return Math.hypot(x - cx, y - cy, z - cz);
}

/** Updates `activeIds` in place with LOD 0/1/2 spatial and distance hysteresis selection. */
export function selectActiveTileIds(
  manifest: GalaxyShardsIndexManifest,
  focusX: number,
  focusY: number,
  focusZ: number,
  apertureRadiusKpc: number,
  cameraDistanceKpc: number,
  activeIds: Set<string>,
  bandState?: GalaxyLodBandState,
): Set<string> {
  const tiles = manifest.tiles;
  let hasActiveLod1 = false;
  let hasActiveLod2 = false;
  if (!bandState) {
    for (let i = 0; i < tiles.length; i++) {
      const tile = tiles[i];
      if (!tile || !activeIds.has(tile.tileId)) continue;
      if (tile.lod === 1) hasActiveLod1 = true;
      else if (tile.lod === 2) hasActiveLod2 = true;
    }
  }

  const lod1Allowed =
    cameraDistanceKpc <= LOD1_ENTER_CAMERA_DISTANCE_KPC ||
    (cameraDistanceKpc <= LOD1_EXIT_CAMERA_DISTANCE_KPC &&
      (bandState ? bandState.lod1Active : hasActiveLod1));
  const lod2Allowed =
    cameraDistanceKpc <= LOD2_ENTER_CAMERA_DISTANCE_KPC ||
    (cameraDistanceKpc <= LOD2_EXIT_CAMERA_DISTANCE_KPC &&
      (bandState ? bandState.lod2Active : hasActiveLod2));

  if (bandState) {
    bandState.lod1Active = lod1Allowed;
    bandState.lod2Active = lod2Allowed;
  }

  const safeAperture = Number.isFinite(apertureRadiusKpc) && apertureRadiusKpc > 0 ? apertureRadiusKpc : 0;
  const lod0Enter =
    cameraDistanceKpc >= LOD0_FAR_CAMERA_THRESHOLD_KPC
      ? LOD0_FAR_ENTER_RADIUS_KPC
      : Math.max(safeAperture * LOD0_APERTURE_MULTIPLIER, LOD0_MIN_ENTER_RADIUS_KPC);
  const lod1Enter = Math.max(safeAperture * LOD1_APERTURE_MULTIPLIER, LOD1_MIN_ENTER_RADIUS_KPC);
  const lod2Enter = Math.max(safeAperture * LOD2_APERTURE_MULTIPLIER, LOD2_MIN_ENTER_RADIUS_KPC);

  for (let i = 0; i < tiles.length; i++) {
    const tile = tiles[i];
    if (!tile) continue;
    const wasActive = activeIds.has(tile.tileId);
    let enterRadius = lod0Enter;
    let distanceEligible = true;
    if (tile.lod === 1) {
      enterRadius = lod1Enter;
      distanceEligible = lod1Allowed;
    } else if (tile.lod === 2) {
      enterRadius = lod2Enter;
      distanceEligible = lod2Allowed;
    }

    if (!distanceEligible) {
      if (wasActive) activeIds.delete(tile.tileId);
      continue;
    }

    const limitRadius = wasActive ? enterRadius * SPATIAL_HYSTERESIS_EXIT_MULTIPLIER : enterRadius;
    const dist = distanceToAabbKpc(focusX, focusY, focusZ, tile.boundsKpc);
    if (dist <= limitRadius) {
      if (!wasActive) activeIds.add(tile.tileId);
    } else if (wasActive) {
      activeIds.delete(tile.tileId);
    }
  }
  return activeIds;
}
