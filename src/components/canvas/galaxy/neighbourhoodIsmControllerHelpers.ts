import type * as THREE from 'three';
import type { GalaxyApertureEvaluationResult } from '../../../services/galaxy/galaxyApertureRanking';
import {
  computeInApertureAnchorPosition,
  computeSpatialItemClosestPoint,
} from '../../../services/galaxy/galaxyAreaIntersection';
import type { GalaxySpatialHashGrid } from '../../../services/galaxy/galaxySpatialHash';
import {
  buildNeighbourhoodIsmCommitOutputs,
  resolveGridItemByIdOrSlug,
  resolveIsmAnchoredPosition,
} from '../../../services/galaxy/neighbourhoodIsmCommitOutputs';
import {
  MAX_NEIGHBOURHOOD_ISM_DRAW_CALLS,
  type NeighbourhoodIsmBatchSnapshot,
} from '../../../services/galaxy/neighbourhoodIsmPacker';
import { useNeighbourhoodIsmStore } from '../../../stores/useNeighbourhoodIsmStore';
import type { CartographicHullMaterial } from '../materials/CartographicHullMaterial';
import {
  buildChunkMesh,
  buildEllipsoidInstancedMesh,
  disposeLodBucket,
  type LodGpuBucket,
} from './galaxyTileHullsGpuMeshes';

/** Throttled snapshot passed from `NeighbourhoodIsmController` to store commit. */
export interface NeighbourhoodIsmCommitSnapshot {
  readonly orderedIds: readonly string[];
  readonly evaluation: GalaxyApertureEvaluationResult;
  readonly grid: GalaxySpatialHashGrid;
  readonly focusPointPc: readonly [number, number, number];
  readonly apertureRadiusPc: number;
  readonly batchRevision: number;
  readonly focusedId: string | null;
  readonly selectedId: string | null;
  readonly selectedIds: ReadonlySet<string>;
  readonly hoveredId: string | null;
}

/** Returns true when any focused, selected, or hovered ID or slug is present in the ISM spatial grid. */
export function isAnyPinnedIdInGrid(
  grid: GalaxySpatialHashGrid,
  focusedId: string | null,
  selectedId: string | null,
  hoveredId: string | null,
  selectedIds?: ReadonlySet<string>,
): boolean {
  if (focusedId && resolveGridItemByIdOrSlug(grid, focusedId) !== undefined) return true;
  if (selectedId && resolveGridItemByIdOrSlug(grid, selectedId) !== undefined) return true;
  if (hoveredId && resolveGridItemByIdOrSlug(grid, hoveredId) !== undefined) return true;
  if (selectedIds) {
    for (const sid of selectedIds) {
      if (resolveGridItemByIdOrSlug(grid, sid) !== undefined) return true;
    }
  }
  return false;
}

/** Projects ranked and pinned ISM items into `useNeighbourhoodIsmStore`. */
export function commitNeighbourhoodIsmSnapshotToStore(snapshot: NeighbourhoodIsmCommitSnapshot): void {
  const { rankedIsmCandidates, activeIsmSpatialEntities, pinnedIsmSpatialEntities } =
    buildNeighbourhoodIsmCommitOutputs(snapshot.evaluation, snapshot.grid, {
      focusedId: snapshot.focusedId,
      selectedId: snapshot.selectedId,
      selectedIds: snapshot.selectedIds,
      hoveredId: snapshot.hoveredId,
      focusPointPc: snapshot.focusPointPc,
      apertureRadiusPc: snapshot.apertureRadiusPc,
    });
  useNeighbourhoodIsmStore.getState().commitIsmSnapshot({
    rankedIsmCandidates,
    activeOrderedIsmIds: snapshot.orderedIds,
    activeIsmSpatialEntities,
    pinnedIsmSpatialEntities,
    totalInApertureIsmCount: snapshot.evaluation.totalInApertureCount,
    focusPointPc: snapshot.focusPointPc,
    apertureRadiusPc: snapshot.apertureRadiusPc,
    revision: snapshot.batchRevision,
  });
}

const ANCHOR_DRIFT_RATIO = 0.06;
const scratchClosestPc: [number, number, number] = [0, 0, 0];
const scratchAnchorPc: [number, number, number] = [0, 0, 0];

