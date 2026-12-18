import { afterEach, describe, expect, it, vi } from 'vitest';
import { MACRO_GALAXY_FRAME } from '../config/referenceFrames';
import {
  DEFAULT_GUIDE_BENCHMARKS,
  SOL_REFERENCE_TARGET,
} from '../config/referenceTargets';
import type { GalaxyApertureBodyCandidate } from '../services/details/galaxyBodiesExtractor';
import { useGalaxyApertureStore } from './useGalaxyApertureStore';

const SAMPLE_CANDIDATES: readonly GalaxyApertureBodyCandidate[] = [
  {
    id: 'radcliffe-wave',
    name: 'Radcliffe Wave',
    positionKpc: [0.1, -0.4, 0.02],
    characteristicRadiusKpc: 0.42,
    classification: 'barycentre',
    confidence: 'confirmed',
    isLandmark: true,
  },
  {
    id: 'co-miville-12',
    name: 'Cloud 12',
    positionKpc: [1.2, 0.3, -0.05],
    characteristicRadiusKpc: 0.2,
    classification: 'stellar-cluster',
    confidence: 'candidate',
    isLandmark: false,
  },
];

describe('useGalaxyApertureStore', () => {
  afterEach(() => {
    useGalaxyApertureStore.getState().resetGalaxyApertureStore();
  });

  it('initialises with empty aperture lists, origin focus, frame radius, and null override entity', () => {
    const state = useGalaxyApertureStore.getState();
    expect(state.rankedCandidates).toEqual([]);
    expect(state.activeOrderedIds).toEqual([]);
    expect(state.focusPointKpc).toEqual([0, 0, 0]);
    expect(state.apertureRadiusKpc).toBe(MACRO_GALAXY_FRAME.radius);
    expect(state.focusedOverrideEntity).toBeNull();
  });

  it('commits aperture snapshots and skips redundant identical commits', () => {
    const listener = vi.fn();
    const unsubscribe = useGalaxyApertureStore.subscribe(listener);

    useGalaxyApertureStore.getState().commitApertureSnapshot({
      rankedCandidates: SAMPLE_CANDIDATES,
      activeOrderedIds: ['radcliffe-wave', 'co-miville-12'],
      focusPointKpc: [0.4, 0.2, 0],
      apertureRadiusKpc: 4.5,
    });

    expect(listener).toHaveBeenCalledTimes(1);
    const committed = useGalaxyApertureStore.getState();
    expect(committed.rankedCandidates).toEqual(SAMPLE_CANDIDATES);
    expect(committed.activeOrderedIds).toEqual(['radcliffe-wave', 'co-miville-12']);
    expect(committed.focusPointKpc).toEqual([0.4, 0.2, 0]);
    expect(committed.apertureRadiusKpc).toBe(4.5);

    useGalaxyApertureStore.getState().commitApertureSnapshot({
      rankedCandidates: [...SAMPLE_CANDIDATES],
      activeOrderedIds: ['radcliffe-wave', 'co-miville-12'],
      focusPointKpc: [0.4, 0.2, 0],
      apertureRadiusKpc: 4.5,
    });
    expect(listener).toHaveBeenCalledTimes(1);

    useGalaxyApertureStore.getState().commitApertureSnapshot({
      rankedCandidates: [...SAMPLE_CANDIDATES],
      activeOrderedIds: ['radcliffe-wave', 'co-miville-12'],
      focusPointKpc: [0.8, 0.2, 0],
      apertureRadiusKpc: 4.5,
    });
    expect(listener).toHaveBeenCalledTimes(2);
    expect(useGalaxyApertureStore.getState().focusPointKpc).toEqual([0.8, 0.2, 0]);

    unsubscribe();
  });

  it('updates and resets focusedOverrideEntity without redundant notifications', () => {
    const listener = vi.fn();
    const unsubscribe = useGalaxyApertureStore.subscribe(listener);

    useGalaxyApertureStore.getState().setFocusedOverrideEntity({
      id: DEFAULT_GUIDE_BENCHMARKS.stellarBenchmarkId,
      name: 'Benchmark Star',
      position: [0.003, 0.001, -0.001],
      classification: 'stellar-system',
      spectralType: 'G8V',
    });

    expect(listener).toHaveBeenCalledTimes(1);
    expect(useGalaxyApertureStore.getState().focusedOverrideEntity?.id).toBe(
      DEFAULT_GUIDE_BENCHMARKS.stellarBenchmarkId,
    );

    useGalaxyApertureStore.getState().setFocusedOverrideEntity({
      id: DEFAULT_GUIDE_BENCHMARKS.stellarBenchmarkId,
      name: 'Benchmark Star',
      position: [0.003, 0.001, -0.001],
      classification: 'stellar-system',
      spectralType: 'G8V',
    });
    expect(listener).toHaveBeenCalledTimes(1);

    useGalaxyApertureStore.getState().setFocusedOverrideEntity({
      id: SOL_REFERENCE_TARGET.id,
      name: 'Origin Star',
      position: [0, 0, 0],
      classification: 'stellar-system',
    });
    expect(listener).toHaveBeenCalledTimes(2);

    useGalaxyApertureStore.getState().resetGalaxyApertureStore();
    expect(useGalaxyApertureStore.getState().focusedOverrideEntity).toBeNull();
    expect(useGalaxyApertureStore.getState().activeOrderedIds).toEqual([]);
    expect(useGalaxyApertureStore.getState().apertureRadiusKpc).toBe(MACRO_GALAXY_FRAME.radius);

    unsubscribe();
  });
});
