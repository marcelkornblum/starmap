import type * as THREE from 'three';
import type { GalaxySpatialHashGrid, GalaxySpatialIndexItem } from '../../../services/galaxy/galaxySpatialHash';
import {
  MAX_NEIGHBOURHOOD_ISM_DRAW_CALLS,
  type NeighbourhoodIsmBatchSnapshot,
} from '../../../services/galaxy/neighbourhoodIsmPacker';
import { toUrlSlug } from '../../../utils/datasetLayerSlugs';
import type { CartographicHullMaterial } from '../materials/CartographicHullMaterial';
import {
  buildChunkMesh,
  buildEllipsoidInstancedMesh,
  disposeLodBucket,
  type LodGpuBucket,
} from './galaxyTileHullsGpuMeshes';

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

/** Returns true when any focused, selected, or hovered ID or slug is present in the ISM spatial grid. */
export function isAnyPinnedIdInGrid(
  grid: GalaxySpatialHashGrid,
  focusedId: string | null,
  selectedId: string | null,
  hoveredId: string | null,
  selectedIds?: ReadonlySet<string>,
): boolean {
  if (focusedId && findGridItemByIdOrSlug(grid, focusedId) !== undefined) return true;
  if (selectedId && findGridItemByIdOrSlug(grid, selectedId) !== undefined) return true;
  if (hoveredId && findGridItemByIdOrSlug(grid, hoveredId) !== undefined) return true;
  if (selectedIds) {
    for (const sid of selectedIds) {
      if (findGridItemByIdOrSlug(grid, sid) !== undefined) return true;
    }
  }
  return false;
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
