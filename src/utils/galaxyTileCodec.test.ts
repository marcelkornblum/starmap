import { describe, expect, it } from 'vitest';
import {
  GALAXY_CONFIDENCE_CANDIDATE,
  GALAXY_CONFIDENCE_CONFIRMED,
  GALAXY_CONFIDENCE_PROJECTED,
} from '../config/galacticConstants';
import { computeCrc32 } from './galaxyFieldCodec';
import {
  GALAXY_TILE_HEADER_BYTES,
  GALAXY_TILE_MAGIC,
  GALAXY_TILE_MIN_SEMI_AXIS_KPC,
  GALAXY_TILE_VERSION,
  GalaxyHullKindCode,
  codeToGalaxyHullKind,
  decodeGalaxyTile,
  encodeGalaxyTile,
  galaxyHullKindToCode,
  type GalaxyHullKind,
  type GalaxyTileEncodeInput,
} from './galaxyTileCodec';

describe('galaxyTileCodec', () => {
  it('exports the GTIL v1 constants and bidirectional hull kind code mappings', () => {
    expect(GALAXY_TILE_MAGIC).toBe('GTIL');
    expect(GALAXY_TILE_VERSION).toBe(1);
    expect(GALAXY_TILE_HEADER_BYTES).toBe(24);
    expect(GALAXY_TILE_MIN_SEMI_AXIS_KPC).toBe(1e-4);

    const pairs: readonly (readonly [GalaxyHullKind, number])[] = [
      ['molecular-cloud', GalaxyHullKindCode.MolecularCloud],
      ['hii-region', GalaxyHullKindCode.HiiRegion],
      ['cavity-bubble', GalaxyHullKindCode.CavityBubble],
      ['supernova-remnant', GalaxyHullKindCode.SupernovaRemnant],
      ['stellar-cluster', GalaxyHullKindCode.StellarCluster],
      ['radcliffe-spine', GalaxyHullKindCode.RadcliffeSpine],
      ['local-ism-cloud', GalaxyHullKindCode.LocalIsmCloud],
    ];

    pairs.forEach(([kind, expectedCode], idx) => {
      expect(expectedCode).toBe(idx);
      expect(galaxyHullKindToCode(kind)).toBe(expectedCode);
      expect(codeToGalaxyHullKind(expectedCode)).toBe(kind);
    });

    expect(() => codeToGalaxyHullKind(-1)).toThrow();
    expect(() => codeToGalaxyHullKind(7)).toThrow();
    expect(() => codeToGalaxyHullKind(Number.NaN)).toThrow();
  });

  it('encodes the 24-byte little-endian header and round-trips empty tiles', () => {
    const encoded = encodeGalaxyTile({
      lod: 0,
      sourceDigestBitmask: 0x1fff,
      meshes: [],
      ellipsoids: [],
    });

    const view = new DataView(encoded.buffer, encoded.byteOffset, encoded.byteLength);
    expect(String.fromCharCode(...encoded.subarray(0, 4))).toBe('GTIL');
    expect(view.getUint16(4, true)).toBe(1);
    expect(view.getUint8(6)).toBe(0);
    expect(view.getUint8(7)).toBe(0);
    expect(view.getUint32(8, true)).toBe(0);
    expect(view.getUint32(12, true)).toBe(0);
    expect(view.getUint32(16, true)).toBe(computeCrc32(encoded.subarray(24)));
    expect(view.getUint32(20, true)).toBe(0x1fff);

    const decoded = decodeGalaxyTile(encoded.buffer);
    expect(decoded.version).toBe(1);
    expect(decoded.lod).toBe(0);
    expect(decoded.flags).toBe(0);
    expect(decoded.sourceDigestBitmask).toBe(0x1fff);
    expect(decoded.meshes).toEqual([]);
    expect(decoded.ellipsoids).toEqual([]);
  });

  it('round-trips meshes and oriented ellipsoids deterministically including UTF-8 strings and unaligned views', () => {
    const input: GalaxyTileEncodeInput = {
      lod: 2,
      flags: 0,
      sourceDigestBitmask: 0b10101,
      meshes: [
        {
          entityId: 'oneill-local-bubble',
          name: 'Local Bubble (O’Neill 2024)',
          kindCode: GalaxyHullKindCode.CavityBubble,
          confidenceCode: GALAXY_CONFIDENCE_CONFIRMED,
          characteristicRadiusPc: 165.5,
          centerKpc: [0.012, -0.008, 0.004],
          positionsKpc: new Float32Array([0, 0, 0, 0.1, 0, 0, 0, 0.1, 0]),
          normals: new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1]),
          indices: new Uint32Array([0, 1, 2]),
        },
        {
          entityId: 'rho-oph-cloud',
          name: 'ρ Ophiuchi Cloud',
          kindCode: GalaxyHullKindCode.MolecularCloud,
          confidenceCode: GALAXY_CONFIDENCE_CANDIDATE,
          characteristicRadiusPc: 14.25,
          centerKpc: [-0.11, -0.07, 0.04],
          positionsKpc: new Float32Array([0, 0, 0, 0.02, 0, 0, 0, 0.02, 0, 0, 0, 0.02]),
          normals: new Float32Array([0, 0, 1, 1, 0, 0, 0, 1, 0, -1, 0, 0]),
          indices: new Uint32Array([0, 1, 2, 0, 2, 3]),
        },
      ],
      ellipsoids: [
        {
          entityId: 'sgr-b2-complex',
          name: 'Sagittarius B2',
          kindCode: GalaxyHullKindCode.HiiRegion,
          confidenceCode: GALAXY_CONFIDENCE_PROJECTED,
          characteristicRadiusPc: 22.0,
          centerKpc: [8.12, 0.09, -0.01],
          semiAxesKpc: [0.045, 0.03, 0.02],
          quaternion: [0, 0, 1, 1],
        },
      ],
    };

    const first = encodeGalaxyTile(input);
    const second = encodeGalaxyTile(input);
    expect(Array.from(first)).toEqual(Array.from(second));
    expect(first.byteLength % 4).toBe(0);

    const unalignedBacking = new Uint8Array(first.byteLength + 9);
    unalignedBacking.set(first, 3);
    const unalignedSlice = unalignedBacking.subarray(3, 3 + first.byteLength);

    const decoded = decodeGalaxyTile(unalignedSlice);
    expect(decoded.lod).toBe(2);
    expect(decoded.sourceDigestBitmask).toBe(0b10101);
    expect(decoded.meshes).toHaveLength(2);
    expect(decoded.ellipsoids).toHaveLength(1);

    const [mesh0, mesh1] = decoded.meshes;
    if (!mesh0 || !mesh1) {
      throw new Error('Expected 2 decoded meshes');
    }
    expect(mesh0.entityId).toBe('oneill-local-bubble');
    expect(mesh0.name).toBe('Local Bubble (O’Neill 2024)');
    expect(mesh0.kindCode).toBe(GalaxyHullKindCode.CavityBubble);
    expect(mesh0.confidenceCode).toBe(GALAXY_CONFIDENCE_CONFIRMED);
    expect(mesh0.characteristicRadiusPc).toBeCloseTo(165.5, 4);
    expect(mesh0.centerKpc[0]).toBeCloseTo(0.012, 5);
    expect(mesh0.centerKpc[1]).toBeCloseTo(-0.008, 5);
    expect(mesh0.centerKpc[2]).toBeCloseTo(0.004, 5);
    expect(Array.from(mesh0.positionsKpc).map((v) => Number(v.toFixed(4)))).toEqual([
      0, 0, 0, 0.1, 0, 0, 0, 0.1, 0,
    ]);
    expect(Array.from(mesh0.normals)).toEqual([0, 0, 1, 0, 0, 1, 0, 0, 1]);
    expect(mesh0.indices).toBeInstanceOf(Uint16Array);
    expect(Array.from(mesh0.indices)).toEqual([0, 1, 2]);

    expect(mesh1.name).toBe('ρ Ophiuchi Cloud');
    expect(mesh1.indices).toBeInstanceOf(Uint16Array);
    expect(Array.from(mesh1.indices)).toEqual([0, 1, 2, 0, 2, 3]);

    const [ell0] = decoded.ellipsoids;
    if (!ell0) {
      throw new Error('Expected 1 decoded ellipsoid');
    }
    expect(ell0.entityId).toBe('sgr-b2-complex');
    expect(ell0.name).toBe('Sagittarius B2');
    expect(ell0.kindCode).toBe(GalaxyHullKindCode.HiiRegion);
    expect(ell0.confidenceCode).toBe(GALAXY_CONFIDENCE_PROJECTED);
    const invSqrt2 = Math.SQRT1_2;
    expect(ell0.quaternion[0]).toBeCloseTo(0, 5);
    expect(ell0.quaternion[1]).toBeCloseTo(0, 5);
    expect(ell0.quaternion[2]).toBeCloseTo(invSqrt2, 5);
    expect(ell0.quaternion[3]).toBeCloseTo(invSqrt2, 5);
  });

  it('clamps semiAxesKpc >= 1e-4 and normalizes degenerate quaternions on both encode and decode', () => {
    const encoded = encodeGalaxyTile({
      lod: 1,
      sourceDigestBitmask: 1,
      meshes: [],
      ellipsoids: [
        {
          entityId: 'tiny-cloud',
          name: 'Tiny Cloud',
          kindCode: GalaxyHullKindCode.LocalIsmCloud,
          confidenceCode: GALAXY_CONFIDENCE_CONFIRMED,
          characteristicRadiusPc: 0.05,
          centerKpc: [0, 0, 0],
          semiAxesKpc: [0, -0.5, 0.00001],
          quaternion: [0, 0, 0, 0],
        },
      ],
    });

    const decoded = decodeGalaxyTile(encoded);
    const [ell] = decoded.ellipsoids;
    if (!ell) {
      throw new Error('Expected 1 decoded ellipsoid');
    }
    expect(ell.semiAxesKpc[0]).toBeCloseTo(GALAXY_TILE_MIN_SEMI_AXIS_KPC, 6);
    expect(ell.semiAxesKpc[1]).toBeCloseTo(GALAXY_TILE_MIN_SEMI_AXIS_KPC, 6);
    expect(ell.semiAxesKpc[2]).toBeCloseTo(GALAXY_TILE_MIN_SEMI_AXIS_KPC, 6);
    expect(ell.quaternion).toEqual([0, 0, 0, 1]);

    const tampered = encoded.slice();
    const axisOffset = tampered.byteLength - 28;
    const view = new DataView(tampered.buffer);
    view.setFloat32(axisOffset, 0, true);
    view.setFloat32(axisOffset + 12, 0, true);
    view.setFloat32(axisOffset + 16, 0, true);
    view.setFloat32(axisOffset + 20, 0, true);
    view.setFloat32(axisOffset + 24, 0, true);
    view.setUint32(16, computeCrc32(tampered.subarray(24)), true);

    const decodedTampered = decodeGalaxyTile(tampered);
    const [tamperedEll] = decodedTampered.ellipsoids;
    if (!tamperedEll) {
      throw new Error('Expected 1 decoded tampered ellipsoid');
    }
    expect(tamperedEll.semiAxesKpc[0]).toBeCloseTo(GALAXY_TILE_MIN_SEMI_AXIS_KPC, 6);
    expect(tamperedEll.quaternion).toEqual([0, 0, 0, 1]);
  });

  it('rejects invalid inputs on encode and corrupt headers or payloads on decode', () => {
    expect(() =>
      encodeGalaxyTile({
        lod: 0,
        flags: 1,
        sourceDigestBitmask: 1,
        meshes: [
          {
            entityId: 'bad-mesh',
            name: 'Bad Mesh',
            kindCode: GalaxyHullKindCode.MolecularCloud,
            confidenceCode: GALAXY_CONFIDENCE_CONFIRMED,
            characteristicRadiusPc: 10,
            centerKpc: [0, 0, 0],
            positionsKpc: new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]),
            normals: new Float32Array([0, 0, 1]),
            indices: new Uint32Array([0, 1, 2]),
          },
        ],
        ellipsoids: [],
      }),
    ).toThrow();

    expect(() =>
      encodeGalaxyTile({
        lod: 0,
        sourceDigestBitmask: 1,
        meshes: [
          {
            entityId: 'oob-index',
            name: 'OOB Index',
            kindCode: GalaxyHullKindCode.MolecularCloud,
            confidenceCode: GALAXY_CONFIDENCE_CONFIRMED,
            characteristicRadiusPc: 10,
            centerKpc: [0, 0, 0],
            positionsKpc: new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]),
            normals: new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1]),
            indices: new Uint32Array([0, 1, 3]),
          },
        ],
        ellipsoids: [],
      }),
    ).toThrow();

    expect(() =>
      encodeGalaxyTile({
        lod: 0,
        sourceDigestBitmask: 1,
        meshes: [],
        ellipsoids: [
          {
            entityId: 'bad-conf',
            name: 'Bad Conf',
            kindCode: GalaxyHullKindCode.StellarCluster,
            confidenceCode: 123,
            characteristicRadiusPc: 10,
            centerKpc: [0, 0, 0],
            semiAxesKpc: [0.1, 0.1, 0.1],
            quaternion: [0, 0, 0, 1],
          },
        ],
      }),
    ).toThrow();

    const valid = encodeGalaxyTile({
      lod: 1,
      sourceDigestBitmask: 1,
      meshes: [
        {
          entityId: 'm1',
          name: 'M1',
          kindCode: GalaxyHullKindCode.RadcliffeSpine,
          confidenceCode: GALAXY_CONFIDENCE_CANDIDATE,
          characteristicRadiusPc: 50,
          centerKpc: [0, 0, 0],
          positionsKpc: new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]),
          normals: new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1]),
          indices: new Uint32Array([0, 1, 2]),
        },
      ],
      ellipsoids: [],
    });

    expect(() => decodeGalaxyTile(valid.subarray(0, 23))).toThrow();

    const badMagic = valid.slice();
    badMagic[0] = 0x58;
    expect(() => decodeGalaxyTile(badMagic)).toThrow(/magic/i);

    const badVersion = valid.slice();
    new DataView(badVersion.buffer).setUint16(4, 2, true);
    expect(() => decodeGalaxyTile(badVersion)).toThrow(/version/i);

    const badLod = valid.slice();
    badLod[6] = 3;
    expect(() => decodeGalaxyTile(badLod)).toThrow(/lod/i);

    const badCrc = valid.slice();
    badCrc[badCrc.byteLength - 1] = (badCrc[badCrc.byteLength - 1] ?? 0) ^ 0xff;
    expect(() => decodeGalaxyTile(badCrc)).toThrow(/crc/i);

    const truncated = valid.subarray(0, valid.byteLength - 4);
    expect(() => decodeGalaxyTile(truncated)).toThrow();

    const withTrailing = new Uint8Array(valid.byteLength + 4);
    withTrailing.set(valid, 0);
    new DataView(withTrailing.buffer).setUint32(
      16,
      computeCrc32(withTrailing.subarray(24)),
      true,
    );
    expect(() => decodeGalaxyTile(withTrailing)).toThrow();
  });

  it('serialises uint16 little-endian indices with 4-byte alignment padding and validates vertexCount <= 65535 and finite floats', () => {
    const encodedUint16 = encodeGalaxyTile({
      lod: 0,
      sourceDigestBitmask: 1,
      meshes: [
        {
          entityId: 'odd-tri',
          name: 'Odd Tri',
          kindCode: GalaxyHullKindCode.MolecularCloud,
          confidenceCode: GALAXY_CONFIDENCE_CONFIRMED,
          characteristicRadiusPc: 10,
          centerKpc: [0, 0, 0],
          positionsKpc: new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]),
          normals: new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1]),
          indices: new Uint16Array([0, 1, 2]),
        },
      ],
      ellipsoids: [
        {
          entityId: 'after-mesh',
          name: 'After Mesh',
          kindCode: GalaxyHullKindCode.HiiRegion,
          confidenceCode: GALAXY_CONFIDENCE_CONFIRMED,
          characteristicRadiusPc: 5,
          centerKpc: [1, 2, 3],
          semiAxesKpc: [0.1, 0.1, 0.1],
          quaternion: [0, 0, 0, 1],
        },
      ],
    });

    expect(encodedUint16.byteLength % 4).toBe(0);
    const decoded = decodeGalaxyTile(encodedUint16);
    expect(decoded.meshes[0]?.indices).toBeInstanceOf(Uint16Array);
    expect(Array.from(decoded.meshes[0]?.indices ?? [])).toEqual([0, 1, 2]);
    expect(decoded.ellipsoids[0]?.entityId).toBe('after-mesh');

    const tooManyVerts = 65_536;
    expect(() =>
      encodeGalaxyTile({
        lod: 0,
        sourceDigestBitmask: 1,
        meshes: [
          {
            entityId: 'over-limit',
            name: 'Over Limit',
            kindCode: GalaxyHullKindCode.MolecularCloud,
            confidenceCode: GALAXY_CONFIDENCE_CONFIRMED,
            characteristicRadiusPc: 10,
            centerKpc: [0, 0, 0],
            positionsKpc: new Float32Array(tooManyVerts * 3),
            normals: new Float32Array(tooManyVerts * 3),
            indices: new Uint32Array([0, 1, 2]),
          },
        ],
        ellipsoids: [],
      }),
    ).toThrow(/65535/);

    expect(() =>
      encodeGalaxyTile({
        lod: 0,
        sourceDigestBitmask: 1,
        meshes: [
          {
            entityId: 'nan-pos',
            name: 'NaN Pos',
            kindCode: GalaxyHullKindCode.MolecularCloud,
            confidenceCode: GALAXY_CONFIDENCE_CONFIRMED,
            characteristicRadiusPc: 10,
            centerKpc: [0, 0, 0],
            positionsKpc: new Float32Array([Number.NaN, 0, 0, 1, 0, 0, 0, 1, 0]),
            normals: new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1]),
            indices: new Uint16Array([0, 1, 2]),
          },
        ],
        ellipsoids: [],
      }),
    ).toThrow(/non-finite/i);

    expect(() =>
      encodeGalaxyTile({
        lod: 0,
        sourceDigestBitmask: 1,
        meshes: [
          {
            entityId: 'inf-norm',
            name: 'Inf Norm',
            kindCode: GalaxyHullKindCode.MolecularCloud,
            confidenceCode: GALAXY_CONFIDENCE_CONFIRMED,
            characteristicRadiusPc: 10,
            centerKpc: [0, 0, 0],
            positionsKpc: new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]),
            normals: new Float32Array([0, 0, Number.POSITIVE_INFINITY, 0, 0, 1, 0, 0, 1]),
            indices: new Uint16Array([0, 1, 2]),
          },
        ],
        ellipsoids: [],
      }),
    ).toThrow(/non-finite/i);

    const overflowIndexTile = encodedUint16.slice();
    const overflowView = new DataView(overflowIndexTile.buffer);
    let strOff = 24;
    const sCount = overflowView.getUint32(strOff, true);
    strOff += 4;
    let totalStrBytes = 0;
    for (let i = 0; i < sCount; i++) {
      totalStrBytes += overflowView.getUint32(strOff, true);
      strOff += 4;
    }
    const meshHeaderStart = Math.ceil((strOff + totalStrBytes) / 4) * 4;
    overflowView.setUint32(meshHeaderStart + 32, 0x8000_0001, true);
    overflowView.setUint32(16, computeCrc32(overflowIndexTile.subarray(24)), true);
    expect(() => decodeGalaxyTile(overflowIndexTile)).toThrow(/invalid or truncated/i);

    const nonFiniteDecodeTile = encodedUint16.slice();
    const nfView = new DataView(nonFiniteDecodeTile.buffer);
    nfView.setFloat32(meshHeaderStart + 36, Number.NaN, true);
    nfView.setUint32(16, computeCrc32(nonFiniteDecodeTile.subarray(24)), true);
    expect(() => decodeGalaxyTile(nonFiniteDecodeTile)).toThrow(/float/i);
  });
});
