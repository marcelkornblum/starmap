import type {
  GalaxyShardTileDescriptor,
  GalaxyShardsIndexManifest,
  GalaxyTileAabb,
} from '../../types/galaxyShards';

const LOD0_FAR_CAMERA_THRESHOLD_PC = 18_000;
const LOD0_FAR_ENTER_RADIUS_PC = 28_000;
const LOD0_MIN_ENTER_RADIUS_PC = 8_500;
const LOD0_APERTURE_MULTIPLIER = 1.45;
const LOD1_ENTER_CAMERA_DISTANCE_PC = 3_200;
const LOD1_EXIT_CAMERA_DISTANCE_PC = 3_700;
const LOD1_MIN_ENTER_RADIUS_PC = 1_000;
const LOD1_APERTURE_MULTIPLIER = 1.25;
const LOD2_ENTER_CAMERA_DISTANCE_PC = 850;
const LOD2_EXIT_CAMERA_DISTANCE_PC = 1_000;
const LOD2_MIN_ENTER_RADIUS_PC = 350;
const LOD2_APERTURE_MULTIPLIER = 1.15;
const SPATIAL_HYSTERESIS_EXIT_MULTIPLIER = 1.15;

export interface GalaxyLodBandState {
  lod1Active: boolean;
  lod2Active: boolean;
}

export interface SelectActiveTileOptions {
  /** Optional ceiling clamping enter radii across LOD 0/1/2 (used by `/neighbourhood`). */
  readonly maxSelectionRadiusPc?: number;
}

/** Computes Euclidean distance from a point to the nearest point on a tile AABB in parsecs. */
export function distanceToAabb(
  x: number,
  y: number,
  z: number,
  bounds: GalaxyTileAabb,
): number {
  const cx = Math.min(Math.max(x, bounds[0]), bounds[3]);
  const cy = Math.min(Math.max(y, bounds[1]), bounds[4]);
  const cz = Math.min(Math.max(z, bounds[2]), bounds[5]);
  return Math.hypot(x - cx, y - cy, z - cz);
}

/** Updates `activeIds` in place with LOD 0/1/2 spatial and distance hysteresis selection (pc). */
export function selectActiveTileIds(
  manifest: GalaxyShardsIndexManifest,
  focusX: number,
  focusY: number,
  focusZ: number,
  apertureRadiusPc: number,
  cameraDistancePc: number,
  activeIds: Set<string>,
  bandState?: GalaxyLodBandState,
  options?: SelectActiveTileOptions,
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
    cameraDistancePc <= LOD1_ENTER_CAMERA_DISTANCE_PC ||
    (cameraDistancePc <= LOD1_EXIT_CAMERA_DISTANCE_PC &&
      (bandState ? bandState.lod1Active : hasActiveLod1));
  const lod2Allowed =
    cameraDistancePc <= LOD2_ENTER_CAMERA_DISTANCE_PC ||
    (cameraDistancePc <= LOD2_EXIT_CAMERA_DISTANCE_PC &&
      (bandState ? bandState.lod2Active : hasActiveLod2));

  if (bandState) {
    bandState.lod1Active = lod1Allowed;
    bandState.lod2Active = lod2Allowed;
  }

  const safeAperture = Number.isFinite(apertureRadiusPc) && apertureRadiusPc > 0 ? apertureRadiusPc : 0;
  const rawMaxRadius = options?.maxSelectionRadiusPc;
  const maxRadius =
    typeof rawMaxRadius === 'number' && Number.isFinite(rawMaxRadius) && rawMaxRadius > 0
      ? rawMaxRadius
      : Number.POSITIVE_INFINITY;

  const lod0Enter = Math.min(
    maxRadius,
    cameraDistancePc >= LOD0_FAR_CAMERA_THRESHOLD_PC
      ? LOD0_FAR_ENTER_RADIUS_PC
      : Math.max(safeAperture * LOD0_APERTURE_MULTIPLIER, LOD0_MIN_ENTER_RADIUS_PC),
  );
  const lod1Enter = Math.min(
    maxRadius,
    Math.max(safeAperture * LOD1_APERTURE_MULTIPLIER, LOD1_MIN_ENTER_RADIUS_PC),
  );
  const lod2Enter = Math.min(
    maxRadius,
    Math.max(safeAperture * LOD2_APERTURE_MULTIPLIER, LOD2_MIN_ENTER_RADIUS_PC),
  );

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
    const dist = distanceToAabb(focusX, focusY, focusZ, tile.bounds);
    if (dist <= limitRadius) {
      if (!wasActive) activeIds.add(tile.tileId);
    } else if (wasActive) {
      activeIds.delete(tile.tileId);
    }
  }
  return activeIds;
}

/** Trims `activeIds` in place to at most `rawMaxResident` tiles nearest to the focus point. */
export function trimDesiredTilesToCap(
  activeIds: Set<string>,
  descriptorById: ReadonlyMap<string, GalaxyShardTileDescriptor>,
  focusX: number,
  focusY: number,
  focusZ: number,
  rawMaxResident: number,
  distanceById: Map<string, number>,
  scratchDesired: GalaxyShardTileDescriptor[],
  compare: (a: GalaxyShardTileDescriptor, b: GalaxyShardTileDescriptor) => number,
): void {
  const maxResident = Number.isFinite(rawMaxResident) ? Math.max(1, Math.floor(rawMaxResident)) : 1;
  if (activeIds.size <= maxResident) return;
  scratchDesired.length = 0;
  for (const id of activeIds) {
    const desc = descriptorById.get(id);
    if (!desc) continue;
    distanceById.set(id, distanceToAabb(focusX, focusY, focusZ, desc.bounds));
    scratchDesired.push(desc);
  }
  scratchDesired.sort(compare);
  for (let i = maxResident; i < scratchDesired.length; i++) {
    const ex = scratchDesired[i];
    if (ex) activeIds.delete(ex.tileId);
  }
}
