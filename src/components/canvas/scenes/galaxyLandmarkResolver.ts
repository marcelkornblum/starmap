import { useEffect, useMemo, useSyncExternalStore } from 'react';
import { PC_PER_KPC } from '../../../config/galaxyPoseConstants';
import { GALACTIC_CENTRE_TARGET_ID, SOL_REFERENCE_TARGET } from '../../../config/referenceTargets';
import {
  fetchDetailRecord,
  fetchSolPrimaryShard,
  getCachedDetailRecord,
  getCachedSummaryNode,
  getDetailsRepositoryVersion,
  isSolPrimaryShardCached,
  subscribeDetailsRepository,
} from '../../../data/detailsRepository';
import {
  GalaxySpatialHashGrid,
  buildSpatialIndexItemsFromTileEntities,
  type GalaxySpatialIndexItem,
} from '../../../services/galaxy/galaxySpatialHash';
import { useGalaxyApertureStore } from '../../../stores/useGalaxyApertureStore';
import { isBulkGalacticStructureId } from '../../../types/galaxyShards';
import type { CelestialClassification, SpatialEntityDefinition } from '../../../types/spatial';
import { toUrlSlug } from '../../../utils/datasetLayerSlugs';
import {
  GALAXY_CONFIDENCE_CANDIDATE,
  GALAXY_CONFIDENCE_CONFIRMED,
  GALAXY_CONFIDENCE_EMPTY,
  GALAXY_CONFIDENCE_PROJECTED,
} from '../../../utils/galaxyFieldCodec';
import type { GalaxyTileEntityMetadata } from '../../../utils/galaxyTileCodec';

export const SUB_KPC_ORIGIN_OVERLAP_RADIUS_KPC = 0.25;
const NON_HULL_LANDMARK_KIND_CODE = -1;

export interface GalaxySpatialIndexData {
  readonly grid: GalaxySpatialHashGrid;
  readonly landmarkById: ReadonlyMap<string, SpatialEntityDefinition>;
}

const VALID_CLASSIFICATIONS: ReadonlySet<string> = new Set<CelestialClassification>([
  'star', 'white-dwarf', 'brown-dwarf', 'neutron-star', 'black-hole', 'stellar-system',
  'hazard', 'barycentre', 'stellar-cluster', 'construct', 'terrestrial', 'super-earth',
  'ice-giant', 'gas-giant',
]);

function isCelestialClassification(value: unknown): value is CelestialClassification {
  return typeof value === 'string' && VALID_CLASSIFICATIONS.has(value);
}

function resolveClassification(candidate: unknown, fallback: CelestialClassification): CelestialClassification {
  return isCelestialClassification(candidate) ? candidate : fallback;
}

/** Resolves the Sol origin landmark from cached detail or summary records without hardcoded display literals. */
export function resolveSolLandmarkEntity(): SpatialEntityDefinition {
  const position: [number, number, number] = [
    SOL_REFERENCE_TARGET.coordinatesPc[0] / PC_PER_KPC,
    SOL_REFERENCE_TARGET.coordinatesPc[1] / PC_PER_KPC,
    SOL_REFERENCE_TARGET.coordinatesPc[2] / PC_PER_KPC,
  ];
  const systemDetail = getCachedDetailRecord(SOL_REFERENCE_TARGET.id);
  if (systemDetail?.kind === 'system') {
    const primaryStar = systemDetail.record.stars[0];
    return {
      id: SOL_REFERENCE_TARGET.id,
      name: systemDetail.record.name,
      position,
      classification: resolveClassification(primaryStar?.reticleType, 'stellar-system'),
      ...(primaryStar?.spectralType ? { spectralType: primaryStar.spectralType } : {}),
      ...(systemDetail.record.stars.length > 0 ? { multiplicity: systemDetail.record.stars.length } : {}),
    };
  }
  const summary = getCachedSummaryNode(SOL_REFERENCE_TARGET.id);
  if (summary) {
    return {
      id: SOL_REFERENCE_TARGET.id,
      name: summary.name,
      position,
      classification: resolveClassification(summary.reticleType ?? summary.classification, 'stellar-system'),
      ...(summary.spect ? { spectralType: summary.spect } : {}),
      ...(summary.starCount > 0 ? { multiplicity: summary.starCount } : {}),
    };
  }
  const primaryBodyDetail = getCachedDetailRecord(`${SOL_REFERENCE_TARGET.id}-A`);
  if (primaryBodyDetail?.kind === 'solar-body') {
    return {
      id: SOL_REFERENCE_TARGET.id,
      name: primaryBodyDetail.record.name,
      position,
      classification: resolveClassification(primaryBodyDetail.record.reticleType, 'stellar-system'),
    };
  }
  return {
    id: SOL_REFERENCE_TARGET.id,
    name: SOL_REFERENCE_TARGET.id.toUpperCase(),
    position,
    classification: 'stellar-system',
  };
}

