import { afterEach, describe, expect, it, vi } from 'vitest';
import ReactThreeTest from '@react-three/test-renderer';
import { extractNeighbourhoodBodies } from '../../../services/details/neighbourhoodBodiesExtractor';
import { extractUrlSceneCameraState } from '../../../services/details/detailsCamera';
import { mergeActiveStarsIntoCorpus } from '../../../services/details/activeStarsCorpus';
import { resolveGalacticInstrumentAperture } from '../../../services/details/galacticAperture';
import * as deviceTierService from '../../../services/deviceTierService';
import { useActiveStarsStore } from '../../../stores/useActiveStarsStore';
import type { SystemSummaryNode } from '../../../types/astro';
import type { CompactSearchEntry } from '../../../utils/compactDataTypes';
import { ApertureEvaluator } from './ApertureEvaluator';
import { SpatialEntityProvider } from './SpatialEntityProvider';
import { createSpatialEntityStore } from './SpatialEntityStore';
import { SpatialViewport } from '../viewport/SpatialViewport';
import { SpatialFrameProvider, GALACTIC_FRAME } from '../instrument';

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
  afterEach(() => {
    useActiveStarsStore.getState().clear();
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

  it('keeps overlapping ism entities active via sphere-sphere intersection even when active stars exceed cutoff', async () => {
    const store = createSpatialEntityStore();
    const renderer = await ReactThreeTest.create(
      <SpatialFrameProvider frame={GALACTIC_FRAME}>
        <SpatialEntityProvider store={store}>
          <ApertureEvaluator />
        </SpatialEntityProvider>
      </SpatialFrameProvider>,
    );

    await renderer.advanceFrames(1, 0.016);
    const radius = store.getState().apertureRadius ?? 0;
    const center = store.getState().apertureCenter ?? [0, 0, 0];
    expect(radius).toBeGreaterThan(0);

    // Exceeds desktop/tablet/mobile cutoffs (96/60/40)
    useActiveStarsStore.getState().setSummaries(
      Array.from({ length: 120 }, (_, i) => makeStar(`dense-star-${i}`, i * 0.05)),
    );

    store.getState().registerEntities([
      {
        id: 'stellar-blocked',
        name: 'Stellar Blocked',
        position: [center[0], center[1], center[2]],
        classification: 'star',
      },
      {
        id: 'ism-overlapping',
        name: 'ISM Overlapping',
        // Centre is outside aperture radius alone, but volumetricRadius overlaps the aperture sphere
        position: [center[0] + radius + 4, center[1], center[2]],
        classification: 'ism',
        volumetricRadius: 5,
      },
      {
        id: 'ism-boundary',
        name: 'ISM Boundary',
        position: [center[0] + radius + 5, center[1], center[2]],
        classification: 'ism',
        volumetricRadius: 5,
      },
      {
        id: 'ism-outside',
        name: 'ISM Outside',
        position: [center[0] + radius + 5.1, center[1], center[2]],
        classification: 'ism',
        volumetricRadius: 5,
      },
      {
        id: 'ism-point-only-outside',
        name: 'ISM Point Only Outside',
        position: [center[0] + radius + 0.5, center[1], center[2]],
        classification: 'ism',
      },
    ]);

    await renderer.advanceFrames(1, 0.016);
    const activeIds = store.getState().apertureIds;
    expect(activeIds.has('stellar-blocked')).toBe(false);
    expect(activeIds.has('ism-overlapping')).toBe(true);
    expect(activeIds.has('ism-boundary')).toBe(true);
    expect(activeIds.has('ism-outside')).toBe(false);
    expect(activeIds.has('ism-point-only-outside')).toBe(false);

    await renderer.unmount();
  });

  it('clears only stellar entities when registered stellar count exceeds activeCutoff while keeping overlapping ism entities', async () => {
    const store = createSpatialEntityStore();
    const renderer = await ReactThreeTest.create(
      <SpatialFrameProvider frame={GALACTIC_FRAME}>
        <SpatialEntityProvider store={store}>
          <ApertureEvaluator />
        </SpatialEntityProvider>
      </SpatialFrameProvider>,
    );

    await renderer.advanceFrames(1, 0.016);
    const radius = store.getState().apertureRadius ?? 0;
    const center = store.getState().apertureCenter ?? [0, 0, 0];

    const bulkStars = Array.from({ length: 100 }, (_, i) => ({
      id: `bulk-star-${i}`,
      name: `Bulk Star ${i}`,
      position: [center[0], center[1], center[2]] as [number, number, number],
      classification: 'star' as const,
    }));

    store.getState().registerEntities([
      ...bulkStars,
      {
        id: 'ism-cavity',
        name: 'ISM Cavity',
        position: [center[0] + radius + 2, center[1], center[2]],
        classification: 'ism',
        volumetricRadius: 5,
      },
    ]);

    await renderer.advanceFrames(1, 0.016);
    const activeIds = store.getState().apertureIds;
    expect(activeIds.has('bulk-star-0')).toBe(false);
    expect(activeIds.has('ism-cavity')).toBe(true);
    expect(activeIds.size).toBe(1);

    await renderer.unmount();
  });

  it('returns empty apertureIds when apertureRadius is zero for both stellar and ism entities', async () => {
    const store = createSpatialEntityStore({
      apertureIds: new Set(['origin-star', 'origin-ism']),
    });
    store.getState().registerEntities([
      {
        id: 'origin-star',
        name: 'Origin Star',
        position: [0, 0, 0],
        classification: 'star',
      },
      {
        id: 'origin-ism',
        name: 'Origin ISM',
        position: [0, 0, 0],
        classification: 'ism',
        volumetricRadius: 10,
      },
    ]);

    const zeroRadiusFrame = {
      ...GALACTIC_FRAME,
      radius: 0,
      minApertureClampDistance: 0,
    };

    const renderer = await ReactThreeTest.create(
      <SpatialFrameProvider frame={zeroRadiusFrame}>
        <SpatialEntityProvider store={store}>
          <ApertureEvaluator />
        </SpatialEntityProvider>
      </SpatialFrameProvider>,
    );

    await renderer.advanceFrames(1, 0.016);
    expect(store.getState().apertureIds.size).toBe(0);

    await renderer.unmount();
  });

  it('calls getApertureActiveCutoffForViewportWidth with no argument matching window.innerWidth', async () => {
    const cutoffSpy = vi.spyOn(deviceTierService, 'getApertureActiveCutoffForViewportWidth');
    const store = createSpatialEntityStore();
    const renderer = await ReactThreeTest.create(
      <SpatialFrameProvider frame={GALACTIC_FRAME}>
        <SpatialEntityProvider store={store}>
          <ApertureEvaluator />
        </SpatialEntityProvider>
      </SpatialFrameProvider>,
    );

    await renderer.advanceFrames(1, 0.016);
    expect(cutoffSpy).toHaveBeenCalledWith();
    cutoffSpy.mockRestore();

    await renderer.unmount();
  });

  it('preserves overlapping ism entities on SpatialViewport mount and layout effect even when active stars exceed cutoff', async () => {
    useActiveStarsStore.getState().setSummaries(
      Array.from({ length: 120 }, (_, i) => makeStar(`dense-star-${i}`, i * 0.05)),
    );

    const outerStore = createSpatialEntityStore();
    const renderer = await ReactThreeTest.create(
      <SpatialViewport
        frame={GALACTIC_FRAME}
        outerStore={outerStore}
        entities={[
          {
            id: 'dense-blocked-star',
            name: 'Dense Blocked Star',
            position: [0, 0, 0],
            classification: 'star',
          },
          {
            id: 'ism-mount-cloud',
            name: 'ISM Mount Cloud',
            position: [GALACTIC_FRAME.radius + 4, 0, 0],
            classification: 'ism',
            volumetricRadius: 5,
          },
        ]}
      />,
    );

    // Must be populated synchronously on mount / layout effect before any useFrame runs.
    expect(renderer.scene.findAll((node) => node.props.name === 'reticle-ism-mount-cloud')).toHaveLength(1);
    expect(renderer.scene.findAll((node) => node.props.name === 'reticle-dense-blocked-star')).toHaveLength(0);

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
