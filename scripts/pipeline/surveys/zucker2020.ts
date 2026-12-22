import { DEG_TO_RAD } from '../../../src/config/galacticConstants';
import fs from 'node:fs';
import {
  galacticSphericalToCartesian,
  parseVizierAsuTsv,
} from '../astroTextParsers';
import {
  assertNonEmptyFile,
  toCleanString,
  toFiniteNumber,
} from './surveyParserUtils';

export interface ZuckerSightlineRecord {
  readonly name: string;
  readonly lDeg: number;
  readonly bDeg: number;
  readonly d16Pc: number | null;
  readonly d50Pc: number;
  readonly d84Pc: number | null;
  readonly xPc: number;
  readonly yPc: number;
  readonly zPc: number;
}

export interface ZuckerCloudComplex {
  readonly name: string;
  readonly sightlineCount: number;
  readonly lDeg: number;
  readonly bDeg: number;
  readonly distancePc: number;
  readonly xPc: number;
  readonly yPc: number;
  readonly zPc: number;
  readonly radiusPc: number;
}

export interface Zucker2020Dataset {
  readonly sightlines: readonly ZuckerSightlineRecord[];
  readonly complexes: readonly ZuckerCloudComplex[];
}

/** Loads Zucker et al. (2020) Star Formation Handbook sightlines and aggregated cloud complexes. */
export function loadZucker2020Handbook(filePath: string): Zucker2020Dataset {
  assertNonEmptyFile(filePath, 'Zucker 2020 Star Formation Handbook');
  const content = fs.readFileSync(filePath, 'utf8');
  const sightlines: ZuckerSightlineRecord[] = [];

  const vizierRows = parseVizierAsuTsv(content);
  if (vizierRows) {
    for (const row of vizierRows) {
      const name = toCleanString(row.Name ?? row.name ?? row.Cloud);
      const lDeg = toFiniteNumber(row.GLON ?? row.l);
      const bDeg = toFiniteNumber(row.GLAT ?? row.b);
      const d50Pc = toFiniteNumber(row.d50 ?? row.Dist ?? row.dist);
      if (!name || lDeg === null || bDeg === null || d50Pc === null || d50Pc <= 0) continue;

      const xCol = toFiniteNumber(row.x);
      const yCol = toFiniteNumber(row.y);
      const zCol = toFiniteNumber(row.z);
      const [xPc, yPc, zPc] =
        xCol !== null && yCol !== null && zCol !== null
          ? [xCol, yCol, zCol]
          : galacticSphericalToCartesian(lDeg, bDeg, d50Pc);

      sightlines.push({
        name,
        lDeg,
        bDeg,
        d16Pc: toFiniteNumber(row.d16),
        d50Pc,
        d84Pc: toFiniteNumber(row.d84),
        xPc,
        yPc,
        zPc,
      });
    }
  } else {
    const lines = content.split(/\r?\n/);
    let headers: string[] | null = null;
    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#')) continue;
      const tokens = trimmed.split(/\s+/);
      if (!headers) {
        headers = tokens.map((t) => t.toLowerCase());
        continue;
      }
      const rowMap: Record<string, string> = {};
      for (let i = 0; i < headers.length; i++) {
        const key = headers[i];
        if (key) rowMap[key] = tokens[i] ?? '';
      }

      const name = toCleanString(rowMap.name ?? rowMap.cloud);
      const lDeg = toFiniteNumber(rowMap.l ?? rowMap.glon);
      const bDeg = toFiniteNumber(rowMap.b ?? rowMap.glat);
      const d50Pc = toFiniteNumber(rowMap.d50 ?? rowMap.dist);
      if (!name || lDeg === null || bDeg === null || d50Pc === null || d50Pc <= 0) continue;

      const xCol = toFiniteNumber(rowMap.x);
      const yCol = toFiniteNumber(rowMap.y);
      const zCol = toFiniteNumber(rowMap.z);
      const [xPc, yPc, zPc] =
        xCol !== null && yCol !== null && zCol !== null
          ? [xCol, yCol, zCol]
          : galacticSphericalToCartesian(lDeg, bDeg, d50Pc);

      sightlines.push({
        name,
        lDeg,
        bDeg,
        d16Pc: toFiniteNumber(rowMap.d16),
        d50Pc,
        d84Pc: toFiniteNumber(rowMap.d84),
        xPc,
        yPc,
        zPc,
      });
    }
  }

  if (sightlines.length === 0) {
    throw new Error(`Zucker 2020 Handbook yielded 0 valid sightlines: ${filePath}`);
  }

  const byName = new Map<string, ZuckerSightlineRecord[]>();
  for (const sightline of sightlines) {
    const existing = byName.get(sightline.name);
    if (existing) {
      existing.push(sightline);
    } else {
      byName.set(sightline.name, [sightline]);
    }
  }

  const complexes: ZuckerCloudComplex[] = [];
  for (const [name, list] of byName.entries()) {
    const n = list.length;
    let sumX = 0;
    let sumY = 0;
    let sumZ = 0;
    let sumDist = 0;
    for (const item of list) {
      sumX += item.xPc;
      sumY += item.yPc;
      sumZ += item.zPc;
      sumDist += item.d50Pc;
    }
    const xPc = sumX / n;
    const yPc = sumY / n;
    const zPc = sumZ / n;
    const distancePc = sumDist / n;
    const lDeg = ((Math.atan2(yPc, xPc) / DEG_TO_RAD) + 360) % 360;
    const rTotal = Math.hypot(xPc, yPc, zPc);
    const bDeg = rTotal > 0 ? Math.asin(Math.min(1, Math.max(-1, zPc / rTotal))) / DEG_TO_RAD : 0;

    let sumSqSpread = 0;
    for (const item of list) {
      const dx = item.xPc - xPc;
      const dy = item.yPc - yPc;
      const dz = item.zPc - zPc;
      sumSqSpread += dx * dx + dy * dy + dz * dz;
    }
    const rmsSpreadPc = Math.sqrt(sumSqSpread / n);

    complexes.push({
      name,
      sightlineCount: n,
      lDeg,
      bDeg,
      distancePc,
      xPc,
      yPc,
      zPc,
      radiusPc: Math.max(12, rmsSpreadPc),
    });
  }

  return { sightlines, complexes };
}
