import {
  GALAXY_CONFIDENCE_CANDIDATE,
  GALAXY_CONFIDENCE_CONFIRMED,
  GALAXY_CONFIDENCE_PROJECTED,
} from '../config/galacticConstants';
import { computeCrc32 } from './galaxyFieldCodec';

export const GALAXY_TILE_MAGIC = 'GTIL';
export const GALAXY_TILE_VERSION = 1;
export const GALAXY_TILE_HEADER_BYTES = 24;
export const GALAXY_TILE_MIN_SEMI_AXIS_KPC = 1e-4;
export const GALAXY_TILE_MAX_VERTICES = 65_535;

/** Canonical string identifiers for volumetric hull and ellipsoid structure categories. */
export type GalaxyHullKind =
  | 'molecular-cloud' | 'hii-region' | 'cavity-bubble' | 'supernova-remnant'
  | 'stellar-cluster' | 'radcliffe-spine' | 'local-ism-cloud';

/** Numeric hull classification codes stored in GTIL binary mesh and ellipsoid records. */
export type GalaxyHullKindCode = 0 | 1 | 2 | 3 | 4 | 5 | 6;

export const GalaxyHullKindCode: {
  readonly MolecularCloud: 0; readonly HiiRegion: 1; readonly CavityBubble: 2;
  readonly SupernovaRemnant: 3; readonly StellarCluster: 4; readonly RadcliffeSpine: 5; readonly LocalIsmCloud: 6;
} = { MolecularCloud: 0, HiiRegion: 1, CavityBubble: 2, SupernovaRemnant: 3, StellarCluster: 4, RadcliffeSpine: 5, LocalIsmCloud: 6 };

const HULL_KINDS: readonly GalaxyHullKind[] = [
  'molecular-cloud', 'hii-region', 'cavity-bubble', 'supernova-remnant', 'stellar-cluster', 'radcliffe-spine', 'local-ism-cloud',
];

const HULL_KIND_TO_CODE: Record<GalaxyHullKind, GalaxyHullKindCode> = {
  'molecular-cloud': 0, 'hii-region': 1, 'cavity-bubble': 2, 'supernova-remnant': 3, 'stellar-cluster': 4, 'radcliffe-spine': 5, 'local-ism-cloud': 6,
};

import type { GalaxyTileLod } from '../types/galaxyShards';
export type { GalaxyTileLod } from '../types/galaxyShards';

/** Shared entity metadata carried by both mesh blocks and ellipsoid records inside a GTIL tile. */
export interface GalaxyTileEntityMetadata {
  readonly entityId: string;
  readonly name: string;
  readonly kindCode: number;
  readonly confidenceCode: number;
  readonly characteristicRadiusPc: number;
  readonly centerKpc: readonly [number, number, number];
}

/** Decoded or encodable Taubin-smoothed triangle mesh block inside a GTIL tile. */
export interface GalaxyTileMeshBlock<TIndices extends Uint16Array | Uint32Array = Uint32Array> extends GalaxyTileEntityMetadata {
  readonly positionsKpc: Float32Array;
  readonly normals: Float32Array;
  readonly indices: TIndices;
}

/** Decoded or encodable 3D-oriented analytical ellipsoid descriptor inside a GTIL tile. */
export interface GalaxyTileEllipsoidRecord extends GalaxyTileEntityMetadata {
  readonly semiAxesKpc: readonly [number, number, number];
  readonly quaternion: readonly [number, number, number, number];
}

/** Input structure required to encode a GTIL v1 binary spatial tile shard. */
export interface GalaxyTileEncodeInput {
  readonly lod: GalaxyTileLod;
  readonly flags?: number;
  readonly sourceDigestBitmask: number;
  readonly meshes: readonly GalaxyTileMeshBlock<Uint16Array | Uint32Array>[];
  readonly ellipsoids: readonly GalaxyTileEllipsoidRecord[];
}

