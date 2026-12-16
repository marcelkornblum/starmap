import fs from 'node:fs';
import path from 'node:path';
import {
  isIsmStructuresOverlay,
  type IsmStructureRecord,
  type IsmStructuresOverlay,
} from '../../src/types/ismOverlay';
import {
  loadEmpiricalNearbyClouds,
  type EmpiricalNearbyCloudRecord,
} from './empiricalGalaxyCatalogs';
import { FULL_GALACTIC_STRUCTURES, type GalacticStructureEntry } from './seedCatalogs';

const OVERLAP_DISTANCE_FACTOR = 0.6;
const GENERIC_ISM_NAME_TOKENS: ReadonlySet<string> = new Set([
  'molecular',
  'cloud',
  'clouds',
  'complex',
  'nebula',
  'dark',
  'interstellar',
]);

export interface BuildIsmStructuresOverlayOptions {
  readonly seedEntries?: readonly GalacticStructureEntry[];
  readonly empiricalClouds?: readonly EmpiricalNearbyCloudRecord[];
}

export interface WriteIsmStructuresOverlayOptions {
  readonly seedEntries?: readonly GalacticStructureEntry[];
  readonly rawDir?: string;
  readonly empiricalClouds?: readonly EmpiricalNearbyCloudRecord[];
}

function isSeedEntryArray(
  value: BuildIsmStructuresOverlayOptions | readonly GalacticStructureEntry[],
): value is readonly GalacticStructureEntry[] {
  return Array.isArray(value);
}

