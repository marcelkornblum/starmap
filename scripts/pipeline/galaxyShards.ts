import {
  DEG_TO_RAD,
  GALAXY_CONFIDENCE_CANDIDATE,
  GALAXY_CONFIDENCE_CONFIRMED,
  PC_PER_KPC,
} from '../../src/config/galacticConstants';
import type { GalacticStructureRecord } from '../../src/types/astroStructures';
import {
  GALAXY_SHARDS_INDEX_VERSION,
  MAX_RENDERABLE_ELLIPSOID_SEMI_AXIS_PC,
  isStructureSymbolType,
  type GalaxyShardTileDescriptor,
  type GalaxyShardsIndexManifest,
  type GalaxyTileAabb,
} from '../../src/types/galaxyShards';
import { isBulkGalacticStructureId } from './bulkIdPrefixes';
import {
  resolveDefaultStructureDescription,
  resolveStructureReticleType,
} from '../../src/utils/astroPrecalculation';
import {
  GALAXY_TILE_MIN_SEMI_AXIS_PC,
  GalaxyHullKindCode,
  type GalaxyTileEllipsoidRecord,
  type GalaxyTileLod,
  type GalaxyTileMeshBlock,
  encodeGalaxyTile,
} from '../../src/utils/galaxyTileCodec';
import {
  type GalacticStructureSourcePaths,
  loadAllGalacticStructures,
} from './galacticStructures';
import {
  loadAnderson2014WiseHii,
  type AndersonHiiRecord,
} from './surveys/anderson2014WiseHii';
import {
  buildCahlon3dCloudMeshes,
  loadCahlon2023Clouds,
  type Cahlon2023Dataset,
  type CahlonCloudSummary,
} from './surveys/cahlon2023';
import {
  loadChen2020Clouds,
  type ChenCloudRecord,
} from './surveys/chen2020Clouds';
import {
  buildRadcliffeWaveSpineMesh,
  loadKonietzka2024RadcliffeWave,
  type Konietzka2024Dataset,
} from './surveys/konietzka2024';
import {
  loadMiville2017CoClouds,
  type MivilleCoCloudRecord,
} from './surveys/miville2017Co';
import {
  buildLocalBubbleMeshFromHealpixShell,
  loadONeill2024LocalBubble,
  type ONeillLocalBubbleShell,
} from './surveys/oneill2024';
import {
  loadRedfield2008Clic,
  type RedfieldClicCloud,
} from './surveys/redfield2008';
import {
  loadReid2019Masers,
  type ReidMaserRecord,
} from './surveys/reid2019Masers';
import {
  DEFAULT_EMPIRICAL_GALAXY_SOURCE_PATHS,
  type EmpiricalGalaxySourcePaths,
} from './surveys/surveyPaths';
import {
  loadZucker2020Handbook,
  type Zucker2020Dataset,
} from './surveys/zucker2020';
import { buildGalacticOrientedEllipsoid } from './geometry/primitives';

const DEDUP_CELL_SIZE_PC = 100;
const DEDUP_DISTANCE_FACTOR = 0.35;
const MIN_DEDUP_RADIUS_PC = 5.0;
const MIN_DEDUPLICATED_EMPIRICAL_STRUCTURES = 15_000;
const MIN_LOCAL_BUBBLE_TRIANGLES = 1_000;
const MIN_CAHLON_MESH_COUNT = 40;

type DeduplicationClass =
  | 'cavity-bubble'
  | 'radcliffe-spine'
  | 'local-ism-cloud'
  | 'molecular-cloud'
  | 'hii-region'
  | 'reid-maser'
  | 'open-cluster'
  | 'globular-cluster'
  | 'pulsar'
  | 'snr'
  | 'pne'
  | 'landmark';

export interface EmpiricalStructureDatasets {
  readonly baseStructures: readonly GalacticStructureRecord[];
  readonly oneill: ONeillLocalBubbleShell;
  readonly cahlon: Cahlon2023Dataset;
  readonly konietzka: Konietzka2024Dataset;
  readonly zucker: Zucker2020Dataset;
  readonly redfield: readonly RedfieldClicCloud[];
  readonly reidMasers: readonly ReidMaserRecord[];
  readonly chenClouds: readonly ChenCloudRecord[];
  readonly mivilleClouds: readonly MivilleCoCloudRecord[];
  readonly andersonHii: readonly AndersonHiiRecord[];
  readonly layerReferencedIds?: ReadonlySet<string>;
}

export interface ConsolidatedGalacticHullEntry {
  readonly entityId: string;
  readonly characteristicRadiusPc: number;
  readonly center: readonly [number, number, number];
  readonly isCanonicalSeed: boolean;
  readonly massSolar?: number;
  readonly memberCount?: number;
  readonly mesh?: GalaxyTileMeshBlock;
  readonly ellipsoid?: GalaxyTileEllipsoidRecord;
}

export interface ConsolidatedGalacticCatalog {
  readonly structures: GalacticStructureRecord[];
  readonly hulls: readonly ConsolidatedGalacticHullEntry[];
  readonly counts: {
    readonly baseStructures: number;
    readonly localBubbleTriangles: number;
    readonly cahlonMeshes: number;
    readonly radcliffeCoClouds: number;
    readonly zuckerComplexes: number;
    readonly redfieldClicClouds: number;
    readonly reidMasers: number;
    readonly chenClouds: number;
    readonly mivilleCoClouds: number;
    readonly andersonHiiRegions: number;
    readonly deduplicatedTotal: number;
    readonly mergedDuplicates: number;
  };
}

interface CandidateEntry {
  id: string;
  record: GalacticStructureRecord;
  readonly sourceSurvey: string;
  readonly physicalClass: DeduplicationClass;
  readonly precedence: number;
  readonly characteristicRadiusPc: number;
  isCanonicalSeed: boolean;
  isLayerReferenced: boolean;
  readonly massSolar?: number;
  readonly memberCount?: number;
  mesh?: GalaxyTileMeshBlock;
  ellipsoid?: GalaxyTileEllipsoidRecord;
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

function ellipsoidToSemiAxesPc(
  ellipsoid: GalaxyTileEllipsoidRecord,
): [number, number, number] {
  return [
    round2(ellipsoid.semiAxes[0]),
    round2(ellipsoid.semiAxes[1]),
    round2(ellipsoid.semiAxes[2]),
  ];
}

function resolveBaseStructureCitation(base: GalacticStructureRecord): string {
  if (base.sourceCitation) return base.sourceCitation;
  if (base.id.startsWith('cluster-')) return 'Cantat-Gaudin et al. (2020, A&A)';
  if (base.id.startsWith('globular-')) return 'Harris (2010)';
  if (base.id.startsWith('pulsar-')) return 'ATNF Pulsar Catalogue (Manchester et al. 2005)';
  if (base.id.startsWith('snr-')) return 'Green (2019) SNR Catalogue';
  if (base.id.startsWith('pne-')) return 'HASH / Strasbourg-ESO Planetary Nebulae';
  if (base.id.startsWith('ngc-')) return 'OpenNGC';
  return 'IAU / SIMBAD Canonical Reference';
}

function slugifyId(raw: string): string {
  const normalized = raw
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return normalized || 'item';
}

function normalizeLookupToken(raw: string): string {
  return raw
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
}

function allocateUniqueId(baseId: string, usedIds: Set<string>): string {
  if (!usedIds.has(baseId)) {
    usedIds.add(baseId);
    return baseId;
  }
  let suffix = 2;
  while (usedIds.has(`${baseId}-${suffix}`)) {
    suffix++;
  }
  const unique = `${baseId}-${suffix}`;
  usedIds.add(unique);
  return unique;
}

function mergeUniqueDesignations(
  existing: readonly string[],
  incoming: readonly string[],
): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  const add = (value: string): void => {
    const trimmed = value.trim();
    if (!trimmed) return;
    const key = normalizeLookupToken(trimmed);
    if (!key || seen.has(key)) return;
    seen.add(key);
    out.push(trimmed);
  };
  for (const item of existing) add(item);
  for (const item of incoming) add(item);
  return out;
}

