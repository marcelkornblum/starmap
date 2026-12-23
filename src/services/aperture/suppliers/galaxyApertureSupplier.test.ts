import { describe, expect, it } from 'vitest';
import { GALAXY_CONFIDENCE_CONFIRMED } from '../../../config/galacticConstants';
import { SOL_REFERENCE_TARGET } from '../../../config/referenceTargets';
import { GalaxyHullKindCode, type GalaxyTileEllipsoidRecord } from '../../../utils/galaxyTileCodec';
import { buildGalaxyApertureSource } from './galaxyApertureSupplier';

describe('galaxyApertureSupplier', () => {
  it('combines GTIL tile volumes with Sol and custom landmarks without duplicates', () => {
    const bubbleRecord: GalaxyTileEllipsoidRecord = {
      entityId: 'local-bubble',
      name: 'Local Bubble',
      kindCode: GalaxyHullKindCode.CavityBubble,
      confidenceCode: GALAXY_CONFIDENCE_CONFIRMED,
      characteristicRadiusPc: 150,
      reticleType: 'ism',
      isLandmark: true,
      isRenderEligible: true,
      center: [10, 0, 0],
      semiAxes: [150, 150, 100],
      quaternion: [0, 0, 0, 1],
    };
    const source = buildGalaxyApertureSource(
      [bubbleRecord],
      [
        {
          id: SOL_REFERENCE_TARGET.id,
          name: 'Sol',
          position: [0, 0, 0],
          classification: 'stellar-system',
          data: { isLandmark: true },
        },
        {
          id: 'local-bubble',
          name: 'Local Bubble Override',
          position: [0.01, 0, 0],
          classification: 'ism',
        },
      ],
    );

    expect(source.itemCount).toBe(2);
    const bubble = source.resolveByIdOrSlug('local-bubble');
    expect(bubble?.sourceKind).toBe('structure');
    expect(bubble?.geometry.kind).toBe('ellipsoid');
    expect(bubble?.name).toBe('Local Bubble Override');

    const sol = source.resolveByIdOrSlug(SOL_REFERENCE_TARGET.id);
    expect(sol?.isLandmark).toBe(true);
    expect(sol?.geometry.kind).toBe('point');
  });
});