/** Decoded GTIL v1 binary spatial tile payload with integrity-verified geometry and metadata. */
export interface GalaxyTilePayload {
  readonly version: number;
  readonly lod: GalaxyTileLod;
  readonly flags: number;
  readonly sourceDigestBitmask: number;
  readonly payloadCrc32: number;
  readonly meshes: readonly GalaxyTileMeshBlock<Uint16Array>[];
  readonly ellipsoids: readonly GalaxyTileEllipsoidRecord[];
}

const ENTITY_HEADER_BYTES = 28;
const MESH_HEADER_BYTES = 36;
const ELLIPSOID_RECORD_BYTES = 56;
const TEXT_ENCODER = new TextEncoder();
const TEXT_DECODER = new TextDecoder('utf-8', { fatal: true });

const align4 = (n: number): number => Math.ceil(n / 4) * 4;
const isLod = (v: number): v is GalaxyTileLod => v === 0 || v === 1 || v === 2;
const isKindCode = (v: number): v is GalaxyHullKindCode => Number.isInteger(v) && v >= 0 && v <= 6;

function toByteView(buffer: ArrayBufferLike | Uint8Array): Uint8Array {
  return ArrayBuffer.isView(buffer)
    ? new Uint8Array(buffer.buffer, buffer.byteOffset, buffer.byteLength)
    : new Uint8Array(buffer);
}

function assertAllFinite(values: ArrayLike<number>, label: string): void {
  for (let i = 0; i < values.length; i++) {
    if (!Number.isFinite(values[i])) throw new Error(`Invalid GTIL ${label}: non-finite value`);
  }
}

function assertValidMetadata(meta: GalaxyTileEntityMetadata): void {
  if (!isKindCode(meta.kindCode)) throw new Error(`Invalid GTIL kindCode: ${meta.kindCode}`);
  if (
    meta.confidenceCode !== GALAXY_CONFIDENCE_CONFIRMED &&
    meta.confidenceCode !== GALAXY_CONFIDENCE_CANDIDATE &&
    meta.confidenceCode !== GALAXY_CONFIDENCE_PROJECTED
  ) {
    throw new Error(`Invalid GTIL confidenceCode: ${meta.confidenceCode}`);
  }
  if (!Number.isFinite(meta.characteristicRadiusPc) || meta.characteristicRadiusPc < 0) {
    throw new Error(`Invalid GTIL characteristicRadiusPc: ${meta.characteristicRadiusPc}`);
  }
  assertAllFinite(meta.centerKpc, 'centerKpc');
}

function clampSemiAxes(axes: readonly [number, number, number]): readonly [number, number, number] {
  assertAllFinite(axes, 'semiAxesKpc');
  const m = GALAXY_TILE_MIN_SEMI_AXIS_KPC;
  return [Math.max(axes[0], m), Math.max(axes[1], m), Math.max(axes[2], m)];
}

function normalizeQuaternion(q: readonly [number, number, number, number]): readonly [number, number, number, number] {
  assertAllFinite(q, 'quaternion');
  const norm = Math.hypot(q[0], q[1], q[2], q[3]);
  return norm <= 1e-8 ? [0, 0, 0, 1] : [q[0] / norm, q[1] / norm, q[2] / norm, q[3] / norm];
}

function writeEntityHeader(view: DataView, offset: number, idIdx: number, nameIdx: number, meta: GalaxyTileEntityMetadata): void {
  view.setUint32(offset, idIdx, true);
  view.setUint32(offset + 4, nameIdx, true);
  view.setUint8(offset + 8, meta.kindCode);
  view.setUint8(offset + 9, meta.confidenceCode);
  view.setUint16(offset + 10, 0, true);
  view.setFloat32(offset + 12, meta.characteristicRadiusPc, true);
  meta.centerKpc.forEach((v, i) => view.setFloat32(offset + 16 + i * 4, v, true));
}

