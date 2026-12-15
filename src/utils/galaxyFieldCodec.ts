import type {
  DecodedGalaxyField,
  GalaxyFieldHeader,
  GalaxyFieldSample,
  GalaxyMidplaneSlice,
} from '../types/galaxyField';

export const GALAXY_FIELD_MAGIC = 0x47414c58; // 'GALX'
export const GALAXY_FIELD_VERSION = 1;
export const GALAXY_FIELD_CHANNELS = 4;
export const GALAXY_FIELD_HEADER_BYTES = 56;

const MAX_UINT16 = 0xffff;

function assertUint16Range(value: number, label: string, min = 0): void {
  if (!Number.isInteger(value) || value < min || value > MAX_UINT16) {
    throw new RangeError(
      `Invalid galaxy field ${label}: expected integer in [${min}, ${MAX_UINT16}], got ${String(value)}`,
    );
  }
}

function validateHeader(header: GalaxyFieldHeader): number {
  if (header.magic !== GALAXY_FIELD_MAGIC) {
    throw new Error(
      `Invalid galaxy field magic: expected 0x${GALAXY_FIELD_MAGIC.toString(16)}, got 0x${(header.magic >>> 0).toString(16)}`,
    );
  }
  if (header.version !== GALAXY_FIELD_VERSION) {
    throw new Error(
      `Unsupported galaxy field version: expected ${GALAXY_FIELD_VERSION}, got ${String(header.version)}`,
    );
  }
  if (header.channels !== GALAXY_FIELD_CHANNELS) {
    throw new Error(
      `Unsupported galaxy field channel count: expected ${GALAXY_FIELD_CHANNELS}, got ${String(header.channels)}`,
    );
  }

  assertUint16Range(header.nx, 'nx', 1);
  assertUint16Range(header.ny, 'ny', 1);
  assertUint16Range(header.nz, 'nz', 1);
  assertUint16Range(header.flags, 'flags', 0);

  for (let axis = 0; axis < 3; axis++) {
    const minVal = header.boundsMin[axis] ?? Number.NaN;
    const maxVal = header.boundsMax[axis] ?? Number.NaN;
    const fMin = Math.fround(minVal);
    const fMax = Math.fround(maxVal);
    if (!Number.isFinite(fMin) || !Number.isFinite(fMax) || fMin >= fMax) {
      throw new RangeError(
        `Invalid galaxy field bounds on axis ${axis}: expected finite Float32 boundsMin < boundsMax, got [${String(minVal)}, ${String(maxVal)}]`,
      );
    }
  }

  for (let ch = 0; ch < GALAXY_FIELD_CHANNELS; ch++) {
    const scale = header.channelScales[ch] ?? Number.NaN;
    const fScale = Math.fround(scale);
    if (!Number.isFinite(fScale) || fScale <= 0) {
      throw new RangeError(
        `Invalid galaxy field channelScales[${ch}]: expected finite positive Float32 number, got ${String(scale)}`,
      );
    }
  }

  return header.nx * header.ny * header.nz * GALAXY_FIELD_CHANNELS;
}

/**
 * Encodes a DecodedGalaxyField into the 56-byte little-endian GALX binary format
 * followed by Z-major Uint8 voxel bytes.
 */
export function encodeGalaxyField(field: DecodedGalaxyField): ArrayBuffer {
  const { header, data } = field;
  const expectedPayloadBytes = validateHeader(header);

  if (data.byteLength !== expectedPayloadBytes) {
    throw new RangeError(
      `Invalid galaxy field payload length: expected ${expectedPayloadBytes} bytes, got ${data.byteLength}`,
    );
  }

  const buffer = new ArrayBuffer(GALAXY_FIELD_HEADER_BYTES + expectedPayloadBytes);
  const view = new DataView(buffer);

  view.setUint32(0, header.magic, true);
  view.setUint16(4, header.version, true);
  view.setUint16(6, header.channels, true);
  view.setUint16(8, header.nx, true);
  view.setUint16(10, header.ny, true);
  view.setUint16(12, header.nz, true);
  view.setUint16(14, header.flags, true);

  for (let axis = 0; axis < 3; axis++) {
    view.setFloat32(16 + axis * 4, header.boundsMin[axis] ?? 0, true);
    view.setFloat32(28 + axis * 4, header.boundsMax[axis] ?? 0, true);
  }
  for (let ch = 0; ch < GALAXY_FIELD_CHANNELS; ch++) {
    view.setFloat32(40 + ch * 4, header.channelScales[ch] ?? 0, true);
  }

  new Uint8Array(buffer, GALAXY_FIELD_HEADER_BYTES).set(data);
  return buffer;
}

/**
 * Decodes a GALX binary buffer (ArrayBuffer or Uint8Array view) into its header and owned voxel data.
 */
