import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, render, screen } from '@testing-library/react';
import type { DatasetLayerIndexEntry } from '../../../types/datasetLayers';
import {
  resolvePrimaryPanels,
  resolveSpatialShellDiscoverState,
  useIsMobileViewport,
} from './spatialShellHelpers';

describe('spatialShellHelpers - resolvePrimaryPanels', () => {
  it('returns detailsPanel when only detailsPanel is provided and open', () => {
    const result = resolvePrimaryPanels({
      detailsPanel: <div data-testid="details">Details</div>,
      isDetailsOpen: true,
    });

    render(<div>{result}</div>);
    expect(screen.getByTestId('details')).toBeInTheDocument();
    expect(screen.queryByTestId('directions')).toBeNull();
  });

  it('returns directionsPanel when only directionsPanel is provided and open', () => {
    const result = resolvePrimaryPanels({
      directionsPanel: <div data-testid="directions">Directions</div>,
      isDirectionsOpen: true,
    });

    render(<div>{result}</div>);
    expect(screen.getByTestId('directions')).toBeInTheDocument();
    expect(screen.queryByTestId('details')).toBeNull();
  });

  it('renders both panels in priority order when dualPanelPolicy is simultaneous', () => {
    const details = <div data-testid="details">Details</div>;
    const directions = <div data-testid="directions">Directions</div>;

    const directionsFirst = resolvePrimaryPanels({
      detailsPanel: details,
      directionsPanel: directions,
      isDetailsOpen: true,
      isDirectionsOpen: true,
      primaryPanelPriority: 'directions',
      dualPanelPolicy: 'simultaneous',
    });

    const { unmount, container: containerDir } = render(<div>{directionsFirst}</div>);
    expect(screen.getByTestId('directions')).toBeInTheDocument();
    expect(screen.getByTestId('details')).toBeInTheDocument();
    const childrenDir = containerDir.firstElementChild?.children;
    expect(childrenDir?.[0]?.getAttribute('data-testid')).toBe('directions');
    expect(childrenDir?.[1]?.getAttribute('data-testid')).toBe('details');
    unmount();

    const detailsFirst = resolvePrimaryPanels({
      detailsPanel: details,
      directionsPanel: directions,
      isDetailsOpen: true,
      isDirectionsOpen: true,
      primaryPanelPriority: 'details',
      dualPanelPolicy: 'simultaneous',
    });

    const { container: containerDet } = render(<div>{detailsFirst}</div>);
    expect(screen.getByTestId('details')).toBeInTheDocument();
    expect(screen.getByTestId('directions')).toBeInTheDocument();
    const childrenDet = containerDet.firstElementChild?.children;
    expect(childrenDet?.[0]?.getAttribute('data-testid')).toBe('details');
    expect(childrenDet?.[1]?.getAttribute('data-testid')).toBe('directions');
  });

  it('behaves responsively under dualPanelPolicy auto based on isWideViewport', () => {
    const details = <div data-testid="details">Details</div>;
    const directions = <div data-testid="directions">Directions</div>;

    // Narrow (< 1920px) -> single panel matching priority
    const narrow = resolvePrimaryPanels({
      detailsPanel: details,
      directionsPanel: directions,
      primaryPanelPriority: 'directions',
      dualPanelPolicy: 'auto',
      isWideViewport: false,
    });

    const { unmount } = render(<div>{narrow}</div>);
    expect(screen.getByTestId('directions')).toBeInTheDocument();
    expect(screen.queryByTestId('details')).toBeNull();
    unmount();

    // Ultrawide (>= 1920px) -> simultaneous dual panels
    const wide = resolvePrimaryPanels({
      detailsPanel: details,
      directionsPanel: directions,
      primaryPanelPriority: 'directions',
      dualPanelPolicy: 'auto',
      isWideViewport: true,
    });

    render(<div>{wide}</div>);
    expect(screen.getByTestId('directions')).toBeInTheDocument();
    expect(screen.getByTestId('details')).toBeInTheDocument();
  });

  it('handles closed panel states cleanly', () => {
    const result = resolvePrimaryPanels({
      detailsPanel: <div data-testid="details">Details</div>,
      directionsPanel: <div data-testid="directions">Directions</div>,
      isDetailsOpen: false,
      isDirectionsOpen: false,
    });

    expect(result).toBeNull();
  });
});

