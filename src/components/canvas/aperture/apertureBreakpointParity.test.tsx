import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import ReactThreeTest from '@react-three/test-renderer';
import { GALAXY_CONFIDENCE_CONFIRMED } from '../../../config/galacticConstants';
import { GALACTIC_FRAME, MACRO_GALAXY_FRAME } from '../../../config/referenceFrames';
import { buildGalaxyApertureSource } from '../../../services/aperture/suppliers/galaxyApertureSupplier';
import { buildNeighbourhoodApertureSource } from '../../../services/aperture/suppliers/neighbourhoodApertureSupplier';
import { extractGalaxyBodies } from '../../../services/details/galaxyBodiesExtractor';
import { extractNeighbourhoodBodies } from '../../../services/details/neighbourhoodBodiesExtractor';
import { getApertureActiveCutoff } from '../../../services/deviceTierService';
import { useApertureStore } from '../../../stores/useApertureStore';
import type { SystemSummaryNode } from '../../../types/astro';
import { GalaxyHullKindCode, type GalaxyTileEllipsoidRecord } from '../../../utils/galaxyTileCodec';
import { ApertureEvaluator } from '../entity/ApertureEvaluator';
import { SpatialEntityProvider } from '../entity/SpatialEntityProvider';
import { createSpatialEntityStore } from '../entity/SpatialEntityStore';
import { SpatialFrameProvider } from '../instrument/SpatialFrameProvider';

const BREAKPOINTS = [
  { widthPx: 390, expectedCutoff: 40 },
  { widthPx: 768, expectedCutoff: 60 },
  { widthPx: 1440, expectedCutoff: 96 },
] as const;

function makeNeighbourhoodSource(totalCount: number) {
  const ismCount = 2;
  const starCount = totalCount - ismCount;
  const streamedSummaries: SystemSummaryNode[] = Array.from({ length: starCount }, (_, i) => ({
    id: `star-${i}`,
    name: `Star ${i}`,
    x: (i + 1) * 0.01,
    y: 0,
    z: 0,
    dist: (i + 1) * 0.01,
    mag: 5,
    absmag: 4,
    spect: 'G2V',
    starCount: 1,
    planetCount: 0,
    hasHabitableCandidate: false,
    sectorId: 'sector_+000_+000_+000',
  }));
  const ismItems = Array.from({ length: ismCount }, (_, i) => ({
    entityId: `ism-${i}`,
    name: `ISM ${i}`,
    kindCode: GalaxyHullKindCode.MolecularCloud,
    confidenceCode: GALAXY_CONFIDENCE_CONFIRMED,
    reticleType: 'nebula' as const,
    center: [0.5 + i * 0.2, 0, 0] as const,
    characteristicRadius: 0.1,
    aabb: [0.4 + i * 0.2, -0.1, -0.1, 0.6 + i * 0.2, 0.1, 0.1] as const,
    isLandmark: i === 0,
  }));
  return buildNeighbourhoodApertureSource({ streamedSummaries, ismItems });
}

function makeGalaxySource(totalCount: number) {
  const landmarkCount = 2;
  const tileCount = totalCount - landmarkCount;
  const tileEntities: GalaxyTileEllipsoidRecord[] = Array.from({ length: tileCount }, (_, i) => ({
    entityId: `cloud-${i}`,
    name: `Cloud ${i}`,
    kindCode: GalaxyHullKindCode.MolecularCloud,
    confidenceCode: GALAXY_CONFIDENCE_CONFIRMED,
    reticleType: 'nebula',
    isLandmark: false,
    isRenderEligible: true,
    characteristicRadiusPc: 40,
    center: [50 + i * 5, 0, 0] as const,
    semiAxes: [40, 40, 40] as const,
    quaternion: [0, 0, 0, 1] as const,
  }));
  const landmarks = Array.from({ length: landmarkCount }, (_, i) => ({
    id: `landmark-${i}`,
    name: `Landmark ${i}`,
    position: [i * 0.05, 0, 0] as [number, number, number],
    classification: 'barycentre' as const,
  }));
  return buildGalaxyApertureSource(tileEntities, landmarks);
}

