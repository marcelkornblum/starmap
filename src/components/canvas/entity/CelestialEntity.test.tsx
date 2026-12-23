import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import ReactThreeTest from '@react-three/test-renderer';
import { screen, render, act } from '@testing-library/react';
import * as THREE from 'three';
import { CelestialEntity } from './CelestialEntity';
import { areCelestialEntityPropsEqual } from './celestialEntityHelpers';
import { SpatialEntityProvider } from './SpatialEntityProvider';
import { createSpatialEntityStore } from './SpatialEntityStore';
import { CelestialOcclusionManager } from '../cartography/celestialOcclusionRegistry';
import { SpatialFrameProvider } from '../instrument/SpatialFrameProvider';
import { MACRO_GALAXY_FRAME } from '../../../config/referenceFrames';
import { useApertureStore } from '../../../stores/useApertureStore';
import { SafeHtmlPortalOutlet } from '../SafeHtml';
import {
  setCrossScaleSceneScale,
  resetCrossScaleSceneScale,
} from '../instrument/crossScaleVisualState';

const { mockInvalidate, wrappedInvalidateCache } = vi.hoisted(() => ({
  mockInvalidate: vi.fn(),
  wrappedInvalidateCache: new WeakMap<
    (frames?: number) => void,
    (frames?: number) => void
  >(),
}));

vi.mock('@react-three/fiber', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@react-three/fiber')>();
  return {
    ...actual,
    useThree: ((selector?: (state: unknown) => unknown) => {
      const realInvalidate = actual.useThree((s) => s.invalidate);
      const selected: unknown = actual.useThree(
        (selector ?? ((s: unknown) => s)) as Parameters<typeof actual.useThree>[0],
      );
      if (selected === realInvalidate) {
        let wrapped = wrappedInvalidateCache.get(realInvalidate);
        if (!wrapped) {
          wrapped = (frames?: number) => {
            mockInvalidate(frames);
            return realInvalidate(frames);
          };
          wrappedInvalidateCache.set(realInvalidate, wrapped);
        }
        return wrapped;
      }
      return selected;
    }) as typeof actual.useThree,
  };
});

