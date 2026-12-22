import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SOL_REFERENCE_TARGET } from '../config/referenceTargets';
import { clearDetailsRepositoryCache, seedDetailRecord, seedSummaryNode } from '../data/detailsRepository';
import { useCameraStore } from '../stores/useCameraStore';
import { createSpatialEntityStore } from '../components/canvas/entity/SpatialEntityStore';
import type { CompactSearchEntry } from '../utils/compactDataTypes';
import { getPendingSpatialNavigationTarget, setPendingSpatialNavigationHref } from '../utils/spatialRoute';
import {
  clearPendingNavWhenSettled,
  internGalaxyCoords,
  isStarSystemInspectionTarget,
  navigateToNeighbourhoodTarget,
  readRouterSearchStringParam,
  resolveGalaxyFocusedEntity,
  resolveGalaxyPoseMode,
  scalePcToKpc,
  syncSpatialStoreFocus,
  syncSpatialStoreHover,
} from './galaxyViewModelHelpers';

describe('galaxyViewModelHelpers', () => {
  beforeEach(() => {
    clearDetailsRepositoryCache();
    useCameraStore.getState().reset();
    setPendingSpatialNavigationHref(null);
  });

  afterEach(() => {
    clearDetailsRepositoryCache();
    useCameraStore.getState().reset();
    setPendingSpatialNavigationHref(null);
    vi.restoreAllMocks();
  });

  it('interns coordinate tuples, reads search string params, scales pc to kpc, and resolves pose mode', () => {
    const a: readonly [number, number, number] = [1.5, -2.5, 0.25];
    const b: readonly [number, number, number] = [1.5, -2.5, 0.25];
    expect(internGalaxyCoords(undefined)).toBeUndefined();
    expect(internGalaxyCoords(a)).toBe(a);
    expect(internGalaxyCoords(b)).toBe(a);

    expect(readRouterSearchStringParam(null, 'pose')).toBeUndefined();
    expect(readRouterSearchStringParam({ pose: '' }, 'pose')).toBeUndefined();
    expect(readRouterSearchStringParam({ pose: 'solar-quadrant' }, 'pose')).toBe('solar-quadrant');

    expect(scalePcToKpc([1000, -500, 250])).toEqual([1, -0.5, 0.25]);

    expect(resolveGalaxyPoseMode(true, '?pose=solar-quadrant', {})).toBe('solar-quadrant');
    expect(resolveGalaxyPoseMode(true, '', {})).toBe('landing');
    expect(resolveGalaxyPoseMode(false, '', { pose: 'solar-quadrant' })).toBe('solar-quadrant');
  });

  it('clears pending navigation href synchronously on microtask or when promise settles', async () => {
    setPendingSpatialNavigationHref('/neighbourhood');
    clearPendingNavWhenSettled(undefined);
    expect(getPendingSpatialNavigationTarget()).not.toBeNull();
    await Promise.resolve();
    expect(getPendingSpatialNavigationTarget()).toBeNull();

    setPendingSpatialNavigationHref('/neighbourhood?center=sol');
    let resolveNav!: () => void;
    const navPromise = new Promise<void>((resolve) => {
      resolveNav = resolve;
    });
    clearPendingNavWhenSettled(navPromise);
    expect(getPendingSpatialNavigationTarget()).not.toBeNull();
    resolveNav();
    await navPromise;
    await Promise.resolve();
    expect(getPendingSpatialNavigationTarget()).toBeNull();
  });

  it('preserves clamped anchor position, truePosition, and isAnchorClamped across classification hydration in syncSpatialStoreFocus', () => {
    const outerStore = createSpatialEntityStore();
    outerStore.getState().registerEntity({
      id: 'cloud-clamped',
      name: 'Cloud Clamped',
      classification: 'nebula',
      position: [0.68, 0, 0],
      data: {
        isAnchorClamped: true,
        truePosition: [1.4, 0, 0],
      },
    });

    syncSpatialStoreFocus(
      outerStore,
      {
        id: 'cloud-clamped',
        name: 'Cloud Clamped',
        classification: 'ism',
        position: [1.4, 0, 0],
        data: { radiusPc: 800 },
      },
      'cloud-clamped',
    );

    const updated = outerStore.getState().entities['cloud-clamped'];
    expect(updated?.classification).toBe('ism');
    expect(updated?.position).toEqual([0.68, 0, 0]);
    expect(updated?.data?.truePosition).toEqual([1.4, 0, 0]);
    expect(updated?.data?.isAnchorClamped).toBe(true);
    expect(updated?.data?.radiusPc).toBe(800);
    expect(outerStore.getState().focusedId).toBe('cloud-clamped');

    syncSpatialStoreHover(outerStore, 'cloud-clamped');
    expect(outerStore.getState().hoveredId).toBe('cloud-clamped');
  });

  it('resolves focused entities across structure details, candidates, system details, summaries, corpus, and stores', () => {
    const outerStore = createSpatialEntityStore();
    const sceneStore = createSpatialEntityStore();
    sceneStore.getState().registerEntity({
      id: 'scene-only',
      name: 'Scene Only',
      classification: 'barycentre',
      position: [2, 1, 0],
    });

    seedDetailRecord('struct-alpha', {
      kind: 'structure',
      record: {
        id: 'struct-alpha',
        name: 'Struct Alpha',
        type: 'EmissionNebula',
        x: 2000,
        y: -1000,
        z: 500,
        dist: 2291,
        radiusPc: 120,
        designations: ['Struct Alpha'],
        description: 'Emission region',
        reticleType: 'nebula',
      },
    });
    seedDetailRecord('sys-beta', {
      kind: 'system',
      record: {
        id: 'sys-beta',
        name: 'Sys Beta',
        x: 50,
        y: 100,
        z: -25,
        dist: 114,
        sectorId: 'sector_+000_+000_+000',
        stars: [
          {
            id: 'sys-beta-a',
            name: 'Sys Beta A',
            componentDesignation: 'A',
            spectralType: 'K2V',
            mag: 5.0,
            absmag: 5.5,
            reticleType: 'star',
          },
        ],
        planets: [],
      },
    });
    seedSummaryNode('sum-gamma', {
      id: 'sum-gamma',
      name: 'Sum Gamma',
      x: 300,
      y: 0,
      z: 0,
      dist: 300,
      mag: 4.5,
      absmag: 3.1,
      starCount: 2,
      planetCount: 0,
      hasHabitableCandidate: false,
      sectorId: 'sector_+000_+000_+000',
      classification: 'star',
    });

    const corpus: CompactSearchEntry[] = [
      { i: 'corpus-delta', n: 'Corpus Delta', p: [400, 200, -100], m: [4, 'G2V', 1, 1] },
    ];

    expect(
      resolveGalaxyFocusedEntity({
        lookupSlug: 'struct-alpha',
        activeSceneStore: sceneStore,
        outerStore,
        rankedItems: [],
        activeCorpus: corpus,
      })?.position,
    ).toEqual([2, -1, 0.5]);

    expect(
      resolveGalaxyFocusedEntity({
        lookupSlug: 'cand-eps',
        activeSceneStore: sceneStore,
        outerStore,
        rankedItems: [
          {
            item: {
              id: 'cand-eps',
              name: 'Candidate Epsilon',
              sourceKind: 'structure',
              position: [3, 4, 0],
              characteristicRadius: 0,
              aabb: [3, 4, 0, 3, 4, 0],
              geometry: { kind: 'point' },
              classification: 'ism',
              isLandmark: true,
              confidenceCode: 255,
            },
            distanceSq: 25,
            centerDistanceSq: 25,
            distanceToFocus: 5,
            anchorPosition: [3, 4, 0],
            isAnchorClamped: false,
            score: 1,
          },
        ],
        activeCorpus: corpus,
      })?.classification,
    ).toBe('ism');

    expect(
      resolveGalaxyFocusedEntity({
        lookupSlug: 'sys-beta',
        activeSceneStore: sceneStore,
        outerStore,
        rankedItems: [],
        activeCorpus: corpus,
      })?.spectralType,
    ).toBe('K2V');

    expect(
      resolveGalaxyFocusedEntity({
        lookupSlug: 'sum-gamma',
        activeSceneStore: sceneStore,
        outerStore,
        rankedItems: [],
        activeCorpus: corpus,
      })?.multiplicity,
    ).toBe(2);

    expect(
      resolveGalaxyFocusedEntity({
        lookupSlug: 'corpus-delta',
        activeSceneStore: sceneStore,
        outerStore,
        rankedItems: [],
        activeCorpus: corpus,
      })?.position,
    ).toEqual([0.4, 0.2, -0.1]);

    expect(
      resolveGalaxyFocusedEntity({
        lookupSlug: 'scene-only',
        activeSceneStore: sceneStore,
        outerStore,
        rankedItems: [],
        activeCorpus: corpus,
      })?.id,
    ).toBe('scene-only');
  });

  it('classifies star-system inspection targets and navigates cleanly to /neighbourhood', () => {
    expect(isStarSystemInspectionTarget(SOL_REFERENCE_TARGET.id, SOL_REFERENCE_TARGET.id, null, [])).toBe(true);
    expect(isStarSystemInspectionTarget('co-miville-12', 'co-miville-12', null, [])).toBe(false);
    expect(
      isStarSystemInspectionTarget('star-x', 'star-x', null, [{ i: 'star-x', n: 'Star X', k: 0 }]),
    ).toBe(true);

    const navigate = vi.fn();
    useCameraStore.getState().setSavedNeighbourhoodCamera({
      position: [0, -10, 5],
      target: [0, 0, 0],
      up: [0, 0, 1],
      zoom: 1,
      focalDistance: 11,
      centerKey: '0,0,0',
    });
    navigateToNeighbourhoodTarget({ navigate } as never, 'tau-star');
    expect(useCameraStore.getState().savedNeighbourhoodCamera).toBeNull();
    expect(navigate).toHaveBeenCalledWith({
      to: '/neighbourhood',
      search: { center: 'tau-star', focus: 'tau-star' },
    });
  });
});
