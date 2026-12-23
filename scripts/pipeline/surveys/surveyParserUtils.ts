import fs from 'node:fs';
import type { FitsCellValue, FitsHduInfo } from '../fitsReader';
import type { VotableValue } from '../votableReader';

export const FITS_BINTABLE_CHUNK_ROWS = 32_768;

export function assertNonEmptyFile(filePath: string, sourceLabel: string): void {
  if (!filePath || !fs.existsSync(filePath)) {
    throw new Error(`Missing required ${sourceLabel} source file: ${filePath}`);
  }
  const stats = fs.statSync(filePath);
  if (!stats.isFile() || stats.size === 0) {
    throw new Error(`Invalid or empty ${sourceLabel} source file: ${filePath}`);
  }
}

export function toFiniteNumber(value: FitsCellValue | VotableValue | string | undefined): number | null {
  if (typeof value === 'number') {
    return Number.isFinite(value) ? value : null;
  }
  if (typeof value === 'bigint') {
    const num = Number(value);
    return Number.isFinite(num) ? num : null;
  }
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (!trimmed) return null;
    const parsed = Number(trimmed);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

export function toCleanString(value: FitsCellValue | VotableValue | string | undefined): string {
  if (typeof value === 'string') {
    return value.replace(/^"+|"+$/g, '').trim();
  }
  if (typeof value === 'number' || typeof value === 'bigint') {
    return String(value);
  }
  return '';
}

export function findColumnName(hdu: FitsHduInfo, candidates: readonly string[]): string | null {
  const cols = hdu.columns ?? [];
  for (const candidate of candidates) {
    const lowerCandidate = candidate.toLowerCase();
    const matched = cols.find((c) => c.name.trim().toLowerCase() === lowerCandidate);
    if (matched) return matched.name;
  }
  return null;
}

export function inferHealpixNsideFromCount(count: number): number | null {
  for (let nside = 1; nside <= 2048; nside *= 2) {
    if (12 * nside * nside === count) {
      return nside;
    }
  }
  return null;
}

export function inferMinimumHealpixNside(maxPix: number): number {
  for (let nside = 1; nside <= 2048; nside *= 2) {
    if (12 * nside * nside > maxPix) {
      return nside;
    }
  }
  throw new RangeError(`HEALPix index ${maxPix} exceeds supported NSIDE <= 2048`);
}

export function parseTabTable(filePath: string, sourceLabel: string): Array<Record<string, string>> {
  assertNonEmptyFile(filePath, sourceLabel);
  const lines = fs.readFileSync(filePath, 'utf8').split(/\r?\n/);
  let headers: string[] | null = null;
  const rows: Array<Record<string, string>> = [];

  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const cells = line.split('\t').map((c) => toCleanString(c));
    if (!headers) {
      headers = cells;
      continue;
    }
    if (cells.length === headers.length && cells.every((c) => /^-+$/.test(c))) {
      continue;
    }
    const row: Record<string, string> = {};
    for (let i = 0; i < headers.length; i++) {
      const key = headers[i];
      if (key) row[key] = cells[i] ?? '';
    }
    rows.push(row);
  }
  return rows;
}
