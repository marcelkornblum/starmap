import { DEG_TO_RAD, PC_PER_KPC } from '../../../src/config/galacticConstants';
import fs from 'node:fs';
import {
  galacticSphericalToCartesian,
  parseVizierAsuTsv,
} from '../astroTextParsers';
import { solveKinematicDistanceFromVlsr } from '../galacticKinematics';
import {
  assertNonEmptyFile,
  toCleanString,
  toFiniteNumber,
} from './surveyParserUtils';

export interface AndersonHiiRecord {
  readonly wiseName: string;
  readonly catalogClass: string;
  readonly hiiName: string;
  readonly commonName: string;
  readonly lDeg: number;
  readonly bDeg: number;
  readonly radiusArcsec: number;
  readonly distanceKpc: number;
  readonly distanceErrKpc: number | null;
  readonly distanceMethod: string;
  readonly vlsrKms: number | null;
  readonly radiusPc: number;
  readonly xKpc: number;
  readonly yKpc: number;
  readonly zKpc: number;
  readonly confidence: 'confirmed' | 'candidate';
}

/** Loads Anderson et al. (2014) WISE H II regions, solving missing distances via Reid 2019 VLSR. */
export function loadAnderson2014WiseHii(tsvPath: string): AndersonHiiRecord[] {
  assertNonEmptyFile(tsvPath, 'Anderson 2014 WISE H II Regions TSV');
  const rows = parseVizierAsuTsv(fs.readFileSync(tsvPath, 'utf8'));
  if (!rows) {
    throw new Error(`Anderson 2014 WISE H II file is not a valid VizieR ASU-TSV table: ${tsvPath}`);
  }

  interface ResolvedWiseDistance {
    distanceKpc: number;
    distanceErrKpc: number | null;
    distanceMethod: string;
    vlsrKms: number | null;
    confidence: 'confirmed' | 'candidate';
  }

  const resolveDirectOrKinematic = (row: Record<string, string>): ResolvedWiseDistance | null => {
    const lDeg = toFiniteNumber(row.GLON);
    const bDeg = toFiniteNumber(row.GLAT);
    if (lDeg === null || bDeg === null) return null;

    const vlsrKms =
      toFiniteNumber(row.Vi1) ??
      toFiniteNumber(row.Vi2) ??
      toFiniteNumber(row.Vi3) ??
      toFiniteNumber(row.Vi4) ??
      toFiniteNumber(row.Vm1) ??
      toFiniteNumber(row.Vm2) ??
      toFiniteNumber(row.Vm3);
    const directDistKpc = toFiniteNumber(row.Dist);
    const eDistKpc = toFiniteNumber(row.e_Dist);
    const meth = toCleanString(row.Meth);

    if (directDistKpc !== null && directDistKpc > 0) {
      const isDirectMeth =
        /^(?:m|p|s)$/i.test(meth) || /par|plx|maser|spect|phot|trig/i.test(meth);
      const isTightErr =
        eDistKpc !== null && eDistKpc >= 0 && eDistKpc / directDistKpc <= 0.25;
      return {
        distanceKpc: directDistKpc,
        distanceErrKpc: eDistKpc,
        distanceMethod: meth,
        vlsrKms,
        confidence: isDirectMeth || isTightErr ? 'confirmed' : 'candidate',
      };
    }

    const dNear = toFiniteNumber(row.Dnear);
    const dFar = toFiniteNumber(row.Dfar);
    const dTp = toFiniteNumber(row.Dtp);
    const kda = toCleanString(row.KDA).toUpperCase();

    let catalogKinematicKpc: number | null = null;
    if (kda === 'F' && dFar !== null && dFar > 0) {
      catalogKinematicKpc = dFar;
    } else if (kda === 'N' && dNear !== null && dNear > 0) {
      catalogKinematicKpc = dNear;
    } else if (kda === 'T' && dTp !== null && dTp > 0) {
      catalogKinematicKpc = dTp;
    } else if (dNear !== null && dNear > 0) {
      // Without an explicit KDA flag, favour conservative near-kinematic placement over unverified far distances.
      catalogKinematicKpc = dNear;
    } else if (dTp !== null && dTp > 0) {
      catalogKinematicKpc = dTp;
    } else if (dFar !== null && dFar > 0) {
      catalogKinematicKpc = dFar;
    }

    if (catalogKinematicKpc !== null && catalogKinematicKpc > 0) {
      return {
        distanceKpc: catalogKinematicKpc,
        distanceErrKpc: eDistKpc,
        distanceMethod: meth || 'WISE catalog kinematic',
        vlsrKms,
        confidence: 'candidate',
      };
    }

    if (vlsrKms !== null) {
      const solution = solveKinematicDistanceFromVlsr({ lDeg, bDeg, vlsrKms });
      if (solution && solution.distanceKpc > 0) {
        return {
          distanceKpc: solution.distanceKpc,
          distanceErrKpc: null,
          distanceMethod: meth || 'Reid 2019 kinematic VLSR',
          vlsrKms,
          confidence: 'candidate',
        };
      }
    }

    return null;
  };

  const rowResolutions: Array<ResolvedWiseDistance | null> = [];
  const groupDistanceMap = new Map<string, ResolvedWiseDistance>();

  for (const row of rows) {
    const resolved = resolveDirectOrKinematic(row);
    rowResolutions.push(resolved);
    if (!resolved) continue;

    const groupKey = toCleanString(row.Group);
    const hiiKey = toCleanString(row.HIIName);
    const wiseKey = toCleanString(row.WISE);
    for (const key of [groupKey, hiiKey, wiseKey]) {
      if (!key) continue;
      const existing = groupDistanceMap.get(key);
      if (!existing || (resolved.confidence === 'confirmed' && existing.confidence !== 'confirmed')) {
        groupDistanceMap.set(key, resolved);
      }
    }
  }

  const regions: AndersonHiiRecord[] = [];
  for (let idx = 0; idx < rows.length; idx++) {
    const row = rows[idx];
    if (!row) continue;
    const wiseName = toCleanString(row.WISE);
    const lDeg = toFiniteNumber(row.GLON);
    const bDeg = toFiniteNumber(row.GLAT);
    if (!wiseName || lDeg === null || bDeg === null) continue;

    const radArcsec = toFiniteNumber(row.Rad) ?? 0;
    let resolved = rowResolutions[idx] ?? null;

    if (!resolved) {
      const groupKey = toCleanString(row.Group);
      if (groupKey) {
        const inherited = groupDistanceMap.get(groupKey);
        if (inherited) {
          resolved = {
            distanceKpc: inherited.distanceKpc,
            distanceErrKpc: inherited.distanceErrKpc,
            distanceMethod: 'WISE HII group association',
            vlsrKms: inherited.vlsrKms,
            confidence: 'candidate',
          };
        }
      }
    }

    if (!resolved || resolved.distanceKpc <= 0) continue;

    const { distanceKpc, distanceErrKpc, distanceMethod, vlsrKms, confidence } = resolved;
    const radiusPc =
      radArcsec > 0
        ? Math.max(0.5, distanceKpc * PC_PER_KPC * Math.tan((radArcsec / 3600) * DEG_TO_RAD))
        : 0.5;
    const [xKpc, yKpc, zKpc] = galacticSphericalToCartesian(lDeg, bDeg, distanceKpc);

    regions.push({
      wiseName,
      catalogClass: toCleanString(row.Cl),
      hiiName: toCleanString(row.HIIName),
      commonName: toCleanString(row.Name),
      lDeg,
      bDeg,
      radiusArcsec: radArcsec,
      distanceKpc,
      distanceErrKpc,
      distanceMethod,
      vlsrKms,
      radiusPc,
      xKpc,
      yKpc,
      zKpc,
      confidence,
    });
  }

  if (regions.length === 0) {
    throw new Error(`Anderson 2014 WISE H II TSV yielded 0 valid records: ${tsvPath}`);
  }
  return regions;
}
