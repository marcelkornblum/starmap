import zlib from 'node:zlib';
import { DEG_TO_RAD } from '../../src/config/galacticConstants';

const TAR_BLOCK_SIZE = 512;

export interface TarEntry {
  name: string;
  type: 'file' | 'directory' | 'other';
  size: number;
  data: Buffer;
}

export interface RedfieldClicCloud {
  code: string;
  name: string;
  v0Kms: number | null;
  v0ErrKms: number | null;
  l0Deg: number;
  b0Deg: number;
  centerLDeg: number;
  centerBDeg: number;
  distancePc: number;
  distanceUpperLimitPc: number | null;
  projectedAreaDeg2: number | null;
  solidAngleSr: number | null;
  temperatureK: number | null;
  turbulentVelocityKms: number | null;
  nSightlines: number | null;
  chiSq: number | null;
  positionGalacticPc: [number, number, number];
  semiAxesPc: [number, number, number];
}

function readNullTerminatedAscii(buf: Buffer, start: number, end: number): string {
  const nul = buf.indexOf(0, start);
  const stop = nul >= start && nul < end ? nul : end;
  return buf.toString('utf8', start, stop);
}

function parseTarSize(buf: Buffer, start: number, end: number): number {
  const firstByte = buf[start] ?? 0;
  if ((firstByte & 0x80) !== 0) {
    if ((firstByte & 0x40) !== 0) {
      throw new Error('Invalid negative base-256 tar entry size');
    }
    let val = firstByte & 0x3f;
    for (let i = start + 1; i < end; i++) {
      val = val * 256 + (buf[i] ?? 0);
    }
    if (!Number.isSafeInteger(val) || val < 0) {
      throw new Error(`Invalid base-256 tar entry size: ${val}`);
    }
    return val;
  }
  const octal = readNullTerminatedAscii(buf, start, end).trim();
  if (!octal) return 0;
  if (!/^[0-7]+$/.test(octal)) {
    throw new Error(`Invalid octal tar entry size: "${octal}"`);
  }
  const parsed = Number.parseInt(octal, 8);
  if (!Number.isSafeInteger(parsed) || parsed < 0) {
    throw new Error(`Invalid tar entry size: ${parsed}`);
  }
  return parsed;
}

function isZeroBlock(buf: Buffer, offset: number): boolean {
  for (let i = 0; i < TAR_BLOCK_SIZE; i++) {
    if (buf[offset + i] !== 0) return false;
  }
  return true;
}

function parsePaxPathOverride(payload: Buffer): string | undefined {
  const text = payload.toString('utf8');
  for (const line of text.split('\n')) {
    const spaceIdx = line.indexOf(' ');
    if (spaceIdx < 0) continue;
    const kv = line.slice(spaceIdx + 1);
    if (kv.startsWith('path=')) {
      return kv.slice(5);
    }
  }
  return undefined;
}

