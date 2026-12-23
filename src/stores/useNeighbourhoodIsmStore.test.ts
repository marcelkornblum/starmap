import { afterEach, describe, expect, it, vi } from 'vitest';
import { GALACTIC_FRAME } from '../config/referenceFrames';
import type { SpatialEntityDefinition } from '../types/spatial';
import {
  useNeighbourhoodIsmStore,
  type NeighbourhoodIsmBodyCandidate,
} from './useNeighbourhoodIsmStore';

const SAMPLE_CANDIDATES: readonly NeighbourhoodIsmBodyCandidate[] = [
  {
    id: 'local-cavity-1',
    name: 'Local Cavity',
    positionPc: [12, -18, 4],
    characteristicRadiusPc: 140,
    kindCode: 2,
    confidenceCode: 255,
    isLandmark: true,
  },
  {
    id: 'co-miville-local-1',
    name: 'Molecular Filament',
    positionPc: [85, 22, -6],
    characteristicRadiusPc: 45,
    kindCode: 0,
    confidenceCode: 170,
    isLandmark: false,
  },
];

const PINNED_ENTITY: SpatialEntityDefinition = {
  id: 'local-cavity-1',
  name: 'Local Cavity',
  position: [12, -18, 4],
  classification: 'ism',
  data: { isIsmStructure: true, reticleType: 'ism', radiusPc: 140 },
};

const SAMPLE_ENTITIES: readonly SpatialEntityDefinition[] = [
  PINNED_ENTITY,
  {
    id: 'co-miville-local-1',
    name: 'Molecular Filament',
    position: [85, 22, -6],
    classification: 'nebula',
    data: { isIsmStructure: true, reticleType: 'nebula', radiusPc: 45 },
  },
];

describe('useNeighbourhoodIsmStore', () => {
  afterEach(() => {
    useNeighbourhoodIsmStore.getState().resetNeighbourhoodIsmStore();
  });

  it('initialises with empty ISM lists, origin focus, frame radius, and revision 0', () => {
    const state = useNeighbourhoodIsmStore.getState();
    expect(state.rankedIsmCandidates).toEqual([]);
    expect(state.activeOrderedIsmIds).toEqual([]);
    expect(state.activeIsmSpatialEntities).toEqual([]);
    expect(state.pinnedIsmSpatialEntities).toEqual([]);
    expect(state.totalInApertureIsmCount).toBe(0);
    expect(state.focusPointPc).toEqual([0, 0, 0]);
    expect(state.apertureRadiusPc).toBe(GALACTIC_FRAME.radius);
    expect(state.revision).toBe(0);
  });

  it('commits ISM snapshots, skips redundant identical commits, and resets cleanly', () => {
    const listener = vi.fn();
    const unsubscribe = useNeighbourhoodIsmStore.subscribe(listener);

    useNeighbourhoodIsmStore.getState().commitIsmSnapshot({
      rankedIsmCandidates: SAMPLE_CANDIDATES,
      activeOrderedIsmIds: ['local-cavity-1', 'co-miville-local-1'],
      activeIsmSpatialEntities: SAMPLE_ENTITIES,
      pinnedIsmSpatialEntities: [PINNED_ENTITY],
      totalInApertureIsmCount: 2,
      focusPointPc: [5, -3, 1],
      apertureRadiusPc: 28,
      revision: 1,
    });

    expect(listener).toHaveBeenCalledTimes(1);
    const committed = useNeighbourhoodIsmStore.getState();
    expect(committed.rankedIsmCandidates).toEqual(SAMPLE_CANDIDATES);
    expect(committed.activeOrderedIsmIds).toEqual(['local-cavity-1', 'co-miville-local-1']);
    expect(committed.activeIsmSpatialEntities).toEqual(SAMPLE_ENTITIES);
    expect(committed.pinnedIsmSpatialEntities).toEqual([PINNED_ENTITY]);
    expect(committed.totalInApertureIsmCount).toBe(2);
    expect(committed.focusPointPc).toEqual([5, -3, 1]);
    expect(committed.apertureRadiusPc).toBe(28);
    expect(committed.revision).toBe(1);

    useNeighbourhoodIsmStore.getState().commitIsmSnapshot({
      rankedIsmCandidates: SAMPLE_CANDIDATES.map((c) => ({ ...c, positionPc: [...c.positionPc] })),
      activeOrderedIsmIds: ['local-cavity-1', 'co-miville-local-1'],
      activeIsmSpatialEntities: SAMPLE_ENTITIES.map((e) => ({
        ...e,
        position: Array.isArray(e.position) ? [e.position[0], e.position[1], e.position[2]] : e.position,
        data: e.data ? { ...e.data } : undefined,
      })),
      pinnedIsmSpatialEntities: [
        {
          ...PINNED_ENTITY,
          position: [12, -18, 4],
          data: { ...PINNED_ENTITY.data },
        },
      ],
      totalInApertureIsmCount: 2,
      focusPointPc: [5, -3, 1],
      apertureRadiusPc: 28,
      revision: 1,
    });
    expect(listener).toHaveBeenCalledTimes(1);

    useNeighbourhoodIsmStore.getState().commitIsmSnapshot({
      rankedIsmCandidates: SAMPLE_CANDIDATES,
      activeOrderedIsmIds: ['local-cavity-1', 'co-miville-local-1'],
      activeIsmSpatialEntities: SAMPLE_ENTITIES,
      pinnedIsmSpatialEntities: [PINNED_ENTITY],
      totalInApertureIsmCount: 2,
      focusPointPc: [10, -3, 1],
      apertureRadiusPc: 32,
      revision: 2,
    });
    expect(listener).toHaveBeenCalledTimes(2);
    expect(useNeighbourhoodIsmStore.getState().focusPointPc).toEqual([10, -3, 1]);
    expect(useNeighbourhoodIsmStore.getState().apertureRadiusPc).toBe(32);
    expect(useNeighbourhoodIsmStore.getState().revision).toBe(2);

    useNeighbourhoodIsmStore.getState().resetNeighbourhoodIsmStore();
    const reset = useNeighbourhoodIsmStore.getState();
    expect(reset.rankedIsmCandidates).toEqual([]);
    expect(reset.activeOrderedIsmIds).toEqual([]);
    expect(reset.activeIsmSpatialEntities).toEqual([]);
    expect(reset.focusPointPc).toEqual([0, 0, 0]);
    expect(reset.apertureRadiusPc).toBe(GALACTIC_FRAME.radius);
    expect(reset.revision).toBe(0);

    unsubscribe();
  });
});
