import fs from 'node:fs';
import { equatorialToGalacticCartesian } from '../../../src/utils/astroCoordinates';
import {
  parseSexagesimalDeg,
  parseSexagesimalHours,
  parseVizierAsuTsv,
} from '../astroTextParsers';
import {
  assertNonEmptyFile,
  toCleanString,
  toFiniteNumber,
} from './surveyParserUtils';

export interface ReidMaserRecord {
  readonly name: string;
  readonly otherName: string;
  readonly raHours: number;
  readonly decDeg: number;
  readonly parallaxMas: number;
  readonly parallaxErrMas: number | null;
  readonly distanceKpc: number;
  readonly xKpc: number;
  readonly yKpc: number;
  readonly zKpc: number;
  readonly vlsrKms: number | null;
  readonly arm: string;
  readonly confidence: 'confirmed' | 'candidate';
}

/** Loads Reid et al. (2019) VLBI maser trigonometric parallaxes into Heliocentric Galactic kpc. */
export function loadReid2019Masers(tsvPath: string): ReidMaserRecord[] {
  assertNonEmptyFile(tsvPath, 'Reid 2019 VLBI Masers TSV');
  const rows = parseVizierAsuTsv(fs.readFileSync(tsvPath, 'utf8'));
  if (!rows) {
    throw new Error(`Reid 2019 masers file is not a valid VizieR ASU-TSV table: ${tsvPath}`);
  }

  const masers: ReidMaserRecord[] = [];
  for (const row of rows) {
    const name = toCleanString(row.Name ?? row.Source);
    const otherName = toCleanString(row.OName);
    const plx = toFiniteNumber(row.plx);
    if (!name || plx === null || plx <= 0) continue;

    const raRaw = row.RAJ2000 ?? '';
    const decRaw = row.DEJ2000 ?? '';
    const raHours = /[\s:]/.test(raRaw.trim())
      ? parseSexagesimalHours(raRaw)
      : (toFiniteNumber(row._RA ?? row['_RA.icrs']) ?? Number.NaN) / 15;
    const decDeg = /[\s:]/.test(decRaw.trim())
      ? parseSexagesimalDeg(decRaw)
      : toFiniteNumber(row._DE ?? row['_DE.icrs']) ?? Number.NaN;
    if (!Number.isFinite(raHours) || !Number.isFinite(decDeg)) continue;

    const distanceKpc = 1.0 / plx;
    const parallaxErrMas = toFiniteNumber(row.e_plx);
    const [xKpc, yKpc, zKpc] = equatorialToGalacticCartesian(raHours, decDeg, distanceKpc);
    const confidence: 'confirmed' | 'candidate' =
      parallaxErrMas !== null && parallaxErrMas >= 0 && parallaxErrMas / plx <= 0.25
        ? 'confirmed'
        : 'candidate';

    masers.push({
      name,
      otherName,
      raHours,
      decDeg,
      parallaxMas: plx,
      parallaxErrMas,
      distanceKpc,
      xKpc,
      yKpc,
      zKpc,
      vlsrKms: toFiniteNumber(row.VLSR),
      arm: toCleanString(row.Arm),
      confidence,
    });
  }

  if (masers.length === 0) {
    throw new Error(`Reid 2019 masers TSV yielded 0 valid records: ${tsvPath}`);
  }
  return masers;
}