/** Resolves the Galactic Centre landmark strictly from hydrated detailsRepository telemetry in kiloparsecs. */
export function resolveGalacticCentreLandmarkEntity(): SpatialEntityDefinition | null {
  const detail = getCachedDetailRecord(GALACTIC_CENTRE_TARGET_ID);
  if (!detail) return null;
  if (detail.kind === 'structure') {
    const rec = detail.record;
    return {
      id: GALACTIC_CENTRE_TARGET_ID,
      name: rec.name,
      position: [rec.x / PC_PER_KPC, rec.y / PC_PER_KPC, rec.z / PC_PER_KPC],
      classification: resolveClassification(rec.reticleType, 'stellar-cluster'),
    };
  }
  if (detail.kind === 'system') {
    const rec = detail.record;
    return {
      id: GALACTIC_CENTRE_TARGET_ID,
      name: rec.name,
      position: [rec.x / PC_PER_KPC, rec.y / PC_PER_KPC, rec.z / PC_PER_KPC],
      classification: resolveClassification(rec.stars[0]?.reticleType, 'stellar-cluster'),
    };
  }
  return null;
}

/** Returns `true` when `focusedOverrideEntity` is a non-Sol target within `0.25 kpc` of Sol (`GV-007`). */
export function shouldSuppressSolOriginLandmark(
  focusedOverrideEntity: SpatialEntityDefinition | null | undefined,
): boolean {
  if (!focusedOverrideEntity) return false;
  if (
    focusedOverrideEntity.id === SOL_REFERENCE_TARGET.id ||
    toUrlSlug(focusedOverrideEntity.id) === SOL_REFERENCE_TARGET.id
  ) {
    return false;
  }
  const pos = focusedOverrideEntity.position;
  const fx = Array.isArray(pos) ? pos[0] : pos.x;
  const fy = Array.isArray(pos) ? pos[1] : pos.y;
  const fz = Array.isArray(pos) ? pos[2] : pos.z;
  const solX = SOL_REFERENCE_TARGET.coordinatesPc[0] / PC_PER_KPC;
  const solY = SOL_REFERENCE_TARGET.coordinatesPc[1] / PC_PER_KPC;
  const solZ = SOL_REFERENCE_TARGET.coordinatesPc[2] / PC_PER_KPC;
  const distanceKpc = Math.hypot(fx - solX, fy - solY, fz - solZ);
  return Number.isFinite(distanceKpc) && distanceKpc < SUB_KPC_ORIGIN_OVERLAP_RADIUS_KPC;
}

/** Merges Milky Way landmark anchors, `additionalEntities`, and optional `focusedOverrideEntity`. */
export function mergeGalaxyLandmarkEntities(
  solLandmark: SpatialEntityDefinition,
  galacticCentreLandmark: SpatialEntityDefinition | null,
  additionalEntities?: readonly SpatialEntityDefinition[],
  focusedOverrideEntity?: SpatialEntityDefinition | null,
): SpatialEntityDefinition[] {
  const suppressSol = shouldSuppressSolOriginLandmark(focusedOverrideEntity);
  const overriddenIds = new Set<string>();
  if (additionalEntities) {
    for (const entity of additionalEntities) overriddenIds.add(entity.id);
  }
  if (focusedOverrideEntity) overriddenIds.add(focusedOverrideEntity.id);
  const merged: SpatialEntityDefinition[] = [];
  if (!suppressSol && !overriddenIds.has(solLandmark.id)) merged.push(solLandmark);
  if (galacticCentreLandmark && !overriddenIds.has(galacticCentreLandmark.id)) {
    merged.push(galacticCentreLandmark);
  }
  if (
    focusedOverrideEntity &&
    (!additionalEntities || !additionalEntities.some((e) => e.id === focusedOverrideEntity.id))
  ) {
    merged.push(focusedOverrideEntity);
  }
  if (additionalEntities) {
    for (const entity of additionalEntities) {
      if (suppressSol && (entity.id === solLandmark.id || toUrlSlug(entity.id) === SOL_REFERENCE_TARGET.id)) {
        continue;
      }
      merged.push(entity);
    }
  }
  return merged;
}

function resolveLandmarkConfidenceCode(entity: SpatialEntityDefinition): number {
  const detail = getCachedDetailRecord(entity.id);
  const conf =
    detail?.kind === 'structure'
      ? detail.record.confidence
      : detail?.kind === 'system'
        ? 'confirmed'
        : getCachedSummaryNode(entity.id)?.confidence;
  if (conf === 'confirmed') return GALAXY_CONFIDENCE_CONFIRMED;
  if (conf === 'candidate') return GALAXY_CONFIDENCE_CANDIDATE;
  if (conf === 'projected') return GALAXY_CONFIDENCE_PROJECTED;
  return entity.id === SOL_REFERENCE_TARGET.id ? GALAXY_CONFIDENCE_CONFIRMED : GALAXY_CONFIDENCE_EMPTY;
}