function MobileViewportProbe() {
  const isMobile = useIsMobileViewport();
  return <div data-testid="mobile-probe" data-mobile={isMobile ? 'true' : 'false'} />;
}

describe('spatialShellHelpers - useIsMobileViewport', () => {
  const originalMatchMedia = window.matchMedia;
  const originalInnerWidth = window.innerWidth;

  afterEach(() => {
    Object.defineProperty(window, 'matchMedia', {
      configurable: true,
      writable: true,
      value: originalMatchMedia,
    });
    Object.defineProperty(window, 'innerWidth', {
      configurable: true,
      writable: true,
      value: originalInnerWidth,
    });
    vi.restoreAllMocks();
  });

  it('returns true when matchMedia matches (max-width: 767px) and false otherwise', () => {
    let matchesMobile = true;
    Object.defineProperty(window, 'matchMedia', {
      configurable: true,
      writable: true,
      value: vi.fn((query: string) => ({
        matches: query === '(max-width: 767px)' ? matchesMobile : false,
        media: query,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
        addListener: vi.fn(),
        removeListener: vi.fn(),
        onchange: null,
        dispatchEvent: vi.fn(),
      })),
    });

    const { unmount } = render(<MobileViewportProbe />);
    expect(screen.getByTestId('mobile-probe')).toHaveAttribute('data-mobile', 'true');
    unmount();

    matchesMobile = false;
    render(<MobileViewportProbe />);
    expect(screen.getByTestId('mobile-probe')).toHaveAttribute('data-mobile', 'false');
  });

  it('updates on media change via addEventListener and cleans up listener on unmount', () => {
    let changeHandler: ((event: MediaQueryListEvent) => void) | null = null;
    const addEventListener = vi.fn((_event: string, cb: (event: MediaQueryListEvent) => void) => {
      changeHandler = cb;
    });
    const removeEventListener = vi.fn();

    Object.defineProperty(window, 'matchMedia', {
      configurable: true,
      writable: true,
      value: vi.fn((query: string) => ({
        matches: false,
        media: query,
        addEventListener,
        removeEventListener,
        onchange: null,
        dispatchEvent: vi.fn(),
      })),
    });

    const { unmount } = render(<MobileViewportProbe />);
    expect(screen.getByTestId('mobile-probe')).toHaveAttribute('data-mobile', 'false');
    expect(addEventListener).toHaveBeenCalledWith('change', expect.any(Function));

    act(() => {
      changeHandler?.({ matches: true } as MediaQueryListEvent);
    });
    expect(screen.getByTestId('mobile-probe')).toHaveAttribute('data-mobile', 'true');

    unmount();
    expect(removeEventListener).toHaveBeenCalledWith('change', expect.any(Function));
  });

  it('supports legacy addListener and removeListener when addEventListener is unavailable', () => {
    let changeHandler: ((event: MediaQueryListEvent) => void) | null = null;
    const addListener = vi.fn((cb: (event: MediaQueryListEvent) => void) => {
      changeHandler = cb;
    });
    const removeListener = vi.fn();

    Object.defineProperty(window, 'matchMedia', {
      configurable: true,
      writable: true,
      value: vi.fn((query: string) => ({
        matches: true,
        media: query,
        addListener,
        removeListener,
        onchange: null,
        dispatchEvent: vi.fn(),
      })),
    });

    const { unmount } = render(<MobileViewportProbe />);
    expect(screen.getByTestId('mobile-probe')).toHaveAttribute('data-mobile', 'true');
    expect(addListener).toHaveBeenCalledWith(expect.any(Function));

    act(() => {
      changeHandler?.({ matches: false } as MediaQueryListEvent);
    });
    expect(screen.getByTestId('mobile-probe')).toHaveAttribute('data-mobile', 'false');

    unmount();
    expect(removeListener).toHaveBeenCalledWith(expect.any(Function));
  });

  it('falls back to window.innerWidth when matchMedia is unavailable', () => {
    Object.defineProperty(window, 'matchMedia', {
      configurable: true,
      writable: true,
      value: undefined,
    });

    Object.defineProperty(window, 'innerWidth', {
      configurable: true,
      writable: true,
      value: 390,
    });
    const { unmount } = render(<MobileViewportProbe />);
    expect(screen.getByTestId('mobile-probe')).toHaveAttribute('data-mobile', 'true');
    unmount();

    Object.defineProperty(window, 'innerWidth', {
      configurable: true,
      writable: true,
      value: 768,
    });
    render(<MobileViewportProbe />);
    expect(screen.getByTestId('mobile-probe')).toHaveAttribute('data-mobile', 'false');
  });
});

