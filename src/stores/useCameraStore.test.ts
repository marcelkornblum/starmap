import { describe, it, expect, beforeEach } from 'vitest';
import {
  ALL_CANVAS_CLAMP_EDGES,
  useCameraStore,
  INITIAL_CAMERA_STATE,
  type PreSearchOrigin,
  type SavedGalaxyCameraPose,
} from './useCameraStore';
import {
  getPendingSpatialNavigationTarget,
  setPendingSpatialNavigationHref,
} from '../utils/spatialRoute';

describe('Camera Store: useCameraStore.ts', () => {
  beforeEach(() => {
    useCameraStore.getState().reset();
  });

  it('initializes with default perspective state', () => {
    const state = useCameraStore.getState();
    expect(state.mode).toBe('perspective');
    expect(state.isLocked).toBe(false);
    expect(state.activeCardinal).toBeNull();
    expect(state.pendingAxisRequest).toBeNull();
    expect(state.zoom).toBe(1.0);
    expect(state.recenterTick).toBe(0);
    expect(state.savedNeighbourhoodCamera).toBeNull();
    expect(state.savedGalaxyCamera).toBeNull();
    expect(state.lastNeighbourhoodSearch).toBe('');
    expect(state.pendingCenterSlug).toBeNull();
    expect(state.pendingSearchFrame).toBeNull();
    expect(state.inFlightFocusSlug).toBeUndefined();
    expect(state.canvasFocusedSlugs.size).toBe(0);
    expect(state.up).toEqual([0, 1, 0]);
    expect(state.preSearchOrigin).toBeNull();
    expect(state.pendingViewTransitionFocus).toBe(false);
  });

  it('updates projection mode with setMode', () => {
    useCameraStore.getState().setMode('orthographic');
    expect(useCameraStore.getState().mode).toBe('orthographic');

    useCameraStore.getState().setMode('perspective');
    expect(useCameraStore.getState().mode).toBe('perspective');
  });

  it('locks into orthographic projection when setLocked(true) is invoked', () => {
    useCameraStore.getState().setLocked(true);
    const state = useCameraStore.getState();
    expect(state.isLocked).toBe(true);
    expect(state.mode).toBe('orthographic');
  });

  it('restores perspective projection and clears cardinal when setLocked(false) is invoked', () => {
    useCameraStore.getState().setLocked(true);
    useCameraStore.getState().setActiveCardinal('top');

    useCameraStore.getState().setLocked(false);
    const state = useCameraStore.getState();
    expect(state.isLocked).toBe(false);
    expect(state.mode).toBe('perspective');
    expect(state.activeCardinal).toBeNull();
  });

  it('toggles lock state and projection mode cleanly', () => {
    useCameraStore.getState().toggleLock();
    expect(useCameraStore.getState().isLocked).toBe(true);
    expect(useCameraStore.getState().mode).toBe('orthographic');

    useCameraStore.getState().toggleLock();
    expect(useCameraStore.getState().isLocked).toBe(false);
    expect(useCameraStore.getState().mode).toBe('perspective');
  });

  it('queues and clears axis view requests', () => {
    useCameraStore.getState().requestAxisView('top');
    expect(useCameraStore.getState().pendingAxisRequest).toBe('top');

    useCameraStore.getState().clearAxisRequest();
    expect(useCameraStore.getState().pendingAxisRequest).toBeNull();
  });

  it('updates camera transform and derives focal distance correctly', () => {
    useCameraStore.getState().setCameraTransform([0, 0, 50], [0, 0, 0], 2.0);
    const state = useCameraStore.getState();
    expect(state.position).toEqual([0, 0, 50]);
    expect(state.target).toEqual([0, 0, 0]);
    expect(state.focalDistance).toBeCloseTo(50, 5);
    expect(state.zoom).toBe(2.0);
  });

  it('updates camera pose with setCameraPose including optional up vector', () => {
    useCameraStore.getState().setCameraPose({
      position: [10, 20, 30],
      target: [0, 0, 0],
      up: [0, 0, 1],
      zoom: 1.5,
    });
    const state = useCameraStore.getState();
    expect(state.position).toEqual([10, 20, 30]);
    expect(state.target).toEqual([0, 0, 0]);
    expect(state.up).toEqual([0, 0, 1]);
    expect(state.zoom).toBe(1.5);
  });

  it('increments recenterTick via triggerRecenter', () => {
    expect(useCameraStore.getState().recenterTick).toBe(0);
    useCameraStore.getState().triggerRecenter();
    expect(useCameraStore.getState().recenterTick).toBe(1);
    useCameraStore.getState().triggerRecenter();
    expect(useCameraStore.getState().recenterTick).toBe(2);
  });

  it('tracks savedNeighbourhoodCamera, lastNeighbourhoodSearch, and pendingCenterSlug', () => {
    const savedPose = {
      position: [1, 2, 3] as [number, number, number],
      target: [0, 0, 0] as [number, number, number],
      up: [0, 1, 0] as [number, number, number],
      zoom: 1,
      focalDistance: 3,
      centerKey: 'sol',
    };
    useCameraStore.getState().setSavedNeighbourhoodCamera(savedPose);
    expect(useCameraStore.getState().savedNeighbourhoodCamera).toEqual(savedPose);

    useCameraStore.getState().setLastNeighbourhoodSearch('?q=sol');
    expect(useCameraStore.getState().lastNeighbourhoodSearch).toBe('?q=sol');

    useCameraStore.getState().setPendingCenterSlug('tau-ceti');
    expect(useCameraStore.getState().pendingCenterSlug).toBe('tau-ceti');

    useCameraStore.getState().recordCanvasFocus('tau-ceti');
    expect(useCameraStore.getState().canvasFocusedSlugs.has('tau-ceti')).toBe(true);

    useCameraStore.getState().clearCanvasFocus();
    expect(useCameraStore.getState().canvasFocusedSlugs.size).toBe(0);
  });

  it('tracks savedGalaxyCamera independently from savedNeighbourhoodCamera and clears on reset()', () => {
    const neighbourhoodPose = {
      position: [1, 2, 3] as [number, number, number],
      target: [0, 0, 0] as [number, number, number],
      up: [0, 0, 1] as [number, number, number],
      zoom: 1,
      focalDistance: 3.74,
      centerKey: '0,0,0',
    };
    const galaxyPose: SavedGalaxyCameraPose = {
      position: [-3.8, -24, 12],
      target: [4.2, 0, 0],
      up: [0, 0, 1],
      zoom: 1.1,
      focalDistance: 28,
    };

    useCameraStore.getState().setSavedNeighbourhoodCamera(neighbourhoodPose);
    useCameraStore.getState().setSavedGalaxyCamera(galaxyPose);

    expect(useCameraStore.getState().savedGalaxyCamera).toEqual(galaxyPose);
    expect(useCameraStore.getState().savedNeighbourhoodCamera).toEqual(neighbourhoodPose);

    useCameraStore.getState().setSavedNeighbourhoodCamera(null);
    expect(useCameraStore.getState().savedGalaxyCamera).toEqual(galaxyPose);

    useCameraStore.getState().setSavedGalaxyCamera(null);
    expect(useCameraStore.getState().savedGalaxyCamera).toBeNull();

    useCameraStore.getState().setSavedGalaxyCamera(galaxyPose);
    useCameraStore.getState().reset();
    expect(useCameraStore.getState().savedGalaxyCamera).toBeNull();
  });

  it('guarantees setter idempotency without triggering store subscribers on unchanged values', () => {
    let notifications = 0;
    const unsub = useCameraStore.subscribe(() => {
      notifications++;
    });

    useCameraStore.getState().setMode('perspective'); // already 'perspective'
    expect(notifications).toBe(0);

    useCameraStore.getState().setActiveCardinal(null); // already null
    expect(notifications).toBe(0);

    useCameraStore.getState().setLastNeighbourhoodSearch(''); // already ''
    expect(notifications).toBe(0);

    useCameraStore.getState().setPendingCenterSlug(null); // already null
    expect(notifications).toBe(0);

    useCameraStore.getState().clearCanvasFocus(); // already empty
    expect(notifications).toBe(0);

    // Now change values:
    useCameraStore.getState().setMode('orthographic');
    expect(notifications).toBe(1);

    // Setting same value again should be a no-op
    useCameraStore.getState().setMode('orthographic');
    expect(notifications).toBe(1);

    useCameraStore.getState().setActiveCardinal('top');
    expect(notifications).toBe(2);
    useCameraStore.getState().setActiveCardinal('top');
    expect(notifications).toBe(2);

    useCameraStore.getState().setLastNeighbourhoodSearch('?q=test');
    expect(notifications).toBe(3);
    useCameraStore.getState().setLastNeighbourhoodSearch('?q=test');
    expect(notifications).toBe(3);

    useCameraStore.getState().setPendingCenterSlug('sol');
    expect(notifications).toBe(4);
    useCameraStore.getState().setPendingCenterSlug('sol');
    expect(notifications).toBe(4);

    unsub();
  });

  it('supports recordCanvasFocus with arrays and avoids notifications on duplicate slugs', () => {
    let notifications = 0;
    const unsub = useCameraStore.subscribe(() => {
      notifications++;
    });

    // Recording an array of multiple new slugs should trigger exactly ONE notification
    useCameraStore.getState().recordCanvasFocus(['sol', 'sirius', 'vega']);
    expect(notifications).toBe(1);
    expect(useCameraStore.getState().canvasFocusedSlugs.has('sol')).toBe(true);
    expect(useCameraStore.getState().canvasFocusedSlugs.has('sirius')).toBe(true);
    expect(useCameraStore.getState().canvasFocusedSlugs.has('vega')).toBe(true);

    // Recording already-present slugs (single or array) triggers ZERO notifications
    useCameraStore.getState().recordCanvasFocus('sol');
    expect(notifications).toBe(1);

    useCameraStore.getState().recordCanvasFocus(['sol', 'vega']);
    expect(notifications).toBe(1);

    // Clearing canvas focus
    useCameraStore.getState().clearCanvasFocus();
    expect(notifications).toBe(2);
    expect(useCameraStore.getState().canvasFocusedSlugs.size).toBe(0);

    // Clearing again is an idempotent no-op
    useCameraStore.getState().clearCanvasFocus();
    expect(notifications).toBe(2);

    unsub();
  });

  it('resets to initial state with reset', () => {
    useCameraStore.getState().setLocked(true);
    useCameraStore.getState().requestAxisView('front');
    useCameraStore.getState().triggerRecenter();
    useCameraStore.getState().reset();

    expect(useCameraStore.getState()).toEqual(expect.objectContaining(INITIAL_CAMERA_STATE));
  });

  describe('Camera Presets & Action Dispatchers', () => {
    it('queues preset requests via applyPreset', () => {
      useCameraStore.getState().applyPreset('top-down');
      expect(useCameraStore.getState().pendingPresetRequest).toBe('top-down');

      useCameraStore.getState().clearPresetRequest();
      expect(useCameraStore.getState().pendingPresetRequest).toBeNull();

      useCameraStore.getState().applyPreset('reset');
      expect(useCameraStore.getState().pendingPresetRequest).toBe('reset');

      useCameraStore.getState().applyPreset('orbital-lock');
      expect(useCameraStore.getState().pendingPresetRequest).toBe('orbital-lock');

      useCameraStore.getState().applyPreset('radial');
      expect(useCameraStore.getState().pendingPresetRequest).toBe('radial');

      useCameraStore.getState().applyPreset('reset-zoom');
      expect(useCameraStore.getState().pendingPresetRequest).toBe('reset-zoom');

      useCameraStore.getState().applyPreset('reset-position');
      expect(useCameraStore.getState().pendingPresetRequest).toBe('reset-position');
    });

    it('exposes dedicated convenience action dispatchers for presets', () => {
      useCameraStore.getState().setTopDownView();
      expect(useCameraStore.getState().pendingPresetRequest).toBe('top-down');

      useCameraStore.getState().resetView();
      expect(useCameraStore.getState().pendingPresetRequest).toBe('reset');

      useCameraStore.getState().setOrbitalLockView();
      expect(useCameraStore.getState().pendingPresetRequest).toBe('orbital-lock');

      useCameraStore.getState().setRadialView();
      expect(useCameraStore.getState().pendingPresetRequest).toBe('radial');

      useCameraStore.getState().resetZoom();
      expect(useCameraStore.getState().pendingPresetRequest).toBe('reset-zoom');

      useCameraStore.getState().resetPosition();
      expect(useCameraStore.getState().pendingPresetRequest).toBe('reset-position');
    });

    it('focusFromSearch clears canvasFocusedSlugs, sets pendingCenterSlug, resets inFlightFocusSlug, and increments recenterTick in a single store notification', () => {
      useCameraStore.getState().recordCanvasFocus('sol');
      useCameraStore.getState().setInFlightFocusSlug('alpha-centauri');
      expect(useCameraStore.getState().canvasFocusedSlugs.has('sol')).toBe(true);
      expect(useCameraStore.getState().inFlightFocusSlug).toBe('alpha-centauri');

      let notifications = 0;
      const unsubscribe = useCameraStore.subscribe(() => {
        notifications++;
      });

      useCameraStore.getState().focusFromSearch('sirius');
      unsubscribe();

      const state = useCameraStore.getState();
      expect(notifications).toBe(1);
      expect(state.canvasFocusedSlugs.size).toBe(0);
      expect(state.pendingCenterSlug).toBe('sirius');
      expect(state.inFlightFocusSlug).toBeUndefined();
      expect(state.recenterTick).toBe(1);
    });

    it('manages inFlightFocusSlug and resets it cleanly on reset()', () => {
      useCameraStore.getState().setInFlightFocusSlug('vega');
      expect(useCameraStore.getState().inFlightFocusSlug).toBe('vega');

      useCameraStore.getState().setInFlightFocusSlug(null);
      expect(useCameraStore.getState().inFlightFocusSlug).toBeNull();

      useCameraStore.getState().setInFlightFocusSlug('altair');
      expect(useCameraStore.getState().inFlightFocusSlug).toBe('altair');

      useCameraStore.getState().reset();
      expect(useCameraStore.getState().inFlightFocusSlug).toBeUndefined();
    });

    it('queues, increments tick, clears idempotently, and resets pendingSearchFrame', () => {
      expect(useCameraStore.getState().pendingSearchFrame).toBeNull();

      useCameraStore.getState().requestSearchFrame([12, -4, 6], 42);
      const first = useCameraStore.getState().pendingSearchFrame;
      expect(first).toEqual({
        target: [12, -4, 6],
        distance: 42,
        tick: 1,
      });

      useCameraStore.getState().clearSearchFrame();
      expect(useCameraStore.getState().pendingSearchFrame).toBeNull();

      let notifications = 0;
      const unsub = useCameraStore.subscribe(() => {
        notifications++;
      });
      useCameraStore.getState().clearSearchFrame();
      expect(notifications).toBe(0);
      unsub();

      useCameraStore.getState().requestSearchFrame([1, 2, 3], 18);
      expect(useCameraStore.getState().pendingSearchFrame?.tick).toBe(2);

      useCameraStore.getState().reset();
      expect(useCameraStore.getState().pendingSearchFrame).toBeNull();
    });

    it('stores optional direction, up, and unlockOrthographic metadata on pendingSearchFrame', () => {
      const direction: [number, number, number] = [-0.6, -0.8, 0];
      const up: [number, number, number] = [0, 0, 1];

      useCameraStore.getState().requestSearchFrame([4, 5, 6], 25, {
        direction,
        up,
        unlockOrthographic: true,
      });

      const pending = useCameraStore.getState().pendingSearchFrame;
      expect(pending).toEqual({
        target: [4, 5, 6],
        distance: 25,
        direction: [-0.6, -0.8, 0],
        up: [0, 0, 1],
        unlockOrthographic: true,
        tick: 1,
      });
      expect(pending?.direction).not.toBe(direction);
      expect(pending?.up).not.toBe(up);

      useCameraStore.getState().requestSearchFrame([1, 2, 3], 10, {
        unlockOrthographic: false,
      });
      expect(useCameraStore.getState().pendingSearchFrame).toEqual({
        target: [1, 2, 3],
        distance: 10,
        unlockOrthographic: false,
        tick: 2,
      });
    });

    it('skips incrementing recenterTick when focusFromSearch is called with triggerRecenter: false', () => {
      useCameraStore.getState().focusFromSearch('earth', { triggerRecenter: false });
      let state = useCameraStore.getState();
      expect(state.pendingCenterSlug).toBe('earth');
      expect(state.recenterTick).toBe(0);

      useCameraStore.getState().focusFromSearch('mars', { triggerRecenter: true });
      state = useCameraStore.getState();
      expect(state.pendingCenterSlug).toBe('mars');
      expect(state.recenterTick).toBe(1);
    });

    it('manages preSearchOrigin, pendingViewTransitionFocus, and clears pending spatial href on reset', () => {
      expect(useCameraStore.getState().consumeSearchFocusForViewTransition()).toBe(false);

      useCameraStore.getState().markSearchFocusForViewTransition();
      expect(useCameraStore.getState().pendingViewTransitionFocus).toBe(true);
      expect(useCameraStore.getState().consumeSearchFocusForViewTransition()).toBe(true);
      expect(useCameraStore.getState().pendingViewTransitionFocus).toBe(false);
      expect(useCameraStore.getState().consumeSearchFocusForViewTransition()).toBe(false);

      const origin: PreSearchOrigin = {
        pathname: '/neighbourhood',
        search: '?layer=canon-project-hail-mary',
        target: [1, -2, 3],
        distance: 42,
      };
      useCameraStore.getState().setPreSearchOrigin(origin);
      expect(useCameraStore.getState().preSearchOrigin).toEqual(origin);

      const upSource: [number, number, number] = [0.2, 0.8, 0.5];
      const originWithUp: PreSearchOrigin = {
        pathname: '/discover',
        search: '?layer=overlay-orion',
        target: [4, 5, 6],
        distance: 35,
        up: upSource,
      };
      useCameraStore.getState().setPreSearchOrigin(originWithUp);
      expect(useCameraStore.getState().preSearchOrigin).toEqual(originWithUp);
      expect(useCameraStore.getState().preSearchOrigin?.up).not.toBe(upSource);

      useCameraStore.getState().clearPreSearchOrigin();
      expect(useCameraStore.getState().preSearchOrigin).toBeNull();

      useCameraStore.getState().setPreSearchOrigin(origin);
      useCameraStore.getState().markSearchFocusForViewTransition();
      setPendingSpatialNavigationHref('/system/sol');
      expect(getPendingSpatialNavigationTarget()).toEqual({
        scope: 'system',
        targetId: 'sol',
        workspace: 'map',
      });

      useCameraStore.getState().reset();
      expect(useCameraStore.getState().preSearchOrigin).toBeNull();
      expect(useCameraStore.getState().pendingViewTransitionFocus).toBe(false);
      expect(getPendingSpatialNavigationTarget()).toBeNull();
    });

    it('preserves unchanged target and position tuple references across setCameraTransform / setCameraPose', () => {
      useCameraStore.getState().setCameraTransform([0, 0, 10], [1, 2, 3]);
      const firstTargetRef = useCameraStore.getState().target;

      useCameraStore.getState().setCameraTransform([4, 5, 10], [1, 2, 3]);
      expect(useCameraStore.getState().target).toBe(firstTargetRef);

      const firstPosRef = useCameraStore.getState().position;
      useCameraStore.getState().setCameraPose({ position: [4, 5, 10], target: [1, 2, 3] });
      expect(useCameraStore.getState().position).toBe(firstPosRef);
      expect(useCameraStore.getState().target).toBe(firstTargetRef);
    });

    it('manages triggerClampBump guards, impulse fallback, monotonic seq, and reset()', () => {
      expect(useCameraStore.getState().clampBump).toBeNull();

      // Empty edges guard: no-op
      useCameraStore.getState().triggerClampBump([], 'pan', 0.5);
      expect(useCameraStore.getState().clampBump).toBeNull();

      // Valid edges + positive finite impulse -> seq 1
      useCameraStore.getState().triggerClampBump(['left', 'top'], 'pan', 0.6);
      expect(useCameraStore.getState().clampBump).toEqual({
        edges: ['left', 'top'],
        reason: 'pan',
        impulse: 0.6,
        seq: 1,
      });

      // Non-finite and non-positive impulse values fall back to 1 and increment seq monotonically
      useCameraStore.getState().triggerClampBump(ALL_CANVAS_CLAMP_EDGES, 'zoom-out', Number.NaN);
      expect(useCameraStore.getState().clampBump).toEqual({
        edges: [...ALL_CANVAS_CLAMP_EDGES],
        reason: 'zoom-out',
        impulse: 1,
        seq: 2,
      });

      useCameraStore.getState().triggerClampBump(['right'], 'pan', Number.POSITIVE_INFINITY);
      expect(useCameraStore.getState().clampBump?.impulse).toBe(1);
      expect(useCameraStore.getState().clampBump?.seq).toBe(3);

      useCameraStore.getState().triggerClampBump(['bottom'], 'pan', 0);
      expect(useCameraStore.getState().clampBump?.impulse).toBe(1);
      expect(useCameraStore.getState().clampBump?.seq).toBe(4);

      useCameraStore.getState().triggerClampBump(['left'], 'pan', -2);
      expect(useCameraStore.getState().clampBump?.impulse).toBe(1);
      expect(useCameraStore.getState().clampBump?.seq).toBe(5);

      // reset() clears clampBump and resets seq counter
      useCameraStore.getState().reset();
      expect(useCameraStore.getState().clampBump).toBeNull();

      useCameraStore.getState().triggerClampBump(['top'], 'zoom-out');
      expect(useCameraStore.getState().clampBump).toEqual({
        edges: ['top'],
        reason: 'zoom-out',
        impulse: 1,
        seq: 1,
      });
    });
  });
});
