import { DEG_TO_RAD } from '../../src/config/galacticConstants';

/**
 * Parses a VizieR ASU-TSV text payload into row dictionaries keyed by trimmed column headers,
 * returning `null` if the content lacks a valid tab-delimited header and dashed separator row.
 */
export function parseVizierAsuTsv(content: string): Array<Record<string, string>> | null {
  const lines = content.split(/\r?\n/);
  let headerIdx = -1;
  for (let i = 0; i < lines.length; i++) {
    const trimmed = (lines[i] ?? '').trim();
    if (!trimmed || trimmed.startsWith('#')) {
      continue;
    }
    headerIdx = i;
    break;
  }

  if (headerIdx === -1) {
    return null;
  }

  const headerLine = lines[headerIdx] ?? '';
  if (!headerLine.includes('\t')) {
    return null;
  }

  const headers = headerLine.split('\t').map((col) => col.trim());
  let separatorIdx = -1;
  for (let i = headerIdx + 1; i <= Math.min(headerIdx + 3, lines.length - 1); i++) {
    const candidate = lines[i] ?? '';
    if (!candidate.includes('\t')) {
      continue;
    }
    const cells = candidate.split('\t').map((c) => c.trim());
    if (cells.length === headers.length && cells.every((c) => /^-+$/.test(c))) {
      separatorIdx = i;
      break;
    }
  }

  if (separatorIdx === -1) {
    return null;
  }

  const rows: Array<Record<string, string>> = [];
  for (let i = separatorIdx + 1; i < lines.length; i++) {
    const line = lines[i] ?? '';
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) {
      continue;
    }
    const cells = line.split('\t');
    const row: Record<string, string> = {};
    for (let c = 0; c < headers.length; c++) {
      const key = headers[c];
      if (key) {
        row[key] = (cells[c] ?? '').trim();
      }
    }
    rows.push(row);
  }

  return rows;
}

/** Parses sexagesimal right ascension (`HH MM SS.S` or `HH:MM:SS.S`) into decimal hours. */
export function parseSexagesimalHours(value: string): number {
  const trimmed = value.trim();
  if (!trimmed) {
    return Number.NaN;
  }
  const parts = trimmed.split(/[\s:]+/).map(Number);
  const h = parts[0] ?? Number.NaN;
  const m = parts[1] ?? 0;
  const s = parts[2] ?? 0;
  if (!Number.isFinite(h) || !Number.isFinite(m) || !Number.isFinite(s)) {
    return Number.NaN;
  }
  return h + m / 60 + s / 3600;
}

/** Parses signed sexagesimal declination (`+DD MM SS.S` or `-DD:MM:SS.S`) into decimal degrees. */
export function parseSexagesimalDeg(value: string): number {
  const trimmed = value.trim();
  if (!trimmed) {
    return Number.NaN;
  }
  const sign = trimmed.startsWith('-') ? -1 : 1;
  const parts = trimmed
    .replace(/^[+-]/, '')
    .split(/[\s:]+/)
    .map(Number);
  const d = parts[0] ?? Number.NaN;
  const m = parts[1] ?? 0;
  const s = parts[2] ?? 0;
  if (!Number.isFinite(d) || !Number.isFinite(m) || !Number.isFinite(s)) {
    return Number.NaN;
  }
  return sign * (d + m / 60 + s / 3600);
}

/**
 * Converts Galactic spherical coordinates `(lDeg, bDeg, dist)` to Heliocentric Galactic J2000
 * Cartesian coordinates `[x, y, z]` (`+X` toward Galactic Centre, `+Y` toward `l = 90°`, `+Z` toward NGP).
 */
export function galacticSphericalToCartesian(
  lDeg: number,
  bDeg: number,
  dist: number,
): [number, number, number] {
  const lRad = lDeg * DEG_TO_RAD;
  const bRad = bDeg * DEG_TO_RAD;
  const cosB = Math.cos(bRad);
  return [
    dist * cosB * Math.cos(lRad),
    dist * cosB * Math.sin(lRad),
    dist * Math.sin(bRad),
  ];
}
