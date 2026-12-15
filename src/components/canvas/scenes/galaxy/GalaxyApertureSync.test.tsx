import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import ReactThreeTest from '@react-three/test-renderer';
import { MACRO_GALAXY_FRAME } from '../../../../config/referenceFrames';
import { useActiveStarsStore } from '../../../../stores/useActiveStarsStore';
import type { GalaxyRegionRecord } from '../../../../types/galaxyField';
import { createSpatialEntityStore, SpatialEntityProvider } from '../../entity';
import { SpatialFrameProvider } from '../../instrument';
import { GalaxyApertureSync } from './GalaxyApertureSync';

function makeRegion(
  overrides: Partial<GalaxyRegionRecord> & Pick<GalaxyRegionRecord, 'id' | 'name' | 'kind'>,
): GalaxyRegionRecord {
  return {
    slug: overrides.slug ?? overrides.id,
    positionKpc: [0, 0, 0],
    galactocentricRadiusKpc: 8.178,
    heliocentricDistanceKpc: 0,
    confidence: 'confirmed',
    regime: 'empirical',
    provenance: 'Test provenance',
    summary: 'Test summary',
    ...overrides,
  };
}

describe('GalaxyApertureSync', () => {
  beforeEach(() => {
    useActiveStarsStore.getState().clear();
  });

  afterEach(() => {
    useActiveStarsStore.getState().clear();
  });

  it('evaluates 1:N sphere–ellipsoid overlap, quantises at 0.02 kpc, and ignores useActiveStarsStore cutoffs', async () => {
    // Set useActiveStarsStore to unhydrated state to prove complete decoupling
    useActiveStarsStore.getState().setHydrating();

    const regions: GalaxyRegionRecord[] = [
      makeRegion({
        id: 'origin-node',
        name: 'Origin Node',
        kind: 'origin',
        positionKpc: [0.004, 0, 0],
      }),
      makeRegion({
        id: 'extended-cloud',
        name: 'Extended Cloud',
        kind: 'cloud',
        // Anchor is 20 kpc away (outside point aperture), but second hull overlaps focusPoint [0, 0, 0]
        positionKpc: [20, 0, 0],
        hulls: [
          {
            id: 'hull-far',
            positionKpc: [20, 0, 0],
            semiAxesKpc: [1, 1, 0.5],
            yawDeg: 0,
            renderHull: true,
          },
          {
            id: 'hull-near',
            positionKpc: [3.5, 0, 0],
            semiAxesKpc: [2, 1, 0.5],
            yawDeg: 0,
            renderHull: true,
          },
        ],
      }),
      makeRegion({
        id: 'distant-bubble',
        name: 'Distant Bubble',
        kind: 'bubble',
        positionKpc: [40, 0, 0],
        hulls: [
          {
            id: 'hull-distant',
            positionKpc: [40, 0, 0],
            semiAxesKpc: [1, 1, 0.5],
            yawDeg: 0,
            renderHull: true,
          },
        ],
      }),
    ];

    const store = createSpatialEntityStore();
    const setApertureIdsSpy = vi.spyOn(store.getState(), 'setApertureIds');
    const setApertureFrameSpy = vi.spyOn(store.getState(), 'setApertureFrame');

    const renderer = await ReactThreeTest.create(
      <SpatialFrameProvider frame={MACRO_GALAXY_FRAME} focusPoint={[0.011, -0.009, 0.031]} lockToFocusPoint={false}>
        <SpatialEntityProvider store={store}>
          <GalaxyApertureSync regions={regions} />
        </SpatialEntityProvider>
      </SpatialFrameProvider>,
    );

    await renderer.advanceFrames(1, 0.016);

    expect(store.getState().apertureIds.has('origin-node')).toBe(true);
    expect(store.getState().apertureIds.has('extended-cloud')).toBe(true);
    expect(store.getState().apertureIds.has('distant-bubble')).toBe(false);
    expect(store.getState().apertureCenter).toEqual([0.02, 0, 0.04]);
    expect(store.getState().apertureRadius).not.toBeNull();
    expect(setApertureIdsSpy).toHaveBeenCalledTimes(1);
    expect(setApertureFrameSpy).toHaveBeenCalledTimes(1);

    // Steady-state frames with identical quantised key and regions must not re-commit
    await renderer.advanceFrames(3, 0.016);
    expect(setApertureIdsSpy).toHaveBeenCalledTimes(1);
    expect(setApertureFrameSpy).toHaveBeenCalledTimes(1);

    // Updating regions prop triggers re-evaluation even when focusPoint/apertureRadius are unchanged
    const updatedRegions: GalaxyRegionRecord[] = [
      ...regions,
      makeRegion({
        id: 'new-near-arm',
        name: 'New Near Arm',
        kind: 'arm',
        positionKpc: [0.5, 0, 0],
      }),
    ];

    await renderer.update(
      <SpatialFrameProvider frame={MACRO_GALAXY_FRAME} focusPoint={[0.011, -0.009, 0.031]} lockToFocusPoint={false}>
        <SpatialEntityProvider store={store}>
          <GalaxyApertureSync regions={updatedRegions} />
        </SpatialEntityProvider>
      </SpatialFrameProvider>,
    );
    await renderer.advanceFrames(1, 0.016);

    expect(store.getState().apertureIds.has('new-near-arm')).toBe(true);
    expect(setApertureIdsSpy).toHaveBeenCalledTimes(2);
    // Quantised frame did not change, so setApertureFrame is not called again
    expect(setApertureFrameSpy).toHaveBeenCalledTimes(1);

    await renderer.unmount();
  });

  it('re-evaluates when quantised focusPoint crosses a 0.02 kpc step and skips commit when apertureIds are unchanged', async () => {
    const regions: GalaxyRegionRecord[] = [
      makeRegion({
        id: 'origin-node',
        name: 'Origin Node',
        kind: 'origin',
        positionKpc: [0, 0, 0],
      }),
    ];

    const store = createSpatialEntityStore();
    const setApertureIdsSpy = vi.spyOn(store.getState(), 'setApertureIds');
    const setApertureFrameSpy = vi.spyOn(store.getState(), 'setApertureFrame');

    const renderer = await ReactThreeTest.create(
      <SpatialFrameProvider frame={MACRO_GALAXY_FRAME} focusPoint={[0, 0, 0]} lockToFocusPoint={false}>
        <SpatialEntityProvider store={store}>
          <GalaxyApertureSync regions={regions} />
        </SpatialEntityProvider>
      </SpatialFrameProvider>,
    );

    await renderer.advanceFrames(1, 0.016);
    expect(setApertureIdsSpy).toHaveBeenCalledTimes(1);
    expect(setApertureFrameSpy).toHaveBeenCalledTimes(1);

    // Move focusPoint by 0.02 kpc while origin-node remains inside aperture
    await renderer.update(
      <SpatialFrameProvider frame={MACRO_GALAXY_FRAME} focusPoint={[0.02, 0, 0]} lockToFocusPoint={false}>
        <SpatialEntityProvider store={store}>
          <GalaxyApertureSync regions={regions} />
        </SpatialEntityProvider>
      </SpatialFrameProvider>,
    );
    await renderer.advanceFrames(1, 0.016);

    expect(store.getState().apertureCenter).toEqual([0.02, 0, 0]);
    expect(setApertureFrameSpy).toHaveBeenCalledTimes(2);
    // Membership did not change, so setApertureIds must not be called again
    expect(setApertureIdsSpy).toHaveBeenCalledTimes(1);

    await renderer.unmount();
  });
});
