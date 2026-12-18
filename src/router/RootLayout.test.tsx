import { useEffect } from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, act } from '@testing-library/react';
import { useRouter } from '@tanstack/react-router';
import { RootLayout } from './RootLayout';
import * as spaNav from '../hooks/spaNavigation';
import * as scalePreloader from '../services/navigation/scalePreloader';
import * as guidePreloader from '../services/navigation/guidePreloader';

const neighbourhoodViewMountSpy = vi.fn();
const neighbourhoodViewUnmountSpy = vi.fn();

vi.mock('../views/NeighbourhoodView', () => ({
  NeighbourhoodView: () => {
    useEffect(() => {
      neighbourhoodViewMountSpy();
      return () => {
        neighbourhoodViewUnmountSpy();
      };
    }, []);
    return <div data-testid="mock-neighbourhood-view">Mock Neighbourhood View</div>;
  },
}));

vi.mock('@tanstack/react-router', () => ({
  useRouter: vi.fn(() => undefined),
  Outlet: () => (
    <div data-testid="router-outlet">
      <a href="/neighbourhood?focus=sol" data-testid="test-link">
        Go to Sol
      </a>
      <a
        href="/neighbourhood?focus=sirius"
        data-testid="prevented-link"
        onClick={(e) => {
          e.preventDefault();
        }}
      >
        Go to Sirius
      </a>
      <a href="/guide/planet-types?tab=all#top" data-testid="guide-link">
        Planet Types
      </a>
      <a href="/search?q=sol" data-testid="search-link">
        Search Sol
      </a>
      <a href="/galaxy?pose=solar-quadrant" data-testid="galaxy-link">
        Galaxy
      </a>
    </div>
  ),
}));

vi.mock('../components/domain/CanvasLayer', () => ({
  RootCanvasHost: () => <div data-testid="root-canvas-host">Mock Canvas Host</div>,
}));

vi.mock('../components/canvas/ThemeTokenBridge', () => ({
  ThemeTokenBridge: () => <div data-testid="theme-token-bridge">Mock Token Bridge</div>,
}));