describe('spatialShellHelpers - resolveSpatialShellDiscoverState', () => {
  const SAMPLE_LAYER_INDEX: readonly DatasetLayerIndexEntry[] = [
    {
      layerId: 'overlay-recent-discoveries',
      title: 'Recent Discoveries',
      kind: 'scientific-overlay',
      description: 'Confirmed nearby exoplanet discoveries.',
      entryCount: 3,
      path: '/data/overlays/layers/overlay-recent-discoveries.json',
    },
    {
      layerId: 'canon-project-hail-mary',
      title: 'Hail Mary',
      kind: 'fictional-canon',
      description: 'Project Hail Mary canon layer.',
      entryCount: 3,
      path: '/data/overlays/layers/canon-project-hail-mary.json',
    },
  ];

  it('shows discover browser in spatial mode on /discover without ?layer=', () => {
    expect(
      resolveSpatialShellDiscoverState({
        mode: 'spatial',
        pathname: '/discover',
        locationSearch: '',
        layerIndex: SAMPLE_LAYER_INDEX,
      }),
    ).toEqual({
      isDiscoverWorkspace: true,
      activeLayerSlug: null,
      showDiscoverBrowser: true,
    });
  });

  it('hides discover browser in document mode even on /discover', () => {
    expect(
      resolveSpatialShellDiscoverState({
        mode: 'document',
        pathname: '/discover',
        locationSearch: '',
        layerIndex: SAMPLE_LAYER_INDEX,
      }),
    ).toEqual({
      isDiscoverWorkspace: true,
      activeLayerSlug: null,
      showDiscoverBrowser: false,
    });
  });

  it('treats activeWorkspace="discover" as discover workspace regardless of pathname', () => {
    expect(
      resolveSpatialShellDiscoverState({
        mode: 'spatial',
        pathname: '/',
        locationSearch: '',
        activeWorkspace: 'discover',
        layerIndex: SAMPLE_LAYER_INDEX,
      }),
    ).toEqual({
      isDiscoverWorkspace: true,
      activeLayerSlug: null,
      showDiscoverBrowser: true,
    });
  });

  it('hides discover browser when ?layer= resolves to a known layer', () => {
    expect(
      resolveSpatialShellDiscoverState({
        mode: 'spatial',
        pathname: '/discover',
        locationSearch: '?layer=project-hail-mary',
        layerIndex: SAMPLE_LAYER_INDEX,
      }),
    ).toEqual({
      isDiscoverWorkspace: true,
      activeLayerSlug: 'canon-project-hail-mary',
      showDiscoverBrowser: false,
    });
  });

  it('keeps discover browser hidden while layerIndex is still empty and ?layer= is present', () => {
    expect(
      resolveSpatialShellDiscoverState({
        mode: 'spatial',
        pathname: '/discover',
        locationSearch: '?layer=project-hail-mary',
        layerIndex: [],
      }),
    ).toEqual({
      isDiscoverWorkspace: true,
      activeLayerSlug: 'project-hail-mary',
      showDiscoverBrowser: false,
    });
  });

  it('falls back to showing discover browser when ?layer= is unknown after layerIndex loads', () => {
    expect(
      resolveSpatialShellDiscoverState({
        mode: 'spatial',
        pathname: '/discover',
        locationSearch: '?layer=unknown-layer',
        layerIndex: SAMPLE_LAYER_INDEX,
      }),
    ).toEqual({
      isDiscoverWorkspace: true,
      activeLayerSlug: 'unknown-layer',
      showDiscoverBrowser: true,
    });
  });

  it('returns false for non-discover workspaces', () => {
    expect(
      resolveSpatialShellDiscoverState({
        mode: 'spatial',
        pathname: '/neighbourhood',
        locationSearch: '?layer=project-hail-mary',
        activeWorkspace: 'map',
        layerIndex: SAMPLE_LAYER_INDEX,
      }),
    ).toEqual({
      isDiscoverWorkspace: false,
      activeLayerSlug: 'canon-project-hail-mary',
      showDiscoverBrowser: false,
    });
  });
});
