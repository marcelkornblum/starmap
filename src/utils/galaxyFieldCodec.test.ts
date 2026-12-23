import { describe, expect, it } from 'vitest';
import {
  ALL_EMPIRICAL_GALAXY_SOURCES_MASK,
  GALAXY_CONFIDENCE_CANDIDATE,
  GALAXY_CONFIDENCE_CONFIRMED,
  GALAXY_CONFIDENCE_EMPTY,
  GALAXY_CONFIDENCE_PROJECTED,
  GALAXY_FIELD_CHANNELS,
  GALAXY_FIELD_FLAG_EMPIRICAL_INNER,
  GALAXY_FIELD_FLAG_SYMMETRIC_MIDPLANE,
  GALAXY_FIELD_HEADER_BYTES,
  GALAXY_FIELD_MAGIC,
  GALAXY_FIELD_VERSION,
  GALAXY_SOURCE_BIT_ANDERSON_2014_HII,
  GALAXY_SOURCE_BIT_CAHLON_3D_CLOUDS,
  GALAXY_SOURCE_BIT_CHEN_2020_CLOUDS,
  GALAXY_SOURCE_BIT_EDENHOFER_1KPC,
  GALAXY_SOURCE_BIT_EDENHOFER_2KPC,
  GALAXY_SOURCE_BIT_GAIA_DR3_STAR_GRID,
  GALAXY_SOURCE_BIT_KONIETZKA_RADCLIFFE,
  GALAXY_SOURCE_BIT_MIVILLE_2017_CO,
  GALAXY_SOURCE_BIT_ONEILL_LOCAL_BUBBLE,
  GALAXY_SOURCE_BIT_REDFIELD_CLIC,
  GALAXY_SOURCE_BIT_REID_2019_MASERS,
  GALAXY_SOURCE_BIT_VERGELY_LALLEMENT,
  GALAXY_SOURCE_BIT_ZUCKER_HANDBOOK,
  computeCrc32,
  decodeGalaxyField,
  encodeGalaxyField,
  extractMidplaneSlice,
  sampleGalaxyFieldTrilinear,
  type GalaxyFieldEncodeInput,
} from './galaxyFieldCodec';

function makeVoxelIndex(x: number, y: number, z: number, nx: number, ny: number): number {
  return (x + nx * (y + ny * z)) * 4;
}