describe('CelestialEntity - Active Label Density Suppression Rule', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    document.body.innerHTML = '';
  });

  it('renders EntityLabel for an active entity when present in activeLabelIds', async () => {
    const store = createSpatialEntityStore();
    const { unmount: unmountOutlet } = render(<SafeHtmlPortalOutlet />);
    const apertureIds = new Set<string>(['star-1', 'star-2', 'star-3', 'star-4', 'target-star']);
    store.getState().setApertureIds(apertureIds, new Set<string>(['target-star']));

    const renderer = await ReactThreeTest.create(
      <SpatialEntityProvider store={store}>
        <CelestialEntity id="target-star" name="Target Star" position={[0, 0, 0]} />
      </SpatialEntityProvider>,
    );

    const labelNodes = renderer.scene.findAll((node) =>
      typeof node.props.name === 'string' && node.props.name.startsWith('entity-label-target-star'),
    );
    expect(labelNodes).toHaveLength(1);
    expect(screen.queryByTestId('entity-label-target-star')).not.toBeNull();

    await renderer.unmount();
    unmountOutlet();
  });

  it('suppresses EntityLabel for an active entity when omitted from activeLabelIds', async () => {
    const store = createSpatialEntityStore();
    const { unmount: unmountOutlet } = render(<SafeHtmlPortalOutlet />);
    const ids = Array.from({ length: 11 }, (_, i) => `star-${i}`);
    ids.push('target-star');
    store.getState().setApertureIds(new Set(ids), new Set(['star-0']));

    const renderer = await ReactThreeTest.create(
      <SpatialEntityProvider store={store}>
        <CelestialEntity id="target-star" name="Target Star" position={[0, 0, 0]} />
      </SpatialEntityProvider>,
    );

    const labelNodes = renderer.scene.findAll((node) =>
      typeof node.props.name === 'string' && node.props.name.startsWith('entity-label-target-star'),
    );
    expect(labelNodes).toHaveLength(0);
    expect(screen.queryByTestId('entity-label-target-star')).toBeNull();

    await renderer.unmount();
    unmountOutlet();
  });

  it('keeps EntityLabel rendered when entity is selected even if omitted from activeLabelIds', async () => {
    const store = createSpatialEntityStore();
    const { unmount: unmountOutlet } = render(<SafeHtmlPortalOutlet />);
    const ids = Array.from({ length: 15 }, (_, i) => `star-${i}`);
    ids.push('target-star');
    store.getState().setApertureIds(new Set(ids), new Set());
    store.getState().setSelected('target-star');

    const renderer = await ReactThreeTest.create(
      <SpatialEntityProvider store={store}>
        <CelestialEntity id="target-star" name="Target Star" position={[0, 0, 0]} />
      </SpatialEntityProvider>,
    );

    const labelNodes = renderer.scene.findAll((node) =>
      typeof node.props.name === 'string' && node.props.name.startsWith('entity-label-target-star'),
    );
    expect(labelNodes).toHaveLength(1);
    expect(screen.queryByTestId('entity-label-target-star')).not.toBeNull();

    await renderer.unmount();
    unmountOutlet();
  });

  it('keeps EntityLabel rendered when entity is focused even if omitted from activeLabelIds', async () => {
    const store = createSpatialEntityStore();
    const { unmount: unmountOutlet } = render(<SafeHtmlPortalOutlet />);
    const ids = Array.from({ length: 20 }, (_, i) => `star-${i}`);
    ids.push('target-star');
    store.getState().setApertureIds(new Set(ids), new Set());
    store.getState().setFocused('target-star');

    const renderer = await ReactThreeTest.create(
      <SpatialEntityProvider store={store}>
        <CelestialEntity id="target-star" name="Target Star" position={[0, 0, 0]} />
      </SpatialEntityProvider>,
    );

    const labelNodes = renderer.scene.findAll((node) =>
      typeof node.props.name === 'string' && node.props.name.startsWith('entity-label-target-star'),
    );
    expect(labelNodes).toHaveLength(1);
    expect(screen.queryByTestId('entity-label-target-star')).not.toBeNull();

    await renderer.unmount();
    unmountOutlet();
  });

  it('does not render EntityLabel when entity is passive', async () => {
    const store = createSpatialEntityStore();
    const { unmount: unmountOutlet } = render(<SafeHtmlPortalOutlet />);
    store.getState().setApertureIds(new Set(['other-1', 'other-2']), new Set(['other-1']));

    const renderer = await ReactThreeTest.create(
      <SpatialEntityProvider store={store}>
        <CelestialEntity id="target-star" name="Target Star" position={[0, 0, 0]} />
      </SpatialEntityProvider>,
    );

    const labelNodes = renderer.scene.findAll((node) =>
      typeof node.props.name === 'string' && node.props.name.startsWith('entity-label-target-star'),
    );
    expect(labelNodes).toHaveLength(0);
    expect(screen.queryByTestId('entity-label-target-star')).toBeNull();

    await renderer.unmount();
    unmountOutlet();
  });

  it('respects stateOverride="selected" and stateOverride="active" without activeLabelIds', async () => {
    const store = createSpatialEntityStore();
    const { unmount: unmountOutlet } = render(<SafeHtmlPortalOutlet />);
    store.getState().setApertureIds(new Set(Array.from({ length: 15 }, (_, i) => `star-${i}`)), new Set());

    const renderer = await ReactThreeTest.create(
      <SpatialEntityProvider store={store}>
        <CelestialEntity
          id="target-star"
          name="Target Star"
          position={[0, 0, 0]}
          stateOverride="selected"
        />
      </SpatialEntityProvider>,
    );

    const labelNodes = renderer.scene.findAll((node) =>
      typeof node.props.name === 'string' && node.props.name.startsWith('entity-label-target-star'),
    );
    expect(labelNodes).toHaveLength(1);
    expect(screen.queryByTestId('entity-label-target-star')).not.toBeNull();

    await renderer.update(
      <SpatialEntityProvider store={store}>
        <CelestialEntity
          id="target-star"
          name="Target Star"
          position={[0, 0, 0]}
          stateOverride="active"
        />
      </SpatialEntityProvider>,
    );

    const activeLabelNodes = renderer.scene.findAll((node) =>
      typeof node.props.name === 'string' && node.props.name.startsWith('entity-label-target-star'),
    );
    expect(activeLabelNodes).toHaveLength(1);
    expect(screen.queryByTestId('entity-label-target-star')).not.toBeNull();

    await renderer.unmount();
    unmountOutlet();
  });

  it('allows an active entity label when activeLabelIds contains it even with > 10 apertureIds', async () => {
    const store = createSpatialEntityStore();
    const { unmount: unmountOutlet } = render(<SafeHtmlPortalOutlet />);
    const ismIds = Array.from({ length: 7 }, (_, i) => `ism-${i}`);
    for (const ismId of ismIds) {
      store.getState().registerEntity({
        id: ismId,
        name: `ISM ${ismId}`,
        position: [1, 0, 0],
        classification: 'ism',
        data: { isIsmStructure: true },
      });
    }
    const ids = ['target-star', ...Array.from({ length: 4 }, (_, i) => `star-${i}`), ...ismIds];
    store.getState().setApertureIds(new Set(ids), new Set(['target-star']));

    const renderer = await ReactThreeTest.create(
      <SpatialEntityProvider store={store}>
        <CelestialEntity id="target-star" name="Target Star" position={[0, 0, 0]} />
      </SpatialEntityProvider>,
    );

    const labelNodes = renderer.scene.findAll((node) =>
      typeof node.props.name === 'string' && node.props.name.startsWith('entity-label-target-star'),
    );
    expect(labelNodes).toHaveLength(1);
    expect(screen.queryByTestId('entity-label-target-star')).not.toBeNull();

    await renderer.unmount();
    unmountOutlet();
  });

  it('forwards data prop to entity store without mutating apertureIds directly', async () => {
    const store = createSpatialEntityStore();
    const setApertureIdsSpy = vi.spyOn(store.getState(), 'setApertureIds');

    const ismData = { isIsmStructure: true, reticleType: 'ism', radiusPc: 80 };
    const renderer = await ReactThreeTest.create(
      <SpatialEntityProvider store={store}>
        <CelestialEntity
          id="ism-cavity-1"
          name="Local Cavity"
          position={[5, 0, 0]}
          classification="ism"
          data={ismData}
        />
      </SpatialEntityProvider>,
    );

    expect(store.getState().entities['ism-cavity-1']?.data).toEqual(ismData);
    expect(store.getState().apertureIds.has('ism-cavity-1')).toBe(false);
    expect(setApertureIdsSpy).not.toHaveBeenCalled();

    const updatedData = { isIsmStructure: true, reticleType: 'nebula', radiusPc: 90 };
    expect(
      areCelestialEntityPropsEqual(
        { id: 'ism-cavity-1', name: 'Local Cavity', data: ismData },
        { id: 'ism-cavity-1', name: 'Local Cavity', data: updatedData },
      ),
    ).toBe(false);
    expect(
      areCelestialEntityPropsEqual(
        { id: 'ism-cavity-1', name: 'Local Cavity', data: ismData },
        { id: 'ism-cavity-1', name: 'Local Cavity', data: ismData },
      ),
    ).toBe(true);

    setApertureIdsSpy.mockRestore();
    await renderer.unmount();
  });

  it('offsets EntityLabel, occlusion footprint, and DropStalk to labelAnchorsById while keeping store entity at true position', async () => {
    useApertureStore.getState().resetApertureStore();
    const store = createSpatialEntityStore();
    const manager = new CelestialOcclusionManager();
    store.getState().setFocused('clamped-cloud');
    useApertureStore.getState().commitApertureSnapshot({
      scope: 'galaxy',
      rankedItems: [],
      activeOrderedIds: ['clamped-cloud'],
      activeSpatialEntities: [],
      pinnedSpatialEntities: [],
      labelAnchorsById: {
        'clamped-cloud': {
          labelAnchor: [680, 0, 200],
          isAnchorClamped: true,
        },
      },
      totalInApertureCount: 1,
      effectiveCutoff: 96,
      viewportWidthPx: 1440,
      focusPoint: [0, 0, 0],
      apertureRadius: 1_000,
      revision: 1,
      isHydrated: true,
    });
    const { unmount: unmountOutlet } = render(<SafeHtmlPortalOutlet />);

    const renderer = await ReactThreeTest.create(
      <SpatialFrameProvider frame={MACRO_GALAXY_FRAME} lockToFocusPoint={false}>
        <SpatialEntityProvider store={store} occlusionManager={manager}>
          <CelestialEntity
            id="clamped-cloud"
            name="Clamped Cloud"
            position={[1.4, 0, 0]}
            classification="nebula"
          />
        </SpatialEntityProvider>
      </SpatialFrameProvider>,
    );

    // Entity group and store stay at true position (1.4 kpc, 0, 0)
    expect(store.getState().entities['clamped-cloud']?.position).toEqual(new THREE.Vector3(1.4, 0, 0));
    const entityGroup = renderer.scene.find((n) => n.props.name === 'celestial-entity-clamped-cloud');
    expect((entityGroup.instance as THREE.Group).position.toArray()).toEqual([1.4, 0, 0]);

    // Label, occlusion footprint, and drop stalk anchor shift to scaled anchor [0.68, 0, 0.2]
    const fp = manager.getFootprint('clamped-cloud');
    expect(fp?.worldPos?.[0]).toBeCloseTo(0.68, 5);
    expect(fp?.worldPos?.[1]).toBeCloseTo(0, 5);
    expect(fp?.worldPos?.[2]).toBeCloseTo(0.2, 5);

    const stalkAnchor = renderer.scene.find((n) => n.props.name === 'drop-stalk-anchor-clamped-cloud');
    const stalkPos = (stalkAnchor.instance as THREE.Group).position;
    expect(stalkPos.x).toBeCloseTo(0.68 - 1.4, 5);
    expect(stalkPos.y).toBeCloseTo(0, 5);
    expect(stalkPos.z).toBeCloseTo(0.2, 5);

    await renderer.unmount();
    unmountOutlet();
    useApertureStore.getState().resetApertureStore();
  });

  it('registers colliding clamped anchors at their anchored worldPos so occlusion avoids overlap while true positions stay distinct', async () => {
    useApertureStore.getState().resetApertureStore();
    const store = createSpatialEntityStore();
    const manager = new CelestialOcclusionManager();
    store.getState().setSelectedIds(['clamped-a', 'clamped-b']);
    useApertureStore.getState().commitApertureSnapshot({
      scope: 'galaxy',
      rankedItems: [],
      activeOrderedIds: ['clamped-a', 'clamped-b'],
      activeSpatialEntities: [],
      pinnedSpatialEntities: [],
      labelAnchorsById: {
        'clamped-a': { labelAnchor: [680, 0, 0], isAnchorClamped: true },
        'clamped-b': { labelAnchor: [680, 5, 0], isAnchorClamped: true },
      },
      totalInApertureCount: 2,
      effectiveCutoff: 96,
      viewportWidthPx: 1440,
      focusPoint: [0, 0, 0],
      apertureRadius: 1_000,
      revision: 1,
      isHydrated: true,
    });
    const { unmount: unmountOutlet } = render(<SafeHtmlPortalOutlet />);

    const renderer = await ReactThreeTest.create(
      <SpatialFrameProvider frame={MACRO_GALAXY_FRAME} lockToFocusPoint={false}>
        <SpatialEntityProvider store={store} occlusionManager={manager}>
          <CelestialEntity id="clamped-a" name="Clamped A" position={[2.0, 0, 0]} classification="nebula" />
          <CelestialEntity id="clamped-b" name="Clamped B" position={[2.0, 3.0, 0]} classification="nebula" />
        </SpatialEntityProvider>
      </SpatialFrameProvider>,
    );

    expect(store.getState().entities['clamped-a']?.position).toEqual(new THREE.Vector3(2.0, 0, 0));
    expect(store.getState().entities['clamped-b']?.position).toEqual(new THREE.Vector3(2.0, 3.0, 0));

    const fpA = manager.getFootprint('clamped-a');
    const fpB = manager.getFootprint('clamped-b');
    expect(fpA?.worldPos?.[0]).toBeCloseTo(0.68, 5);
    expect(fpB?.worldPos?.[0]).toBeCloseTo(0.68, 5);
    expect(fpB?.worldPos?.[1]).toBeCloseTo(0.005, 5);

    if (fpA && fpB) {
      fpA.screenX = 500;
      fpA.screenY = 400;
      fpA.camDist = 10;
      fpA.visible = true;
      fpA.reticleRadius = 16;
      fpB.screenX = 502;
      fpB.screenY = 401;
      fpB.camDist = 12;
      fpB.visible = true;
      fpB.reticleRadius = 16;
      const resB = manager.evaluateLabelOcclusion('clamped-b', {
        left: 502,
        top: 392,
        right: 582,
        bottom: 410,
      });
      expect(resB.isDisplaced || !resB.visible).toBe(true);
    }

    await renderer.unmount();
    unmountOutlet();
    useApertureStore.getState().resetApertureStore();
  });
});

