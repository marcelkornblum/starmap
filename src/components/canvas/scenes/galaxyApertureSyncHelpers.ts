import type { GalaxyApertureBodyCandidate } from '../../../services/details/galaxyBodiesExtractor';
import { type GalaxyApertureEvaluationResult } from '../../../services/galaxy/galaxyApertureRanking';
import {
  computeInApertureAnchorPosition,
  computeSpatialItemClosestPoint,
} from '../../../services/galaxy/galaxyAreaIntersection';
import type { GalaxySpatialHashGrid, GalaxySpatialIndexItem } from '../../../services/galaxy/galaxySpatialHash';
import { resolveHullKindClassification } from '../../../services/galaxy/hullKindClassification';
import type { CelestialSymbolType } from '../../../types/astro';
import type { CelestialClassification, SpatialEntityDefinition } from '../../../types/spatial';
import { GalaxyHullKindCode } from '../../../utils/galaxyTileCodec';

const ANCHOR_DRIFT_RATIO = 0.06;
const scratchClosestKpc: [number, number, number] = [0, 0, 0];
const scratchAnchorKpc: [number, number, number] = [0, 0, 0];

const SYMBOL_TYPES: ReadonlySet<string> = new Set<CelestialSymbolType>([
  'star', 'stellar-system', 'multiple-system', 'brown-dwarf', 'white-dwarf', 'neutron-star',
  'pulsar', 'hazard', 'black-hole', 'barycentre', 'stellar-cluster', 'construct', 'spacecraft',
  'terrestrial', 'super-earth', 'gas-giant', 'ice-giant', 'dwarf-planet', 'moon', 'asteroid',
  'comet', 'belt', 'asteroid-belt', 'kuiper-belt', 'kuiper-belt-object', 'oort-cloud',
  'debris-disk', 'nebula', 'ism', 'supernova-remnant', 'habitable-zone',
]);

function isCelestialSymbolType(value: unknown): value is CelestialSymbolType {
  return typeof value === 'string' && SYMBOL_TYPES.has(value);
}

function resolveCandidateSymbol(base: SpatialEntityDefinition | undefined): CelestialSymbolType | undefined {
  const raw = base?.data?.reticleType;
  return isCelestialSymbolType(raw) ? raw : base?.classification;
}

export interface PinnedEntityIds {
  readonly focusedId: string | null;
  readonly selectedIds: ReadonlySet<string>;
  readonly hoveredId: string | null;
}

/** Projects a spatial index item into a scene entity using a clamped in-aperture anchor when supplied. */
export function toGalaxySceneEntity(
  item: GalaxySpatialIndexItem,
  base: SpatialEntityDefinition | undefined,
  positionOverride?: readonly [number, number, number],
  isAnchorClamped?: boolean,
): SpatialEntityDefinition {
  const fromKind = resolveHullKindClassification(item.kindCode);
  const classification: CelestialClassification =
    base?.classification ??
    (item.isLandmark && (!fromKind || item.kindCode === GalaxyHullKindCode.StellarCluster)
      ? 'barycentre'
      : (fromKind?.reticleType ?? 'stellar-cluster'));
  const pos = positionOverride ?? item.centerKpc;
  const data = isAnchorClamped
    ? { ...base?.data, truePosition: [item.centerKpc[0], item.centerKpc[1], item.centerKpc[2]], isAnchorClamped: true }
    : base?.data;
  return {
    id: item.entityId,
    name: base?.name ?? item.name,
    position: [pos[0], pos[1], pos[2]],
    classification,
    ...(base?.spectralType ? { spectralType: base.spectralType } : {}),
    ...(base?.multiplicity !== undefined ? { multiplicity: base.multiplicity } : {}),
    ...(base?.planets ? { planets: base.planets } : {}),
    ...(data ? { data } : {}),
  };
}

/** Resolves an item's in-aperture anchor position when it intersects the current aperture sphere. */
export function resolveAnchoredPositionForGalaxyItem(
  item: GalaxySpatialIndexItem,
  focusPointKpc: readonly [number, number, number],
  apertureRadiusKpc: number,
): { readonly position: readonly [number, number, number]; readonly isAnchorClamped: boolean } | null {
  if (apertureRadiusKpc <= 0) return null;
  const dNearSq = computeSpatialItemClosestPoint(item, focusPointKpc, scratchClosestKpc);
  if (dNearSq > apertureRadiusKpc * apertureRadiusKpc) return null;
  const isAnchorClamped = computeInApertureAnchorPosition(
    item.centerKpc,
    scratchClosestKpc,
    focusPointKpc,
    apertureRadiusKpc,
    scratchAnchorKpc,
  );
  return { position: [scratchAnchorKpc[0], scratchAnchorKpc[1], scratchAnchorKpc[2]], isAnchorClamped };
}