/** Checks if any active or overlapping pinned ISM clamped anchor drifted beyond 6% of `apertureRadiusPc`. */
export function hasClampedIsmAnchorDrifted(
  evaluation: GalaxyApertureEvaluationResult,
  grid: GalaxySpatialHashGrid,
  focusPc: readonly [number, number, number],
  apertureRadiusPc: number,
  lastPositionById: ReadonlyMap<string, readonly [number, number, number]>,
  focusedId: string | null,
  selectedId: string | null,
  selectedIds: ReadonlySet<string>,
  hoveredId: string | null,
): boolean {
  const thresholdSq = (ANCHOR_DRIFT_RATIO * apertureRadiusPc) * (ANCHOR_DRIFT_RATIO * apertureRadiusPc);
  for (let i = 0; i < evaluation.rankedItems.length; i++) {
    const ranked = evaluation.rankedItems[i];
    if (!ranked?.isAnchorClamped) continue;
    const prev = lastPositionById.get(ranked.item.entityId);
    if (!prev) return true;
    const dx = ranked.anchorPosition[0] - prev[0], dy = ranked.anchorPosition[1] - prev[1], dz = ranked.anchorPosition[2] - prev[2];
    if (dx * dx + dy * dy + dz * dz > thresholdSq) return true;
  }
  const radiusSq = apertureRadiusPc > 0 ? apertureRadiusPc * apertureRadiusPc : -1;
  const checkPinned = (id: string | null): boolean => {
    if (!id || radiusSq <= 0) return false;
    const item = resolveGridItemByIdOrSlug(grid, id);
    if (!item) return false;
    const dNearSq = computeSpatialItemClosestPoint(item, focusPc, scratchClosestPc);
    if (dNearSq > radiusSq) return false;
    const isClamped = computeInApertureAnchorPosition(item.centerKpc, scratchClosestPc, focusPc, apertureRadiusPc, scratchAnchorPc);
    if (!isClamped) return false;
    const prev = lastPositionById.get(item.entityId);
    if (!prev) return true;
    const dx = scratchAnchorPc[0] - prev[0], dy = scratchAnchorPc[1] - prev[1], dz = scratchAnchorPc[2] - prev[2];
    return dx * dx + dy * dy + dz * dz > thresholdSq;
  };
  if (checkPinned(focusedId) || checkPinned(selectedId) || checkPinned(hoveredId)) return true;
  for (const sid of selectedIds) if (checkPinned(sid)) return true;
  return false;
}

/** Records committed active and overlapping pinned anchor positions for drift detection. */
export function recordCommittedIsmPositions(
  snapshot: NeighbourhoodIsmCommitSnapshot,
  outMap: Map<string, readonly [number, number, number]>,
): void {
  outMap.clear();
  for (let i = 0; i < snapshot.evaluation.rankedItems.length; i++) {
    const ranked = snapshot.evaluation.rankedItems[i];
    if (ranked) outMap.set(ranked.item.entityId, ranked.anchorPosition);
  }
  const recordPinned = (id: string | null) => {
    if (!id) return;
    const item = resolveGridItemByIdOrSlug(snapshot.grid, id);
    if (!item || outMap.has(item.entityId)) return;
    const anchored = resolveIsmAnchoredPosition(item, snapshot.focusPointPc, snapshot.apertureRadiusPc);
    outMap.set(item.entityId, anchored ? anchored.position : item.centerKpc);
  };
  recordPinned(snapshot.focusedId);
  recordPinned(snapshot.selectedId);
  recordPinned(snapshot.hoveredId);
  for (const sid of snapshot.selectedIds) recordPinned(sid);
}

/** Rebuilds LOD 2 ISM hull meshes and instanced ellipsoids inside `group`, enforcing the draw-call cap. */
export function rebuildNeighbourhoodIsmGroup(
  group: THREE.Group,
  batch: NeighbourhoodIsmBatchSnapshot,
  gpuBucket: LodGpuBucket,
  unitSphereGeometry: THREE.SphereGeometry,
  cloudMaterials: readonly [CartographicHullMaterial, CartographicHullMaterial],
  cavityMaterials: readonly [CartographicHullMaterial, CartographicHullMaterial],
): void {
  const totalCalls = batch.meshChunks.length + batch.ellipsoidBatches.length;
  if (
    batch.totalDrawCalls > MAX_NEIGHBOURHOOD_ISM_DRAW_CALLS ||
    totalCalls > MAX_NEIGHBOURHOOD_ISM_DRAW_CALLS
  ) {
    throw new Error(
      `Neighbourhood ISM draw call cap exceeded: ${totalCalls} > ${MAX_NEIGHBOURHOOD_ISM_DRAW_CALLS}`,
    );
  }
  disposeLodBucket(gpuBucket, group);
  for (let i = 0; i < batch.meshChunks.length; i++) {
    const chunk = batch.meshChunks[i];
    if (chunk && chunk.vertexCount > 0 && chunk.indexCount > 0) {
      const mat = chunk.patternMode === 'cavity-hatch' ? cavityMaterials[0] : cloudMaterials[0];
      group.add(buildChunkMesh(chunk, mat, gpuBucket));
    }
  }
  for (let i = 0; i < batch.ellipsoidBatches.length; i++) {
    const ellBatch = batch.ellipsoidBatches[i];
    if (ellBatch && ellBatch.count > 0) {
      const mat = ellBatch.patternMode === 'cavity-hatch' ? cavityMaterials[1] : cloudMaterials[1];
      group.add(buildEllipsoidInstancedMesh(unitSphereGeometry, ellBatch, mat, gpuBucket));
    }
  }
  gpuBucket.revision = batch.revision;
}
