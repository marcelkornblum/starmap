import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import React, { useLayoutEffect } from 'react';
import { useThree } from '@react-three/fiber';
import ReactThreeTest from '@react-three/test-renderer';
import { GALAXY_CONFIDENCE_CONFIRMED } from '../../../config/galacticConstants';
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
import { useGalaxyApertureStore } from '../../../stores/useGalaxyApertureStore';
import {
  GalaxyHullKindCode,
  type GalaxyTileEllipsoidRecord,
  type GalaxyTileEntityMetadata,
} from '../../../utils/galaxyTileCodec';
import type { SpatialEntityDefinition } from '../entity';
import { SpatialEntityProvider } from '../entity/SpatialEntityProvider';
import { createSpatialEntityStore } from '../entity/SpatialEntityStore';
import { SpatialFrameProvider } from '../instrument/SpatialFrameProvider';
import { GalaxyApertureSync } from './GalaxyApertureSync';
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

  it('commits lockstep SpatialEntityStore.apertureIds, useGalaxyApertureStore, and kindCode-derived reticle classifications', async () => {
    const store = createSpatialEntityStore();
    const tileEntities: GalaxyTileEllipsoidRecord[] = [
      makeTileCloud('co-miville-0', [0.2, 0, 0], 100),
      {
        ...makeTileCloud('snr-1', [0.35, 0, 0], 90),
        kindCode: GalaxyHullKindCode.SupernovaRemnant,
      },
      {
        ...makeTileCloud('cav-1', [0.5, 0, 0], 120),
        kindCode: GalaxyHullKindCode.CavityBubble,
      },
      {
        ...makeTileCloud('ngc-1', [0.65, 0, 0], 50),
        kindCode: GalaxyHullKindCode.StellarCluster,
      },
    ];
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
        classification: 'ism',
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

    expect(apertureState.activeOrderedIds.length).toBe(9);
    expect(apertureState.activeOrderedIds).not.toContain(GALACTIC_CENTRE_TARGET_ID);
    expect(storeApertureIds).toEqual(apertureState.activeOrderedIds);
    expect(apertureState.rankedCandidates.map((c) => c.id)).toEqual(apertureState.activeOrderedIds);
    expect(apertureState.focusPointKpc).toEqual([0, 0, 0]);
    expect(apertureState.apertureRadiusKpc).toBe(store.getState().apertureRadius);
    expect(apertureState.apertureRadiusKpc).toBeGreaterThan(2.5);

    const committedEntities = onCommittedActiveEntities.mock.calls.at(-1)?.[0] ?? [];
    expect(committedEntities.map((e) => e.id)).toEqual(apertureState.activeOrderedIds);
    expect(committedEntities.find((e) => e.id === 'co-miville-0')?.classification).toBe('nebula');
    expect(committedEntities.find((e) => e.id === 'snr-1')?.classification).toBe('supernova-remnant');
    expect(committedEntities.find((e) => e.id === 'cav-1')?.classification).toBe('ism');
    expect(committedEntities.find((e) => e.id === 'ngc-1')?.classification).toBe('stellar-cluster');
    expect(committedEntities.find((e) => e.id === 'orion-spur')?.classification).toBe('barycentre');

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

  it('mounts out-of-aperture focusedOverrideEntity in scene entities while keeping it out of apertureIds', async () => {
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
    const onCommittedActiveEntities = vi.fn<(entities: readonly SpatialEntityDefinition[]) => void>();

    const renderer = await ReactThreeTest.create(
      <SpatialFrameProvider frame={MACRO_GALAXY_FRAME} focusPoint={[8.178, 0, 0]} lockToFocusPoint={true}>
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

    expect(useGalaxyApertureStore.getState().activeOrderedIds).not.toContain(
      DEFAULT_GUIDE_BENCHMARKS.stellarBenchmarkId,
    );
    expect(useGalaxyApertureStore.getState().activeOrderedIds).toContain(GALACTIC_CENTRE_TARGET_ID);
    expect(store.getState().apertureIds.has(DEFAULT_GUIDE_BENCHMARKS.stellarBenchmarkId)).toBe(false);

    const committedEntities = onCommittedActiveEntities.mock.calls.at(-1)?.[0] ?? [];
    expect(committedEntities.some((e) => e.id === DEFAULT_GUIDE_BENCHMARKS.stellarBenchmarkId)).toBe(true);

    await renderer.unmount();
  });

  it('throttles frame-only moves through the unified 100 ms timer and enforces all-or-nothing cutoff when viewport width cutoff changes', async () => {
    const store = createSpatialEntityStore();
    const landmarks: SpatialEntityDefinition[] = [
      { id: 'orion-spur', name: 'Orion Spur', position: [0.5, 0, 0], classification: 'barycentre' },
      { id: 'perseus-arm', name: 'Perseus Arm', position: [1.5, 0, 0], classification: 'barycentre' },
    ];
    const tileEntities: GalaxyTileEllipsoidRecord[] = [];
    for (let i = 0; i < 65; i++) {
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
    expect(APERTURE_ACTIVE_CUTOFF_MOBILE).toBe(40);
    expect(useGalaxyApertureStore.getState().activeOrderedIds).toEqual([]);
    expect(store.getState().apertureIds.size).toBe(0);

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
    expect(APERTURE_ACTIVE_CUTOFF_DESKTOP).toBe(96);
    expect(useGalaxyApertureStore.getState().activeOrderedIds).toHaveLength(67);

    await renderer.unmount();
  });

  it('mounts all <= 96 aperture entities without a 12-entity cap, and mounts only pinned entities when > cutoff', async () => {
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
    expect(initialCommitted).toHaveLength(61);

    await renderer.unmount();

    const denseTiles: GalaxyTileEllipsoidRecord[] = [];
    for (let i = 0; i < 100; i++) {
      denseTiles.push(makeTileCloud(`dense-${String(i).padStart(3, '0')}`, [0.05 + i * 0.005, 0, 0], 20));
    }
    const denseIndex = buildGalaxySpatialIndexData(denseTiles, landmarks);
    const denseStore = createSpatialEntityStore({ focusedId: 'dense-005', selectedId: 'dense-010' });
    const denseOnCommitted = vi.fn<(entities: readonly SpatialEntityDefinition[]) => void>();

    const denseRenderer = await ReactThreeTest.create(
      <SpatialFrameProvider frame={MACRO_GALAXY_FRAME} focusPoint={[0, 0, 0]} lockToFocusPoint={true}>
        <SpatialEntityProvider store={denseStore}>
          <GalaxyApertureSync
            grid={denseIndex.grid}
            landmarkById={denseIndex.landmarkById}
            onCommittedActiveEntities={denseOnCommitted}
          />
        </SpatialEntityProvider>
      </SpatialFrameProvider>,
    );

    await ReactThreeTest.act(async () => {
      await denseRenderer.advanceFrames(1, 0.016);
    });

    expect(useGalaxyApertureStore.getState().activeOrderedIds).toEqual([]);
    expect(useGalaxyApertureStore.getState().rankedCandidates).toEqual([]);
    expect(denseStore.getState().apertureIds.size).toBe(0);
    const pinnedCommitted = denseOnCommitted.mock.calls.at(-1)?.[0] ?? [];
    expect(pinnedCommitted.map((e) => e.id).sort()).toEqual(['dense-005', 'dense-010']);

    await ReactThreeTest.act(async () => {
      denseStore.getState().setHovered('dense-020');
    });
    const hoverCommitted = denseOnCommitted.mock.calls.at(-1)?.[0] ?? [];
    expect(hoverCommitted.map((e) => e.id).sort()).toEqual(['dense-005', 'dense-010', 'dense-020']);

    await denseRenderer.unmount();
  });
});