function resolveLandmarkRadiusKpc(entity: SpatialEntityDefinition): number {
  const rawKpc = entity.data?.characteristicRadiusKpc;
  if (typeof rawKpc === 'number' && Number.isFinite(rawKpc) && rawKpc > 0) return rawKpc;
  const rawPc = entity.data?.radiusPc;
  if (typeof rawPc === 'number' && Number.isFinite(rawPc) && rawPc > 0) return rawPc / PC_PER_KPC;
  const detail = getCachedDetailRecord(entity.id);
  if (detail?.kind === 'structure' && typeof detail.record.radiusPc === 'number' && detail.record.radiusPc > 0) {
    return detail.record.radiusPc / PC_PER_KPC;
  }
  return 0;
}

/** Combines active GTIL tile entities with runtime landmarks into a deduplicated `GalaxySpatialHashGrid`. */
export function buildGalaxySpatialIndexData(
  tileEntities: readonly GalaxyTileEntityMetadata[],
  landmarkEntities: readonly SpatialEntityDefinition[],
): GalaxySpatialIndexData {
  const landmarkById = new Map<string, SpatialEntityDefinition>();
  for (let i = 0; i < landmarkEntities.length; i++) {
    const landmark = landmarkEntities[i];
    if (landmark) landmarkById.set(landmark.id, landmark);
  }
  const tileItems = buildSpatialIndexItemsFromTileEntities(tileEntities);
  const items: GalaxySpatialIndexItem[] = [];
  const seenIds = new Set<string>();
  for (let i = 0; i < tileItems.length; i++) {
    const item = tileItems[i];
    if (!item || seenIds.has(item.entityId)) continue;
    seenIds.add(item.entityId);
    items.push(item);
  }
  for (let i = 0; i < landmarkEntities.length; i++) {
    const landmark = landmarkEntities[i];
    if (!landmark || seenIds.has(landmark.id)) continue;
    seenIds.add(landmark.id);
    const pos = landmark.position;
    const cx = Array.isArray(pos) ? pos[0] : pos.x;
    const cy = Array.isArray(pos) ? pos[1] : pos.y;
    const cz = Array.isArray(pos) ? pos[2] : pos.z;
    const r = resolveLandmarkRadiusKpc(landmark);
    items.push({
      entityId: landmark.id,
      name: landmark.name,
      kindCode: NON_HULL_LANDMARK_KIND_CODE,
      confidenceCode: resolveLandmarkConfidenceCode(landmark),
      centerKpc: [cx, cy, cz],
      characteristicRadiusKpc: r,
      aabbKpc: [cx - r, cy - r, cz - r, cx + r, cy + r, cz + r],
      isLandmark: !isBulkGalacticStructureId(landmark.id),
    });
  }
  return { grid: new GalaxySpatialHashGrid(items), landmarkById };
}

/** Subscribes to detailsRepository and `useGalaxyApertureStore` to hydrate `/galaxy` landmark anchors. */
export function useResolvedGalaxyLandmarks(
  additionalEntities?: readonly SpatialEntityDefinition[],
): SpatialEntityDefinition[] {
  const focusedOverrideEntity = useGalaxyApertureStore((s) => s.focusedOverrideEntity);
  const detailsVersion = useSyncExternalStore(
    subscribeDetailsRepository,
    getDetailsRepositoryVersion,
    getDetailsRepositoryVersion,
  );
  useEffect(() => {
    const needSolDetail = !getCachedDetailRecord(SOL_REFERENCE_TARGET.id);
    const needSolPrimary = needSolDetail && !isSolPrimaryShardCached();
    const needGalacticCentre = !getCachedDetailRecord(GALACTIC_CENTRE_TARGET_ID);
    if (!needSolDetail && !needSolPrimary && !needGalacticCentre) return undefined;
    const controller = new AbortController();
    if (needSolDetail) void fetchDetailRecord(SOL_REFERENCE_TARGET.id, fetch, controller.signal).catch(() => undefined);
    if (needSolPrimary) void fetchSolPrimaryShard(fetch, controller.signal).catch(() => false);
    if (needGalacticCentre) void fetchDetailRecord(GALACTIC_CENTRE_TARGET_ID, fetch, controller.signal).catch(() => undefined);
    return () => { controller.abort(); };
  }, [detailsVersion]);

  return useMemo(() => {
    void detailsVersion;
    return mergeGalaxyLandmarkEntities(
      resolveSolLandmarkEntity(),
      resolveGalacticCentreLandmarkEntity(),
      additionalEntities,
      focusedOverrideEntity,
    );
  }, [detailsVersion, additionalEntities, focusedOverrideEntity]);
}
