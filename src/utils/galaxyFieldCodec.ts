export const GALAXY_FIELD_MAGIC = 'GALX';
export const GALAXY_FIELD_VERSION = 2;
export const GALAXY_FIELD_CHANNELS = 4;
export const GALAXY_FIELD_HEADER_BYTES = 48;

export const GALAXY_CONFIDENCE_EMPTY = 0;
export const GALAXY_CONFIDENCE_PROJECTED = 85;
export const GALAXY_CONFIDENCE_CANDIDATE = 170;
export const GALAXY_CONFIDENCE_CONFIRMED = 255;

export const GALAXY_FIELD_FLAG_SYMMETRIC_MIDPLANE = 1 << 0;
export const GALAXY_FIELD_FLAG_EMPIRICAL_INNER = 1 << 1;

export const GALAXY_SOURCE_BIT_EDENHOFER_1KPC = 1 << 0;
export const GALAXY_SOURCE_BIT_EDENHOFER_2KPC = 1 << 1;
export const GALAXY_SOURCE_BIT_VERGELY_LALLEMENT = 1 << 2;
export const GALAXY_SOURCE_BIT_ONEILL_LOCAL_BUBBLE = 1 << 3;
export const GALAXY_SOURCE_BIT_CAHLON_3D_CLOUDS = 1 << 4;
export const GALAXY_SOURCE_BIT_KONIETZKA_RADCLIFFE = 1 << 5;
export const GALAXY_SOURCE_BIT_ZUCKER_HANDBOOK = 1 << 6;
export const GALAXY_SOURCE_BIT_REDFIELD_CLIC = 1 << 7;
export const GALAXY_SOURCE_BIT_GAIA_DR3_STAR_GRID = 1 << 8;
export const GALAXY_SOURCE_BIT_REID_2019_MASERS = 1 << 9;
export const GALAXY_SOURCE_BIT_MIVILLE_2017_CO = 1 << 10;
export const GALAXY_SOURCE_BIT_ANDERSON_2014_HII = 1 << 11;
export const GALAXY_SOURCE_BIT_CHEN_2020_CLOUDS = 1 << 12;
export const ALL_EMPIRICAL_GALAXY_SOURCES_MASK = (1 << 13) - 1;

/** Axis-aligned 3D spatial bounds in kiloparsecs (Heliocentric Galactic J2000). */
export interface GalaxyFieldBoundsKpc {
  readonly xMin: number;
  readonly xMax: number;
  readonly yMin: number;
  readonly yMax: number;
  readonly zMin: number;
  readonly zMax: number;
}

/** Voxel dimensions along each Galactic Cartesian axis. */
export interface GalaxyFieldDims {
  readonly nx: number;
  readonly ny: number;
  readonly nz: number;
}

/** Input payload for encoding a GALX v2 3D volumetric field binary. */
export interface GalaxyFieldEncodeInput {
  readonly flags: number;
  readonly dims: GalaxyFieldDims;
  readonly boundsKpc: GalaxyFieldBoundsKpc;
  readonly sourceDigestBitmask: number;
  readonly voxels: Uint8Array;
}

/** Decoded GALX v2 3D volumetric field payload with verified header metadata. */
export interface GalaxyFieldPayload extends GalaxyFieldEncodeInput {
  readonly version: number;
  readonly channels: number;
  readonly payloadCrc32: number;
}

/** Extracted Z=0 midplane RGBA8 image slice for outer contour rendering. */
export interface GalaxyMidplaneSlice {
  readonly width: number;
  readonly height: number;
  readonly rgba: Uint8Array;
}

const CRC32_TABLE = buildCrc32Table();

function buildCrc32Table(): Uint32Array {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let crc = i;
    for (let bit = 0; bit < 8; bit++) {
      crc = (crc & 1) !== 0 ? 0xedb88320 ^ (crc >>> 1) : crc >>> 1;
    }
    table[i] = crc >>> 0;
  }
  return table;
}