describe('CelestialEntity - Occlusion Lifecycle & Frame Loop Purity (AUD-103, AUD-105)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetCrossScaleSceneScale();
  });

  afterEach(() => {
    resetCrossScaleSceneScale();
  });

  it('registers footprint on mount and does NOT call register() per frame in useFrame (AUD-103)', async () => {
    const store = createSpatialEntityStore();
    const occlusionManager = new CelestialOcclusionManager();
    const registerSpy = vi.spyOn(occlusionManager, 'register');

    const renderer = await ReactThreeTest.create(
      <SpatialEntityProvider store={store} occlusionManager={occlusionManager}>
        <CelestialEntity id="target-star" name="Target Star" position={[0, 0, 0]} />
      </SpatialEntityProvider>,
    );

    // Initial registration happened in useEffect
    expect(registerSpy).toHaveBeenCalledTimes(1);

    // Advance frames to simulate useFrame
    await renderer.advanceFrames(2, 0.016);

    // register() must NOT be called per frame!
    expect(registerSpy).toHaveBeenCalledTimes(1);

    // Unmount should unregister
    const unregisterSpy = vi.spyOn(occlusionManager, 'unregister');
    await renderer.unmount();
    expect(unregisterSpy).toHaveBeenCalledWith('target-star');
  });

  it('calls invalidate() when the DropStalk retraction timer finishes', async () => {
    vi.useFakeTimers();
    const store = createSpatialEntityStore({ selectedId: 'target-star' });

    const renderer = await ReactThreeTest.create(
      <SpatialEntityProvider store={store}>
        <CelestialEntity id="target-star" name="Target Star" position={[0, 0, 5]} />
      </SpatialEntityProvider>,
    );

    mockInvalidate.mockClear();

    await act(async () => {
      store.getState().setSelected(null);
    });

    mockInvalidate.mockClear();
    await act(async () => {
      vi.advanceTimersByTime(250);
    });

    expect(mockInvalidate).toHaveBeenCalled();

    await renderer.unmount();
    vi.useRealTimers();
  });

  it('scales bodyRadius by getCrossScaleSceneScale() during cross-scale body crossfade', async () => {
    const store = createSpatialEntityStore();
    const renderer = await ReactThreeTest.create(
      <SpatialEntityProvider store={store}>
        <CelestialEntity
          id="body-star"
          name="Body Star"
          position={[0, 0, 0]}
          bodyRadius={1}
          bodyMinPixelSize={24}
          bodyFadeRange={16}
        />
      </SpatialEntityProvider>,
      { width: 1280, height: 800 },
    );

    const nodeGroup = renderer.scene.find((node) => node.props.name === 'node-representation-body-star');
    expect(nodeGroup.instance).toBeInstanceOf(THREE.Group);

    await renderer.advanceFrames(1, 0.016);
    if (nodeGroup.instance instanceof THREE.Group) {
      expect(nodeGroup.instance.visible).toBe(false);
    }

    setCrossScaleSceneScale(0.04);
    await renderer.advanceFrames(1, 0.016);
    if (nodeGroup.instance instanceof THREE.Group) {
      expect(nodeGroup.instance.visible).toBe(true);
    }

    await renderer.unmount();
  });
});
