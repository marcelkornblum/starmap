import type {
  CircumstellarDiskRecord,
  ExoplanetRecord,
  PlanetComposition,
  StellarComponent,
  SystemSummaryNode,
  SystemTag,
} from '../../src/types/astro';
import { DEG_TO_RADIANS, RADIANS_TO_DEG } from '../../src/utils/astroCoordinates';
import { resolveStellarClassificationFromSpectrum, resolveStellarReticleType } from '../../src/utils/astroPrecalculation';
import { formatSectorId } from '../../src/utils/sectorMath';
import { addKeyVariants, getStrippedSystemBaseName, isDuplicateCatalogRecord, mergeSystemAliases, pruneAbsorbedCollections } from './systemNomenclature';
import type { ConsolidateMultiStarSystemsParams } from './types';

function getCatalogIdPriority(id: string): number {
  if (id === 'sol') return 0;
  if (id.startsWith('exo-')) return 2;
  return 1;
}

const ANGULAR_BIN_DEG = 0.5;
const NUM_LAT_BINS = Math.round(180 / ANGULAR_BIN_DEG);
// Covers cosTheta >= 0.999995 (~0.181 deg)
const MAX_ANGULAR_SEP_DEG = 0.2;

function getLatBin(latDeg: number): number {
  return Math.min(NUM_LAT_BINS - 1, Math.max(0, Math.floor((latDeg + 90) / ANGULAR_BIN_DEG)));
}

function getNumLonBinsForLatBin(latBin: number): number {
  const centerLat = latBin * ANGULAR_BIN_DEG - 90 + ANGULAR_BIN_DEG * 0.5;
  const cosLat = Math.max(0.05, Math.cos(centerLat * DEG_TO_RADIANS));
  return Math.max(1, Math.round((360 * cosLat) / ANGULAR_BIN_DEG));
}

function getLonBin(lonDeg: number, numLonBins: number): number {
  return Math.min(numLonBins - 1, Math.max(0, Math.floor((lonDeg / 360) * numLonBins)));
}

export function compareComponentsByMagnitude(a: { id: string; mag?: number }, b: { id: string; mag?: number }): number {
  const priorityDiff = getCatalogIdPriority(a.id) - getCatalogIdPriority(b.id);
  if (priorityDiff !== 0) return priorityDiff;
  const magA = a.mag;
  const magB = b.mag;
  const finA = magA !== undefined && Number.isFinite(magA);
  const finB = magB !== undefined && Number.isFinite(magB);
  if (finA && finB && magA !== magB) return magA - magB;
  if (finA !== finB) return finA ? -1 : 1;
  return a.id.localeCompare(b.id);
}

