import fs from 'node:fs';
import path from 'node:path';
import { DEG_TO_RADIANS, equatorialToGalacticCartesian } from '../../src/utils/astroCoordinates';

const MAX_GALACTIC_DISTANCE_KPC = 30;
const ARCSEC_TO_RADIANS = Math.PI / (180 * 3600);
const DEFAULT_HII_RADIUS_KPC = 0.04;
const MIN_PHYSICAL_RADIUS_KPC = 0.015;
const MAX_CO_RADIUS_KPC = 0.5;
const MAX_HII_RADIUS_KPC = 0.4;
const MAX_NEARBY_CLOUD_DIST_PC = 5000;
const MIN_CHEN_CLOUD_RADIUS_PC = 1.5;
const MAX_CHEN_CLOUD_RADIUS_PC = 80;
const MIN_ZUCKER_CLOUD_RADIUS_PC = 6;
const MAX_ZUCKER_CLOUD_RADIUS_PC = 45;
const DEFAULT_ZUCKER_SINGLE_SIGHTLINE_RADIUS_PC = 12;

/** Exact local filenames configured in `scripts/sources.config.ts` for empirical Galactic catalogues. */
export const EMPIRICAL_GALAXY_CATALOG_FILENAMES = {
  masers: 'reid_2019_masers.tsv',
  molecularClouds: 'miville_deschenes_2017_co.tsv',
  hiiRegions: 'anderson_2014_wise_hii.tsv',
} as const;

export const EMPIRICAL_NEARBY_CLOUD_FILENAMES = {
  zuckerClouds: 'zucker_2020_handbook_clouds.tsv',
  chenClouds: 'chen_2020_molecular_clouds.tsv',
} as const;

export const EMPIRICAL_GALAXY_SOURCE_IDS = {
  masers: 'galactic-reid-2019-masers',
  molecularClouds: 'galactic-miville-deschenes-2017-co',
  hiiRegions: 'galactic-anderson-2014-wise-hii',
} as const;

export interface EmpiricalMaserRecord {
  readonly id: string;
  readonly name: string;
  readonly arm: string;
  readonly xKpc: number;
  readonly yKpc: number;
  readonly zKpc: number;
  readonly distKpc: number;
  readonly weight: number;
}

export interface EmpiricalMolecularCloudRecord {
  readonly id: string;
  readonly xKpc: number;
  readonly yKpc: number;
  readonly zKpc: number;
  readonly distKpc: number;
  readonly radiusKpc: number;
  readonly massSolar: number;
  readonly weight: number;
}

export interface EmpiricalHiiRegionRecord {
  readonly id: string;
  readonly name: string;
  readonly classification: string;
  readonly xKpc: number;
  readonly yKpc: number;
  readonly zKpc: number;
  readonly distKpc: number;
  readonly radiusKpc: number;
  readonly weight: number;
}

export interface EmpiricalGalaxyCatalogs {
  readonly masers: readonly EmpiricalMaserRecord[];
  readonly molecularClouds: readonly EmpiricalMolecularCloudRecord[];
  readonly hiiRegions: readonly EmpiricalHiiRegionRecord[];
  readonly availableSources: readonly string[];
}

export interface EmpiricalNearbyCloudRecord {
  readonly id: string;
  readonly slug: string;
  readonly name: string;
  readonly positionPc: readonly [number, number, number];
  readonly distPc: number;
  readonly radiusPc: number;
  readonly semiAxesPc: readonly [number, number, number];
  readonly yawDeg: number;
  readonly source: 'zucker-2020' | 'chen-2020';
}

function round2(value: number): number {
  return normalizeSignedZero(Math.round(value * 100) / 100);
}

function clamp(value: number, min: number, max: number): number {
  return value < min ? min : value > max ? max : value;
}

function normalizeSignedZero(value: number): number {
  return value === 0 ? 0 : value;
}

function parseFiniteNumber(raw: string | undefined): number | null {
  if (raw === undefined) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const parsed = Number(trimmed);
  return Number.isFinite(parsed) ? parsed : null;
}

