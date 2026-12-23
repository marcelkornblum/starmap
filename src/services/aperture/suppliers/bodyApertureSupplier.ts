import { GALAXY_CONFIDENCE_CONFIRMED } from '../../../config/galacticConstants';
import type { SpatialEntityDefinition } from '../../../types/spatial';
import type { ApertureCandidate } from '../apertureTypes';

function readEntityCoords(entity: SpatialEntityDefinition): readonly [number, number, number] {
  const pos = entity.position;
  if (Array.isArray(pos)) {
    return [pos[0] ?? 0, pos[1] ?? 0, pos[2] ?? 0];
  }
  return [pos.x, pos.y, pos.z];
}

function toBodyCandidate(entity: SpatialEntityDefinition): ApertureCandidate {
  const position = readEntityCoords(entity);
  return {
    id: entity.id,
    name: entity.name,
    sourceKind: 'body',
    position,
    characteristicRadius: 0,
    aabb: [position[0], position[1], position[2], position[0], position[1], position[2]],
    geometry: { kind: 'point' },
    isLandmark: false,
    confidenceCode: GALAXY_CONFIDENCE_CONFIRMED,
    classification: entity.classification,
    entity,
  };
}

function isEntityArray(
  entities: readonly SpatialEntityDefinition[] | Readonly<Record<string, SpatialEntityDefinition>>,
): entities is readonly SpatialEntityDefinition[] {
  return Array.isArray(entities);
}

/**
 * Adapts system, planet, or standalone viewport entity registries into 0D point
 * aperture candidates evaluated with centre-in-sphere containment.
 */
export function buildBodyApertureCandidates(
  entities: readonly SpatialEntityDefinition[] | Readonly<Record<string, SpatialEntityDefinition>>,
): ApertureCandidate[] {
  const candidates: ApertureCandidate[] = [];
  if (isEntityArray(entities)) {
    for (let i = 0; i < entities.length; i++) {
      const entity = entities[i];
      if (entity) candidates.push(toBodyCandidate(entity));
    }
    return candidates;
  }
  for (const id in entities) {
    if (!Object.prototype.hasOwnProperty.call(entities, id)) continue;
    const entity = entities[id];
    if (entity) candidates.push(toBodyCandidate(entity));
  }
  return candidates;
}