describe('galaxyFieldCodec', () => {
  it('exports the expected GALX v2 constants and source bitmask values', () => {
    expect(GALAXY_FIELD_MAGIC).toBe('GALX');
    expect(GALAXY_FIELD_VERSION).toBe(2);
    expect(GALAXY_FIELD_CHANNELS).toBe(4);
    expect(GALAXY_FIELD_HEADER_BYTES).toBe(48);

    expect(GALAXY_CONFIDENCE_EMPTY).toBe(0);
    expect(GALAXY_CONFIDENCE_PROJECTED).toBe(85);
    expect(GALAXY_CONFIDENCE_CANDIDATE).toBe(170);
    expect(GALAXY_CONFIDENCE_CONFIRMED).toBe(255);

    expect(GALAXY_FIELD_FLAG_SYMMETRIC_MIDPLANE).toBe(1);
    expect(GALAXY_FIELD_FLAG_EMPIRICAL_INNER).toBe(2);

    const allBits =
      GALAXY_SOURCE_BIT_EDENHOFER_1KPC |
      GALAXY_SOURCE_BIT_EDENHOFER_2KPC |
      GALAXY_SOURCE_BIT_VERGELY_LALLEMENT |
      GALAXY_SOURCE_BIT_ONEILL_LOCAL_BUBBLE |
      GALAXY_SOURCE_BIT_CAHLON_3D_CLOUDS |
      GALAXY_SOURCE_BIT_KONIETZKA_RADCLIFFE |
      GALAXY_SOURCE_BIT_ZUCKER_HANDBOOK |
      GALAXY_SOURCE_BIT_REDFIELD_CLIC |
      GALAXY_SOURCE_BIT_GAIA_DR3_STAR_GRID |
      GALAXY_SOURCE_BIT_REID_2019_MASERS |
      GALAXY_SOURCE_BIT_MIVILLE_2017_CO |
      GALAXY_SOURCE_BIT_ANDERSON_2014_HII |
      GALAXY_SOURCE_BIT_CHEN_2020_CLOUDS;

    expect(allBits).toBe(0x1fff);
    expect(ALL_EMPIRICAL_GALAXY_SOURCES_MASK).toBe(0x1fff);
  });

  it('computes standard IEEE 802.3 CRC32 checksums', () => {
    expect(computeCrc32(new Uint8Array(0))).toBe(0);
    const checkVector = new TextEncoder().encode('123456789');
    expect(computeCrc32(checkVector)).toBe(0xcbf43926);
  });

  it('encodes the exact 48-byte little-endian header and round-trips via ArrayBuffer and offset Uint8Array', () => {
    const dims = { nx: 3, ny: 2, nz: 2 };
    const voxels = new Uint8Array(dims.nx * dims.ny * dims.nz * 4);
    for (let i = 0; i < voxels.length; i++) {
      voxels[i] = (i * 17) & 0xff;
    }

    const input: GalaxyFieldEncodeInput = {
      flags: GALAXY_FIELD_FLAG_SYMMETRIC_MIDPLANE | GALAXY_FIELD_FLAG_EMPIRICAL_INNER,
      dims,
      boundsKpc: {
        xMin: -10.0,
        xMax: 26.5,
        yMin: -19.0,
        yMax: 19.0,
        zMin: -1.5,
        zMax: 1.5,
      },
      sourceDigestBitmask: ALL_EMPIRICAL_GALAXY_SOURCES_MASK,
      voxels,
    };

    const encoded = encodeGalaxyField(input);
    expect(encoded.byteLength).toBe(48 + voxels.byteLength);

    const view = new DataView(encoded.buffer, encoded.byteOffset, encoded.byteLength);
    expect(String.fromCharCode(...encoded.subarray(0, 4))).toBe('GALX');
    expect(view.getUint16(4, true)).toBe(2);
    expect(view.getUint8(6)).toBe(4);
    expect(view.getUint8(7)).toBe(3);
    expect(view.getUint16(8, true)).toBe(3);
    expect(view.getUint16(10, true)).toBe(2);
    expect(view.getUint16(12, true)).toBe(2);
    expect(view.getUint16(14, true)).toBe(0);
    expect(view.getFloat32(16, true)).toBeCloseTo(-10.0, 6);
    expect(view.getFloat32(20, true)).toBeCloseTo(26.5, 6);
    expect(view.getFloat32(24, true)).toBeCloseTo(-19.0, 6);
    expect(view.getFloat32(28, true)).toBeCloseTo(19.0, 6);
    expect(view.getFloat32(32, true)).toBeCloseTo(-1.5, 6);
    expect(view.getFloat32(36, true)).toBeCloseTo(1.5, 6);
    expect(view.getUint32(40, true)).toBe(computeCrc32(voxels));
    expect(view.getUint32(44, true)).toBe(ALL_EMPIRICAL_GALAXY_SOURCES_MASK);

    const decodedFromBuffer = decodeGalaxyField(encoded.buffer);
    expect(decodedFromBuffer.version).toBe(2);
    expect(decodedFromBuffer.channels).toBe(4);
    expect(decodedFromBuffer.flags).toBe(3);
    expect(decodedFromBuffer.dims).toEqual(dims);
    expect(decodedFromBuffer.boundsKpc).toEqual(input.boundsKpc);
    expect(decodedFromBuffer.sourceDigestBitmask).toBe(ALL_EMPIRICAL_GALAXY_SOURCES_MASK);
    expect(decodedFromBuffer.payloadCrc32).toBe(computeCrc32(voxels));
    expect(Array.from(decodedFromBuffer.voxels)).toEqual(Array.from(voxels));

    const padded = new Uint8Array(encoded.byteLength + 7);
    padded.set(encoded, 5);
    const sliceView = padded.subarray(5, 5 + encoded.byteLength);
    const decodedFromSlice = decodeGalaxyField(sliceView);
    expect(Array.from(decodedFromSlice.voxels)).toEqual(Array.from(voxels));
  });

  it('rejects invalid inputs on encode and corrupt headers or payloads on decode', () => {
    const validInput: GalaxyFieldEncodeInput = {
      flags: 0,
      dims: { nx: 2, ny: 2, nz: 2 },
      boundsKpc: { xMin: -1, xMax: 1, yMin: -1, yMax: 1, zMin: -1, zMax: 1 },
      sourceDigestBitmask: 1,
      voxels: new Uint8Array(2 * 2 * 2 * 4),
    };

    expect(() =>
      encodeGalaxyField({
        ...validInput,
        dims: { nx: 0, ny: 2, nz: 2 },
      }),
    ).toThrow();
    expect(() =>
      encodeGalaxyField({
        ...validInput,
        boundsKpc: { xMin: 2, xMax: 1, yMin: -1, yMax: 1, zMin: -1, zMax: 1 },
      }),
    ).toThrow();
    expect(() =>
      encodeGalaxyField({
        ...validInput,
        boundsKpc: { xMin: Number.NaN, xMax: 1, yMin: -1, yMax: 1, zMin: -1, zMax: 1 },
      }),
    ).toThrow();
    expect(() =>
      encodeGalaxyField({
        ...validInput,
        voxels: new Uint8Array(12),
      }),
    ).toThrow();
    expect(() =>
      encodeGalaxyField({
        ...validInput,
        flags: 256,
      }),
    ).toThrow();

    const encoded = encodeGalaxyField(validInput);

    expect(() => decodeGalaxyField(encoded.subarray(0, 47))).toThrow();

    const badMagic = encoded.slice();
    badMagic[0] = 0x58;
    expect(() => decodeGalaxyField(badMagic)).toThrow(/magic/i);

    const badVersion = encoded.slice();
    new DataView(badVersion.buffer).setUint16(4, 1, true);
    expect(() => decodeGalaxyField(badVersion)).toThrow(/version/i);

    const badChannels = encoded.slice();
    badChannels[6] = 3;
    expect(() => decodeGalaxyField(badChannels)).toThrow(/channel/i);

    const badDims = encoded.slice();
    new DataView(badDims.buffer).setUint16(8, 0, true);
    expect(() => decodeGalaxyField(badDims)).toThrow();

    const badBounds = encoded.slice();
    new DataView(badBounds.buffer).setFloat32(16, 5.0, true);
    expect(() => decodeGalaxyField(badBounds)).toThrow();

    const truncated = encoded.subarray(0, encoded.byteLength - 4);
    expect(() => decodeGalaxyField(truncated)).toThrow();

    const badCrc = encoded.slice();
    badCrc[48] = (badCrc[48] ?? 0) ^ 0x01;
    expect(() => decodeGalaxyField(badCrc)).toThrow(/crc/i);
  });

  it('samples trilinearly in normalized [0..1] RGBA with zero allocations when outRgba is provided', () => {
    const nx = 2;
    const ny = 2;
    const nz = 2;
    const voxels = new Uint8Array(nx * ny * nz * 4);

    voxels.set([255, 0, 0, 255], makeVoxelIndex(0, 0, 0, nx, ny));
    voxels.set([0, 255, 0, 170], makeVoxelIndex(1, 0, 0, nx, ny));
    voxels.set([0, 0, 255, 85], makeVoxelIndex(0, 1, 0, nx, ny));
    voxels.set([255, 255, 0, 255], makeVoxelIndex(1, 1, 0, nx, ny));
    voxels.set([0, 255, 255, 85], makeVoxelIndex(0, 0, 1, nx, ny));
    voxels.set([255, 0, 255, 170], makeVoxelIndex(1, 0, 1, nx, ny));
    voxels.set([255, 255, 255, 255], makeVoxelIndex(0, 1, 1, nx, ny));
    voxels.set([0, 0, 0, 0], makeVoxelIndex(1, 1, 1, nx, ny));

    const payload = decodeGalaxyField(
      encodeGalaxyField({
        flags: 0,
        dims: { nx, ny, nz },
        boundsKpc: { xMin: -2, xMax: 2, yMin: -4, yMax: 4, zMin: -1, zMax: 1 },
        sourceDigestBitmask: 1,
        voxels,
      }),
    );

    const out = new Float32Array(4);
    const outRef = sampleGalaxyFieldTrilinear(payload, -2, -4, -1, out);
    expect(outRef).toBe(out);
    expect(out[0]).toBeCloseTo(1, 5);
    expect(out[1]).toBeCloseTo(0, 5);
    expect(out[2]).toBeCloseTo(0, 5);
    expect(out[3]).toBeCloseTo(1, 5);

    sampleGalaxyFieldTrilinear(payload, 2, -4, -1, out);
    expect(out[0]).toBeCloseTo(0, 5);
    expect(out[1]).toBeCloseTo(1, 5);
    expect(out[2]).toBeCloseTo(0, 5);
    expect(out[3]).toBeCloseTo(170 / 255, 5);

    sampleGalaxyFieldTrilinear(payload, -2, 4, -1, out);
    expect(out[0]).toBeCloseTo(0, 5);
    expect(out[1]).toBeCloseTo(0, 5);
    expect(out[2]).toBeCloseTo(1, 5);
    expect(out[3]).toBeCloseTo(85 / 255, 5);

    const mid = sampleGalaxyFieldTrilinear(payload, 0, 0, 0);
    expect(mid[0]).toBeCloseTo(0.5, 5);
    expect(mid[1]).toBeCloseTo(0.5, 5);
    expect(mid[2]).toBeCloseTo(0.5, 5);
    expect(mid[3]).toBeCloseTo((255 + 170 + 85 + 255 + 85 + 170 + 255 + 0) / 8 / 255, 5);

    const outOfBounds = sampleGalaxyFieldTrilinear(payload, 2.01, 0, 0, out);
    expect(outOfBounds).toBe(out);
    expect(Array.from(outOfBounds)).toEqual([0, 0, 0, 0]);

    sampleGalaxyFieldTrilinear(payload, 0, -4.5, 0, out);
    expect(Array.from(out)).toEqual([0, 0, 0, 0]);

    sampleGalaxyFieldTrilinear(payload, 0, 0, Number.NaN, out);
    expect(Array.from(out)).toEqual([0, 0, 0, 0]);
  });

  it('extracts Z=0 midplane slices via linear Z interpolation and bilinear XY resampling', () => {
    const nx = 2;
    const ny = 2;
    const nz = 4;
    const voxels = new Uint8Array(nx * ny * nz * 4);

    for (let y = 0; y < ny; y++) {
      for (let x = 0; x < nx; x++) {
        voxels.set([10, 20, 30, 85], makeVoxelIndex(x, y, 0, nx, ny));
        voxels.set([100, 40, 20, 170], makeVoxelIndex(x, y, 1, nx, ny));
        voxels.set([200, 80, 60, 255], makeVoxelIndex(x, y, 2, nx, ny));
        voxels.set([255, 255, 255, 255], makeVoxelIndex(x, y, 3, nx, ny));
      }
    }
    voxels.set([0, 100, 0, 170], makeVoxelIndex(1, 0, 1, nx, ny));
    voxels.set([0, 200, 0, 255], makeVoxelIndex(1, 0, 2, nx, ny));

    const payload = decodeGalaxyField(
      encodeGalaxyField({
        flags: GALAXY_FIELD_FLAG_SYMMETRIC_MIDPLANE,
        dims: { nx, ny, nz },
        boundsKpc: { xMin: -1, xMax: 1, yMin: -1, yMax: 1, zMin: -1.5, zMax: 1.5 },
        sourceDigestBitmask: 1,
        voxels,
      }),
    );

    const nativeSlice = extractMidplaneSlice(payload);
    expect(nativeSlice.width).toBe(2);
    expect(nativeSlice.height).toBe(2);
    expect(nativeSlice.rgba.byteLength).toBe(2 * 2 * 4);

    expect(nativeSlice.rgba[0]).toBe(150);
    expect(nativeSlice.rgba[1]).toBe(60);
    expect(nativeSlice.rgba[2]).toBe(40);
    expect(nativeSlice.rgba[3]).toBe(213);

    expect(nativeSlice.rgba[4]).toBe(0);
    expect(nativeSlice.rgba[5]).toBe(150);
    expect(nativeSlice.rgba[6]).toBe(0);
    expect(nativeSlice.rgba[7]).toBe(213);

    const upsampled = extractMidplaneSlice(payload, 3, 3);
    expect(upsampled.width).toBe(3);
    expect(upsampled.height).toBe(3);
    expect(upsampled.rgba.byteLength).toBe(3 * 3 * 4);
    expect(upsampled.rgba[4]).toBe(75);
    expect(upsampled.rgba[5]).toBe(105);
    expect(upsampled.rgba[6]).toBe(20);
    expect(upsampled.rgba[7]).toBe(213);

    const offsetZPayload = decodeGalaxyField(
      encodeGalaxyField({
        flags: 0,
        dims: { nx: 1, ny: 1, nz: 2 },
        boundsKpc: { xMin: -1, xMax: 1, yMin: -1, yMax: 1, zMin: 0.5, zMax: 1.5 },
        sourceDigestBitmask: 1,
        voxels: new Uint8Array([12, 34, 56, 85, 200, 200, 200, 255]),
      }),
    );
    const clampedSlice = extractMidplaneSlice(offsetZPayload);
    expect(Array.from(clampedSlice.rgba)).toEqual([12, 34, 56, 85]);

    expect(() => extractMidplaneSlice(payload, 0, 2)).toThrow();
    expect(() => extractMidplaneSlice(payload, 2, -1)).toThrow();
  });
});
