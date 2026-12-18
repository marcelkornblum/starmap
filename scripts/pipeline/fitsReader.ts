import fs from 'node:fs';

const FITS_BLOCK_SIZE = 2880;
const FITS_CARD_SIZE = 80;
const MAX_READ_CHUNK_BYTES = 16 * 1024 * 1024;
const MAX_SAFE_BIGINT = BigInt(Number.MAX_SAFE_INTEGER);
const MIN_SAFE_BIGINT = BigInt(Number.MIN_SAFE_INTEGER);
const VALID_FITS_BITPIX = new Set([8, 16, 32, 64, -32, -64]);

export type FitsHeaderValue = string | number | boolean;
export type FitsScalarValue = string | number | boolean | bigint | null;
export type FitsTypedVector =
  | Uint8Array
  | Int16Array
  | Int32Array
  | Float32Array
  | Float64Array
  | BigInt64Array
  | boolean[];
export type FitsCellValue = FitsScalarValue | FitsTypedVector;
export type FitsBinTableTypeCode = 'L' | 'B' | 'I' | 'J' | 'K' | 'A' | 'E' | 'D' | 'X';

export interface FitsBinTableColumn {
  index: number;
  name: string;
  tform: string;
  repeat: number;
  typeCode: FitsBinTableTypeCode;
  byteSize: number;
  unit?: string;
  tscal: number;
  tzero: number;
}

export interface FitsHduInfo {
  index: number;
  kind: 'PRIMARY' | 'IMAGE' | 'BINTABLE' | 'OTHER';
  extname?: string;
  bitpix: number;
  naxis: number;
  naxes: number[];
  bscale: number;
  bzero: number;
  pcount: number;
  gcount: number;
  headerStartOffset: number;
  dataStartOffset: number;
  rawDataBytes: number;
  paddedDataBytes: number;
  headers: Record<string, FitsHeaderValue>;
  columns?: FitsBinTableColumn[];
}

export interface FitsReadOptions {
  int64Mode?: 'auto' | 'bigint';
}

export interface FitsHandle {
  fd: number | null;
  fileSize: number;
  hdus: FitsHduInfo[];
  readImageSlab(hduIndex: number, startElement?: number, elementCount?: number): Float64Array;
  readBinTableRows(
    hduIndex: number,
    startRow?: number,
    rowCount?: number,
    options?: FitsReadOptions,
  ): Array<Record<string, FitsCellValue>>;
  close(): void;
}

interface FitsByteSource {
  size: number;
  readAt(offset: number, length: number): Buffer;
  close(): void;
}

function createBufferSource(buffer: Buffer): FitsByteSource {
  return {
    size: buffer.length,
    readAt(offset: number, length: number): Buffer {
      if (offset < 0 || length < 0 || offset + length > buffer.length) {
        throw new RangeError(`FITS read out of bounds: offset=${offset}, length=${length}, size=${buffer.length}`);
      }
      return buffer.subarray(offset, offset + length);
    },
    close() {
      // No-op for in-memory buffers
    },
  };
}

function createFdSource(filePath: string): { fd: number; source: FitsByteSource } {
  const fd = fs.openSync(filePath, 'r');
  let closed = false;
  const stats = fs.fstatSync(fd);
  const size = stats.size;

  return {
    fd,
    source: {
      size,
      readAt(offset: number, length: number): Buffer {
        if (closed) {
          throw new Error('Cannot read from a closed FITS file descriptor');
        }
        if (offset < 0 || length < 0 || offset + length > size) {
          throw new RangeError(`FITS FD read out of bounds: offset=${offset}, length=${length}, size=${size}`);
        }
        if (length === 0) {
          return Buffer.alloc(0);
        }
        const out = Buffer.allocUnsafe(length);
        let filled = 0;
        while (filled < length) {
          const toRead = Math.min(MAX_READ_CHUNK_BYTES, length - filled);
          const bytesRead = fs.readSync(fd, out, filled, toRead, offset + filled);
          if (bytesRead <= 0) {
            throw new Error(`Unexpected EOF while reading FITS file at offset ${offset + filled}`);
          }
          filled += bytesRead;
        }
        return out;
      },
      close() {
        if (!closed) {
          closed = true;
          fs.closeSync(fd);
        }
      },
    },
  };
}