export function resolveStructureHullKindCode(type: GalacticStructureRecord['type']): GalaxyHullKindCode {
  switch (type) {
    case 'OpenCluster':
    case 'GlobularCluster':
    case 'MovingGroup':
    case 'DeepSkyLandmark':
      return GalaxyHullKindCode.StellarCluster;
    case 'SupernovaRemnant':
      return GalaxyHullKindCode.SupernovaRemnant;
    case 'EmissionNebula':
    case 'PlanetaryNebula':
      return GalaxyHullKindCode.HiiRegion;
    default:
      return GalaxyHullKindCode.MolecularCloud;
  }
}

function resolvePhysicalClass(struct: GalacticStructureRecord): DeduplicationClass {
  if (struct.id === 'local-bubble') return 'cavity-bubble';
  if (struct.id === 'radcliffe-wave') return 'radcliffe-spine';
  switch (struct.type) {
    case 'OpenCluster':
    case 'MovingGroup':
      return 'open-cluster';
    case 'GlobularCluster':
      return 'globular-cluster';
    case 'Pulsar':
      return 'pulsar';
    case 'SupernovaRemnant':
      return 'snr';
    case 'PlanetaryNebula':
      return 'pne';
    case 'EmissionNebula':
      return 'hii-region';
    case 'DeepSkyLandmark':
      return 'landmark';
    default:
      return 'molecular-cloud';
  }
}

function isSeedClicCloud(struct: GalacticStructureRecord): boolean {
  if (struct.type !== 'InterstellarMedium' || struct.dist > 15) return false;
  return struct.designations.some(
    (designation) => designation === 'LIC' || /^CLIC\b/i.test(designation),
  );
}

function findMatchingSeedClic(
  clic: RedfieldClicCloud,
  seedClics: readonly GalacticStructureRecord[],
): GalacticStructureRecord | undefined {
  const codeKey = normalizeLookupToken(clic.code);
  const nameKey = normalizeLookupToken(clic.name);
  const codeCloudKey = `${codeKey}cloud`;
  return seedClics.find((seed) => {
    const seedTokens = [
      normalizeLookupToken(seed.id),
      normalizeLookupToken(seed.name),
      ...seed.designations.map(normalizeLookupToken),
    ];
    return seedTokens.some(
      (token) =>
        token === codeKey ||
        token === codeCloudKey ||
        token === nameKey ||
        token === `clic${codeKey}`,
    );
  });
}

function computeMedian(values: readonly number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = sorted.length >> 1;
  if (sorted.length % 2 === 1) {
    return sorted[mid] ?? null;
  }
  const left = sorted[mid - 1];
  const right = sorted[mid];
  return left !== undefined && right !== undefined ? (left + right) * 0.5 : null;
}

function cellKey(cx: number, cy: number, cz: number): string {
  return `${cx}:${cy}:${cz}`;
}

function toGridCell(coordPc: number): number {
  const cell = Math.floor(coordPc / DEDUP_CELL_SIZE_PC);
  return cell === 0 ? 0 : cell;
}

/**
 * Loads all discrete galactic and ISM surveys needed for offline spatial shard
 * consolidation and catalog deduplication.
 */
export function loadEmpiricalStructureDatasets(options?: {
  readonly baseStructures?: readonly GalacticStructureRecord[];
  readonly structurePaths?: GalacticStructureSourcePaths;
  readonly empiricalPaths?: Partial<EmpiricalGalaxySourcePaths>;
  readonly layerReferencedIds?: ReadonlySet<string>;
}): EmpiricalStructureDatasets {
  const paths: EmpiricalGalaxySourcePaths = {
    ...DEFAULT_EMPIRICAL_GALAXY_SOURCE_PATHS,
    ...options?.empiricalPaths,
  };
  const baseStructures = options?.baseStructures ?? loadAllGalacticStructures(options?.structurePaths);

  return {
    baseStructures,
    oneill: loadONeill2024LocalBubble(paths.oneillLocalBubblePath),
    cahlon: loadCahlon2023Clouds(paths.cahlonTable1Path, paths.cahlonPositionsPath),
    konietzka: loadKonietzka2024RadcliffeWave(paths.konietzkaModelPath, paths.konietzkaCoPath),
    zucker: loadZucker2020Handbook(paths.zuckerHandbookPath),
    redfield: loadRedfield2008Clic(paths.redfieldClicTarPath),
    reidMasers: loadReid2019Masers(paths.reidMasersTsvPath),
    chenClouds: loadChen2020Clouds(paths.chenCloudsTsvPath),
    mivilleClouds: loadMiville2017CoClouds(paths.mivilleCoTsvPath),
    andersonHii: loadAnderson2014WiseHii(paths.andersonHiiTsvPath),
    layerReferencedIds: options?.layerReferencedIds,
  };
}

/**
 * Cross-matches, reconciles, and spatially deduplicates galactic and ISM surveys into a
 * unified structure catalogue paired with 3D mesh and analytical ellipsoid descriptors.
 */
