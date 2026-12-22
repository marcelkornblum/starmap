import { describe, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import type { AppRouterAdapter, StarmapSearchParams } from '../hooks/useSpaLocation';
import { useMapPanUrlSync } from './useMapPanUrlSync';

function createMockRouter(center?: string) {
  const navigate = vi.fn();
  const router: AppRouterAdapter = {
    navigate,
    state: {
      location: {
        pathname: '/galaxy',
        search: center ? { center } : {},
      },
    },
  };
  return { router, navigate };
}

describe('useMapPanUrlSync', () => {
  it('writes center via router.navigate with replace: true while preserving existing search params', () => {
    const { router, navigate } = createMockRouter('sol');
    const { result } = renderHook(() =>
      useMapPanUrlSync({
        router,
        currentCenterParam: 'sol',
        resolvedCenterCoordinates: [0, 0, 0],
      }),
    );

    act(() => {
      result.current.handlePanCommit([5.24, 1.51, -1.03]);
    });

    expect(navigate).toHaveBeenCalledTimes(1);
    const navCall = navigate.mock.calls[0]?.[0] as {
      to: string;
      replace: boolean;
      search: (prev: StarmapSearchParams) => StarmapSearchParams;
    };
    expect(navCall.to).toBe('.');
    expect(navCall.replace).toBe(true);
    expect(navCall.search({ focus: 'tau-ceti', pose: 'solar-quadrant' })).toEqual({
      focus: 'tau-ceti',
      pose: 'solar-quadrant',
      center: '5.2,1.5,-1.0',
    });
  });

  it('skips navigation when router is missing or center already matches committed coordinate string', () => {
    const { result: noRouter } = renderHook(() =>
      useMapPanUrlSync({
        router: undefined,
        currentCenterParam: undefined,
        resolvedCenterCoordinates: undefined,
      }),
    );
    act(() => {
      noRouter.current.handlePanCommit([1.2, -0.5, 0.1]);
    });

    const { router, navigate } = createMockRouter('1.2,-0.5,0.1');
    const { result: matchingRouterState } = renderHook(() =>
      useMapPanUrlSync({
        router,
        currentCenterParam: 'sol',
        resolvedCenterCoordinates: [0, 0, 0],
      }),
    );
    act(() => {
      matchingRouterState.current.handlePanCommit([1.24, -0.51, 0.12]);
    });
    expect(navigate).not.toHaveBeenCalled();

    const { router: otherRouter, navigate: otherNavigate } = createMockRouter(undefined);
    const { result: matchingParam } = renderHook(() =>
      useMapPanUrlSync({
        router: otherRouter,
        currentCenterParam: '1.2,-0.5,0.1',
        resolvedCenterCoordinates: [1.2, -0.5, 0.1],
      }),
    );
    act(() => {
      matchingParam.current.handlePanCommit([1.24, -0.51, 0.12]);
    });
    expect(otherNavigate).not.toHaveBeenCalled();
  });

  it('suppresses center transition on matching echo including across unrelated intermediate re-renders', () => {
    const { router } = createMockRouter('sol');
    const { result, rerender } = renderHook(
      (props: {
        currentCenterParam: string | undefined;
        resolvedCenterCoordinates: readonly [number, number, number] | undefined;
      }) =>
        useMapPanUrlSync({
          router,
          currentCenterParam: props.currentCenterParam,
          resolvedCenterCoordinates: props.resolvedCenterCoordinates,
        }),
      {
        initialProps: {
          currentCenterParam: 'sol' as string | undefined,
          resolvedCenterCoordinates: [0, 0, 0] as readonly [number, number, number] | undefined,
        },
      },
    );

    expect(result.current.suppressCenterTransition).toBe(false);

    act(() => {
      result.current.handlePanCommit([1.24, -0.51, 0.12]);
    });

    // Unrelated re-render before URL commits keeps pending state alive.
    rerender({
      currentCenterParam: 'sol',
      resolvedCenterCoordinates: [0, 0, 0],
    });
    expect(result.current.suppressCenterTransition).toBe(false);

    // URL echoes committed center and matching resolved coordinates.
    rerender({
      currentCenterParam: '1.2,-0.5,0.1',
      resolvedCenterCoordinates: [1.2, -0.5, 0.1],
    });
    expect(result.current.suppressCenterTransition).toBe(true);
  });

  it('clears suppression when URL navigates elsewhere and keeps it false if Back returns to the old coordinate', () => {
    const { router } = createMockRouter('sol');
    const { result, rerender } = renderHook(
      (props: {
        currentCenterParam: string | undefined;
        resolvedCenterCoordinates: readonly [number, number, number] | undefined;
      }) =>
        useMapPanUrlSync({
          router,
          currentCenterParam: props.currentCenterParam,
          resolvedCenterCoordinates: props.resolvedCenterCoordinates,
        }),
      {
        initialProps: {
          currentCenterParam: 'sol' as string | undefined,
          resolvedCenterCoordinates: [0, 0, 0] as readonly [number, number, number] | undefined,
        },
      },
    );

    act(() => {
      result.current.handlePanCommit([1.24, -0.51, 0.12]);
    });

    rerender({
      currentCenterParam: '1.2,-0.5,0.1',
      resolvedCenterCoordinates: [1.2, -0.5, 0.1],
    });
    expect(result.current.suppressCenterTransition).toBe(true);

    rerender({
      currentCenterParam: 'sol',
      resolvedCenterCoordinates: [0, 0, 0],
    });
    expect(result.current.suppressCenterTransition).toBe(false);

    // Browser Back returns to the previous coordinates -> must NOT suppress.
    rerender({
      currentCenterParam: '1.2,-0.5,0.1',
      resolvedCenterCoordinates: [1.2, -0.5, 0.1],
    });
    expect(result.current.suppressCenterTransition).toBe(false);
  });

  it('does not suppress when explicit coordinates override the echoed center param', () => {
    const { router } = createMockRouter('sol');
    const { result, rerender } = renderHook(
      (props: {
        currentCenterParam: string | undefined;
        resolvedCenterCoordinates: readonly [number, number, number] | undefined;
      }) =>
        useMapPanUrlSync({
          router,
          currentCenterParam: props.currentCenterParam,
          resolvedCenterCoordinates: props.resolvedCenterCoordinates,
        }),
      {
        initialProps: {
          currentCenterParam: 'sol' as string | undefined,
          resolvedCenterCoordinates: [0, 0, 0] as readonly [number, number, number] | undefined,
        },
      },
    );

    act(() => {
      result.current.handlePanCommit([1.24, -0.51, 0.12]);
    });

    rerender({
      currentCenterParam: '1.2,-0.5,0.1',
      resolvedCenterCoordinates: [9.0, 2.0, -3.0],
    });
    expect(result.current.suppressCenterTransition).toBe(false);
  });
});
