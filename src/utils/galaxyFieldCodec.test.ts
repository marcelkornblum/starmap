import { describe, expect, it } from 'vitest';
import type {
  DecodedGalaxyField,
  GalaxyFieldHeader,
  GalaxyFieldSample,
} from '../types/galaxyField';
import {
  GALAXY_FIELD_CHANNELS,
  GALAXY_FIELD_HEADER_BYTES,
  GALAXY_FIELD_MAGIC,
  GALAXY_FIELD_VERSION,
  decodeGalaxyField,
  encodeGalaxyField,
  extractMidplaneSlice,
  sampleGalaxyFieldTrilinear,
} from './galaxyFieldCodec';

function makeHeader(overrides: Partial<GalaxyFieldHeader> = {}): GalaxyFieldHeader {
  return {
    magic: GALAXY_FIELD_MAGIC,
    version: GALAXY_FIELD_VERSION,
    channels: GALAXY_FIELD_CHANNELS,
    nx: 2,
    ny: 2,
    nz: 2,
    flags: 0,
    boundsMin: [-10, -10, -2],
    boundsMax: [10, 10, 2],
    channelScales: [1, 2, 4, 0.5],
    ...overrides,
  };
}

function makeField(
  nx: number,
  ny: number,
  nz: number,
  fill?: (x: number, y: number, z: number) => readonly [number, number, number, number],
  headerOverrides: Partial<GalaxyFieldHeader> = {},
): DecodedGalaxyField {
  const header = makeHeader({ nx, ny, nz, ...headerOverrides });
  const data = new Uint8Array(nx * ny * nz * 4);
  if (fill) {
    for (let z = 0; z < nz; z++) {
      for (let y = 0; y < ny; y++) {
        for (let x = 0; x < nx; x++) {
          const idx = ((z * ny + y) * nx + x) * 4;
          const [c0, c1, c2, c3] = fill(x, y, z);
          data[idx] = c0;
          data[idx + 1] = c1;
          data[idx + 2] = c2;
          data[idx + 3] = c3;
        }
      }
    }
  }
  return { header, data };
}

describe('galaxyFieldCodec constants', () => {
  it('defines the canonical GALX header constants', () => {
    expect(GALAXY_FIELD_MAGIC).toBe(0x47414c58);
    expect(GALAXY_FIELD_VERSION).toBe(1);
    expect(GALAXY_FIELD_CHANNELS).toBe(4);
    expect(GALAXY_FIELD_HEADER_BYTES).toBe(56);
  });
});

