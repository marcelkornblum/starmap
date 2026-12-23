import { describe, expect, it } from 'vitest';
import { buildBodyApertureCandidates } from './bodyApertureSupplier';

describe('bodyApertureSupplier', () => {
  it('converts both entity arrays and record maps into 0D point body candidates', () => {
    const fromArray = buildBodyApertureCandidates([
      { id: 'earth', name: 'Earth', position: [1, 0, 0], classification: 'terrestrial' },
    ]);
    expect(fromArray).toHaveLength(1);
    expect(fromArray[0]?.sourceKind).toBe('body');
    expect(fromArray[0]?.geometry).toEqual({ kind: 'point' });
    expect(fromArray[0]?.position).toEqual([1, 0, 0]);

    const fromRecord = buildBodyApertureCandidates({
      mars: { id: 'mars', name: 'Mars', position: [1.5, 0, 0], classification: 'terrestrial' },
    });
    expect(fromRecord).toHaveLength(1);
    expect(fromRecord[0]?.id).toBe('mars');
  });
});