export function deduplicateGalacticAndIsmCatalog(
  datasets: EmpiricalStructureDatasets,
): ConsolidatedGalacticCatalog {
  const layerReferencedIds = datasets.layerReferencedIds ?? new Set<string>();
  const usedIds = new Set<string>();
  const candidates: CandidateEntry[] = [];

  const seedLocalBubble = datasets.baseStructures.find((s) => s.id === 'local-bubble');
  const seedClicRecords = datasets.baseStructures.filter(isSeedClicCloud);
  const absorbedSeedIds = new Set<string>(['local-bubble']);

  // 1. O'Neill (2024) Local Bubble 3D shell mesh reconciled with seed 'local-bubble'
  const localBubbleMesh = buildLocalBubbleMeshFromHealpixShell({
    shellDistancesPc: datasets.oneill.dCenterPc,
    nside: datasets.oneill.nside,
    entityId: 'local-bubble',
    name: seedLocalBubble?.name ?? 'Local Bubble (Local Hot Bubble / LHB)',
    confidenceCode: GALAXY_CONFIDENCE_CONFIRMED,
    targetTriangles: 2400,
  });
  const localBubbleTriangles = Math.floor(localBubbleMesh.indices.length / 3);
  const lbX = round2(localBubbleMesh.center[0]);
  const lbY = round2(localBubbleMesh.center[1]);
  const lbZ = round2(localBubbleMesh.center[2]);
  const lbDist = round2(Math.hypot(lbX, lbY, lbZ));
  usedIds.add('local-bubble');
  candidates.push({
    id: 'local-bubble',
    record: {
      id: 'local-bubble',
      name: seedLocalBubble?.name ?? 'Local Bubble (Local Hot Bubble / LHB)',
      type: 'InterstellarMedium',
      x: lbX,
      y: lbY,
      z: lbZ,
      dist: lbDist,
      radiusPc: round2(localBubbleMesh.characteristicRadiusPc),
      designations: mergeUniqueDesignations(
        seedLocalBubble?.designations ?? ['Local Bubble', 'LHB'],
        ["O'Neill 2024 Local Bubble"],
      ),
      description:
        seedLocalBubble?.description ??
        "Evacuated local superbubble shell traced via 3D dust mapping (O'Neill et al. 2024).",
      sourceCitation: "O'Neill et al. (2024, ApJ)",
      confidence: 'confirmed',
      reticleType: resolveStructureReticleType('InterstellarMedium'),
      isLandmark: true,
    },
    sourceSurvey: 'oneill',
    physicalClass: 'cavity-bubble',
    precedence: 5,
    characteristicRadiusPc: localBubbleMesh.characteristicRadiusPc,
    isCanonicalSeed: true,
    isLayerReferenced: layerReferencedIds.has('local-bubble'),
    mesh: localBubbleMesh,
  });

  // 2. Redfield & Linsky (2008) 15 CLIC clouds reconciled with seed CLIC placeholders
  const redfieldClicIds = new Set<string>();
  for (const clic of datasets.redfield) {
    const matchedSeed = findMatchingSeedClic(clic, seedClicRecords);
    if (matchedSeed) {
      absorbedSeedIds.add(matchedSeed.id);
    }
    const entityId = allocateUniqueId(`clic-${slugifyId(clic.code)}`, usedIds);
    redfieldClicIds.add(entityId);
    const [cxPc, cyPc, czPc] = clic.positionGalacticPc;
    const distPc = round2(Math.hypot(cxPc, cyPc, czPc));
    const maxAxisPc = round2(Math.max(clic.semiAxesPc[0], clic.semiAxesPc[1], clic.semiAxesPc[2]));
    const ellipsoid = buildGalacticOrientedEllipsoid({
      entityId,
      name: clic.name,
      kindCode: GalaxyHullKindCode.LocalIsmCloud,
      confidenceCode: GALAXY_CONFIDENCE_CONFIRMED,
      reticleType: resolveStructureReticleType('InterstellarMedium'),
      isLandmark: false,
      characteristicRadiusPc: maxAxisPc,
      lDeg: clic.centerLDeg,
      bDeg: clic.centerBDeg,
      distPc: clic.distancePc,
      radialSemiAxisPc: clic.semiAxesPc[0],
      majorTransverseSemiAxisPc: clic.semiAxesPc[1],
      minorTransverseSemiAxisPc: clic.semiAxesPc[2],
    });

    candidates.push({
      id: entityId,
      record: {
        id: entityId,
        name: clic.name,
        type: 'InterstellarMedium',
        x: round2(cxPc),
        y: round2(cyPc),
        z: round2(czPc),
        dist: distPc,
        radiusPc: maxAxisPc,
        semiAxesPc: ellipsoidToSemiAxesPc(ellipsoid),
        ...(clic.v0Kms !== null && Number.isFinite(clic.v0Kms)
          ? { vlsrKms: round2(clic.v0Kms) }
          : {}),
        designations: mergeUniqueDesignations(
          [clic.code, clic.name, `CLIC ${clic.code}`],
          matchedSeed?.designations ?? [],
        ),
        description:
          matchedSeed?.description ??
          `Warm local interstellar cloud in the CLIC within 15 pc (Redfield & Linsky 2008).`,
        sourceCitation: 'Redfield & Linsky (2008, ApJ)',
        confidence: 'confirmed',
        reticleType: resolveStructureReticleType('InterstellarMedium'),
        isLandmark: false,
      },
      sourceSurvey: 'redfield',
      physicalClass: 'local-ism-cloud',
      precedence: 4,
      characteristicRadiusPc: maxAxisPc,
      isCanonicalSeed: false,
      isLayerReferenced:
        (matchedSeed ? layerReferencedIds.has(matchedSeed.id) : false) ||
        layerReferencedIds.has(entityId),
      ellipsoid,
    });
  }

  // 3. Base Layer 3 structures (remaining canonical seeds, Cantat-Gaudin, Harris, ATNF, OpenNGC)
  for (const base of datasets.baseStructures) {
    if (absorbedSeedIds.has(base.id) || usedIds.has(base.id)) continue;
    usedIds.add(base.id);
    const isSeed = !isBulkGalacticStructureId(base.id);
    const charRadiusPc = base.radiusPc ?? 0;
    const confidenceCode =
      base.confidence === 'candidate'
        ? GALAXY_CONFIDENCE_CANDIDATE
        : GALAXY_CONFIDENCE_CONFIRMED;
    const kindCode = resolveStructureHullKindCode(base.type);
    const reticleType =
      base.reticleType && isStructureSymbolType(base.reticleType)
        ? base.reticleType
        : resolveStructureReticleType(base.type);
    const isLandmark = base.isLandmark ?? isSeed;
    const clampedRadiusPc = Math.max(charRadiusPc, GALAXY_TILE_MIN_SEMI_AXIS_PC);
    const ellipsoid =
      charRadiusPc > 0
        ? {
            entityId: base.id,
            name: base.name,
            kindCode,
            confidenceCode,
            reticleType,
            isLandmark,
            isRenderEligible:
              kindCode !== GalaxyHullKindCode.StellarCluster &&
              clampedRadiusPc <= MAX_RENDERABLE_ELLIPSOID_SEMI_AXIS_PC,
            characteristicRadiusPc: charRadiusPc,
            center: [base.x, base.y, base.z] as const,
            semiAxes: [clampedRadiusPc, clampedRadiusPc, clampedRadiusPc] as const,
            quaternion: [0, 0, 0, 1] as const,
          }
        : undefined;

    candidates.push({
      id: base.id,
      record: {
        ...base,
        confidence: base.confidence ?? 'confirmed',
        description: base.description || resolveDefaultStructureDescription(base.type),
        sourceCitation: resolveBaseStructureCitation(base),
        reticleType,
        isLandmark,
      },
      sourceSurvey: isSeed ? 'seed' : 'layer3',
      physicalClass: resolvePhysicalClass(base),
      precedence: isSeed ? 2 : 1,
      characteristicRadiusPc: charRadiusPc,
      isCanonicalSeed: isSeed,
      isLayerReferenced: layerReferencedIds.has(base.id),
      memberCount: base.memberCount,
      ellipsoid,
    });
  }

  // 4. Cahlon et al. (2023) 3D molecular cloud meshes
  const cahlonSummaries: CahlonCloudSummary[] = [];
  const cahlonMetaById = new Map<string, (typeof datasets.cahlon.clouds)[number]>();
  for (const cloud of datasets.cahlon.clouds) {
    const rawSlug =
      cloud.complex && cloud.complex !== cloud.cloud
        ? `${cloud.complex}-${cloud.cloud}`
        : cloud.cloud;
    const entityId = allocateUniqueId(`cloud-cahlon-${slugifyId(rawSlug)}`, usedIds);
    const displayName =
      cloud.complex && cloud.complex !== cloud.cloud
        ? `${cloud.complex} (Cahlon #${cloud.cloud})`
        : `Cahlon Cloud #${cloud.cloud}`;
    cahlonSummaries.push({
      id: entityId,
      name: displayName,
      complex: cloud.complex,
      xPc: cloud.xPc,
      yPc: cloud.yPc,
      zPc: cloud.zPc,
      radiusPc: cloud.radiusPc,
      componentId: cloud.componentId,
    });
    cahlonMetaById.set(entityId, cloud);
  }

  const cahlonMeshes = buildCahlon3dCloudMeshes(cahlonSummaries, datasets.cahlon.voxels, {
    maxTrianglesPerCloud: 240,
    confidenceCode: GALAXY_CONFIDENCE_CONFIRMED,
  });
  for (const mesh of cahlonMeshes) {
    const meta = cahlonMetaById.get(mesh.entityId);
    const xPc = round2(mesh.center[0]);
    const yPc = round2(mesh.center[1]);
    const zPc = round2(mesh.center[2]);
    const distPc = round2(Math.hypot(xPc, yPc, zPc));
    candidates.push({
      id: mesh.entityId,
      record: {
        id: mesh.entityId,
        name: mesh.name,
        type: 'InterstellarMedium',
        x: xPc,
        y: yPc,
        z: zPc,
        dist: distPc,
        radiusPc: round2(mesh.characteristicRadiusPc),
        ...(meta && Number.isFinite(meta.massSolar) && meta.massSolar > 0
          ? { massSolar: meta.massSolar }
          : {}),
        designations: mergeUniqueDesignations(
          [mesh.name],
          meta ? [meta.complex, `Cahlon #${meta.cloud}`] : [],
        ),
        description:
          'Three-dimensional local molecular cloud envelope extracted from Gaia dust tomography (Cahlon et al. 2023).',
        sourceCitation: 'Cahlon et al. (2023, ApJ)',
        confidence: 'confirmed',
        reticleType: resolveStructureReticleType('InterstellarMedium'),
        isLandmark: false,
      },
      sourceSurvey: 'cahlon',
      physicalClass: 'molecular-cloud',
      precedence: 5,
      characteristicRadiusPc: mesh.characteristicRadiusPc,
      isCanonicalSeed: false,
      isLayerReferenced: layerReferencedIds.has(mesh.entityId),
      massSolar: meta?.massSolar,
      mesh,
    });
  }

  // 5. Konietzka et al. (2024) Radcliffe Wave spine mesh + constituent CO clouds
  const radcliffeMesh = buildRadcliffeWaveSpineMesh({
    spinePointsPc: datasets.konietzka.modelPoints,
    stations: 48,
    radialSegments: 10,
    radiusPc: 45,
    entityId: 'radcliffe-wave',
    name: 'Radcliffe Wave',
    confidenceCode: GALAXY_CONFIDENCE_CONFIRMED,
  });
  usedIds.add('radcliffe-wave');
  const rwX = round2(radcliffeMesh.center[0]);
  const rwY = round2(radcliffeMesh.center[1]);
  const rwZ = round2(radcliffeMesh.center[2]);
  candidates.push({
    id: 'radcliffe-wave',
    record: {
      id: 'radcliffe-wave',
      name: 'Radcliffe Wave',
      type: 'InterstellarMedium',
      x: rwX,
      y: rwY,
      z: rwZ,
      dist: round2(Math.hypot(rwX, rwY, rwZ)),
      radiusPc: round2(radcliffeMesh.characteristicRadiusPc),
      designations: ['Radcliffe Wave', 'Konietzka 2024 Radcliffe Wave'],
      description:
        'Coherent ~2.7 kpc oscillating gas filament linking local star-forming complexes across the solar neighbourhood (Konietzka et al. 2024).',
      sourceCitation: 'Konietzka et al. (2024, Nature)',
      confidence: 'confirmed',
      reticleType: resolveStructureReticleType('InterstellarMedium'),
      isLandmark: true,
    },
    sourceSurvey: 'konietzka-spine',
    physicalClass: 'radcliffe-spine',
    precedence: 5,
    characteristicRadiusPc: radcliffeMesh.characteristicRadiusPc,
    isCanonicalSeed: true,
    isLayerReferenced: layerReferencedIds.has('radcliffe-wave'),
    mesh: radcliffeMesh,
  });

  for (const co of datasets.konietzka.coClouds) {
    const entityId = allocateUniqueId(`radcliffe-${slugifyId(co.name)}`, usedIds);
    const radialSemiPc = Math.max(co.xSpreadPc, 5);
    const majorSemiPc = Math.max(co.ySpreadPc, 5);
    const minorSemiPc = Math.max(co.zSpreadPc, 5);
    const charRadiusPc = round2(Math.max(co.xSpreadPc, co.ySpreadPc, co.zSpreadPc, 5));
    const oriented = buildGalacticOrientedEllipsoid({
      entityId,
      name: `${co.name} (Radcliffe Wave)`,
      kindCode: GalaxyHullKindCode.MolecularCloud,
      confidenceCode: GALAXY_CONFIDENCE_CONFIRMED,
      reticleType: resolveStructureReticleType('InterstellarMedium'),
      isLandmark: false,
      characteristicRadiusPc: charRadiusPc,
      lDeg: co.lDeg,
      bDeg: co.bDeg,
      distPc: co.distancePc,
      radialSemiAxisPc: radialSemiPc,
      majorTransverseSemiAxisPc: majorSemiPc,
      minorTransverseSemiAxisPc: minorSemiPc,
    });
    const ellipsoid: GalaxyTileEllipsoidRecord = {
      ...oriented,
      center: [co.xPc, co.yPc, co.zPc],
    };

    candidates.push({
      id: entityId,
      record: {
        id: entityId,
        name: `${co.name} (Radcliffe Wave)`,
        type: 'InterstellarMedium',
        x: round2(co.xPc),
        y: round2(co.yPc),
        z: round2(co.zPc),
        dist: round2(co.distancePc),
        radiusPc: charRadiusPc,
        semiAxesPc: ellipsoidToSemiAxesPc(ellipsoid),
        ...(Number.isFinite(co.vrKms) ? { vlsrKms: round2(co.vrKms) } : {}),
        designations: [co.name, `${co.name} CO Cloud`, 'Radcliffe Wave'],
        description:
          'Constituent molecular cloud along the oscillating Radcliffe Wave filament (Konietzka et al. 2024).',
        sourceCitation: 'Konietzka et al. (2024, Nature)',
        confidence: 'confirmed',
        reticleType: resolveStructureReticleType('InterstellarMedium'),
        isLandmark: false,
      },
      sourceSurvey: 'konietzka-co',
      physicalClass: 'molecular-cloud',
      precedence: 4,
      characteristicRadiusPc: charRadiusPc,
      isCanonicalSeed: false,
      isLayerReferenced: layerReferencedIds.has(entityId),
      ellipsoid,
    });
  }

  // 6. Zucker et al. (2020) Star Formation Handbook complexes (oriented ellipsoids from sightline spread)
  const sightlinesByComplex = new Map<string, number[]>();
  const rawSigmaByComplex = new Map<string, number[]>();
  for (const sightline of datasets.zucker.sightlines) {
    if (sightline.d16Pc !== null && sightline.d84Pc !== null && sightline.d84Pc > sightline.d16Pc) {
      const rawHalfSpread = 0.5 * (sightline.d84Pc - sightline.d16Pc);
      const halfSpread = Math.max(5, rawHalfSpread);
      const existingList = sightlinesByComplex.get(sightline.name);
      if (existingList) {
        existingList.push(halfSpread);
      } else {
        sightlinesByComplex.set(sightline.name, [halfSpread]);
      }
      const existingSigma = rawSigmaByComplex.get(sightline.name);
      if (existingSigma) {
        existingSigma.push(rawHalfSpread);
      } else {
        rawSigmaByComplex.set(sightline.name, [rawHalfSpread]);
      }
    }
  }

  for (const complex of datasets.zucker.complexes) {
    const entityId = allocateUniqueId(`zucker-${slugifyId(complex.name)}`, usedIds);
    const displayName = complex.name.replace(/_/g, ' ');
    const radialSpreadPc =
      computeMedian(sightlinesByComplex.get(complex.name) ?? []) ?? complex.radiusPc;
    const distanceSigmaPc = computeMedian(rawSigmaByComplex.get(complex.name) ?? []);
    const charRadiusPc = round2(Math.max(complex.radiusPc, radialSpreadPc));
    const oriented = buildGalacticOrientedEllipsoid({
      entityId,
      name: `${displayName} Complex`,
      kindCode: GalaxyHullKindCode.MolecularCloud,
      confidenceCode: GALAXY_CONFIDENCE_CONFIRMED,
      reticleType: resolveStructureReticleType('InterstellarMedium'),
      isLandmark: false,
      characteristicRadiusPc: charRadiusPc,
      lDeg: complex.lDeg,
      bDeg: complex.bDeg,
      distPc: complex.distancePc,
      radialSemiAxisPc: radialSpreadPc,
      majorTransverseSemiAxisPc: complex.radiusPc,
      minorTransverseSemiAxisPc: Math.max(5, complex.radiusPc * 0.75),
    });
    const ellipsoid: GalaxyTileEllipsoidRecord = {
      ...oriented,
      center: [complex.xPc, complex.yPc, complex.zPc],
    };

    candidates.push({
      id: entityId,
      record: {
        id: entityId,
        name: `${displayName} Complex`,
        type: 'InterstellarMedium',
        x: round2(complex.xPc),
        y: round2(complex.yPc),
        z: round2(complex.zPc),
        dist: round2(complex.distancePc),
        radiusPc: charRadiusPc,
        semiAxesPc: ellipsoidToSemiAxesPc(ellipsoid),
        ...(distanceSigmaPc !== null && Number.isFinite(distanceSigmaPc) && distanceSigmaPc > 0
          ? { distanceSigmaPc: round2(distanceSigmaPc) }
          : {}),
        designations: [displayName, complex.name, `${displayName} Star-Forming Complex`],
        description:
          'Local star-forming molecular cloud complex constrained by Gaia DR2 photometric sightlines (Zucker et al. 2020).',
        sourceCitation: 'Zucker et al. (2020, A&A)',
        confidence: 'confirmed',
        reticleType: resolveStructureReticleType('InterstellarMedium'),
        isLandmark: false,
      },
      sourceSurvey: 'zucker',
      physicalClass: 'molecular-cloud',
      precedence: 4,
      characteristicRadiusPc: charRadiusPc,
      isCanonicalSeed: false,
      isLayerReferenced: layerReferencedIds.has(entityId),
      ellipsoid,
    });
  }

  // 7. Chen et al. (2020) 3D dust molecular clouds
  for (const cloud of datasets.chenClouds) {
    const entityId = allocateUniqueId(`cloud-chen-${slugifyId(cloud.id)}`, usedIds);
    const radialSemiPc =
      cloud.depthPc !== null && cloud.depthPc > 0 ? cloud.depthPc * 0.5 : cloud.radiusPc;
    const charRadiusPc = round2(Math.max(cloud.radiusPc, radialSemiPc));
    const ellipsoid = buildGalacticOrientedEllipsoid({
      entityId,
      name: `Chen Cloud #${cloud.id}`,
      kindCode: GalaxyHullKindCode.MolecularCloud,
      confidenceCode: GALAXY_CONFIDENCE_CONFIRMED,
      reticleType: resolveStructureReticleType('InterstellarMedium'),
      isLandmark: false,
      characteristicRadiusPc: charRadiusPc,
      lDeg: cloud.lDeg,
      bDeg: cloud.bDeg,
      distPc: cloud.distancePc,
      radialSemiAxisPc: radialSemiPc,
      majorTransverseSemiAxisPc: cloud.radiusPc,
      minorTransverseSemiAxisPc: cloud.radiusPc,
    });

    candidates.push({
      id: entityId,
      record: {
        id: entityId,
        name: `Chen Cloud #${cloud.id}`,
        type: 'InterstellarMedium',
        x: round2(cloud.xKpc * PC_PER_KPC),
        y: round2(cloud.yKpc * PC_PER_KPC),
        z: round2(cloud.zKpc * PC_PER_KPC),
        dist: round2(cloud.distancePc),
        radiusPc: round2(cloud.radiusPc),
        semiAxesPc: ellipsoidToSemiAxesPc(ellipsoid),
        ...(cloud.distanceErrPc !== null &&
        Number.isFinite(cloud.distanceErrPc) &&
        cloud.distanceErrPc > 0
          ? { distanceSigmaPc: round2(cloud.distanceErrPc) }
          : {}),
        ...(Number.isFinite(cloud.massSolar) && cloud.massSolar > 0
          ? { massSolar: cloud.massSolar }
          : {}),
        designations: [`Chen ${cloud.id}`, `Chen 2020 #${cloud.id}`],
        description:
          'Galactic plane molecular cloud catalogued via 3D Gaia DR2 dust extinction (Chen et al. 2020).',
        sourceCitation: 'Chen et al. (2020, MNRAS)',
        confidence: 'confirmed',
        reticleType: resolveStructureReticleType('InterstellarMedium'),
        isLandmark: false,
      },
      sourceSurvey: 'chen',
      physicalClass: 'molecular-cloud',
      precedence: 3,
      characteristicRadiusPc: charRadiusPc,
      isCanonicalSeed: false,
      isLayerReferenced: layerReferencedIds.has(entityId),
      massSolar: cloud.massSolar,
      ellipsoid,
    });
  }

  // 8. Reid et al. (2019) VLBI maser high-mass star-forming anchors
  for (const maser of datasets.reidMasers) {
    const entityId = allocateUniqueId(`maser-reid-${slugifyId(maser.name)}`, usedIds);
    const displayName = maser.otherName ? `${maser.name} (${maser.otherName})` : maser.name;
    const designations = [
      maser.name,
      ...(maser.otherName ? [maser.otherName] : []),
      ...(maser.arm ? [`${maser.arm} Arm`] : []),
    ];

    candidates.push({
      id: entityId,
      record: {
        id: entityId,
        name: displayName,
        type: 'EmissionNebula',
        x: round2(maser.xKpc * PC_PER_KPC),
        y: round2(maser.yKpc * PC_PER_KPC),
        z: round2(maser.zKpc * PC_PER_KPC),
        dist: round2(maser.distanceKpc * PC_PER_KPC),
        ...(maser.parallaxErrMas !== null &&
        Number.isFinite(maser.parallaxErrMas) &&
        maser.parallaxErrMas > 0 &&
        Number.isFinite(maser.parallaxMas) &&
        maser.parallaxMas > 0
          ? {
              distanceSigmaPc: round2(
                maser.distanceKpc * PC_PER_KPC * (maser.parallaxErrMas / maser.parallaxMas),
              ),
            }
          : {}),
        ...(maser.vlsrKms !== null && Number.isFinite(maser.vlsrKms)
          ? { vlsrKms: round2(maser.vlsrKms) }
          : {}),
        designations,
        description:
          'High-mass star-forming region anchored by VLBI trigonometric maser parallax (Reid et al. 2019).',
        sourceCitation: 'Reid et al. (2019, ApJ)',
        confidence: maser.confidence,
        reticleType: resolveStructureReticleType('EmissionNebula'),
        isLandmark: false,
      },
      sourceSurvey: 'reid',
      physicalClass: 'reid-maser',
      precedence: 1,
      characteristicRadiusPc: 0,
      isCanonicalSeed: false,
      isLayerReferenced: layerReferencedIds.has(entityId),
    });
  }

  // 9. Miville-Deschênes et al. (2017) 12CO molecular clouds
  for (const cloud of datasets.mivilleClouds) {
    const entityId = allocateUniqueId(`co-miville-${slugifyId(cloud.cloudId)}`, usedIds);
    const lTag = `G${cloud.lDeg.toFixed(1)}${cloud.bDeg >= 0 ? '+' : ''}${cloud.bDeg.toFixed(1)}`;
    const displayName = `Miville-Deschênes #${cloud.cloudId} (${lTag})`;
    const rawMajorPc =
      cloud.distanceKpc * PC_PER_KPC * Math.tan(Math.min(45, Math.max(0, cloud.rMaxDeg)) * DEG_TO_RAD);
    const rawMinorPc =
      cloud.distanceKpc * PC_PER_KPC * Math.tan(Math.min(45, Math.max(0, cloud.rMinDeg)) * DEG_TO_RAD);
    const fallbackRadiusPc = cloud.radiusPc;
    const majorSemiPc = rawMajorPc > 0 ? rawMajorPc : fallbackRadiusPc;
    const minorSemiPc =
      rawMinorPc > 0 ? Math.min(rawMinorPc, majorSemiPc) : Math.min(fallbackRadiusPc, majorSemiPc);
    const radialSemiPc = Math.max(fallbackRadiusPc, Math.sqrt(majorSemiPc * minorSemiPc));
    const charRadiusPc = round2(Math.max(cloud.radiusPc, majorSemiPc));

    const ellipsoid = buildGalacticOrientedEllipsoid({
      entityId,
      name: displayName,
      kindCode: GalaxyHullKindCode.MolecularCloud,
      confidenceCode: GALAXY_CONFIDENCE_CANDIDATE,
      reticleType: resolveStructureReticleType('InterstellarMedium'),
      isLandmark: false,
      characteristicRadiusPc: charRadiusPc,
      lDeg: cloud.lDeg,
      bDeg: cloud.bDeg,
      distPc: cloud.distanceKpc * PC_PER_KPC,
      radialSemiAxisPc: radialSemiPc,
      majorTransverseSemiAxisPc: majorSemiPc,
      minorTransverseSemiAxisPc: minorSemiPc,
      positionAngleDeg: cloud.thetaDeg,
    });

    candidates.push({
      id: entityId,
      record: {
        id: entityId,
        name: displayName,
        type: 'InterstellarMedium',
        x: round2(cloud.xKpc * PC_PER_KPC),
        y: round2(cloud.yKpc * PC_PER_KPC),
        z: round2(cloud.zKpc * PC_PER_KPC),
        dist: round2(cloud.distanceKpc * PC_PER_KPC),
        radiusPc: round2(cloud.radiusPc),
        semiAxesPc: ellipsoidToSemiAxesPc(ellipsoid),
        ...(cloud.vCentKms !== null && Number.isFinite(cloud.vCentKms)
          ? { vlsrKms: round2(cloud.vCentKms) }
          : {}),
        ...(Number.isFinite(cloud.massSolar) && cloud.massSolar > 0
          ? { massSolar: cloud.massSolar }
          : {}),
        designations: [
          `MD17 #${cloud.cloudId}`,
          `CO ${lTag}`,
          `Miville-Deschênes ${cloud.cloudId}`,
        ],
        description:
          'Galactic 12CO molecular cloud segmented from Planck/CfA survey data (Miville-Deschênes et al. 2017).',
        sourceCitation: 'Miville-Deschênes et al. (2017, ApJ)',
        confidence: 'candidate',
        reticleType: resolveStructureReticleType('InterstellarMedium'),
        isLandmark: false,
      },
      sourceSurvey: 'miville',
      physicalClass: 'molecular-cloud',
      precedence: 1,
      characteristicRadiusPc: charRadiusPc,
      isCanonicalSeed: false,
      isLayerReferenced: layerReferencedIds.has(entityId),
      massSolar: cloud.massSolar,
      ellipsoid,
    });
  }

  // 10. Anderson et al. (2014) WISE H II regions
  for (const hii of datasets.andersonHii) {
    const entityId = allocateUniqueId(`hii-wise-${slugifyId(hii.wiseName)}`, usedIds);
    const displayName = hii.commonName
      ? `${hii.commonName} (${hii.wiseName})`
      : `WISE ${hii.wiseName}`;
    const designations = mergeUniqueDesignations(
      [
        hii.wiseName,
        ...(hii.hiiName ? [hii.hiiName] : []),
        ...(hii.commonName ? [hii.commonName] : []),
      ],
      [],
    );
    const confidenceCode =
      hii.confidence === 'confirmed' ? GALAXY_CONFIDENCE_CONFIRMED : GALAXY_CONFIDENCE_CANDIDATE;
    const ellipsoid = buildGalacticOrientedEllipsoid({
      entityId,
      name: displayName,
      kindCode: GalaxyHullKindCode.HiiRegion,
      confidenceCode,
      reticleType: resolveStructureReticleType('EmissionNebula'),
      isLandmark: false,
      characteristicRadiusPc: hii.radiusPc,
      lDeg: hii.lDeg,
      bDeg: hii.bDeg,
      distPc: hii.distanceKpc * PC_PER_KPC,
      radialSemiAxisPc: hii.radiusPc,
      majorTransverseSemiAxisPc: hii.radiusPc,
      minorTransverseSemiAxisPc: hii.radiusPc,
    });

    candidates.push({
      id: entityId,
      record: {
        id: entityId,
        name: displayName,
        type: 'EmissionNebula',
        x: round2(hii.xKpc * PC_PER_KPC),
        y: round2(hii.yKpc * PC_PER_KPC),
        z: round2(hii.zKpc * PC_PER_KPC),
        dist: round2(hii.distanceKpc * PC_PER_KPC),
        radiusPc: round2(hii.radiusPc),
        semiAxesPc: ellipsoidToSemiAxesPc(ellipsoid),
        ...(hii.distanceErrKpc !== null &&
        Number.isFinite(hii.distanceErrKpc) &&
        hii.distanceErrKpc > 0
          ? { distanceSigmaPc: round2(hii.distanceErrKpc * PC_PER_KPC) }
          : {}),
        ...(hii.vlsrKms !== null && Number.isFinite(hii.vlsrKms)
          ? { vlsrKms: round2(hii.vlsrKms) }
          : {}),
        designations,
        description:
          'Galactic ionised H II region identified in mid-infrared WISE imagery (Anderson et al. 2014).',
        sourceCitation: 'Anderson et al. (2014, ApJS)',
        confidence: hii.confidence,
        reticleType: resolveStructureReticleType('EmissionNebula'),
        isLandmark: false,
      },
      sourceSurvey: 'anderson',
      physicalClass: 'hii-region',
      precedence: 1,
      characteristicRadiusPc: hii.radiusPc,
      isCanonicalSeed: false,
      isLayerReferenced: layerReferencedIds.has(entityId),
      ellipsoid,
    });
  }

  // Sort deterministically by descending precedence before spatial hash insertion
  candidates.sort((a, b) => {
    if (b.precedence !== a.precedence) return b.precedence - a.precedence;
    if (a.isLayerReferenced !== b.isLayerReferenced) return a.isLayerReferenced ? -1 : 1;
    if (b.characteristicRadiusPc !== a.characteristicRadiusPc) {
      return b.characteristicRadiusPc - a.characteristicRadiusPc;
    }
    return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
  });

  const grid = new Map<string, CandidateEntry[]>();
  const kept: CandidateEntry[] = [];
  let mergedDuplicates = 0;

  for (const candidate of candidates) {
    let mergedInto: CandidateEntry | null = null;
    const candidateDedupRadiusPc = Math.max(candidate.characteristicRadiusPc, MIN_DEDUP_RADIUS_PC);
    const cx = toGridCell(candidate.record.x);
    const cy = toGridCell(candidate.record.y);
    const cz = toGridCell(candidate.record.z);
    const searchSpan = 2;

    for (let dz = -searchSpan; dz <= searchSpan && mergedInto === null; dz++) {
      for (let dy = -searchSpan; dy <= searchSpan && mergedInto === null; dy++) {
        for (let dx = -searchSpan; dx <= searchSpan && mergedInto === null; dx++) {
          const bucket = grid.get(cellKey(cx + dx, cy + dy, cz + dz));
          if (!bucket) continue;
          for (const existing of bucket) {
            if (existing.sourceSurvey === candidate.sourceSurvey) continue;
            if (existing.physicalClass !== candidate.physicalClass) continue;
            if (candidate.isLayerReferenced && existing.isLayerReferenced) continue;

            const existingDedupRadiusPc = Math.max(
              existing.characteristicRadiusPc,
              MIN_DEDUP_RADIUS_PC,
            );
            const thresholdPc =
              DEDUP_DISTANCE_FACTOR * Math.max(candidateDedupRadiusPc, existingDedupRadiusPc);
            const sepPc = Math.hypot(
              candidate.record.x - existing.record.x,
              candidate.record.y - existing.record.y,
              candidate.record.z - existing.record.z,
            );
            if (sepPc <= thresholdPc) {
              mergedInto = existing;
              break;
            }
          }
        }
      }
    }

    if (mergedInto) {
      mergedDuplicates++;
      const fallbackDistanceSigmaPc =
        mergedInto.record.distanceSigmaPc ?? candidate.record.distanceSigmaPc;
      const fallbackVlsrKms = mergedInto.record.vlsrKms ?? candidate.record.vlsrKms;
      const fallbackMassSolar = mergedInto.record.massSolar ?? candidate.record.massSolar;
      mergedInto.record = {
        ...mergedInto.record,
        ...(fallbackDistanceSigmaPc !== undefined ? { distanceSigmaPc: fallbackDistanceSigmaPc } : {}),
        ...(fallbackVlsrKms !== undefined ? { vlsrKms: fallbackVlsrKms } : {}),
        ...(fallbackMassSolar !== undefined ? { massSolar: fallbackMassSolar } : {}),
        designations: mergeUniqueDesignations(
          mergedInto.record.designations,
          [candidate.record.name, ...candidate.record.designations],
        ),
        ...(candidate.isLayerReferenced && !mergedInto.isLayerReferenced
          ? {
              id: candidate.id,
              name: candidate.record.name,
              description: candidate.record.description,
              isLandmark: candidate.record.isLandmark,
              ...(candidate.record.reticleType ? { reticleType: candidate.record.reticleType } : {}),
            }
          : {}),
      };
      if (candidate.isLayerReferenced && !mergedInto.isLayerReferenced) {
        mergedInto.id = candidate.id;
        mergedInto.isCanonicalSeed = candidate.isCanonicalSeed;
        mergedInto.isLayerReferenced = true;
        const nextReticleType = isStructureSymbolType(candidate.record.reticleType)
          ? candidate.record.reticleType
          : undefined;
        if (mergedInto.mesh) {
          mergedInto.mesh = {
            ...mergedInto.mesh,
            entityId: candidate.id,
            name: candidate.record.name,
            isLandmark: candidate.record.isLandmark ?? mergedInto.mesh.isLandmark,
            reticleType: nextReticleType ?? mergedInto.mesh.reticleType,
          };
        }
        if (mergedInto.ellipsoid) {
          mergedInto.ellipsoid = {
            ...mergedInto.ellipsoid,
            entityId: candidate.id,
            name: candidate.record.name,
            isLandmark: candidate.record.isLandmark ?? mergedInto.ellipsoid.isLandmark,
            reticleType: nextReticleType ?? mergedInto.ellipsoid.reticleType,
          };
        }
      }
      continue;
    }

    kept.push(candidate);
    const key = cellKey(cx, cy, cz);
    const bucket = grid.get(key);
    if (bucket) {
      bucket.push(candidate);
    } else {
      grid.set(key, [candidate]);
    }
  }

  kept.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));

  const structures: GalacticStructureRecord[] = [];
  const hulls: ConsolidatedGalacticHullEntry[] = [];
  for (const item of kept) {
    structures.push(item.record);
    if (item.mesh || item.ellipsoid) {
      const center = item.mesh
        ? item.mesh.center
        : item.ellipsoid
          ? item.ellipsoid.center
          : ([0, 0, 0] as const);
      hulls.push({
        entityId: item.id,
        characteristicRadiusPc: item.characteristicRadiusPc,
        center,
        isCanonicalSeed: item.isCanonicalSeed,
        massSolar: item.massSolar,
        memberCount: item.memberCount,
        mesh: item.mesh,
        ellipsoid: item.ellipsoid,
      });
    }
  }

  return {
    structures,
    hulls,
    counts: {
      baseStructures: datasets.baseStructures.length,
      localBubbleTriangles,
      cahlonMeshes: cahlonMeshes.length,
      radcliffeCoClouds: datasets.konietzka.coClouds.length,
      zuckerComplexes: datasets.zucker.complexes.length,
      redfieldClicClouds: datasets.redfield.length,
      reidMasers: datasets.reidMasers.length,
      chenClouds: datasets.chenClouds.length,
      mivilleCoClouds: datasets.mivilleClouds.length,
      andersonHiiRegions: datasets.andersonHii.length,
      deduplicatedTotal: structures.length,
      mergedDuplicates,
    },
  };
}

