import {
  GALAXY_CONFIDENCE_CANDIDATE,
  GALAXY_CONFIDENCE_CONFIRMED,
  GALAXY_CONFIDENCE_PROJECTED,
} from '../config/galacticConstants';
import {
  GTIL_ENTITY_FLAG_LANDMARK,
  GTIL_ENTITY_FLAG_RENDER_ELIGIBLE,
  GTIL_RETICLE_TYPE_MASK,
  codeToStructureReticleType,
  isStructureSymbolType,
  structureReticleTypeToCode,
  type GalaxyTileLod,
  type StructureSymbolType,
} from '../types/galaxyShards';

export const GALAXY_TILE_MIN_SEMI_AXIS_PC = 0.1;
export const GALAXY_TILE_MAX_VERTICES = 65_535;
export const ENTITY_HEADER_BYTES = 28;
export const MESH_HEADER_BYTES = 36;
export const ELLIPSOID_RECORD_BYTES = 56;
export const GTIL_KNOWN_ENTITY_FLAGS_MASK =
  GTIL_RETICLE_TYPE_MASK | GTIL_ENTITY_FLAG_LANDMARK | GTIL_ENTITY_FLAG_RENDER_ELIGIBLE;

/** Numeric hull classification codes stored in GTIL binary mesh and ellipsoid records. */
export type GalaxyHullKindCode = 0 | 1 | 2 | 3 | 4 | 5 | 6;

/** Shared entity metadata carried by both mesh blocks and ellipsoid records inside a GTIL v2 tile. */
export interface GalaxyTileEntityMetadata {
  readonly entityId: string;
  readonly name: string;
  readonly kindCode: number;
  readonly confidenceCode: number;
  readonly reticleType: StructureSymbolType;
  readonly isLandmark: boolean;
  readonly isRenderEligible: boolean;
  readonly characteristicRadiusPc: number;
  readonly center: readonly [number, number, number];
}

/** Decoded or encodable Taubin-smoothed triangle mesh block inside a GTIL v2 tile. */
export interface GalaxyTileMeshBlock<TIndices extends Uint16Array | Uint32Array = Uint32Array>
  extends GalaxyTileEntityMetadata {
  readonly positions: Float32Array;
  readonly normals: Float32Array;
  readonly indices: TIndices;
}

const TEXT_ENCODER = new TextEncoder();

export const align4 = (n: number): number => Math.ceil(n / 4) * 4;
export const isLod = (v: number): v is GalaxyTileLod => v === 0 || v === 1 || v === 2;
export const isKindCode = (v: number): v is GalaxyHullKindCode =>
  Number.isInteger(v) && v >= 0 && v <= 6;

export function toByteView(buffer: ArrayBufferLike | Uint8Array): Uint8Array {
  return ArrayBuffer.isView(buffer)
    ? new Uint8Array(buffer.buffer, buffer.byteOffset, buffer.byteLength)
    : new Uint8Array(buffer);
}

function assertAllFinite(values: ArrayLike<number>, label: string): void {
  for (let i = 0; i < values.length; i++) {
    if (!Number.isFinite(values[i])) throw new Error(`Invalid GTIL ${label}: non-finite value`);
  }
}

export function assertValidMetadata(meta: GalaxyTileEntityMetadata): void {
  if (!isKindCode(meta.kindCode)) throw new Error(`Invalid GTIL kindCode: ${meta.kindCode}`);
  if (
    meta.confidenceCode !== GALAXY_CONFIDENCE_CONFIRMED &&
    meta.confidenceCode !== GALAXY_CONFIDENCE_CANDIDATE &&
    meta.confidenceCode !== GALAXY_CONFIDENCE_PROJECTED
  ) {
    throw new Error(`Invalid GTIL confidenceCode: ${meta.confidenceCode}`);
  }
  if (!isStructureSymbolType(meta.reticleType)) {
    throw new Error(`Invalid GTIL reticleType: ${String(meta.reticleType)}`);
  }
  if (!Number.isFinite(meta.characteristicRadiusPc) || meta.characteristicRadiusPc < 0) {
    throw new Error(`Invalid GTIL characteristicRadiusPc: ${meta.characteristicRadiusPc}`);
  }
  assertAllFinite(meta.center, 'center');
}

export function clampSemiAxes(
  axes: readonly [number, number, number],
): readonly [number, number, number] {
  assertAllFinite(axes, 'semiAxes');
  const m = GALAXY_TILE_MIN_SEMI_AXIS_PC;
  return [Math.max(axes[0], m), Math.max(axes[1], m), Math.max(axes[2], m)];
}

export function normalizeQuaternion(
  q: readonly [number, number, number, number],
): readonly [number, number, number, number] {
  assertAllFinite(q, 'quaternion');
  const norm = Math.hypot(q[0], q[1], q[2], q[3]);
  return norm <= 1e-8 ? [0, 0, 0, 1] : [q[0] / norm, q[1] / norm, q[2] / norm, q[3] / norm];
}

export function packEntityFlags(meta: GalaxyTileEntityMetadata): number {
  let packed = structureReticleTypeToCode(meta.reticleType) & GTIL_RETICLE_TYPE_MASK;
  if (meta.isLandmark) packed |= GTIL_ENTITY_FLAG_LANDMARK;
  if (meta.isRenderEligible) packed |= GTIL_ENTITY_FLAG_RENDER_ELIGIBLE;
  return packed;
}

