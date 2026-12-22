import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ApertureCandidate } from '../../../services/aperture/apertureTypes';
import { useApertureStore } from '../../../stores/useApertureStore';
import { createSpatialEntityStore } from '../entity/SpatialEntityStore';
import { ApertureEngineController } from './ApertureEngineController';

function makePoint(id: string, pos: readonly [number, number, number]): ApertureCandidate {
  return {
    id,
    name: id,
    sourceKind: 'star',
    position: pos,
    characteristicRadius: 0,
    aabb: [pos[0], pos[1], pos[2], pos[0], pos[1], pos[2]],
    geometry: { kind: 'point' },
    isLandmark: false,
    confidenceCode: 255,
  };
}

describe('ApertureEngineController', () => {
  beforeEach(() => {
    useApertureStore.getState().resetApertureStore();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('seeds initial aperture synchronously into storeApi, outerStore, and useApertureStore', () => {
    const storeApi = createSpatialEntityStore();
    const outerStore = createSpatialEntityStore();
    const committed: string[][] = [];
    const controller = new ApertureEngineController({
      scope: 'galactic',
      source: [makePoint('sol', [0, 0, 0]), makePoint('far', [50, 0, 0])],
      storeApi,
      outerStore,
      onCommittedActiveEntities: (entities) => {
        committed.push(entities.map((e) => e.id));
      },
    });

    controller.seedInitial([0, 0, 0], 10, 1440);

    expect(Array.from(storeApi.getState().apertureIds)).toEqual(['sol']);
    expect(Array.from(outerStore.getState().apertureIds)).toEqual(['sol']);
    expect(useApertureStore.getState().scope).toBe('galactic');
    expect(useApertureStore.getState().focusPoint).toEqual([0, 0, 0]);
    expect(useApertureStore.getState().apertureRadius).toBe(10);
    expect(useApertureStore.getState().activeOrderedIds).toEqual(['sol']);
    expect(committed).toEqual([['sol']]);
    controller.dispose();
  });

  it('defers in-frame ticks to a microtask and gates unhydrated sources to empty sets', async () => {
    let nowMs = 0;
    const storeApi = createSpatialEntityStore();
    const onInvalidate = vi.fn();
    const controller = new ApertureEngineController({
      scope: 'galactic',
      source: [makePoint('sol', [0, 0, 0])],
      storeApi,
      isHydrated: false,
      onInvalidate,
      throttleMs: 100,
      now: () => nowMs,
    });

    controller.tickFrame([0, 0, 0], 10, 390, null, new Set(), null);
    expect(storeApi.getState().apertureIds.size).toBe(0);
    await Promise.resolve();
    expect(useApertureStore.getState().isHydrated).toBe(false);
    expect(useApertureStore.getState().effectiveCutoff).toBe(40);
    expect(storeApi.getState().apertureIds.size).toBe(0);

    nowMs = 150;
    controller.updateSource([makePoint('sol', [0, 0, 0])], 2, true);
    controller.tickFrame([0, 0, 0], 10, 390, null, new Set(), null);
    expect(storeApi.getState().apertureIds.size).toBe(0);
    await Promise.resolve();
    expect(Array.from(storeApi.getState().apertureIds)).toEqual(['sol']);
    expect(useApertureStore.getState().revision).toBe(2);
    expect(onInvalidate).toHaveBeenCalled();
    controller.dispose();
  });

  it('includes pinned entities in sceneSpatialEntities when over cutoff and resyncs divergent store apertureIds', async () => {
    const storeApi = createSpatialEntityStore();
    let latestSceneIds: string[] = [];
    const points = Array.from({ length: 42 }, (_, i) => makePoint(`s-${i}`, [i * 0.1, 0, 0]));
    const controller = new ApertureEngineController({
      scope: 'galactic',
      source: points,
      storeApi,
      onCommittedActiveEntities: (entities) => {
        latestSceneIds = entities.map((e) => e.id);
      },
    });
    storeApi.getState().setFocused('s-10');
    controller.seedInitial([0, 0, 0], 10, 390);
    expect(storeApi.getState().apertureIds.size).toBe(0);
    expect(useApertureStore.getState().activeSpatialEntities).toHaveLength(0);
    expect(useApertureStore.getState().pinnedSpatialEntities.map((e) => e.id)).toEqual(['s-10']);
    expect(latestSceneIds).toEqual(['s-10']);

    const singleStore = createSpatialEntityStore();
    const resyncController = new ApertureEngineController({
      scope: 'galaxy',
      source: [makePoint('sol', [0, 0, 0])],
      storeApi: singleStore,
    });
    resyncController.seedInitial([0, 0, 0], 10, 1440);
    singleStore.getState().setApertureIds(new Set());
    expect(resyncController.matchesCommittedApertureIds(singleStore.getState().apertureIds)).toBe(false);
    resyncController.resyncIfOutOfSync();
    await Promise.resolve();
    expect(Array.from(singleStore.getState().apertureIds)).toEqual(['sol']);

    controller.dispose();
    resyncController.dispose();
  });

  it('commits effectiveCutoff changes even when orderedIds are unchanged and cancels stale trailing timers on updateSource', async () => {
    vi.useFakeTimers();
    let nowMs = 0;
    const storeApi = createSpatialEntityStore();
    const controller = new ApertureEngineController({
      scope: 'galactic',
      source: [makePoint('sol', [0, 0, 0])],
      storeApi,
      throttleMs: 100,
      now: () => nowMs,
    });

    controller.seedInitial([0, 0, 0], 10, 1440);
    expect(useApertureStore.getState().effectiveCutoff).toBe(96);

    nowMs = 150;
    controller.tickFrame([0, 0, 0], 10, 390, null, new Set(), null);
    await Promise.resolve();
    expect(useApertureStore.getState().effectiveCutoff).toBe(40);
    expect(useApertureStore.getState().viewportWidthPx).toBe(390);

    // Queue a trailing commit from old source, then replace source before timer fires
    nowMs = 180;
    controller.tickFrame([0, 0, 0], 10, 768, null, new Set(), null);
    controller.updateSource([makePoint('alpha', [0, 0, 0])], 2, true);
    vi.advanceTimersByTime(150);
    await Promise.resolve();
    expect(useApertureStore.getState().activeOrderedIds).toEqual(['sol']);

    controller.dispose();
  });
});