function toRecordId(prefix: string, raw: string | undefined, fallbackIndex: number): string {
  const trimmed = (raw ?? '').trim();
  if (!trimmed) return `${prefix}-${fallbackIndex}`;
  const slug = trimmed.toLowerCase().replace(/[^a-z0-9.+_-]+/g, '-').replace(/^-+|-+$/g, '');
  return slug ? `${prefix}-${slug}` : `${prefix}-${fallbackIndex}`;
}

function isVizierDashedSeparator(line: string | undefined): boolean {
  return line !== undefined && line.includes('-') && /^[-\t\s]+$/.test(line);
}

/**
 * Parses a VizieR ASU-TSV text payload into header-keyed trimmed string records.
 * Strips `#` comments and leading blank lines, locates the dashed separator row
 * at `+1` (no units row) or `+2` (optional units row, including blank rows), and
 * parses all non-empty rows thereafter.
 */
export function parseVizierAsuTsv(text: string): ReadonlyArray<Record<string, string>> {
  const rawLines = text.split(/\r?\n/);
  const nonCommentLines: string[] = [];

  for (const line of rawLines) {
    if (line.trim().startsWith('#')) {
      continue;
    }
    nonCommentLines.push(line);
  }

  let firstNonBlankIdx = -1;
  for (let i = 0; i < nonCommentLines.length; i++) {
    if (nonCommentLines[i]?.trim()) {
      firstNonBlankIdx = i;
      break;
    }
  }
  if (firstNonBlankIdx === -1) {
    return [];
  }

  const tableLines = nonCommentLines.slice(firstNonBlankIdx);
  const headerLine = tableLines[0];
  if (headerLine === undefined) {
    return [];
  }

  let separatorIdx = -1;
  if (isVizierDashedSeparator(tableLines[1])) {
    separatorIdx = 1;
  } else if (isVizierDashedSeparator(tableLines[2])) {
    separatorIdx = 2;
  }
  if (separatorIdx === -1) {
    return [];
  }

  const headers = headerLine.split('\t').map((header) => header.trim());
  const records: Array<Record<string, string>> = [];

  for (let i = separatorIdx + 1; i < tableLines.length; i++) {
    const rowLine = tableLines[i];
    if (rowLine === undefined || !rowLine.trim()) continue;
    const cells = rowLine.split('\t');
    const record: Record<string, string> = {};
    for (let colIdx = 0; colIdx < headers.length; colIdx++) {
      const header = headers[colIdx];
      if (!header) continue;
      record[header] = (cells[colIdx] ?? '').trim();
    }
    records.push(record);
  }

  return records;
}

/**
 * Parses sexagesimal hours (`"HH MM SS.sss"` or `"HH:MM:SS.sss"`) into decimal hours `[0, 24)`.
 */
export function parseSexagesimalHours(value: string): number | null {
  const trimmed = value.trim();
  if (!trimmed || trimmed.startsWith('-')) return null;

  const unsigned = trimmed.startsWith('+') ? trimmed.slice(1).trim() : trimmed;
  const parts = unsigned.split(/[\s:]+/);
  if (parts.length !== 3) return null;

  const [hhStr, mmStr, ssStr] = parts;
  if (!hhStr || !mmStr || !ssStr) return null;
  if (!/^\d+$/.test(hhStr) || !/^\d+$/.test(mmStr) || !/^\d+(?:\.\d+)?$/.test(ssStr)) {
    return null;
  }

  const hh = Number(hhStr);
  const mm = Number(mmStr);
  const ss = Number(ssStr);
  if (hh < 0 || hh >= 24 || mm < 0 || mm >= 60 || ss < 0 || ss >= 60) {
    return null;
  }

  const hours = hh + mm / 60 + ss / 3600;
  if (!Number.isFinite(hours) || hours < 0 || hours >= 24) {
    return null;
  }
  return normalizeSignedZero(hours);
}