describe('<RootLayout />', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    vi.mocked(useRouter).mockReturnValue(undefined as never);
  });

  it('renders root layout container, canvas host, theme bridge, and router outlet', () => {
    const { container } = render(<RootLayout />);

    const rootEl = container.querySelector('#starmap-app-root');
    expect(rootEl).not.toBeNull();
    expect(screen.getByTestId('theme-token-bridge')).toBeInTheDocument();
    expect(screen.getByTestId('root-canvas-host')).toBeInTheDocument();
    expect(screen.getByTestId('router-outlet')).toBeInTheDocument();
  });

  it('delegates internal link clicks to handleSpaNavigation', () => {
    const handleSpaNavSpy = vi.spyOn(spaNav, 'handleSpaNavigation').mockImplementation(() => true);

    render(<RootLayout />);

    const link = screen.getByTestId('test-link');
    fireEvent.click(link);

    expect(handleSpaNavSpy).toHaveBeenCalledWith(
      expect.anything(),
      '/neighbourhood?focus=sol',
      undefined,
    );
  });

  it('triggers handleSpaNavigation once on plain links and skips duplicate calls when child onClick called event.preventDefault()', () => {
    const handleSpaNavSpy = vi.spyOn(spaNav, 'handleSpaNavigation').mockImplementation(() => true);

    render(<RootLayout />);

    const plainLink = screen.getByTestId('test-link');
    fireEvent.click(plainLink);
    expect(handleSpaNavSpy).toHaveBeenCalledTimes(1);

    handleSpaNavSpy.mockClear();

    const preventedLink = screen.getByTestId('prevented-link');
    fireEvent.click(preventedLink);
    expect(handleSpaNavSpy).not.toHaveBeenCalled();
  });

  it('keeps NeighbourhoodView mounted without remounting when router transitions between /discover and /neighbourhood', async () => {
    let resolvedCallback: (() => void) | undefined;
    let routerState = {
      matches: [{ routeId: '/discover' }],
    };

    vi.mocked(useRouter).mockReturnValue({
      get state() {
        return routerState;
      },
      subscribe: (_event: string, callback: () => void) => {
        resolvedCallback = callback;
        return () => {
          resolvedCallback = undefined;
        };
      },
    } as never);

    neighbourhoodViewMountSpy.mockClear();
    neighbourhoodViewUnmountSpy.mockClear();

    window.history.pushState({}, '', '/discover?layer=project-hail-mary');
    render(<RootLayout />);

    expect(await screen.findByTestId('mock-neighbourhood-view')).toBeInTheDocument();
    expect(neighbourhoodViewMountSpy).toHaveBeenCalledTimes(1);
    expect(neighbourhoodViewUnmountSpy).not.toHaveBeenCalled();

    // Transition to /neighbourhood
    act(() => {
      window.history.pushState({}, '', '/neighbourhood?focus=tau-ceti');
      routerState = {
        matches: [{ routeId: '/neighbourhood' }],
      };
      resolvedCallback?.();
    });

    expect(screen.getByTestId('mock-neighbourhood-view')).toBeInTheDocument();
    expect(neighbourhoodViewMountSpy).toHaveBeenCalledTimes(1);
    expect(neighbourhoodViewUnmountSpy).not.toHaveBeenCalled();

    // Transition back to /discover
    act(() => {
      window.history.pushState({}, '', '/discover');
      routerState = {
        matches: [{ routeId: '/discover' }],
      };
      resolvedCallback?.();
    });

    expect(screen.getByTestId('mock-neighbourhood-view')).toBeInTheDocument();
    expect(neighbourhoodViewMountSpy).toHaveBeenCalledTimes(1);
    expect(neighbourhoodViewUnmountSpy).not.toHaveBeenCalled();

    // Transition to /search to verify it unmounts and renders outlet
    act(() => {
      window.history.pushState({}, '', '/search');
      routerState = {
        matches: [{ routeId: '/search' }],
      };
      resolvedCallback?.();
    });

    expect(await screen.findByTestId('router-outlet')).toBeInTheDocument();
    expect(neighbourhoodViewUnmountSpy).toHaveBeenCalledTimes(1);
  });

  it('renders router-outlet rather than NeighbourhoodView on /', () => {
    const routerState = {
      matches: [{ routeId: '/' }],
    };

    vi.mocked(useRouter).mockReturnValue({
      get state() {
        return routerState;
      },
      subscribe: () => () => {},
    } as never);

    neighbourhoodViewMountSpy.mockClear();
    window.history.pushState({}, '', '/');
    render(<RootLayout />);

    expect(screen.getByTestId('router-outlet')).toBeInTheDocument();
    expect(screen.queryByTestId('mock-neighbourhood-view')).toBeNull();
    expect(neighbourhoodViewMountSpy).not.toHaveBeenCalled();
  });

  it('mounts NeighbourhoodView from Render 1 when routerState.matches starts empty []', async () => {
    const routerState = {
      matches: [],
    };

    vi.mocked(useRouter).mockReturnValue({
      get state() {
        return routerState;
      },
      subscribe: () => () => {},
    } as never);

    window.history.pushState({}, '', '/neighbourhood');
    render(<RootLayout />);

    expect(await screen.findByTestId('mock-neighbourhood-view')).toBeInTheDocument();
    expect(neighbourhoodViewMountSpy).toHaveBeenCalledTimes(1);
  });

  it('normalises trailing slashes for /neighbourhood/ and /discover/ persistent NeighbourhoodView routes', async () => {
    let resolvedCallback: (() => void) | undefined;
    let routerState = {
      matches: [{ routeId: '/neighbourhood' }],
    };

    vi.mocked(useRouter).mockReturnValue({
      get state() {
        return routerState;
      },
      subscribe: (_event: string, callback: () => void) => {
        resolvedCallback = callback;
        return () => {
          resolvedCallback = undefined;
        };
      },
    } as never);

    neighbourhoodViewMountSpy.mockClear();
    neighbourhoodViewUnmountSpy.mockClear();

    window.history.pushState({}, '', '/neighbourhood/');
    render(<RootLayout />);

    expect(await screen.findByTestId('mock-neighbourhood-view')).toBeInTheDocument();
    expect(neighbourhoodViewMountSpy).toHaveBeenCalledTimes(1);

    act(() => {
      window.history.pushState({}, '', '/discover/');
      routerState = { matches: [{ routeId: '/discover' }] };
      resolvedCallback?.();
    });

    expect(screen.getByTestId('mock-neighbourhood-view')).toBeInTheDocument();
    expect(neighbourhoodViewMountSpy).toHaveBeenCalledTimes(1);
    expect(neighbourhoodViewUnmountSpy).not.toHaveBeenCalled();

    act(() => {
      window.history.pushState({}, '', '/search/');
      routerState = { matches: [{ routeId: '/search' }] };
      resolvedCallback?.();
    });

    expect(await screen.findByTestId('router-outlet')).toBeInTheDocument();
    expect(neighbourhoodViewUnmountSpy).toHaveBeenCalledTimes(1);
  });

  it('preloads spatial target entry on anchor hover/pointerDown and ignores non-anchor elements', () => {
    const preloadSpy = vi
      .spyOn(scalePreloader, 'preloadTargetScaleEntry')
      .mockResolvedValue(undefined);

    render(<RootLayout />);

    const link = screen.getByTestId('test-link');
    fireEvent.mouseOver(link);
    expect(preloadSpy).toHaveBeenCalledWith('neighbourhood', undefined);

    preloadSpy.mockClear();
    fireEvent.pointerDown(screen.getByTestId('router-outlet'));
    expect(preloadSpy).not.toHaveBeenCalled();
  });

  it('preloads document routes via router.preloadRoute and warms guide list views on /guide/* intent', () => {
    const preloadRouteMock = vi.fn().mockResolvedValue(undefined);
    const guidePreloadSpy = vi
      .spyOn(guidePreloader, 'preloadGuideListViews')
      .mockResolvedValue(undefined);

    vi.mocked(useRouter).mockReturnValue({
      preloadRoute: preloadRouteMock,
    } as never);

    render(<RootLayout />);

    const guideLink = screen.getByTestId('guide-link');
    fireEvent.pointerDown(guideLink);
    expect(preloadRouteMock).toHaveBeenCalledWith({ to: '/guide/planet-types' });
    expect(guidePreloadSpy).toHaveBeenCalledTimes(1);

    preloadRouteMock.mockClear();
    guidePreloadSpy.mockClear();

    fireEvent.mouseOver(guideLink);
    expect(preloadRouteMock).toHaveBeenCalledWith({ to: '/guide/planet-types' });
    expect(guidePreloadSpy).toHaveBeenCalledTimes(1);

    preloadRouteMock.mockClear();
    guidePreloadSpy.mockClear();

    fireEvent.mouseOver(screen.getByTestId('search-link'));
    expect(preloadRouteMock).toHaveBeenCalledWith({ to: '/search' });
    expect(guidePreloadSpy).not.toHaveBeenCalled();
  });

  it('keeps RootCanvasHost mounted, renders router-outlet (not NeighbourhoodView) on /galaxy, and preloads galaxy target on intent', () => {
    let resolvedCallback: (() => void) | undefined;
    let routerState = {
      matches: [{ routeId: '/galaxy' }],
    };

    vi.mocked(useRouter).mockReturnValue({
      get state() {
        return routerState;
      },
      subscribe: (_event: string, callback: () => void) => {
        resolvedCallback = callback;
        return () => {
          resolvedCallback = undefined;
        };
      },
    } as never);

    neighbourhoodViewMountSpy.mockClear();
    window.history.pushState({}, '', '/galaxy?pose=solar-quadrant');
    render(<RootLayout />);

    expect(screen.getByTestId('root-canvas-host')).toBeInTheDocument();
    expect(screen.getByTestId('router-outlet')).toBeInTheDocument();
    expect(screen.queryByTestId('mock-neighbourhood-view')).toBeNull();
    expect(neighbourhoodViewMountSpy).not.toHaveBeenCalled();

    const preloadSpy = vi
      .spyOn(scalePreloader, 'preloadTargetScaleEntry')
      .mockResolvedValue(undefined);
    fireEvent.mouseOver(screen.getByTestId('galaxy-link'));
    expect(preloadSpy).toHaveBeenCalledWith('galaxy', undefined);

    act(() => {
      window.history.pushState({}, '', '/galaxy/');
      resolvedCallback?.();
    });
    expect(screen.queryByTestId('mock-neighbourhood-view')).toBeNull();
  });
});