export function extractTarEntries(tarBuffer: Buffer): TarEntry[] {
  const entries: TarEntry[] = [];
  let offset = 0;
  let pendingLongName: string | undefined;
  let pendingPaxPath: string | undefined;

  while (offset + TAR_BLOCK_SIZE <= tarBuffer.length) {
    if (isZeroBlock(tarBuffer, offset)) {
      break;
    }

    const rawName = readNullTerminatedAscii(tarBuffer, offset, offset + 100);
    const size = parseTarSize(tarBuffer, offset + 124, offset + 136);
    const typeChar = String.fromCharCode(tarBuffer[offset + 156] ?? 0);
    const magic = readNullTerminatedAscii(tarBuffer, offset + 257, offset + 263);
    const prefix = magic.startsWith('ustar')
      ? readNullTerminatedAscii(tarBuffer, offset + 345, offset + 500)
      : '';

    const dataStart = offset + TAR_BLOCK_SIZE;
    if (dataStart + size > tarBuffer.length) {
      throw new Error(
        `Truncated tar archive: entry "${rawName}" expects ${size} bytes at offset ${dataStart}, buffer length ${tarBuffer.length}`,
      );
    }
    const dataEnd = dataStart + size;
    const payload = Buffer.from(tarBuffer.subarray(dataStart, dataEnd));
    const paddedSize = Math.ceil(size / TAR_BLOCK_SIZE) * TAR_BLOCK_SIZE;
    offset = dataStart + paddedSize;

    if (typeChar === 'L') {
      const nul = payload.indexOf(0);
      pendingLongName = payload.toString('utf8', 0, nul >= 0 ? nul : payload.length);
      continue;
    }

    if (typeChar === 'K') {
      continue;
    }

    if (typeChar === 'x') {
      pendingPaxPath = parsePaxPathOverride(payload);
      continue;
    }

    if (typeChar === 'g') {
      continue;
    }

    const ustarName = prefix ? `${prefix}/${rawName}` : rawName;
    const entryName = pendingPaxPath ?? pendingLongName ?? ustarName;
    pendingLongName = undefined;
    pendingPaxPath = undefined;

    const entryType: TarEntry['type'] =
      typeChar === '0' || typeChar === '\0' ? 'file' : typeChar === '5' ? 'directory' : 'other';

    entries.push({
      name: entryName,
      type: entryType,
      size,
      data: payload,
    });
  }

  return entries;
}

export function extractTarGzEntries(gzBuffer: Buffer): TarEntry[] {
  const isGzip = gzBuffer.length >= 2 && gzBuffer[0] === 0x1f && gzBuffer[1] === 0x8b;
  const tarBuffer = isGzip ? zlib.gunzipSync(gzBuffer) : gzBuffer;
  return extractTarEntries(tarBuffer);
}

const CLIC_CANONICAL_NAMES: Record<string, string> = {
  lic: 'Local Interstellar Cloud (LIC)',
  g: 'G Cloud',
  'g cloud': 'G Cloud',
  blue: 'Blue Cloud',
  aql: 'Aquila Cloud',
  eri: 'Eridanus Cloud',
  leo: 'Leo Cloud',
  mic: 'Microscopium Cloud',
  vel: 'Vela Cloud',
  cet: 'Cetus Cloud',
  dor: 'Dorado Cloud',
  gem: 'Gemini Cloud',
  aur: 'Auriga Cloud',
  hyades: 'Hyades Cloud',
  ngp: 'North Galactic Pole Cloud',
  oph: 'Ophiuchus Cloud',
};

const CLIC_CANONICAL_CODES: Record<string, string> = {
  lic: 'LIC',
  g: 'G',
  'g cloud': 'G',
  blue: 'Blue',
  aql: 'Aql',
  eri: 'Eri',
  leo: 'Leo',
  mic: 'Mic',
  vel: 'Vel',
  cet: 'Cet',
  dor: 'Dor',
  gem: 'Gem',
  aur: 'Aur',
  hyades: 'Hyades',
  ngp: 'NGP',
  oph: 'Oph',
};

interface ParsedNumericCell {
  value: number | null;
  uncertainty: number | null;
  isUpperLimit: boolean;
}

interface ParsedLatexTable {
  caption: string;
  headers: string[];
  rows: string[][];
}

function stripLatexComments(source: string): string {
  return source
    .split(/\r?\n/)
    .map((line) => {
      for (let i = 0; i < line.length; i++) {
        if (line[i] === '%' && (i === 0 || line[i - 1] !== '\\')) {
          return line.slice(0, i);
        }
      }
      return line;
    })
    .join('\n');
}

function extractBraceGroup(text: string, openBraceIdx: number): { content: string; endIdx: number } {
  let depth = 0;
  for (let i = openBraceIdx; i < text.length; i++) {
    const ch = text[i];
    if (ch === '{') {
      depth++;
    } else if (ch === '}') {
      depth--;
      if (depth === 0) {
        return { content: text.slice(openBraceIdx + 1, i), endIdx: i + 1 };
      }
    }
  }
  return { content: text.slice(openBraceIdx + 1), endIdx: text.length };
}

