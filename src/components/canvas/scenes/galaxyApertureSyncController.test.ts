import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GalaxySpatialHashGrid, type GalaxySpatialIndexItem } from '../../../services/galaxy/galaxySpatialHash';
import { useGalaxyApertureStore } from '../../../stores/useGalaxyApertureStore';
import { useUIStore } from '../../../stores/useUIStore';
import type { SpatialEntityDefinition } from '../../../types/spatial';
import { GalaxyHullKindCode } from '../../../utils/galaxyTileCodec';
import { createSpatialEntityStore } from '../entity';
import { GalaxyApertureSyncController } from './galaxyApertureSyncController';

function makeIndexItem(
  entityId: string,
  centerKpc: readonly [number, number, number],
  characteristicRadiusKpc: number,
  options: {
    readonly name?: string;
    readonly kindCode?: number;
    readonly confidenceCode?: number;
    readonly isLandmark?: boolean;
  } = {},
): GalaxySpatialIndexItem {
  return {
    entityId,
    name: options.name ?? `Structure ${entityId}`,
    kindCode: options.kindCode ?? GalaxyHullKindCode.MolecularCloud,
    confidenceCode: options.confidenceCode ?? 1,
    centerKpc,
    characteristicRadiusKpc,
    aabbKpc: [
      centerKpc[0] - characteristicRadiusKpc,
      centerKpc[1] - characteristicRadiusKpc,
      centerKpc[2] - characteristicRadiusKpc,
      centerKpc[0] + characteristicRadiusKpc,
      centerKpc[1] + characteristicRadiusKpc,
      centerKpc[2] + characteristicRadiusKpc,
    ],
    isLandmark: options.isLandmark ?? false,
  };
}

