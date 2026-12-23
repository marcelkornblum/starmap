import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { useRouter } from '@tanstack/react-router';
import { SpatialEntityProvider } from '../components/canvas/entity/SpatialEntityProvider';
import { createSpatialEntityStore } from '../components/canvas/entity/SpatialEntityStore';
import { SpatialEntityStoreContext } from '../components/canvas/entity/SpatialEntityContext';
import { RootCanvasStageContext } from '../components/domain/CanvasLayer/RootCanvasStageContext';
import {
  GALACTIC_CENTRE_TARGET_ID,
  SOL_REFERENCE_TARGET,
} from '../config/referenceTargets';
import { clearDataManifestCache, seedDataManifest } from '../data/dataManifestRepository';
import { clearDetailsRepositoryCache, seedDetailRecord } from '../data/detailsRepository';
import { getStageCallbacks } from '../stores/canvasStageCallbacks';
import { useCameraStore } from '../stores/useCameraStore';
import { useCanvasStageStore } from '../stores/useCanvasStageStore';
import type { CompactSearchEntry } from '../utils/compactDataTypes';
import { GalaxyView } from './GalaxyView';

vi.mock('@tanstack/react-router', () => ({
  useParams: vi.fn(() => ({})),
  useSearch: vi.fn(() => ({})),
  useRouter: vi.fn(() => undefined),
}));

const corpus: CompactSearchEntry[] = [
  { i: SOL_REFERENCE_TARGET.id, n: 'Sol', p: [0, 0, 0] },
];

