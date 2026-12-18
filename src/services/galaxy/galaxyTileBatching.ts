import {
  GALAXY_CONFIDENCE_CANDIDATE,
  GALAXY_CONFIDENCE_CONFIRMED,
} from '../../utils/galaxyFieldCodec';
import {
  GALAXY_TILE_MAX_VERTICES,
  GalaxyHullKindCode,
  type GalaxyTileEllipsoidRecord,
  type GalaxyTileEntityMetadata,
  type GalaxyTileMeshBlock,
  type GalaxyTilePayload,
} from '../../utils/galaxyTileCodec';

export const MAX_GALAXY_HULL_DRAW_CALLS = 24;

const CONFIDENCE_CONFIRMED_FLOAT = 1.0;
const CONFIDENCE_CANDIDATE_FLOAT = 0.67;
const CONFIDENCE_PROJECTED_FLOAT = 0.33;
const QUATERNION_EPSILON_SQ = 1e-12;

export type GalaxyHullPatternMode = 'cloud-hachure' | 'cavity-hatch';
export type GalaxyConfidenceTier = 'confirmed' | 'candidate' | 'projected';

export interface GalaxyMergedMeshChunk {
  readonly patternMode: GalaxyHullPatternMode;
  readonly confidenceTier: GalaxyConfidenceTier | 'mixed';
  readonly confidence: number;
  readonly vertexCount: number;
  readonly indexCount: number;
  readonly positionsKpc: Float32Array;
  readonly normals: Float32Array;
  readonly indices: Uint16Array | Uint32Array;
  readonly aConfidence: Float32Array;
}

export interface GalaxyEllipsoidInstanceBatch {
  readonly patternMode: GalaxyHullPatternMode;
  readonly count: number;
  readonly instanceMatrices: Float32Array;
  readonly aConfidence: Float32Array;
}

export interface GalaxyHullBatchSnapshot {
  readonly revision: number;
  readonly totalDrawCalls: number;
  readonly meshChunks: readonly GalaxyMergedMeshChunk[];
  readonly ellipsoidBatches: readonly GalaxyEllipsoidInstanceBatch[];
  readonly activeEntities: readonly GalaxyTileEntityMetadata[];
}

export const EMPTY_GALAXY_BATCH_SNAPSHOT: GalaxyHullBatchSnapshot = {
  revision: 0,
  totalDrawCalls: 0,
  meshChunks: [],
  ellipsoidBatches: [],
  activeEntities: [],
};

/** Classifies a GTIL hull kind code into `'cavity-hatch'` or `'cloud-hachure'`. */
export function classifyHullPatternMode(kindCode: number): GalaxyHullPatternMode {
  return kindCode === GalaxyHullKindCode.CavityBubble ||
    kindCode === GalaxyHullKindCode.SupernovaRemnant
    ? 'cavity-hatch'
    : 'cloud-hachure';
}

/** Maps a GTIL confidence byte (`255 | 170 | 85`) into normalised `[0.33..1.0]` cadence weight. */
export function mapConfidenceCodeToFloat(confidenceCode: number): number {
  if (confidenceCode === GALAXY_CONFIDENCE_CONFIRMED) return CONFIDENCE_CONFIRMED_FLOAT;
  if (confidenceCode === GALAXY_CONFIDENCE_CANDIDATE) return CONFIDENCE_CANDIDATE_FLOAT;
  return CONFIDENCE_PROJECTED_FLOAT;
}

function mapConfidenceCodeToTier(confidenceCode: number): GalaxyConfidenceTier {
  if (confidenceCode === GALAXY_CONFIDENCE_CONFIRMED) return 'confirmed';
  if (confidenceCode === GALAXY_CONFIDENCE_CANDIDATE) return 'candidate';
  return 'projected';
}

function mergeMeshList(
  meshes: readonly GalaxyTileMeshBlock<Uint16Array>[],
  patternMode: GalaxyHullPatternMode,
  confidenceTier: GalaxyConfidenceTier | 'mixed',
  useUint32: boolean,
): GalaxyMergedMeshChunk {
  let totalVertices = 0;
  let totalIndices = 0;
  for (let i = 0; i < meshes.length; i++) {
    const mesh = meshes[i];
    if (!mesh) continue;
    totalVertices += mesh.positionsKpc.length / 3;
    totalIndices += mesh.indices.length;
  }

  const positionsKpc = new Float32Array(totalVertices * 3);
  const normals = new Float32Array(totalVertices * 3);
  const aConfidence = new Float32Array(totalVertices);
  const indices = useUint32 ? new Uint32Array(totalIndices) : new Uint16Array(totalIndices);

  let vertexOffset = 0;
  let indexOffset = 0;
  for (let i = 0; i < meshes.length; i++) {
    const mesh = meshes[i];
    if (!mesh) continue;
    const vCount = mesh.positionsKpc.length / 3;
    positionsKpc.set(mesh.positionsKpc, vertexOffset * 3);
    normals.set(mesh.normals, vertexOffset * 3);
    aConfidence.fill(mapConfidenceCodeToFloat(mesh.confidenceCode), vertexOffset, vertexOffset + vCount);
    for (let j = 0; j < mesh.indices.length; j++) {
      indices[indexOffset + j] = (mesh.indices[j] ?? 0) + vertexOffset;
    }
    vertexOffset += vCount;
    indexOffset += mesh.indices.length;
  }

  const firstMesh = meshes[0];
  const confidence =
    confidenceTier === 'mixed' || !firstMesh
      ? CONFIDENCE_CONFIRMED_FLOAT
      : mapConfidenceCodeToFloat(firstMesh.confidenceCode);

  return {
    patternMode,
    confidenceTier,
    confidence,
    vertexCount: totalVertices,
    indexCount: totalIndices,
    positionsKpc,
    normals,
    indices,
    aConfidence,
  };
}