/**
 * Parses sexagesimal degrees (`"+/-DD MM SS.ss"` or `"+/-DD:MM:SS.ss"`) into decimal degrees `[-90, 90]`,
 * preserving negative signs on `-00 ...` values.
 */
export function parseSexagesimalDegrees(value: string): number | null {
  const trimmed = value.trim();
  if (!trimmed) return null;

  const sign = trimmed.startsWith('-') ? -1 : 1;
  const unsigned =
    trimmed.startsWith('-') || trimmed.startsWith('+') ? trimmed.slice(1).trim() : trimmed;
  const parts = unsigned.split(/[\s:]+/);
  if (parts.length !== 3) return null;

  const [ddStr, mmStr, ssStr] = parts;
  if (!ddStr || !mmStr || !ssStr) return null;
  if (!/^\d+$/.test(ddStr) || !/^\d+$/.test(mmStr) || !/^\d+(?:\.\d+)?$/.test(ssStr)) {
    return null;
  }

  const dd = Number(ddStr);
  const mm = Number(mmStr);
  const ss = Number(ssStr);
  if (mm < 0 || mm >= 60 || ss < 0 || ss >= 60) {
    return null;
  }

  const degrees = sign * (dd + mm / 60 + ss / 3600);
  if (!Number.isFinite(degrees) || degrees < -90 || degrees > 90) {
    return null;
  }
  return normalizeSignedZero(degrees);
}

/**
 * Converts Galactic spherical coordinates `(lDeg, bDeg, distKpc)` to Heliocentric Galactic
 * Cartesian coordinates `[x, y, z]` in kpc (`+X` Galactic Centre, `+Y` l=90 deg, `+Z` b=+90 deg).
 */
export function galacticSphericalToCartesianKpc(
  lDeg: number,
  bDeg: number,
  distKpc: number,
): readonly [number, number, number] {
  const lRad = lDeg * DEG_TO_RADIANS;
  const bRad = bDeg * DEG_TO_RADIANS;
  const cosB = Math.cos(bRad);

  const x = distKpc * cosB * Math.cos(lRad);
  const y = distKpc * cosB * Math.sin(lRad);
  const z = distKpc * Math.sin(bRad);

  return [normalizeSignedZero(x), normalizeSignedZero(y), normalizeSignedZero(z)];
}

/**
 * Parses Reid et al. (2019) VLBI parallax maser rows (`J/ApJ/885/131/table1`) into Heliocentric Galactic kpc.
 */
export function parseReid2019MasersTsv(text: string): readonly EmpiricalMaserRecord[] {
  const rows = parseVizierAsuTsv(text);
  const records: EmpiricalMaserRecord[] = [];

  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    if (!row) continue;

    const plx = parseFiniteNumber(row.plx);
    if (plx === null || plx <= 0) continue;

    const distKpc = 1 / plx;
    if (!Number.isFinite(distKpc) || distKpc <= 0 || distKpc > MAX_GALACTIC_DISTANCE_KPC) {
      continue;
    }

    const raHours = parseSexagesimalHours(row.RAJ2000 ?? '');
    const decDeg = parseSexagesimalDegrees(row.DEJ2000 ?? '');
    if (raHours === null || decDeg === null) continue;

    const [xKpc, yKpc, zKpc] = equatorialToGalacticCartesian(raHours, decDeg, distKpc);
    const primaryName = (row.Name ?? '').trim();
    const aliasName = (row.OName ?? '').trim();

    records.push({
      id: toRecordId('maser', primaryName || aliasName, i),
      name: aliasName || primaryName || `maser-${i}`,
      arm: (row.Arm ?? '').trim(),
      xKpc,
      yKpc,
      zKpc,
      distKpc,
      weight: 1,
    });
  }

  return records;
}

function computeCoWeight(massSolar: number, wco: number | null): number {
  if (massSolar > 0) {
    return clamp(Math.log10(Math.max(100, massSolar)) / 7, 0.05, 1);
  }
  if (wco !== null && wco > 0) {
    return clamp(Math.log10(Math.max(1, wco) * 10) / 4, 0.05, 1);
  }
  return 0.1;
}

