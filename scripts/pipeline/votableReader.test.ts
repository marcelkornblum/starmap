import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { parseVotable, parseVotableFile } from './votableReader';

describe('votableReader', () => {
  const tempFiles: string[] = [];

  afterEach(() => {
    for (const filePath of tempFiles) {
      if (fs.existsSync(filePath)) {
        fs.unlinkSync(filePath);
      }
    }
    tempFiles.length = 0;
  });

  it('rejects QUERY_STATUS ERROR responses immediately with the error text', () => {
    const errorXml = `<?xml version="1.0" encoding="UTF-8"?>
<VOTABLE version="1.4" xmlns="http://www.ivoa.net/xml/VOTable/v1.3">
  <RESOURCE type="results">
    <INFO value="ERROR" name="QUERY_STATUS">ADQL syntax error near line 1</INFO>
  </RESOURCE>
</VOTABLE>`;
    expect(() => parseVotable(errorXml)).toThrow(/ADQL syntax error near line 1/);
  });

  it('extracts FIELD metadata and decodes TABLEDATA rows with numeric conversions, entities, and NULL/empty/NaN handling', () => {
    const xml = `<?xml version="1.0" encoding="UTF-8"?>
<VOTABLE version="1.3">
  <RESOURCE>
    <INFO name="QUERY_STATUS" value="OK"/>
    <TABLE name="lallement_hpx7">
      <FIELD name="hpx_idx" ID="col1" datatype="int" ucd="pos.healpix"/>
      <FIELD name="ext_density" datatype="double" unit="mag/pc"/>
      <FIELD name="snr" datatype="float"/>
      <FIELD name="flag" datatype="unsignedByte"/>
      <FIELD name="valid" datatype="boolean"/>
      <FIELD name="label" datatype="char" arraysize="*"/>
      <DATA>
        <TABLEDATA>
          <TR>
            <TD>1024</TD>
            <TD>0.00125</TD>
            <TD>NaN</TD>
            <TD>7</TD>
            <TD>true</TD>
            <TD>Gum &amp; Vela</TD>
          </TR>
          <TR>
            <TD>1025</TD>
            <TD/>
            <TD>NULL</TD>
            <TD></TD>
            <TD>0</TD>
            <TD>Cygnus X</TD>
          </TR>
        </TABLEDATA>
      </DATA>
    </TABLE>
  </RESOURCE>
</VOTABLE>`;

    const doc = parseVotable(xml);
    expect(doc.fields).toHaveLength(6);
    expect(doc.fields[0]).toMatchObject({ name: 'hpx_idx', id: 'col1', datatype: 'int', ucd: 'pos.healpix' });
    expect(doc.fields[1]).toMatchObject({ name: 'ext_density', datatype: 'double', unit: 'mag/pc' });
    expect(doc.rows).toHaveLength(2);
    expect(doc.rows[0]).toEqual({
      hpx_idx: 1024,
      ext_density: 0.00125,
      snr: null,
      flag: 7,
      valid: true,
      label: 'Gum & Vela',
    });
    expect(doc.rows[1]).toEqual({
      hpx_idx: 1025,
      ext_density: null,
      snr: null,
      flag: null,
      valid: false,
      label: 'Cygnus X',
    });
  });

  it('decodes BINARY base64 big-endian rows with fixed and variable-length fields', () => {
    // Fields: short(2) + int(4) + float(4) + double(8) + char[4](4) + float[2](8) = 30 bytes per row
    const row0 = Buffer.alloc(30);
    row0.writeInt16BE(-12, 0);
    row0.writeInt32BE(987654, 2);
    row0.writeFloatBE(3.5, 6);
    row0.writeDoubleBE(1.25, 10);
    row0.write('ORI ', 18, 'ascii');
    row0.writeFloatBE(0.4, 22);
    row0.writeFloatBE(0.8, 26);

    const row1 = Buffer.alloc(30);
    row1.writeInt16BE(45, 0);
    row1.writeInt32BE(12, 2);
    row1.writeFloatBE(Number.NaN, 6);
    row1.writeDoubleBE(-2.5, 10);
    row1.write('TAUR', 18, 'ascii');
    row1.writeFloatBE(1.1, 22);
    row1.writeFloatBE(2.2, 26);

    const b64 = Buffer.concat([row0, row1]).toString('base64');
    const xml = `<VOTABLE version="1.2"><RESOURCE><TABLE>
      <FIELD name="s" datatype="short"/>
      <FIELD name="i" datatype="int"/>
      <FIELD name="f" datatype="float"/>
      <FIELD name="d" datatype="double"/>
      <FIELD name="c" datatype="char" arraysize="4"/>
      <FIELD name="vec" datatype="float" arraysize="2"/>
      <DATA><BINARY><STREAM encoding="base64">${b64}</STREAM></BINARY></DATA>
    </TABLE></RESOURCE></VOTABLE>`;

    const doc = parseVotable(xml);
    expect(doc.rows).toHaveLength(2);
    expect(doc.rows[0]!.s).toBe(-12);
    expect(doc.rows[0]!.i).toBe(987654);
    expect(doc.rows[0]!.f).toBeCloseTo(3.5, 6);
    expect(doc.rows[0]!.d).toBeCloseTo(1.25, 12);
    expect(doc.rows[0]!.c).toBe('ORI');
    expect((doc.rows[0]!.vec as number[]).map((v) => Number(v.toFixed(2)))).toEqual([0.4, 0.8]);

    expect(doc.rows[1]!.f).toBeNull();
    expect(doc.rows[1]!.c).toBe('TAUR');
  });

  it('decodes BINARY2 base64 rows respecting MSB-first null-bitmask prefix bytes', () => {
    // 9 fields => 2 null-bitmask bytes per row: (9 + 7) >> 3 = 2
    // Fields: ubyte(1), short(2), int(4), long(8), float(4), double(8), bool(1), char[3](3), varstr(char*)
    const mkRow = (
      nullMask0: number,
      nullMask1: number,
      varStr: string | null,
      uByte: number,
      longVal: bigint,
      fltVal: number,
    ): Buffer => {
      const strBytes = varStr === null ? Buffer.alloc(0) : Buffer.from(varStr, 'utf8');
      const fixedLen = 2 + 1 + 2 + 4 + 8 + 4 + 8 + 1 + 3;
      const buf = Buffer.alloc(fixedLen + 4 + strBytes.length);
      buf.writeUInt8(nullMask0, 0);
      buf.writeUInt8(nullMask1, 1);
      buf.writeUInt8(uByte, 2);
      buf.writeInt16BE(7, 3);
      buf.writeInt32BE(99, 5);
      buf.writeBigInt64BE(longVal, 9);
      buf.writeFloatBE(fltVal, 17);
      buf.writeDoubleBE(4.5, 21);
      buf.write('T', 29, 'ascii');
      buf.write('LIC', 30, 'ascii');
      if (varStr === null) {
        buf.writeInt32BE(0, 33);
      } else {
        buf.writeInt32BE(strBytes.length, 33);
        strBytes.copy(buf, 37);
      }
      return buf;
    };

    // Row 0: field 2 (int -> bit 5 = 0x20 of byte 0) and field 8 (varstr -> bit 7 = 0x80 of byte 1) are null
    const r0 = mkRow(0x20, 0x80, null, 250, 12345n, 2.25);
    // Row 1: field 0 (ubyte -> bit 7 = 0x80 of byte 0) is null, varstr = "Sco-Cen"
    const r1 = mkRow(0x80, 0x00, 'Sco-Cen', 99, 9007199254740999n, 6.5);

    const b64 = Buffer.concat([r0, r1]).toString('base64');
    const xml = `<VOTABLE version="1.4"><RESOURCE><TABLE>
      <FIELD name="f0" datatype="unsignedByte"/>
      <FIELD name="f1" datatype="short"/>
      <FIELD name="f2" datatype="int"/>
      <FIELD name="f3" datatype="long"/>
      <FIELD name="f4" datatype="float"/>
      <FIELD name="f5" datatype="double"/>
      <FIELD name="f6" datatype="boolean"/>
      <FIELD name="f7" datatype="char" arraysize="3"/>
      <FIELD name="f8" datatype="char" arraysize="*"/>
      <DATA><BINARY2><STREAM encoding="base64">${b64}</STREAM></BINARY2></DATA>
    </TABLE></RESOURCE></VOTABLE>`;

    const doc = parseVotable(xml);
    expect(doc.rows).toHaveLength(2);
    expect(doc.rows[0]).toEqual({
      f0: 250,
      f1: 7,
      f2: null,
      f3: 12345,
      f4: 2.25,
      f5: 4.5,
      f6: true,
      f7: 'LIC',
      f8: null,
    });
    expect(doc.rows[1]).toEqual({
      f0: null,
      f1: 7,
      f2: 99,
      f3: 9007199254740999n,
      f4: 6.5,
      f5: 4.5,
      f6: true,
      f7: 'LIC',
      f8: 'Sco-Cen',
    });
  });

  it('parses large TABLEDATA streams cleanly without catastrophic backtracking and reads from disk', () => {
    const rowCount = 25000;
    const parts: string[] = [
      '<VOTABLE version="1.3"><RESOURCE><TABLE><FIELD name="ipix" datatype="int"/><FIELD name="val" datatype="float"/><DATA><TABLEDATA>',
    ];
    for (let i = 0; i < rowCount; i++) {
      parts.push(`<TR><TD>${i}</TD><TD>${(i * 0.001).toFixed(3)}</TD></TR>`);
    }
    parts.push('</TABLEDATA></DATA></TABLE></RESOURCE></VOTABLE>');

    const tempPath = path.resolve('/tmp', `starmap-test-vot-${Date.now()}-${Math.random().toString(36).slice(2)}.vot`);
    tempFiles.push(tempPath);
    fs.writeFileSync(tempPath, parts.join('\n'), 'utf8');

    const start = performance.now();
    const doc = parseVotableFile(tempPath);
    const elapsedMs = performance.now() - start;

    expect(doc.rows).toHaveLength(rowCount);
    expect(doc.rows[24999]!.ipix).toBe(24999);
    expect(doc.rows[24999]!.val).toBeCloseTo(24.999, 3);
    expect(elapsedMs).toBeLessThan(1500);
  });

  it('rejects truncated or negative BINARY variable-length arrays and decodes large unicodeChar strings without stack overflow', () => {
    const truncatedPrefix = Buffer.from([0x00, 0x01]).toString('base64');
    const xmlTruncPrefix = `<VOTABLE version="1.3"><RESOURCE><TABLE><FIELD name="s" datatype="char" arraysize="*"/><DATA><BINARY><STREAM encoding="base64">${truncatedPrefix}</STREAM></BINARY></DATA></TABLE></RESOURCE></VOTABLE>`;
    expect(() => parseVotable(xmlTruncPrefix)).toThrow(/truncated/i);

    const negBuf = Buffer.alloc(4);
    negBuf.writeInt32BE(-5, 0);
    const xmlNeg = `<VOTABLE version="1.3"><RESOURCE><TABLE><FIELD name="s" datatype="char" arraysize="*"/><DATA><BINARY><STREAM encoding="base64">${negBuf.toString('base64')}</STREAM></BINARY></DATA></TABLE></RESOURCE></VOTABLE>`;
    expect(() => parseVotable(xmlNeg)).toThrow(/negative/i);

    const truncPayload = Buffer.alloc(6);
    truncPayload.writeInt32BE(10, 0);
    truncPayload.write('ab', 4, 'ascii');
    const xmlTruncPayload = `<VOTABLE version="1.3"><RESOURCE><TABLE><FIELD name="s" datatype="char" arraysize="*"/><DATA><BINARY><STREAM encoding="base64">${truncPayload.toString('base64')}</STREAM></BINARY></DATA></TABLE></RESOURCE></VOTABLE>`;
    expect(() => parseVotable(xmlTruncPayload)).toThrow(/truncated/i);

    const charCount = 120_000;
    const unicodeBuf = Buffer.alloc(4 + charCount * 2);
    unicodeBuf.writeInt32BE(charCount, 0);
    for (let i = 0; i < charCount; i++) {
      unicodeBuf.writeUInt16BE(0x0041 + (i % 26), 4 + i * 2);
    }
    const xmlUnicode = `<VOTABLE version="1.3"><RESOURCE><TABLE><FIELD name="u" datatype="unicodeChar" arraysize="*"/><DATA><BINARY><STREAM encoding="base64">${unicodeBuf.toString('base64')}</STREAM></BINARY></DATA></TABLE></RESOURCE></VOTABLE>`;
    const docUnicode = parseVotable(xmlUnicode);
    expect(docUnicode.rows).toHaveLength(1);
    expect(typeof docUnicode.rows[0]!.u).toBe('string');
    expect((docUnicode.rows[0]!.u as string).length).toBe(charCount);
  });

  it('parses self-closing <TABLE .../> elements as empty tables without swallowing subsequent tables', () => {
    const xml = `<VOTABLE version="1.3"><RESOURCE>
      <TABLE name="empty_tbl"/>
      <TABLE name="second_tbl">
        <FIELD name="id" datatype="int"/>
        <DATA><TABLEDATA><TR><TD>42</TD></TR></TABLEDATA></DATA>
      </TABLE>
    </RESOURCE></VOTABLE>`;
    const doc = parseVotable(xml);
    expect(doc.tables).toHaveLength(2);
    expect(doc.tables[0]).toEqual({ name: 'empty_tbl', id: undefined, fields: [], rows: [] });
    expect(doc.tables[1]!.name).toBe('second_tbl');
    expect(doc.tables[1]!.rows).toEqual([{ id: 42 }]);
  });
});