function packMeshesIntoChunks(
  meshes: readonly GalaxyTileMeshBlock<Uint16Array>[],
  patternMode: GalaxyHullPatternMode,
  confidenceTier: GalaxyConfidenceTier | 'mixed',
): GalaxyMergedMeshChunk[] {
  const chunks: GalaxyMergedMeshChunk[] = [];
  let currentGroup: GalaxyTileMeshBlock<Uint16Array>[] = [];
  let currentVertices = 0;

  for (let i = 0; i < meshes.length; i++) {
    const mesh = meshes[i];
    if (!mesh) continue;
    const vCount = mesh.positionsKpc.length / 3;
    if (currentGroup.length > 0 && currentVertices + vCount > GALAXY_TILE_MAX_VERTICES) {
      chunks.push(mergeMeshList(currentGroup, patternMode, confidenceTier, false));
      currentGroup = [];
      currentVertices = 0;
    }
    currentGroup.push(mesh);
    currentVertices += vCount;
  }
  if (currentGroup.length > 0) {
    chunks.push(mergeMeshList(currentGroup, patternMode, confidenceTier, false));
  }
  return chunks;
}

function writeEllipsoidTrsMatrix(
  out: Float32Array,
  offset: number,
  ell: GalaxyTileEllipsoidRecord,
): void {
  const qxRaw = ell.quaternion[0];
  const qyRaw = ell.quaternion[1];
  const qzRaw = ell.quaternion[2];
  const qwRaw = ell.quaternion[3];
  const normSq = qxRaw * qxRaw + qyRaw * qyRaw + qzRaw * qzRaw + qwRaw * qwRaw;
  const invNorm = normSq >= QUATERNION_EPSILON_SQ ? 1 / Math.sqrt(normSq) : 0;
  const qx = invNorm > 0 ? qxRaw * invNorm : 0;
  const qy = invNorm > 0 ? qyRaw * invNorm : 0;
  const qz = invNorm > 0 ? qzRaw * invNorm : 0;
  const qw = invNorm > 0 ? qwRaw * invNorm : 1;

  const x2 = qx + qx;
  const y2 = qy + qy;
  const z2 = qz + qz;
  const xx = qx * x2;
  const xy = qx * y2;
  const xz = qx * z2;
  const yy = qy * y2;
  const yz = qy * z2;
  const zz = qz * z2;
  const wx = qw * x2;
  const wy = qw * y2;
  const wz = qw * z2;
  const [sx, sy, sz] = ell.semiAxesKpc;

  out[offset] = (1 - (yy + zz)) * sx;
  out[offset + 1] = (xy + wz) * sx;
  out[offset + 2] = (xz - wy) * sx;
  out[offset + 3] = 0;
  out[offset + 4] = (xy - wz) * sy;
  out[offset + 5] = (1 - (xx + zz)) * sy;
  out[offset + 6] = (yz + wx) * sy;
  out[offset + 7] = 0;
  out[offset + 8] = (xz + wy) * sz;
  out[offset + 9] = (yz - wx) * sz;
  out[offset + 10] = (1 - (xx + yy)) * sz;
  out[offset + 11] = 0;
  out[offset + 12] = ell.centerKpc[0];
  out[offset + 13] = ell.centerKpc[1];
  out[offset + 14] = ell.centerKpc[2];
  out[offset + 15] = 1;
}

function buildEllipsoidBatch(
  records: readonly GalaxyTileEllipsoidRecord[],
  patternMode: GalaxyHullPatternMode,
): GalaxyEllipsoidInstanceBatch | null {
  if (records.length === 0) return null;
  const instanceMatrices = new Float32Array(records.length * 16);
  const aConfidence = new Float32Array(records.length);
  for (let i = 0; i < records.length; i++) {
    const ell = records[i];
    if (!ell) continue;
    writeEllipsoidTrsMatrix(instanceMatrices, i * 16, ell);
    aConfidence[i] = mapConfidenceCodeToFloat(ell.confidenceCode);
  }
  return { patternMode, count: records.length, instanceMatrices, aConfidence };
}