export function decodeGalaxyField(input: ArrayBuffer | Uint8Array): DecodedGalaxyField {
  const bytes = input instanceof Uint8Array ? input : new Uint8Array(input);

  if (bytes.byteLength < GALAXY_FIELD_HEADER_BYTES) {
    throw new RangeError(
      `Invalid galaxy field buffer: expected at least ${GALAXY_FIELD_HEADER_BYTES} bytes, got ${bytes.byteLength}`,
    );
  }

  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const header: GalaxyFieldHeader = {
    magic: view.getUint32(0, true),
    version: view.getUint16(4, true),
    channels: view.getUint16(6, true),
    nx: view.getUint16(8, true),
    ny: view.getUint16(10, true),
    nz: view.getUint16(12, true),
    flags: view.getUint16(14, true),
    boundsMin: [view.getFloat32(16, true), view.getFloat32(20, true), view.getFloat32(24, true)],
    boundsMax: [view.getFloat32(28, true), view.getFloat32(32, true), view.getFloat32(36, true)],
    channelScales: [
      view.getFloat32(40, true),
      view.getFloat32(44, true),
      view.getFloat32(48, true),
      view.getFloat32(52, true),
    ],
  };

  const expectedTotalBytes = GALAXY_FIELD_HEADER_BYTES + validateHeader(header);
  if (bytes.byteLength !== expectedTotalBytes) {
    throw new RangeError(
      `Invalid galaxy field buffer length: expected ${expectedTotalBytes} bytes, got ${bytes.byteLength}`,
    );
  }

  return { header, data: bytes.slice(GALAXY_FIELD_HEADER_BYTES) };
}

/**
 * Extracts a Z-interpolated 2D midplane slice scaled into physical amplitudes.
 */
export function extractMidplaneSlice(field: DecodedGalaxyField, zKpc = 0): GalaxyMidplaneSlice {
  if (!Number.isFinite(zKpc)) {
    throw new RangeError(`Invalid zKpc for midplane slice: expected finite number, got ${String(zKpc)}`);
  }

  const { header, data } = field;
  const expectedBytes = validateHeader(header);
  if (data.byteLength !== expectedBytes) {
    throw new RangeError(
      `Invalid galaxy field payload length: expected ${expectedBytes} bytes, got ${data.byteLength}`,
    );
  }

  const { nx, ny, nz, boundsMin, boundsMax, channelScales } = header;
  const zMin = boundsMin[2];
  const zMax = boundsMax[2];

  let z0 = 0;
  let z1 = 0;
  let tz = 0;
  if (nz > 1) {
    const rawFz = ((zKpc - zMin) / (zMax - zMin)) * (nz - 1);
    const fz = rawFz < 0 ? 0 : rawFz > nz - 1 ? nz - 1 : rawFz;
    z0 = Math.floor(fz);
    z1 = z0 + 1 < nz ? z0 + 1 : nz - 1;
    tz = fz - z0;
  }

  const oz = 1 - tz;
  const planeValues = nx * ny * GALAXY_FIELD_CHANNELS;
  const slice = new Float32Array(planeValues);
  const offset0 = z0 * planeValues;
  const offset1 = z1 * planeValues;

  const s0 = channelScales[0] / 255;
  const s1 = channelScales[1] / 255;
  const s2 = channelScales[2] / 255;
  const s3 = channelScales[3] / 255;

  for (let i = 0; i < planeValues; i += GALAXY_FIELD_CHANNELS) {
    const i0 = offset0 + i;
    const i1 = offset1 + i;
    slice[i] = ((data[i0] ?? 0) * oz + (data[i1] ?? 0) * tz) * s0;
    slice[i + 1] = ((data[i0 + 1] ?? 0) * oz + (data[i1 + 1] ?? 0) * tz) * s1;
    slice[i + 2] = ((data[i0 + 2] ?? 0) * oz + (data[i1 + 2] ?? 0) * tz) * s2;
    slice[i + 3] = ((data[i0 + 3] ?? 0) * oz + (data[i1 + 3] ?? 0) * tz) * s3;
  }

  return {
    nx,
    ny,
    zKpc,
    boundsMin: [boundsMin[0], boundsMin[1]],
    boundsMax: [boundsMax[0], boundsMax[1]],
    data: slice,
  };
}

function interpolateChannel(
  data: Uint8Array,
  c: number,
  b000: number, b100: number, b010: number, b110: number,
  b001: number, b101: number, b011: number, b111: number,
  w000: number, w100: number, w010: number, w110: number,
  w001: number, w101: number, w011: number, w111: number,
  scaleOver255: number,
): number {
  return (
    ((data[b000 + c] ?? 0) * w000 +
      (data[b100 + c] ?? 0) * w100 +
      (data[b010 + c] ?? 0) * w010 +
      (data[b110 + c] ?? 0) * w110 +
      (data[b001 + c] ?? 0) * w001 +
      (data[b101 + c] ?? 0) * w101 +
      (data[b011 + c] ?? 0) * w011 +
      (data[b111 + c] ?? 0) * w111) *
    scaleOver255
  );
}

/**
 * Samples the 3D galaxy field at (xKpc, yKpc, zKpc) via trilinear interpolation,
 * writing physical amplitudes directly into `out` with zero heap allocations.
 */