function toByteView(buffer: ArrayBufferLike | Uint8Array): Uint8Array {
  return ArrayBuffer.isView(buffer)
    ? new Uint8Array(buffer.buffer, buffer.byteOffset, buffer.byteLength)
    : new Uint8Array(buffer);
}

function assertPositiveUint16(value: number, label: string): void {
  if (!Number.isInteger(value) || value < 1 || value > 0xffff) {
    throw new Error(`Invalid GALX ${label}: expected integer in 1..65535, got ${value}`);
  }
}

function assertBounds(bounds: GalaxyFieldBoundsKpc, checkFloat32Collapse: boolean): void {
  const axes: readonly (readonly [string, number, number])[] = [
    ['x', bounds.xMin, bounds.xMax],
    ['y', bounds.yMin, bounds.yMax],
    ['z', bounds.zMin, bounds.zMax],
  ];
  for (const [axis, minVal, maxVal] of axes) {
    if (!Number.isFinite(minVal) || !Number.isFinite(maxVal) || minVal >= maxVal) {
      throw new Error(`Invalid GALX ${axis} bounds: [${minVal}, ${maxVal}]`);
    }
    if (checkFloat32Collapse && Math.fround(minVal) >= Math.fround(maxVal)) {
      throw new Error(`Invalid GALX ${axis} bounds: float32 collapse [${minVal}, ${maxVal}]`);
    }
  }
}