describe('GalaxyApertureSyncController', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    useGalaxyApertureStore.getState().resetGalaxyApertureStore();
  });

  afterEach(() => {
    vi.useRealTimers();
    useGalaxyApertureStore.getState().resetGalaxyApertureStore();
    useUIStore.getState().resetUI();
  });

  it('commits ranked aperture items, updates SpatialEntityStore and useGalaxyApertureStore, and notifies callbacks', async () => {
    const landmark: SpatialEntityDefinition = {
      id: 'sagittarius-a',
      name: 'Sagittarius A*',
      position: [0, 0, 0],
      classification: 'black-hole',
      data: { reticleType: 'black-hole' },
    };
    const items = [
      makeIndexItem('sagittarius-a', [0, 0, 0], 1.5, {
        name: 'Sgr A* Core',
        kindCode: GalaxyHullKindCode.StellarCluster,
        isLandmark: true,
      }),
      makeIndexItem('cloud-alpha', [1, 0, 0], 0.5, {
        kindCode: GalaxyHullKindCode.MolecularCloud,
      }),
    ];
    const grid = new GalaxySpatialHashGrid(items, 5);
    const landmarkById = new Map<string, SpatialEntityDefinition>([['sagittarius-a', landmark]]);
    const storeApi = createSpatialEntityStore();
    const committed: SpatialEntityDefinition[][] = [];
    const onInvalidate = vi.fn();

    const controller = new GalaxyApertureSyncController(grid, landmarkById, storeApi);
    controller.syncRefs(storeApi, (entities) => {
      committed.push(entities);
    }, onInvalidate);

    controller.tickAperture([0, 0, 0], 3, 1440, null, new Set(), null);

    expect(committed).toHaveLength(0);
    expect(useGalaxyApertureStore.getState().activeOrderedIds).toEqual([]);
    await Promise.resolve();

    expect(committed).toHaveLength(1);
    expect(committed[0]?.map((e) => e.id)).toEqual(['sagittarius-a', 'cloud-alpha']);
    expect(committed[0]?.[0]?.classification).toBe('black-hole');
    expect(committed[0]?.[1]?.classification).toBe('nebula');

    const entityState = storeApi.getState();
    expect(entityState.apertureIds).toEqual(new Set(['sagittarius-a', 'cloud-alpha']));
    expect(entityState.apertureCenter).toEqual([0, 0, 0]);
    expect(entityState.apertureRadius).toBe(3);

    const apertureState = useGalaxyApertureStore.getState();
    expect(apertureState.activeOrderedIds).toEqual(['sagittarius-a', 'cloud-alpha']);
    expect(apertureState.rankedCandidates[0]?.classification).toBe('black-hole');
    expect(onInvalidate).toHaveBeenCalledTimes(1);

    controller.dispose();
  });

  it('pins focused, selected, and hovered entities outside the aperture without duplicating in-aperture items', async () => {
    const farLandmark: SpatialEntityDefinition = {
      id: 'far-landmark',
      name: 'Far Landmark',
      position: [50, 0, 0],
      classification: 'barycentre',
    };
    const items = [
      makeIndexItem('near-cloud', [0, 0, 0], 1, { kindCode: GalaxyHullKindCode.HiiRegion }),
      makeIndexItem('selected-far', [40, 0, 0], 1, { kindCode: GalaxyHullKindCode.CavityBubble }),
      makeIndexItem('hovered-far', [60, 0, 0], 1, { kindCode: GalaxyHullKindCode.SupernovaRemnant }),
    ];
    const grid = new GalaxySpatialHashGrid(items, 10);
    const landmarkById = new Map<string, SpatialEntityDefinition>([['far-landmark', farLandmark]]);
    const storeApi = createSpatialEntityStore({
      focusedId: 'far-landmark',
      selectedIds: ['selected-far', 'near-cloud'],
    });
    const committed: SpatialEntityDefinition[][] = [];

    const controller = new GalaxyApertureSyncController(grid, landmarkById, storeApi);
    controller.syncRefs(storeApi, (entities) => {
      committed.push(entities);
    }, undefined);

    controller.tickAperture([0, 0, 0], 5, 1440, 'far-landmark', new Set(['selected-far', 'near-cloud']), null);
    await Promise.resolve();
    expect(committed[0]?.map((e) => e.id)).toEqual(['near-cloud', 'far-landmark', 'selected-far']);

    controller.onHoveredIdChanged('hovered-far');
    expect(committed).toHaveLength(2);
    expect(committed[1]?.map((e) => e.id)).toEqual(['near-cloud', 'far-landmark', 'selected-far', 'hovered-far']);

    controller.onHoveredIdChanged('hovered-far');
    expect(committed).toHaveLength(2);

    controller.dispose();
  });

  it('stops ticking and rebuilding after dispose', () => {
    const items = [makeIndexItem('cloud-1', [0, 0, 0], 1)];
    const grid = new GalaxySpatialHashGrid(items, 5);
    const storeApi = createSpatialEntityStore();
    const onCommitted = vi.fn();

    const controller = new GalaxyApertureSyncController(grid, new Map(), storeApi);
    controller.syncRefs(storeApi, onCommitted, undefined);
    controller.dispose();

    controller.tickAperture([0, 0, 0], 5, 1440, null, new Set(), null);
    controller.onHoveredIdChanged('cloud-1');
    controller.rebuildActiveEntities('cloud-1');

    expect(onCommitted).not.toHaveBeenCalled();
  });

  it('clamps active and intersecting pinned anchors inside the aperture while preserving true centerKpc on rankedCandidates and non-intersecting pinned items', async () => {
    const items = [
      makeIndexItem('partial-cloud', [1.4, 0, 0], 0.8, { kindCode: GalaxyHullKindCode.MolecularCloud }),
      makeIndexItem('outside-pinned', [5.0, 0, 0], 0.4, { kindCode: GalaxyHullKindCode.HiiRegion }),
    ];
    const grid = new GalaxySpatialHashGrid(items, 5);
    const storeApi = createSpatialEntityStore({ focusedId: 'outside-pinned' });
    const committed: SpatialEntityDefinition[][] = [];

    const controller = new GalaxyApertureSyncController(grid, new Map(), storeApi);
    controller.syncRefs(storeApi, (entities) => {
      committed.push(entities);
    }, undefined);

    controller.tickAperture([0, 0, 0], 1.0, 1440, 'outside-pinned', new Set(), null);
    await Promise.resolve();

    expect(committed).toHaveLength(1);
    const partialEntity = committed[0]?.find((e) => e.id === 'partial-cloud');
    expect(Array.isArray(partialEntity?.position) ? partialEntity.position[0] : undefined).toBeCloseTo(0.68, 4);
    expect(partialEntity?.data?.truePosition).toEqual([1.4, 0, 0]);
    expect(partialEntity?.data?.isAnchorClamped).toBe(true);

    const outsideEntity = committed[0]?.find((e) => e.id === 'outside-pinned');
    expect(outsideEntity?.position).toEqual([5.0, 0, 0]);

    const candidate = useGalaxyApertureStore.getState().rankedCandidates.find((c) => c.id === 'partial-cloud');
    expect(candidate?.positionKpc).toEqual([1.4, 0, 0]);

    controller.dispose();
  });

  it('clamps overlapping pinned items even when over cutoff and re-commits throttled updates on >6% anchor drift unless camera is transitioning', async () => {
    const items: GalaxySpatialIndexItem[] = [
      makeIndexItem('partial-pinned', [1.4, 0, 0], 0.8, { isLandmark: true }),
    ];
    for (let i = 0; i < 45; i++) {
      items.push(makeIndexItem(`bulk-${i}`, [0.01 * i, 0, 0], 0.05));
    }
    const grid = new GalaxySpatialHashGrid(items, 5);
    const storeApi = createSpatialEntityStore({ focusedId: 'partial-pinned' });
    const committed: SpatialEntityDefinition[][] = [];

    const controller = new GalaxyApertureSyncController(grid, new Map(), storeApi);
    controller.syncRefs(storeApi, (entities) => {
      committed.push(entities);
    }, undefined);

    controller.tickAperture([0, 0, 0], 1.0, 390, 'partial-pinned', new Set(), null);
    await Promise.resolve();
    expect(committed).toHaveLength(1);
    const initialPinned = committed[0]?.find((e) => e.id === 'partial-pinned');
    expect(Array.isArray(initialPinned?.position) ? initialPinned.position[0] : undefined).toBeCloseTo(0.68, 4);

    vi.advanceTimersByTime(100);
    useUIStore.getState().setCameraTransitioning(true);
    controller.tickAperture([0.2, 0, 0], 1.0, 390, 'partial-pinned', new Set(), null);
    await Promise.resolve();
    expect(committed).toHaveLength(1);

    useUIStore.getState().setCameraTransitioning(false);
    vi.advanceTimersByTime(100);
    controller.tickAperture([0.2, 0, 0], 1.0, 390, 'partial-pinned', new Set(), null);
    await Promise.resolve();
    expect(committed).toHaveLength(2);
    const driftedPinned = committed[1]?.find((e) => e.id === 'partial-pinned');
    expect(Array.isArray(driftedPinned?.position) ? driftedPinned.position[0] : undefined).toBeCloseTo(0.88, 4);

    controller.dispose();
  });

  it('defers rebuildActiveEntities during tickAperture via queueMicrotask and cancels pending microtasks on dispose', async () => {
    const items = [
      makeIndexItem('cloud-a', [0, 0, 0], 0.5),
      makeIndexItem('pinned-b', [20, 0, 0], 0.5),
    ];
    const grid = new GalaxySpatialHashGrid(items, 5);
    const storeApi = createSpatialEntityStore();
    const committed: SpatialEntityDefinition[][] = [];

    const controller = new GalaxyApertureSyncController(grid, new Map(), storeApi);
    controller.syncRefs(storeApi, (entities) => {
      committed.push(entities);
    }, undefined);

    controller.tickAperture([0, 0, 0], 2, 1440, null, new Set(), null);
    expect(committed).toHaveLength(0);
    await Promise.resolve();
    expect(committed).toHaveLength(1);

    storeApi.getState().setFocused('pinned-b');
    controller.tickAperture([0, 0, 0], 2, 1440, 'pinned-b', new Set(), null);
    expect(committed).toHaveLength(1);
    await Promise.resolve();
    expect(committed).toHaveLength(2);
    expect(committed[1]?.map((e) => e.id)).toEqual(['cloud-a', 'pinned-b']);

    vi.advanceTimersByTime(100);
    controller.tickAperture([5, 0, 0], 2, 1440, 'pinned-b', new Set(), null);
    controller.dispose();
    await Promise.resolve();
    expect(committed).toHaveLength(2);
  });
});
