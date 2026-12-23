import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { StrictMode } from 'react';
import ReactThreeTest from '@react-three/test-renderer';
import { GALAXY_CONFIDENCE_CONFIRMED } from '../../../config/galacticConstants';
import { buildNeighbourhoodApertureSource } from '../../../services/aperture/suppliers/neighbourhoodApertureSupplier';
import { getApertureActiveCutoff } from '../../../services/deviceTierService';
import { mergeActiveStarsIntoCorpus } from '../../../services/details/activeStarsCorpus';
import { extractNeighbourhoodBodies } from '../../../services/details/neighbourhoodBodiesExtractor';
import { useApertureStore } from '../../../stores/useApertureStore';
import type { SystemSummaryNode } from '../../../types/astro';
import type { CompactSearchEntry } from '../../../utils/compactDataTypes';
import { GalaxyHullKindCode } from '../../../utils/galaxyTileCodec';
import { GALACTIC_FRAME, MACRO_GALAXY_FRAME } from '../instrument';
import { ApertureEvaluator } from './ApertureEvaluator';
import { CelestialEntity } from './CelestialEntity';
import { SpatialEntityProvider } from './SpatialEntityProvider';
import { createSpatialEntityStore } from './SpatialEntityStore';

const makeStar = (id: string, x: number, overrides: Partial<SystemSummaryNode> = {}): SystemSummaryNode => ({
  id, name: id.toUpperCase(), x, y: 0, z: 0, dist: Math.abs(x), mag: 5, absmag: 4,
  spect: 'K2V', starCount: 1, planetCount: 0, hasHabitableCandidate: false,
  sectorId: 'sector_+000_+000_+000',
  ...overrides,
});

const CORPUS: readonly CompactSearchEntry[] = [
  { i: 'sol', n: 'Sol', p: [0, 0, 0], m: [-26.74, 'G2V', 8, 1], c: 'stars' },
];

