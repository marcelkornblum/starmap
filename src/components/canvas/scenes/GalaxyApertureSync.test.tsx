import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import React, { useLayoutEffect } from 'react';
import { useThree } from '@react-three/fiber';
import ReactThreeTest from '@react-three/test-renderer';
import { MACRO_GALAXY_FRAME } from '../../../config/referenceFrames';
import {
  DEFAULT_GUIDE_BENCHMARKS,
  GALACTIC_CENTRE_TARGET_ID,
  SOL_REFERENCE_TARGET,
} from '../../../config/referenceTargets';
import {
  APERTURE_ACTIVE_CUTOFF_DESKTOP,
  APERTURE_ACTIVE_CUTOFF_MOBILE,
  resetDeviceTierRuntimeState,
} from '../../../services/deviceTierService';
import { MAX_GALAXY_ALWAYS_LABELLED_ENTITIES } from '../../../services/galaxy/galaxyApertureRanking';
import { useGalaxyApertureStore } from '../../../stores/useGalaxyApertureStore';
import { GALAXY_CONFIDENCE_CONFIRMED } from '../../../utils/galaxyFieldCodec';
import {
  GalaxyHullKindCode,
  type GalaxyTileEllipsoidRecord,
  type GalaxyTileEntityMetadata,
} from '../../../utils/galaxyTileCodec';
import type { SpatialEntityDefinition } from '../entity';
import { SpatialEntityProvider } from '../entity/SpatialEntityProvider';
import { createSpatialEntityStore } from '../entity/SpatialEntityStore';
import { SpatialFrameProvider } from '../instrument/SpatialFrameProvider';
import { GalaxyApertureSync, MAX_GALAXY_SCENE_ENTITIES } from './GalaxyApertureSync';
import { buildGalaxySpatialIndexData } from './galaxyLandmarkResolver';

function makeTileCloud(
  entityId: string,
  centerKpc: readonly [number, number, number],
  radiusPc: number,
): GalaxyTileEllipsoidRecord {
  return {
    entityId,
    name: entityId.toUpperCase(),
    kindCode: GalaxyHullKindCode.MolecularCloud,
    confidenceCode: GALAXY_CONFIDENCE_CONFIRMED,
    characteristicRadiusPc: radiusPc,
    centerKpc,
    semiAxesKpc: [radiusPc / 1000, radiusPc / 1000, radiusPc / 1000],
    quaternion: [0, 0, 0, 1],
  };
}