function resolveSceneEntityById(
  id: string,
  grid: GalaxySpatialHashGrid,
  landmarkById: ReadonlyMap<string, SpatialEntityDefinition>,
  focusPointKpc: readonly [number, number, number],
  apertureRadiusKpc: number,
): SpatialEntityDefinition | null {
  const base = landmarkById.get(id);
  const idx = grid.getItemIndexById(id);
  const item = idx !== undefined ? grid.items[idx] : undefined;
  if (item) {
    const anchored = resolveAnchoredPositionForGalaxyItem(item, focusPointKpc, apertureRadiusKpc);
    return anchored
      ? toGalaxySceneEntity(item, base, anchored.position, anchored.isAnchorClamped)
      : toGalaxySceneEntity(item, base);
  }
  return base ?? null;
}

/** Builds ranked body candidates (true centers) and scene entities (clamped anchors) for `/galaxy`. */
export function buildGalaxyApertureCommitOutputs(
  evaluation: GalaxyApertureEvaluationResult,
  grid: GalaxySpatialHashGrid,
  landmarkById: ReadonlyMap<string, SpatialEntityDefinition>,
  pinned: PinnedEntityIds,
  focusPointKpc: readonly [number, number, number],
  apertureRadiusKpc: number,
  includeCandidates: boolean,
): { readonly rankedCandidates: readonly GalaxyApertureBodyCandidate[]; readonly activeSpatialEntities: SpatialEntityDefinition[] } {
  const rankedCandidates: GalaxyApertureBodyCandidate[] = [];
  const activeSpatialEntities: SpatialEntityDefinition[] = [];
  const mountedIds = new Set<string>();
  for (let i = 0; i < evaluation.rankedItems.length; i++) {
    const ranked = evaluation.rankedItems[i];
    if (!ranked) continue;
    const { item } = ranked;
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
    mountedIds.add(item.entityId);
    activeSpatialEntities.push(toGalaxySceneEntity(item, base, ranked.anchorPosition, ranked.isAnchorClamped));
  }
  const pushPinned = (pinnedId: string | null) => {
    if (!pinnedId || mountedIds.has(pinnedId)) return;
    const resolved = resolveSceneEntityById(pinnedId, grid, landmarkById, focusPointKpc, apertureRadiusKpc);
    if (resolved) {
      mountedIds.add(resolved.id);
      activeSpatialEntities.push(resolved);
    }
  };
  pushPinned(pinned.focusedId);
  for (const selectedId of pinned.selectedIds) pushPinned(selectedId);
  pushPinned(pinned.hoveredId);
  return { rankedCandidates, activeSpatialEntities };
}

/** Returns `true` when any clamped active or overlapping pinned anchor drifted beyond `0.06 * apertureRadiusKpc`. */
export function hasGalaxyClampedAnchorDrifted(
  evaluation: GalaxyApertureEvaluationResult,
  grid: GalaxySpatialHashGrid,
  pinned: PinnedEntityIds,
  focusTuple: readonly [number, number, number],
  apertureRadiusKpc: number,
  lastPositionById: ReadonlyMap<string, readonly [number, number, number]>,
): boolean {
  const thresholdSq = (ANCHOR_DRIFT_RATIO * apertureRadiusKpc) * (ANCHOR_DRIFT_RATIO * apertureRadiusKpc);
  for (let i = 0; i < evaluation.rankedItems.length; i++) {
    const ranked = evaluation.rankedItems[i];
    if (!ranked?.isAnchorClamped) continue;
    const prevPos = lastPositionById.get(ranked.item.entityId);
    if (!prevPos) return true;
    const dx = ranked.anchorPosition[0] - prevPos[0], dy = ranked.anchorPosition[1] - prevPos[1], dz = ranked.anchorPosition[2] - prevPos[2];
    if (dx * dx + dy * dy + dz * dz > thresholdSq) return true;
  }
  const radiusSq = apertureRadiusKpc > 0 ? apertureRadiusKpc * apertureRadiusKpc : -1;
  const checkPinned = (pinnedId: string | null): boolean => {
    if (!pinnedId || radiusSq <= 0) return false;
    const idx = grid.getItemIndexById(pinnedId);
    const item = idx !== undefined ? grid.items[idx] : undefined;
    if (!item) return false;
    const dNearSq = computeSpatialItemClosestPoint(item, focusTuple, scratchClosestKpc);
    if (dNearSq > radiusSq) return false;
    const isAnchorClamped = computeInApertureAnchorPosition(
      item.centerKpc,
      scratchClosestKpc,
      focusTuple,
      apertureRadiusKpc,
      scratchAnchorKpc,
    );
    if (!isAnchorClamped) return false;
    const prevPos = lastPositionById.get(item.entityId);
    if (!prevPos) return true;
    const dx = scratchAnchorKpc[0] - prevPos[0], dy = scratchAnchorKpc[1] - prevPos[1], dz = scratchAnchorKpc[2] - prevPos[2];
    return dx * dx + dy * dy + dz * dz > thresholdSq;
  };
  if (checkPinned(pinned.focusedId) || checkPinned(pinned.hoveredId)) return true;
  for (const sid of pinned.selectedIds) if (checkPinned(sid)) return true;
  return false;
}