function parseCardValue(rawValueArea: string): FitsHeaderValue | null {
  const trimmedStart = rawValueArea.trimStart();
  if (trimmedStart.length === 0) return null;

  if (trimmedStart.startsWith("'")) {
    let parsed = '';
    let i = 1;
    while (i < trimmedStart.length) {
      const ch = trimmedStart[i];
      if (ch === "'") {
        if (i + 1 < trimmedStart.length && trimmedStart[i + 1] === "'") {
          parsed += "'";
          i += 2;
          continue;
        }
        return parsed.trimEnd();
      }
      parsed += ch;
      i++;
    }
    return parsed.trimEnd();
  }

  const slashIdx = trimmedStart.indexOf('/');
  const token = (slashIdx >= 0 ? trimmedStart.slice(0, slashIdx) : trimmedStart).trim();
  if (token.length === 0) return null;

  if (token === 'T') return true;
  if (token === 'F') return false;

  const normalizedNumeric = token.replace(/[dD]/g, 'e');
  const num = Number(normalizedNumeric);
  if (Number.isFinite(num)) {
    return num;
  }

  return token;
}

function isFitsBinTableTypeCode(value: string): value is FitsBinTableTypeCode {
  switch (value) {
    case 'L':
    case 'B':
    case 'I':
    case 'J':
    case 'K':
    case 'A':
    case 'E':
    case 'D':
    case 'X':
      return true;
    default:
      return false;
  }
}

function parseTform(tform: string): { repeat: number; typeCode: FitsBinTableTypeCode; byteSize: number } {
  const match = /^\s*(\d*)([LBIJKAEDX])/.exec(tform.toUpperCase());
  const rawTypeCode = match?.[2];
  if (!match || !rawTypeCode || !isFitsBinTableTypeCode(rawTypeCode)) {
    throw new Error(`Unsupported FITS BINTABLE TFORM: "${tform}"`);
  }
  const repeat = match[1] ? Number.parseInt(match[1], 10) : 1;
  const typeCode = rawTypeCode;

  let byteSize: number;
  switch (typeCode) {
    case 'L':
    case 'B':
    case 'A':
      byteSize = repeat;
      break;
    case 'X':
      byteSize = Math.ceil(repeat / 8);
      break;
    case 'I':
      byteSize = repeat * 2;
      break;
    case 'J':
    case 'E':
      byteSize = repeat * 4;
      break;
    case 'K':
    case 'D':
      byteSize = repeat * 8;
      break;
  }

  return { repeat, typeCode, byteSize };
}

function getNumberHeader(headers: Record<string, FitsHeaderValue>, key: string, fallback: number): number {
  const val = headers[key];
  return typeof val === 'number' && Number.isFinite(val) ? val : fallback;
}

function getStringHeader(headers: Record<string, FitsHeaderValue>, key: string): string | undefined {
  const val = headers[key];
  return typeof val === 'string' ? val : undefined;
}

function buildBinTableColumns(headers: Record<string, FitsHeaderValue>): FitsBinTableColumn[] {
  const tfields = Math.max(0, Math.trunc(getNumberHeader(headers, 'TFIELDS', 0)));
  const columns: FitsBinTableColumn[] = [];

  for (let idx = 1; idx <= tfields; idx++) {
    const tform = getStringHeader(headers, `TFORM${idx}`);
    if (!tform) {
      throw new Error(`Missing TFORM${idx} in FITS BINTABLE header`);
    }
    const { repeat, typeCode, byteSize } = parseTform(tform);
    const name = getStringHeader(headers, `TTYPE${idx}`) ?? `col_${idx}`;
    const unit = getStringHeader(headers, `TUNIT${idx}`);
    const tscal = getNumberHeader(headers, `TSCAL${idx}`, 1);
    const tzero = getNumberHeader(headers, `TZERO${idx}`, 0);

    columns.push({
      index: idx,
      name,
      tform,
      repeat,
      typeCode,
      byteSize,
      unit,
      tscal,
      tzero,
    });
  }

  return columns;
}