describe('GalaxyApertureSync', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-01-01T00:00:00.000Z'));
    useGalaxyApertureStore.getState().resetGalaxyApertureStore();
    resetDeviceTierRuntimeState();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    useGalaxyApertureStore.getState().resetGalaxyApertureStore();
    resetDeviceTierRuntimeState();
  });

  it('deduplicates tile entities and landmark entities in buildGalaxySpatialIndexData', () => {
    const tileEntities: readonly GalaxyTileEntityMetadata[] = [
      makeTileCloud('radcliffe-wave', [0.1, -0.4, 0.02], 420),
      makeTileCloud('co-miville-12', [1.2, 0.3, -0.05], 200),
    ];
    const landmarks: readonly SpatialEntityDefinition[] = [
      {
        id: SOL_REFERENCE_TARGET.id,
        name: 'Origin',
        position: [0, 0, 0],
        classification: 'stellar-system',
      },
      {
        id: 'radcliffe-wave',
        name: 'Radcliffe Wave',
        position: [0.1, -0.4, 0.02],
        classification: 'barycentre',
      },
    ];

    const { grid, landmarkById } = buildGalaxySpatialIndexData(tileEntities, landmarks);
    expect(grid.itemCount).toBe(3);
    expect(landmarkById.get('radcliffe-wave')?.classification).toBe('barycentre');
    expect(grid.getItemIndexById(SOL_REFERENCE_TARGET.id)).toBeDefined();
    expect(grid.getItemIndexById('radcliffe-wave')).toBeDefined();
    expect(grid.getItemIndexById('co-miville-12')).toBeDefined();
  });

  it('commits lockstep SpatialEntityStore.apertureIds, useGalaxyApertureStore, and alwaysShowActiveLabel on top 8 landmarks', async () => {
    const store = createSpatialEntityStore();
    const tileEntities: GalaxyTileEllipsoidRecord[] = [];
    for (let i = 0; i < 6; i++) {
      tileEntities.push(
        makeTileCloud(`co-miville-${i}`, [0.2 + i * 0.15, 0, 0], 100),
      );
    }
    const landmarks: SpatialEntityDefinition[] = [
      {
        id: SOL_REFERENCE_TARGET.id,
        name: 'Origin',
        position: [0, 0, 0],
        classification: 'stellar-system',
      },
      {
        id: 'orion-spur',
        name: 'Orion Spur',
        position: [0.1, -0.4, 0],
        classification: 'barycentre',
      },
      {
        id: 'local-bubble',
        name: 'Local Bubble',
        position: [0.05, 0.05, 0],
        classification: 'barycentre',
      },
      {
        id: 'perseus-arm',
        name: 'Perseus Arm',
        position: [1.8, 0, 0],
        classification: 'barycentre',
      },
      {
        id: 'carina-arm',
        name: 'Carina Arm',
        position: [-1.4, 0, 0],
        classification: 'barycentre',
      },
      {
        id: GALACTIC_CENTRE_TARGET_ID,
        name: 'Galactic Core',
        position: [8.178, 0, 0],
        classification: 'stellar-cluster',
      },
    ];

    const { grid, landmarkById } = buildGalaxySpatialIndexData(tileEntities, landmarks);
    const onCommittedActiveEntities = vi.fn<(entities: readonly SpatialEntityDefinition[]) => void>();

    const renderer = await ReactThreeTest.create(
      <SpatialFrameProvider frame={MACRO_GALAXY_FRAME} focusPoint={[0, 0, 0]} lockToFocusPoint={true}>
        <SpatialEntityProvider store={store}>
          <GalaxyApertureSync
            grid={grid}
            landmarkById={landmarkById}
            onCommittedActiveEntities={onCommittedActiveEntities}
          />
        </SpatialEntityProvider>
      </SpatialFrameProvider>,
    );

    await ReactThreeTest.act(async () => {
      await renderer.advanceFrames(1, 0.016);
    });

    const apertureState = useGalaxyApertureStore.getState();
    const storeApertureIds = Array.from(store.getState().apertureIds);

    expect(apertureState.activeOrderedIds.length).toBeGreaterThan(0);
    expect(apertureState.activeOrderedIds).not.toContain(GALACTIC_CENTRE_TARGET_ID);
    expect(storeApertureIds).toEqual(apertureState.activeOrderedIds);
    expect(apertureState.rankedCandidates.map((c) => c.id)).toEqual(apertureState.activeOrderedIds);
    expect(apertureState.focusPointKpc).toEqual([0, 0, 0]);
    expect(apertureState.apertureRadiusKpc).toBe(store.getState().apertureRadius);
    expect(apertureState.apertureRadiusKpc).toBeGreaterThan(2.5);

    const committedEntities = onCommittedActiveEntities.mock.calls.at(-1)?.[0] ?? [];
    expect(committedEntities.map((e) => e.id)).toEqual(apertureState.activeOrderedIds);
    const alwaysLabelled = committedEntities.filter((e) => e.alwaysShowActiveLabel);
    expect(alwaysLabelled.length).toBe(MAX_GALAXY_ALWAYS_LABELLED_ENTITIES);
    expect(alwaysLabelled.map((e) => e.id)).toEqual(
      expect.arrayContaining([
        SOL_REFERENCE_TARGET.id,
        'orion-spur',
        'local-bubble',
        'perseus-arm',
        'carina-arm',
      ]),
    );

    await renderer.unmount();
  });

  it('throttles continuous motion commits to <= 10 Hz (100 ms) and flushes the resting pose', async () => {
    const store = createSpatialEntityStore();
    const tileEntities: GalaxyTileEllipsoidRecord[] = [];
    for (let i = 0; i < 12; i++) {
      tileEntities.push(makeTileCloud(`co-miville-${i}`, [i * 2, 0, 0], 500));
    }
    const { grid, landmarkById } = buildGalaxySpatialIndexData(tileEntities, []);
    const onCommittedActiveEntities = vi.fn();
    let focusTarget: [number, number, number] = [0, 0, 0];

    const Harness: React.FC<{ readonly focus: [number, number, number] }> = ({ focus }) => (
      <SpatialFrameProvider frame={MACRO_GALAXY_FRAME} focusPoint={focus} lockToFocusPoint={true}>
        <SpatialEntityProvider store={store}>
          <GalaxyApertureSync
            grid={grid}
            landmarkById={landmarkById}
            onCommittedActiveEntities={onCommittedActiveEntities}
          />
        </SpatialEntityProvider>
      </SpatialFrameProvider>
    );

    const renderer = await ReactThreeTest.create(<Harness focus={focusTarget} />);

    await ReactThreeTest.act(async () => {
      await renderer.advanceFrames(1, 0.016);
    });
    expect(onCommittedActiveEntities).toHaveBeenCalledTimes(1);

    for (let step = 1; step <= 15; step++) {
      focusTarget = [step * 1.5, 0, 0];
      await ReactThreeTest.act(async () => {
        vi.advanceTimersByTime(16);
        await renderer.update(<Harness focus={focusTarget} />);
        await renderer.advanceFrames(1, 0.016);
      });
    }

    expect(onCommittedActiveEntities.mock.calls.length).toBeLessThanOrEqual(4);

    await ReactThreeTest.act(async () => {
      vi.advanceTimersByTime(100);
    });

    const finalOrdered = useGalaxyApertureStore.getState().activeOrderedIds;
    expect(finalOrdered).toContain('co-miville-11');
    expect(Array.from(store.getState().apertureIds)).toEqual(finalOrdered);

    const commitsBeforeUnmount = onCommittedActiveEntities.mock.calls.length;
    await ReactThreeTest.act(async () => {
      await renderer.update(<Harness focus={[0, 0, 0]} />);
      await renderer.advanceFrames(1, 0.016);
      await renderer.unmount();
    });
    vi.advanceTimersByTime(300);
    expect(onCommittedActiveEntities.mock.calls.length).toBe(commitsBeforeUnmount);
  });

  it('retains focusedOverrideEntity even when outside the current aperture sphere', async () => {
    const store = createSpatialEntityStore();
    useGalaxyApertureStore.getState().setFocusedOverrideEntity({
      id: DEFAULT_GUIDE_BENCHMARKS.stellarBenchmarkId,
      name: 'Benchmark Star',
      position: [0.0031, 0.0015, -0.001],
      classification: 'stellar-system',
    });

    const landmarks: SpatialEntityDefinition[] = [
      {
        id: DEFAULT_GUIDE_BENCHMARKS.stellarBenchmarkId,
        name: 'Benchmark Star',
        position: [0.0031, 0.0015, -0.001],
        classification: 'stellar-system',
      },
      {
        id: GALACTIC_CENTRE_TARGET_ID,
        name: 'Galactic Core',
        position: [8.178, 0, 0],
        classification: 'stellar-cluster',
      },
    ];
    const { grid, landmarkById } = buildGalaxySpatialIndexData([], landmarks);

    const renderer = await ReactThreeTest.create(
      <SpatialFrameProvider frame={MACRO_GALAXY_FRAME} focusPoint={[8.178, 0, 0]} lockToFocusPoint={true}>
        <SpatialEntityProvider store={store}>
          <GalaxyApertureSync grid={grid} landmarkById={landmarkById} />
        </SpatialEntityProvider>
      </SpatialFrameProvider>,
    );

    await ReactThreeTest.act(async () => {
      await renderer.advanceFrames(1, 0.016);
    });

    expect(useGalaxyApertureStore.getState().activeOrderedIds).toContain(
      DEFAULT_GUIDE_BENCHMARKS.stellarBenchmarkId,
    );
    expect(useGalaxyApertureStore.getState().activeOrderedIds).toContain(GALACTIC_CENTRE_TARGET_ID);
    expect(store.getState().apertureIds.has(DEFAULT_GUIDE_BENCHMARKS.stellarBenchmarkId)).toBe(true);

    await renderer.unmount();
  });

  it('throttles frame-only moves through the unified 100 ms timer and re-evaluates when viewport width cutoff changes', async () => {
    const store = createSpatialEntityStore();
    const landmarks: SpatialEntityDefinition[] = [
      { id: 'orion-spur', name: 'Orion Spur', position: [0.5, 0, 0], classification: 'barycentre' },
      { id: 'perseus-arm', name: 'Perseus Arm', position: [1.5, 0, 0], classification: 'barycentre' },
    ];
    const tileEntities: GalaxyTileEllipsoidRecord[] = [];
    for (let i = 0; i < 110; i++) {
      tileEntities.push(makeTileCloud(`co-miville-${String(i).padStart(3, '0')}`, [2.0 + i * 0.005, 0, 0], 50));
    }
    const { grid, landmarkById } = buildGalaxySpatialIndexData(tileEntities, landmarks);
    const onCommittedActiveEntities = vi.fn<(entities: readonly SpatialEntityDefinition[]) => void>();
    let setViewportSize: ((width: number, height: number) => void) | undefined;

    const SizeBridge: React.FC = () => {
      const setSize = useThree((s) => s.setSize);
      useLayoutEffect(() => {
        setViewportSize = setSize;
      }, [setSize]);
      return null;
    };

    const Harness: React.FC<{ readonly focus: [number, number, number] }> = ({ focus }) => (
      <SpatialFrameProvider frame={MACRO_GALAXY_FRAME} focusPoint={focus} lockToFocusPoint={true}>
        <SizeBridge />
        <SpatialEntityProvider store={store}>
          <GalaxyApertureSync
            grid={grid}
            landmarkById={landmarkById}
            onCommittedActiveEntities={onCommittedActiveEntities}
          />
        </SpatialEntityProvider>
      </SpatialFrameProvider>
    );

    const renderer = await ReactThreeTest.create(<Harness focus={[0, 0, 0]} />, { width: 390, height: 844 });

    await ReactThreeTest.act(async () => {
      await renderer.advanceFrames(1, 0.016);
    });
    expect(onCommittedActiveEntities).toHaveBeenCalledTimes(1);
    expect(useGalaxyApertureStore.getState().activeOrderedIds).toHaveLength(APERTURE_ACTIVE_CUTOFF_MOBILE);

    await ReactThreeTest.act(async () => {
      vi.advanceTimersByTime(16);
    });
    await renderer.update(<Harness focus={[0, 0.1, 0]} />);
    await ReactThreeTest.act(async () => {
      await renderer.advanceFrames(1, 0.016);
    });
    expect(onCommittedActiveEntities).toHaveBeenCalledTimes(1);

    await ReactThreeTest.act(async () => {
      vi.advanceTimersByTime(100);
    });
    expect(onCommittedActiveEntities).toHaveBeenCalledTimes(2);
    expect(useGalaxyApertureStore.getState().focusPointKpc[1]).toBeCloseTo(0.1, 4);

    await ReactThreeTest.act(async () => {
      vi.advanceTimersByTime(100);
      setViewportSize?.(1440, 900);
    });
    await ReactThreeTest.act(async () => {
      await renderer.advanceFrames(1, 0.016);
    });
    expect(useGalaxyApertureStore.getState().activeOrderedIds).toHaveLength(APERTURE_ACTIVE_CUTOFF_DESKTOP);

    await renderer.unmount();
  });

  it('caps mounted 3D scene entities at MAX_GALAXY_SCENE_ENTITIES (12) while keeping 96 rankedCandidates and immediately mounts hovered entities', async () => {
    expect(MAX_GALAXY_SCENE_ENTITIES).toBe(12);
    const store = createSpatialEntityStore();
    const landmarks: SpatialEntityDefinition[] = [
      { id: SOL_REFERENCE_TARGET.id, name: 'Sol', position: [0, 0, 0], classification: 'stellar-system' },
    ];
    const tileEntities: GalaxyTileEllipsoidRecord[] = [];
    for (let i = 0; i < 60; i++) {
      tileEntities.push(makeTileCloud(`cloud-${String(i).padStart(2, '0')}`, [0.05 + i * 0.01, 0, 0], 50 - i * 0.5));
    }
    const { grid, landmarkById } = buildGalaxySpatialIndexData(tileEntities, landmarks);
    const onCommittedActiveEntities = vi.fn<(entities: readonly SpatialEntityDefinition[]) => void>();

    const renderer = await ReactThreeTest.create(
      <SpatialFrameProvider frame={MACRO_GALAXY_FRAME} focusPoint={[0, 0, 0]} lockToFocusPoint={true}>
        <SpatialEntityProvider store={store}>
          <GalaxyApertureSync
            grid={grid}
            landmarkById={landmarkById}
            onCommittedActiveEntities={onCommittedActiveEntities}
          />
        </SpatialEntityProvider>
      </SpatialFrameProvider>,
    );

    await ReactThreeTest.act(async () => {
      await renderer.advanceFrames(1, 0.016);
    });

    const ordered = useGalaxyApertureStore.getState().activeOrderedIds;
    expect(ordered).toHaveLength(61);
    expect(useGalaxyApertureStore.getState().rankedCandidates).toHaveLength(61);

    const initialCommitted = onCommittedActiveEntities.mock.calls.at(-1)?.[0] ?? [];
    expect(initialCommitted).toHaveLength(MAX_GALAXY_SCENE_ENTITIES);

    const unmountedRankedId = ordered[35];
    if (!unmountedRankedId) {
      throw new Error('Expected ranked entity at index 35');
    }
    expect(initialCommitted.some((e) => e.id === unmountedRankedId)).toBe(false);

    const callsBeforeHover = onCommittedActiveEntities.mock.calls.length;
    await ReactThreeTest.act(async () => {
      store.getState().setHovered(unmountedRankedId);
    });

    expect(onCommittedActiveEntities.mock.calls.length).toBe(callsBeforeHover + 1);
    const hoverCommitted = onCommittedActiveEntities.mock.calls.at(-1)?.[0] ?? [];
    expect(hoverCommitted.some((e) => e.id === unmountedRankedId)).toBe(true);
    expect(hoverCommitted).toHaveLength(MAX_GALAXY_SCENE_ENTITIES + 1);

    await renderer.unmount();
  });
});
