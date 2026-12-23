import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import ReactThreeTest from '@react-three/test-renderer';
import { extractNeighbourhoodBodies } from '../../../services/details/neighbourhoodBodiesExtractor';
import { extractUrlSceneCameraState } from '../../../services/details/detailsCamera';
import { mergeActiveStarsIntoCorpus } from '../../../services/details/activeStarsCorpus';
import { resolveGalacticInstrumentAperture } from '../../../services/details/galacticAperture';
import type { SystemSummaryNode } from '../../../types/astro';
import type { CompactSearchEntry } from '../../../utils/compactDataTypes';
import { ApertureEvaluator } from './ApertureEvaluator';
import { SpatialEntityProvider } from './SpatialEntityProvider';
import { createSpatialEntityStore } from './SpatialEntityStore';
import { SpatialFrameProvider, GALACTIC_FRAME } from '../instrument';
import { getApertureActiveCutoff } from '../../../services/deviceTierService';
import { useActiveStarsStore } from '../../../stores/useActiveStarsStore';
import { useNeighbourhoodIsmStore } from '../../../stores/useNeighbourhoodIsmStore';

const makeStar = (id: string, x: number, overrides: Partial<SystemSummaryNode> = {}): SystemSummaryNode => ({
  id,
  name: id.toUpperCase(),
  x,
  y: 0,
  z: 0,
  dist: Math.abs(x),
  mag: 5,
  absmag: 4,
  spect: 'K2V',
  starCount: 1,
  planetCount: 0,
  hasHabitableCandidate: false,
  sectorId: 'sector_+000_+000_+000',
  ...overrides,
});

const CORPUS: readonly CompactSearchEntry[] = [
  { i: 'sol', n: 'Sol', p: [0, 0, 0], m: [-26.74, 'G2V', 8, 1], c: 'stars' },
];

