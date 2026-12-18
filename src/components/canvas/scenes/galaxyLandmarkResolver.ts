import { useEffect, useMemo, useSyncExternalStore } from 'react';
import { PC_PER_KPC } from '../../../config/galaxyPoseConstants';
import {
  GALACTIC_CENTRE_TARGET_ID,
  SOL_REFERENCE_TARGET,
} from '../../../config/referenceTargets';
import {
  fetchDetailRecord,
  fetchSolPrimaryShard,
  getCachedDetailRecord,
  getCachedSummaryNode,
  getDetailsRepositoryVersion,
  isSolPrimaryShardCached,
  subscribeDetailsRepository,
} from '../../../data/detailsRepository';
import type { CelestialClassification } from '../../../types/spatial';
import type { SpatialEntityDefinition } from '../entity';

const VALID_CLASSIFICATIONS: ReadonlySet<string> = new Set<CelestialClassification>([
  'star',
  'white-dwarf',
  'brown-dwarf',
  'neutron-star',
  'black-hole',
  'stellar-system',
  'hazard',
  'barycentre',
  'stellar-cluster',
  'construct',
  'terrestrial',
  'super-earth',
  'ice-giant',
  'gas-giant',
]);

function isCelestialClassification(value: unknown): value is CelestialClassification {
  return typeof value === 'string' && VALID_CLASSIFICATIONS.has(value);
}

function resolveClassification(
  candidate: unknown,
  fallback: CelestialClassification,
): CelestialClassification {
  return isCelestialClassification(candidate) ? candidate : fallback;
}

/**
 * Resolves the Sol origin landmark from cached detail or summary records without hardcoded display literals.
 */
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
      ...(systemDetail.record.stars.length > 0
        ? { multiplicity: systemDetail.record.stars.length }
        : {}),
    };
  }

  const summary = getCachedSummaryNode(SOL_REFERENCE_TARGET.id);
  if (summary) {
    return {
      id: SOL_REFERENCE_TARGET.id,
      name: summary.name,
      position,
      classification: resolveClassification(
        summary.reticleType ?? summary.classification,
        'stellar-system',
      ),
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
      classification: resolveClassification(
        primaryBodyDetail.record.reticleType,
        'stellar-system',
      ),
    };
  }

  return {
    id: SOL_REFERENCE_TARGET.id,
    name: SOL_REFERENCE_TARGET.id.toUpperCase(),
    position,
    classification: 'stellar-system',
  };
}

/**
 * Resolves the Galactic Centre landmark strictly from hydrated detailsRepository telemetry in kiloparsecs.
 */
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

/**
 * Merges runtime-resolved Milky Way landmark anchors with caller-supplied `additionalEntities`.
 */
export function mergeGalaxyLandmarkEntities(
  solLandmark: SpatialEntityDefinition,
  galacticCentreLandmark: SpatialEntityDefinition | null,
  additionalEntities?: readonly SpatialEntityDefinition[],
): SpatialEntityDefinition[] {
  const overriddenIds = new Set<string>();
  if (additionalEntities) {
    for (const entity of additionalEntities) {
      overriddenIds.add(entity.id);
    }
  }

  const merged: SpatialEntityDefinition[] = [];
  if (!overriddenIds.has(solLandmark.id)) {
    merged.push(solLandmark);
  }
  if (galacticCentreLandmark && !overriddenIds.has(galacticCentreLandmark.id)) {
    merged.push(galacticCentreLandmark);
  }
  if (additionalEntities) {
    for (const entity of additionalEntities) {
      merged.push(entity);
    }
  }
  return merged;
}

/**
 * Subscribes to detailsRepository and hydrates Sol and Galactic Centre landmark anchors for `/galaxy`.
 */
export function useResolvedGalaxyLandmarks(
  additionalEntities?: readonly SpatialEntityDefinition[],
): SpatialEntityDefinition[] {
  const detailsVersion = useSyncExternalStore(
    subscribeDetailsRepository,
    getDetailsRepositoryVersion,
    getDetailsRepositoryVersion,
  );

  useEffect(() => {
    const needSolDetail = !getCachedDetailRecord(SOL_REFERENCE_TARGET.id);
    const needSolPrimary = needSolDetail && !isSolPrimaryShardCached();
    const needGalacticCentre = !getCachedDetailRecord(GALACTIC_CENTRE_TARGET_ID);
    if (!needSolDetail && !needSolPrimary && !needGalacticCentre) {
      return undefined;
    }

    const controller = new AbortController();
    if (needSolDetail) {
      void fetchDetailRecord(SOL_REFERENCE_TARGET.id, fetch, controller.signal).catch(
        () => undefined,
      );
    }
    if (needSolPrimary) {
      void fetchSolPrimaryShard(fetch, controller.signal).catch(() => false);
    }
    if (needGalacticCentre) {
      void fetchDetailRecord(GALACTIC_CENTRE_TARGET_ID, fetch, controller.signal).catch(
        () => undefined,
      );
    }

    return () => {
      controller.abort();
    };
  }, [detailsVersion]);

  return useMemo(() => {
    void detailsVersion;
    const solLandmark = resolveSolLandmarkEntity();
    const galacticCentreLandmark = resolveGalacticCentreLandmarkEntity();
    return mergeGalaxyLandmarkEntities(solLandmark, galacticCentreLandmark, additionalEntities);
  }, [detailsVersion, additionalEntities]);
}