function extractMacroArg(block: string, macroName: string): string {
  const token = `\\${macroName}`;
  const idx = block.indexOf(token);
  if (idx < 0) return '';
  const braceIdx = block.indexOf('{', idx + token.length);
  if (braceIdx < 0) return '';
  return extractBraceGroup(block, braceIdx).content;
}

function cleanLatexText(raw: string): string {
  return raw
    .replace(/\\tablenotemark\{[^}]*\}/g, '')
    .replace(/\\(nodata|cdots|dots)/g, '')
    .replace(/\\ph[nds]\s*/g, '')
    .replace(/\$/g, '')
    .replace(/\\pm/g, '±')
    .replace(/\\sim/g, '~')
    .replace(/\\rm\s*/g, '')
    .replace(/\\emph\{([^}]*)\}/g, '$1')
    .replace(/\\textbf\{([^}]*)\}/g, '$1')
    .replace(/\\colhead\{([^}]*)\}/g, '$1')
    .replace(/[{}]/g, '')
    .replace(/\\,/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function parseNumericLatexCell(raw: string): ParsedNumericCell {
  const cleaned = cleanLatexText(raw)
    .replace(/−/g, '-')
    .replace(/--+/g, '-');
  if (!cleaned || cleaned === '-') {
    return { value: null, uncertainty: null, isUpperLimit: false };
  }

  const isUpperLimit = cleaned.startsWith('<');
  const normalized = cleaned.replace(/^[<>~]+\s*/, '');

  const pmIdx = normalized.indexOf('±');
  if (pmIdx >= 0) {
    const valMatch = /[+-]?\d+(?:\.\d+)?/.exec(normalized.slice(0, pmIdx));
    const errMatch = /[+-]?\d+(?:\.\d+)?/.exec(normalized.slice(pmIdx + 1));
    const value = valMatch ? Number.parseFloat(valMatch[0]) : null;
    const uncertainty = errMatch ? Number.parseFloat(errMatch[0]) : null;
    return {
      value: value !== null && Number.isFinite(value) ? value : null,
      uncertainty: uncertainty !== null && Number.isFinite(uncertainty) ? uncertainty : null,
      isUpperLimit,
    };
  }

  const singleMatch = /[+-]?\d+(?:\.\d+)?/.exec(normalized);
  const value = singleMatch ? Number.parseFloat(singleMatch[0]) : null;
  return {
    value: value !== null && Number.isFinite(value) ? value : null,
    uncertainty: null,
    isUpperLimit,
  };
}

function splitLatexRowCells(rowStr: string): string[] {
  const cells: string[] = [];
  let current = '';
  let depth = 0;
  for (let i = 0; i < rowStr.length; i++) {
    const ch = rowStr[i];
    if (ch === '{') depth++;
    else if (ch === '}' && depth > 0) depth--;

    if (ch === '&' && depth === 0 && (i === 0 || rowStr[i - 1] !== '\\')) {
      cells.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  cells.push(current.trim());
  return cells;
}

function expandMulticolumnCells(cells: string[]): string[] {
  const expanded: string[] = [];
  for (const cell of cells) {
    const mcIdx = cell.indexOf('\\multicolumn');
    if (mcIdx < 0) {
      expanded.push(cleanLatexText(cell));
      continue;
    }
    const spanBraceStart = cell.indexOf('{', mcIdx + '\\multicolumn'.length);
    const spanGroup = spanBraceStart >= 0 ? extractBraceGroup(cell, spanBraceStart) : null;
    const span = Math.max(1, Number.parseInt(spanGroup?.content.trim() ?? '1', 10) || 1);
    const alignBraceStart = spanGroup ? cell.indexOf('{', spanGroup.endIdx) : -1;
    const alignGroup = alignBraceStart >= 0 ? extractBraceGroup(cell, alignBraceStart) : null;
    const contentBraceStart = alignGroup ? cell.indexOf('{', alignGroup.endIdx) : -1;
    const contentGroup = contentBraceStart >= 0 ? extractBraceGroup(cell, contentBraceStart) : null;
    const label = contentGroup ? cleanLatexText(contentGroup.content) : cleanLatexText(cell);
    for (let s = 0; s < span; s++) {
      expanded.push(label);
    }
  }
  return expanded;
}

function parseTableHeadColumns(headRaw: string): string[] {
  if (!headRaw) return [];
  const headerRows = headRaw
    .split(/\\\\(?:\[[^\]]*\])?/)
    .map((row) => expandMulticolumnCells(splitLatexRowCells(row)))
    .filter((cells) => cells.some((c) => c.length > 0));
  if (headerRows.length === 0) return [];
  const colCount = Math.max(...headerRows.map((r) => r.length));
  const merged: string[] = [];
  for (let c = 0; c < colCount; c++) {
    merged.push(
      headerRows
        .map((r) => r[c] ?? '')
        .filter((part) => part.length > 0)
        .join(' ')
        .trim(),
    );
  }
  return merged;
}

function parseLatexTables(texSource: string): ParsedLatexTable[] {
  const stripped = stripLatexComments(texSource);
  const tables: ParsedLatexTable[] = [];

  const blockRegex = /\\begin\{deluxetable\*?\}([\s\S]*?)\\end\{deluxetable\*?\}|\\begin\{tabular\}([\s\S]*?)\\end\{tabular\}/g;
  let match: RegExpExecArray | null = blockRegex.exec(stripped);

  while (match) {
    const block = match[1] ?? match[2] ?? '';
    const caption = cleanLatexText(extractMacroArg(block, 'tablecaption') || extractMacroArg(block, 'caption'));
    const headRaw = extractMacroArg(block, 'tablehead');
    const headers = parseTableHeadColumns(headRaw);

    const startDataIdx = block.indexOf('\\startdata');
    const endDataIdx = block.indexOf('\\enddata');
    let dataSection: string;
    if (startDataIdx >= 0) {
      const start = startDataIdx + '\\startdata'.length;
      dataSection = endDataIdx >= 0 ? block.slice(start, endDataIdx) : block.slice(start);
    } else {
      dataSection = block;
    }

    const rawRows = dataSection.split(/\\\\(?:\[[^\]]*\])?/);
    const rows: string[][] = [];
    for (const rawRow of rawRows) {
      const cleanedRow = rawRow
        .replace(/\\(hline|tableline|cline\{[^}]*\})/g, '')
        .trim();
      if (!cleanedRow) continue;
      if (cleanedRow.startsWith('\\tablecaption') || cleanedRow.startsWith('\\tablehead')) continue;
      const cells = splitLatexRowCells(cleanedRow);
      if (cells.length >= 2) {
        rows.push(cells);
      }
    }

    tables.push({ caption, headers, rows });
    match = blockRegex.exec(stripped);
  }

  return tables;
}