/**
 * Loads, deduplicates, and asserts empirical integrity gates across all galactic and ISM surveys.
 */
export function consolidateGalacticAndIsmCatalog(options?: {
  readonly baseStructures?: readonly GalacticStructureRecord[];
  readonly structurePaths?: GalacticStructureSourcePaths;
  readonly empiricalPaths?: Partial<EmpiricalGalaxySourcePaths>;
  readonly layerReferencedIds?: ReadonlySet<string>;
  readonly enforceEmpiricalAssertions?: boolean;
}): ConsolidatedGalacticCatalog {
  const datasets = loadEmpiricalStructureDatasets(options);
  const consolidated = deduplicateGalacticAndIsmCatalog(datasets);

  if (options?.enforceEmpiricalAssertions ?? true) {
    if (consolidated.counts.localBubbleTriangles < MIN_LOCAL_BUBBLE_TRIANGLES) {
      throw new Error(
        `Local Bubble mesh triangle count ${consolidated.counts.localBubbleTriangles} < ${MIN_LOCAL_BUBBLE_TRIANGLES}`,
      );
    }
    if (consolidated.counts.cahlonMeshes < MIN_CAHLON_MESH_COUNT) {
      throw new Error(
        `Cahlon 2023 3D cloud mesh count ${consolidated.counts.cahlonMeshes} < ${MIN_CAHLON_MESH_COUNT}`,
      );
    }
    if (consolidated.structures.length < MIN_DEDUPLICATED_EMPIRICAL_STRUCTURES) {
      throw new Error(
        `Deduplicated galactic structures count ${consolidated.structures.length} < ${MIN_DEDUPLICATED_EMPIRICAL_STRUCTURES}`,
      );
    }
  }

  return consolidated;
}