describe('apertureBreakpointParity', () => {
  beforeEach(() => {
    useApertureStore.getState().resetApertureStore();
  });

  afterEach(() => {
    useApertureStore.getState().resetApertureStore();
  });

  for (const { widthPx, expectedCutoff } of BREAKPOINTS) {
    it(`keeps /neighbourhood panel and reticle sets identical at ${widthPx}px (cutoff ${expectedCutoff})`, async () => {
      expect(getApertureActiveCutoff(widthPx)).toBe(expectedCutoff);

      const exactSource = makeNeighbourhoodSource(expectedCutoff);
      const exactStore = createSpatialEntityStore();
      const exactRenderer = await ReactThreeTest.create(
        <SpatialFrameProvider frame={GALACTIC_FRAME}>
          <SpatialEntityProvider store={exactStore}>
            <ApertureEvaluator candidateSource={exactSource} isHydrated={true} />
          </SpatialEntityProvider>
        </SpatialFrameProvider>,
        { width: widthPx, height: 800 },
      );
      await exactRenderer.advanceFrames(1, 0.016);

      const exactReticleIds = Array.from(exactStore.getState().apertureIds).sort();
      const exactBodies = extractNeighbourhoodBodies({
        rankedItems: useApertureStore.getState().rankedItems,
        focusPointPc: useApertureStore.getState().focusPoint,
        apertureRadiusPc: useApertureStore.getState().apertureRadius,
      });
      const exactPanelIds = [
        ...exactBodies.systems.map((s) => s.id),
        ...(exactBodies.ismRegions ?? []).map((r) => r.id),
      ].sort();

      expect(exactReticleIds).toHaveLength(expectedCutoff);
      expect(exactPanelIds).toEqual(exactReticleIds);
      await exactRenderer.unmount();

      useApertureStore.getState().resetApertureStore();
      const overSource = makeNeighbourhoodSource(expectedCutoff + 1);
      const overStore = createSpatialEntityStore();
      const overRenderer = await ReactThreeTest.create(
        <SpatialFrameProvider frame={GALACTIC_FRAME}>
          <SpatialEntityProvider store={overStore}>
            <ApertureEvaluator candidateSource={overSource} isHydrated={true} />
          </SpatialEntityProvider>
        </SpatialFrameProvider>,
        { width: widthPx, height: 800 },
      );
      await overRenderer.advanceFrames(1, 0.016);

      const overBodies = extractNeighbourhoodBodies({
        rankedItems: useApertureStore.getState().rankedItems,
        focusPointPc: useApertureStore.getState().focusPoint,
        apertureRadiusPc: useApertureStore.getState().apertureRadius,
      });
      expect(overStore.getState().apertureIds.size).toBe(0);
      expect(overBodies.systems).toEqual([]);
      expect(overBodies.ismRegions).toBeUndefined();
      await overRenderer.unmount();
    });

    it(`keeps /galaxy panel and reticle sets identical at ${widthPx}px (cutoff ${expectedCutoff})`, async () => {
      const exactSource = makeGalaxySource(expectedCutoff);
      const exactStore = createSpatialEntityStore();
      const exactRenderer = await ReactThreeTest.create(
        <SpatialFrameProvider frame={MACRO_GALAXY_FRAME}>
          <SpatialEntityProvider store={exactStore}>
            <ApertureEvaluator candidateSource={exactSource} isHydrated={true} />
          </SpatialEntityProvider>
        </SpatialFrameProvider>,
        { width: widthPx, height: 800 },
      );
      await exactRenderer.advanceFrames(1, 0.016);

      const exactReticleIds = Array.from(exactStore.getState().apertureIds).sort();
      const exactBodies = extractGalaxyBodies({
        rankedItems: useApertureStore.getState().rankedItems,
        focusPointPc: useApertureStore.getState().focusPoint,
        apertureRadiusPc: useApertureStore.getState().apertureRadius,
        centerId: MACRO_GALAXY_FRAME.id,
        centerName: MACRO_GALAXY_FRAME.name,
      });
      const exactPanelIds = exactBodies.regions.map((r) => r.id).sort();

      expect(exactReticleIds).toHaveLength(expectedCutoff);
      expect(exactPanelIds).toEqual(exactReticleIds);
      await exactRenderer.unmount();

      useApertureStore.getState().resetApertureStore();
      const overSource = makeGalaxySource(expectedCutoff + 1);
      const overStore = createSpatialEntityStore();
      const overRenderer = await ReactThreeTest.create(
        <SpatialFrameProvider frame={MACRO_GALAXY_FRAME}>
          <SpatialEntityProvider store={overStore}>
            <ApertureEvaluator candidateSource={overSource} isHydrated={true} />
          </SpatialEntityProvider>
        </SpatialFrameProvider>,
        { width: widthPx, height: 800 },
      );
      await overRenderer.advanceFrames(1, 0.016);

      const overBodies = extractGalaxyBodies({
        rankedItems: useApertureStore.getState().rankedItems,
        focusPointPc: useApertureStore.getState().focusPoint,
        apertureRadiusPc: useApertureStore.getState().apertureRadius,
        centerId: MACRO_GALAXY_FRAME.id,
        centerName: MACRO_GALAXY_FRAME.name,
      });
      expect(overStore.getState().apertureIds.size).toBe(0);
      expect(overBodies.regions).toEqual([]);
      await overRenderer.unmount();
    });
  }

  it('keeps overlapping ISM volume geometry and reticleType intact when additionalEntities contains a placeholder', async () => {
    const source = buildNeighbourhoodApertureSource({
      streamedSummaries: [],
      additionalEntities: [
        {
          id: 'orion-nebula',
          name: 'Orion Nebula (M42)',
          position: [500, 500, 500],
          classification: 'stellar-cluster',
          data: { isIsmStructure: true },
        },
      ],
      ismItems: [
        {
          entityId: 'orion-nebula',
          name: 'orion-nebula',
          kindCode: GalaxyHullKindCode.HiiRegion,
          confidenceCode: GALAXY_CONFIDENCE_CONFIRMED,
          reticleType: 'nebula',
          center: [0.5, 0, 0],
          characteristicRadius: 0.4,
          aabb: [0.1, -0.4, -0.4, 0.9, 0.4, 0.4],
          ellipsoid: { semiAxes: [0.4, 0.3, 0.2], quaternion: [0, 0, 0, 1] },
          isLandmark: false,
        },
      ],
    });
    const store = createSpatialEntityStore();
    const renderer = await ReactThreeTest.create(
      <SpatialFrameProvider frame={GALACTIC_FRAME}>
        <SpatialEntityProvider store={store}>
          <ApertureEvaluator candidateSource={source} isHydrated={true} />
        </SpatialEntityProvider>
      </SpatialFrameProvider>,
      { width: 1440, height: 800 },
    );
    await renderer.advanceFrames(1, 0.016);

    const bodies = extractNeighbourhoodBodies({
      rankedItems: useApertureStore.getState().rankedItems,
      focusPointPc: useApertureStore.getState().focusPoint,
      apertureRadiusPc: useApertureStore.getState().apertureRadius,
    });
    expect(store.getState().apertureIds.has('orion-nebula')).toBe(true);
    expect(bodies.ismRegions?.[0]?.id).toBe('orion-nebula');
    expect(bodies.ismRegions?.[0]?.reticleType).toBe('nebula');
    expect(bodies.ismRegions?.[0]?.name).toBe('Orion Nebula (M42)');
    await renderer.unmount();
  });
});
