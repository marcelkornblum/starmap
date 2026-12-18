import fs from 'node:fs';

export interface VotableField {
  name: string;
  id?: string;
  datatype: string;
  arraysize?: string;
  unit?: string;
  ucd?: string;
  nullValue?: string;
}

export interface VotableInfo {
  name: string;
  value: string;
  content: string;
}

export type VotableValue = string | number | boolean | bigint | null | Array<number | null>;
export type VotableRow = Record<string, VotableValue>;

export interface VotableTable {
  name?: string;
  id?: string;
  fields: VotableField[];
  rows: VotableRow[];
}

export interface VotableDocument {
  infos: VotableInfo[];
  fields: VotableField[];
  rows: VotableRow[];
  tables: VotableTable[];
}

const MAX_SAFE_BIGINT = BigInt(Number.MAX_SAFE_INTEGER);
const MIN_SAFE_BIGINT = BigInt(Number.MIN_SAFE_INTEGER);

function decodeXmlEntities(value: string): string {
  if (!value.includes('&')) return value;
  return value.replace(/&(amp|lt|gt|quot|apos|#\d+|#x[0-9a-fA-F]+);/g, (_match, entity: string) => {
    switch (entity) {
      case 'amp':
        return '&';
      case 'lt':
        return '<';
      case 'gt':
        return '>';
      case 'quot':
        return '"';
      case 'apos':
        return "'";
      default: {
        if (entity.startsWith('#x')) {
          return String.fromCodePoint(Number.parseInt(entity.slice(2), 16));
        }
        if (entity.startsWith('#')) {
          return String.fromCodePoint(Number.parseInt(entity.slice(1), 10));
        }
        return `&${entity};`;
      }
    }
  });
}

function parseAttributes(attrText: string): Record<string, string> {
  const attrs: Record<string, string> = {};
  const attrRegex = /([A-Za-z_][\w:.-]*)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
  let match: RegExpExecArray | null = attrRegex.exec(attrText);
  while (match) {
    const key = match[1];
    const val = match[2] ?? match[3] ?? '';
    if (key) {
      attrs[key] = decodeXmlEntities(val);
    }
    match = attrRegex.exec(attrText);
  }
  return attrs;
}

function parseInfosAndCheckErrors(xml: string): VotableInfo[] {
  const infos: VotableInfo[] = [];
  const infoRegex = /<INFO\b([^>]*?)(?:\/>|>([\s\S]*?)<\/INFO>)/gi;
  let match: RegExpExecArray | null = infoRegex.exec(xml);
  while (match) {
    const attrs = parseAttributes(match[1] ?? '');
    const name = attrs.name ?? '';
    const value = attrs.value ?? '';
    const content = decodeXmlEntities((match[2] ?? '').trim());
    infos.push({ name, value, content });

    if (name.toUpperCase() === 'QUERY_STATUS' && value.toUpperCase() === 'ERROR') {
      throw new Error(`VOTable QUERY_STATUS ERROR: ${content || value}`);
    }
    match = infoRegex.exec(xml);
  }
  return infos;
}

function parseFields(tableHeaderSection: string): VotableField[] {
  const fields: VotableField[] = [];
  const fieldRegex = /<FIELD\b([^>]*?)(?:\/>|>([\s\S]*?)<\/FIELD>)/gi;
  let match: RegExpExecArray | null = fieldRegex.exec(tableHeaderSection);
  while (match) {
    const attrs = parseAttributes(match[1] ?? '');
    const inner = match[2] ?? '';
    let nullValue: string | undefined;
    if (inner) {
      const valuesMatch = /<VALUES\b([^>]*?)\/?\s*>/i.exec(inner);
      if (valuesMatch?.[1]) {
        const valAttrs = parseAttributes(valuesMatch[1]);
        nullValue = valAttrs.null;
      }
    }
    const name = attrs.name ?? attrs.ID ?? `col_${fields.length}`;
    fields.push({
      name,
      id: attrs.ID,
      datatype: attrs.datatype ?? 'char',
      arraysize: attrs.arraysize,
      unit: attrs.unit,
      ucd: attrs.ucd,
      nullValue,
    });
    match = fieldRegex.exec(tableHeaderSection);
  }
  return fields;
}

function isNumericDatatype(datatype: string): boolean {
  switch (datatype) {
    case 'float':
    case 'double':
    case 'int':
    case 'short':
    case 'long':
    case 'unsignedByte':
      return true;
    default:
      return false;
  }
}

