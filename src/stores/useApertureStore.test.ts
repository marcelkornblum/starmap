import { beforeEach, describe, expect, it } from 'vitest';
import type { RankedApertureItem } from '../services/aperture/apertureTypes';
import {
  INITIAL_APERTURE_STORE_STATE,
  useApertureStore,
  type ApertureSnapshotPayload,
} from './useApertureStore';

function makeRankedItem(id: string): RankedApertureItem {
  return {
    item: {
      id,
      name: id,
      sourceKind: 'structure',
      position: [1, 0, 0],
      characteristicRadius: 2,
      aabb: [-1, -2, -2, 3, 2, 2],
      geometry: { kind: 'sphere', radius: 2 },
      isLandmark: true,
      confidenceCode: 255,
    },
    distanceSq: 1,
    centerDistanceSq: 1,
    distanceToFocus: 1,
    anchorPosition: [1, 0, 0],
    isAnchorClamped: false,
    score: 2.5,
  };
}

describe('useApertureStore', () => {
  beforeEach(() => {
    useApertureStore.getState().resetApertureStore();
  });

  it('commits snapshots with structural equality deduplication and scoped reset', () => {
    let updates = 0;
    const unsub = useApertureStore.subscribe(() => {
      updates += 1;
    });

    const snapshot: ApertureSnapshotPayload = {
      scope: 'galaxy',
      rankedItems: [makeRankedItem('bubble')],
      activeOrderedIds: ['bubble'],
      activeSpatialEntities: [
        { id: 'bubble', name: 'bubble', position: [1, 0, 0], classification: 'ism' },
      ],
      pinnedSpatialEntities: [],
      labelAnchorsById: {
        bubble: { labelAnchor: [1, 0, 0], isAnchorClamped: false },
      },
      totalInApertureCount: 1,
      effectiveCutoff: 96,
      viewportWidthPx: 1440,
      focusPoint: [0, 0, 0] as const,
      apertureRadius: 3,
      revision: 1,
      isHydrated: true,
    };

    useApertureStore.getState().commitApertureSnapshot(snapshot);
    expect(updates).toBe(1);
    expect(useApertureStore.getState().scope).toBe('galaxy');
    expect(useApertureStore.getState().activeOrderedIds).toEqual(['bubble']);

    useApertureStore.getState().commitApertureSnapshot({
      ...snapshot,
      rankedItems: [makeRankedItem('bubble')],
      activeOrderedIds: ['bubble'],
      activeSpatialEntities: [
        { id: 'bubble', name: 'bubble', position: [1, 0, 0], classification: 'ism' },
      ],
      focusPoint: [0, 0, 0] as const,
    });
    expect(updates).toBe(1);

    useApertureStore.getState().resetApertureStore('galactic');
    expect(useApertureStore.getState().scope).toBe('galaxy');

    useApertureStore.getState().resetApertureStore('galaxy');
    expect(useApertureStore.getState().scope).toBe(INITIAL_APERTURE_STORE_STATE.scope);
    expect(useApertureStore.getState().activeOrderedIds).toEqual([]);
    unsub();
  });
});
