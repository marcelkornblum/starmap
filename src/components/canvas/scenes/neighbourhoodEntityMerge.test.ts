import { describe, it, expect } from 'vitest';
import type { SpatialEntityDefinition } from '../entity';
import {
  NEIGHBOURHOOD_SCENE_MAX_STREAMED_ENTITIES,
  mergeNeighbourhoodSceneEntities,
} from './neighbourhoodEntityMerge';

describe('neighbourhoodEntityMerge', () => {
  it('exports NEIGHBOURHOOD_SCENE_MAX_STREAMED_ENTITIES = 1200', () => {
    expect(NEIGHBOURHOOD_SCENE_MAX_STREAMED_ENTITIES).toBe(1200);
  });

  it('merges committed scene entities with additionalEntities without duplicating IDs or slugs', () => {
    const committed: SpatialEntityDefinition[] = [
      {
        id: 'local-bubble',
        name: 'Local Bubble',
        classification: 'ism',
        position: [12, -5, 4],
        data: { isIsmStructure: true, reticleType: 'ism', radiusPc: 150 },
      },
      {
        id: 'hip-8102',
        name: 'Tau Ceti',
        classification: 'star',
        position: [3, 1, -1],
      },
    ];
    const additional: SpatialEntityDefinition[] = [
      { id: 'local-bubble', name: 'Local Bubble', classification: 'stellar-system', position: [0, 0, 0] },
      { id: 'tau-ceti', name: 'Tau Ceti', classification: 'star', position: [3, 1, -1] },
      { id: 'custom-star', name: 'Custom Star', classification: 'star', position: [5, 0, 0] },
    ];

    const merged = mergeNeighbourhoodSceneEntities(committed, additional);
    expect(merged.map((e) => e.id)).toEqual(['local-bubble', 'hip-8102', 'custom-star']);
    expect(merged[0]?.classification).toBe('ism');
  });

  it('returns additionalEntities before the first aperture commit and handles empty inputs', () => {
    const additional: SpatialEntityDefinition[] = [
      { id: 'sol', name: 'Sol', classification: 'star', position: [0, 0, 0] },
    ];
    expect(mergeNeighbourhoodSceneEntities(null, additional)).toEqual(additional);
    expect(mergeNeighbourhoodSceneEntities(null, undefined)).toEqual([]);
    expect(mergeNeighbourhoodSceneEntities([], additional)).toEqual(additional);
  });
});