function normalizeGridIndex(raw: number): number {
  const floored = Math.floor(raw);
  return floored === 0 ? 0 : floored;
}

function computeMeshAabb(mesh: GalaxyTileMeshBlock): GalaxyTileAabb {
  const pos = mesh.positions;
  if (pos.length < 3) {
    const [cx, cy, cz] = mesh.center;
    return [cx - 1, cy - 1, cz - 1, cx + 1, cy + 1, cz + 1];
  }
  let xMin = Infinity;
  let yMin = Infinity;
  let zMin = Infinity;
  let xMax = -Infinity;
  let yMax = -Infinity;
  let zMax = -Infinity;
  for (let i = 0; i < pos.length; i += 3) {
    const x = pos[i] ?? 0;
    const y = pos[i + 1] ?? 0;
    const z = pos[i + 2] ?? 0;
    if (x < xMin) xMin = x;
    if (x > xMax) xMax = x;
    if (y < yMin) yMin = y;
    if (y > yMax) yMax = y;
    if (z < zMin) zMin = z;
    if (z > zMax) zMax = z;
  }
  return [xMin, yMin, zMin, xMax, yMax, zMax];
}

function computeEllipsoidAabb(ell: GalaxyTileEllipsoidRecord): GalaxyTileAabb {
  const [cx, cy, cz] = ell.center;
  const [sx, sy, sz] = ell.semiAxes;
  const [qx, qy, qz, qw] = ell.quaternion;

  const r00 = 1 - 2 * (qy * qy + qz * qz);
  const r01 = 2 * (qx * qy - qz * qw);
  const r02 = 2 * (qx * qz + qy * qw);

  const r10 = 2 * (qx * qy + qz * qw);
  const r11 = 1 - 2 * (qx * qx + qz * qz);
  const r12 = 2 * (qy * qz - qx * qw);

  const r20 = 2 * (qx * qz - qy * qw);
  const r21 = 2 * (qy * qz + qx * qw);
  const r22 = 1 - 2 * (qx * qx + qy * qy);

  const ex = Math.hypot(r00 * sx, r01 * sy, r02 * sz);
  const ey = Math.hypot(r10 * sx, r11 * sy, r12 * sz);
  const ez = Math.hypot(r20 * sx, r21 * sy, r22 * sz);
  return [cx - ex, cy - ey, cz - ez, cx + ex, cy + ey, cz + ez];
}