describe('<GalaxyView />', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(useRouter).mockReturnValue(undefined as never);
    clearDetailsRepositoryCache();
    clearDataManifestCache();
    useCameraStore.getState().reset();
    useCanvasStageStore.getState().resetCanvasStageStore();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    clearDetailsRepositoryCache();
    clearDataManifestCache();
  });

  it('renders galaxy spatial shell, Map console dock, Galaxy breadcrumb, search, minimap, visor pill in kpc, and landing poseMode without bodies/details or extra sliders', async () => {
    await act(async () => {
      render(
        <SpatialEntityProvider>
          <GalaxyView
            initialCorpus={corpus}
            locationPathname="/galaxy"
            locationSearch=""
          />
        </SpatialEntityProvider>,
      );
    });

    expect(screen.getByTestId('galaxy-view-root')).toBeInTheDocument();
    expect(screen.getByTestId('console-dock')).toBeInTheDocument();
    expect(screen.getByTestId('console-dock-map').getAttribute('data-active')).toBe('true');

    const breadcrumbs = screen.getByTestId('view-breadcrumbs');
    expect(breadcrumbs.textContent).toBe('Galaxy');
    expect(breadcrumbs.querySelector('a')).toBeNull();

    expect(screen.getByTestId('search-root')).toBeInTheDocument();
    expect(screen.getByTestId('search-panel').getAttribute('data-scope')).toBe('galaxy');

    const minimap = screen.getByTestId('minimap-panel');
    expect(minimap.getAttribute('data-scope')).toBe('galaxy');
    expect(screen.getByTestId('minimap-focal-distance').textContent).toContain('kpc');

    const visor = screen.getByTestId('visor-scale-pill');
    expect(visor).toBeInTheDocument();
    expect(screen.getByTestId('visor-focal-distance').textContent).toContain('kpc');

    const canvasLayer = screen.getByTestId('canvas-layer');
    expect(canvasLayer.getAttribute('data-scope')).toBe('galaxy');
    expect(canvasLayer.getAttribute('data-pose-mode')).toBe('landing');

    // Zero extra controls, zero BodiesPanel / DetailsPanel (Track 04 scope)
    expect(screen.queryByTestId('spatial-shell-bodies-toggle')).toBeNull();
    expect(screen.queryByTestId('bodies-panel')).toBeNull();
    expect(screen.queryByTestId('details-panel')).toBeNull();
    expect(screen.queryByTestId('control-bar')).toBeNull();
    expect(screen.queryByRole('slider')).toBeNull();
    expect(screen.queryByRole('switch')).toBeNull();
  });

  it('parses ?pose=solar-quadrant, ?center=..., ?dist=..., and ?focus=... and forwards them to CanvasLayer and stageProps', async () => {
    seedDetailRecord(GALACTIC_CENTRE_TARGET_ID, {
      kind: 'structure',
      record: {
        id: GALACTIC_CENTRE_TARGET_ID,
        name: 'Sagittarius A* (Galactic Center)',
        type: 'DeepSkyLandmark',
        x: 8178,
        y: 0,
        z: 0,
        dist: 8178,
        designations: ['Sagittarius A*'],
        description: 'Galactic centre',
        reticleType: 'stellar-cluster',
      },
    });

    const { rerender } = await act(async () =>
      render(
        <SpatialEntityProvider>
          <RootCanvasStageContext.Provider value={true}>
            <GalaxyView
              initialCorpus={corpus}
              locationPathname="/galaxy"
              locationSearch="?pose=solar-quadrant&dist=12.5"
            />
          </RootCanvasStageContext.Provider>
        </SpatialEntityProvider>,
      ),
    );

    const slot = screen.getByTestId('canvas-layer-slot');
    expect(slot.getAttribute('data-scope')).toBe('galaxy');
    expect(slot.getAttribute('data-pose-mode')).toBe('solar-quadrant');
    expect(slot.getAttribute('data-camera-dist')).toBe('12.5');
    expect(useCanvasStageStore.getState().stageProps).toMatchObject({
      scope: 'galaxy',
      poseMode: 'solar-quadrant',
      cameraDistance: 12.5,
    });
    expect(screen.getByTestId('visor-focal-distance').textContent).toContain('12.5');
    expect(screen.getByTestId('visor-focal-distance').textContent).toContain('kpc');

    await act(async () => {
      rerender(
        <SpatialEntityProvider>
          <RootCanvasStageContext.Provider value={true}>
            <GalaxyView
              initialCorpus={corpus}
              locationPathname="/galaxy"
              locationSearch={`?center=${GALACTIC_CENTRE_TARGET_ID}&focus=${GALACTIC_CENTRE_TARGET_ID}&dist=14`}
            />
          </RootCanvasStageContext.Provider>
        </SpatialEntityProvider>,
      );
    });

    expect(slot.getAttribute('data-pose-mode')).toBe('landing');
    expect(slot.getAttribute('data-center-id')).toBe(GALACTIC_CENTRE_TARGET_ID);
    expect(slot.getAttribute('data-center-coords')).toBe('8.178,0,0');
    expect(slot.getAttribute('data-camera-dist')).toBe('14');
  });

  it('clears savedNeighbourhoodCamera and navigates to /neighbourhood?center=sol when onInspect fires for Sol', async () => {
    const navigateSpy = vi.fn().mockResolvedValue(undefined);
    vi.mocked(useRouter).mockReturnValue({ navigate: navigateSpy } as never);

    useCameraStore.getState().setSavedNeighbourhoodCamera({
      position: [10, -20, 15],
      target: [3, 4, -1],
      up: [0, 0, 1],
      zoom: 1.5,
      focalDistance: 25,
      centerKey: '3,4,-1',
    });

    await act(async () => {
      render(
        <SpatialEntityProvider>
          <RootCanvasStageContext.Provider value={true}>
            <GalaxyView
              initialCorpus={corpus}
              locationPathname="/galaxy"
              locationSearch=""
            />
          </RootCanvasStageContext.Provider>
        </SpatialEntityProvider>,
      );
    });

    await act(async () => {
      getStageCallbacks().onInspect?.(SOL_REFERENCE_TARGET.id);
    });

    expect(useCameraStore.getState().savedNeighbourhoodCamera).toBeNull();
    expect(navigateSpy).toHaveBeenCalledWith({
      to: '/neighbourhood',
      search: { center: SOL_REFERENCE_TARGET.id },
    });
  });

  it('handles non-Sol inspect/select/focus updates and ?center=x,y,z / ?center=sol resolution', async () => {
    const navigateSpy = vi.fn().mockResolvedValue(undefined);
    vi.mocked(useRouter).mockReturnValue({ navigate: navigateSpy } as never);

    const { rerender } = await act(async () =>
      render(
        <SpatialEntityProvider>
          <RootCanvasStageContext.Provider value={true}>
            <GalaxyView
              initialCorpus={corpus}
              locationPathname="/galaxy"
              locationSearch={`?center=${SOL_REFERENCE_TARGET.id}`}
            />
          </RootCanvasStageContext.Provider>
        </SpatialEntityProvider>,
      ),
    );

    const slot = screen.getByTestId('canvas-layer-slot');
    expect(slot.getAttribute('data-center-id')).toBe(SOL_REFERENCE_TARGET.id);
    expect(slot.getAttribute('data-center-coords')).toBe('0,0,0');

    await act(async () => {
      getStageCallbacks().onInspect?.(GALACTIC_CENTRE_TARGET_ID);
    });
    expect(useCameraStore.getState().canvasFocusedSlugs.has(GALACTIC_CENTRE_TARGET_ID)).toBe(true);
    expect(navigateSpy).toHaveBeenCalledWith(
      expect.objectContaining({ to: '/galaxy', replace: true }),
    );

    await act(async () => {
      getStageCallbacks().onFocusChange?.(null);
    });
    expect(useCameraStore.getState().canvasFocusedSlugs.size).toBe(0);

    await act(async () => {
      rerender(
        <SpatialEntityProvider>
          <RootCanvasStageContext.Provider value={true}>
            <GalaxyView
              initialCorpus={corpus}
              locationPathname="/galaxy"
              locationSearch="?center=1.5,-2,0.5"
            />
          </RootCanvasStageContext.Provider>
        </SpatialEntityProvider>,
      );
    });
    expect(slot.getAttribute('data-center-coords')).toBe('1.5,-2,0.5');
    expect(slot.getAttribute('data-center-id')).toBeNull();
  });

  it('reactively fetches and hydrates resolvedCenterCoordinates to [8.178, 0, 0] on cold load /galaxy?center=sagittarius-a-star', async () => {
    seedDataManifest({
      v: 1,
      generatedAt: '2026-01-01T00:00:00.000Z',
      files: {
        'details/routing.json': 'details/routing.test.json',
        'details/structures/y.json': 'details/structures/y.test.json',
      },
    });

    const fetchMock = vi.fn<typeof fetch>(async (url) => {
      const u = String(url);
      if (u.includes('routing.test.json')) {
        return new Response(
          JSON.stringify({
            v: 1,
            k: [],
            s: {},
            d: { [GALACTIC_CENTRE_TARGET_ID]: -2 },
          }),
          { status: 200 },
        );
      }
      if (u.includes('details/structures/y.test.json')) {
        return new Response(
          JSON.stringify({
            v: 1,
            i: 'y',
            c: 1,
            d: {
              [GALACTIC_CENTRE_TARGET_ID]: {
                t: 'str',
                n: 'Sagittarius A* (Galactic Center)',
                k: 10,
                p: [8178, 0, 0],
                rt: 'stellar-cluster',
              },
            },
          }),
          { status: 200 },
        );
      }
      return new Response('Not Found', { status: 404 });
    });
    vi.stubGlobal('fetch', fetchMock);

    await act(async () => {
      render(
        <SpatialEntityProvider>
          <RootCanvasStageContext.Provider value={true}>
            <GalaxyView
              initialCorpus={corpus}
              locationPathname="/galaxy"
              locationSearch={`?center=${GALACTIC_CENTRE_TARGET_ID}`}
            />
          </RootCanvasStageContext.Provider>
        </SpatialEntityProvider>,
      );
    });

    const slot = screen.getByTestId('canvas-layer-slot');
    expect(slot.getAttribute('data-center-id')).toBe(GALACTIC_CENTRE_TARGET_ID);

    await act(async () => {
      await vi.waitFor(() => {
        expect(slot.getAttribute('data-center-coords')).toBe('8.178,0,0');
        expect(useCanvasStageStore.getState().stageProps?.centerCoordinates).toEqual([8.178, 0, 0]);
      });
    });
  });

  it('reactively updates resolvedCenterCoordinates when entity coordinates arrive in SpatialEntityStore', async () => {
    const entityStore = createSpatialEntityStore();

    await act(async () => {
      render(
        <SpatialEntityStoreContext.Provider value={entityStore}>
          <RootCanvasStageContext.Provider value={true}>
            <GalaxyView
              initialCorpus={corpus}
              locationPathname="/galaxy"
              locationSearch={`?center=${GALACTIC_CENTRE_TARGET_ID}`}
            />
          </RootCanvasStageContext.Provider>
        </SpatialEntityStoreContext.Provider>,
      );
    });

    const slot = screen.getByTestId('canvas-layer-slot');
    expect(slot.getAttribute('data-center-coords')).toBeNull();

    await act(async () => {
      entityStore.getState().registerEntity({
        id: GALACTIC_CENTRE_TARGET_ID,
        name: 'Sagittarius A* (Galactic Center)',
        position: [8.178, 0, 0],
        classification: 'stellar-cluster',
      });
    });

    expect(slot.getAttribute('data-center-coords')).toBe('8.178,0,0');
  });
});