function parseScalarTextValue(raw: string | null, field: VotableField): VotableValue {
  if (raw === null) return null;
  const trimmed = raw.trim();
  const { datatype, arraysize, nullValue } = field;

  if (nullValue !== undefined && trimmed === nullValue) {
    return null;
  }

  if (datatype === 'char' || datatype === 'unicodeChar') {
    return raw;
  }

  if (trimmed === '' || trimmed.toUpperCase() === 'NULL' || trimmed.toUpperCase() === 'NAN') {
    return null;
  }

  if (datatype === 'boolean') {
    const lower = trimmed.toLowerCase();
    if (lower === 't' || lower === 'true' || lower === '1') return true;
    if (lower === 'f' || lower === 'false' || lower === '0') return false;
    return null;
  }

  if (arraysize && arraysize !== '1' && isNumericDatatype(datatype)) {
    const tokens = trimmed.split(/\s+/);
    return tokens.map((tok) => {
      if (tok === '' || tok.toUpperCase() === 'NULL' || tok.toUpperCase() === 'NAN') return null;
      const num = Number(tok);
      return Number.isNaN(num) ? null : num;
    });
  }

  if (datatype === 'long') {
    if (/^[+-]?\d+$/.test(trimmed)) {
      const big = BigInt(trimmed);
      if (big > MAX_SAFE_BIGINT || big < MIN_SAFE_BIGINT) return big;
      return Number(big);
    }
    return null;
  }

  if (isNumericDatatype(datatype)) {
    const num = Number(trimmed);
    return Number.isNaN(num) ? null : num;
  }

  return trimmed;
}

function parseTableDataRows(tableDataXml: string, fields: VotableField[]): VotableRow[] {
  const rows: VotableRow[] = [];
  const fieldCount = fields.length;
  let pos = 0;
  const len = tableDataXml.length;

  let currentCells: Array<string | null> | null = null;

  while (pos < len) {
    const lt = tableDataXml.indexOf('<', pos);
    if (lt < 0) break;

    if (tableDataXml.startsWith('<!--', lt)) {
      const commentEnd = tableDataXml.indexOf('-->', lt + 4);
      pos = commentEnd >= 0 ? commentEnd + 3 : len;
      continue;
    }

    const gt = tableDataXml.indexOf('>', lt + 1);
    if (gt < 0) break;

    const tagContent = tableDataXml.slice(lt + 1, gt);
    const trimmedTag = tagContent.trim();
    const headUpper = trimmedTag.slice(0, 4).toUpperCase();

    if (headUpper === 'TR' || headUpper.startsWith('TR ')) {
      currentCells = [];
      pos = gt + 1;
      continue;
    }

    if (headUpper === '/TR') {
      if (currentCells !== null) {
        const row: VotableRow = {};
        for (let c = 0; c < fieldCount; c++) {
          const field = fields[c];
          if (!field) continue;
          const cellText = c < currentCells.length ? currentCells[c] ?? null : null;
          row[field.name] = parseScalarTextValue(cellText, field);
        }
        rows.push(row);
        currentCells = null;
      }
      pos = gt + 1;
      continue;
    }

    if (
      headUpper === 'TD' ||
      headUpper === 'TD/' ||
      headUpper.startsWith('TD ') ||
      headUpper.startsWith('TD/')
    ) {
      if (trimmedTag.endsWith('/')) {
        currentCells?.push(null);
        pos = gt + 1;
        continue;
      }

      const closeIdx = findClosingTd(tableDataXml, gt + 1);
      if (closeIdx < 0) {
        pos = gt + 1;
        continue;
      }

      const rawText = tableDataXml.slice(gt + 1, closeIdx);
      currentCells?.push(decodeXmlEntities(rawText));
      const closeGt = tableDataXml.indexOf('>', closeIdx + 4);
      pos = closeGt >= 0 ? closeGt + 1 : len;
      continue;
    }

    pos = gt + 1;
  }

  return rows;
}

function findClosingTd(xml: string, fromIdx: number): number {
  let cursor = fromIdx;
  while (cursor < xml.length) {
    const idx = xml.indexOf('</', cursor);
    if (idx < 0) return -1;
    const tagTwo = xml.slice(idx + 2, idx + 4).toUpperCase();
    if (tagTwo === 'TD') {
      const nextChar = xml[idx + 4];
      if (nextChar === '>' || nextChar === ' ' || nextChar === '\t' || nextChar === '\r' || nextChar === '\n') {
        return idx;
      }
    }
    cursor = idx + 2;
  }
  return -1;
}

interface ParsedArraysize {
  fixedCount: number;
  isVariable: boolean;
}