describe('ApertureEvaluator & Active Stars Aperture Algorithms', () => {
  beforeEach(() => {
    useActiveStarsStore.getState().clear();
    useNeighbourhoodIsmStore.getState().resetNeighbourhoodIsmStore();
  });

  afterEach(() => {
    useActiveStarsStore.getState().clear();
    useNeighbourhoodIsmStore.getState().resetNeighbourhoodIsmStore();
  });

  it('mounts ApertureEvaluator component and evaluates entities inside aperture frame', async () => {
    const store = createSpatialEntityStore();
    store.getState().registerEntity({
      id: 'local-star',
      name: 'Local Star',
      position: [0, 0, 0],
      classification: 'star',
    });

    const renderer = await ReactThreeTest.create(
      <SpatialFrameProvider frame={GALACTIC_FRAME}>
        <SpatialEntityProvider store={store}>
          <ApertureEvaluator />
        </SpatialEntityProvider>
      </SpatialFrameProvider>,
    );

    await renderer.advanceFrames(1, 0.016);
    expect(store.getState().apertureIds.has('local-star')).toBe(true);

    await renderer.unmount();
  });

  it('excludes ambient LOD 2 ISM entities from apertureIds when dense star field exceeds activeCutoff', async () => {
    const cutoff = getApertureActiveCutoff(1280);
    const denseStars = Array.from({ length: cutoff + 20 }, (_, i) =>
      makeStar(`dense-star-${i}`, (i + 1) * 0.01),
    );
    useActiveStarsStore.getState().setSummaries(denseStars);

    const ismCount = cutoff + 4;
    const orderedIsmIds = Array.from({ length: ismCount }, (_, i) => `ism-region-${i}`);
    useNeighbourhoodIsmStore.getState().commitIsmSnapshot({
      rankedIsmCandidates: orderedIsmIds.map((id, i) => ({
        id,
        name: `Region ${i}`,
        positionPc: [i + 5, 0, 0],
        isLandmark: i === 0,
      })),
      activeOrderedIsmIds: orderedIsmIds,
      activeIsmSpatialEntities: orderedIsmIds.map((id, i) => ({
        id,
        name: `Region ${i}`,
        position: [i + 5, 0, 0],
        classification: i === 0 ? 'barycentre' : 'stellar-cluster',
        data: { isIsmStructure: true },
      })),
      focusPointPc: [0, 0, 0],
      apertureRadiusPc: 150,
      revision: 1,
    });

    const store = createSpatialEntityStore();
    store.getState().registerEntity({
      id: 'dense-star-0',
      name: 'DENSE-STAR-0',
      position: [0.01, 0, 0],
      classification: 'star',
    });
    for (const ismId of orderedIsmIds) {
      store.getState().registerEntity({
        id: ismId,
        name: ismId,
        position: [10, 0, 0],
        classification: 'barycentre',
        data: { isIsmStructure: true },
      });
    }

    const renderer = await ReactThreeTest.create(
      <SpatialFrameProvider frame={GALACTIC_FRAME}>
        <SpatialEntityProvider store={store}>
          <ApertureEvaluator />
        </SpatialEntityProvider>
      </SpatialFrameProvider>,
      { width: 1280, height: 800 },
    );

    await renderer.advanceFrames(1, 0.016);

    const apertureIds = store.getState().apertureIds;
    expect(apertureIds.has('dense-star-0')).toBe(false);
    expect(apertureIds.has('ism-region-0')).toBe(false);
    expect(apertureIds.size).toBe(0);

    await renderer.unmount();
  });

  it('caps combined stars and ISM entities in apertureIds at activeCutoff when stars <= activeCutoff', async () => {
    const cutoff = getApertureActiveCutoff(1280);
    const starCount = Math.max(1, cutoff - 2);
    const nearStars = Array.from({ length: starCount }, (_, i) =>
      makeStar(`near-star-${i}`, (i + 1) * 0.01),
    );
    useActiveStarsStore.getState().setSummaries(nearStars);

    const orderedIsmIds = ['ism-a', 'ism-b', 'ism-c', 'ism-d'];
    useNeighbourhoodIsmStore.getState().commitIsmSnapshot({
      rankedIsmCandidates: orderedIsmIds.map((id, i) => ({
        id,
        name: `ISM ${id}`,
        positionPc: [i + 1, 0, 0],
        isLandmark: i === 0,
      })),
      activeOrderedIsmIds: orderedIsmIds,
      activeIsmSpatialEntities: orderedIsmIds.map((id, i) => ({
        id,
        name: `ISM ${id}`,
        position: [i + 1, 0, 0],
        classification: 'barycentre',
        data: { isIsmStructure: true },
      })),
      focusPointPc: [0, 0, 0],
      apertureRadiusPc: 28,
      revision: 1,
    });

    const store = createSpatialEntityStore();
    for (let i = 0; i < starCount; i++) {
      store.getState().registerEntity({
        id: `near-star-${i}`,
        name: `NEAR-STAR-${i}`,
        position: [(i + 1) * 0.01, 0, 0],
        classification: 'star',
      });
    }
    for (const ismId of orderedIsmIds) {
      store.getState().registerEntity({
        id: ismId,
        name: ismId,
        position: [100, 0, 0],
        classification: 'barycentre',
        data: { isIsmStructure: true },
      });
    }

    const renderer = await ReactThreeTest.create(
      <SpatialFrameProvider frame={GALACTIC_FRAME}>
        <SpatialEntityProvider store={store}>
          <ApertureEvaluator />
        </SpatialEntityProvider>
      </SpatialFrameProvider>,
      { width: 1280, height: 800 },
    );

    await renderer.advanceFrames(1, 0.016);

    const apertureIds = store.getState().apertureIds;
    expect(apertureIds.size).toBe(cutoff);
    expect(apertureIds.has('near-star-0')).toBe(true);
    expect(apertureIds.has('ism-a')).toBe(true);
    expect(apertureIds.has('ism-b')).toBe(true);
    expect(apertureIds.has('ism-c')).toBe(false);
    expect(apertureIds.has('ism-d')).toBe(false);

    await renderer.unmount();
  });

  it('excludes ISM entities from the star cutoff loop so 38 mobile stars remain active alongside top 2 ISM IDs', async () => {
    const cutoff = getApertureActiveCutoff(390);
    expect(cutoff).toBe(40);
    const starCount = cutoff - 2;
    const nearStars = Array.from({ length: starCount }, (_, i) =>
      makeStar(`mobile-star-${i}`, (i + 1) * 0.01),
    );
    useActiveStarsStore.getState().setSummaries(nearStars);

    const orderedIsmIds = ['ism-1', 'ism-2', 'ism-3', 'ism-4', 'ism-5'];
    useNeighbourhoodIsmStore.getState().commitIsmSnapshot({
      rankedIsmCandidates: orderedIsmIds.map((id, i) => ({
        id,
        name: `ISM ${i}`,
        positionPc: [0.5 + i * 0.1, 0, 0],
        isLandmark: i === 0,
      })),
      activeOrderedIsmIds: orderedIsmIds,
      activeIsmSpatialEntities: orderedIsmIds.map((id, i) => ({
        id,
        name: `ISM ${i}`,
        position: [0.5 + i * 0.1, 0, 0],
        classification: 'ism',
        data: { isIsmStructure: true },
      })),
      focusPointPc: [0, 0, 0],
      apertureRadiusPc: 28,
      revision: 1,
    });

    const store = createSpatialEntityStore();
    for (let i = 0; i < starCount; i++) {
      store.getState().registerEntity({
        id: `mobile-star-${i}`,
        name: `MOBILE-STAR-${i}`,
        position: [(i + 1) * 0.01, 0, 0],
        classification: 'star',
      });
    }
    for (let i = 0; i < orderedIsmIds.length; i++) {
      const ismId = orderedIsmIds[i];
      store.getState().registerEntity({
        id: ismId,
        name: ismId,
        position: [0.5 + i * 0.1, 0, 0],
        classification: 'ism',
        data: { isIsmStructure: true },
      });
    }

    const renderer = await ReactThreeTest.create(
      <SpatialFrameProvider frame={GALACTIC_FRAME}>
        <SpatialEntityProvider store={store}>
          <ApertureEvaluator />
        </SpatialEntityProvider>
      </SpatialFrameProvider>,
      { width: 390, height: 844 },
    );

    await renderer.advanceFrames(1, 0.016);

    const apertureIds = store.getState().apertureIds;
    expect(apertureIds.size).toBe(cutoff);
    for (let i = 0; i < starCount; i++) {
      expect(apertureIds.has(`mobile-star-${i}`)).toBe(true);
    }
    expect(apertureIds.has('ism-1')).toBe(true);
    expect(apertureIds.has('ism-2')).toBe(true);
    expect(apertureIds.has('ism-3')).toBe(false);
    expect(apertureIds.has('ism-4')).toBe(false);
    expect(apertureIds.has('ism-5')).toBe(false);

    await renderer.unmount();
  });

  describe('mergeActiveStarsIntoCorpus', () => {
    it('returns the original corpus when there are no streamed active stars', () => {
      expect(mergeActiveStarsIntoCorpus(CORPUS, [])).toBe(CORPUS);
    });

    it('appends streamed stars as star entries and keeps corpus entries on id clashes', () => {
      const merged = mergeActiveStarsIntoCorpus(CORPUS, [
        makeStar('gaia-1', 3, { planetCount: 2, hasHabitableCandidate: true }),
        makeStar('sol', 0, { name: 'Duplicate Sol' }),
      ]);

      expect(merged.map((e) => e.i)).toEqual(['sol', 'gaia-1']);
      expect(merged[0]?.n).toBe('Sol');
      expect(merged[1]).toMatchObject({
        i: 'gaia-1',
        p: [3, 0, 0],
        m: [5, 'K2V', 2, 1],
        c: 'stars',
      });
    });
  });

  describe('streamed active stars drive aperture membership and the objects list', () => {
    it('marks every streamed star inside the aperture active and lists it; excludes stars outside', () => {
      const inside = makeStar('gaia-inside', 3);
      const alsoInside = makeStar('gaia-also-inside', 6);
      const outside = makeStar('gaia-outside', 30);
      const corpus = mergeActiveStarsIntoCorpus(CORPUS, [inside, alsoInside, outside]);

      const aperture = resolveGalacticInstrumentAperture({
        cameraState: extractUrlSceneCameraState(''),
        corpus,
        liveApertureCenterPc: [0, 0, 0],
        liveApertureRadiusPc: 10,
      });

      expect(aperture.apertureIds.has('gaia-inside')).toBe(true);
      expect(aperture.apertureIds.has('gaia-also-inside')).toBe(true);
      expect(aperture.apertureIds.has('gaia-outside')).toBe(false);

      const bodies = extractNeighbourhoodBodies({ corpus, aperture });
      const listedIds = bodies.systems.map((s) => s.id);
      expect(listedIds).toEqual(expect.arrayContaining(['sol', 'gaia-inside', 'gaia-also-inside']));
      expect(listedIds).not.toContain('gaia-outside');
    });

    it('activates more stars as the aperture grows when zooming out', () => {
      const stars = [makeStar('gaia-a', 3), makeStar('gaia-b', 12), makeStar('gaia-c', 25)];
      const corpus = mergeActiveStarsIntoCorpus(CORPUS, stars);

      const countActive = (radius: number): number =>
        resolveGalacticInstrumentAperture({
          cameraState: extractUrlSceneCameraState(''),
          corpus,
          liveApertureCenterPc: [0, 0, 0],
          liveApertureRadiusPc: radius,
        }).apertureIds.size;

      expect(countActive(5)).toBeLessThan(countActive(15));
      expect(countActive(15)).toBeLessThan(countActive(30));
    });

    it('enforces all-or-nothing active cutoff at maxActiveEntities and computes ceilingApertureRadiusPc', () => {
      const starA = makeStar('gaia-1', 2);
      const starB = makeStar('gaia-2', 4);
      const starC = makeStar('gaia-3', 6);
      const corpus = mergeActiveStarsIntoCorpus(CORPUS, [starA, starB, starC]);

      const overCutoff = resolveGalacticInstrumentAperture({
        corpus,
        liveApertureCenterPc: [0, 0, 0],
        liveApertureRadiusPc: 10,
        maxActiveEntities: 2,
      });

      expect(overCutoff.apertureIds.size).toBe(0);
      expect(overCutoff.ceilingApertureRadiusPc).toBe(2);

      const exactCutoff = resolveGalacticInstrumentAperture({
        corpus,
        liveApertureCenterPc: [0, 0, 0],
        liveApertureRadiusPc: 10,
        maxActiveEntities: 4,
      });

      expect(exactCutoff.apertureIds.has('sol')).toBe(true);
      expect(exactCutoff.apertureIds.has('gaia-1')).toBe(true);
      expect(exactCutoff.apertureIds.has('gaia-2')).toBe(true);
      expect(exactCutoff.apertureIds.has('gaia-3')).toBe(true);
      expect(exactCutoff.ceilingApertureRadiusPc).toBe(6);

      const uncapped = resolveGalacticInstrumentAperture({
        corpus,
        liveApertureCenterPc: [0, 0, 0],
        liveApertureRadiusPc: 10,
        maxActiveEntities: 10,
      });
      expect(uncapped.apertureIds.size).toBeGreaterThan(0);
      expect(uncapped.ceilingApertureRadiusPc).toBeNull();
    });

    describe('viewport-aware active cutoff (96 desktop / 60 tablet / 40 mobile)', () => {
      it('activates all stars when within desktop cutoff (96) and zero when exceeding 96', () => {
        const stars96 = Array.from({ length: 96 }, (_, i) => makeStar(`gaia-${i + 1}`, (i + 1) * 0.1));
        const corpus96 = mergeActiveStarsIntoCorpus(CORPUS, stars96);

        const maxDistanceFor96 = 95 * 0.1 + 0.001;
        const withinDesktop = resolveGalacticInstrumentAperture({
          corpus: corpus96,
          liveApertureCenterPc: [0, 0, 0],
          liveApertureRadiusPc: maxDistanceFor96,
          viewportWidthPx: 1440,
        });
        expect(withinDesktop.apertureIds.size).toBeGreaterThan(0);

        const exceedsDesktop = resolveGalacticInstrumentAperture({
          corpus: corpus96,
          liveApertureCenterPc: [0, 0, 0],
          liveApertureRadiusPc: 10,
          viewportWidthPx: 1440,
        });
        expect(exceedsDesktop.apertureIds.size).toBe(0);
        expect(exceedsDesktop.ceilingApertureRadiusPc).not.toBeNull();
      });

      it('activates all stars when within mobile cutoff (40) and zero when exceeding 40', () => {
        const stars40 = Array.from({ length: 40 }, (_, i) => makeStar(`gaia-m-${i + 1}`, (i + 1) * 0.1));
        const corpus40 = mergeActiveStarsIntoCorpus(CORPUS, stars40);

        const maxDistanceFor40 = 39 * 0.1 + 0.001;
        const withinMobile = resolveGalacticInstrumentAperture({
          corpus: corpus40,
          liveApertureCenterPc: [0, 0, 0],
          liveApertureRadiusPc: maxDistanceFor40,
          viewportWidthPx: 390,
        });
        expect(withinMobile.apertureIds.size).toBeGreaterThan(0);

        const exceedsMobile = resolveGalacticInstrumentAperture({
          corpus: corpus40,
          liveApertureCenterPc: [0, 0, 0],
          liveApertureRadiusPc: 10,
          viewportWidthPx: 390,
        });
        expect(exceedsMobile.apertureIds.size).toBe(0);
        expect(exceedsMobile.ceilingApertureRadiusPc).not.toBeNull();
      });
    });

    it('strictly excludes off-aperture systems in extractNeighbourhoodBodies even if focused or selected', () => {
      const inside = makeStar('gaia-inside', 3);
      const outside = makeStar('gaia-outside', 50);
      const corpus = mergeActiveStarsIntoCorpus(CORPUS, [inside, outside]);

      const aperture = resolveGalacticInstrumentAperture({
        corpus,
        liveApertureCenterPc: [0, 0, 0],
        liveApertureRadiusPc: 10,
      });

      const bodies = extractNeighbourhoodBodies({
        corpus,
        aperture,
        focusedEntity: {
          id: 'gaia-outside',
          name: 'GAIA-OUTSIDE',
          position: [50, 0, 0],
          classification: 'star',
        },
        selectedEntities: [
          {
            id: 'gaia-inside',
            name: 'GAIA-INSIDE',
            position: [3, 0, 0],
            classification: 'star',
          },
          {
            id: 'gaia-outside',
            name: 'GAIA-OUTSIDE',
            position: [50, 0, 0],
            classification: 'star',
          },
        ],
      });

      const ids = bodies.systems.map((s) => s.id);
      expect(ids).toContain('sol');
      expect(ids).toContain('gaia-inside');
      expect(ids).not.toContain('gaia-outside');

      const insideItem = bodies.systems.find((s) => s.id === 'gaia-inside');
      expect(insideItem?.tier).toBe('selected');
    });
  });
});
