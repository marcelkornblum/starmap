import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { openFitsFile, parseFitsBuffer } from './fitsReader';

function padCard(card: string): string {
  return card.padEnd(80, ' ').slice(0, 80);
}

function buildHeaderBlock(cards: string[]): Buffer {
  const fullCards = [...cards, 'END'];
  const paddedCardStrings = fullCards.map(padCard).join('');
  const byteLen = Math.ceil(paddedCardStrings.length / 2880) * 2880;
  const buf = Buffer.alloc(byteLen, 0x20);
  buf.write(paddedCardStrings, 0, 'ascii');
  return buf;
}

function padDataBlock(data: Buffer): Buffer {
  if (data.length === 0) return Buffer.alloc(0);
  const rem = data.length % 2880;
  if (rem === 0) return data;
  return Buffer.concat([data, Buffer.alloc(2880 - rem, 0)]);
}

describe('fitsReader', () => {
  const tempFiles: string[] = [];

  afterEach(() => {
    for (const filePath of tempFiles) {
      if (fs.existsSync(filePath)) {
        fs.unlinkSync(filePath);
      }
    }
    tempFiles.length = 0;
  });

  it('rejects non-FITS buffers that lack SIMPLE = T', () => {
    const invalidHeader = buildHeaderBlock(['SIMPLE  =                    F', 'BITPIX  =                    8', 'NAXIS   =                    0']);
    expect(() => parseFitsBuffer(invalidHeader)).toThrow(/SIMPLE/i);
    expect(() => parseFitsBuffer(Buffer.from('<html>error</html>'))).toThrow();
  });

  it('parses header card types including escaped quotes, booleans, comments, and Fortran exponents', () => {
    const header = buildHeaderBlock([
      'SIMPLE  =                    T / standard FITS',
      'BITPIX  =                  -32',
      'NAXIS   =                    1',
      'NAXIS1  =                    2',
      "OBJECT  = 'O''Neill''s Bubble   ' / escaped single quotes",
      'VALID   =                    T / boolean true',
      'LEGACY  =                    F / boolean false',
      'COMMENT   This comment card must be skipped cleanly',
      'HISTORY   Pipeline synthetic test',
      'BSCALE  =             1.50D+00 / Fortran D exponent',
      'BZERO   =                 -2.5',
    ]);
    const data = Buffer.alloc(8);
    data.writeFloatBE(2.0, 0);
    data.writeFloatBE(4.0, 4);

    const handle = parseFitsBuffer(Buffer.concat([header, padDataBlock(data)]));
    expect(handle.hdus).toHaveLength(1);
    const primary = handle.hdus[0]!;
    expect(primary.headers.OBJECT).toBe("O'Neill's Bubble");
    expect(primary.headers.VALID).toBe(true);
    expect(primary.headers.LEGACY).toBe(false);
    expect(primary.bscale).toBeCloseTo(1.5, 8);
    expect(primary.bzero).toBeCloseTo(-2.5, 8);

    const slab = handle.readImageSlab(0);
    expect(slab).toHaveLength(2);
    expect(slab[0]).toBeCloseTo(0.5, 6); // 1.5 * 2 - 2.5
    expect(slab[1]).toBeCloseTo(3.5, 6); // 1.5 * 4 - 2.5
    handle.close();
  });

  it('parses empty PRIMARY HDU followed by IMAGE extensions across BITPIX 8, 16, 32, -32, -64 with BSCALE/BZERO', () => {
    const emptyPrimary = buildHeaderBlock([
      'SIMPLE  =                    T',
      'BITPIX  =                    8',
      'NAXIS   =                    0',
    ]);

    // HDU 1: BITPIX = 8
    const h8 = buildHeaderBlock([
      "XTENSION= 'IMAGE   '",
      'BITPIX  =                    8',
      'NAXIS   =                    1',
      'NAXIS1  =                    3',
      'PCOUNT  =                    0',
      'GCOUNT  =                    1',
      "EXTNAME = 'IMG8    '",
      'BSCALE  =                  2.0',
      'BZERO   =                 10.0',
    ]);
    const d8 = Buffer.from([1, 2, 255]);

    // HDU 2: BITPIX = 16 (unsigned via BZERO=32768)
    const h16 = buildHeaderBlock([
      "XTENSION= 'IMAGE   '",
      'BITPIX  =                   16',
      'NAXIS   =                    2',
      'NAXIS1  =                    2',
      'NAXIS2  =                    1',
      'PCOUNT  =                    0',
      'GCOUNT  =                    1',
      'BZERO   =              32768.0',
    ]);
    const d16 = Buffer.alloc(4);
    d16.writeInt16BE(-32768, 0); // -> 0
    d16.writeInt16BE(32767, 2); // -> 65535

    // HDU 3: BITPIX = 32
    const h32 = buildHeaderBlock([
      "XTENSION= 'IMAGE   '",
      'BITPIX  =                   32',
      'NAXIS   =                    1',
      'NAXIS1  =                    2',
      'PCOUNT  =                    0',
      'GCOUNT  =                    1',
    ]);
    const d32 = Buffer.alloc(8);
    d32.writeInt32BE(-100000, 0);
    d32.writeInt32BE(250000, 4);

    // HDU 4: BITPIX = -32
    const hm32 = buildHeaderBlock([
      "XTENSION= 'IMAGE   '",
      'BITPIX  =                  -32',
      'NAXIS   =                    1',
      'NAXIS1  =                    2',
      'PCOUNT  =                    0',
      'GCOUNT  =                    1',
    ]);
    const dm32 = Buffer.alloc(8);
    dm32.writeFloatBE(0.25, 0);
    dm32.writeFloatBE(-1.75, 4);

    // HDU 5: BITPIX = -64
    const hm64 = buildHeaderBlock([
      "XTENSION= 'IMAGE   '",
      'BITPIX  =                  -64',
      'NAXIS   =                    1',
      'NAXIS1  =                    2',
      'PCOUNT  =                    0',
      'GCOUNT  =                    1',
    ]);
    const dm64 = Buffer.alloc(16);
    dm64.writeDoubleBE(Math.PI, 0);
    dm64.writeDoubleBE(-Math.E, 8);

    const fileBuf = Buffer.concat([
      emptyPrimary,
      h8,
      padDataBlock(d8),
      h16,
      padDataBlock(d16),
      h32,
      padDataBlock(d32),
      hm32,
      padDataBlock(dm32),
      hm64,
      padDataBlock(dm64),
    ]);

    const handle = parseFitsBuffer(fileBuf);
    expect(handle.hdus).toHaveLength(6);
    expect(handle.hdus[0]!.kind).toBe('PRIMARY');
    expect(handle.hdus[0]!.naxis).toBe(0);
    expect(handle.hdus[1]!.extname).toBe('IMG8');

    expect(Array.from(handle.readImageSlab(1))).toEqual([12, 14, 520]);
    expect(Array.from(handle.readImageSlab(2))).toEqual([0, 65535]);
    expect(Array.from(handle.readImageSlab(3))).toEqual([-100000, 250000]);
    const s4 = handle.readImageSlab(4, 1, 1);
    expect(s4).toHaveLength(1);
    expect(s4[0]).toBeCloseTo(-1.75, 6);
    const s5 = handle.readImageSlab(5);
    expect(s5[0]).toBeCloseTo(Math.PI, 12);
    expect(s5[1]).toBeCloseTo(-Math.E, 12);
  });

  it('parses BINTABLE with L, B, I, J, K, A, scalar E/D, and fixed-length vector columns (e.g. 4E, 2D) plus PCOUNT padding', () => {
    const emptyPrimary = buildHeaderBlock([
      'SIMPLE  =                    T',
      'BITPIX  =                    8',
      'NAXIS   =                    0',
    ]);

    // Row size: L(1) + B(1) + I(2) + J(4) + K(8) + 6A(6) + E(4) + 3E(12) + 2D(16) = 54 bytes
    const rowWidth = 54;
    const binHeader = buildHeaderBlock([
      "XTENSION= 'BINTABLE'",
      'BITPIX  =                    8',
      'NAXIS   =                    2',
      `NAXIS1  =                   ${rowWidth}`,
      'NAXIS2  =                    2',
      'PCOUNT  =                   16',
      'GCOUNT  =                    1',
      'TFIELDS =                    9',
      "EXTNAME = 'HEALPIX_PROF'",
      "TTYPE1  = 'FLAG    '",
      "TFORM1  = 'L       '",
      "TTYPE2  = 'QUALITY '",
      "TFORM2  = 'B       '",
      "TTYPE3  = 'SHRT    '",
      "TFORM3  = 'I       '",
      "TTYPE4  = 'HPX_ID  '",
      "TFORM4  = '1J      '",
      "TTYPE5  = 'SOURCEID'",
      "TFORM5  = 'K       '",
      "TTYPE6  = 'LABEL   '",
      "TFORM6  = '6A      '",
      "TTYPE7  = 'DIST_PC '",
      "TFORM7  = 'E       '",
      "TUNIT7  = 'pc      '",
      "TTYPE8  = 'MEAN_VEC'",
      "TFORM8  = '3E      '",
      "TTYPE9  = 'STD_VEC '",
      "TFORM9  = '2D      '",
    ]);

    const rowData = Buffer.alloc(rowWidth * 2 + 16); // includes PCOUNT=16 heap bytes
    // Row 0
    let o = 0;
    rowData.writeUInt8(0x54, o); o += 1; // 'T'
    rowData.writeUInt8(200, o); o += 1;
    rowData.writeInt16BE(-320, o); o += 2;
    rowData.writeInt32BE(123456, o); o += 4;
    rowData.writeBigInt64BE(5853498713190525696n, o); o += 8;
    rowData.write('SOL   ', o, 'ascii'); o += 6;
    rowData.writeFloatBE(125.5, o); o += 4;
    rowData.writeFloatBE(0.1, o); o += 4;
    rowData.writeFloatBE(0.2, o); o += 4;
    rowData.writeFloatBE(0.3, o); o += 4;
    rowData.writeDoubleBE(0.01, o); o += 8;
    rowData.writeDoubleBE(0.02, o); o += 8;

    // Row 1
    rowData.writeUInt8(0x46, o); o += 1; // 'F'
    rowData.writeUInt8(42, o); o += 1;
    rowData.writeInt16BE(15, o); o += 2;
    rowData.writeInt32BE(789, o); o += 4;
    rowData.writeBigInt64BE(42n, o); o += 8;
    rowData.write('VELA\0\0', o, 'ascii'); o += 6;
    rowData.writeFloatBE(410.25, o); o += 4;
    rowData.writeFloatBE(1.5, o); o += 4;
    rowData.writeFloatBE(2.5, o); o += 4;
    rowData.writeFloatBE(3.5, o); o += 4;
    rowData.writeDoubleBE(0.5, o); o += 8;
    rowData.writeDoubleBE(0.75, o);

    // Follow with a trailing IMAGE HDU to confirm PCOUNT=16 block padding advances cleanly!
    const trailingHdu = buildHeaderBlock([
      "XTENSION= 'IMAGE   '",
      'BITPIX  =                    8',
      'NAXIS   =                    1',
      'NAXIS1  =                    2',
      'PCOUNT  =                    0',
      'GCOUNT  =                    1',
      "EXTNAME = 'TAIL    '",
    ]);
    const trailingData = Buffer.from([77, 88]);

    const fileBuf = Buffer.concat([
      emptyPrimary,
      binHeader,
      padDataBlock(rowData),
      trailingHdu,
      padDataBlock(trailingData),
    ]);

    const handle = parseFitsBuffer(fileBuf);
    expect(handle.hdus).toHaveLength(3);
    expect(handle.hdus[1]!.kind).toBe('BINTABLE');
    expect(handle.hdus[2]!.extname).toBe('TAIL');
    expect(Array.from(handle.readImageSlab(2))).toEqual([77, 88]);

    const rows = handle.readBinTableRows(1, 0, 2);
    expect(rows).toHaveLength(2);
    expect(rows[0]!.FLAG).toBe(true);
    expect(rows[0]!.QUALITY).toBe(200);
    expect(rows[0]!.SHRT).toBe(-320);
    expect(rows[0]!.HPX_ID).toBe(123456);
    expect(rows[0]!.SOURCEID).toBe(5853498713190525696n);
    expect(rows[0]!.LABEL).toBe('SOL');
    expect(rows[0]!.DIST_PC).toBeCloseTo(125.5, 5);
    expect(rows[0]!.MEAN_VEC).toBeInstanceOf(Float32Array);
    expect(Array.from(rows[0]!.MEAN_VEC as Float32Array).map((v) => Number(v.toFixed(3)))).toEqual([0.1, 0.2, 0.3]);
    expect(rows[0]!.STD_VEC).toBeInstanceOf(Float64Array);
    expect(Array.from(rows[0]!.STD_VEC as Float64Array)).toEqual([0.01, 0.02]);

    expect(rows[1]!.FLAG).toBe(false);
    expect(rows[1]!.SOURCEID).toBe(42);
    expect(rows[1]!.LABEL).toBe('VELA');

    // Explicit bigint mode keeps safe integers as bigint
    const bigintRows = handle.readBinTableRows(1, 1, 1, { int64Mode: 'bigint' });
    expect(bigintRows[0]!.SOURCEID).toBe(42n);
  });

  it('streams headers, image slabs, and BINTABLE chunks from disk via openFitsFile', () => {
    const emptyPrimary = buildHeaderBlock([
      'SIMPLE  =                    T',
      'BITPIX  =                    8',
      'NAXIS   =                    0',
    ]);
    const hImg = buildHeaderBlock([
      "XTENSION= 'IMAGE   '",
      'BITPIX  =                  -32',
      'NAXIS   =                    1',
      'NAXIS1  =                    6',
      'PCOUNT  =                    0',
      'GCOUNT  =                    1',
    ]);
    const dImg = Buffer.alloc(24);
    for (let i = 0; i < 6; i++) {
      dImg.writeFloatBE(i * 10 + 1.5, i * 4);
    }

    const hBin = buildHeaderBlock([
      "XTENSION= 'BINTABLE'",
      'BITPIX  =                    8',
      'NAXIS   =                    2',
      'NAXIS1  =                    8',
      'NAXIS2  =                    5',
      'PCOUNT  =                    0',
      'GCOUNT  =                    1',
      'TFIELDS =                    2',
      "TTYPE1  = 'IDX     '",
      "TFORM1  = 'J       '",
      "TTYPE2  = 'VAL     '",
      "TFORM2  = 'E       '",
    ]);
    const dBin = Buffer.alloc(40);
    for (let i = 0; i < 5; i++) {
      dBin.writeInt32BE(i + 100, i * 8);
      dBin.writeFloatBE((i + 1) * 0.5, i * 8 + 4);
    }

    const tempPath = path.resolve('/tmp', `starmap-test-fits-${Date.now()}-${Math.random().toString(36).slice(2)}.fits`);
    tempFiles.push(tempPath);
    fs.writeFileSync(tempPath, Buffer.concat([emptyPrimary, hImg, padDataBlock(dImg), hBin, padDataBlock(dBin)]));

    const handle = openFitsFile(tempPath);
    try {
      expect(handle.fd).not.toBeNull();
      expect(handle.hdus).toHaveLength(3);
      const slab = handle.readImageSlab(1, 2, 3);
      expect(Array.from(slab)).toEqual([21.5, 31.5, 41.5]);

      const chunk = handle.readBinTableRows(2, 2, 2);
      expect(chunk).toEqual([
        { IDX: 102, VAL: 1.5 },
        { IDX: 103, VAL: 2.0 },
      ]);
    } finally {
      handle.close();
    }
  });

  it('navigates and reads HDUs past the 2 GiB Node Buffer limit via 64-bit file-descriptor offsets', () => {
    // Primary HDU declares 600,000,000 float32 elements (2.4 GB = 2,400,000,000 bytes, divisible by 2880)
    const bigNaxis1 = 600_000_000;
    const primaryBytes = bigNaxis1 * 4;
    const paddedPrimaryBytes = Math.ceil(primaryBytes / 2880) * 2880;
    const hPrimary = buildHeaderBlock([
      'SIMPLE  =                    T',
      'BITPIX  =                  -32',
      'NAXIS   =                    1',
      `NAXIS1  =            ${bigNaxis1}`,
    ]);

    const hTrailing = buildHeaderBlock([
      "XTENSION= 'BINTABLE'",
      'BITPIX  =                    8',
      'NAXIS   =                    2',
      'NAXIS1  =                    8',
      'NAXIS2  =                    1',
      'PCOUNT  =                    0',
      'GCOUNT  =                    1',
      'TFIELDS =                    2',
      "TTYPE1  = 'HPX     '",
      "TFORM1  = 'J       '",
      "TTYPE2  = 'EXT     '",
      "TFORM2  = 'E       '",
    ]);
    const trailingPayload = Buffer.alloc(2880, 0);
    trailingPayload.writeInt32BE(786431, 0);
    trailingPayload.writeFloatBE(0.425, 4);

    const tempPath = path.resolve('/tmp', `starmap-test-fits-2gib-${Date.now()}-${Math.random().toString(36).slice(2)}.fits`);
    tempFiles.push(tempPath);

    const fd = fs.openSync(tempPath, 'w');
    try {
      fs.writeSync(fd, hPrimary, 0, hPrimary.length, 0);
      const trailingOffset = hPrimary.length + paddedPrimaryBytes;
      expect(trailingOffset).toBeGreaterThan(2_147_483_647);
      fs.writeSync(fd, hTrailing, 0, hTrailing.length, trailingOffset);
      fs.writeSync(fd, trailingPayload, 0, trailingPayload.length, trailingOffset + hTrailing.length);
    } finally {
      fs.closeSync(fd);
    }

    const handle = openFitsFile(tempPath);
    try {
      expect(handle.fileSize).toBeGreaterThan(2_147_483_647);
      expect(handle.hdus).toHaveLength(2);
      expect(handle.hdus[1]!.dataStartOffset).toBeGreaterThan(2_147_483_647);
      const rows = handle.readBinTableRows(1, 0, 1);
      expect(rows[0]!.HPX).toBe(786431);
      expect(rows[0]!.EXT).toBeCloseTo(0.425, 5);
    } finally {
      handle.close();
    }
  });

  it('rejects invalid BITPIX values and BINTABLE headers whose TFORM widths exceed NAXIS1', () => {
    const zeroBitpix = buildHeaderBlock([
      'SIMPLE  =                    T',
      'BITPIX  =                    0',
      'NAXIS   =                    0',
    ]);
    expect(() => parseFitsBuffer(zeroBitpix)).toThrow(/BITPIX/i);

    const invalidBitpix = buildHeaderBlock([
      'SIMPLE  =                    T',
      'BITPIX  =                   12',
      'NAXIS   =                    0',
    ]);
    expect(() => parseFitsBuffer(invalidBitpix)).toThrow(/BITPIX/i);

    const emptyPrimary = buildHeaderBlock([
      'SIMPLE  =                    T',
      'BITPIX  =                    8',
      'NAXIS   =                    0',
    ]);
    const badBinHeader = buildHeaderBlock([
      "XTENSION= 'BINTABLE'",
      'BITPIX  =                    8',
      'NAXIS   =                    2',
      'NAXIS1  =                    4',
      'NAXIS2  =                    1',
      'PCOUNT  =                    0',
      'GCOUNT  =                    1',
      'TFIELDS =                    2',
      "TTYPE1  = 'A       '",
      "TFORM1  = 'J       '",
      "TTYPE2  = 'B       '",
      "TFORM2  = 'E       '",
    ]);
    expect(() =>
      parseFitsBuffer(Buffer.concat([emptyPrimary, badBinHeader, Buffer.alloc(2880, 0)])),
    ).toThrow(/NAXIS1/i);
  });
});