function scanHdus(source: FitsByteSource): FitsHduInfo[] {
  const hdus: FitsHduInfo[] = [];
  let offset = 0;

  while (offset < source.size) {
    if (offset + FITS_BLOCK_SIZE > source.size) {
      if (hdus.length === 0) {
        throw new Error('Invalid FITS input: truncated primary header (< 2880 bytes)');
      }
      break;
    }

    const headerStartOffset = offset;
    const headers: Record<string, FitsHeaderValue> = {};
    let foundEnd = false;
    let lastStringKey: string | null = null;

    while (!foundEnd) {
      if (offset + FITS_BLOCK_SIZE > source.size) {
        throw new Error(`Unexpected EOF while scanning FITS header at offset ${offset}`);
      }
      const block = source.readAt(offset, FITS_BLOCK_SIZE);
      offset += FITS_BLOCK_SIZE;

      for (let cardStart = 0; cardStart < FITS_BLOCK_SIZE; cardStart += FITS_CARD_SIZE) {
        const card = block.toString('ascii', cardStart, cardStart + FITS_CARD_SIZE);
        const keyword = card.slice(0, 8).trimEnd();

        if (keyword === 'END') {
          foundEnd = true;
          break;
        }

        if (keyword === 'CONTINUE' && lastStringKey && card.slice(8, 10) === '  ') {
          const contVal = parseCardValue(card.slice(10));
          const prev = headers[lastStringKey];
          if (typeof prev === 'string' && typeof contVal === 'string') {
            headers[lastStringKey] = `${prev.replace(/&$/, '')}${contVal}`;
          }
          continue;
        }

        lastStringKey = null;
        if (keyword === '' || keyword === 'COMMENT' || keyword === 'HISTORY') {
          continue;
        }
        if (card.slice(8, 10) !== '= ') {
          continue;
        }

        const value = parseCardValue(card.slice(10));
        if (value !== null) {
          headers[keyword] = value;
          if (typeof value === 'string') {
            lastStringKey = keyword;
          }
        }
      }
    }

    const hduIndex = hdus.length;
    if (hduIndex === 0 && headers.SIMPLE !== true) {
      throw new Error('Invalid FITS file: Primary HDU must specify SIMPLE = T');
    }

    const xtension = getStringHeader(headers, 'XTENSION');
    let kind: FitsHduInfo['kind'];
    if (hduIndex === 0) {
      kind = 'PRIMARY';
    } else if (xtension === 'IMAGE') {
      kind = 'IMAGE';
    } else if (xtension === 'BINTABLE') {
      kind = 'BINTABLE';
    } else {
      kind = 'OTHER';
    }

    const rawBitpix = headers.BITPIX;
    const bitpix = rawBitpix === undefined ? 8 : typeof rawBitpix === 'number' ? rawBitpix : Number.NaN;
    if (!VALID_FITS_BITPIX.has(bitpix)) {
      throw new Error(`Invalid FITS BITPIX value in HDU ${hduIndex}: ${String(rawBitpix)}`);
    }
    const naxis = Math.max(0, Math.trunc(getNumberHeader(headers, 'NAXIS', 0)));
    const naxes: number[] = [];
    for (let ax = 1; ax <= naxis; ax++) {
      naxes.push(Math.max(0, Math.trunc(getNumberHeader(headers, `NAXIS${ax}`, 0))));
    }

    const bscale = getNumberHeader(headers, 'BSCALE', 1);
    const bzero = getNumberHeader(headers, 'BZERO', 0);
    const pcount = Math.max(0, Math.trunc(getNumberHeader(headers, 'PCOUNT', 0)));
    const gcount = Math.max(1, Math.trunc(getNumberHeader(headers, 'GCOUNT', 1)));
    const extname = getStringHeader(headers, 'EXTNAME');

    const axisProduct = naxis === 0 ? 0 : naxes.reduce((acc, dim) => acc * dim, 1);
    const elemBytes = Math.abs(bitpix) / 8;
    const rawDataBytes =
      kind === 'BINTABLE'
        ? gcount * (pcount + axisProduct)
        : elemBytes * gcount * (pcount + (naxis === 0 ? 0 : axisProduct));
    const paddedDataBytes =
      rawDataBytes === 0 ? 0 : Math.ceil(rawDataBytes / FITS_BLOCK_SIZE) * FITS_BLOCK_SIZE;

    const columns = kind === 'BINTABLE' ? buildBinTableColumns(headers) : undefined;
    if (columns) {
      const rowWidth = naxes[0] ?? 0;
      const totalColumnBytes = columns.reduce((sum, col) => sum + col.byteSize, 0);
      if (totalColumnBytes > rowWidth) {
        throw new Error(
          `FITS BINTABLE HDU ${hduIndex} column byte size sum (${totalColumnBytes}) exceeds NAXIS1 (${rowWidth})`,
        );
      }
    }

    hdus.push({
      index: hduIndex,
      kind,
      extname,
      bitpix,
      naxis,
      naxes,
      bscale,
      bzero,
      pcount,
      gcount,
      headerStartOffset,
      dataStartOffset: offset,
      rawDataBytes,
      paddedDataBytes,
      headers,
      columns,
    });

    offset += paddedDataBytes;
  }

  return hdus;
}

