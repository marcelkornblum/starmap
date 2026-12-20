import type { CelestialClassification, SpatialEntityDefinition } from '../../types/spatial';
import { toUrlSlug } from '../../utils/datasetLayerSlugs';
import type { GalaxyApertureEvaluationResult } from './galaxyApertureRanking';
import {
  computeInApertureAnchorPosition,
  computeSpatialItemClosestPoint,
} from './galaxyAreaIntersection';
import type { GalaxySpatialHashGrid, GalaxySpatialIndexItem } from './galaxySpatialHash';
import { DEFAULT_ISM_HULL_CLASSIFICATION, resolveHullKindClassification } from './hullKindClassification';
import type { NeighbourhoodIsmBodyCandidate } from './neighbourhoodIsmPacker';

const scratchClosestPc: [number, number, number] = [0, 0, 0];
const scratchAnchorPc: [number, number, number] = [0, 0, 0];

export interface NeighbourhoodIsmCommitOutputOptions {
  readonly focusedId?: string | null;
  readonly selectedId?: string | null;
  readonly selectedIds?: ReadonlySet<string>;
  readonly hoveredId?: string | null;
  readonly focusPointPc?: readonly [number, number, number];
  readonly apertureRadiusPc?: number;
}

function toIsmSpatialEntity(
  item: GalaxySpatialIndexItem,
  positionOverride?: readonly [number, number, number],
  isAnchorClamped?: boolean,
): SpatialEntityDefinition {
  const pos = positionOverride ?? item.centerKpc;
  const radiusPc = item.characteristicRadiusKpc;
  const resolved = resolveHullKindClassification(item.kindCode);
  const reticleType: CelestialClassification =
    resolved ? resolved.reticleType : DEFAULT_ISM_HULL_CLASSIFICATION.reticleType;
  return {
    id: item.entityId,
    name: item.name,
    position: [pos[0], pos[1], pos[2]],
    classification: reticleType,
    data: {
      isIsmStructure: true,
      reticleType,
      radiusPc,
      ...(isAnchorClamped
        ? { truePosition: [item.centerKpc[0], item.centerKpc[1], item.centerKpc[2]], isAnchorClamped: true }
        : {}),
    },
  };
}

/** Resolves an ISM item's in-aperture anchor position when it overlaps the current aperture sphere. */
export function resolveIsmAnchoredPosition(
  item: GalaxySpatialIndexItem,
  focusPointPc: readonly [number, number, number],
  apertureRadiusPc: number,
): { readonly position: readonly [number, number, number]; readonly isAnchorClamped: boolean } | null {
  if (apertureRadiusPc <= 0) return null;
  const dNearSq = computeSpatialItemClosestPoint(item, focusPointPc, scratchClosestPc);
  if (dNearSq > apertureRadiusPc * apertureRadiusPc) return null;
  const isAnchorClamped = computeInApertureAnchorPosition(
    item.centerKpc,
    scratchClosestPc,
    focusPointPc,
    apertureRadiusPc,
    scratchAnchorPc,
  );
  return { position: [scratchAnchorPc[0], scratchAnchorPc[1], scratchAnchorPc[2]], isAnchorClamped };
}

const slugItemCache = new WeakMap<GalaxySpatialHashGrid, ReadonlyMap<string, GalaxySpatialIndexItem>>();

function getSlugLookupMap(grid: GalaxySpatialHashGrid): ReadonlyMap<string, GalaxySpatialIndexItem> {
  const cached = slugItemCache.get(grid);
  if (cached) return cached;
  const map = new Map<string, GalaxySpatialIndexItem>();
  for (let i = 0; i < grid.items.length; i++) {
    const item = grid.items[i];
    if (!item) continue;
    const idSlug = toUrlSlug(item.entityId);
    if (idSlug && !map.has(idSlug)) map.set(idSlug, item);
    const nameSlug = toUrlSlug(item.name);
    if (nameSlug && !map.has(nameSlug)) map.set(nameSlug, item);
  }
  slugItemCache.set(grid, map);
  return map;
}

/** Resolves an ISM grid item by exact entity ID or URL slug. */
export function resolveGridItemByIdOrSlug(
  grid: GalaxySpatialHashGrid,
  idOrSlug: string,
): GalaxySpatialIndexItem | undefined {
  const directIdx = grid.getItemIndexById(idOrSlug);
  if (directIdx !== undefined) return grid.items[directIdx];
  const targetSlug = toUrlSlug(idOrSlug);
  if (!targetSlug) return undefined;
  return getSlugLookupMap(grid).get(targetSlug);
}

/** Maps ranked parsec-space aperture items into store candidates and `SpatialEntityDefinition` overlays. */
export function buildNeighbourhoodIsmCommitOutputs(
  evaluation: GalaxyApertureEvaluationResult,
  grid?: GalaxySpatialHashGrid,
  options?: NeighbourhoodIsmCommitOutputOptions,
): {
  readonly rankedIsmCandidates: readonly NeighbourhoodIsmBodyCandidate[];
  readonly activeIsmSpatialEntities: readonly SpatialEntityDefinition[];
  readonly pinnedIsmSpatialEntities: readonly SpatialEntityDefinition[];
} {
  const rankedIsmCandidates: NeighbourhoodIsmBodyCandidate[] = [];
  const activeIsmSpatialEntities: SpatialEntityDefinition[] = [];
  for (let i = 0; i < evaluation.rankedItems.length; i++) {
    const ranked = evaluation.rankedItems[i];
    if (!ranked) continue;
    const { item } = ranked;
    const radiusPc = item.characteristicRadiusKpc;
    rankedIsmCandidates.push({
      id: item.entityId,
      name: item.name,
      positionPc: [item.centerKpc[0], item.centerKpc[1], item.centerKpc[2]],
      ...(radiusPc > 0 ? { characteristicRadiusPc: radiusPc } : {}),
      ...(item.kindCode >= 0 ? { kindCode: item.kindCode } : {}),
      ...(item.confidenceCode > 0 ? { confidenceCode: item.confidenceCode } : {}),
      isLandmark: item.isLandmark,
    });
    activeIsmSpatialEntities.push(toIsmSpatialEntity(item, ranked.anchorPosition, ranked.isAnchorClamped));
  }
  const pinnedIsmSpatialEntities: SpatialEntityDefinition[] = [];
  if (grid && options) {
    const seenPinned = new Set<string>();
    const addPinned = (rawId: string | null | undefined) => {
      if (!rawId) return;
      const item = resolveGridItemByIdOrSlug(grid, rawId);
      if (item && !seenPinned.has(item.entityId)) {
        seenPinned.add(item.entityId);
        const anchored =
          options.focusPointPc && options.apertureRadiusPc !== undefined
            ? resolveIsmAnchoredPosition(item, options.focusPointPc, options.apertureRadiusPc)
            : null;
        pinnedIsmSpatialEntities.push(
          anchored
            ? toIsmSpatialEntity(item, anchored.position, anchored.isAnchorClamped)
            : toIsmSpatialEntity(item),
        );
      }
    };
    addPinned(options.focusedId);
    addPinned(options.selectedId);
    if (options.selectedIds) {
      for (const id of options.selectedIds) addPinned(id);
    }
    addPinned(options.hoveredId);
  }
  return { rankedIsmCandidates, activeIsmSpatialEntities, pinnedIsmSpatialEntities };
}
