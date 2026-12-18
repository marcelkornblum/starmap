import { describe, it, expect, beforeEach, vi } from 'vitest';
import {
  useCanvasStageStore,
  type CanvasStageData,
} from './useCanvasStageStore';
import {
  getStageCallbacks,
  setStageCallbacks,
} from './canvasStageCallbacks';

describe('useCanvasStageStore', () => {
  beforeEach(() => {
    useCanvasStageStore.getState().resetCanvasStageStore();
  });

  it('initialises with default stage state and empty callbacks', () => {
    const state = useCanvasStageStore.getState();
    expect(state.isRootCanvasMounted).toBe(false);
    expect(state.activeSlotCount).toBe(0);
    expect(state.stageProps).toBeNull();
    expect(getStageCallbacks()).toEqual({});
  });

  it('updates mounted status and slot counts correctly', () => {
    const store = useCanvasStageStore.getState();
    store.setRootCanvasMounted(true);
    expect(useCanvasStageStore.getState().isRootCanvasMounted).toBe(true);

    store.mountSlot();
    store.mountSlot();
    expect(useCanvasStageStore.getState().activeSlotCount).toBe(2);

    store.unmountSlot();
    expect(useCanvasStageStore.getState().activeSlotCount).toBe(1);

    store.unmountSlot();
    store.unmountSlot();
    expect(useCanvasStageStore.getState().activeSlotCount).toBe(0);
  });

  it('stores strictly serialisable stageProps and strips callback functions and unknown fields', () => {
    const onInspect = vi.fn();
    const onSelect = vi.fn();

    const rawPropsWithFunctions = {
      scope: 'neighbourhood' as const,
      targetId: 'sol',
      centerId: 'sol',
      centerCoordinates: [0, 0, 0] as const,
      cameraDistance: 100,
      testId: 'custom-id',
      isRootHost: false,
      cameraState: { unused: true },
      onInspect,
      onSelect,
    };

    useCanvasStageStore.getState().setStageProps(rawPropsWithFunctions);

    const stageProps = useCanvasStageStore.getState().stageProps;
    expect(stageProps).not.toBeNull();
    expect(stageProps?.scope).toBe('neighbourhood');
    expect(stageProps?.targetId).toBe('sol');
    expect(stageProps?.centerId).toBe('sol');
    expect(stageProps?.cameraDistance).toBe(100);

    // Assert callbacks, host flags, and deleted cameraState are stripped from stageProps
    expect('onInspect' in (stageProps ?? {})).toBe(false);
    expect('onSelect' in (stageProps ?? {})).toBe(false);
    expect('isRootHost' in (stageProps ?? {})).toBe(false);
    expect('testId' in (stageProps ?? {})).toBe(false);
    expect('cameraState' in (stageProps ?? {})).toBe(false);

    // Verify strict serialisability
    const serialised = JSON.stringify(stageProps);
    const parsed = JSON.parse(serialised) as CanvasStageData;
    expect(parsed).toEqual(stageProps);
  });

  it('clears stageProps and resets callbacks on clearStageProps and resetCanvasStageStore', () => {
    setStageCallbacks({ onInspect: vi.fn(), onSelect: vi.fn() });
    useCanvasStageStore.getState().setStageProps({ scope: 'system', targetId: 'tau-ceti' });

    useCanvasStageStore.getState().clearStageProps();
    expect(useCanvasStageStore.getState().stageProps).toBeNull();
    expect(getStageCallbacks()).toEqual({});

    setStageCallbacks({ onInspect: vi.fn() });
    useCanvasStageStore.getState().setRootCanvasMounted(true);
    useCanvasStageStore.getState().resetCanvasStageStore();
    expect(useCanvasStageStore.getState().isRootCanvasMounted).toBe(false);
    expect(getStageCallbacks()).toEqual({});
  });

  it('updates stageProps when selectedEntities keep the same IDs and length but change position, name, classification, or spectralType', () => {
    const initialProps: CanvasStageData = {
      scope: 'neighbourhood',
      targetId: 'target-alpha',
      selectedEntities: [
        {
          id: 'target-alpha',
          name: 'Target Alpha',
          position: [0, 0, 0],
          classification: 'stellar-system',
          spectralType: 'G2V',
        },
      ],
    };

    useCanvasStageStore.getState().setStageProps(initialProps);
    const firstCommitted = useCanvasStageStore.getState().stageProps;
    expect(firstCommitted?.selectedEntities?.[0]?.position).toEqual([0, 0, 0]);

    // Upgraded position with identical ID and length must update stageProps
    useCanvasStageStore.getState().setStageProps({
      ...initialProps,
      selectedEntities: [
        {
          id: 'target-alpha',
          name: 'Target Alpha',
          position: [3.19, 151.36, 19.68],
          classification: 'stellar-system',
          spectralType: 'G2V',
        },
      ],
    });
    const afterPositionUpdate = useCanvasStageStore.getState().stageProps;
    expect(afterPositionUpdate).not.toBe(firstCommitted);
    expect(afterPositionUpdate?.selectedEntities?.[0]?.position).toEqual([3.19, 151.36, 19.68]);

    // Updated spectralType must update stageProps
    useCanvasStageStore.getState().setStageProps({
      ...initialProps,
      selectedEntities: [
        {
          id: 'target-alpha',
          name: 'Target Alpha',
          position: [3.19, 151.36, 19.68],
          classification: 'stellar-system',
          spectralType: 'K1V',
        },
      ],
    });
    const afterSpectralUpdate = useCanvasStageStore.getState().stageProps;
    expect(afterSpectralUpdate).not.toBe(afterPositionUpdate);
    expect(afterSpectralUpdate?.selectedEntities?.[0]?.spectralType).toBe('K1V');

    // Updated name must update stageProps
    useCanvasStageStore.getState().setStageProps({
      ...initialProps,
      selectedEntities: [
        {
          id: 'target-alpha',
          name: 'Target Alpha Upgraded',
          position: [3.19, 151.36, 19.68],
          classification: 'stellar-system',
          spectralType: 'K1V',
        },
      ],
    });
    const afterNameUpdate = useCanvasStageStore.getState().stageProps;
    expect(afterNameUpdate).not.toBe(afterSpectralUpdate);
    expect(afterNameUpdate?.selectedEntities?.[0]?.name).toBe('Target Alpha Upgraded');

    // Updated classification must update stageProps
    useCanvasStageStore.getState().setStageProps({
      ...initialProps,
      selectedEntities: [
        {
          id: 'target-alpha',
          name: 'Target Alpha Upgraded',
          position: [3.19, 151.36, 19.68],
          classification: 'star',
          spectralType: 'K1V',
        },
      ],
    });
    const afterClassificationUpdate = useCanvasStageStore.getState().stageProps;
    expect(afterClassificationUpdate).not.toBe(afterNameUpdate);
    expect(afterClassificationUpdate?.selectedEntities?.[0]?.classification).toBe('star');

    // Identical entity summaries in a new array reference must remain a no-op
    useCanvasStageStore.getState().setStageProps({
      ...initialProps,
      selectedEntities: [
        {
          id: 'target-alpha',
          name: 'Target Alpha Upgraded',
          position: [3.19, 151.36, 19.68],
          classification: 'star',
          spectralType: 'K1V',
        },
      ],
    });
    expect(useCanvasStageStore.getState().stageProps).toBe(afterClassificationUpdate);
  });

  it('stores and compares optional poseMode on stageProps cleanly', () => {
    useCanvasStageStore.getState().setStageProps({
      scope: 'galaxy',
      poseMode: 'landing',
    });
    const first = useCanvasStageStore.getState().stageProps;
    expect(first?.poseMode).toBe('landing');

    useCanvasStageStore.getState().setStageProps({
      scope: 'galaxy',
      poseMode: 'landing',
    });
    expect(useCanvasStageStore.getState().stageProps).toBe(first);

    useCanvasStageStore.getState().setStageProps({
      scope: 'galaxy',
      poseMode: 'solar-quadrant',
    });
    const updated = useCanvasStageStore.getState().stageProps;
    expect(updated).not.toBe(first);
    expect(updated?.poseMode).toBe('solar-quadrant');
  });
});