function normalizeClicCode(rawCloudCell: string): string | null {
  const cleaned = cleanLatexText(rawCloudCell).toLowerCase();
  return CLIC_CANONICAL_CODES[cleaned] ?? null;
}

function findColumnIndex(headers: string[], predicates: RegExp[]): number {
  for (const pred of predicates) {
    const idx = headers.findIndex((h) => pred.test(h));
    if (idx >= 0) return idx;
  }
  return -1;
}

interface CloudAccum {
  code: string;
  v0Kms: number | null;
  v0ErrKms: number | null;
  l0Deg: number | null;
  b0Deg: number | null;
  centerLDeg: number | null;
  centerBDeg: number | null;
  distanceUpperLimitPc: number | null;
  projectedAreaDeg2: number | null;
  temperatureK: number | null;
  turbulentVelocityKms: number | null;
  nSightlines: number | null;
  chiSq: number | null;
}

function createEmptyAccum(code: string): CloudAccum {
  return {
    code,
    v0Kms: null,
    v0ErrKms: null,
    l0Deg: null,
    b0Deg: null,
    centerLDeg: null,
    centerBDeg: null,
    distanceUpperLimitPc: null,
    projectedAreaDeg2: null,
    temperatureK: null,
    turbulentVelocityKms: null,
    nSightlines: null,
    chiSq: null,
  };
}