function parseArraysize(arraysize: string | undefined): ParsedArraysize {
  if (!arraysize || arraysize === '1') {
    return { fixedCount: 1, isVariable: false };
  }
  if (arraysize.endsWith('*')) {
    return { fixedCount: 0, isVariable: true };
  }
  const dims = arraysize.split('x').map((part) => Number.parseInt(part, 10));
  const product = dims.reduce((acc, d) => (Number.isFinite(d) && d > 0 ? acc * d : acc), 1);
  return { fixedCount: Math.max(1, product), isVariable: false };
}

function binaryElementSize(datatype: string): number {
  switch (datatype) {
    case 'boolean':
    case 'bit':
    case 'unsignedByte':
    case 'char':
      return 1;
    case 'short':
    case 'unicodeChar':
      return 2;
    case 'int':
    case 'float':
      return 4;
    case 'long':
    case 'double':
      return 8;
    default:
      return 1;
  }
}

function readBinaryElement(buf: Buffer, offset: number, datatype: string): VotableValue {
  switch (datatype) {
    case 'boolean': {
      const ch = String.fromCharCode(buf.readUInt8(offset)).toUpperCase();
      if (ch === 'T' || ch === '1') return true;
      if (ch === 'F' || ch === '0') return false;
      return null;
    }
    case 'unsignedByte':
      return buf.readUInt8(offset);
    case 'short':
      return buf.readInt16BE(offset);
    case 'int':
      return buf.readInt32BE(offset);
    case 'long': {
      const big = buf.readBigInt64BE(offset);
      if (big > MAX_SAFE_BIGINT || big < MIN_SAFE_BIGINT) return big;
      return Number(big);
    }
    case 'float': {
      const val = buf.readFloatBE(offset);
      return Number.isNaN(val) ? null : val;
    }
    case 'double': {
      const val = buf.readDoubleBE(offset);
      return Number.isNaN(val) ? null : val;
    }
    default:
      return buf.readUInt8(offset);
  }
}

function decodeBinaryRows(streamBuffer: Buffer, fields: VotableField[], isBinary2: boolean): VotableRow[] {
  const rows: VotableRow[] = [];
  const fieldCount = fields.length;
  const nullMaskBytes = isBinary2 ? (fieldCount + 7) >> 3 : 0;
  let offset = 0;

  while (offset < streamBuffer.length) {
    if (offset + nullMaskBytes > streamBuffer.length) break;
    const maskOffset = offset;
    offset += nullMaskBytes;

    const row: VotableRow = {};

    for (let c = 0; c < fieldCount; c++) {
      const field = fields[c];
      if (!field) continue;

      const isNull =
        isBinary2 && ((streamBuffer[maskOffset + (c >> 3)] ?? 0) & (0x80 >> (c & 7))) !== 0;

      const { datatype, arraysize } = field;
      const parsedSize = parseArraysize(arraysize);
      const elemBytes = binaryElementSize(datatype);

      let count: number;
      if (parsedSize.isVariable) {
        if (offset + 4 > streamBuffer.length) {
          throw new Error(
            `Truncated VOTable BINARY stream: cannot read variable-length prefix for field "${field.name}" at offset ${offset}`,
          );
        }
        count = streamBuffer.readInt32BE(offset);
        if (count < 0) {
          throw new Error(
            `Invalid negative variable-length array count (${count}) for field "${field.name}" at offset ${offset}`,
          );
        }
        offset += 4;
      } else {
        count = parsedSize.fixedCount;
      }

      const byteLen = datatype === 'bit' ? Math.ceil(count / 8) : count * elemBytes;
      if (offset + byteLen > streamBuffer.length) {
        throw new Error(
          `Truncated VOTable BINARY stream: field "${field.name}" requires ${byteLen} bytes at offset ${offset} (stream length ${streamBuffer.length})`,
        );
      }

      if (isNull) {
        offset += byteLen;
        row[field.name] = null;
        continue;
      }

      if (datatype === 'char') {
        const str = streamBuffer.toString('utf8', offset, offset + count);
        const nulIdx = str.indexOf('\0');
        row[field.name] = (nulIdx >= 0 ? str.slice(0, nulIdx) : str).trimEnd();
        offset += byteLen;
        continue;
      }

      if (datatype === 'unicodeChar') {
        const chunks: string[] = [];
        for (let i = 0; i < count; i += 4096) {
          const end = Math.min(count, i + 4096);
          const codeUnits: number[] = [];
          for (let j = i; j < end; j++) {
            codeUnits.push(streamBuffer.readUInt16BE(offset + j * 2));
          }
          chunks.push(String.fromCharCode(...codeUnits));
        }
        const str = chunks.join('');
        const nulIdx = str.indexOf('\0');
        row[field.name] = (nulIdx >= 0 ? str.slice(0, nulIdx) : str).trimEnd();
        offset += byteLen;
        continue;
      }

      if (count === 1 && !parsedSize.isVariable && !arraysize) {
        const val = readBinaryElement(streamBuffer, offset, datatype);
        if (field.nullValue !== undefined && String(val) === field.nullValue) {
          row[field.name] = null;
        } else {
          row[field.name] = val;
        }
      } else {
        const arr: Array<number | null> = new Array(count);
        for (let i = 0; i < count; i++) {
          const val = readBinaryElement(streamBuffer, offset + i * elemBytes, datatype);
          arr[i] = typeof val === 'number' ? val : val === null ? null : Number(val);
        }
        row[field.name] = arr;
      }
      offset += byteLen;
    }

    rows.push(row);
  }

  return rows;
}