/**
 * Parses Miville-Deschênes et al. (2017) 12CO molecular cloud rows (`J/ApJ/834/57/table1`)
 * into Heliocentric Galactic kpc using the `INF` near/far distance ambiguity resolution flag.
 */
export function parseMivilleDeschenes2017CoTsv(
  text: string,
): readonly EmpiricalMolecularCloudRecord[] {
  const rows = parseVizierAsuTsv(text);
  const records: EmpiricalMolecularCloudRecord[] = [];

  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    if (!row) continue;

    const glon = parseFiniteNumber(row.GLON);
    const glat = parseFiniteNumber(row.GLAT);
    if (glon === null || glat === null) continue;

    const infFlag = parseFiniteNumber(row.INF);
    const isFar = infFlag === 1;

    const distKpc = parseFiniteNumber(isFar ? row.Dfar : row.Dnear);
    if (distKpc === null || distKpc <= 0 || distKpc > MAX_GALACTIC_DISTANCE_KPC) {
      continue;
    }

    const radiusPc = parseFiniteNumber(isFar ? row.Rfar : row.Rnear);
    const radiusKpc =
      radiusPc !== null && radiusPc > 0
        ? clamp(radiusPc * 0.001, MIN_PHYSICAL_RADIUS_KPC, MAX_CO_RADIUS_KPC)
        : MIN_PHYSICAL_RADIUS_KPC;

    const rawMass = parseFiniteNumber(isFar ? row.Mfar : row.Mnear);
    const massSolar = rawMass !== null && rawMass > 0 ? rawMass : 0;
    const wco = parseFiniteNumber(row.WCO);
    const [xKpc, yKpc, zKpc] = galacticSphericalToCartesianKpc(glon, glat, distKpc);

    records.push({
      id: toRecordId('co', row.Cloud, i),
      xKpc,
      yKpc,
      zKpc,
      distKpc,
      radiusKpc,
      massSolar,
      weight: computeCoWeight(massSolar, wco),
    });
  }

  return records;
}

function resolveWiseClassificationWeight(classification: string): number {
  switch (classification) {
    case 'K':
      return 1.0;
    case 'G':
      return 0.85;
    case 'C':
      return 0.6;
    case 'Q':
      return 0.45;
    default:
      return 0.5;
  }
}

/**
 * Parses Anderson et al. (2014) WISE H II region rows (`J/ApJS/212/1/wisecat`) into Heliocentric Galactic kpc.
 */
export function parseAnderson2014WiseHiiTsv(text: string): readonly EmpiricalHiiRegionRecord[] {
  const rows = parseVizierAsuTsv(text);
  const records: EmpiricalHiiRegionRecord[] = [];

  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    if (!row) continue;

    const glon = parseFiniteNumber(row.GLON);
    const glat = parseFiniteNumber(row.GLAT);
    const distKpc = parseFiniteNumber(row.Dist);
    if (
      glon === null ||
      glat === null ||
      distKpc === null ||
      distKpc <= 0 ||
      distKpc > MAX_GALACTIC_DISTANCE_KPC
    ) {
      continue;
    }

    const radArcsec = parseFiniteNumber(row.Rad);
    const radiusKpc =
      radArcsec !== null && radArcsec > 0
        ? clamp(distKpc * radArcsec * ARCSEC_TO_RADIANS, MIN_PHYSICAL_RADIUS_KPC, MAX_HII_RADIUS_KPC)
        : DEFAULT_HII_RADIUS_KPC;

    const wiseDesignation = (row.WISE ?? '').trim();
    const commonName = (row.Name ?? '').trim();
    const classification = (row.Cl ?? '').trim();
    const [xKpc, yKpc, zKpc] = galacticSphericalToCartesianKpc(glon, glat, distKpc);

    records.push({
      id: toRecordId('wise', wiseDesignation, i),
      name: commonName || wiseDesignation || `wise-${i}`,
      classification,
      xKpc,
      yKpc,
      zKpc,
      distKpc,
      radiusKpc,
      weight: resolveWiseClassificationWeight(classification),
    });
  }

  return records;
}

