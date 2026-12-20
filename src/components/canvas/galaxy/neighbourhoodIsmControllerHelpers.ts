import type * as THREE from 'three';
import type { GalaxyApertureEvaluationResult } from '../../../services/galaxy/galaxyApertureRanking';
import type { GalaxySpatialHashGrid } from '../../../services/galaxy/galaxySpatialHash';
import { buildNeighbourhoodIsmCommitOutputs } from '../../../services/galaxy/neighbourhoodIsmCommitOutputs';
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

/** Returns true when any focused, selected, or hovered ID is present in the ISM spatial grid. */
export function isAnyPinnedIdInGrid(
  grid: GalaxySpatialHashGrid,
  focusedId: string | null,
  selectedId: string | null,
  hoveredId: string | null,
  selectedIds?: ReadonlySet<string>,
): boolean {
  if (focusedId && grid.getItemIndexById(focusedId) !== undefined) return true;
  if (selectedId && grid.getItemIndexById(selectedId) !== undefined) return true;
  if (hoveredId && grid.getItemIndexById(hoveredId) !== undefined) return true;
  if (selectedIds) {
    for (const sid of selectedIds) {
      if (grid.getItemIndexById(sid) !== undefined) return true;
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