/**
 * Deduplicates entities across resident tiles and builds draw-call-capped (`<= 24`) mesh and ellipsoid batches.
 */
export function buildHullBatchSnapshot(
  residentTiles: ReadonlyMap<string, GalaxyTilePayload>,
  revision: number,
): GalaxyHullBatchSnapshot {
  if (residentTiles.size === 0) return { ...EMPTY_GALAXY_BATCH_SNAPSHOT, revision };

  const sortedTileIds = Array.from(residentTiles.keys()).sort();
  const seenEntities = new Map<string, GalaxyTileEntityMetadata>();
  const seenMeshes = new Set<string>();
  const seenEllipsoids = new Set<string>();
  const cloudEllipsoids: GalaxyTileEllipsoidRecord[] = [];
  const cavityEllipsoids: GalaxyTileEllipsoidRecord[] = [];
  const cloudMeshes: GalaxyTileMeshBlock<Uint16Array>[] = [];
  const cavityMeshes: GalaxyTileMeshBlock<Uint16Array>[] = [];
  const tieredBuckets = new Map<string, { mode: GalaxyHullPatternMode; tier: GalaxyConfidenceTier; list: GalaxyTileMeshBlock<Uint16Array>[] }>();

  for (const tileId of sortedTileIds) {
    const payload = residentTiles.get(tileId);
    if (!payload) continue;
    for (const mesh of payload.meshes) {
      if (!seenEntities.has(mesh.entityId)) seenEntities.set(mesh.entityId, mesh);
      if (seenMeshes.has(mesh.entityId)) continue;
      seenMeshes.add(mesh.entityId);
      const mode = classifyHullPatternMode(mesh.kindCode);
      const tier = mapConfidenceCodeToTier(mesh.confidenceCode);
      (mode === 'cavity-hatch' ? cavityMeshes : cloudMeshes).push(mesh);
      const key = `${mode}:${tier}`;
      const bucket = tieredBuckets.get(key) ?? { mode, tier, list: [] };
      bucket.list.push(mesh);
      tieredBuckets.set(key, bucket);
    }
    for (const ell of payload.ellipsoids) {
      if (!seenEntities.has(ell.entityId)) seenEntities.set(ell.entityId, ell);
      if (seenEllipsoids.has(ell.entityId)) continue;
      seenEllipsoids.add(ell.entityId);
      (classifyHullPatternMode(ell.kindCode) === 'cavity-hatch' ? cavityEllipsoids : cloudEllipsoids).push(ell);
    }
  }

  const ellipsoidBatches: GalaxyEllipsoidInstanceBatch[] = [];
  const cloudBatch = buildEllipsoidBatch(cloudEllipsoids, 'cloud-hachure');
  if (cloudBatch) ellipsoidBatches.push(cloudBatch);
  const cavityBatch = buildEllipsoidBatch(cavityEllipsoids, 'cavity-hatch');
  if (cavityBatch) ellipsoidBatches.push(cavityBatch);

  const maxMeshDrawCalls = MAX_GALAXY_HULL_DRAW_CALLS - ellipsoidBatches.length;
  let meshChunks: GalaxyMergedMeshChunk[] = [];
  for (const bucket of tieredBuckets.values()) {
    meshChunks.push(...packMeshesIntoChunks(bucket.list, bucket.mode, bucket.tier));
  }

  if (meshChunks.length > maxMeshDrawCalls) {
    meshChunks = [
      ...packMeshesIntoChunks(cloudMeshes, 'cloud-hachure', 'mixed'),
      ...packMeshesIntoChunks(cavityMeshes, 'cavity-hatch', 'mixed'),
    ];
  }

  if (meshChunks.length > maxMeshDrawCalls) {
    const coalesced: GalaxyMergedMeshChunk[] = [];
    if (cloudMeshes.length > 0) coalesced.push(mergeMeshList(cloudMeshes, 'cloud-hachure', 'mixed', true));
    if (cavityMeshes.length > 0) coalesced.push(mergeMeshList(cavityMeshes, 'cavity-hatch', 'mixed', true));
    meshChunks = coalesced;
  }

  const totalDrawCalls = meshChunks.length + ellipsoidBatches.length;
  if (totalDrawCalls > MAX_GALAXY_HULL_DRAW_CALLS) {
    throw new Error(`Galaxy hull draw call cap exceeded: ${totalDrawCalls} > ${MAX_GALAXY_HULL_DRAW_CALLS}`);
  }

  return {
    revision,
    totalDrawCalls,
    meshChunks,
    ellipsoidBatches,
    activeEntities: Array.from(seenEntities.values()),
  };
}