function readEntityHeader(view: DataView, offset: number, strings: readonly string[]): GalaxyTileEntityMetadata {
  const entityId = strings[view.getUint32(offset, true)];
  const name = strings[view.getUint32(offset + 4, true)];
  if (entityId === undefined || name === undefined) throw new Error('Invalid GTIL string index');
  const meta: GalaxyTileEntityMetadata = {
    entityId, name, kindCode: view.getUint8(offset + 8), confidenceCode: view.getUint8(offset + 9),
    characteristicRadiusPc: view.getFloat32(offset + 12, true),
    centerKpc: [view.getFloat32(offset + 16, true), view.getFloat32(offset + 20, true), view.getFloat32(offset + 24, true)],
  };
  assertValidMetadata(meta);
  return meta;
}

function internString(value: string, map: Map<string, number>, list: Uint8Array[]): number {
  const existing = map.get(value);
  if (existing !== undefined) return existing;
  const index = list.length;
  map.set(value, index);
  list.push(TEXT_ENCODER.encode(value));
  return index;
}

/** Converts a canonical hull kind string into its compact GTIL numeric code. */
export function galaxyHullKindToCode(kind: GalaxyHullKind): GalaxyHullKindCode {
  return HULL_KIND_TO_CODE[kind];
}

/** Converts a GTIL numeric hull kind code back into its canonical string identifier. */
export function codeToGalaxyHullKind(code: number): GalaxyHullKind {
  const kind = HULL_KINDS[code];
  if (!isKindCode(code) || kind === undefined) throw new Error(`Unknown GTIL hull kind code: ${code}`);
  return kind;
}

function validateMeshBlock(mesh: GalaxyTileMeshBlock<Uint16Array | Uint32Array>): number {
  assertValidMetadata(mesh);
  if (mesh.positionsKpc.length % 3 !== 0 || mesh.normals.length !== mesh.positionsKpc.length || mesh.indices.length % 3 !== 0) {
    throw new Error('Invalid GTIL mesh buffer lengths');
  }
  const vertexCount = mesh.positionsKpc.length / 3;
  if (vertexCount > GALAXY_TILE_MAX_VERTICES) throw new Error(`Invalid GTIL mesh vertex count ${vertexCount} > ${GALAXY_TILE_MAX_VERTICES}`);
  assertAllFinite(mesh.positionsKpc, 'positionsKpc');
  assertAllFinite(mesh.normals, 'normals');
  for (let i = 0; i < mesh.indices.length; i++) {
    const index = mesh.indices[i];
    if (index === undefined || !Number.isInteger(index) || index < 0 || index >= vertexCount) {
      throw new Error(`Invalid GTIL mesh index ${String(index)} for vertexCount ${vertexCount}`);
    }
  }
  return vertexCount;
}

function writeMeshBlock(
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
  for (let i = 0; i < mesh.positionsKpc.length; i++) { view.setFloat32(offset, mesh.positionsKpc[i] ?? 0, true); offset += 4; }
  for (let i = 0; i < mesh.normals.length; i++) { view.setFloat32(offset, mesh.normals[i] ?? 0, true); offset += 4; }
  for (let i = 0; i < mesh.indices.length; i++) { view.setUint16(offset, mesh.indices[i] ?? 0, true); offset += 2; }
  return startOffset + MESH_HEADER_BYTES + mesh.positionsKpc.length * 8 + align4(mesh.indices.length * 2);
}