function galacticSphericalToCartesianPc(lDeg: number, bDeg: number, distPc: number): [number, number, number] {
  const lRad = lDeg * DEG_TO_RAD;
  const bRad = bDeg * DEG_TO_RAD;
  const cosB = Math.cos(bRad);
  return [
    distPc * cosB * Math.cos(lRad),
    distPc * cosB * Math.sin(lRad),
    distPc * Math.sin(bRad),
  ];
}

export function parseRedfieldLinsky2008Latex(texSource: string): RedfieldClicCloud[] {
  const tables = parseLatexTables(texSource);
  const byCode = new Map<string, CloudAccum>();

  for (const table of tables) {
    const { headers, rows, caption } = table;
    if (rows.length === 0) continue;

    const cloudCol = Math.max(0, findColumnIndex(headers, [/cloud/i, /name/i]));
    const v0Col = findColumnIndex(headers, [/\bV_?0\b/i, /velocity/i]);
    const l0Col = findColumnIndex(headers, [/\bl_?0\b/i]);
    const b0Col = findColumnIndex(headers, [/\bb_?0\b/i]);
    const nCol = findColumnIndex(headers, [/\bN_?\\?s?ight/i, /^N$/i]);
    const chiCol = findColumnIndex(headers, [/chi/i]);

    const centerLCol = findColumnIndex(headers, [/^l\b/i, /cent(?:er|ral).*l/i, /\bl\s*\(/i]);
    const centerBCol = findColumnIndex(headers, [/^b\b/i, /cent(?:er|ral).*b/i, /\bb\s*\(/i]);
    const distCol = findColumnIndex(headers, [/d[_\s]*max/i, /dist/i, /upper\s*limit/i, /closest\s*star/i]);
    const areaCol = findColumnIndex(headers, [/surface\s*area/i, /area/i, /omega/i]);
    const tempCol = findColumnIndex(headers, [/^T\b/i, /temp/i, /\\langle\s*T\s*\\rangle/i]);
    const turbCol = findColumnIndex(headers, [/xi/i, /turb/i]);

    const isVelocityTable = v0Col >= 0 || /table\s*16|velocity/i.test(caption);
    const isPhysicalTable = areaCol >= 0 || distCol >= 0 || /table\s*18|physical|summary\s*of\s*cloud\s*properties/i.test(caption);

    for (const row of rows) {
      const code = normalizeClicCode(row[cloudCol] ?? '');
      if (!code) continue;

      let accum = byCode.get(code);
      if (!accum) {
        accum = createEmptyAccum(code);
        byCode.set(code, accum);
      }

      if (isVelocityTable) {
        if (v0Col >= 0) {
          const parsedV0 = parseNumericLatexCell(row[v0Col] ?? '');
          if (parsedV0.value !== null) {
            accum.v0Kms = parsedV0.value;
            accum.v0ErrKms = parsedV0.uncertainty;
          }
        }
        if (l0Col >= 0) {
          const parsedL0 = parseNumericLatexCell(row[l0Col] ?? '');
          if (parsedL0.value !== null) accum.l0Deg = parsedL0.value;
        }
        if (b0Col >= 0) {
          const parsedB0 = parseNumericLatexCell(row[b0Col] ?? '');
          if (parsedB0.value !== null) accum.b0Deg = parsedB0.value;
        }
        if (nCol >= 0) {
          const parsedN = parseNumericLatexCell(row[nCol] ?? '');
          if (parsedN.value !== null) accum.nSightlines = Math.round(parsedN.value);
        }
        if (chiCol >= 0) {
          const parsedChi = parseNumericLatexCell(row[chiCol] ?? '');
          if (parsedChi.value !== null) accum.chiSq = parsedChi.value;
        }
      }

      if (isPhysicalTable) {
        if (centerLCol >= 0) {
          const parsedL = parseNumericLatexCell(row[centerLCol] ?? '');
          if (parsedL.value !== null) accum.centerLDeg = parsedL.value;
        }
        if (centerBCol >= 0) {
          const parsedB = parseNumericLatexCell(row[centerBCol] ?? '');
          if (parsedB.value !== null) accum.centerBDeg = parsedB.value;
        }
        if (distCol >= 0) {
          const parsedDist = parseNumericLatexCell(row[distCol] ?? '');
          if (parsedDist.value !== null) accum.distanceUpperLimitPc = parsedDist.value;
        }
        if (areaCol >= 0) {
          const parsedArea = parseNumericLatexCell(row[areaCol] ?? '');
          if (parsedArea.value !== null) accum.projectedAreaDeg2 = parsedArea.value;
        }
        if (tempCol >= 0) {
          const parsedTemp = parseNumericLatexCell(row[tempCol] ?? '');
          if (parsedTemp.value !== null) accum.temperatureK = parsedTemp.value;
        }
        if (turbCol >= 0) {
          const parsedTurb = parseNumericLatexCell(row[turbCol] ?? '');
          if (parsedTurb.value !== null) accum.turbulentVelocityKms = parsedTurb.value;
        }
      }
    }
  }

  const clouds: RedfieldClicCloud[] = [];
  for (const accum of byCode.values()) {
    const l0Deg = accum.l0Deg ?? accum.centerLDeg ?? 0;
    const b0Deg = accum.b0Deg ?? accum.centerBDeg ?? 0;
    const centerLDeg = accum.centerLDeg ?? l0Deg;
    const centerBDeg = accum.centerBDeg ?? b0Deg;

    const upperLimit = accum.distanceUpperLimitPc;
    // Centre the 3D shell midpoint within the upper limit (or 5 pc default if only velocity table was supplied)
    const distancePc = upperLimit !== null ? Math.max(0.5, upperLimit * 0.55) : 5.0;
    const solidAngleSr =
      accum.projectedAreaDeg2 !== null ? accum.projectedAreaDeg2 * DEG_TO_RAD * DEG_TO_RAD : null;

    const halfConeRad =
      solidAngleSr !== null
        ? Math.acos(Math.max(-1, Math.min(1, 1 - Math.min(2 * Math.PI, solidAngleSr) / (2 * Math.PI))))
        : 0.35;
    const transversePc = Math.max(0.75, distancePc * Math.sin(Math.min(Math.PI * 0.45, halfConeRad)));
    const radialPc = upperLimit !== null ? Math.max(0.6, upperLimit * 0.35) : transversePc * 0.8;

    const positionGalacticPc = galacticSphericalToCartesianPc(centerLDeg, centerBDeg, distancePc);

    clouds.push({
      code: accum.code,
      name: CLIC_CANONICAL_NAMES[accum.code.toLowerCase()] ?? `${accum.code} Cloud`,
      v0Kms: accum.v0Kms,
      v0ErrKms: accum.v0ErrKms,
      l0Deg,
      b0Deg,
      centerLDeg,
      centerBDeg,
      distancePc,
      distanceUpperLimitPc: upperLimit,
      projectedAreaDeg2: accum.projectedAreaDeg2,
      solidAngleSr,
      temperatureK: accum.temperatureK,
      turbulentVelocityKms: accum.turbulentVelocityKms,
      nSightlines: accum.nSightlines,
      chiSq: accum.chiSq,
      positionGalacticPc,
      semiAxesPc: [radialPc, transversePc, transversePc],
    });
  }

  return clouds;
}

export function parseRedfieldLinsky2008ClicFromTar(gzBuffer: Buffer): RedfieldClicCloud[] {
  const entries = extractTarGzEntries(gzBuffer);
  const texSources = entries
    .filter((entry) => entry.type === 'file' && /\.tex$/i.test(entry.name))
    .map((entry) => entry.data.toString('utf8'));

  if (texSources.length === 0) {
    throw new Error('Redfield & Linsky 2008 tar.gz archive contains no .tex files');
  }

  const clouds = parseRedfieldLinsky2008Latex(texSources.join('\n\n'));
  if (clouds.length === 0) {
    throw new Error('No Redfield & Linsky 2008 CLIC clouds extracted from LaTeX tables');
  }
  return clouds;
}