function decodeImageElement(buf: Buffer, byteOffset: number, bitpix: number): number {
  switch (bitpix) {
    case 8:
      return buf.readUInt8(byteOffset);
    case 16:
      return buf.readInt16BE(byteOffset);
    case 32:
      return buf.readInt32BE(byteOffset);
    case 64:
      return Number(buf.readBigInt64BE(byteOffset));
    case -32:
      return buf.readFloatBE(byteOffset);
    case -64:
      return buf.readDoubleBE(byteOffset);
    default:
      throw new Error(`Unsupported FITS BITPIX: ${bitpix}`);
  }
}

function decodeInt64Scalar(val: bigint, tscal: number, tzero: number, int64Mode: 'auto' | 'bigint'): number | bigint {
  if (tscal !== 1 || tzero !== 0) {
    return tscal * Number(val) + tzero;
  }
  if (int64Mode === 'bigint' || val > MAX_SAFE_BIGINT || val < MIN_SAFE_BIGINT) {
    return val;
  }
  return Number(val);
}

function decodeBinTableCell(
  buf: Buffer,
  offset: number,
  col: FitsBinTableColumn,
  int64Mode: 'auto' | 'bigint',
): FitsCellValue {
  const { repeat, typeCode, tscal, tzero } = col;
  const hasScale = tscal !== 1 || tzero !== 0;

  if (typeCode === 'X') {
    const byteCount = Math.ceil(repeat / 8);
    const out = new Uint8Array(byteCount);
    buf.copy(out, 0, offset, offset + byteCount);
    return out;
  }

  if (typeCode === 'A') {
    if (repeat === 0) return '';
    const raw = buf.toString('ascii', offset, offset + repeat);
    const nulIdx = raw.indexOf('\0');
    return (nulIdx >= 0 ? raw.slice(0, nulIdx) : raw).trimEnd();
  }

  if (typeCode === 'L') {
    if (repeat === 1) {
      return buf.readUInt8(offset) === 0x54;
    }
    const out: boolean[] = new Array<boolean>(repeat);
    for (let i = 0; i < repeat; i++) {
      out[i] = buf.readUInt8(offset + i) === 0x54;
    }
    return out;
  }

  if (repeat === 1) {
    switch (typeCode) {
      case 'B': {
        const raw = buf.readUInt8(offset);
        return hasScale ? tscal * raw + tzero : raw;
      }
      case 'I': {
        const raw = buf.readInt16BE(offset);
        return hasScale ? tscal * raw + tzero : raw;
      }
      case 'J': {
        const raw = buf.readInt32BE(offset);
        return hasScale ? tscal * raw + tzero : raw;
      }
      case 'K':
        return decodeInt64Scalar(buf.readBigInt64BE(offset), tscal, tzero, int64Mode);
      case 'E': {
        const raw = buf.readFloatBE(offset);
        return hasScale ? tscal * raw + tzero : raw;
      }
      case 'D': {
        const raw = buf.readDoubleBE(offset);
        return hasScale ? tscal * raw + tzero : raw;
      }
    }
  }

  switch (typeCode) {
    case 'B': {
      if (hasScale) {
        const out = new Float64Array(repeat);
        for (let i = 0; i < repeat; i++) out[i] = tscal * buf.readUInt8(offset + i) + tzero;
        return out;
      }
      const out = new Uint8Array(repeat);
      buf.copy(out, 0, offset, offset + repeat);
      return out;
    }
    case 'I': {
      if (hasScale) {
        const out = new Float64Array(repeat);
        for (let i = 0; i < repeat; i++) out[i] = tscal * buf.readInt16BE(offset + i * 2) + tzero;
        return out;
      }
      const out = new Int16Array(repeat);
      for (let i = 0; i < repeat; i++) out[i] = buf.readInt16BE(offset + i * 2);
      return out;
    }
    case 'J': {
      if (hasScale) {
        const out = new Float64Array(repeat);
        for (let i = 0; i < repeat; i++) out[i] = tscal * buf.readInt32BE(offset + i * 4) + tzero;
        return out;
      }
      const out = new Int32Array(repeat);
      for (let i = 0; i < repeat; i++) out[i] = buf.readInt32BE(offset + i * 4);
      return out;
    }
    case 'K': {
      if (hasScale) {
        const out = new Float64Array(repeat);
        for (let i = 0; i < repeat; i++) out[i] = tscal * Number(buf.readBigInt64BE(offset + i * 8)) + tzero;
        return out;
      }
      const out = new BigInt64Array(repeat);
      for (let i = 0; i < repeat; i++) out[i] = buf.readBigInt64BE(offset + i * 8);
      return out;
    }
    case 'E': {
      const out = new Float32Array(repeat);
      for (let i = 0; i < repeat; i++) {
        const raw = buf.readFloatBE(offset + i * 4);
        out[i] = hasScale ? tscal * raw + tzero : raw;
      }
      return out;
    }
    case 'D': {
      const out = new Float64Array(repeat);
      for (let i = 0; i < repeat; i++) {
        const raw = buf.readDoubleBE(offset + i * 8);
        out[i] = hasScale ? tscal * raw + tzero : raw;
      }
      return out;
    }
  }
}

