import { describe, it, expect, beforeEach, vi } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { useCameraStore } from '../stores/useCameraStore';
import { useUIStore } from '../stores/useUIStore';
import { useGalaxyFocusNavigation } from './useGalaxyFocusNavigation';

describe('useGalaxyFocusNavigation', () => {
  beforeEach(() => {
    useUIStore.setState({ detailsDetent: 'collapsed' });
    useCameraStore.getState().reset();
  });

  it('pushes history (replace: false) when clicking an entity on /discover and replaces (replace: true) on empty-canvas tap or /galaxy', async () => {
    const navigateSpy = vi.fn().mockResolvedValue(undefined);
    const discoverRouter = {
      navigate: navigateSpy,
      state: { location: { pathname: '/discover' } },
    };

    const { result, rerender } = renderHook(
      ({ pathname, router }) => useGalaxyFocusNavigation(router as never, pathname),
      {
        initialProps: {
          pathname: '/discover',
          router: discoverRouter,
        },
      },
    );

    await act(async () => {
      result.current('sol');
    });
    expect(navigateSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        to: '/galaxy',
        replace: false,
      }),
    );

    navigateSpy.mockClear();
    await act(async () => {
      result.current(null);
    });
    expect(navigateSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        to: '/discover',
        replace: true,
      }),
    );

    navigateSpy.mockClear();
    rerender({
      pathname: '/galaxy',
      router: { navigate: navigateSpy, state: { location: { pathname: '/galaxy' } } },
    });
    await act(async () => {
      result.current('tau-ceti');
    });
    expect(navigateSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        to: '/galaxy',
        replace: true,
      }),
    );
  });
});
