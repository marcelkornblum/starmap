import { KPC_PER_PC } from '../../../src/config/galacticConstants';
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

export interface ChenCloudRecord {
  readonly id: string;
  readonly lDeg: number;
  readonly bDeg: number;
  readonly radiusPc: number;
  readonly distancePc: number;
  readonly distanceErrPc: number | null;
  readonly depthPc: number | null;
  readonly massSolar: number;
  readonly xKpc: number;
  readonly yKpc: number;
  readonly zKpc: number;
  readonly confidence: 'confirmed';
}

/** Loads Chen et al. (2020) Gaia DR2 3D dust molecular clouds (`chen_2020_molecular_clouds.tsv`). */
export function loadChen2020Clouds(tsvPath: string): ChenCloudRecord[] {
  assertNonEmptyFile(tsvPath, 'Chen 2020 Molecular Clouds TSV');
  const rows = parseVizierAsuTsv(fs.readFileSync(tsvPath, 'utf8'));
  if (!rows) {
    throw new Error(`Chen 2020 clouds file is not a valid VizieR ASU-TSV table: ${tsvPath}`);
  }

  const clouds: ChenCloudRecord[] = [];
  for (const row of rows) {
    const id = toCleanString(row.ID);
    const lDeg = toFiniteNumber(row.GLON);
    const bDeg = toFiniteNumber(row.GLAT);
    const d0Pc = toFiniteNumber(row.d0);
    if (!id || lDeg === null || bDeg === null || d0Pc === null || d0Pc <= 0) continue;

    const radiusPc = Math.max(1.0, toFiniteNumber(row.r) ?? 5.0);
    const distKpc = d0Pc * KPC_PER_PC;
    const [xKpc, yKpc, zKpc] = galacticSphericalToCartesian(lDeg, bDeg, distKpc);

    clouds.push({
      id,
      lDeg,
      bDeg,
      radiusPc,
      distancePc: d0Pc,
      distanceErrPc: toFiniteNumber(row.e_d0),
      depthPc: toFiniteNumber(row.deltad),
      massSolar: Math.max(0, toFiniteNumber(row.M) ?? 0),
      xKpc,
      yKpc,
      zKpc,
      confidence: 'confirmed',
    });
  }

  if (clouds.length === 0) {
    throw new Error(`Chen 2020 clouds TSV yielded 0 valid records: ${tsvPath}`);
  }
  return clouds;
}