function parseSingleTable(tableBody: string, tableAttrs: Record<string, string>): VotableTable {
  const dataStartIdx = tableBody.search(/<DATA\b/i);
  const headerPart = dataStartIdx >= 0 ? tableBody.slice(0, dataStartIdx) : tableBody;
  const fields = parseFields(headerPart);

  let rows: VotableRow[] = [];
  if (dataStartIdx >= 0) {
    const dataCloseIdx = tableBody.search(/<\/DATA>/i);
    const dataSection = dataCloseIdx >= 0 ? tableBody.slice(dataStartIdx, dataCloseIdx) : tableBody.slice(dataStartIdx);

    const tdOpenMatch = /<TABLEDATA\b[^>]*>/i.exec(dataSection);
    if (tdOpenMatch) {
      const tdStart = tdOpenMatch.index + tdOpenMatch[0].length;
      const tdEnd = dataSection.search(/<\/TABLEDATA>/i);
      const tdContent = tdEnd >= 0 ? dataSection.slice(tdStart, tdEnd) : dataSection.slice(tdStart);
      rows = parseTableDataRows(tdContent, fields);
    } else {
      const isBinary2 = /<BINARY2\b/i.test(dataSection);
      const isBinary = isBinary2 || /<BINARY\b/i.test(dataSection);
      if (isBinary) {
        const streamMatch = /<STREAM\b([^>]*)>([\s\S]*?)<\/STREAM>/i.exec(dataSection);
        if (streamMatch) {
          const streamAttrs = parseAttributes(streamMatch[1] ?? '');
          const encoding = (streamAttrs.encoding ?? 'base64').toLowerCase();
          if (encoding !== 'base64') {
            throw new Error(`Unsupported VOTable BINARY stream encoding: "${encoding}"`);
          }
          const cleanB64 = (streamMatch[2] ?? '').replace(/\s+/g, '');
          const streamBuf = Buffer.from(cleanB64, 'base64');
          rows = decodeBinaryRows(streamBuf, fields, isBinary2);
        }
      }
    }
  }

  return {
    name: tableAttrs.name,
    id: tableAttrs.ID,
    fields,
    rows,
  };
}

export function parseVotable(xml: string): VotableDocument {
  const infos = parseInfosAndCheckErrors(xml);
  const tables: VotableTable[] = [];

  const openRegex = /<TABLE\b([^>]*)>/gi;
  const closeRegex = /<\/TABLE>/gi;
  let cursor = 0;

  while (cursor < xml.length) {
    openRegex.lastIndex = cursor;
    const openMatch = openRegex.exec(xml);
    if (!openMatch) break;

    const rawAttrs = openMatch[1] ?? '';
    const isSelfClosing = openMatch[0].trimEnd().endsWith('/>');
    const cleanAttrText = isSelfClosing && rawAttrs.endsWith('/') ? rawAttrs.slice(0, -1) : rawAttrs;
    const tableAttrs = parseAttributes(cleanAttrText);

    if (isSelfClosing) {
      tables.push({
        name: tableAttrs.name,
        id: tableAttrs.ID,
        fields: [],
        rows: [],
      });
      cursor = openMatch.index + openMatch[0].length;
      continue;
    }

    const bodyStart = openMatch.index + openMatch[0].length;
    closeRegex.lastIndex = bodyStart;
    const closeMatch = closeRegex.exec(xml);
    const bodyEnd = closeMatch ? closeMatch.index : xml.length;
    const tableBody = xml.slice(bodyStart, bodyEnd);

    tables.push(parseSingleTable(tableBody, tableAttrs));
    cursor = closeMatch ? bodyEnd + closeMatch[0].length : xml.length;
  }

  const firstTable = tables[0];
  return {
    infos,
    fields: firstTable?.fields ?? [],
    rows: firstTable?.rows ?? [],
    tables,
  };
}

export function parseVotableFile(filePath: string): VotableDocument {
  const content = fs.readFileSync(filePath, 'utf8');
  return parseVotable(content);
}