/** Encodes Taubin-smoothed meshes and 3D-oriented ellipsoids into a 4-byte aligned GTIL v1 tile. */
export function encodeGalaxyTile(input: GalaxyTileEncodeInput): Uint8Array {
  const { lod, sourceDigestBitmask, meshes, ellipsoids } = input;
  const flags = input.flags ?? 0;
  if (!isLod(lod)) throw new Error(`Invalid GTIL lod: expected 0 | 1 | 2, got ${lod}`);
  if (!Number.isInteger(flags) || flags < 0 || flags > 0xff) throw new Error(`Invalid GTIL flags: ${flags}`);

  const strMap = new Map<string, number>();
  const strBytes: Uint8Array[] = [];
  let geometryBytes = 0;

  const meshMeta = meshes.map((mesh) => {
    const vertexCount = validateMeshBlock(mesh);
    geometryBytes += MESH_HEADER_BYTES + mesh.positionsKpc.length * 8 + align4(mesh.indices.length * 2);
    return { idIdx: internString(mesh.entityId, strMap, strBytes), nameIdx: internString(mesh.name, strMap, strBytes), vertexCount };
  });

  const ellMeta = ellipsoids.map((ell) => {
    assertValidMetadata(ell);
    return {
      idIdx: internString(ell.entityId, strMap, strBytes), nameIdx: internString(ell.name, strMap, strBytes),
      semiAxes: clampSemiAxes(ell.semiAxesKpc), quaternion: normalizeQuaternion(ell.quaternion),
    };
  });

  const stringSectionBytes = align4(4 + strBytes.length * 4 + strBytes.reduce((s, b) => s + b.byteLength, 0));
  const out = new Uint8Array(GALAXY_TILE_HEADER_BYTES + stringSectionBytes + geometryBytes + ellipsoids.length * ELLIPSOID_RECORD_BYTES);
  const view = new DataView(out.buffer, out.byteOffset, out.byteLength);

  let offset = GALAXY_TILE_HEADER_BYTES;
  view.setUint32(offset, strBytes.length, true);
  offset += 4;
  for (const b of strBytes) { view.setUint32(offset, b.byteLength, true); offset += 4; }
  for (const b of strBytes) { out.set(b, offset); offset += b.byteLength; }
  offset = align4(offset);

  meshes.forEach((mesh, idx) => {
    const meta = meshMeta[idx];
    if (meta) offset = writeMeshBlock(view, offset, mesh, meta);
  });

  ellipsoids.forEach((ell, idx) => {
    const meta = ellMeta[idx];
    if (!meta) return;
    writeEntityHeader(view, offset, meta.idIdx, meta.nameIdx, ell);
    [...meta.semiAxes, ...meta.quaternion].forEach((v, j) => view.setFloat32(offset + ENTITY_HEADER_BYTES + j * 4, v, true));
    offset += ELLIPSOID_RECORD_BYTES;
  });

  for (let i = 0; i < 4; i++) view.setUint8(i, GALAXY_TILE_MAGIC.charCodeAt(i));
  view.setUint16(4, GALAXY_TILE_VERSION, true);
  view.setUint8(6, lod);
  view.setUint8(7, flags);
  view.setUint32(8, meshes.length, true);
  view.setUint32(12, ellipsoids.length, true);
  view.setUint32(16, computeCrc32(out.subarray(GALAXY_TILE_HEADER_BYTES)), true);
  view.setUint32(20, sourceDigestBitmask >>> 0, true);
  return out;
}