function createFitsHandle(fd: number | null, source: FitsByteSource): FitsHandle {
  const hdus = scanHdus(source);

  function getHdu(hduIndex: number): FitsHduInfo {
    const hdu = hdus[hduIndex];
    if (!hdu) {
      throw new RangeError(`FITS HDU index out of range: ${hduIndex} (available: ${hdus.length})`);
    }
    return hdu;
  }

  return {
    fd,
    fileSize: source.size,
    hdus,
    readImageSlab(hduIndex: number, startElement = 0, elementCount?: number): Float64Array {
      const hdu = getHdu(hduIndex);
      if (hdu.kind !== 'PRIMARY' && hdu.kind !== 'IMAGE') {
        throw new Error(`HDU ${hduIndex} is ${hdu.kind}, not an IMAGE/PRIMARY HDU`);
      }
      const totalElements = hdu.naxis === 0 ? 0 : hdu.naxes.reduce((acc, d) => acc * d, 1);
      if (startElement < 0 || startElement > totalElements) {
        throw new RangeError(`startElement ${startElement} out of range [0, ${totalElements}]`);
      }
      const count = elementCount ?? totalElements - startElement;
      if (count < 0 || startElement + count > totalElements) {
        throw new RangeError(`elementCount ${count} exceeds available elements (${totalElements - startElement})`);
      }
      if (count === 0) return new Float64Array(0);

      const elemBytes = Math.abs(hdu.bitpix) / 8;
      const out = new Float64Array(count);
      const maxElemsPerChunk = Math.max(1, Math.floor(MAX_READ_CHUNK_BYTES / elemBytes));
      const { bscale, bzero, bitpix } = hdu;

      let done = 0;
      while (done < count) {
        const batchElems = Math.min(maxElemsPerChunk, count - done);
        const byteOffset = hdu.dataStartOffset + (startElement + done) * elemBytes;
        const buf = source.readAt(byteOffset, batchElems * elemBytes);
        for (let i = 0; i < batchElems; i++) {
          const raw = decodeImageElement(buf, i * elemBytes, bitpix);
          out[done + i] = bscale * raw + bzero;
        }
        done += batchElems;
      }

      return out;
    },

    readBinTableRows(
      hduIndex: number,
      startRow = 0,
      rowCount?: number,
      options?: FitsReadOptions,
    ): Array<Record<string, FitsCellValue>> {
      const hdu = getHdu(hduIndex);
      if (hdu.kind !== 'BINTABLE' || !hdu.columns) {
        throw new Error(`HDU ${hduIndex} is ${hdu.kind}, not a BINTABLE HDU`);
      }
      const rowWidth = hdu.naxes[0] ?? 0;
      const totalColumnBytes = hdu.columns.reduce((sum, col) => sum + col.byteSize, 0);
      if (totalColumnBytes > rowWidth) {
        throw new Error(
          `FITS BINTABLE HDU ${hduIndex} column byte size sum (${totalColumnBytes}) exceeds NAXIS1 (${rowWidth})`,
        );
      }
      const totalRows = hdu.naxes[1] ?? 0;
      if (startRow < 0 || startRow > totalRows) {
        throw new RangeError(`startRow ${startRow} out of range [0, ${totalRows}]`);
      }
      const count = rowCount ?? totalRows - startRow;
      if (count < 0 || startRow + count > totalRows) {
        throw new RangeError(`rowCount ${count} exceeds available rows (${totalRows - startRow})`);
      }
      if (count === 0 || rowWidth === 0) return [];

      const int64Mode = options?.int64Mode ?? 'auto';
      const rows: Array<Record<string, FitsCellValue>> = new Array(count);
      const maxRowsPerChunk = Math.max(1, Math.floor(MAX_READ_CHUNK_BYTES / rowWidth));

      let done = 0;
      while (done < count) {
        const batchRows = Math.min(maxRowsPerChunk, count - done);
        const byteOffset = hdu.dataStartOffset + (startRow + done) * rowWidth;
        const buf = source.readAt(byteOffset, batchRows * rowWidth);

        for (let r = 0; r < batchRows; r++) {
          const rowBase = r * rowWidth;
          let colOffset = rowBase;
          const record: Record<string, FitsCellValue> = {};
          for (const col of hdu.columns) {
            record[col.name] = decodeBinTableCell(buf, colOffset, col, int64Mode);
            colOffset += col.byteSize;
          }
          rows[done + r] = record;
        }
        done += batchRows;
      }

      return rows;
    },

    close() {
      source.close();
    },
  };
}

export function parseFitsBuffer(buffer: Buffer): FitsHandle {
  return createFitsHandle(null, createBufferSource(buffer));
}

export function openFitsFile(filePath: string): FitsHandle {
  const { fd, source } = createFdSource(filePath);
  try {
    return createFitsHandle(fd, source);
  } catch (err) {
    source.close();
    throw err;
  }
}