describe('ApertureEvaluator & Unified Aperture Engine', () => {
  beforeEach(() => {
    useApertureStore.getState().resetApertureStore();
  });

  afterEach(() => {
    useApertureStore.getState().resetApertureStore();
  });

  it('evaluates fallback body entities when candidateSource is omitted without extra writes', async () => {
    const store = createSpatialEntityStore();
    store.getState().registerEntity({
      id: 'local-star',
      name: 'Local Star',
      position: [0, 0, 0],
      classification: 'star',
    });

    const renderer = await ReactThreeTest.create(
      <SpatialFrameProviderWrapper store={store} frame={GALACTIC_FRAME}>
        <ApertureEvaluator />
      </SpatialFrameProviderWrapper>,
    );

    await renderer.advanceFrames(1, 0.016);
    expect(store.getState().apertureIds.has('local-star')).toBe(true);

    const setApertureIdsSpy = vi.spyOn(store.getState(), 'setApertureIds');
    await renderer.advanceFrames(4, 0.016);
    expect(setApertureIdsSpy).not.toHaveBeenCalled();
    setApertureIdsSpy.mockRestore();

    await renderer.unmount();
  });

  it('clears apertureIds completely when combined stars + ISM exceeds desktop cutoff', async () => {
    const cutoff = getApertureActiveCutoff(1280);
    const source = buildNeighbourhoodApertureSource({
      streamedSummaries: Array.from({ length: cutoff - 1 }, (_, i) =>
        makeStar(`dense-star-${i}`, (i + 1) * 0.01),
      ),
      ismItems: Array.from({ length: 3 }, (_, i) => ({
        entityId: `ism-region-${i}`,
        name: `ISM ${i}`,
        kindCode: GalaxyHullKindCode.MolecularCloud,
        confidenceCode: GALAXY_CONFIDENCE_CONFIRMED,
        reticleType: 'nebula',
        center: [2 + i, 0, 0],
        characteristicRadius: 1,
        aabb: [1 + i, -1, -1, 3 + i, 1, 1],
        isLandmark: false,
      })),
    });

    const store = createSpatialEntityStore();
    const renderer = await ReactThreeTest.create(
      <SpatialFrameProviderWrapper store={store} frame={GALACTIC_FRAME}>
        <ApertureEvaluator candidateSource={source} isHydrated={true} />
      </SpatialFrameProviderWrapper>,
      { width: 1280, height: 800 },
    );

    await renderer.advanceFrames(1, 0.016);
    expect(store.getState().apertureIds.size).toBe(0);
    expect(useApertureStore.getState().rankedItems).toEqual([]);
    await renderer.unmount();
  });

  it('activates all stars and in-aperture ISM when combined count <= cutoff and excludes out-of-aperture ISM', async () => {
    const cutoff = getApertureActiveCutoff(1280);
    const starCount = Math.max(1, cutoff - 2);
    const source = buildNeighbourhoodApertureSource({
      streamedSummaries: Array.from({ length: starCount }, (_, i) =>
        makeStar(`near-star-${i}`, (i + 1) * 0.01),
      ),
      ismItems: [
        {
          entityId: 'ism-a', name: 'ISM A', kindCode: GalaxyHullKindCode.CavityBubble,
          confidenceCode: GALAXY_CONFIDENCE_CONFIRMED, reticleType: 'ism', center: [1, 0, 0],
          characteristicRadius: 0.5, aabb: [0.5, -0.5, -0.5, 1.5, 0.5, 0.5], isLandmark: true,
        },
        {
          entityId: 'ism-b', name: 'ISM B', kindCode: GalaxyHullKindCode.LocalIsmCloud,
          confidenceCode: GALAXY_CONFIDENCE_CONFIRMED, reticleType: 'ism', center: [2, 0, 0],
          characteristicRadius: 0.5, aabb: [1.5, -0.5, -0.5, 2.5, 0.5, 0.5], isLandmark: false,
        },
        {
          entityId: 'ism-outside', name: 'ISM Outside', kindCode: GalaxyHullKindCode.MolecularCloud,
          confidenceCode: GALAXY_CONFIDENCE_CONFIRMED, reticleType: 'nebula', center: [100, 0, 0],
          characteristicRadius: 1, aabb: [99, -1, -1, 101, 1, 1], isLandmark: false,
        },
      ],
    });

    const store = createSpatialEntityStore();
    const renderer = await ReactThreeTest.create(
      <SpatialFrameProviderWrapper store={store} frame={GALACTIC_FRAME}>
        <ApertureEvaluator candidateSource={source} isHydrated={true} />
      </SpatialFrameProviderWrapper>,
      { width: 1280, height: 800 },
    );

    await renderer.advanceFrames(1, 0.016);
    const apertureIds = store.getState().apertureIds;
    expect(apertureIds.size).toBe(cutoff);
    expect(apertureIds.has('near-star-0')).toBe(true);
    expect(apertureIds.has('ism-a')).toBe(true);
    expect(apertureIds.has('ism-b')).toBe(true);
    expect(apertureIds.has('ism-outside')).toBe(false);

    const bodies = extractNeighbourhoodBodies({
      corpus: CORPUS,
      rankedItems: useApertureStore.getState().rankedItems,
    });
    expect(bodies.systems.length + (bodies.ismRegions?.length ?? 0)).toBe(cutoff);
    await renderer.unmount();
  });

  it('enforces all-or-nothing mobile cutoff (40) across combined stars + ISM', async () => {
    const cutoff = getApertureActiveCutoff(390);
    expect(cutoff).toBe(40);
    const source = buildNeighbourhoodApertureSource({
      streamedSummaries: Array.from({ length: cutoff - 2 }, (_, i) =>
        makeStar(`mobile-star-${i}`, (i + 1) * 0.01),
      ),
      ismItems: ['ism-1', 'ism-2', 'ism-3'].map((id, i) => ({
        entityId: id, name: id, kindCode: GalaxyHullKindCode.MolecularCloud,
        confidenceCode: GALAXY_CONFIDENCE_CONFIRMED, reticleType: 'nebula', center: [0.5 + i * 0.1, 0, 0],
        characteristicRadius: 0.1, aabb: [0.4 + i * 0.1, -0.1, -0.1, 0.6 + i * 0.1, 0.1, 0.1],
        isLandmark: false,
      })),
    });

    const store = createSpatialEntityStore();
    const renderer = await ReactThreeTest.create(
      <SpatialFrameProviderWrapper store={store} frame={GALACTIC_FRAME}>
        <ApertureEvaluator candidateSource={source} isHydrated={true} />
      </SpatialFrameProviderWrapper>,
      { width: 390, height: 844 },
    );

    await renderer.advanceFrames(1, 0.016);
    expect(store.getState().apertureIds.size).toBe(0);
    await renderer.unmount();
  });

  it('restores apertureIds across React StrictMode remounts via ApertureEvaluator without CelestialEntity writing apertureIds', async () => {
    const store = createSpatialEntityStore();
    const renderer = await ReactThreeTest.create(
      <StrictMode>
        <SpatialFrameProviderWrapper store={store} frame={MACRO_GALAXY_FRAME}>
          <ApertureEvaluator isHydrated={true} />
          <CelestialEntity id="strict-region" name="Strict Region" position={[0.1, 0.1, 0]} classification="nebula" />
        </SpatialFrameProviderWrapper>
      </StrictMode>,
      { width: 1280, height: 800 },
    );

    await Promise.resolve();
    await renderer.advanceFrames(1, 0.016);
    expect(store.getState().apertureIds.has('strict-region')).toBe(true);
    await renderer.unmount();
  });

  it('does not prematurely seed useApertureStore on mount or re-evaluate when fallbackEntities changes alongside candidateSource', async () => {
    const source = buildNeighbourhoodApertureSource({
      streamedSummaries: [makeStar('star-a', 0.2)],
    });
    const store = createSpatialEntityStore();
    const onCommitted = vi.fn();

    const renderer = await ReactThreeTest.create(
      <SpatialFrameProviderWrapper store={store} frame={GALACTIC_FRAME}>
        <ApertureEvaluator
          candidateSource={source}
          isHydrated={true}
          fallbackEntities={[{ id: 'fb-1', name: 'FB 1', position: [0, 0, 0], classification: 'star' }]}
          onCommittedActiveEntities={onCommitted}
        />
      </SpatialFrameProviderWrapper>,
      { width: 1280, height: 800 },
    );

    // Must not seed before Frame 1 evaluates the actual SpatialFrameProvider state
    expect(useApertureStore.getState().rankedItems).toHaveLength(0);
    expect(onCommitted).not.toHaveBeenCalled();

    await renderer.advanceFrames(1, 0.016);
    expect(store.getState().apertureIds.has('star-a')).toBe(true);
    const revisionAfterFrame1 = useApertureStore.getState().revision;
    const commitsAfterFrame1 = onCommitted.mock.calls.length;
    expect(commitsAfterFrame1).toBeGreaterThanOrEqual(1);

    await renderer.update(
      <SpatialFrameProviderWrapper store={store} frame={GALACTIC_FRAME}>
        <ApertureEvaluator
          candidateSource={source}
          isHydrated={true}
          fallbackEntities={[{ id: 'fb-2', name: 'FB 2', position: [1, 0, 0], classification: 'star' }]}
          onCommittedActiveEntities={onCommitted}
        />
      </SpatialFrameProviderWrapper>,
    );
    await renderer.advanceFrames(1, 0.016);
    expect(useApertureStore.getState().revision).toBe(revisionAfterFrame1);
    expect(onCommitted).toHaveBeenCalledTimes(commitsAfterFrame1);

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
      expect(merged[1]).toMatchObject({ i: 'gaia-1', p: [3, 0, 0], m: [5, 'K2V', 2, 1], c: 'stars' });
    });
  });

  it('inverse-scales world-space store entities into data space for fallback evaluation on scaled frames', async () => {
    const store = createSpatialEntityStore();
    store.getState().registerEntity({
      id: 'scaled-landmark',
      name: 'Scaled Landmark',
      position: [0.001, 0, 0],
      classification: 'barycentre',
    });

    const renderer = await ReactThreeTest.create(
      <SpatialFrameProviderWrapper store={store} frame={MACRO_GALAXY_FRAME}>
        <ApertureEvaluator />
      </SpatialFrameProviderWrapper>,
    );

    await renderer.advanceFrames(1, 0.016);
    const matched = useApertureStore.getState().rankedItems.find((entry) => entry.item.id === 'scaled-landmark');
    expect(matched?.item.position[0]).toBeCloseTo(1, 3);
    await renderer.unmount();
  });
});

import { SpatialFrameProvider } from '../instrument';
import type { ReferenceFrame } from '../../../types/spatial';
import type { ReactNode } from 'react';

function SpatialFrameProviderWrapper({
  store,
  frame,
  children,
}: {
  readonly store: ReturnType<typeof createSpatialEntityStore>;
  readonly frame: ReferenceFrame;
  readonly children: ReactNode;
}) {
  return (
    <SpatialFrameProvider frame={frame}>
      <SpatialEntityProvider store={store}>{children}</SpatialEntityProvider>
    </SpatialFrameProvider>
  );
}