export function sampleGalaxyFieldTrilinear(
  field: DecodedGalaxyField,
  xKpc: number,
  yKpc: number,
  zKpc: number,
  out: GalaxyFieldSample,
): GalaxyFieldSample {
  const { header, data } = field;
  const { nx, ny, nz, boundsMin, boundsMax, channelScales } = header;
  const xMin = boundsMin[0];
  const yMin = boundsMin[1];
  const zMin = boundsMin[2];
  const xMax = boundsMax[0];
  const yMax = boundsMax[1];
  const zMax = boundsMax[2];

  if (
    !Number.isFinite(xKpc) || !Number.isFinite(yKpc) || !Number.isFinite(zKpc) ||
    !Number.isFinite(nx) || !Number.isFinite(ny) || !Number.isFinite(nz) ||
    nx < 1 || ny < 1 || nz < 1 ||
    !Number.isFinite(xMin) || !Number.isFinite(xMax) ||
    !Number.isFinite(yMin) || !Number.isFinite(yMax) ||
    !Number.isFinite(zMin) || !Number.isFinite(zMax) ||
    xMax <= xMin || yMax <= yMin || zMax <= zMin ||
    data.byteLength < nx * ny * nz * GALAXY_FIELD_CHANNELS ||
    xKpc < xMin || xKpc > xMax || yKpc < yMin || yKpc > yMax || zKpc < zMin || zKpc > zMax
  ) {
    out.armDisc = 0;
    out.barDensity = 0;
    out.gasDensity = 0;
    out.bubbleVoid = 0;
    return out;
  }

  let x0 = 0;
  let x1 = 0;
  let tx = 0;
  if (nx > 1) {
    const rawFx = ((xKpc - xMin) / (xMax - xMin)) * (nx - 1);
    const fx = rawFx < 0 ? 0 : rawFx > nx - 1 ? nx - 1 : rawFx;
    x0 = Math.floor(fx);
    x1 = x0 + 1 < nx ? x0 + 1 : nx - 1;
    tx = fx - x0;
  }

  let y0 = 0;
  let y1 = 0;
  let ty = 0;
  if (ny > 1) {
    const rawFy = ((yKpc - yMin) / (yMax - yMin)) * (ny - 1);
    const fy = rawFy < 0 ? 0 : rawFy > ny - 1 ? ny - 1 : rawFy;
    y0 = Math.floor(fy);
    y1 = y0 + 1 < ny ? y0 + 1 : ny - 1;
    ty = fy - y0;
  }

  let z0 = 0;
  let z1 = 0;
  let tz = 0;
  if (nz > 1) {
    const rawFz = ((zKpc - zMin) / (zMax - zMin)) * (nz - 1);
    const fz = rawFz < 0 ? 0 : rawFz > nz - 1 ? nz - 1 : rawFz;
    z0 = Math.floor(fz);
    z1 = z0 + 1 < nz ? z0 + 1 : nz - 1;
    tz = fz - z0;
  }

  const ox = 1 - tx;
  const oy = 1 - ty;
  const oz = 1 - tz;
  const w000 = ox * oy * oz;
  const w100 = tx * oy * oz;
  const w010 = ox * ty * oz;
  const w110 = tx * ty * oz;
  const w001 = ox * oy * tz;
  const w101 = tx * oy * tz;
  const w011 = ox * ty * tz;
  const w111 = tx * ty * tz;

  const row00 = (z0 * ny + y0) * nx;
  const row10 = (z0 * ny + y1) * nx;
  const row01 = (z1 * ny + y0) * nx;
  const row11 = (z1 * ny + y1) * nx;

  const b000 = (row00 + x0) * GALAXY_FIELD_CHANNELS;
  const b100 = (row00 + x1) * GALAXY_FIELD_CHANNELS;
  const b010 = (row10 + x0) * GALAXY_FIELD_CHANNELS;
  const b110 = (row10 + x1) * GALAXY_FIELD_CHANNELS;
  const b001 = (row01 + x0) * GALAXY_FIELD_CHANNELS;
  const b101 = (row01 + x1) * GALAXY_FIELD_CHANNELS;
  const b011 = (row11 + x0) * GALAXY_FIELD_CHANNELS;
  const b111 = (row11 + x1) * GALAXY_FIELD_CHANNELS;

  out.armDisc = interpolateChannel(data, 0, b000, b100, b010, b110, b001, b101, b011, b111, w000, w100, w010, w110, w001, w101, w011, w111, channelScales[0] / 255);
  out.barDensity = interpolateChannel(data, 1, b000, b100, b010, b110, b001, b101, b011, b111, w000, w100, w010, w110, w001, w101, w011, w111, channelScales[1] / 255);
  out.gasDensity = interpolateChannel(data, 2, b000, b100, b010, b110, b001, b101, b011, b111, w000, w100, w010, w110, w001, w101, w011, w111, channelScales[2] / 255);
  out.bubbleVoid = interpolateChannel(data, 3, b000, b100, b010, b110, b001, b101, b011, b111, w000, w100, w010, w110, w001, w101, w011, w111, channelScales[3] / 255);

  return out;
}
