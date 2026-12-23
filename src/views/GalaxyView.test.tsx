import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { useRouter } from '@tanstack/react-router';
import { shouldSuppressSolOriginLandmark } from '../components/canvas/scenes/galaxyLandmarkResolver';
import { SpatialEntityProvider } from '../components/canvas/entity/SpatialEntityProvider';
import { createSpatialEntityStore } from '../components/canvas/entity/SpatialEntityStore';
import { SpatialEntityStoreContext } from '../components/canvas/entity/SpatialEntityContext';
import { RootCanvasStageContext } from '../components/domain/CanvasLayer/RootCanvasStageContext';
import {
  DEFAULT_GUIDE_BENCHMARKS,
  GALACTIC_CENTRE_TARGET_ID,
  SOL_REFERENCE_TARGET,
} from '../config/referenceTargets';
import { clearDataManifestCache, seedDataManifest } from '../data/dataManifestRepository';
import {
  clearDetailsRepositoryCache,
  seedDetailRecord,
  seedSummaryNode,
} from '../data/detailsRepository';
import { getStageCallbacks } from '../stores/canvasStageCallbacks';
import { useApertureStore } from '../stores/useApertureStore';
import { useCameraStore } from '../stores/useCameraStore';
import { useCanvasStageStore } from '../stores/useCanvasStageStore';
import { useUIStore } from '../stores/useUIStore';
import type { CompactSearchEntry } from '../utils/compactDataTypes';
import { getShardKey } from '../utils/compactDataCodec';
import { GALAXY_CONFIDENCE_CANDIDATE, GALAXY_CONFIDENCE_CONFIRMED } from '../config/galacticConstants';
import { GalaxyHullKindCode } from '../utils/galaxyTileCodec';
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
    useApertureStore.getState().resetApertureStore();
    useUIStore.getState().resetUI();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    clearDetailsRepositoryCache();
    clearDataManifestCache();
    useApertureStore.getState().resetApertureStore();
    useUIStore.getState().resetUI();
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

    expect(screen.getByTestId('spatial-shell-bodies-toggle')).toBeInTheDocument();
    expect(screen.getByTestId('bodies-panel').getAttribute('data-scope')).toBe('galaxy');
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
        position: [8178, 0, 0],
        classification: 'stellar-cluster',
      });
    });

    expect(slot.getAttribute('data-center-coords')).toBe('8.178,0,0');
  });

  it('cold-loads /galaxy?focus=radcliffe-wave from details/structures/<shard>.json into DetailsPanel and syncs override entity', async () => {
    const radcliffeShardKey = getShardKey('radcliffe-wave');
    const logicalShardPath = `details/structures/${radcliffeShardKey}.json`;
    const testShardPath = `details/structures/${radcliffeShardKey}.test.json`;
    seedDataManifest({
      v: 1,
      generatedAt: '2026-01-01T00:00:00.000Z',
      files: {
        'details/routing.json': 'details/routing.test.json',
        [logicalShardPath]: testShardPath,
      },
    });

    const fetchMock = vi.fn<typeof fetch>(async (url) => {
      const u = String(url);
      if (u.includes('routing.test.json')) {
        return new Response(
          JSON.stringify({ v: 1, k: [], s: {}, d: { 'radcliffe-wave': -2 } }),
          { status: 200 },
        );
      }
      if (u.includes(testShardPath)) {
        return new Response(
          JSON.stringify({
            v: 1,
            i: radcliffeShardKey,
            c: 1,
            d: {
              'radcliffe-wave': {
                t: 'str',
                n: 'Radcliffe Wave',
                k: 10,
                p: [100, -400, 20],
                r: 420,
                sc: 'Alves et al. (2020)',
                C: 1,
                rt: 'ism',
              },
            },
          }),
          { status: 200 },
        );
      }
      return new Response('Not Found', { status: 404 });
    });
    vi.stubGlobal('fetch', fetchMock);

    const entityStore = createSpatialEntityStore();
    useUIStore.getState().setDetailsDetent('collapsed');

    await act(async () => {
      render(
        <SpatialEntityStoreContext.Provider value={entityStore}>
          <RootCanvasStageContext.Provider value={true}>
            <GalaxyView
              initialCorpus={corpus}
              locationPathname="/galaxy"
              locationSearch="?focus=radcliffe-wave"
            />
          </RootCanvasStageContext.Provider>
        </SpatialEntityStoreContext.Provider>,
      );
    });

    await act(async () => {
      await vi.waitFor(() => {
        const panel = screen.getByTestId('details-panel');
        expect(panel).toBeInTheDocument();
        expect(panel.getAttribute('data-entity-id')).toBe('radcliffe-wave');
        expect(panel.getAttribute('data-focused-kind')).toBe('structure');
        expect(panel.textContent).toContain('Radcliffe Wave');
      });
    });

    expect(useUIStore.getState().detailsDetent).toBe('peek');
    expect(useApertureStore.getState().focusedOverrideEntity?.id).toBe('radcliffe-wave');
    expect(useApertureStore.getState().focusedOverrideEntity?.position).toEqual([100, -400, 20]);
    expect(useApertureStore.getState().focusedOverrideEntity?.data?.reticleType).toBe('ism');
    expect(screen.getByTestId('canvas-layer-slot').getAttribute('data-center-coords')).toBe('0.1,-0.4,0.02');
    expect(entityStore.getState().focusedId).toBe('radcliffe-wave');
    expect(entityStore.getState().entities['radcliffe-wave']?.position).toEqual([100, -400, 20]);
  });

  it('scales parsec search-corpus coordinates to kiloparsecs on cold-load /galaxy?focus=radcliffe-wave without 1000x inflation', async () => {
    const corpusWithRadcliffePc: CompactSearchEntry[] = [
      ...corpus,
      { i: 'radcliffe-wave', n: 'Radcliffe Wave', k: 5, p: [-280, 180, 45], r: 1480, V: 'g' },
    ];
    const entityStore = createSpatialEntityStore();

    await act(async () => {
      render(
        <SpatialEntityStoreContext.Provider value={entityStore}>
          <RootCanvasStageContext.Provider value={true}>
            <GalaxyView
              initialCorpus={corpusWithRadcliffePc}
              locationPathname="/galaxy"
              locationSearch="?focus=radcliffe-wave"
            />
          </RootCanvasStageContext.Provider>
        </SpatialEntityStoreContext.Provider>,
      );
    });

    const slot = screen.getByTestId('canvas-layer-slot');
    expect(slot.getAttribute('data-center-id')).toBe('radcliffe-wave');
    expect(slot.getAttribute('data-center-coords')).toBe('-0.28,0.18,0.045');
    expect(entityStore.getState().entities['radcliffe-wave']?.position).toEqual([-280, 180, 45]);
  });

  it('preserves Tau Ceti on climb to /galaxy?pose=solar-quadrant&focus=tau-ceti, suppresses Sol overlap, and re-enters /neighbourhood', async () => {
    const navigateSpy = vi.fn().mockResolvedValue(undefined);
    vi.mocked(useRouter).mockReturnValue({ navigate: navigateSpy } as never);
    const tauId = DEFAULT_GUIDE_BENCHMARKS.stellarBenchmarkId;
    const extendedCorpus: CompactSearchEntry[] = [
      ...corpus,
      { i: tauId, n: 'Tau Ceti', p: [3.1, 1.5, -1.0], m: [3.5, 'G8V', 4, 1], c: 'stars' },
    ];

    seedDetailRecord(tauId, {
      kind: 'system',
      record: {
        id: tauId,
        name: 'Tau Ceti',
        x: 3.1,
        y: 1.5,
        z: -1.0,
        dist: 3.65,
        sectorId: 'sector_+000_+000_+000',
        stars: [
          {
            id: `${tauId}-A`,
            name: 'Tau Ceti',
            componentDesignation: 'A',
            spectralType: 'G8V',
            mag: 3.5,
            absmag: 5.69,
            reticleType: 'stellar-system',
          },
        ],
        planets: [],
      },
    });
    seedSummaryNode(tauId, {
      id: tauId,
      name: 'Tau Ceti',
      x: 3.1,
      y: 1.5,
      z: -1.0,
      dist: 3.65,
      mag: 3.5,
      absmag: 5.69,
      spect: 'G8V',
      starCount: 1,
      planetCount: 4,
      hasHabitableCandidate: true,
      sectorId: 'sector_+000_+000_+000',
    });

    useCameraStore.getState().setSavedNeighbourhoodCamera({
      position: [10, -20, 15],
      target: [3.1, 1.5, -1.0],
      up: [0, 0, 1],
      zoom: 1,
      focalDistance: 25,
      centerKey: '3.1,1.5,-1',
    });

    const entityStore = createSpatialEntityStore();
    await act(async () => {
      render(
        <SpatialEntityStoreContext.Provider value={entityStore}>
          <RootCanvasStageContext.Provider value={true}>
            <GalaxyView
              initialCorpus={extendedCorpus}
              locationPathname="/galaxy"
              locationSearch={`?pose=solar-quadrant&focus=${tauId}`}
            />
          </RootCanvasStageContext.Provider>
        </SpatialEntityStoreContext.Provider>,
      );
    });

    const panel = screen.getByTestId('details-panel');
    expect(panel.getAttribute('data-entity-id')).toBe(tauId);
    expect(panel.getAttribute('data-focused-kind')).toBe('system');
    expect(panel.textContent).toContain('Tau Ceti');

    const zoomCta = screen.getByTestId('details-button-system-details');
    expect(zoomCta.textContent).toBe('Zoom to Neighbourhood');
    expect(zoomCta.getAttribute('href')).toBe(`/neighbourhood?center=${tauId}&focus=${tauId}`);

    const override = useApertureStore.getState().focusedOverrideEntity;
    expect(override?.id).toBe(tauId);
    expect(override?.position).toEqual([3.1, 1.5, -1]);
    expect(shouldSuppressSolOriginLandmark(override)).toBe(true);

    await act(async () => {
      getStageCallbacks().onInspect?.(tauId);
    });

    expect(useCameraStore.getState().savedNeighbourhoodCamera).toBeNull();
    expect(navigateSpy).toHaveBeenCalledWith({
      to: '/neighbourhood',
      search: { center: tauId, focus: tauId },
    });
  });

  it('renders ranked Galactic regions in BodiesPanel scope="galaxy" with bidirectional hover sync', async () => {
    const entityStore = createSpatialEntityStore();

    await act(async () => {
      render(
        <SpatialEntityStoreContext.Provider value={entityStore}>
          <RootCanvasStageContext.Provider value={true}>
            <GalaxyView
              initialCorpus={corpus}
              locationPathname="/galaxy"
              locationSearch="?pose=solar-quadrant"
            />
          </RootCanvasStageContext.Provider>
        </SpatialEntityStoreContext.Provider>,
      );
    });

    await act(async () => {
      useApertureStore.getState().commitApertureSnapshot({
        scope: 'galaxy',
        rankedItems: [
          {
            item: {
              id: 'radcliffe-wave',
              name: 'Radcliffe Wave',
              sourceKind: 'structure',
              position: [0.1, -0.4, 0.02],
              characteristicRadius: 0.42,
              aabb: [-0.32, -0.82, -0.4, 0.52, 0.02, 0.44],
              geometry: { kind: 'sphere', radius: 0.42 },
              kindCode: GalaxyHullKindCode.RadcliffeSpine,
              confidenceCode: GALAXY_CONFIDENCE_CONFIRMED,
              isLandmark: true,
            },
            distanceSq: 0.1,
            centerDistanceSq: 0.1,
            distanceToFocus: 0.3,
            anchorPosition: [0.1, -0.4, 0.02],
            isAnchorClamped: false,
            score: 1,
          },
          {
            item: {
              id: 'co-miville-12',
              name: 'Cloud 12',
              sourceKind: 'structure',
              position: [1.2, 0.3, -0.05],
              characteristicRadius: 0.2,
              aabb: [1.0, 0.1, -0.25, 1.4, 0.5, 0.15],
              geometry: { kind: 'sphere', radius: 0.2 },
              kindCode: GalaxyHullKindCode.MolecularCloud,
              confidenceCode: GALAXY_CONFIDENCE_CANDIDATE,
              isLandmark: false,
            },
            distanceSq: 0.6,
            centerDistanceSq: 0.6,
            distanceToFocus: 0.8,
            anchorPosition: [1.2, 0.3, -0.05],
            isAnchorClamped: false,
            score: 0.5,
          },
        ],
        activeOrderedIds: ['radcliffe-wave', 'co-miville-12'],
        activeSpatialEntities: [],
        pinnedSpatialEntities: [],
        labelAnchorsById: {},
        totalInApertureCount: 2,
        effectiveCutoff: 96,
        viewportWidthPx: 1440,
        focusPoint: [0.4, 0.2, 0],
        apertureRadius: 4.5,
        revision: 1,
        isHydrated: true,
      });
    });

    const bodiesPanel = screen.getByTestId('bodies-panel');
    expect(bodiesPanel.getAttribute('data-scope')).toBe('galaxy');
    const items = screen.getAllByTestId('bodies-galaxy-region-item');
    expect(items.map((el) => el.getAttribute('data-region-id'))).toEqual([
      'radcliffe-wave',
      'co-miville-12',
    ]);

    const firstItem = items[0];
    if (!firstItem) {
      throw new Error('Expected at least one galaxy region row');
    }
    await act(async () => {
      fireEvent.mouseEnter(firstItem);
    });
    expect(entityStore.getState().hoveredId).toBe('radcliffe-wave');

    await act(async () => {
      fireEvent.mouseLeave(firstItem);
    });
    expect(entityStore.getState().hoveredId).toBeNull();

    await act(async () => {
      entityStore.getState().setHovered('co-miville-12');
    });

    expect(
      screen
        .getAllByTestId('bodies-galaxy-region-item')
        .find((el) => el.getAttribute('data-region-id') === 'co-miville-12')
        ?.getAttribute('data-hovered'),
    ).toBe('true');
  });

  it('re-opens DetailsPanel when navigating to /galaxy?focus=radcliffe-wave with isDetailsOpen false and detailsDetent collapsed', async () => {
    seedDetailRecord('radcliffe-wave', {
      kind: 'structure',
      record: {
        id: 'radcliffe-wave',
        name: 'Radcliffe Wave',
        type: 'InterstellarMedium',
        x: 100,
        y: -400,
        z: 20,
        dist: 412,
        designations: ['Radcliffe Wave'],
        description: 'Local kpc-scale dense gas wave',
        reticleType: 'ism',
      },
    });

    useUIStore.setState({ isDetailsOpen: false, detailsDetent: 'collapsed' });

    await act(async () => {
      render(
        <SpatialEntityProvider>
          <RootCanvasStageContext.Provider value={true}>
            <GalaxyView
              initialCorpus={corpus}
              locationPathname="/galaxy"
              locationSearch="?focus=radcliffe-wave"
            />
          </RootCanvasStageContext.Provider>
        </SpatialEntityProvider>,
      );
    });

    const panel = screen.getByTestId('details-panel');
    expect(panel).toBeVisible();
    expect(panel.getAttribute('data-entity-id')).toBe('radcliffe-wave');
    expect(useUIStore.getState().isDetailsOpen).toBe(true);
    expect(useUIStore.getState().detailsDetent).toBe('peek');
  });

  it('forwards onPanCommit to stageProps which replaces ?center in the URL and toggles suppressCenterTransition on matching echo', async () => {
    const navigateSpy = vi.fn().mockResolvedValue(undefined);
    vi.mocked(useRouter).mockReturnValue({ navigate: navigateSpy } as never);

    let rerenderFn!: (ui: React.ReactElement) => void;
    await act(async () => {
      const rendered = render(
        <SpatialEntityProvider>
          <RootCanvasStageContext.Provider value={true}>
            <GalaxyView initialCorpus={corpus} locationPathname="/galaxy" locationSearch="" />
          </RootCanvasStageContext.Provider>
        </SpatialEntityProvider>,
      );
      rerenderFn = rendered.rerender;
    });

    const onPanCommit = getStageCallbacks().onPanCommit;
    expect(onPanCommit).toBeTypeOf('function');

    await act(async () => {
      onPanCommit?.([1.24, -0.51, 0.12]);
    });
    expect(navigateSpy).toHaveBeenCalledWith({
      to: '.',
      replace: true,
      search: expect.any(Function),
    });
    const searchUpdater = navigateSpy.mock.calls[0]?.[0]?.search as (
      prev: Record<string, unknown>,
    ) => Record<string, unknown>;
    expect(searchUpdater({})).toEqual({ center: '1.2,-0.5,0.1' });

    await act(async () => {
      rerenderFn(
        <SpatialEntityProvider>
          <RootCanvasStageContext.Provider value={true}>
            <GalaxyView
              initialCorpus={corpus}
              locationPathname="/galaxy"
              locationSearch="?center=1.2,-0.5,0.1"
            />
          </RootCanvasStageContext.Provider>
        </SpatialEntityProvider>,
      );
    });
    expect(useCanvasStageStore.getState().stageProps?.suppressCenterTransition).toBe(true);
  });
});
