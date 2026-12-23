import { GALAXY_CONFIDENCE_CONFIRMED } from '../../../config/galacticConstants';
import type { SystemSummaryNode } from '../../../types/astro';
import type { PlanetCensusEntry, SpatialEntityDefinition } from '../../../types/spatial';
import { toUrlSlug } from '../../../utils/datasetLayerSlugs';
import type { GalaxySpatialIndexItem } from '../../galaxy/galaxySpatialHash';
import { ApertureSpatialIndex } from '../apertureSpatialIndex';
import type { ApertureCandidate } from '../apertureTypes';
import { galaxyIndexItemToApertureCandidate } from './galaxyApertureSupplier';

const DEFAULT_NEIGHBOURHOOD_CELL_SIZE_PC = 80;

const SUMMARY_ENTITY_CACHE = new WeakMap<SystemSummaryNode, SpatialEntityDefinition>();

function resolveSummaryPlanets(summary: SystemSummaryNode): PlanetCensusEntry[] | undefined {
  return summary.planetCensus?.map((category, index) => ({
    id: `${summary.id}-planet-${index}`,
    name: `Planet ${index + 1}`,
    classification: category,
  }));
}

function summaryToEntity(summary: SystemSummaryNode): SpatialEntityDefinition {
  const cached = SUMMARY_ENTITY_CACHE.get(summary);
  if (cached) return cached;
  const planets = resolveSummaryPlanets(summary);
  const entity: SpatialEntityDefinition = {
    id: summary.id,
    name: summary.name,
    position: [summary.x, summary.y, summary.z],
    classification: summary.classification ?? 'star',
    spectralType: summary.spect,
    multiplicity: summary.starCount,
    ...(planets && planets.length > 0 ? { planets } : {}),
  };
  SUMMARY_ENTITY_CACHE.set(summary, entity);
  return entity;
}

function recordCandidateKeys(
  indexById: Map<string, number>,
  indexBySlug: Map<string, number>,
  index: number,
  id: string,
  name?: string,
): void {
  if (!indexById.has(id)) indexById.set(id, index);
  const idSlug = toUrlSlug(id);
  if (idSlug && !indexBySlug.has(idSlug)) indexBySlug.set(idSlug, index);
  if (name) {
    const nameSlug = toUrlSlug(name);
    if (nameSlug && !indexBySlug.has(nameSlug)) indexBySlug.set(nameSlug, index);
  }
}

function findCandidateIndex(
  indexById: ReadonlyMap<string, number>,
  indexBySlug: ReadonlyMap<string, number>,
  id: string,
  name?: string,
): number | undefined {
  const direct = indexById.get(id);
  if (direct !== undefined) return direct;
  const idSlug = toUrlSlug(id);
  if (idSlug) {
    const byIdSlug = indexBySlug.get(idSlug);
    if (byIdSlug !== undefined) return byIdSlug;
  }
  if (name) {
    const nameSlug = toUrlSlug(name);
    if (nameSlug) {
      const byNameSlug = indexBySlug.get(nameSlug);
      if (byNameSlug !== undefined) return byNameSlug;
    }
  }
  return undefined;
}

function isPlaceholderName(name: string, id: string): boolean {
  return !name || !name.trim() || name === id;
}

export interface BuildNeighbourhoodApertureSourceParams {
  readonly streamedSummaries: readonly SystemSummaryNode[];
  readonly additionalEntities?: readonly SpatialEntityDefinition[];
  readonly ismItems?: readonly GalaxySpatialIndexItem[];
  readonly cellSizePc?: number;
}

/**
 * Builds the unified `/neighbourhood` `ApertureSpatialIndex` combining streamed stars
 * (0D points), ISM batch items (volumes), and unmatched additional entities.
 * Overlapping `additionalEntities` may only fill non-placeholder metadata without
 * overriding geometry, `sourceKind`, or `classification`.
 */
