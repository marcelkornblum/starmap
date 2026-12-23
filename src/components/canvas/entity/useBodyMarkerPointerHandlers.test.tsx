import React, { useLayoutEffect } from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, renderHook, act } from '@testing-library/react';
import type { ThreeEvent } from '@react-three/fiber';
import { resetCoarsePointerForTesting } from '../engineConfig';
import {
  consumeEntityPointerActive,
  resetEntityPointersForTesting,
  resetHoveredMarkersForTesting,
} from './bodyMarkerHelpers';
import { useBodyMarkerPointerHandlers } from './useBodyMarkerPointerHandlers';

function makePointerEvent(overrides: Record<string, unknown> = {}): ThreeEvent<PointerEvent> {
  return {
    stopPropagation: vi.fn(),
    clientX: 100,
    clientY: 100,
    pointerType: 'mouse',
    buttons: 0,
    ...overrides,
  } as unknown as ThreeEvent<PointerEvent>;
}

function makeMouseEvent(overrides: Record<string, unknown> = {}): ThreeEvent<MouseEvent> {
  return {
    stopPropagation: vi.fn(),
    clientX: 100,
    clientY: 100,
    ...overrides,
  } as unknown as ThreeEvent<MouseEvent>;
}

describe('useBodyMarkerPointerHandlers', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetCoarsePointerForTesting();
    resetEntityPointersForTesting();
    resetHoveredMarkersForTesting();
    document.body.style.cursor = 'auto';
  });

  afterEach(() => {
    vi.restoreAllMocks();
    resetCoarsePointerForTesting();
    resetEntityPointersForTesting();
    resetHoveredMarkersForTesting();
    document.body.style.cursor = 'auto';
  });

  it('invokes onTouchDetected on touch pointerDown, tracks active pointer, and respects tap slop', () => {
    const onTouchDetected = vi.fn();
    const onClick = vi.fn();
    const { result } = renderHook(() =>
      useBodyMarkerPointerHandlers({
        id: 'sol',
        interactive: true,
        onTouchDetected,
        onClick,
      }),
    );

    act(() => {
      result.current.handlePointerDown(
        makePointerEvent({ pointerId: 11, pointerType: 'touch', clientX: 50, clientY: 50 }),
      );
    });
    expect(onTouchDetected).toHaveBeenCalledTimes(1);
    expect(consumeEntityPointerActive(11)).toBe(true);

    act(() => {
      result.current.handlePointerUp(
        makePointerEvent({ pointerId: 11, pointerType: 'touch', clientX: 60, clientY: 50 }),
      );
    });
    expect(onClick).toHaveBeenCalledTimes(1);
    expect(onClick).toHaveBeenCalledWith('sol', expect.anything());
  });

  it('clears pointerDown state on pointerCancel and suppresses rapid double-click synthetic clicks', () => {
    let now = 1000;
    vi.spyOn(performance, 'now').mockImplementation(() => now);
    const onClick = vi.fn();
    const onDoubleClick = vi.fn();

    const { result } = renderHook(() =>
      useBodyMarkerPointerHandlers({
        id: 'sirius',
        interactive: true,
        onTouchDetected: vi.fn(),
        onClick,
        onDoubleClick,
      }),
    );

    act(() => {
      result.current.handlePointerDown(makePointerEvent({ clientX: 10, clientY: 10 }));
      result.current.handlePointerCancel(makePointerEvent());
      result.current.handlePointerUp(makePointerEvent({ clientX: 10, clientY: 10 }));
    });
    expect(onClick).not.toHaveBeenCalled();

    act(() => {
      result.current.handlePointerDown(makePointerEvent({ clientX: 10, clientY: 10 }));
      result.current.handlePointerUp(makePointerEvent({ clientX: 10, clientY: 10 }));
    });
    expect(onClick).toHaveBeenCalledTimes(1);

    now += 100;
    act(() => {
      result.current.handlePointerDown(makePointerEvent({ clientX: 11, clientY: 10 }));
      result.current.handlePointerUp(makePointerEvent({ clientX: 11, clientY: 10 }));
    });
    expect(onClick).toHaveBeenCalledTimes(1);

    act(() => {
      result.current.handleDoubleClick(makeMouseEvent());
    });
    expect(onDoubleClick).toHaveBeenCalledTimes(1);
  });

  it('updates cursor on hover and resets cursor when interactive turns false or on unmount', () => {
    const onPointerOver = vi.fn();
    const onPointerOut = vi.fn();

    const { result, rerender, unmount } = renderHook(
      ({ interactive }) =>
        useBodyMarkerPointerHandlers({
          id: 'vega',
          interactive,
          onTouchDetected: vi.fn(),
          onPointerOver,
          onPointerOut,
        }),
      { initialProps: { interactive: true } },
    );

    act(() => {
      result.current.handlePointerOver(makePointerEvent({ pointerType: 'touch' }));
    });
    expect(document.body.style.cursor).toBe('auto');
    expect(onPointerOver).not.toHaveBeenCalled();

    act(() => {
      result.current.handlePointerOver(makePointerEvent({ pointerType: 'mouse', buttons: 0 }));
    });
    expect(document.body.style.cursor).toBe('pointer');
    expect(onPointerOver).toHaveBeenCalledTimes(1);

    rerender({ interactive: false });
    expect(document.body.style.cursor).toBe('auto');

    rerender({ interactive: true });
    act(() => {
      result.current.handlePointerOver(makePointerEvent({ pointerType: 'mouse', buttons: 0 }));
    });
    expect(document.body.style.cursor).toBe('pointer');

    unmount();
    expect(document.body.style.cursor).toBe('auto');

    expect(onPointerOut).not.toHaveBeenCalled();
  });

  it('restores pointer cursor across StrictMode effect replay when hovered before passive effects flush', () => {
    const HoverHarness: React.FC = () => {
      const { handlePointerOver } = useBodyMarkerPointerHandlers({
        id: 'sol',
        interactive: true,
        onTouchDetected: vi.fn(),
      });
      useLayoutEffect(() => {
        handlePointerOver(makePointerEvent({ pointerType: 'mouse', buttons: 0 }));
      }, [handlePointerOver]);
      return null;
    };

    const { unmount } = render(
      <React.StrictMode>
        <HoverHarness />
      </React.StrictMode>,
    );

    expect(document.body.style.cursor).toBe('pointer');

    unmount();
    expect(document.body.style.cursor).toBe('auto');
  });
});
