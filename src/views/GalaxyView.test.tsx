import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, act, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { useRouter } from '@tanstack/react-router';
import { SpatialEntityProvider } from '../components/canvas/entity/SpatialEntityProvider';
import * as galaxyRepository from '../data/galaxyRepository';
import { useCameraStore } from '../stores/useCameraStore';
import { useUIStore } from '../stores/useUIStore';
import type { GalaxyRegionsCatalog } from '../types/galaxyField';
import {
  getPendingSpatialNavigationTarget,
  setPendingSpatialNavigationHref,
} from '../utils/spatialRoute';
import { GalaxyView } from './GalaxyView';

let capturedCanvasProps: Record<string, unknown> | null = null;

vi.mock('@tanstack/react-router', () => ({
  useParams: vi.fn(() => ({})),
  useSearch: vi.fn(() => ({})),
  useRouter: vi.fn(() => undefined),
}));

vi.mock('../components/domain/CanvasLayer', () => ({
  CanvasLayer: (props: Record<string, unknown>) => {
    capturedCanvasProps = props;
    return (
      <div
        data-testid="canvas-layer"
        data-scope={String(props.scope ?? '')}
      />
    );
  },
}));

const MOCK_REGIONS_CATALOG: GalaxyRegionsCatalog = {
  v: 1,
  frameMeta: {
    originId: 'origin-node',
    galacticCenterKpc: [8.178, 0, 0],
    discOuterCutoffKpc: 16.5,
  },
  presets: {
    landing: {
      id: 'landing',
      label: 'Landing View',
      targetKpc: [8.178, 0, 0],
      distanceKpc: 52,
      azimuthDeg: 22,
      elevationDeg: 38,
    },
    solarQuadrant: {
      id: 'solarQuadrant',
      label: 'Quadrant View',
      targetKpc: [0.4, 0.2, 0],
      distanceKpc: 10.5,
      azimuthDeg: 24,
      elevationDeg: 34,
    },
  },
  regions: [
    {
      id: 'origin-node',
      slug: 'origin-node',
      name: 'Origin Node',
      kind: 'origin',
      positionKpc: [0, 0, 0],
      galactocentricRadiusKpc: 8.178,
      heliocentricDistanceKpc: 0,
      confidence: 'confirmed',
      regime: 'empirical',
      provenance: 'Test fixture',
      summary: 'Origin reference fixture.',
    },
    {
      id: 'landmark-core',
      slug: 'landmark-core',
      name: 'Landmark Core',
      kind: 'landmark',
      positionKpc: [8.178, 0, 0],
      galactocentricRadiusKpc: 0,
      heliocentricDistanceKpc: 8.178,
      confidence: 'confirmed',
      regime: 'empirical',
      provenance: 'Test fixture',
      summary: 'Core landmark fixture.',
    },
  ],
};

