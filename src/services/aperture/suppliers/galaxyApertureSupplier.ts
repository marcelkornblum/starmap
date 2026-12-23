import {
  GALAXY_CONFIDENCE_CANDIDATE,
  GALAXY_CONFIDENCE_CONFIRMED,
  GALAXY_CONFIDENCE_EMPTY,
  GALAXY_CONFIDENCE_PROJECTED,
} from '../../../config/galacticConstants';
import { SOL_REFERENCE_TARGET } from '../../../config/referenceTargets';
import { getCachedDetailRecord, getCachedSummaryNode } from '../../../data/detailsRepository';
import type { SpatialEntityDefinition } from '../../../types/spatial';
import { GalaxyHullKindCode, type GalaxyTileEntityMetadata } from '../../../utils/galaxyTileCodec';
import {
  DEFAULT_GALAXY_HASH_CELL_SIZE_PC,
  buildSpatialIndexItemsFromTileEntities,
  type GalaxySpatialIndexItem,
} from '../../galaxy/galaxySpatialHash';
import { ApertureSpatialIndex } from '../apertureSpatialIndex';
import type { ApertureCandidate, ApertureCandidateGeometry } from '../apertureTypes';

const NON_HULL_LANDMARK_KIND_CODE = -1;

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
  return entity.id === SOL_REFERENCE_TARGET.id
    ? GALAXY_CONFIDENCE_CONFIRMED
    : GALAXY_CONFIDENCE_EMPTY;
}

function resolveLandmarkRadiusPc(entity: SpatialEntityDefinition): number {
  const rawPc = entity.data?.radiusPc;
  if (typeof rawPc === 'number' && Number.isFinite(rawPc) && rawPc > 0) return rawPc;
  const detail = getCachedDetailRecord(entity.id);
  if (
    detail?.kind === 'structure' &&
    typeof detail.record.radiusPc === 'number' &&
    detail.record.radiusPc > 0
  ) {
    return detail.record.radiusPc;
  }
  return 0;
}

/** Converts a `GalaxySpatialIndexItem` (pc) into a unit-agnostic `ApertureCandidate`. */
export function galaxyIndexItemToApertureCandidate(
  item: GalaxySpatialIndexItem,
  sourceKind: 'structure' | 'ism',
  baseEntity?: SpatialEntityDefinition,
): ApertureCandidate {
  let geometry: ApertureCandidateGeometry;
  if (item.ellipsoid) {
    geometry = {
      kind: 'ellipsoid',
      semiAxes: item.ellipsoid.semiAxes,
      quaternion: item.ellipsoid.quaternion,
    };
  } else if (item.meshPositions && item.meshPositions.length >= 3) {
    geometry = {
      kind: 'mesh',
      positions: item.meshPositions,
      ...(item.meshIndices ? { indices: item.meshIndices } : {}),
      ...(item.kindCode === GalaxyHullKindCode.CavityBubble ? { excludeCenter: true } : {}),
    };
  } else if (item.characteristicRadius > 0) {
    geometry = { kind: 'sphere', radius: item.characteristicRadius };
  } else {
    geometry = { kind: 'point' };
  }

  return {
    id: item.entityId,
    name: baseEntity?.name ?? item.name,
    sourceKind,
    position: item.center,
    characteristicRadius: item.characteristicRadius,
    aabb: item.aabb,
    geometry,
    isLandmark: item.isLandmark,
    confidenceCode: item.confidenceCode,
    ...(item.kindCode >= 0 ? { kindCode: item.kindCode } : {}),
    classification: baseEntity?.classification ?? item.reticleType,
    ...(baseEntity ? { entity: baseEntity } : {}),
  };
}

/**
 * Builds the `/galaxy` unified `ApertureSpatialIndex` (pc) combining active GTIL v2 tile
 * structures (volumes) with Sol, Galactic Centre, and override landmarks.
 */
export function buildGalaxyApertureSource(
  tileEntities: readonly GalaxyTileEntityMetadata[],
  landmarkEntities: readonly SpatialEntityDefinition[],
  cellSizePc = DEFAULT_GALAXY_HASH_CELL_SIZE_PC,
): ApertureSpatialIndex {
  const landmarkById = new Map<string, SpatialEntityDefinition>();
  for (let i = 0; i < landmarkEntities.length; i++) {
    const landmark = landmarkEntities[i];
    if (landmark) landmarkById.set(landmark.id, landmark);
  }

  const candidates: ApertureCandidate[] = [];
  const seenIds = new Set<string>();
  const tileItems = buildSpatialIndexItemsFromTileEntities(tileEntities);
  for (let i = 0; i < tileItems.length; i++) {
    const item = tileItems[i];
    if (!item || seenIds.has(item.entityId)) continue;
    seenIds.add(item.entityId);
    candidates.push(
      galaxyIndexItemToApertureCandidate(item, 'structure', landmarkById.get(item.entityId)),
    );
  }

  for (let i = 0; i < landmarkEntities.length; i++) {
    const landmark = landmarkEntities[i];
    if (!landmark || seenIds.has(landmark.id)) continue;
    seenIds.add(landmark.id);
    const pos = landmark.position;
    const cx = Array.isArray(pos) ? pos[0] : pos.x;
    const cy = Array.isArray(pos) ? pos[1] : pos.y;
    const cz = Array.isArray(pos) ? pos[2] : pos.z;
    const r = resolveLandmarkRadiusPc(landmark);
    const detail = getCachedDetailRecord(landmark.id);
    const isLandmark =
      landmark.data?.isLandmark === true ||
      (detail?.kind === 'structure' && detail.record.isLandmark === true);
    candidates.push({
      id: landmark.id,
      name: landmark.name,
      sourceKind: 'structure',
      position: [cx, cy, cz],
      characteristicRadius: r,
      aabb: [cx - r, cy - r, cz - r, cx + r, cy + r, cz + r],
      geometry: r > 0 ? { kind: 'sphere', radius: r } : { kind: 'point' },
      isLandmark,
      confidenceCode: resolveLandmarkConfidenceCode(landmark),
      kindCode: NON_HULL_LANDMARK_KIND_CODE,
      classification: landmark.classification,
      entity: landmark,
    });
  }

  return new ApertureSpatialIndex(candidates, cellSizePc);
}