export function unpackEntityFlags(packed: number): {
  readonly reticleType: StructureSymbolType;
  readonly isLandmark: boolean;
  readonly isRenderEligible: boolean;
} {
  if ((packed & ~GTIL_KNOWN_ENTITY_FLAGS_MASK) !== 0) {
    throw new Error(`Invalid GTIL entity flags: reserved bits set (0x${packed.toString(16)})`);
  }
  return {
    reticleType: codeToStructureReticleType(packed & GTIL_RETICLE_TYPE_MASK),
    isLandmark: (packed & GTIL_ENTITY_FLAG_LANDMARK) !== 0,
    isRenderEligible: (packed & GTIL_ENTITY_FLAG_RENDER_ELIGIBLE) !== 0,
  };
}

export function writeEntityHeader(
  view: DataView,
  offset: number,
  idIdx: number,
  nameIdx: number,
  meta: GalaxyTileEntityMetadata,
): void {
  view.setUint32(offset, idIdx, true);
  view.setUint32(offset + 4, nameIdx, true);
  view.setUint8(offset + 8, meta.kindCode);
  view.setUint8(offset + 9, meta.confidenceCode);
  view.setUint16(offset + 10, packEntityFlags(meta), true);
  view.setFloat32(offset + 12, meta.characteristicRadiusPc, true);
  meta.center.forEach((v, i) => view.setFloat32(offset + 16 + i * 4, v, true));
}

export function readEntityHeader(
  view: DataView,
  offset: number,
  strings: readonly string[],
): GalaxyTileEntityMetadata {
  const entityId = strings[view.getUint32(offset, true)];
  const name = strings[view.getUint32(offset + 4, true)];
  if (entityId === undefined || name === undefined) throw new Error('Invalid GTIL string index');
  const flags = unpackEntityFlags(view.getUint16(offset + 10, true));
  const meta: GalaxyTileEntityMetadata = {
    entityId,
    name,
    kindCode: view.getUint8(offset + 8),
    confidenceCode: view.getUint8(offset + 9),
    reticleType: flags.reticleType,
    isLandmark: flags.isLandmark,
    isRenderEligible: flags.isRenderEligible,
    characteristicRadiusPc: view.getFloat32(offset + 12, true),
    center: [
      view.getFloat32(offset + 16, true),
      view.getFloat32(offset + 20, true),
      view.getFloat32(offset + 24, true),
    ],
  };
  assertValidMetadata(meta);
  return meta;
}

export function internString(value: string, map: Map<string, number>, list: Uint8Array[]): number {
  const existing = map.get(value);
  if (existing !== undefined) return existing;
  const index = list.length;
  map.set(value, index);
  list.push(TEXT_ENCODER.encode(value));
  return index;
}

export function validateMeshBlock(mesh: GalaxyTileMeshBlock<Uint16Array | Uint32Array>): number {
  assertValidMetadata(mesh);
  if (
    mesh.positions.length % 3 !== 0 ||
    mesh.normals.length !== mesh.positions.length ||
    mesh.indices.length % 3 !== 0
  ) {
    throw new Error('Invalid GTIL mesh buffer lengths');
  }
  const vertexCount = mesh.positions.length / 3;
  if (vertexCount > GALAXY_TILE_MAX_VERTICES) {
    throw new Error(`Invalid GTIL mesh vertex count ${vertexCount} > ${GALAXY_TILE_MAX_VERTICES}`);
  }
  assertAllFinite(mesh.positions, 'positions');
  assertAllFinite(mesh.normals, 'normals');
  for (let i = 0; i < mesh.indices.length; i++) {
    const index = mesh.indices[i];
    if (index === undefined || !Number.isInteger(index) || index < 0 || index >= vertexCount) {
      throw new Error(`Invalid GTIL mesh index ${String(index)} for vertexCount ${vertexCount}`);
    }
  }
  return vertexCount;
}

export function writeMeshBlock(
  view: DataView,
  startOffset: number,
  mesh: GalaxyTileMeshBlock<Uint16Array | Uint32Array>,
  meta: { readonly idIdx: number; readonly nameIdx: number; readonly vertexCount: number },
): number {
  let offset = startOffset;
  writeEntityHeader(view, offset, meta.idIdx, meta.nameIdx, mesh);
  view.setUint32(offset + 28, meta.vertexCount, true);
  view.setUint32(offset + 32, mesh.indices.length, true);
  offset += MESH_HEADER_BYTES;
  for (let i = 0; i < mesh.positions.length; i++) {
    view.setFloat32(offset, mesh.positions[i] ?? 0, true);
    offset += 4;
  }
  for (let i = 0; i < mesh.normals.length; i++) {
    view.setFloat32(offset, mesh.normals[i] ?? 0, true);
    offset += 4;
  }
  for (let i = 0; i < mesh.indices.length; i++) {
    view.setUint16(offset, mesh.indices[i] ?? 0, true);
    offset += 2;
  }
  return startOffset + MESH_HEADER_BYTES + mesh.positions.length * 8 + align4(mesh.indices.length * 2);
}
