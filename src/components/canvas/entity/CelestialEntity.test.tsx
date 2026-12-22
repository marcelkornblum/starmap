import { StrictMode } from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import ReactThreeTest from '@react-three/test-renderer';
import { screen, render, act } from '@testing-library/react';
import * as THREE from 'three';
import { CelestialEntity } from './CelestialEntity';
import { areCelestialEntityPropsEqual } from './celestialEntityHelpers';
import { SpatialEntityProvider } from './SpatialEntityProvider';
import { createSpatialEntityStore } from './SpatialEntityStore';
import { CelestialOcclusionManager } from '../cartography/celestialOcclusionRegistry';
import { SafeHtmlPortalOutlet } from '../SafeHtml';
import {
  setCrossScaleSceneScale,
  resetCrossScaleSceneScale,
} from '../instrument/crossScaleVisualState';
import { SpatialFrameProvider } from '../instrument/SpatialFrameProvider';
import { MACRO_GALAXY_FRAME, GALACTIC_FRAME } from '../../../config/referenceFrames';
import { useActiveStarsStore } from '../../../stores/useActiveStarsStore';
import { useGalaxyApertureStore } from '../../../stores/useGalaxyApertureStore';
import { useNeighbourhoodIsmStore } from '../../../stores/useNeighbourhoodIsmStore';
import { getApertureActiveCutoff } from '../../../services/deviceTierService';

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

  it('renders EntityLabel for an active entity when aperture count <= 10', async () => {
    const store = createSpatialEntityStore();
    const { unmount: unmountOutlet } = render(<SafeHtmlPortalOutlet />);
    const apertureIds = new Set<string>(['star-1', 'star-2', 'star-3', 'star-4', 'target-star']);
    store.getState().setApertureIds(apertureIds);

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

  it('suppresses EntityLabel for an active entity when aperture count > 10', async () => {
    const store = createSpatialEntityStore();
    const { unmount: unmountOutlet } = render(<SafeHtmlPortalOutlet />);
    const ids = Array.from({ length: 11 }, (_, i) => `star-${i}`);
    ids.push('target-star');
    store.getState().setApertureIds(new Set(ids));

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

  it('keeps EntityLabel rendered when entity is selected even if aperture count > 10', async () => {
    const store = createSpatialEntityStore();
    const { unmount: unmountOutlet } = render(<SafeHtmlPortalOutlet />);
    const ids = Array.from({ length: 15 }, (_, i) => `star-${i}`);
    ids.push('target-star');
    store.getState().setApertureIds(new Set(ids));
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

  it('keeps EntityLabel rendered when entity is focused even if aperture count > 10', async () => {
    const store = createSpatialEntityStore();
    const { unmount: unmountOutlet } = render(<SafeHtmlPortalOutlet />);
    const ids = Array.from({ length: 20 }, (_, i) => `star-${i}`);
    ids.push('target-star');
    store.getState().setApertureIds(new Set(ids));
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
    store.getState().setApertureIds(new Set(['other-1', 'other-2']));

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

  it('respects stateOverride when provided', async () => {
    const store = createSpatialEntityStore();
    const { unmount: unmountOutlet } = render(<SafeHtmlPortalOutlet />);
    store.getState().setApertureIds(new Set(Array.from({ length: 15 }, (_, i) => `star-${i}`)));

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

    await renderer.unmount();
    unmountOutlet();
  });

  it('includes isIsmStructure entities in the > 10 active-label suppression count', async () => {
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
    store.getState().setApertureIds(new Set(ids));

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

  it('does not run useActiveStarsStore star-count aperture fallback in MACRO_GALAXY_FRAME', async () => {
    const store = createSpatialEntityStore();
    useActiveStarsStore.getState().setSummaries([
      {
        id: 'stale-star',
        name: 'Stale Star',
        x: 0,
        y: 0,
        z: 0,
        dist: 0,
        mag: 5,
        absmag: 4,
        spect: 'G2V',
        starCount: 1,
        planetCount: 0,
        hasHabitableCandidate: false,
        sectorId: 'sector_+000_+000_+000',
      },
    ]);

    const renderer = await ReactThreeTest.create(
      <SpatialFrameProvider frame={MACRO_GALAXY_FRAME}>
        <SpatialEntityProvider store={store}>
          <CelestialEntity
            id="galaxy-landmark"
            name="Galaxy Landmark"
            position={[0, 0, 0]}
          />
        </SpatialEntityProvider>
      </SpatialFrameProvider>,
    );

    expect(store.getState().apertureIds.has('galaxy-landmark')).toBe(false);

    await renderer.unmount();
    useActiveStarsStore.getState().clear();
  });

  it('forwards data prop to entity store and suppresses ISM activation in GALACTIC_FRAME when combined stars + ISM exceeds activeCutoff', async () => {
    const store = createSpatialEntityStore();
    const cutoff = getApertureActiveCutoff(0);
    const denseSummaries = Array.from({ length: cutoff + 5 }, (_, i) => ({
      id: `dense-star-${i}`,
      name: `Dense Star ${i}`,
      x: i + 1,
      y: 0,
      z: 0,
      dist: i + 1,
      mag: 5,
      absmag: 4,
      spect: 'G2V',
      starCount: 1,
      planetCount: 0,
      hasHabitableCandidate: false,
      sectorId: 'sector_+000_+000_+000',
    }));
    useActiveStarsStore.getState().setSummaries(denseSummaries);
    useNeighbourhoodIsmStore.getState().commitIsmSnapshot({
      rankedIsmCandidates: [],
      activeOrderedIsmIds: [],
      activeIsmSpatialEntities: [],
      pinnedIsmSpatialEntities: [],
      totalInApertureIsmCount: 1,
      focusPointPc: [0, 0, 0],
      apertureRadiusPc: 150,
      revision: 1,
    });

    const ismData = { isIsmStructure: true, reticleType: 'ism', radiusPc: 80 };
    const renderer = await ReactThreeTest.create(
      <SpatialFrameProvider frame={GALACTIC_FRAME}>
        <SpatialEntityProvider store={store}>
          <CelestialEntity
            id="ism-cavity-1"
            name="Local Cavity"
            position={[5, 0, 0]}
            classification="ism"
            data={ismData}
          />
        </SpatialEntityProvider>
      </SpatialFrameProvider>,
    );

    expect(store.getState().entities['ism-cavity-1']?.data).toEqual(ismData);
    expect(store.getState().apertureIds.has('ism-cavity-1')).toBe(false);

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

    await renderer.unmount();
    useActiveStarsStore.getState().clear();
    useNeighbourhoodIsmStore.getState().resetNeighbourhoodIsmStore();
  });

  it('enforces all-or-nothing cutoff by clearing apertureIds when mounting an ISM entity pushes combined count over activeCutoff', async () => {
    const store = createSpatialEntityStore();
    const cutoff = getApertureActiveCutoff(0);
    const fullIds = new Set(Array.from({ length: cutoff }, (_, i) => `existing-${i}`));
    for (let i = 0; i < cutoff; i++) {
      store.getState().registerEntity({
        id: `existing-${i}`,
        name: `Existing ${i}`,
        position: [1, 0, 0],
        classification: 'star',
      });
    }
    store.getState().setApertureIds(fullIds);

    useNeighbourhoodIsmStore.getState().commitIsmSnapshot({
      rankedIsmCandidates: [
        { id: 'ism-overflow', name: 'Overflow ISM', positionPc: [5, 0, 0], isLandmark: false },
      ],
      activeOrderedIsmIds: ['ism-overflow'],
      activeIsmSpatialEntities: [
        {
          id: 'ism-overflow',
          name: 'Overflow ISM',
          position: [5, 0, 0],
          classification: 'stellar-cluster',
          data: { isIsmStructure: true },
        },
      ],
      pinnedIsmSpatialEntities: [],
      totalInApertureIsmCount: 1,
      focusPointPc: [0, 0, 0],
      apertureRadiusPc: 50,
      revision: 1,
    });

    const renderer = await ReactThreeTest.create(
      <SpatialFrameProvider frame={GALACTIC_FRAME}>
        <SpatialEntityProvider store={store}>
          <CelestialEntity
            id="ism-overflow"
            name="Overflow ISM"
            position={[5, 0, 0]}
            data={{ isIsmStructure: true }}
          />
        </SpatialEntityProvider>
      </SpatialFrameProvider>,
    );

    expect(store.getState().apertureIds.has('ism-overflow')).toBe(false);
    expect(store.getState().apertureIds.size).toBe(0);

    await renderer.unmount();
    useNeighbourhoodIsmStore.getState().resetNeighbourhoodIsmStore();
  });

  it('enforces all-or-nothing cutoff by clearing apertureIds when mounting a late star pushes combined count over activeCutoff', async () => {
    const store = createSpatialEntityStore();
    const cutoff = getApertureActiveCutoff(0);
    const fullIds = new Set(Array.from({ length: cutoff }, (_, i) => `existing-${i}`));
    for (let i = 0; i < cutoff; i++) {
      store.getState().registerEntity({
        id: `existing-${i}`,
        name: `Existing ${i}`,
        position: [1, 0, 0],
        classification: 'star',
      });
    }
    store.getState().setApertureIds(fullIds);

    useActiveStarsStore.getState().setSummaries([
      {
        id: 'late-star',
        name: 'Late Star',
        x: 1,
        y: 0,
        z: 0,
        dist: 1,
        mag: 5,
        absmag: 4,
        spect: 'G2V',
        starCount: 1,
        planetCount: 0,
        hasHabitableCandidate: false,
        sectorId: 'sector_+000_+000_+000',
      },
    ]);

    const renderer = await ReactThreeTest.create(
      <SpatialFrameProvider frame={GALACTIC_FRAME}>
        <SpatialEntityProvider store={store}>
          <CelestialEntity
            id="late-star"
            name="Late Star"
            position={[1, 0, 0]}
            classification="star"
          />
        </SpatialEntityProvider>
      </SpatialFrameProvider>,
    );

    expect(store.getState().apertureIds.has('late-star')).toBe(false);
    expect(store.getState().apertureIds.size).toBe(0);

    await renderer.unmount();
    useActiveStarsStore.getState().clear();
  });
});

describe('CelestialEntity - Occlusion Lifecycle & Frame Loop Purity (AUD-103, AUD-105)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetCrossScaleSceneScale();
  });

  afterEach(() => {
    resetCrossScaleSceneScale();
    useGalaxyApertureStore.getState().resetGalaxyApertureStore();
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

  it('preserves pre-populated apertureIds membership across StrictMode and guards cross-store restore', async () => {
    const store = createSpatialEntityStore();
    const otherStore = createSpatialEntityStore();
    const { unmount: unmountOutlet } = render(<SafeHtmlPortalOutlet />);
    store.getState().setApertureIds(new Set(['strict-region']));
    useGalaxyApertureStore.getState().commitApertureSnapshot({
      rankedCandidates: [],
      activeOrderedIds: ['strict-region'],
      focusPointKpc: [0, 0, 0],
      apertureRadiusKpc: MACRO_GALAXY_FRAME.radius,
    });

    const renderer = await ReactThreeTest.create(
      <StrictMode>
        <SpatialFrameProvider frame={MACRO_GALAXY_FRAME}>
          <SpatialEntityProvider store={store}>
            <CelestialEntity
              id="strict-region"
              name="Strict Region"
              position={[0.1, 0.1, 0]}
              classification="nebula"
            />
          </SpatialEntityProvider>
        </SpatialFrameProvider>
      </StrictMode>,
    );

    expect(store.getState().apertureIds.has('strict-region')).toBe(true);
    expect(screen.queryByTestId('entity-label-inner-strict-region')?.getAttribute('data-state')).toBe(
      'active',
    );

    await ReactThreeTest.act(async () => {
      await renderer.update(
        <StrictMode>
          <SpatialFrameProvider frame={MACRO_GALAXY_FRAME}>
            <SpatialEntityProvider store={otherStore}>
              <CelestialEntity
                id="strict-region"
                name="Strict Region"
                position={[0.1, 0.1, 0]}
                classification="nebula"
              />
            </SpatialEntityProvider>
          </SpatialFrameProvider>
        </StrictMode>,
      );
    });

    expect(store.getState().apertureIds.has('strict-region')).toBe(false);
    expect(otherStore.getState().apertureIds.has('strict-region')).toBe(false);

    await renderer.unmount();
    unmountOutlet();
  });
});