describe('encodeGalaxyField and decodeGalaxyField', () => {
  it('writes the exact 56-byte little-endian header layout and Z-major payload', () => {
    const field = makeField(
      2,
      3,
      2,
      (x, y, z) => [x * 40, y * 50, z * 100, (x + y + z) * 20],
      {
        flags: 7,
        boundsMin: [-24, -18, -3],
        boundsMax: [24, 18, 3],
        channelScales: [1.5, 2.5, 3.25, 0.75],
      },
    );

    const buffer = encodeGalaxyField(field);
    expect(buffer).toBeInstanceOf(ArrayBuffer);
    expect(buffer.byteLength).toBe(56 + 2 * 3 * 2 * 4);

    const view = new DataView(buffer);
    expect(view.getUint32(0, true)).toBe(0x47414c58);
    expect(view.getUint16(4, true)).toBe(1);
    expect(view.getUint16(6, true)).toBe(4);
    expect(view.getUint16(8, true)).toBe(2);
    expect(view.getUint16(10, true)).toBe(3);
    expect(view.getUint16(12, true)).toBe(2);
    expect(view.getUint16(14, true)).toBe(7);

    expect(view.getFloat32(16, true)).toBeCloseTo(-24, 6);
    expect(view.getFloat32(20, true)).toBeCloseTo(-18, 6);
    expect(view.getFloat32(24, true)).toBeCloseTo(-3, 6);
    expect(view.getFloat32(28, true)).toBeCloseTo(24, 6);
    expect(view.getFloat32(32, true)).toBeCloseTo(18, 6);
    expect(view.getFloat32(36, true)).toBeCloseTo(3, 6);

    expect(view.getFloat32(40, true)).toBeCloseTo(1.5, 6);
    expect(view.getFloat32(44, true)).toBeCloseTo(2.5, 6);
    expect(view.getFloat32(48, true)).toBeCloseTo(3.25, 6);
    expect(view.getFloat32(52, true)).toBeCloseTo(0.75, 6);

    const decoded = decodeGalaxyField(buffer);
    expect(decoded.header).toEqual(field.header);
    expect(Array.from(decoded.data)).toEqual(Array.from(field.data));
  });

  it('decodes a Uint8Array sub-view respecting byteOffset and byteLength and owns its data', () => {
    const field = makeField(2, 2, 1, (x, y) => [x + 1, y + 2, 3, 4]);
    const encoded = new Uint8Array(encodeGalaxyField(field));

    const backing = new Uint8Array(encoded.byteLength + 19);
    backing.fill(0xaa);
    backing.set(encoded, 7);
    const subView = backing.subarray(7, 7 + encoded.byteLength);

    const decoded = decodeGalaxyField(subView);
    expect(decoded.header).toEqual(field.header);
    expect(Array.from(decoded.data)).toEqual(Array.from(field.data));

    subView.fill(0);
    expect(decoded.data[0]).toBe(1);
  });

  it('rejects invalid headers and payload sizes on encode and decode', () => {
    const valid = makeField(2, 2, 2);

    expect(() =>
      encodeGalaxyField({
        ...valid,
        header: makeHeader({ magic: 0x12345678 }),
      }),
    ).toThrow();
    expect(() =>
      encodeGalaxyField({
        ...valid,
        header: makeHeader({ version: 2 }),
      }),
    ).toThrow();
    expect(() =>
      encodeGalaxyField({
        ...valid,
        header: makeHeader({ channels: 3 }),
      }),
    ).toThrow();
    expect(() =>
      encodeGalaxyField({
        ...valid,
        header: makeHeader({ nx: 0 }),
      }),
    ).toThrow();
    expect(() =>
      encodeGalaxyField({
        ...valid,
        header: makeHeader({ ny: 65536 }),
      }),
    ).toThrow();
    expect(() =>
      encodeGalaxyField({
        ...valid,
        header: makeHeader({ boundsMin: [10, -10, -2], boundsMax: [10, 10, 2] }),
      }),
    ).toThrow();
    expect(() =>
      encodeGalaxyField({
        ...valid,
        header: makeHeader({ boundsMin: [Number.NaN, -10, -2] }),
      }),
    ).toThrow();
    expect(() =>
      encodeGalaxyField({
        ...valid,
        header: makeHeader({ channelScales: [1, 0, 1, 1] }),
      }),
    ).toThrow();
    expect(() =>
      encodeGalaxyField({
        ...valid,
        header: makeHeader({ boundsMin: [1, -10, -2], boundsMax: [1 + 1e-10, 10, 2] }),
      }),
    ).toThrow();
    expect(() =>
      encodeGalaxyField({
        ...valid,
        header: makeHeader({ boundsMin: [-10, -10, -2], boundsMax: [1e40, 10, 2] }),
      }),
    ).toThrow();
    expect(() =>
      encodeGalaxyField({
        ...valid,
        header: makeHeader({ channelScales: [1e-50, 1, 1, 1] }),
      }),
    ).toThrow();
    expect(() =>
      encodeGalaxyField({
        ...valid,
        header: makeHeader({ channelScales: [1e40, 1, 1, 1] }),
      }),
    ).toThrow();
    expect(() =>
      encodeGalaxyField({
        header: valid.header,
        data: new Uint8Array(valid.data.byteLength - 4),
      }),
    ).toThrow();

    expect(() => decodeGalaxyField(new ArrayBuffer(55))).toThrow();

    const buffer = encodeGalaxyField(valid);
    const corruptedMagic = new Uint8Array(buffer.slice(0));
    new DataView(corruptedMagic.buffer).setUint32(0, 0x00000000, true);
    expect(() => decodeGalaxyField(corruptedMagic)).toThrow();

    const corruptedVersion = new Uint8Array(buffer.slice(0));
    new DataView(corruptedVersion.buffer).setUint16(4, 99, true);
    expect(() => decodeGalaxyField(corruptedVersion)).toThrow();

    const corruptedChannels = new Uint8Array(buffer.slice(0));
    new DataView(corruptedChannels.buffer).setUint16(6, 2, true);
    expect(() => decodeGalaxyField(corruptedChannels)).toThrow();

    const corruptedBounds = new Uint8Array(buffer.slice(0));
    new DataView(corruptedBounds.buffer).setFloat32(16, 20, true);
    expect(() => decodeGalaxyField(corruptedBounds)).toThrow();

    const corruptedScale = new Uint8Array(buffer.slice(0));
    new DataView(corruptedScale.buffer).setFloat32(40, -1, true);
    expect(() => decodeGalaxyField(corruptedScale)).toThrow();

    const truncatedPayload = buffer.slice(0, buffer.byteLength - 1);
    expect(() => decodeGalaxyField(truncatedPayload)).toThrow();

    const oversizedPayload = new Uint8Array(buffer.byteLength + 4);
    oversizedPayload.set(new Uint8Array(buffer), 0);
    expect(() => decodeGalaxyField(oversizedPayload)).toThrow();
  });
});