export function consolidateMultiStarSystems(params: ConsolidateMultiStarSystemsParams): {
  consolidatedCount: number;
  totalSystemsReduced: number;
  absorbedIdToPrimary: Map<string, { id: string; name: string }>;
} {
  const summaryMap = new Map<string, SystemSummaryNode>();
  const addAll = (list?: Iterable<SystemSummaryNode>) => {
    if (list) for (const s of list) if (!summaryMap.has(s.id)) summaryMap.set(s.id, s);
  };
  addAll(params.cataloguedSummaries);
  if (params.sectorMap) for (const list of params.sectorMap.values()) addAll(list);
  addAll(params.local10pcSystems);
  addAll(params.referenceBrightSystems);
  addAll(params.exoplanetHostSummaries);

  const summaries = Array.from(summaryMap.values());
  const n = summaries.length;
  if (n <= 1) return { consolidatedCount: 0, totalSystemsReduced: 0, absorbedIdToPrimary: new Map() };

  const isSol = (s: SystemSummaryNode): boolean =>
    s.id === 'sol' || s.id === 'hyg-0' || s.name === 'Sol' || (s.x === 0 && s.y === 0 && s.z === 0);

  const parent = Array.from({ length: n }, (_, i) => i);
  const find = (i: number): number => (parent[i] === i ? i : (parent[i] = find(parent[i]!)));
  const union = (i: number, j: number) => { const ri = find(i); const rj = find(j); if (ri !== rj) parent[ri] = rj; };

  const starData: ({ dist: number; ux: number; uy: number; uz: number; latDeg: number; lonDeg: number } | null)[] = [];
  const keyToStarIndices = new Map<string, number[]>();

  for (let i = 0; i < n; i++) {
    const s = summaries[i]!;
    if (isSol(s)) { starData.push(null); continue; }
    const dist = s.dist > 0 ? s.dist : Math.hypot(s.x, s.y, s.z);
    const inv = dist > 0 ? 1 / dist : 0;
    const [ux, uy, uz] = [s.x * inv, s.y * inv, s.z * inv];
    const latDeg = Math.asin(Math.max(-1, Math.min(1, uz))) * RADIANS_TO_DEG;
    const lonDeg = (Math.atan2(uy, ux) * RADIANS_TO_DEG + 360) % 360;

    const keys = new Set<string>();
    addKeyVariants(keys, s.name);
    if (s.properName) addKeyVariants(keys, s.properName);
    const aliases = params.starAliasesById?.get(s.id);
    if (aliases) for (const a of aliases) addKeyVariants(keys, a);

    for (const k of keys) {
      let b = keyToStarIndices.get(k);
      if (!b) keyToStarIndices.set(k, (b = []));
      b.push(i);
    }
    starData.push({ dist, ux, uy, uz, latDeg, lonDeg });
  }

  // Condition 1: 3D Euclidean distance d <= 0.08 pc
  const DIST_SQ_PROXIMITY = 0.08 * 0.08;
  const CELL_SIZE_3D = 0.08;
  const grid3D = new Map<string, number[]>();
  for (let i = 0; i < n; i++) {
    const s = summaries[i]!;
    if (isSol(s)) continue;
    const k = `${Math.floor(s.x / CELL_SIZE_3D)}_${Math.floor(s.y / CELL_SIZE_3D)}_${Math.floor(s.z / CELL_SIZE_3D)}`;
    let c = grid3D.get(k);
    if (!c) grid3D.set(k, (c = []));
    c.push(i);
  }

  for (let i = 0; i < n; i++) {
    const s1 = summaries[i]!;
    if (isSol(s1)) continue;
    const cx = Math.floor(s1.x / CELL_SIZE_3D); const cy = Math.floor(s1.y / CELL_SIZE_3D); const cz = Math.floor(s1.z / CELL_SIZE_3D);
    for (let dx = -1; dx <= 1; dx++) {
      for (let dy = -1; dy <= 1; dy++) {
        for (let dz = -1; dz <= 1; dz++) {
          const list = grid3D.get(`${cx + dx}_${cy + dy}_${cz + dz}`);
          if (list) for (const j of list) {
            if (j > i && !isSol(summaries[j]!)) {
              const [diffX, diffY, diffZ] = [s1.x - summaries[j]!.x, s1.y - summaries[j]!.y, s1.z - summaries[j]!.z];
              if (diffX * diffX + diffY * diffY + diffZ * diffZ <= DIST_SQ_PROXIMITY) union(i, j);
            }
          }
        }
      }
    }
  }

  // Condition 2: Stripped base name key match AND d <= 0.85 pc
  const DIST_SQ_NAME_MATCH = 0.85 * 0.85;
  for (const bucket of keyToStarIndices.values()) {
    if (bucket.length < 2) continue;
    for (let a = 0; a < bucket.length; a++) {
      const s1 = summaries[bucket[a]!]!;
      for (let b = a + 1; b < bucket.length; b++) {
        const s2 = summaries[bucket[b]!]!;
        const [dx, dy, dz] = [s1.x - s2.x, s1.y - s2.y, s1.z - s2.z];
        if (dx * dx + dy * dy + dz * dz <= DIST_SQ_NAME_MATCH) union(bucket[a]!, bucket[b]!);
      }
    }
  }

  // Condition 3: Angular proximity from Sol
  const angularGrid = new Map<string, number[]>();
  for (let i = 0; i < n; i++) {
    const data = starData[i];
    if (!data) continue;
    const latBin = getLatBin(data.latDeg);
    const numLonBins = getNumLonBinsForLatBin(latBin);
    const lonBin = getLonBin(data.lonDeg, numLonBins);
    const k = `${latBin}_${lonBin}`;
    let c = angularGrid.get(k);
    if (!c) angularGrid.set(k, (c = []));
    c.push(i);
  }

  for (let i = 0; i < n; i++) {
    const d1 = starData[i];
    if (!d1) continue;
    const latBin = getLatBin(d1.latDeg);
    const cosAtLat = Math.cos(Math.min(89.999, Math.abs(d1.latDeg)) * DEG_TO_RADIANS);
    const lonHalfSpanDeg = cosAtLat > 1e-4 ? Math.min(180, MAX_ANGULAR_SEP_DEG / cosAtLat) : 180;
    for (let dLat = -1; dLat <= 1; dLat++) {
      const candLatBin = latBin + dLat;
      if (candLatBin < 0 || candLatBin >= NUM_LAT_BINS) continue;
      const candNumLonBins = getNumLonBinsForLatBin(candLatBin);
      const centerLonBin = getLonBin(d1.lonDeg, candNumLonBins);
      const dLonMax = Math.min(
        Math.floor(candNumLonBins / 2),
        Math.max(1, Math.ceil(lonHalfSpanDeg / (360 / candNumLonBins))),
      );
      const scanAllLon = dLonMax * 2 + 1 >= candNumLonBins;
      const startLon = scanAllLon ? 0 : -dLonMax;
      const endLon = scanAllLon ? candNumLonBins - 1 : dLonMax;

      for (let step = startLon; step <= endLon; step++) {
        const candLonBin = scanAllLon ? step : (centerLonBin + step + candNumLonBins) % candNumLonBins;
        const candidates = angularGrid.get(`${candLatBin}_${candLonBin}`);
        if (candidates) for (const j of candidates) {
          if (j > i && starData[j]) {
            const d2 = starData[j]!;
            const cosTheta = d1.ux * d2.ux + d1.uy * d2.uy + d1.uz * d2.uz;
            if (cosTheta >= 0.999995) {
              const minDist = Math.min(d1.dist, d2.dist);
              if (minDist > 0 && Math.abs(d1.dist - d2.dist) / minDist <= 0.12) {
                if (Math.sqrt(Math.max(0, 1 - cosTheta * cosTheta)) * minDist <= 0.025) union(i, j);
              }
            }
          }
        }
      }
    }
  }

  const groups = new Map<number, number[]>();
  for (let i = 0; i < n; i++) {
    if (!isSol(summaries[i]!)) {
      const root = find(i);
      let list = groups.get(root);
      if (!list) groups.set(root, (list = []));
      list.push(i);
    }
  }

  let consolidatedCount = 0;
  let totalSystemsReduced = 0;
  const allAbsorbedIds = new Set<string>();
  const absorbedIdToPrimary = new Map<string, { id: string; name: string }>();

  for (const groupIndices of groups.values()) {
    if (groupIndices.length < 2) continue;
    consolidatedCount++;
    totalSystemsReduced += groupIndices.length - 1;

    const components = groupIndices.map((idx) => summaries[idx]!).sort(compareComponentsByMagnitude);
    const primary = components[0]!;
    const secondaries = components.slice(1);
    const canonicalName = getStrippedSystemBaseName(primary.name);
    const canonicalSectorId = formatSectorId(primary.x, primary.y, primary.z);

    if (primary.sectorId !== canonicalSectorId) {
      if (params.sectorMap) {
        const oldBucket = params.sectorMap.get(primary.sectorId);
        if (oldBucket) {
          const idx = oldBucket.indexOf(primary);
          if (idx !== -1) oldBucket.splice(idx, 1);
        }
        let targetBucket = params.sectorMap.get(canonicalSectorId);
        if (!targetBucket) {
          targetBucket = [];
          params.sectorMap.set(canonicalSectorId, targetBucket);
        }
        if (!targetBucket.includes(primary)) targetBucket.push(primary);
      }
      primary.sectorId = canonicalSectorId;
    }

    for (const sec of secondaries) {
      allAbsorbedIds.add(sec.id);
      absorbedIdToPrimary.set(sec.id, { id: primary.id, name: canonicalName });
    }

    let effectiveStarCount = components[0]!.starCount || 1;
    for (let k = 1; k < components.length; k++) {
      if (!components.slice(0, k).some((prev) => isDuplicateCatalogRecord(components[k]!, prev))) {
        effectiveStarCount += components[k]!.starCount || 1;
      }
    }
    primary.starCount = Math.max(1, effectiveStarCount);
    primary.name = canonicalName;
    const properComp = components.find((c) => Boolean(c.properName && c.properName.trim().length > 0));
    primary.properName = properComp?.properName
      ? getStrippedSystemBaseName(properComp.properName)
      : primary.properName ? getStrippedSystemBaseName(primary.properName) : undefined;

    const spects = components.map((c) => c.spect?.trim()).filter((s): s is string => Boolean(s && s !== 'Unknown')).slice(0, 3);
    if (spects.length > 0) primary.spect = spects.join(' + ');

    primary.classification = resolveStellarClassificationFromSpectrum(primary.spect);
    primary.reticleType = resolveStellarReticleType(primary.classification, (primary.starCount ?? 1) > 1);
    primary.planetCount = components.reduce((sum, c) => sum + (c.planetCount || 0), 0);
    primary.hasHabitableCandidate = components.some((c) => Boolean(c.hasHabitableCandidate));

    const mergedCensus = new Set<PlanetComposition>();
    for (const c of components) if (Array.isArray(c.planetCensus)) for (const cat of c.planetCensus) mergedCensus.add(cat);
    if (mergedCensus.size > 0) primary.planetCensus = Array.from(mergedCensus);

    let mergedCompCounts: [number, number, number, number] | undefined;
    for (const c of components) {
      if (c.planetCompositionCounts) {
        const counts = c.planetCompositionCounts;
        if (!mergedCompCounts) mergedCompCounts = [0, 0, 0, 0];
        mergedCompCounts = [
          mergedCompCounts[0] + (counts[0] ?? 0),
          mergedCompCounts[1] + (counts[1] ?? 0),
          mergedCompCounts[2] + (counts[2] ?? 0),
          mergedCompCounts[3] + (counts[3] ?? 0),
        ];
      }
    }
    if (mergedCompCounts) primary.planetCompositionCounts = mergedCompCounts;

    const mergedTags = new Set<SystemTag>();
    for (const c of components) if (c.tags) for (const t of c.tags) mergedTags.add(t);
    if (mergedTags.size > 0) primary.tags = Array.from(mergedTags);

    let mergedHazardMask = 0;
    for (const c of components) if (c.hazardMask) mergedHazardMask |= c.hazardMask;
    if (mergedHazardMask > 0) primary.hazardMask = mergedHazardMask;

    if (primary.planetCount > 0 && params.exoplanetHostSummaries && !params.exoplanetHostSummaries.some((s) => s.id === primary.id)) {
      params.exoplanetHostSummaries.push(primary);
    }

    mergeSystemAliases(primary, secondaries, params.starAliasesById);

    if (params.allSystemManifests || params.sectorManifestsMap) {
      const allPlanets: ExoplanetRecord[] = [];
      const allDisks: CircumstellarDiskRecord[] = [];
      const seenP = new Set<string>(); const seenD = new Set<string>();

      for (const c of components) {
        const m = params.allSystemManifests?.find((man) => man.id === c.id);
        if (m?.planets) for (const p of m.planets) if (!seenP.has(p.id)) { seenP.add(p.id); allPlanets.push(p); }
        if (m?.disks) for (const d of m.disks) if (!seenD.has(d.id)) { seenD.add(d.id); allDisks.push(d); }
      }

      const distinctComponents = components.filter((comp, idx) =>
        idx === 0 || !components.slice(0, idx).some((prev) => isDuplicateCatalogRecord(comp, prev)),
      );

      const stellarComponents: StellarComponent[] = distinctComponents.map((comp, idx) => {
        const desig = String.fromCharCode(65 + idx);
        const ex = params.allSystemManifests?.find((m) => m.id === comp.id)?.stars
          .find((st) => st.componentDesignation === 'A' || st.id === comp.id || st.name === comp.name);
        const compClass = comp.classification ?? resolveStellarClassificationFromSpectrum(comp.spect);
        return {
          id: `${primary.id}-${desig}`, name: comp.name, componentDesignation: desig,
          spectralType: comp.spect || 'Unknown', mag: comp.mag, absmag: comp.absmag,
          reticleType: ex?.reticleType ?? resolveStellarReticleType(compClass, false),
          ...(ex?.luminosityLsun !== undefined ? { luminosityLsun: ex.luminosityLsun } : {}),
          ...(ex?.massMsun !== undefined ? { massMsun: ex.massMsun } : {}),
          ...(ex?.radiusRsun !== undefined ? { radiusRsun: ex.radiusRsun } : {}),
          ...(ex?.effectiveTempK !== undefined ? { effectiveTempK: ex.effectiveTempK } : {}),
        };
      });

      let primaryManifest = params.allSystemManifests?.find((m) => m.id === primary.id);
      if (!primaryManifest && params.allSystemManifests) {
        primaryManifest = {
          id: primary.id, name: primary.name, properName: primary.properName,
          x: primary.x, y: primary.y, z: primary.z, dist: primary.dist, sectorId: canonicalSectorId,
          stars: stellarComponents, planets: allPlanets,
        };
        params.allSystemManifests.push(primaryManifest);
      }
      if (primaryManifest) {
        if (params.sectorManifestsMap) {
          if (primaryManifest.sectorId && primaryManifest.sectorId !== canonicalSectorId) {
            const oldBucket = params.sectorManifestsMap.get(primaryManifest.sectorId);
            if (oldBucket) {
              const idx = oldBucket.indexOf(primaryManifest);
              if (idx !== -1) oldBucket.splice(idx, 1);
            }
          }
          let bucket = params.sectorManifestsMap.get(canonicalSectorId);
          if (!bucket) {
            bucket = [];
            params.sectorManifestsMap.set(canonicalSectorId, bucket);
          }
          if (!bucket.includes(primaryManifest)) bucket.push(primaryManifest);
        }
        primaryManifest.sectorId = canonicalSectorId;
        primaryManifest.name = primary.name;
        if (primary.properName) primaryManifest.properName = primary.properName;
        primaryManifest.stars = stellarComponents;
        primaryManifest.planets = allPlanets;
        if (allDisks.length > 0) primaryManifest.disks = allDisks;
        if (primary.planetCompositionCounts) primaryManifest.planetCompositionCounts = primary.planetCompositionCounts;
        if (primary.hasHabitableCandidate !== undefined) primaryManifest.hasHabitableCandidate = primary.hasHabitableCandidate;
        if (primary.tags) primaryManifest.tags = primary.tags;
        if (primary.hazardMask && primary.hazardMask > 0) primaryManifest.hazardMask = primary.hazardMask;
      }
    }
  }

  if (allAbsorbedIds.size > 0) pruneAbsorbedCollections(params, allAbsorbedIds);

  return { consolidatedCount, totalSystemsReduced, absorbedIdToPrimary };
}