function normaliseCloudName(name: string): string {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function stripGenericIsmTokens(normalisedName: string): string {
  if (!normalisedName) return '';
  return normalisedName
    .split(' ')
    .filter((token) => token.length > 0 && !GENERIC_ISM_NAME_TOKENS.has(token))
    .join(' ');
}

function isMatchingCloudName(candidateName: string, existingName: string): boolean {
  const normCandidate = normaliseCloudName(candidateName);
  const normExisting = normaliseCloudName(existingName);
  if (!normCandidate || !normExisting) return false;
  if (normCandidate === normExisting) return true;

  const coreCandidate = stripGenericIsmTokens(normCandidate);
  const coreExisting = stripGenericIsmTokens(normExisting);
  if (!coreCandidate || !coreExisting) return false;
  if (coreCandidate === coreExisting) return true;

  const shorter = coreCandidate.length <= coreExisting.length ? coreCandidate : coreExisting;
  const longer = coreCandidate.length <= coreExisting.length ? coreExisting : coreCandidate;
  if (shorter.length < 3) return false;

  return ` ${longer} `.includes(` ${shorter} `);
}

function isDuplicateEmpiricalCloud(
  cloud: EmpiricalNearbyCloudRecord,
  emitted: readonly IsmStructureRecord[],
): boolean {
  const [cx, cy, cz] = cloud.positionPc;
  for (const existing of emitted) {
    if (existing.id === cloud.id || isMatchingCloudName(cloud.name, existing.name)) {
      return true;
    }
    if (existing.kind !== 'cloud') {
      continue;
    }
    const [ex, ey, ez] = existing.positionPc;
    const distPc = Math.hypot(cx - ex, cy - ey, cz - ez);
    const thresholdPc = OVERLAP_DISTANCE_FACTOR * (existing.radiusPc + cloud.radiusPc);
    if (distPc <= thresholdPc) {
      return true;
    }
  }
  return false;
}

/**
 * Builds the validated neighbourhood-scale ISM structures overlay from galactic structure seed entries
 * and optional empirical nearby molecular clouds (Zucker 2020 first, then Chen 2020).
 */
export function buildIsmStructuresOverlay(
  options?: BuildIsmStructuresOverlayOptions,
): IsmStructuresOverlay;
export function buildIsmStructuresOverlay(
  seedEntries?: readonly GalacticStructureEntry[],
  empiricalClouds?: readonly EmpiricalNearbyCloudRecord[],
): IsmStructuresOverlay;
export function buildIsmStructuresOverlay(
  seedOrOptions:
    | BuildIsmStructuresOverlayOptions
    | readonly GalacticStructureEntry[] = FULL_GALACTIC_STRUCTURES,
  empiricalCloudsArg: readonly EmpiricalNearbyCloudRecord[] = [],
): IsmStructuresOverlay {
  const seedEntries = isSeedEntryArray(seedOrOptions)
    ? seedOrOptions
    : (seedOrOptions.seedEntries ?? FULL_GALACTIC_STRUCTURES);
  const empiricalClouds = isSeedEntryArray(seedOrOptions)
    ? empiricalCloudsArg
    : (seedOrOptions.empiricalClouds ?? []);

  const structures: IsmStructureRecord[] = [];

  for (const entry of seedEntries) {
    if (
      entry.type !== 'InterstellarMedium' ||
      entry.ismKind === undefined ||
      typeof entry.radiusPc !== 'number' ||
      !Number.isFinite(entry.radiusPc) ||
      entry.radiusPc <= 0
    ) {
      continue;
    }

    const r = entry.radiusPc;
    structures.push({
      id: entry.id,
      slug: entry.id,
      name: entry.name,
      kind: entry.ismKind,
      type: 'InterstellarMedium',
      positionPc: [entry.x, entry.y, entry.z],
      radiusPc: r,
      semiAxesPc: entry.semiAxesPc ?? [r, r, r],
      yawDeg: entry.yawDeg ?? 0,
      confidence: entry.confidence ?? 'confirmed',
    });
  }

  const orderedEmpiricalClouds = [
    ...empiricalClouds.filter((cloud) => cloud.source === 'zucker-2020'),
    ...empiricalClouds.filter((cloud) => cloud.source !== 'zucker-2020'),
  ];

  for (const cloud of orderedEmpiricalClouds) {
    if (isDuplicateEmpiricalCloud(cloud, structures)) {
      continue;
    }

    structures.push({
      id: cloud.id,
      slug: cloud.slug,
      name: cloud.name,
      kind: 'cloud',
      type: 'InterstellarMedium',
      positionPc: cloud.positionPc,
      radiusPc: cloud.radiusPc,
      semiAxesPc: cloud.semiAxesPc,
      yawDeg: cloud.yawDeg,
      confidence: 'confirmed',
    });
  }

  const overlay: IsmStructuresOverlay = {
    v: 1,
    structures,
  };

  if (!isIsmStructuresOverlay(overlay)) {
    throw new Error('Invalid ISM structures overlay payload generated from seed catalogue.');
  }

  return overlay;
}

/**
 * Writes `ism-structures.json` inside `overlaysDir` and returns the structure count and byte size.
 */
export function writeIsmStructuresOverlay(
  overlaysDir: string,
  options?: WriteIsmStructuresOverlayOptions,
): { readonly structureCount: number; readonly bytes: number } {
  const resolvedDir = path.resolve(overlaysDir);
  if (!fs.existsSync(resolvedDir)) {
    fs.mkdirSync(resolvedDir, { recursive: true });
  }

  let empiricalClouds: readonly EmpiricalNearbyCloudRecord[] = [];
  if (options?.empiricalClouds !== undefined) {
    empiricalClouds = options.empiricalClouds;
  } else if (options?.rawDir && options.rawDir.trim().length > 0) {
    const { zuckerClouds, chenClouds } = loadEmpiricalNearbyClouds(options.rawDir);
    empiricalClouds = [...zuckerClouds, ...chenClouds];
  }

  const overlay = buildIsmStructuresOverlay({
    seedEntries: options?.seedEntries,
    empiricalClouds,
  });
  const payload = JSON.stringify(overlay);
  const bytes = Buffer.byteLength(payload, 'utf8');
  fs.writeFileSync(path.join(resolvedDir, 'ism-structures.json'), payload, 'utf8');

  return {
    structureCount: overlay.structures.length,
    bytes,
  };
}