function readOptionalCatalogFile(rawDir: string, filename: string): string | null {
  const filePath = path.join(rawDir, filename);
  if (!fs.existsSync(filePath) || !fs.statSync(filePath).isFile()) {
    return null;
  }
  return fs.readFileSync(filePath, 'utf8');
}

/**
 * Loads all available empirical Galactic catalogues from `rawDir`, returning empty arrays
 * for any absent files without throwing.
 */
export function loadEmpiricalGalaxyCatalogs(rawDir: string): EmpiricalGalaxyCatalogs {
  if (!rawDir.trim()) {
    return {
      masers: [],
      molecularClouds: [],
      hiiRegions: [],
      availableSources: [],
    };
  }

  const availableSources: string[] = [];

  const masersText = readOptionalCatalogFile(rawDir, EMPIRICAL_GALAXY_CATALOG_FILENAMES.masers);
  const masers = masersText !== null ? parseReid2019MasersTsv(masersText) : [];
  if (masersText !== null) {
    availableSources.push(EMPIRICAL_GALAXY_SOURCE_IDS.masers);
  }

  const coText = readOptionalCatalogFile(
    rawDir,
    EMPIRICAL_GALAXY_CATALOG_FILENAMES.molecularClouds,
  );
  const molecularClouds = coText !== null ? parseMivilleDeschenes2017CoTsv(coText) : [];
  if (coText !== null) {
    availableSources.push(EMPIRICAL_GALAXY_SOURCE_IDS.molecularClouds);
  }

  const hiiText = readOptionalCatalogFile(rawDir, EMPIRICAL_GALAXY_CATALOG_FILENAMES.hiiRegions);
  const hiiRegions = hiiText !== null ? parseAnderson2014WiseHiiTsv(hiiText) : [];
  if (hiiText !== null) {
    availableSources.push(EMPIRICAL_GALAXY_SOURCE_IDS.hiiRegions);
  }

  return {
    masers,
    molecularClouds,
    hiiRegions,
    availableSources,
  };
}

/**
 * Parses Chen et al. (2020) Gaia DR2 3D molecular cloud rows (`J/MNRAS/493/351/table1`)
 * into Heliocentric Galactic parsecs.
 */
export function parseChen2020MolecularCloudsTsv(text: string): readonly EmpiricalNearbyCloudRecord[] {
  const rows = parseVizierAsuTsv(text);
  const records: EmpiricalNearbyCloudRecord[] = [];

  for (const row of rows) {
    const idNum = (row.ID ?? '').trim();
    if (!idNum) continue;

    const glon = parseFiniteNumber(row.GLON);
    const glat = parseFiniteNumber(row.GLAT);
    const r = parseFiniteNumber(row.r);
    const d0 = parseFiniteNumber(row.d0);
    if (
      glon === null ||
      glat === null ||
      r === null ||
      d0 === null ||
      d0 <= 0 ||
      d0 > MAX_NEARBY_CLOUD_DIST_PC ||
      r <= 0
    ) {
      continue;
    }

    // Passing distance in pc to galacticSphericalToCartesianKpc yields Heliocentric Galactic pc directly.
    const [rawX, rawY, rawZ] = galacticSphericalToCartesianKpc(glon, glat, d0);
    const radiusPc = round2(clamp(r, MIN_CHEN_CLOUD_RADIUS_PC, MAX_CHEN_CLOUD_RADIUS_PC));
    const slug = `chen-2020-cloud-${idNum}`;

    records.push({
      id: slug,
      slug,
      name: `Molecular Cloud C${idNum}`,
      positionPc: [round2(rawX), round2(rawY), round2(rawZ)],
      distPc: normalizeSignedZero(d0),
      radiusPc,
      semiAxesPc: [radiusPc, radiusPc, radiusPc],
      yawDeg: 0,
      source: 'chen-2020',
    });
  }

  return records;
}