describe('<GalaxyView />', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    capturedCanvasProps = null;
    setPendingSpatialNavigationHref(null);
    vi.spyOn(galaxyRepository, 'getCachedGalaxyRegionsCatalog').mockReturnValue(null);
    vi.spyOn(galaxyRepository, 'loadGalaxyRegionsCatalog').mockResolvedValue(MOCK_REGIONS_CATALOG);
    act(() => {
      useCameraStore.getState().reset();
      useUIStore.getState().resetUI();
    });
  });

  afterEach(() => {
    setPendingSpatialNavigationHref(null);
    vi.restoreAllMocks();
  });

  it('renders SpatialShell with Map workspace active, Galaxy breadcrumb, galaxy CanvasLayer, galaxy Minimap, VisorScalePill, and zero PoC HUD controls', async () => {
    const mockRouter = {
      state: {
        location: {
          pathname: '/galaxy',
          searchStr: '',
        },
      },
      navigate: vi.fn(),
      subscribe: vi.fn(() => () => {}),
    };
    vi.mocked(useRouter).mockReturnValue(mockRouter as never);

    render(
      <SpatialEntityProvider>
        <GalaxyView />
      </SpatialEntityProvider>,
    );

    expect(screen.getByTestId('galaxy-view-root')).toBeInTheDocument();
    expect(screen.getByTestId('console-dock-map')).toHaveAttribute('data-active', 'true');
    expect(screen.getByTestId('console-dock-map')).toHaveAttribute('href', '/galaxy');
    expect(useUIStore.getState().lastMapHref).toBe('/galaxy');

    const breadcrumbs = screen.getByTestId('view-breadcrumbs');
    expect(breadcrumbs.textContent).toBe('Galaxy');
    expect(breadcrumbs.querySelector('a')).toBeNull();

    const canvasLayer = screen.getByTestId('canvas-layer');
    expect(canvasLayer).toHaveAttribute('data-scope', 'galaxy');
    expect(typeof capturedCanvasProps?.onDiveToRoute).toBe('function');

    const minimapPanel = screen.getByTestId('minimap-panel');
    expect(minimapPanel).toHaveAttribute('data-scope', 'galaxy');
    expect(screen.getByTestId('minimap-focal-distance')).toHaveTextContent('52.0kpc');

    const visorPill = screen.getByTestId('visor-scale-pill');
    expect(visorPill).toBeInTheDocument();
    expect(screen.getByTestId('visor-focal-distance')).toHaveTextContent('52.0kpc');

    await waitFor(() => {
      expect(screen.getAllByTestId('minimap-marker-item')).toHaveLength(2);
    });

    // GV-009: Zero PoC HUD toggles, checkboxes, or sliders
    expect(screen.queryByRole('checkbox')).toBeNull();
    expect(screen.queryByRole('slider')).toBeNull();
    // No bodies drawer container on /galaxy
    expect(document.querySelector('[data-spatial-region="bodies"]')).toBeNull();
  });

  it('seeds minimap markers synchronously from cached regions catalog and aborts pending load on unmount', () => {
    vi.spyOn(galaxyRepository, 'getCachedGalaxyRegionsCatalog').mockReturnValue(MOCK_REGIONS_CATALOG);
    const loadSpy = vi.spyOn(galaxyRepository, 'loadGalaxyRegionsCatalog');

    render(
      <SpatialEntityProvider>
        <GalaxyView />
      </SpatialEntityProvider>,
    );

    expect(loadSpy).not.toHaveBeenCalled();
    expect(screen.getAllByTestId('minimap-marker-item')).toHaveLength(2);

    vi.spyOn(galaxyRepository, 'getCachedGalaxyRegionsCatalog').mockReturnValue(null);
    let capturedSignal: AbortSignal | undefined;
    loadSpy.mockImplementation((signal) => {
      capturedSignal = signal;
      return new Promise<GalaxyRegionsCatalog>(() => {});
    });

    const { unmount } = render(
      <SpatialEntityProvider>
        <GalaxyView />
      </SpatialEntityProvider>,
    );

    expect(capturedSignal?.aborted).toBe(false);
    unmount();
    expect(capturedSignal?.aborted).toBe(true);
  });

  it('clears savedNeighbourhoodCamera before setting pending navigation href and invoking router.navigate when onDiveToRoute fires', async () => {
    useCameraStore.getState().setSavedNeighbourhoodCamera({
      position: [1, 2, 3],
      target: [4, 5, 6],
      up: [0, 0, 1],
      zoom: 1.5,
      focalDistance: 12,
      centerKey: 'stale-key',
    });

    let pendingDuringNavigate: ReturnType<typeof getPendingSpatialNavigationTarget> = null;
    let savedCameraDuringNavigate: ReturnType<typeof useCameraStore.getState>['savedNeighbourhoodCamera'] = null;
    let resolveNav!: () => void;
    const navigateMock = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          pendingDuringNavigate = getPendingSpatialNavigationTarget();
          savedCameraDuringNavigate = useCameraStore.getState().savedNeighbourhoodCamera;
          resolveNav = resolve;
        }),
    );

    vi.mocked(useRouter).mockReturnValue({
      state: { location: { pathname: '/galaxy', searchStr: '' } },
      navigate: navigateMock,
      subscribe: vi.fn(() => () => {}),
    } as never);

    render(
      <SpatialEntityProvider>
        <GalaxyView />
      </SpatialEntityProvider>,
    );

    const onDiveToRoute = capturedCanvasProps?.onDiveToRoute as
      | ((route: string) => void)
      | undefined;
    expect(typeof onDiveToRoute).toBe('function');

    act(() => {
      onDiveToRoute?.('/neighbourhood?center=sol');
    });

    expect(savedCameraDuringNavigate).toBeNull();
    expect(useCameraStore.getState().savedNeighbourhoodCamera).toBeNull();
    expect(pendingDuringNavigate).toEqual({
      scope: 'neighbourhood',
      workspace: 'map',
    });
    expect(navigateMock).toHaveBeenCalledWith({ href: '/neighbourhood?center=sol' });

    await act(async () => {
      resolveNav();
      await Promise.resolve();
    });
    expect(getPendingSpatialNavigationTarget()).toBeNull();
  });
});
