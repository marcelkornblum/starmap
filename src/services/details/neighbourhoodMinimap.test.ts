import { describe, expect, it } from 'vitest';
import { buildNeighbourhoodMinimapOrientation } from './neighbourhoodMinimap';

describe('neighbourhoodMinimap', () => {
  it('builds neighbourhood minimap orientation summary with anchor and coordinates', () => {
    const orientation = buildNeighbourhoodMinimapOrientation(
      {
        id: 'sol',
        name: 'Sol',
        position: [0, 0, 0],
        classification: 'stellar-system',
      },
      [],
    );
    expect(orientation.scope).toBe('neighbourhood');
    expect(orientation.anchorId).toBe('sol');
    expect(orientation.coordinatesPc).toEqual([0, 0, 0]);
  });
});
