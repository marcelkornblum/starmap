import { useRef } from 'react';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, act } from '@testing-library/react';
import { useUIStore } from '../../../stores/useUIStore';
import {
  useViewportSafeRectObserver,
  type SpatialShellRegionRefs,
} from './useViewportSafeRectObserver';

function setRect(
  el: Element | null,
  rect: { left: number; top: number; width: number; height: number },
): void {
  if (!el) return;
  Object.defineProperty(el, 'getBoundingClientRect', {
    configurable: true,
    value: () => ({
      ...rect,
      right: rect.left + rect.width,
      bottom: rect.top + rect.height,
      x: rect.left,
      y: rect.top,
      toJSON: () => rect,
    }),
  });
}

interface HarnessProps {
  readonly isBodiesDrawerOpen: boolean;
  readonly isDiscoverBrowserVisible?: boolean;
  readonly hasControlsContent?: boolean;
  readonly onRefsReady: (refs: {
    readonly shell: HTMLElement | null;
    readonly topBar: HTMLElement | null;
    readonly discoverRegion: HTMLElement | null;
    readonly floatingLeft: HTMLElement | null;
    readonly floatingChild: HTMLElement | null;
    readonly bodiesRegion: HTMLElement | null;
    readonly controlsRegion: HTMLElement | null;
    readonly minimapRegion: HTMLElement | null;
  }) => void;
}

function ObserverHarness({
  isBodiesDrawerOpen,
  isDiscoverBrowserVisible = false,
  hasControlsContent = false,
  onRefsReady,
}: HarnessProps) {
  const shellRef = useRef<HTMLElement>(null);
  const topBarRef = useRef<HTMLElement>(null);
  const discoverRegionRef = useRef<HTMLDivElement>(null);
  const floatingLeftRef = useRef<HTMLDivElement>(null);
  const bodiesRegionRef = useRef<HTMLElement>(null);
  const controlsRegionRef = useRef<HTMLDivElement>(null);
  const floatingChildRef = useRef<HTMLDivElement>(null);
  const minimapRegionRef = useRef<HTMLDivElement>(null);

  const refs: SpatialShellRegionRefs = {
    shellRef,
    topBarRef,
    discoverRegionRef,
    floatingLeftRef,
    bodiesRegionRef,
    controlsRegionRef,
  };

  useViewportSafeRectObserver(
    refs,
    isBodiesDrawerOpen,
    isDiscoverBrowserVisible,
    hasControlsContent,
  );

  return (
    <main
      ref={(node) => {
        shellRef.current = node;
        onRefsReady({
          shell: shellRef.current,
          topBar: topBarRef.current,
          discoverRegion: discoverRegionRef.current,
          floatingLeft: floatingLeftRef.current,
          floatingChild: floatingChildRef.current,
          bodiesRegion: bodiesRegionRef.current,
          controlsRegion: controlsRegionRef.current,
          minimapRegion: minimapRegionRef.current,
        });
      }}
    >
      <header ref={topBarRef} />
      {isDiscoverBrowserVisible ? <div ref={discoverRegionRef} /> : null}
      <div ref={floatingLeftRef}>
        <div ref={floatingChildRef} />
      </div>
      <div ref={minimapRegionRef} />
      <div ref={controlsRegionRef} />
      <aside ref={bodiesRegionRef} />
    </main>
  );
}