export function buildNeighbourhoodApertureSource({
  streamedSummaries,
  additionalEntities,
  ismItems,
  cellSizePc = DEFAULT_NEIGHBOURHOOD_CELL_SIZE_PC,
}: BuildNeighbourhoodApertureSourceParams): ApertureSpatialIndex {
  const candidates: ApertureCandidate[] = [];
  const indexById = new Map<string, number>();
  const indexBySlug = new Map<string, number>();

  for (let i = 0; i < streamedSummaries.length; i++) {
    const summary = streamedSummaries[i];
    if (!summary || indexById.has(summary.id)) continue;
    const entity = summaryToEntity(summary);
    const idx = candidates.length;
    recordCandidateKeys(indexById, indexBySlug, idx, summary.id, summary.name);
    candidates.push({
      id: summary.id,
      name: summary.name,
      sourceKind: 'star',
      position: [summary.x, summary.y, summary.z],
      characteristicRadius: 0,
      aabb: [summary.x, summary.y, summary.z, summary.x, summary.y, summary.z],
      geometry: { kind: 'point' },
      isLandmark: false,
      confidenceCode: GALAXY_CONFIDENCE_CONFIRMED,
      classification: entity.classification,
      entity,
    });
  }

  if (ismItems) {
    for (let i = 0; i < ismItems.length; i++) {
      const item = ismItems[i];
      if (!item || findCandidateIndex(indexById, indexBySlug, item.entityId, item.name) !== undefined) continue;
      const idx = candidates.length;
      recordCandidateKeys(indexById, indexBySlug, idx, item.entityId, item.name);
      candidates.push(galaxyIndexItemToApertureCandidate(item, 'ism'));
    }
  }

  if (additionalEntities) {
    for (let i = 0; i < additionalEntities.length; i++) {
      const entity = additionalEntities[i];
      if (!entity) continue;
      const existingIdx = findCandidateIndex(indexById, indexBySlug, entity.id, entity.name);
      if (existingIdx !== undefined) {
        const existing = candidates[existingIdx];
        if (!existing) continue;
        const resolvedName =
          isPlaceholderName(existing.name, existing.id) && !isPlaceholderName(entity.name, entity.id)
            ? entity.name
            : existing.name;
        if (!existing.entity) {
          candidates[existingIdx] = {
            ...existing,
            name: resolvedName,
            entity: {
              ...entity,
              id: existing.id,
              name: resolvedName,
              position: [existing.position[0], existing.position[1], existing.position[2]],
              ...(existing.classification ? { classification: existing.classification } : {}),
            },
          };
        } else if (resolvedName !== existing.name) {
          candidates[existingIdx] = { ...existing, name: resolvedName };
        }
        recordCandidateKeys(indexById, indexBySlug, existingIdx, entity.id, entity.name);
        continue;
      }
      const idx = candidates.length;
      recordCandidateKeys(indexById, indexBySlug, idx, entity.id, entity.name);
      const pos = entity.position;
      const x = Array.isArray(pos) ? pos[0] : pos.x;
      const y = Array.isArray(pos) ? pos[1] : pos.y;
      const z = Array.isArray(pos) ? pos[2] : pos.z;
      const isIsm = entity.data?.isIsmStructure === true;
      const rawRadius = entity.data?.radiusPc;
      const radius = isIsm && typeof rawRadius === 'number' && Number.isFinite(rawRadius) && rawRadius > 0
        ? rawRadius
        : 0;
      candidates.push({
        id: entity.id,
        name: entity.name,
        sourceKind: isIsm ? 'ism' : 'star',
        position: [x, y, z],
        characteristicRadius: radius,
        aabb: [x - radius, y - radius, z - radius, x + radius, y + radius, z + radius],
        geometry: radius > 0 ? { kind: 'sphere', radius } : { kind: 'point' },
        isLandmark: false,
        confidenceCode: GALAXY_CONFIDENCE_CONFIRMED,
        classification: entity.classification,
        entity,
      });
    }
  }

  return new ApertureSpatialIndex(candidates, cellSizePc);
}
