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

export interface MivilleCoCloudRecord {
  readonly cloudId: string;
  readonly lDeg: number;
  readonly bDeg: number;
  readonly thetaDeg: number;
  readonly vCentKms: number | null;
  readonly rMaxDeg: number;
  readonly rMinDeg: number;
  readonly rAngDeg: number;
  readonly rGalKpc: number | null;
  readonly infFlag: 0 | 1;
  readonly distanceKpc: number;
  readonly radiusPc: number;
  readonly massSolar: number;
  readonly xKpc: number;
  readonly yKpc: number;
  readonly zKpc: number;
  readonly confidence: 'candidate';
}

/** Loads Miville-Deschenes et al. (2017) 12CO molecular clouds selecting near/far distance via INF. */
export function loadMiville2017CoClouds(tsvPath: string): MivilleCoCloudRecord[] {
  assertNonEmptyFile(tsvPath, 'Miville-Deschenes 2017 12CO Clouds TSV');
  const rows = parseVizierAsuTsv(fs.readFileSync(tsvPath, 'utf8'));
  if (!rows) {
    throw new Error(`Miville-Deschenes CO file is not a valid VizieR ASU-TSV table: ${tsvPath}`);
  }

  const clouds: MivilleCoCloudRecord[] = [];
  for (const row of rows) {
    const cloudId = toCleanString(row.Cloud);
    const lDeg = toFiniteNumber(row.GLON);
    const bDeg = toFiniteNumber(row.GLAT);
    const infRaw = toFiniteNumber(row.INF);
    const dNear = toFiniteNumber(row.Dnear);
    const dFar = toFiniteNumber(row.Dfar);
    const rNear = toFiniteNumber(row.Rnear);
    const rFar = toFiniteNumber(row.Rfar);
    const mNear = toFiniteNumber(row.Mnear);
    const mFar = toFiniteNumber(row.Mfar);

    if (!cloudId || lDeg === null || bDeg === null) continue;
    const infFlag: 0 | 1 = infRaw === 1 ? 1 : 0;
    const distanceKpc = infFlag === 1 ? dFar : dNear;
    const radiusPc = infFlag === 1 ? rFar : rNear;
    const massSolar = infFlag === 1 ? mFar : mNear;

    if (distanceKpc === null || distanceKpc <= 0) continue;
    const [xKpc, yKpc, zKpc] = galacticSphericalToCartesian(lDeg, bDeg, distanceKpc);

    clouds.push({
      cloudId,
      lDeg,
      bDeg,
      thetaDeg: toFiniteNumber(row.theta) ?? 0,
      vCentKms: toFiniteNumber(row.Vcent),
      rMaxDeg: toFiniteNumber(row.Rmax) ?? 0.1,
      rMinDeg: toFiniteNumber(row.Rmin) ?? 0.1,
      rAngDeg: toFiniteNumber(row.Rang) ?? 0.1,
      rGalKpc: toFiniteNumber(row.Rgal),
      infFlag,
      distanceKpc,
      radiusPc: Math.max(1.0, radiusPc ?? 10.0),
      massSolar: Math.max(0, massSolar ?? 1000),
      xKpc,
      yKpc,
      zKpc,
      confidence: 'candidate',
    });
  }

  if (clouds.length === 0) {
    throw new Error(`Miville-Deschenes 2017 CO TSV yielded 0 valid clouds: ${tsvPath}`);
  }
  return clouds;
}