describe('useViewportSafeRectObserver', () => {
  const originalInnerWidth = window.innerWidth;
  const originalInnerHeight = window.innerHeight;
  const originalResizeObserver = globalThis.ResizeObserver;

  beforeEach(() => {
    act(() => {
      useUIStore.getState().resetUI();
    });
  });

  afterEach(() => {
    Object.defineProperty(window, 'innerWidth', {
      configurable: true,
      writable: true,
      value: originalInnerWidth,
    });
    Object.defineProperty(window, 'innerHeight', {
      configurable: true,
      writable: true,
      value: originalInnerHeight,
    });
    Object.defineProperty(globalThis, 'ResizeObserver', {
      configurable: true,
      writable: true,
      value: originalResizeObserver,
    });
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('measures HUD regions via explicit refs without data-spatial-region DOM queries', () => {
    Object.defineProperty(window, 'innerWidth', {
      configurable: true,
      writable: true,
      value: 1440,
    });
    Object.defineProperty(window, 'innerHeight', {
      configurable: true,
      writable: true,
      value: 900,
    });

    let captured: Parameters<HarnessProps['onRefsReady']>[0] | null = null;
    const { unmount } = render(
      <ObserverHarness
        isBodiesDrawerOpen={false}
        onRefsReady={(refs) => {
          captured = refs;
        }}
      />,
    );

    setRect(captured!.shell, { left: 0, top: 0, width: 1440, height: 900 });
    setRect(captured!.topBar, { left: 8, top: 8, width: 380, height: 56 });
    setRect(captured!.floatingChild, { left: 8, top: 72, width: 360, height: 420 });
    setRect(captured!.bodiesRegion, { left: 1040, top: 0, width: 400, height: 900 });
    setRect(captured!.controlsRegion, { left: 0, top: 840, width: 1440, height: 60 });

    vi.useFakeTimers();
    act(() => {
      window.dispatchEvent(new Event('resize'));
      vi.runAllTimers();
    });

    expect(useUIStore.getState().viewportSafeRect).toEqual({
      top: 0,
      right: 400,
      bottom: 60,
      left: 368,
      width: 1440 - 368 - 400,
      height: 900 - 60,
      bypass: false,
    });

    unmount();
    expect(useUIStore.getState().viewportSafeRect).toBeNull();
  });

  it('reads detailsDetent from useUIStore and clamps bottom inset without setting bypass=true when detailsDetent is full on mobile', () => {
    Object.defineProperty(window, 'innerWidth', {
      configurable: true,
      writable: true,
      value: 390,
    });
    Object.defineProperty(window, 'innerHeight', {
      configurable: true,
      writable: true,
      value: 844,
    });

    let captured: Parameters<HarnessProps['onRefsReady']>[0] | null = null;
    render(
      <ObserverHarness
        isBodiesDrawerOpen={false}
        onRefsReady={(refs) => {
          captured = refs;
        }}
      />,
    );

    setRect(captured!.shell, { left: 0, top: 0, width: 390, height: 844 });
    setRect(captured!.floatingChild, { left: 0, top: 580, width: 390, height: 264 });

    vi.useFakeTimers();
    act(() => {
      useUIStore.getState().setDetailsDetent('peek');
      window.dispatchEvent(new Event('resize'));
      vi.runAllTimers();
    });

    expect(useUIStore.getState().viewportSafeRect?.bypass).toBe(false);
    expect(useUIStore.getState().viewportSafeRect?.bottom).toBe(264);

    setRect(captured!.floatingChild, { left: 0, top: 60, width: 390, height: 784 });
    act(() => {
      useUIStore.getState().setDetailsDetent('full');
      vi.runAllTimers();
    });

    expect(useUIStore.getState().viewportSafeRect?.bypass).toBe(false);
    expect(useUIStore.getState().viewportSafeRect?.bottom).toBeCloseTo(844 * 0.68, 4);
  });

  it('gates bodiesRegion measurement on isBodiesDrawerOpen below 1280px desktop breakpoint and includes it when open or >= 1280px', () => {
    Object.defineProperty(window, 'innerWidth', {
      configurable: true,
      writable: true,
      value: 1024,
    });
    Object.defineProperty(window, 'innerHeight', {
      configurable: true,
      writable: true,
      value: 768,
    });

    let captured: Parameters<HarnessProps['onRefsReady']>[0] | null = null;
    const { rerender } = render(
      <ObserverHarness
        isBodiesDrawerOpen={false}
        onRefsReady={(refs) => {
          captured = refs;
        }}
      />,
    );

    setRect(captured!.shell, { left: 0, top: 0, width: 1024, height: 768 });
    setRect(captured!.bodiesRegion, { left: 640, top: 0, width: 384, height: 768 });

    vi.useFakeTimers();
    act(() => {
      window.dispatchEvent(new Event('resize'));
      vi.runAllTimers();
    });

    expect(useUIStore.getState().viewportSafeRect?.right).toBe(0);

    const setSafeRectSpy = vi.spyOn(useUIStore.getState(), 'setViewportSafeRect');

    rerender(
      <ObserverHarness
        isBodiesDrawerOpen={true}
        onRefsReady={(refs) => {
          captured = refs;
        }}
      />,
    );

    expect(setSafeRectSpy).not.toHaveBeenCalledWith(null);

    setRect(captured!.shell, { left: 0, top: 0, width: 1024, height: 768 });
    setRect(captured!.bodiesRegion, { left: 640, top: 0, width: 384, height: 768 });

    act(() => {
      vi.runAllTimers();
    });

    expect(useUIStore.getState().viewportSafeRect?.right).toBe(384);
  });

  it('re-measures safe rect when transitionend fires or bubbles onto shellEl', () => {
    Object.defineProperty(window, 'innerWidth', {
      configurable: true,
      writable: true,
      value: 1280,
    });
    Object.defineProperty(window, 'innerHeight', {
      configurable: true,
      writable: true,
      value: 800,
    });

    let captured: Parameters<HarnessProps['onRefsReady']>[0] | null = null;
    render(
      <ObserverHarness
        isBodiesDrawerOpen={false}
        onRefsReady={(refs) => {
          captured = refs;
        }}
      />,
    );

    setRect(captured!.shell, { left: 0, top: 0, width: 1280, height: 800 });
    setRect(captured!.floatingChild, { left: 8, top: 80, width: 300, height: 400 });

    vi.useFakeTimers();
    act(() => {
      window.dispatchEvent(new Event('resize'));
      vi.runAllTimers();
    });

    expect(useUIStore.getState().viewportSafeRect?.left).toBe(308);

    setRect(captured!.floatingChild, { left: 8, top: 80, width: 420, height: 400 });
    act(() => {
      captured!.minimapRegion?.dispatchEvent(
        new Event('transitionend', { bubbles: true }),
      );
      vi.runAllTimers();
    });

    expect(useUIStore.getState().viewportSafeRect?.left).toBe(428);

    setRect(captured!.floatingChild, { left: 8, top: 80, width: 350, height: 400 });
    act(() => {
      captured!.shell?.dispatchEvent(new Event('transitionend', { bubbles: true }));
      vi.runAllTimers();
    });

    expect(useUIStore.getState().viewportSafeRect?.left).toBe(358);
  });

  it('defers safe-rect re-measurement while camera is in flight and flushes on settle', () => {
    Object.defineProperty(window, 'innerWidth', {
      configurable: true,
      writable: true,
      value: 1280,
    });
    Object.defineProperty(window, 'innerHeight', {
      configurable: true,
      writable: true,
      value: 800,
    });

    let captured: Parameters<HarnessProps['onRefsReady']>[0] | null = null;
    render(
      <ObserverHarness
        isBodiesDrawerOpen={false}
        onRefsReady={(refs) => {
          captured = refs;
        }}
      />,
    );

    setRect(captured!.shell, { left: 0, top: 0, width: 1280, height: 800 });
    setRect(captured!.floatingChild, { left: 8, top: 80, width: 320, height: 400 });

    vi.useFakeTimers();
    act(() => {
      window.dispatchEvent(new Event('resize'));
      vi.runAllTimers();
    });
    expect(useUIStore.getState().viewportSafeRect?.left).toBe(328);

    act(() => {
      useUIStore.getState().setCameraTransitioning(true);
    });

    setRect(captured!.floatingChild, { left: -360, top: 80, width: 320, height: 400 });
    act(() => {
      captured!.shell?.dispatchEvent(new Event('transitionend', { bubbles: true }));
      vi.runAllTimers();
    });

    expect(useUIStore.getState().viewportSafeRect?.left).toBe(328);

    setRect(captured!.floatingChild, { left: 8, top: 80, width: 380, height: 400 });
    act(() => {
      useUIStore.getState().setCameraTransitioning(false);
      vi.runAllTimers();
    });

    expect(useUIStore.getState().viewportSafeRect?.left).toBe(388);
  });

  it('re-syncs observers and measures discoverRegionRef when isDiscoverBrowserVisible toggles', () => {
    Object.defineProperty(window, 'innerWidth', {
      configurable: true,
      writable: true,
      value: 1280,
    });
    Object.defineProperty(window, 'innerHeight', {
      configurable: true,
      writable: true,
      value: 800,
    });

    let captured: Parameters<HarnessProps['onRefsReady']>[0] | null = null;
    const { rerender } = render(
      <ObserverHarness
        isBodiesDrawerOpen={false}
        isDiscoverBrowserVisible={false}
        onRefsReady={(refs) => {
          captured = refs;
        }}
      />,
    );

    setRect(captured!.shell, { left: 0, top: 0, width: 1280, height: 800 });

    vi.useFakeTimers();
    act(() => {
      window.dispatchEvent(new Event('resize'));
      vi.runAllTimers();
    });
    expect(useUIStore.getState().viewportSafeRect?.left).toBe(0);

    rerender(
      <ObserverHarness
        isBodiesDrawerOpen={false}
        isDiscoverBrowserVisible={true}
        onRefsReady={(refs) => {
          captured = refs;
        }}
      />,
    );

    setRect(captured!.shell, { left: 0, top: 0, width: 1280, height: 800 });
    setRect(captured!.discoverRegion, { left: 8, top: 72, width: 377, height: 420 });

    act(() => {
      vi.runAllTimers();
    });

    expect(useUIStore.getState().viewportSafeRect?.left).toBe(385);
  });

  it('defers viewportSafeRect update by 250ms after markCanvasEntityClick and commits once elapsed', () => {
    Object.defineProperty(window, 'innerWidth', {
      configurable: true,
      writable: true,
      value: 1280,
    });
    Object.defineProperty(window, 'innerHeight', {
      configurable: true,
      writable: true,
      value: 800,
    });

    let captured: Parameters<HarnessProps['onRefsReady']>[0] | null = null;
    render(
      <ObserverHarness
        isBodiesDrawerOpen={false}
        onRefsReady={(refs) => {
          captured = refs;
        }}
      />,
    );

    setRect(captured!.shell, { left: 0, top: 0, width: 1280, height: 800 });

    vi.useFakeTimers();
    act(() => {
      window.dispatchEvent(new Event('resize'));
      vi.runAllTimers();
    });
    expect(useUIStore.getState().viewportSafeRect?.left).toBe(0);

    // Simulate clicking an unfocused 3D entity, mounting DetailsPanel on the left
    act(() => {
      useUIStore.getState().markCanvasEntityClick();
    });
    setRect(captured!.floatingChild, { left: 8, top: 80, width: 377, height: 420 });
    act(() => {
      captured!.shell?.dispatchEvent(new Event('transitionend', { bubbles: true }));
      vi.advanceTimersByTime(16);
    });
    // Still deferred before 250ms
    expect(useUIStore.getState().viewportSafeRect?.left).toBe(0);

    act(() => {
      vi.advanceTimersByTime(220);
    });
    expect(useUIStore.getState().viewportSafeRect?.left).toBe(0);

    // Commits once 250ms has elapsed
    act(() => {
      vi.advanceTimersByTime(20);
    });
    expect(useUIStore.getState().viewportSafeRect?.left).toBe(385);
  });

  it('reschedules click-defer timer when a second marker click updates lastCanvasEntityClickAt before timer fires', () => {
    Object.defineProperty(window, 'innerWidth', {
      configurable: true,
      writable: true,
      value: 1280,
    });
    Object.defineProperty(window, 'innerHeight', {
      configurable: true,
      writable: true,
      value: 800,
    });

    let captured: Parameters<HarnessProps['onRefsReady']>[0] | null = null;
    render(
      <ObserverHarness
        isBodiesDrawerOpen={false}
        onRefsReady={(refs) => {
          captured = refs;
        }}
      />,
    );

    setRect(captured!.shell, { left: 0, top: 0, width: 1280, height: 800 });

    vi.useFakeTimers();
    act(() => {
      window.dispatchEvent(new Event('resize'));
      vi.runAllTimers();
    });
    expect(useUIStore.getState().viewportSafeRect?.left).toBe(0);

    // Marker 1 click at t=0
    act(() => {
      useUIStore.getState().markCanvasEntityClick();
    });
    setRect(captured!.floatingChild, { left: 8, top: 80, width: 377, height: 420 });
    act(() => {
      captured!.shell?.dispatchEvent(new Event('transitionend', { bubbles: true }));
      vi.advanceTimersByTime(16);
    });
    expect(useUIStore.getState().viewportSafeRect?.left).toBe(0);

    // At t=150, Marker 2 is clicked without re-measuring DOM -> resets 250ms window to t=400
    act(() => {
      vi.advanceTimersByTime(134);
      useUIStore.getState().markCanvasEntityClick();
    });

    // At t=250 (first timer fires), 150ms remain for Marker 2 -> must reschedule, not commit early
    act(() => {
      vi.advanceTimersByTime(100);
    });
    expect(useUIStore.getState().viewportSafeRect?.left).toBe(0);

    // At t=380, still within Marker 2's 250ms defer window
    act(() => {
      vi.advanceTimersByTime(130);
    });
    expect(useUIStore.getState().viewportSafeRect?.left).toBe(0);

    // At t=400, full 250ms since Marker 2 has elapsed -> commits
    act(() => {
      vi.advanceTimersByTime(20);
    });
    expect(useUIStore.getState().viewportSafeRect?.left).toBe(385);
  });

  it('cancels click-defer timer and re-measures live DOM on next frame when clearCanvasEntityClick is called', () => {
    Object.defineProperty(window, 'innerWidth', {
      configurable: true,
      writable: true,
      value: 1280,
    });
    Object.defineProperty(window, 'innerHeight', {
      configurable: true,
      writable: true,
      value: 800,
    });

    let captured: Parameters<HarnessProps['onRefsReady']>[0] | null = null;
    render(
      <ObserverHarness
        isBodiesDrawerOpen={false}
        onRefsReady={(refs) => {
          captured = refs;
        }}
      />,
    );

    setRect(captured!.shell, { left: 0, top: 0, width: 1280, height: 800 });

    vi.useFakeTimers();
    act(() => {
      window.dispatchEvent(new Event('resize'));
      vi.runAllTimers();
    });
    expect(useUIStore.getState().viewportSafeRect?.left).toBe(0);

    // Double-click case: panel remains open -> clears timer synchronously, commits live DOM on next rAF
    act(() => {
      useUIStore.getState().markCanvasEntityClick();
    });
    setRect(captured!.floatingChild, { left: 8, top: 80, width: 377, height: 420 });
    act(() => {
      captured!.shell?.dispatchEvent(new Event('transitionend', { bubbles: true }));
      vi.advanceTimersByTime(16);
    });
    expect(useUIStore.getState().viewportSafeRect?.left).toBe(0);

    act(() => {
      useUIStore.getState().clearCanvasEntityClick();
    });
    expect(useUIStore.getState().viewportSafeRect?.left).toBe(0);

    act(() => {
      vi.advanceTimersByTime(16);
    });
    expect(useUIStore.getState().viewportSafeRect?.left).toBe(385);

    // Escape / pointer-missed case: panel unmounts before next frame -> stale rect is never committed
    setRect(captured!.floatingChild, { left: 0, top: 0, width: 0, height: 0 });
    act(() => {
      captured!.shell?.dispatchEvent(new Event('transitionend', { bubbles: true }));
      vi.advanceTimersByTime(16);
    });
    expect(useUIStore.getState().viewportSafeRect?.left).toBe(0);

    act(() => {
      useUIStore.getState().markCanvasEntityClick();
    });
    setRect(captured!.floatingChild, { left: 8, top: 80, width: 377, height: 420 });
    act(() => {
      captured!.shell?.dispatchEvent(new Event('transitionend', { bubbles: true }));
      vi.advanceTimersByTime(16);
    });
    expect(useUIStore.getState().viewportSafeRect?.left).toBe(0);

    setRect(captured!.floatingChild, { left: 0, top: 0, width: 0, height: 0 });
    act(() => {
      useUIStore.getState().clearCanvasEntityClick();
    });
    expect(useUIStore.getState().viewportSafeRect?.left).toBe(0);

    act(() => {
      vi.advanceTimersByTime(16);
    });
    expect(useUIStore.getState().viewportSafeRect?.left).toBe(0);

    act(() => {
      vi.advanceTimersByTime(300);
    });
    expect(useUIStore.getState().viewportSafeRect?.left).toBe(0);
  });

  it('commits non-canvas-click drawer toggle immediately without waiting 250ms and cleans up click-defer timer on unmount', () => {
    Object.defineProperty(window, 'innerWidth', {
      configurable: true,
      writable: true,
      value: 1024,
    });
    Object.defineProperty(window, 'innerHeight', {
      configurable: true,
      writable: true,
      value: 768,
    });

    let captured: Parameters<HarnessProps['onRefsReady']>[0] | null = null;
    const { rerender, unmount } = render(
      <ObserverHarness
        isBodiesDrawerOpen={false}
        onRefsReady={(refs) => {
          captured = refs;
        }}
      />,
    );

    setRect(captured!.shell, { left: 0, top: 0, width: 1024, height: 768 });
    setRect(captured!.bodiesRegion, { left: 640, top: 0, width: 384, height: 768 });

    vi.useFakeTimers();
    act(() => {
      window.dispatchEvent(new Event('resize'));
      vi.advanceTimersByTime(20);
    });
    expect(useUIStore.getState().viewportSafeRect?.right).toBe(0);

    // Drawer toggle commits on next rAF tick (20ms), without 250ms delay
    rerender(
      <ObserverHarness
        isBodiesDrawerOpen={true}
        onRefsReady={(refs) => {
          captured = refs;
        }}
      />,
    );
    setRect(captured!.shell, { left: 0, top: 0, width: 1024, height: 768 });
    setRect(captured!.bodiesRegion, { left: 640, top: 0, width: 384, height: 768 });
    act(() => {
      vi.advanceTimersByTime(20);
    });
    expect(useUIStore.getState().viewportSafeRect?.right).toBe(384);

    // Pending click-defer timer does not fire after unmount
    act(() => {
      useUIStore.getState().markCanvasEntityClick();
    });
    setRect(captured!.floatingChild, { left: 8, top: 80, width: 300, height: 400 });
    act(() => {
      captured!.shell?.dispatchEvent(new Event('transitionend', { bubbles: true }));
      vi.advanceTimersByTime(16);
    });

    unmount();
    expect(useUIStore.getState().viewportSafeRect).toBeNull();

    act(() => {
      vi.advanceTimersByTime(300);
    });
    expect(useUIStore.getState().viewportSafeRect).toBeNull();
  });

  it('measures controlsRegionRef synchronously into viewportSafeRect.bottom when hasControlsContent toggles false to true and camera is idle', () => {
    Object.defineProperty(window, 'innerWidth', {
      configurable: true,
      writable: true,
      value: 1440,
    });
    Object.defineProperty(window, 'innerHeight', {
      configurable: true,
      writable: true,
      value: 900,
    });

    let captured: Parameters<HarnessProps['onRefsReady']>[0] | null = null;
    const { rerender } = render(
      <ObserverHarness
        isBodiesDrawerOpen={false}
        hasControlsContent={false}
        onRefsReady={(refs) => {
          captured = refs;
        }}
      />,
    );

    setRect(captured!.shell, { left: 0, top: 0, width: 1440, height: 900 });
    setRect(captured!.controlsRegion, { left: 0, top: 900, width: 1440, height: 0 });

    vi.useFakeTimers();
    act(() => {
      window.dispatchEvent(new Event('resize'));
      vi.runAllTimers();
    });
    expect(useUIStore.getState().viewportSafeRect?.bottom).toBe(0);

    setRect(captured!.controlsRegion, { left: 0, top: 828, width: 1440, height: 72 });
    rerender(
      <ObserverHarness
        isBodiesDrawerOpen={false}
        hasControlsContent={true}
        onRefsReady={(refs) => {
          captured = refs;
        }}
      />,
    );

    expect(useUIStore.getState().viewportSafeRect?.bottom).toBe(72);
    expect(useUIStore.getState().viewportSafeRect?.height).toBe(900 - 72);
  });

  it('defers controlsRegionRef measurement when hasControlsContent toggles while camera is transitioning and flushes after settle', () => {
    Object.defineProperty(window, 'innerWidth', {
      configurable: true,
      writable: true,
      value: 1440,
    });
    Object.defineProperty(window, 'innerHeight', {
      configurable: true,
      writable: true,
      value: 900,
    });

    let captured: Parameters<HarnessProps['onRefsReady']>[0] | null = null;
    const { rerender } = render(
      <ObserverHarness
        isBodiesDrawerOpen={false}
        hasControlsContent={false}
        onRefsReady={(refs) => {
          captured = refs;
        }}
      />,
    );

    setRect(captured!.shell, { left: 0, top: 0, width: 1440, height: 900 });
    setRect(captured!.controlsRegion, { left: 0, top: 900, width: 1440, height: 0 });

    vi.useFakeTimers();
    act(() => {
      window.dispatchEvent(new Event('resize'));
      vi.runAllTimers();
    });
    expect(useUIStore.getState().viewportSafeRect?.bottom).toBe(0);

    act(() => {
      useUIStore.getState().setCameraTransitioning(true);
    });

    setRect(captured!.controlsRegion, { left: 0, top: 828, width: 1440, height: 72 });
    rerender(
      <ObserverHarness
        isBodiesDrawerOpen={false}
        hasControlsContent={true}
        onRefsReady={(refs) => {
          captured = refs;
        }}
      />,
    );

    expect(useUIStore.getState().viewportSafeRect?.bottom).toBe(0);

    act(() => {
      useUIStore.getState().setCameraTransitioning(false);
      vi.runAllTimers();
    });

    expect(useUIStore.getState().viewportSafeRect?.bottom).toBe(72);
  });
});
