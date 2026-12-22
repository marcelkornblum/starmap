import { GALAXY_CONFIDENCE_CONFIRMED } from '../../../config/galacticConstants';
import type { SystemSummaryNode } from '../../../types/astro';
import type { PlanetCensusEntry, SpatialEntityDefinition } from '../../../types/spatial';
import { toUrlSlug } from '../../../utils/datasetLayerSlugs';
import type { GalaxySpatialIndexItem } from '../../galaxy/galaxySpatialHash';
import { NEIGHBOURHOOD_ISM_CELL_SIZE_PC } from '../../galaxy/neighbourhoodIsmPacker';
import { ApertureSpatialIndex } from '../apertureSpatialIndex';
import type { ApertureCandidate } from '../apertureTypes';
import { galaxyIndexItemToApertureCandidate } from './galaxyApertureSupplier';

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

function addEntityKeys(seen: Set<string>, id: string, name?: string): void {
  seen.add(id);
  const idSlug = toUrlSlug(id);
  if (idSlug) seen.add(idSlug);
  if (name) {
    const nameSlug = toUrlSlug(name);
    if (nameSlug) seen.add(nameSlug);
  }
}

function isSeen(seen: ReadonlySet<string>, id: string, name?: string): boolean {
  if (seen.has(id)) return true;
  const idSlug = toUrlSlug(id);
  if (idSlug && seen.has(idSlug)) return true;
  if (name) {
    const nameSlug = toUrlSlug(name);
    if (nameSlug && seen.has(nameSlug)) return true;
  }
  return false;
}

export interface BuildNeighbourhoodApertureSourceParams {
  readonly streamedSummaries: readonly SystemSummaryNode[];
  readonly additionalEntities?: readonly SpatialEntityDefinition[];
  readonly ismItems?: readonly GalaxySpatialIndexItem[];
  readonly cellSizePc?: number;
}

/**
 * Builds the unified `/neighbourhood` `ApertureSpatialIndex` combining streamed stars
 * and additional entities (0D points) with current ISM batch items (volumes).
 */
export function buildNeighbourhoodApertureSource({
  streamedSummaries,
  additionalEntities,
  ismItems,
  cellSizePc = NEIGHBOURHOOD_ISM_CELL_SIZE_PC,
}: BuildNeighbourhoodApertureSourceParams): ApertureSpatialIndex {
  const candidates: ApertureCandidate[] = [];
  const seen = new Set<string>();

  for (let i = 0; i < streamedSummaries.length; i++) {
    const summary = streamedSummaries[i];
    if (!summary || seen.has(summary.id)) continue;
    addEntityKeys(seen, summary.id, summary.name);
    const entity = summaryToEntity(summary);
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

  if (additionalEntities) {
    for (let i = 0; i < additionalEntities.length; i++) {
      const entity = additionalEntities[i];
      if (!entity || isSeen(seen, entity.id, entity.name)) continue;
      addEntityKeys(seen, entity.id, entity.name);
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

  if (ismItems) {
    for (let i = 0; i < ismItems.length; i++) {
      const item = ismItems[i];
      if (!item || seen.has(item.entityId)) continue;
      seen.add(item.entityId);
      candidates.push(galaxyIndexItemToApertureCandidate(item, 'ism'));
    }
  }

  return new ApertureSpatialIndex(candidates, cellSizePc);
}