/** Computes an unsigned IEEE 802.3 CRC32 checksum (polynomial 0xEDB88320) over bytes. */
export function computeCrc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (const byte of bytes) {
    crc = (CRC32_TABLE[(crc ^ byte) & 0xff] ?? 0) ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

/** Encodes RGBA8 voxel data and metadata into the 48-byte little-endian GALX v2 binary format. */
export function encodeGalaxyField(input: GalaxyFieldEncodeInput): Uint8Array {
  const { flags, dims, boundsKpc, sourceDigestBitmask, voxels } = input;
  if (!Number.isInteger(flags) || flags < 0 || flags > 0xff) {
    throw new Error(`Invalid GALX flags: expected integer in 0..255, got ${flags}`);
  }
  assertPositiveUint16(dims.nx, 'dims.nx');
  assertPositiveUint16(dims.ny, 'dims.ny');
  assertPositiveUint16(dims.nz, 'dims.nz');
  assertBounds(boundsKpc, true);

  const expectedVoxelBytes = dims.nx * dims.ny * dims.nz * GALAXY_FIELD_CHANNELS;
  if (voxels.byteLength !== expectedVoxelBytes) {
    throw new Error(`Invalid GALX voxel byte length: expected ${expectedVoxelBytes}, got ${voxels.byteLength}`);
  }

  const out = new Uint8Array(GALAXY_FIELD_HEADER_BYTES + expectedVoxelBytes);
  const view = new DataView(out.buffer, out.byteOffset, out.byteLength);
  for (let i = 0; i < 4; i++) view.setUint8(i, GALAXY_FIELD_MAGIC.charCodeAt(i));
  view.setUint16(4, GALAXY_FIELD_VERSION, true);
  view.setUint8(6, GALAXY_FIELD_CHANNELS);
  view.setUint8(7, flags);
  view.setUint16(8, dims.nx, true);
  view.setUint16(10, dims.ny, true);
  view.setUint16(12, dims.nz, true);
  view.setUint16(14, 0, true);
  const boundsList = [
    boundsKpc.xMin,
    boundsKpc.xMax,
    boundsKpc.yMin,
    boundsKpc.yMax,
    boundsKpc.zMin,
    boundsKpc.zMax,
  ];
  boundsList.forEach((val, idx) => view.setFloat32(16 + idx * 4, val, true));
  view.setUint32(40, computeCrc32(voxels), true);
  view.setUint32(44, sourceDigestBitmask >>> 0, true);
  out.set(voxels, GALAXY_FIELD_HEADER_BYTES);
  return out;
}

/** Decodes and integrity-checks a GALX v2 binary buffer (magic, version, bounds, length, CRC32). */
export function decodeGalaxyField(buffer: ArrayBufferLike | Uint8Array): GalaxyFieldPayload {
  const bytes = toByteView(buffer);
  if (bytes.byteLength < GALAXY_FIELD_HEADER_BYTES) {
    throw new Error(`Invalid GALX buffer: expected >= ${GALAXY_FIELD_HEADER_BYTES} bytes, got ${bytes.byteLength}`);
  }

  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const magic = String.fromCharCode(view.getUint8(0), view.getUint8(1), view.getUint8(2), view.getUint8(3));
  if (magic !== GALAXY_FIELD_MAGIC) {
    throw new Error(`Invalid GALX magic: expected "${GALAXY_FIELD_MAGIC}", got "${magic}"`);
  }
  const version = view.getUint16(4, true);
  if (version !== GALAXY_FIELD_VERSION) {
    throw new Error(`Unsupported GALX version: expected ${GALAXY_FIELD_VERSION}, got ${version}`);
  }
  const channels = view.getUint8(6);
  if (channels !== GALAXY_FIELD_CHANNELS) {
    throw new Error(`Unsupported GALX channels: expected ${GALAXY_FIELD_CHANNELS}, got ${channels}`);
  }

  const flags = view.getUint8(7);
  const nx = view.getUint16(8, true);
  const ny = view.getUint16(10, true);
  const nz = view.getUint16(12, true);
  assertPositiveUint16(nx, 'dims.nx');
  assertPositiveUint16(ny, 'dims.ny');
  assertPositiveUint16(nz, 'dims.nz');

  const boundsKpc: GalaxyFieldBoundsKpc = {
    xMin: view.getFloat32(16, true),
    xMax: view.getFloat32(20, true),
    yMin: view.getFloat32(24, true),
    yMax: view.getFloat32(28, true),
    zMin: view.getFloat32(32, true),
    zMax: view.getFloat32(36, true),
  };
  assertBounds(boundsKpc, false);

  const expectedByteLength = GALAXY_FIELD_HEADER_BYTES + nx * ny * nz * channels;
  if (bytes.byteLength !== expectedByteLength) {
    throw new Error(`Invalid GALX byte length: expected ${expectedByteLength} bytes, got ${bytes.byteLength}`);
  }

  const payloadCrc32 = view.getUint32(40, true);
  const sourceDigestBitmask = view.getUint32(44, true);
  const voxels = bytes.subarray(GALAXY_FIELD_HEADER_BYTES);
  const actualCrc32 = computeCrc32(voxels);
  if (actualCrc32 !== payloadCrc32) {
    throw new Error(`GALX payload CRC32 mismatch: expected 0x${payloadCrc32.toString(16)}, got 0x${actualCrc32.toString(16)}`);
  }

  return { version, channels, flags, dims: { nx, ny, nz }, boundsKpc, sourceDigestBitmask, payloadCrc32, voxels };
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function toGridCoord(unitCoord: number, dim: number): number {
  return dim > 1 ? Math.min(Math.max(unitCoord * (dim - 1), 0), dim - 1) : 0;
}

function sampleTrilinearChannel255(
  field: GalaxyFieldPayload,
  fx: number,
  fy: number,
  fz: number,
  channel: number,
): number {
  const { dims, voxels } = field;
  const x0 = Math.floor(fx);
  const x1 = Math.min(x0 + 1, dims.nx - 1);
  const tx = fx - x0;
  const y0 = Math.floor(fy);
  const y1 = Math.min(y0 + 1, dims.ny - 1);
  const ty = fy - y0;
  const z0 = Math.floor(fz);
  const z1 = Math.min(z0 + 1, dims.nz - 1);
  const tz = fz - z0;

  const at = (ix: number, iy: number, iz: number): number =>
    voxels[(ix + dims.nx * (iy + dims.ny * iz)) * 4 + channel] ?? 0;

  const c00 = lerp(at(x0, y0, z0), at(x1, y0, z0), tx);
  const c10 = lerp(at(x0, y1, z0), at(x1, y1, z0), tx);
  const c01 = lerp(at(x0, y0, z1), at(x1, y0, z1), tx);
  const c11 = lerp(at(x0, y1, z1), at(x1, y1, z1), tx);
  return lerp(lerp(c00, c10, ty), lerp(c01, c11, ty), tz);
}

/**
 * Samples normalised [0..1] RGBA values trilinearly at Galactic (xKpc, yKpc, zKpc).
 * Returns [0, 0, 0, 0] outside bounds and performs zero heap allocations when outRgba is provided.
 */
export function sampleGalaxyFieldTrilinear(
  field: GalaxyFieldPayload,
  xKpc: number,
  yKpc: number,
  zKpc: number,
  outRgba?: Float32Array,
): Float32Array {
  if (outRgba !== undefined && outRgba.length < 4) {
    throw new RangeError(`outRgba must have length >= 4, got ${outRgba.length}`);
  }
  const target = outRgba ?? new Float32Array(4);
  const { boundsKpc, dims } = field;

  if (
    !Number.isFinite(xKpc) || !Number.isFinite(yKpc) || !Number.isFinite(zKpc) ||
    xKpc < boundsKpc.xMin || xKpc > boundsKpc.xMax ||
    yKpc < boundsKpc.yMin || yKpc > boundsKpc.yMax ||
    zKpc < boundsKpc.zMin || zKpc > boundsKpc.zMax
  ) {
    target.fill(0, 0, 4);
    return target;
  }

  const fx = toGridCoord((xKpc - boundsKpc.xMin) / (boundsKpc.xMax - boundsKpc.xMin), dims.nx);
  const fy = toGridCoord((yKpc - boundsKpc.yMin) / (boundsKpc.yMax - boundsKpc.yMin), dims.ny);
  const fz = toGridCoord((zKpc - boundsKpc.zMin) / (boundsKpc.zMax - boundsKpc.zMin), dims.nz);

  for (let c = 0; c < 4; c++) {
    target[c] = sampleTrilinearChannel255(field, fx, fy, fz, c) / 255;
  }
  return target;
}

/**
 * Extracts a 2D RGBA8 midplane slice at Z = 0 kpc (clamped to [zMin, zMax]) via bilinear X/Y
 * resampling and linear interpolation across adjacent Z planes.
 */
export function extractMidplaneSlice(
  field: GalaxyFieldPayload,
  width: number = field.dims.nx,
  height: number = field.dims.ny,
): GalaxyMidplaneSlice {
  if (!Number.isInteger(width) || width < 1 || !Number.isInteger(height) || height < 1) {
    throw new Error(`Invalid midplane slice dimensions: ${width}x${height}`);
  }

  const { boundsKpc, dims } = field;
  const zClamped = Math.min(Math.max(0, boundsKpc.zMin), boundsKpc.zMax);
  const fz = toGridCoord((zClamped - boundsKpc.zMin) / (boundsKpc.zMax - boundsKpc.zMin), dims.nz);
  const rgba = new Uint8Array(width * height * 4);

  for (let py = 0; py < height; py++) {
    const fy = toGridCoord(height > 1 ? py / (height - 1) : 0.5, dims.ny);
    for (let px = 0; px < width; px++) {
      const fx = toGridCoord(width > 1 ? px / (width - 1) : 0.5, dims.nx);
      const outOffset = (px + width * py) * 4;
      for (let c = 0; c < 4; c++) {
        const value = sampleTrilinearChannel255(field, fx, fy, fz, c);
        rgba[outOffset + c] = Math.min(255, Math.max(0, Math.round(value)));
      }
    }
  }
  return { width, height, rgba };
}
