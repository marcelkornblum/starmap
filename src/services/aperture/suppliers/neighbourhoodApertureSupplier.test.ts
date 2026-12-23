import { describe, expect, it } from 'vitest';
import { GALAXY_CONFIDENCE_CONFIRMED } from '../../../config/galacticConstants';
import { GalaxyHullKindCode } from '../../../utils/galaxyTileCodec';
import { buildNeighbourhoodApertureSource } from './neighbourhoodApertureSupplier';

describe('neighbourhoodApertureSupplier', () => {
  it('merges streamed stars, non-duplicate additional entities, and ISM volume items into one index', () => {
    const source = buildNeighbourhoodApertureSource({
      streamedSummaries: [
        {
          id: 'sol',
          name: 'Sol',
          x: 0,
          y: 0,
          z: 0,
          dist: 0,
          mag: -26.74,
          absmag: 4.83,
          spect: 'G2V',
          starCount: 1,
          planetCount: 8,
          hasHabitableCandidate: true,
          sectorId: 'sector_+000_+000_+000',
        },
      ],
      additionalEntities: [
        { id: 'sol', name: 'Sol', position: [0, 0, 0], classification: 'star' },
        { id: 'custom-star', name: 'Custom Star', position: [4, 0, 0], classification: 'star' },
      ],
      ismItems: [
        {
          entityId: 'local-bubble',
          name: 'Local Bubble',
          kindCode: GalaxyHullKindCode.CavityBubble,
          confidenceCode: GALAXY_CONFIDENCE_CONFIRMED,
          reticleType: 'ism',
          center: [12, 0, 0],
          characteristicRadius: 150,
          aabb: [-138, -150, -150, 162, 150, 150],
          isLandmark: true,
        },
      ],
    });

    expect(source.itemCount).toBe(3);
    expect(source.resolveByIdOrSlug('sol')?.sourceKind).toBe('star');
    expect(source.resolveByIdOrSlug('custom-star')?.sourceKind).toBe('star');
    const ism = source.resolveByIdOrSlug('local-bubble');
    expect(ism?.sourceKind).toBe('ism');
    expect(ism?.geometry.kind).toBe('sphere');
  });

  it('prefers ismItems volume geometry, sourceKind, and reticleType over overlapping additionalEntities', () => {
    const source = buildNeighbourhoodApertureSource({
      streamedSummaries: [],
      additionalEntities: [
        {
          id: 'orion-nebula',
          name: 'Orion Nebula (M42)',
          position: [0, 0, 0],
          classification: 'stellar-cluster',
          data: { isIsmStructure: true },
        },
        {
          id: 'local bubble',
          name: 'Local Bubble Cavity',
          position: [1, 2, 3],
          classification: 'stellar-cluster',
        },
      ],
      ismItems: [
        {
          entityId: 'orion-nebula',
          name: 'orion-nebula',
          kindCode: GalaxyHullKindCode.HiiRegion,
          confidenceCode: GALAXY_CONFIDENCE_CONFIRMED,
          reticleType: 'nebula',
          center: [100, -200, -150],
          characteristicRadius: 12,
          aabb: [88, -212, -162, 112, -188, -138],
          ellipsoid: { semiAxes: [12, 8, 6], quaternion: [0, 0, 0, 1] },
          isLandmark: false,
        },
        {
          entityId: 'local-bubble',
          name: 'Local Bubble',
          kindCode: GalaxyHullKindCode.CavityBubble,
          confidenceCode: GALAXY_CONFIDENCE_CONFIRMED,
          reticleType: 'ism',
          center: [12, 0, 0],
          characteristicRadius: 150,
          aabb: [-138, -150, -150, 162, 150, 150],
          isLandmark: true,
        },
      ],
    });

    expect(source.itemCount).toBe(2);
    const orion = source.resolveByIdOrSlug('orion-nebula');
    expect(orion?.sourceKind).toBe('ism');
    expect(orion?.classification).toBe('nebula');
    expect(orion?.geometry.kind).toBe('ellipsoid');
    expect(orion?.position).toEqual([100, -200, -150]);
    expect(orion?.name).toBe('Orion Nebula (M42)');
    expect(orion?.entity?.classification).toBe('nebula');
    expect(orion?.entity?.position).toEqual([100, -200, -150]);

    const bubble = source.resolveByIdOrSlug('local-bubble');
    expect(bubble?.sourceKind).toBe('ism');
    expect(bubble?.classification).toBe('ism');
    expect(bubble?.geometry.kind).toBe('sphere');
    expect(bubble?.position).toEqual([12, 0, 0]);
    expect(bubble?.name).toBe('Local Bubble');
    expect(bubble?.entity?.classification).toBe('ism');
  });
});