describe('extractMidplaneSlice', () => {
  it('interpolates 50/50 across nz/2 - 1 and nz/2 at zKpc = 0 for even-nz symmetric grids', () => {
    const nz = 24;
    const field = makeField(
      2,
      2,
      nz,
      (x, y, z) => {
        if (z === 11) {
          return [100, 200, 40, 20];
        }
        if (z === 12) {
          return [200, 100, 120, 80];
        }
        return [x * 10, y * 10, 0, 0];
      },
      {
        boundsMin: [-16, -12, -3],
        boundsMax: [16, 12, 3],
        channelScales: [1, 2, 0.5, 4],
      },
    );

    const slice = extractMidplaneSlice(field, 0);
    expect(slice.nx).toBe(2);
    expect(slice.ny).toBe(2);
    expect(slice.zKpc).toBe(0);
    expect(slice.boundsMin).toEqual([-16, -12]);
    expect(slice.boundsMax).toEqual([16, 12]);
    expect(slice.data).toBeInstanceOf(Float32Array);
    expect(slice.data.length).toBe(2 * 2 * 4);

    // 50/50 averages: [150, 150, 80, 50], scaled by [1, 2, 0.5, 4] / 255
    for (let i = 0; i < 4; i++) {
      const base = i * 4;
      expect(slice.data[base]).toBeCloseTo((150 * 1) / 255, 5);
      expect(slice.data[base + 1]).toBeCloseTo((150 * 2) / 255, 5);
      expect(slice.data[base + 2]).toBeCloseTo((80 * 0.5) / 255, 5);
      expect(slice.data[base + 3]).toBeCloseTo((50 * 4) / 255, 5);
    }
  });

  it('samples exact midplane on odd-nz grids, handles nz = 1, clamps out-of-range zKpc, and rejects NaN', () => {
    const oddField = makeField(
      2,
      1,
      3,
      (x, _y, z) => [x * 50 + z * 25, 0, 0, 255],
      {
        boundsMin: [-5, -5, -2],
        boundsMax: [5, 5, 2],
        channelScales: [2, 1, 1, 1],
      },
    );

    const mid = extractMidplaneSlice(oddField);
    expect(mid.data[0]).toBeCloseTo((25 * 2) / 255, 5);
    expect(mid.data[4]).toBeCloseTo((75 * 2) / 255, 5);
    expect(mid.data[3]).toBeCloseTo(1, 5);

    const clampedLow = extractMidplaneSlice(oddField, -100);
    expect(clampedLow.data[0]).toBeCloseTo(0, 5);
    const clampedHigh = extractMidplaneSlice(oddField, 100);
    expect(clampedHigh.data[0]).toBeCloseTo((50 * 2) / 255, 5);

    const singlePlane = makeField(1, 1, 1, () => [255, 128, 64, 32], {
      channelScales: [1, 1, 1, 1],
    });
    const singleSlice = extractMidplaneSlice(singlePlane, 0);
    expect(singleSlice.data[0]).toBeCloseTo(1, 5);
    expect(singleSlice.data[1]).toBeCloseTo(128 / 255, 5);

    expect(() => extractMidplaneSlice(oddField, Number.NaN)).toThrow();
  });
});

