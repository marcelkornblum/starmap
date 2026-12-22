import { useMemo, useSyncExternalStore } from 'react';
import { PC_PER_KPC } from '../../../config/galacticConstants';
import { GALACTIC_CENTRE_TARGET_ID, SOL_REFERENCE_TARGET } from '../../../config/referenceTargets';
import {
  getCachedDetailRecord,
  getCachedSummaryNode,
  getDetailsRepositoryVersion,
  subscribeDetailsRepository,
} from '../../../data/detailsRepository';
import type { GalaxyLandmarkDetailsData } from '../../../data/galaxySceneDataTypes';
import { resolveCelestialClassification } from '../../../services/galaxy/hullKindClassification';
import { useApertureStore } from '../../../stores/useApertureStore';
import type { SpatialEntityDefinition } from '../../../types/spatial';
import { toUrlSlug } from '../../../utils/datasetLayerSlugs';

export const SUB_KPC_ORIGIN_OVERLAP_RADIUS_KPC = 0.25;

/** Resolves the Sol origin landmark from pre-fetched detail or summary records without hardcoded display literals. */
export function resolveSolLandmarkEntity(
  landmarkDetails?: GalaxyLandmarkDetailsData,
): SpatialEntityDefinition {
  const position: [number, number, number] = [
    SOL_REFERENCE_TARGET.coordinatesPc[0] / PC_PER_KPC,
    SOL_REFERENCE_TARGET.coordinatesPc[1] / PC_PER_KPC,
    SOL_REFERENCE_TARGET.coordinatesPc[2] / PC_PER_KPC,
  ];
  const systemDetail = landmarkDetails?.solDetail ?? getCachedDetailRecord(SOL_REFERENCE_TARGET.id);
  if (systemDetail?.kind === 'system') {
    const primaryStar = systemDetail.record.stars[0];
    return {
      id: SOL_REFERENCE_TARGET.id,
      name: systemDetail.record.name,
      position,
      classification: resolveCelestialClassification(primaryStar?.reticleType, 'stellar-system'),
      ...(primaryStar?.spectralType ? { spectralType: primaryStar.spectralType } : {}),
      ...(systemDetail.record.stars.length > 0 ? { multiplicity: systemDetail.record.stars.length } : {}),
    };
  }
  const summary = landmarkDetails?.solSummary ?? getCachedSummaryNode(SOL_REFERENCE_TARGET.id);
  if (summary) {
    return {
      id: SOL_REFERENCE_TARGET.id,
      name: summary.name,
      position,
      classification: resolveCelestialClassification(summary.reticleType ?? summary.classification, 'stellar-system'),
      ...(summary.spect ? { spectralType: summary.spect } : {}),
      ...(summary.starCount > 0 ? { multiplicity: summary.starCount } : {}),
    };
  }
  const primaryBodyDetail =
    landmarkDetails?.solPrimaryBodyDetail ?? getCachedDetailRecord(`${SOL_REFERENCE_TARGET.id}-A`);
  if (primaryBodyDetail?.kind === 'solar-body') {
    return {
      id: SOL_REFERENCE_TARGET.id,
      name: primaryBodyDetail.record.name,
      position,
      classification: resolveCelestialClassification(primaryBodyDetail.record.reticleType, 'stellar-system'),
    };
  }
  return {
    id: SOL_REFERENCE_TARGET.id,
    name: SOL_REFERENCE_TARGET.id.toUpperCase(),
    position,
    classification: 'stellar-system',
  };
}

/** Resolves the Galactic Centre landmark strictly from pre-fetched or cached detailsRepository telemetry in kiloparsecs. */
export function resolveGalacticCentreLandmarkEntity(
  landmarkDetails?: GalaxyLandmarkDetailsData,
): SpatialEntityDefinition | null {
  const detail = landmarkDetails?.galacticCentreDetail ?? getCachedDetailRecord(GALACTIC_CENTRE_TARGET_ID);
  if (!detail) return null;
  if (detail.kind === 'structure') {
    const rec = detail.record;
    return {
      id: GALACTIC_CENTRE_TARGET_ID,
      name: rec.name,
      position: [rec.x / PC_PER_KPC, rec.y / PC_PER_KPC, rec.z / PC_PER_KPC],
      classification: resolveCelestialClassification(rec.reticleType, 'stellar-cluster'),
    };
  }
  if (detail.kind === 'system') {
    const rec = detail.record;
    return {
      id: GALACTIC_CENTRE_TARGET_ID,
      name: rec.name,
      position: [rec.x / PC_PER_KPC, rec.y / PC_PER_KPC, rec.z / PC_PER_KPC],
      classification: resolveCelestialClassification(rec.stars[0]?.reticleType, 'stellar-cluster'),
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

/** Resolves `/galaxy` landmark anchors synchronously from pre-fetched details or cache without issuing network fetches. */
export function useResolvedGalaxyLandmarks(
  additionalEntities?: readonly SpatialEntityDefinition[],
  landmarkDetails?: GalaxyLandmarkDetailsData,
): SpatialEntityDefinition[] {
  const focusedOverrideEntity = useApertureStore((s) => s.focusedOverrideEntity);
  const detailsVersion = useSyncExternalStore(
    subscribeDetailsRepository,
    getDetailsRepositoryVersion,
    getDetailsRepositoryVersion,
  );

  return useMemo(() => {
    void detailsVersion;
    return mergeGalaxyLandmarkEntities(
      resolveSolLandmarkEntity(landmarkDetails),
      resolveGalacticCentreLandmarkEntity(landmarkDetails),
      additionalEntities,
      focusedOverrideEntity,
    );
  }, [detailsVersion, landmarkDetails, additionalEntities, focusedOverrideEntity]);
}