/** Decodes and integrity-checks a GTIL v1 binary spatial tile shard. */
export function decodeGalaxyTile(buffer: ArrayBufferLike | Uint8Array): GalaxyTilePayload {
  const bytes = toByteView(buffer);
  if (bytes.byteLength < GALAXY_TILE_HEADER_BYTES + 4) throw new Error(`Invalid GTIL buffer: ${bytes.byteLength} bytes`);

  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const magic = String.fromCharCode(view.getUint8(0), view.getUint8(1), view.getUint8(2), view.getUint8(3));
  if (magic !== GALAXY_TILE_MAGIC) throw new Error(`Invalid GTIL magic: "${magic}"`);
  const version = view.getUint16(4, true);
  if (version !== GALAXY_TILE_VERSION) throw new Error(`Unsupported GTIL version: ${version}`);
  const lod = view.getUint8(6);
  if (!isLod(lod)) throw new Error(`Invalid GTIL lod: ${lod}`);

  const flags = view.getUint8(7);
  const meshCount = view.getUint32(8, true);
  const ellipsoidCount = view.getUint32(12, true);
  const payloadCrc32 = view.getUint32(16, true);
  const sourceDigestBitmask = view.getUint32(20, true);
  const actualCrc32 = computeCrc32(bytes.subarray(GALAXY_TILE_HEADER_BYTES));
  if (actualCrc32 !== payloadCrc32) {
    throw new Error(`GTIL payload CRC32 mismatch: expected 0x${payloadCrc32.toString(16)}, got 0x${actualCrc32.toString(16)}`);
  }

  let offset = GALAXY_TILE_HEADER_BYTES;
  const stringCount = view.getUint32(offset, true);
  offset += 4;
  if (stringCount > (bytes.byteLength - offset) >>> 2) throw new Error(`Invalid GTIL stringCount: ${stringCount}`);

  const stringLengths: number[] = [];
  for (let i = 0; i < stringCount; i++) { stringLengths.push(view.getUint32(offset, true)); offset += 4; }
  const strings: string[] = [];
  for (const byteLen of stringLengths) {
    if (offset + byteLen > bytes.byteLength) throw new Error('Truncated GTIL string table');
    strings.push(TEXT_DECODER.decode(bytes.subarray(offset, offset + byteLen)));
    offset += byteLen;
  }
  offset = align4(offset);
  if (offset > bytes.byteLength || meshCount > Math.floor((bytes.byteLength - offset) / MESH_HEADER_BYTES)) {
    throw new Error('Invalid GTIL payload header bounds');
  }

  const meshes: GalaxyTileMeshBlock<Uint16Array>[] = [];
  for (let i = 0; i < meshCount; i++) {
    if (offset + MESH_HEADER_BYTES > bytes.byteLength) throw new Error(`Truncated GTIL mesh header at ${i}`);
    const meta = readEntityHeader(view, offset, strings);
    const vertexCount = view.getUint32(offset + 28, true);
    const indexCount = view.getUint32(offset + 32, true);
    offset += MESH_HEADER_BYTES;
    if (vertexCount > GALAXY_TILE_MAX_VERTICES) throw new Error(`Invalid GTIL mesh vertex count ${vertexCount} > ${GALAXY_TILE_MAX_VERTICES}`);
    const floatCount = vertexCount * 3;
    const remainingBytes = bytes.byteLength - offset;
    const paddedIndexBytes = align4(indexCount * 2);
    if (indexCount % 3 !== 0 || floatCount * 8 > remainingBytes || paddedIndexBytes > remainingBytes - floatCount * 8) {
      throw new Error(`Invalid or truncated GTIL mesh geometry at ${i}`);
    }
    const positionsKpc = new Float32Array(floatCount);
    const normals = new Float32Array(floatCount);
    for (let j = 0; j < floatCount; j++) {
      const pos = view.getFloat32(offset + j * 4, true);
      const norm = view.getFloat32(offset + floatCount * 4 + j * 4, true);
      if (!Number.isFinite(pos) || !Number.isFinite(norm)) throw new Error(`Invalid GTIL mesh float at ${i}`);
      positionsKpc[j] = pos;
      normals[j] = norm;
    }
    offset += floatCount * 8;
    const indices = new Uint16Array(indexCount);
    for (let j = 0; j < indexCount; j++) {
      const idx = view.getUint16(offset + j * 2, true);
      if (idx >= vertexCount) throw new Error(`Invalid GTIL mesh vertex index ${idx} >= ${vertexCount}`);
      indices[j] = idx;
    }
    offset += paddedIndexBytes;
    meshes.push({ ...meta, positionsKpc, normals, indices });
  }

  if (ellipsoidCount * ELLIPSOID_RECORD_BYTES !== bytes.byteLength - offset) throw new Error('Invalid GTIL payload length for ellipsoid records');
  const ellipsoids: GalaxyTileEllipsoidRecord[] = [];
  for (let i = 0; i < ellipsoidCount; i++) {
    const meta = readEntityHeader(view, offset, strings);
    const f = (byteOff: number): number => view.getFloat32(offset + byteOff, true);
    ellipsoids.push({ ...meta, semiAxesKpc: clampSemiAxes([f(ENTITY_HEADER_BYTES), f(32), f(36)]), quaternion: normalizeQuaternion([f(40), f(44), f(48), f(52)]) });
    offset += ELLIPSOID_RECORD_BYTES;
  }
  return { version, lod, flags, sourceDigestBitmask, payloadCrc32, meshes, ellipsoids };
}
