import { toUrlSlug } from '../../../utils/datasetLayerSlugs';
import type { SpatialEntityDefinition } from '../entity';

/**
 * Upper bound on streamed stars rendered as individual reticle entities (nearest to the focus first).
 * Kept exported for `NeighbourhoodScene` ceiling telemetry and downstream tests.
 */
export const NEIGHBOURHOOD_SCENE_MAX_STREAMED_ENTITIES = 1200;

/**
 * Merges aperture-committed scene entities with explicit `additionalEntities` (e.g. cold-load
 * focus or URL selection overlays) without duplicating IDs or slugs.
 */
export function mergeNeighbourhoodSceneEntities(
  committedSceneEntities: readonly SpatialEntityDefinition[] | null,
  additionalEntities?: readonly SpatialEntityDefinition[],
): SpatialEntityDefinition[] {
  if (!committedSceneEntities || committedSceneEntities.length === 0) {
    return additionalEntities ? [...additionalEntities] : [];
  }
  if (!additionalEntities || additionalEntities.length === 0) {
    return [...committedSceneEntities];
  }
  const seenIds = new Set<string>();
  const seenSlugs = new Set<string>();
  const merged: SpatialEntityDefinition[] = [];
  for (let i = 0; i < committedSceneEntities.length; i++) {
    const entity = committedSceneEntities[i];
    if (!entity || seenIds.has(entity.id)) continue;
    seenIds.add(entity.id);
    const idSlug = toUrlSlug(entity.id);
    if (idSlug) seenSlugs.add(idSlug);
    const nameSlug = entity.name ? toUrlSlug(entity.name) : '';
    if (nameSlug) seenSlugs.add(nameSlug);
    merged.push(entity);
  }
  for (let i = 0; i < additionalEntities.length; i++) {
    const entity = additionalEntities[i];
    if (!entity || seenIds.has(entity.id)) continue;
    const idSlug = toUrlSlug(entity.id);
    const nameSlug = entity.name ? toUrlSlug(entity.name) : '';
    if ((idSlug && seenSlugs.has(idSlug)) || (nameSlug && seenSlugs.has(nameSlug))) continue;
    seenIds.add(entity.id);
    if (idSlug) seenSlugs.add(idSlug);
    if (nameSlug) seenSlugs.add(nameSlug);
    merged.push(entity);
  }
  return merged;
}