function expandAabb(current: GalaxyTileAabb, addition: GalaxyTileAabb): GalaxyTileAabb {
  return [
    Math.min(current[0], addition[0]),
    Math.min(current[1], addition[1]),
    Math.min(current[2], addition[2]),
    Math.max(current[3], addition[3]),
    Math.max(current[4], addition[4]),
    Math.max(current[5], addition[5]),
  ];
}

interface TileBucketAccumulator {
  readonly tileId: string;
  readonly lod: GalaxyTileLod;
  readonly logicalPath: string;
  bounds: GalaxyTileAabb;
  readonly meshes: GalaxyTileMeshBlock[];
  readonly ellipsoids: GalaxyTileEllipsoidRecord[];
}

/**
 * Partitions 3D hull meshes and analytical ellipsoids purely by size/prominence across
 * LOD 0 (4000 pc XY), LOD 1 (1000 pc XY), and LOD 2 (250 pc 3D) GTIL v2 binary tiles.
 */
export function buildGalaxySpatialShards(input: {
  readonly hulls: readonly ConsolidatedGalacticHullEntry[];
  readonly totalEntities: number;
  readonly sourceDigestBitmask: number;
  readonly generatedAt: string;
}): {
  readonly manifest: GalaxyShardsIndexManifest;
  readonly tileBuffers: Map<string, Uint8Array>;
} {
  const tilesByKey = new Map<string, TileBucketAccumulator>();
  const uniqueMeshIds = new Set<string>();
  const uniqueEllipsoidIds = new Set<string>();

  const addHullToTile = (
    lod: GalaxyTileLod,
    tileId: string,
    initialBounds: GalaxyTileAabb,
    hull: ConsolidatedGalacticHullEntry,
  ): void => {
    const logicalPath = `galaxy/shards/${tileId}.bin`;
    const memberAabb = hull.mesh
      ? computeMeshAabb(hull.mesh)
      : hull.ellipsoid
        ? computeEllipsoidAabb(hull.ellipsoid)
        : initialBounds;

    let bucket = tilesByKey.get(logicalPath);
    if (!bucket) {
      bucket = {
        tileId,
        lod,
        logicalPath,
        bounds: expandAabb(initialBounds, memberAabb),
        meshes: [],
        ellipsoids: [],
      };
      tilesByKey.set(logicalPath, bucket);
    } else {
      bucket.bounds = expandAabb(bucket.bounds, memberAabb);
    }

    if (hull.mesh) {
      bucket.meshes.push(hull.mesh);
      uniqueMeshIds.add(hull.entityId);
    } else if (hull.ellipsoid) {
      bucket.ellipsoids.push(hull.ellipsoid);
      uniqueEllipsoidIds.add(hull.entityId);
    }
  };

  for (const hull of input.hulls) {
    if (!hull.mesh && !hull.ellipsoid) continue;
    const [cx, cy, cz] = hull.center;
    const isProminentLod0 =
      hull.characteristicRadiusPc >= 150 ||
      (hull.massSolar !== undefined && hull.massSolar >= 5e5) ||
      (hull.memberCount !== undefined &&
        (hull.memberCount >= 10_000 ||
          (hull.memberCount >= 400 && hull.characteristicRadiusPc >= 25))) ||
      (hull.isCanonicalSeed && hull.characteristicRadiusPc > 0);

    const isLod1 =
      !isProminentLod0 &&
      hull.characteristicRadiusPc >= 25 &&
      hull.characteristicRadiusPc < 150;

    const isLod2 = !isProminentLod0 && hull.characteristicRadiusPc < 25;

    if (isProminentLod0) {
      const ix = normalizeGridIndex(cx / 4_000);
      const iy = normalizeGridIndex(cy / 4_000);
      const memberAabb = hull.mesh
        ? computeMeshAabb(hull.mesh)
        : hull.ellipsoid
          ? computeEllipsoidAabb(hull.ellipsoid)
          : ([cx, cy, cz, cx, cy, cz] as const);
      addHullToTile(
        0,
        `tile_0_${ix}_${iy}`,
        [ix * 4_000, iy * 4_000, memberAabb[2], (ix + 1) * 4_000, (iy + 1) * 4_000, memberAabb[5]],
        hull,
      );
    }

    if (isLod1) {
      const ix = normalizeGridIndex(cx / 1_000);
      const iy = normalizeGridIndex(cy / 1_000);
      const memberAabb = hull.mesh
        ? computeMeshAabb(hull.mesh)
        : hull.ellipsoid
          ? computeEllipsoidAabb(hull.ellipsoid)
          : ([cx, cy, cz, cx, cy, cz] as const);
      addHullToTile(
        1,
        `tile_1_${ix}_${iy}`,
        [ix * 1_000, iy * 1_000, memberAabb[2], (ix + 1) * 1_000, (iy + 1) * 1_000, memberAabb[5]],
        hull,
      );
    }

    if (isLod2) {
      const ix = normalizeGridIndex(cx / 250);
      const iy = normalizeGridIndex(cy / 250);
      const iz = normalizeGridIndex(cz / 250);
      addHullToTile(
        2,
        `tile_2_${ix}_${iy}_${iz}`,
        [ix * 250, iy * 250, iz * 250, (ix + 1) * 250, (iy + 1) * 250, (iz + 1) * 250],
        hull,
      );
    }
  }

  const sortedBuckets = Array.from(tilesByKey.values()).sort((a, b) => {
    if (a.lod !== b.lod) return a.lod - b.lod;
    return a.tileId < b.tileId ? -1 : a.tileId > b.tileId ? 1 : 0;
  });

  const tileBuffers = new Map<string, Uint8Array>();
  const descriptors: GalaxyShardTileDescriptor[] = [];

  for (const bucket of sortedBuckets) {
    bucket.meshes.sort((a, b) => (a.entityId < b.entityId ? -1 : a.entityId > b.entityId ? 1 : 0));
    bucket.ellipsoids.sort((a, b) =>
      a.entityId < b.entityId ? -1 : a.entityId > b.entityId ? 1 : 0,
    );

    const encoded = encodeGalaxyTile({
      lod: bucket.lod,
      sourceDigestBitmask: input.sourceDigestBitmask,
      meshes: bucket.meshes,
      ellipsoids: bucket.ellipsoids,
    });

    const [xMin, yMin, zMin, xMax, yMax, zMax] = bucket.bounds;
    const safeZMin = zMax > zMin ? zMin : zMin - GALAXY_TILE_MIN_SEMI_AXIS_PC;
    const safeZMax = zMax > zMin ? zMax : zMax + GALAXY_TILE_MIN_SEMI_AXIS_PC;

    tileBuffers.set(bucket.logicalPath, encoded);
    descriptors.push({
      tileId: bucket.tileId,
      lod: bucket.lod,
      logicalPath: bucket.logicalPath,
      bounds: [xMin, yMin, safeZMin, xMax, yMax, safeZMax],
      meshCount: bucket.meshes.length,
      ellipsoidCount: bucket.ellipsoids.length,
      byteLength: encoded.byteLength,
    });
  }

  return {
    manifest: {
      v: GALAXY_SHARDS_INDEX_VERSION,
      generatedAt: input.generatedAt,
      sourceDigestBitmask: input.sourceDigestBitmask,
      totalEntities: input.totalEntities,
      totalMeshes: uniqueMeshIds.size,
      totalEllipsoids: uniqueEllipsoidIds.size,
      tiles: descriptors,
    },
    tileBuffers,
  };
}