/**
 * Parses Zucker et al. (2020) Star Formation Handbook sightlines (`J/A+A/633/A51/handbook`),
 * grouping by cloud name into Heliocentric Galactic parsec centroids and physical extents.
 */
export function parseZucker2020HandbookCloudsTsv(
  text: string,
): readonly EmpiricalNearbyCloudRecord[] {
  const rows = parseVizierAsuTsv(text);
  const grouped = new Map<string, Array<readonly [number, number, number]>>();

  for (const row of rows) {
    const rawName = (row.Name ?? '').trim();
    if (!rawName) continue;

    const glon = parseFiniteNumber(row.GLON);
    const glat = parseFiniteNumber(row.GLAT);
    const d50 = parseFiniteNumber(row.d50);
    if (
      glon === null ||
      glat === null ||
      d50 === null ||
      d50 <= 0 ||
      d50 > MAX_NEARBY_CLOUD_DIST_PC
    ) {
      continue;
    }

    const pointPc = galacticSphericalToCartesianKpc(glon, glat, d50);
    const existing = grouped.get(rawName);
    if (existing) {
      existing.push(pointPc);
    } else {
      grouped.set(rawName, [pointPc]);
    }
  }

  const records: EmpiricalNearbyCloudRecord[] = [];
  for (const [rawName, points] of grouped) {
    const displayName = rawName.replace(/_/g, ' ').trim();
    const baseSlug = displayName
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '');
    if (!baseSlug) continue;

    let sumX = 0;
    let sumY = 0;
    let sumZ = 0;
    for (const [x, y, z] of points) {
      sumX += x;
      sumY += y;
      sumZ += z;
    }

    const meanX = sumX / points.length;
    const meanY = sumY / points.length;
    const meanZ = sumZ / points.length;

    let rawRadiusPc = DEFAULT_ZUCKER_SINGLE_SIGHTLINE_RADIUS_PC;
    if (points.length > 1) {
      let maxDistFromCentroid = 0;
      for (const [x, y, z] of points) {
        const dist = Math.hypot(x - meanX, y - meanY, z - meanZ);
        if (dist > maxDistFromCentroid) {
          maxDistFromCentroid = dist;
        }
      }
      rawRadiusPc = clamp(
        maxDistFromCentroid * 0.75,
        MIN_ZUCKER_CLOUD_RADIUS_PC,
        MAX_ZUCKER_CLOUD_RADIUS_PC,
      );
    }

    const radiusPc = round2(rawRadiusPc);
    const slug = `zucker-2020-${baseSlug}`;

    records.push({
      id: slug,
      slug,
      name: displayName,
      positionPc: [round2(meanX), round2(meanY), round2(meanZ)],
      distPc: round2(Math.hypot(meanX, meanY, meanZ)),
      radiusPc,
      semiAxesPc: [radiusPc, radiusPc, radiusPc],
      yawDeg: 0,
      source: 'zucker-2020',
    });
  }

  return records;
}

/**
 * Loads optional nearby molecular cloud catalogues (Zucker 2020 & Chen 2020) from `rawDir`,
 * returning empty arrays when `rawDir` is blank or the TSV files are absent.
 */
export function loadEmpiricalNearbyClouds(rawDir: string): {
  readonly zuckerClouds: readonly EmpiricalNearbyCloudRecord[];
  readonly chenClouds: readonly EmpiricalNearbyCloudRecord[];
} {
  if (!rawDir.trim()) {
    return {
      zuckerClouds: [],
      chenClouds: [],
    };
  }

  const zuckerText = readOptionalCatalogFile(
    rawDir,
    EMPIRICAL_NEARBY_CLOUD_FILENAMES.zuckerClouds,
  );
  const chenText = readOptionalCatalogFile(rawDir, EMPIRICAL_NEARBY_CLOUD_FILENAMES.chenClouds);

  return {
    zuckerClouds: zuckerText !== null ? parseZucker2020HandbookCloudsTsv(zuckerText) : [],
    chenClouds: chenText !== null ? parseChen2020MolecularCloudsTsv(chenText) : [],
  };
}
