import {
  GALAXY_CONFIDENCE_CANDIDATE,
  GALAXY_CONFIDENCE_CONFIRMED,
} from '../../utils/galaxyFieldCodec';
import {
  GALAXY_TILE_MAX_VERTICES,
  GalaxyHullKindCode,
  type GalaxyTileEllipsoidRecord,
  type GalaxyTileMeshBlock,
} from '../../utils/galaxyTileCodec';

export const GALAXY_CONFIDENCE_FLOAT_CONFIRMED = 1.0;
export const GALAXY_CONFIDENCE_FLOAT_CANDIDATE = 0.67;
export const GALAXY_CONFIDENCE_FLOAT_PROJECTED = 0.33;
export const MAX_RENDERABLE_ELLIPSOID_SEMI_AXIS_KPC = 0.45;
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

/** Returns true when a GTIL hull kind represents a volumetric gas cloud or evacuated cavity. */
export function isRenderableVolumetricHullKind(kindCode: number): boolean {
  return kindCode !== GalaxyHullKindCode.StellarCluster;
}

/** Filters analytical ellipsoids to volumetric ISM/cavity kinds within physical cloud radius bounds. */
export function isRenderableVolumetricEllipsoid(ell: GalaxyTileEllipsoidRecord): boolean {
  if (!isRenderableVolumetricHullKind(ell.kindCode)) return false;
  const [sx, sy, sz] = ell.semiAxesKpc;
  const maxSemiAxis = Math.max(sx, sy, sz);
  return Number.isFinite(maxSemiAxis) && maxSemiAxis > 0 && maxSemiAxis <= MAX_RENDERABLE_ELLIPSOID_SEMI_AXIS_KPC;
}

/** Classifies a GTIL hull kind code into `'cavity-hatch'` or `'cloud-hachure'`. */
export function classifyHullPatternMode(kindCode: number): GalaxyHullPatternMode {
  return kindCode === GalaxyHullKindCode.CavityBubble ||
    kindCode === GalaxyHullKindCode.SupernovaRemnant
    ? 'cavity-hatch'
    : 'cloud-hachure';
}

/** Maps a GTIL confidence byte (`255 | 170 | 85`) into normalised `[0.33..1.0]` cadence weight. */
export function mapConfidenceCodeToFloat(confidenceCode: number): number {
  if (confidenceCode === GALAXY_CONFIDENCE_CONFIRMED) return GALAXY_CONFIDENCE_FLOAT_CONFIRMED;
  if (confidenceCode === GALAXY_CONFIDENCE_CANDIDATE) return GALAXY_CONFIDENCE_FLOAT_CANDIDATE;
  return GALAXY_CONFIDENCE_FLOAT_PROJECTED;
}

function mapConfidenceCodeToTier(confidenceCode: number): GalaxyConfidenceTier {
  if (confidenceCode === GALAXY_CONFIDENCE_CONFIRMED) return 'confirmed';
  if (confidenceCode === GALAXY_CONFIDENCE_CANDIDATE) return 'candidate';
  return 'projected';
}

export function mergeMeshList(
  meshes: readonly GalaxyTileMeshBlock<Uint16Array>[],
  patternMode: GalaxyHullPatternMode,
  useUint32: boolean,
): GalaxyMergedMeshChunk {
  let totalVertices = 0;
  let totalIndices = 0;
  let uniformTier: GalaxyConfidenceTier | 'mixed' | null = null;

  for (let i = 0; i < meshes.length; i++) {
    const mesh = meshes[i];
    if (!mesh) continue;
    totalVertices += mesh.positionsKpc.length / 3;
    totalIndices += mesh.indices.length;
    const tier = mapConfidenceCodeToTier(mesh.confidenceCode);
    if (uniformTier === null) uniformTier = tier;
    else if (uniformTier !== tier) uniformTier = 'mixed';
  }

  const confidenceTier: GalaxyConfidenceTier | 'mixed' = uniformTier ?? 'confirmed';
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
    aConfidence.fill(
      mapConfidenceCodeToFloat(mesh.confidenceCode),
      vertexOffset,
      vertexOffset + vCount,
    );
    for (let j = 0; j < mesh.indices.length; j++) {
      indices[indexOffset + j] = (mesh.indices[j] ?? 0) + vertexOffset;
    }
    vertexOffset += vCount;
    indexOffset += mesh.indices.length;
  }

  const firstMesh = meshes[0];
  const confidence =
    confidenceTier === 'mixed' || !firstMesh
      ? GALAXY_CONFIDENCE_FLOAT_CONFIRMED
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
): GalaxyMergedMeshChunk[] {
  const chunks: GalaxyMergedMeshChunk[] = [];
  let currentGroup: GalaxyTileMeshBlock<Uint16Array>[] = [];
  let currentVertices = 0;

  for (let i = 0; i < meshes.length; i++) {
    const mesh = meshes[i];
    if (!mesh) continue;
    const vCount = mesh.positionsKpc.length / 3;
    if (currentGroup.length > 0 && currentVertices + vCount > GALAXY_TILE_MAX_VERTICES) {
      chunks.push(mergeMeshList(currentGroup, patternMode, false));
      currentGroup = [];
      currentVertices = 0;
    }
    currentGroup.push(mesh);
    currentVertices += vCount;
  }
  if (currentGroup.length > 0) {
    chunks.push(mergeMeshList(currentGroup, patternMode, false));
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

export function packLodBatches(
  cloudMeshes: readonly GalaxyTileMeshBlock<Uint16Array>[],
  cavityMeshes: readonly GalaxyTileMeshBlock<Uint16Array>[],
  cloudEllipsoids: readonly GalaxyTileEllipsoidRecord[],
  cavityEllipsoids: readonly GalaxyTileEllipsoidRecord[],
  maxDrawCalls: number,
): {
  readonly meshChunks: readonly GalaxyMergedMeshChunk[];
  readonly ellipsoidBatches: readonly GalaxyEllipsoidInstanceBatch[];
} {
  const ellipsoidBatches: GalaxyEllipsoidInstanceBatch[] = [];
  const cloudBatch = buildEllipsoidBatch(cloudEllipsoids, 'cloud-hachure');
  if (cloudBatch) ellipsoidBatches.push(cloudBatch);
  const cavityBatch = buildEllipsoidBatch(cavityEllipsoids, 'cavity-hatch');
  if (cavityBatch) ellipsoidBatches.push(cavityBatch);

  const maxMeshDrawCalls = maxDrawCalls - ellipsoidBatches.length;
  let meshChunks = [
    ...packMeshesIntoChunks(cloudMeshes, 'cloud-hachure'),
    ...packMeshesIntoChunks(cavityMeshes, 'cavity-hatch'),
  ];

  if (meshChunks.length > maxMeshDrawCalls) {
    const coalesced: GalaxyMergedMeshChunk[] = [];
    if (cloudMeshes.length > 0) coalesced.push(mergeMeshList(cloudMeshes, 'cloud-hachure', true));
    if (cavityMeshes.length > 0) coalesced.push(mergeMeshList(cavityMeshes, 'cavity-hatch', true));
    meshChunks = coalesced;
  }

  return { meshChunks, ellipsoidBatches };
}