describe('sampleGalaxyFieldTrilinear', () => {
  it('trilinearly interpolates all 4 channels in-place without allocating a new sample object', () => {
    const field = makeField(
      2,
      2,
      2,
      (x, y, z) => [
        x === 1 ? 255 : 0,
        y === 1 ? 255 : 0,
        z === 1 ? 255 : 0,
        x === 1 && y === 1 && z === 1 ? 255 : 0,
      ],
      {
        boundsMin: [0, 0, 0],
        boundsMax: [10, 20, 4],
        channelScales: [1, 2, 3, 4],
      },
    );

    const out: GalaxyFieldSample = {
      armDisc: -1,
      barDensity: -1,
      gasDensity: -1,
      bubbleVoid: -1,
    };

    const returned = sampleGalaxyFieldTrilinear(field, 2.5, 10, 3, out);
    expect(returned).toBe(out);
    // fx = 0.25, fy = 0.5, fz = 0.75
    expect(out.armDisc).toBeCloseTo(0.25 * 1, 5);
    expect(out.barDensity).toBeCloseTo(0.5 * 2, 5);
    expect(out.gasDensity).toBeCloseTo(0.75 * 3, 5);
    expect(out.bubbleVoid).toBeCloseTo(0.25 * 0.5 * 0.75 * 4, 5);

    // Exact boundary corner (boundsMax)
    sampleGalaxyFieldTrilinear(field, 10, 20, 4, out);
    expect(out.armDisc).toBeCloseTo(1, 5);
    expect(out.barDensity).toBeCloseTo(2, 5);
    expect(out.gasDensity).toBeCloseTo(3, 5);
    expect(out.bubbleVoid).toBeCloseTo(4, 5);
  });

  it('zeroes all fields on out-of-bounds or non-finite coordinates and handles 1x1x1 grids', () => {
    const field = makeField(1, 1, 1, () => [255, 255, 255, 255], {
      boundsMin: [-1, -1, -1],
      boundsMax: [1, 1, 1],
      channelScales: [1, 1, 1, 1],
    });
    const out: GalaxyFieldSample = {
      armDisc: 9,
      barDensity: 9,
      gasDensity: 9,
      bubbleVoid: 9,
    };

    sampleGalaxyFieldTrilinear(field, 0, 0, 0, out);
    expect(out).toEqual({
      armDisc: 1,
      barDensity: 1,
      gasDensity: 1,
      bubbleVoid: 1,
    });

    sampleGalaxyFieldTrilinear(field, 1.0001, 0, 0, out);
    expect(out).toEqual({
      armDisc: 0,
      barDensity: 0,
      gasDensity: 0,
      bubbleVoid: 0,
    });

    out.armDisc = 5;
    out.barDensity = 5;
    out.gasDensity = 5;
    out.bubbleVoid = 5;
    sampleGalaxyFieldTrilinear(field, Number.NaN, 0, 0, out);
    expect(out).toEqual({
      armDisc: 0,
      barDensity: 0,
      gasDensity: 0,
      bubbleVoid: 0,
    });
  });

  it('zeroes all fields and returns out cleanly when field header or payload length is invalid', () => {
    const out: GalaxyFieldSample = {
      armDisc: 7,
      barDensity: 7,
      gasDensity: 7,
      bubbleVoid: 7,
    };

    const invertedBounds = makeField(2, 2, 2, () => [255, 255, 255, 255], {
      boundsMin: [10, -10, -2],
      boundsMax: [5, 10, 2],
    });
    expect(sampleGalaxyFieldTrilinear(invertedBounds, 7, 0, 0, out)).toBe(out);
    expect(out).toEqual({ armDisc: 0, barDensity: 0, gasDensity: 0, bubbleVoid: 0 });

    out.armDisc = 7;
    out.barDensity = 7;
    out.gasDensity = 7;
    out.bubbleVoid = 7;
    const collapsedBounds = makeField(2, 2, 2, () => [255, 255, 255, 255], {
      boundsMin: [-10, 5, -2],
      boundsMax: [10, 5, 2],
    });
    expect(sampleGalaxyFieldTrilinear(collapsedBounds, 0, 5, 0, out)).toBe(out);
    expect(out).toEqual({ armDisc: 0, barDensity: 0, gasDensity: 0, bubbleVoid: 0 });

    out.armDisc = 7;
    out.barDensity = 7;
    out.gasDensity = 7;
    out.bubbleVoid = 7;
    const zeroDimension: DecodedGalaxyField = {
      header: makeHeader({ nx: 0, ny: 2, nz: 2 }),
      data: new Uint8Array(16),
    };
    expect(sampleGalaxyFieldTrilinear(zeroDimension, 0, 0, 0, out)).toBe(out);
    expect(out).toEqual({ armDisc: 0, barDensity: 0, gasDensity: 0, bubbleVoid: 0 });

    out.armDisc = 7;
    out.barDensity = 7;
    out.gasDensity = 7;
    out.bubbleVoid = 7;
    const shortPayload: DecodedGalaxyField = {
      header: makeHeader({ nx: 2, ny: 2, nz: 2 }),
      data: new Uint8Array(16),
    };
    expect(sampleGalaxyFieldTrilinear(shortPayload, 0, 0, 0, out)).toBe(out);
    expect(out).toEqual({ armDisc: 0, barDensity: 0, gasDensity: 0, bubbleVoid: 0 });
  });
});
