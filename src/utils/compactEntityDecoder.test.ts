import { describe, expect, it } from 'vitest';
import type { CompactSearchEntry } from './compactDataTypes';
import { decodeCompactSearchEntry } from './compactEntityDecoder';

describe('decodeCompactSearchEntry', () => {
  it('maps compact scale discriminator S: "g" to scale: "galaxy"', () => {
    const galaxyEntry: CompactSearchEntry = {
      i: 'sagittarius-a-star',
      k: 5,
      S: 'g',
      n: 'Sagittarius A* (Galactic Centre)',
      p: [8.178, 0, 0],
      u: 'black-hole',
      a: 'sgra galacticcenter',
    };

    const decoded = decodeCompactSearchEntry(galaxyEntry);
    expect(decoded.id).toBe('sagittarius-a-star');
    expect(decoded.kind).toBe(5);
    expect(decoded.scale).toBe('galaxy');
    expect(decoded.position).toEqual([8.178, 0, 0]);
    expect(decoded.reticleType).toBe('black-hole');
    expect(decoded.designations).toEqual(['sgra', 'galacticcenter']);
  });

  it('omits scale when compact scale discriminator S is absent', () => {
    const neighbourhoodEntry: CompactSearchEntry = {
      i: 'local-bubble',
      k: 5,
      n: 'Local Bubble (Local Hot Bubble / LHB)',
      p: [20, 10, 20],
      u: 'stellar-cluster',
    };

    const decoded = decodeCompactSearchEntry(neighbourhoodEntry);
    expect(decoded.scale).toBeUndefined();
    expect('scale' in decoded).toBe(false);
  });
});
