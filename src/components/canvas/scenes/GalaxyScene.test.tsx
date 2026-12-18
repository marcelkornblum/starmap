import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import React from 'react';
import { render, act, cleanup } from '@testing-library/react';
import { MACRO_GALAXY_FRAME } from '../../../config/referenceFrames';
import {
  DEFAULT_GUIDE_BENCHMARKS,
  GALACTIC_CENTRE_TARGET_ID,
  SOL_REFERENCE_TARGET,
} from '../../../config/referenceTargets';
import { clearDataManifestCache, seedDataManifest } from '../../../data/dataManifestRepository';
import {
  clearDetailsRepositoryCache,
  seedDetailRecord,
} from '../../../data/detailsRepository';
import { GalaxySpatialHashGrid } from '../../../services/galaxy/galaxySpatialHash';
import { useCameraStore } from '../../../stores/useCameraStore';
import { useGalaxyApertureStore } from '../../../stores/useGalaxyApertureStore';
import { GALAXY_CONFIDENCE_CONFIRMED } from '../../../utils/galaxyFieldCodec';
import {
  GalaxyHullKindCode,
  type GalaxyTileEllipsoidRecord,
  type GalaxyTileEntityMetadata,
} from '../../../utils/galaxyTileCodec';
import type { SpatialEntityDefinition } from '../entity';

let capturedEntities: SpatialEntityDefinition[] = [];
let capturedTileEntitiesCallback: ((entities: readonly GalaxyTileEntityMetadata[]) => void) | undefined;
let capturedSyncProps: {
  grid?: GalaxySpatialHashGrid;
  landmarkById?: ReadonlyMap<string, SpatialEntityDefinition>;
  onCommittedActiveEntities?: (entities: SpatialEntityDefinition[]) => void;
} = {};
let capturedViewportProps: {
  frame?: typeof MACRO_GALAXY_FRAME;
  minCameraDistance?: number;
  maxCameraDistance?: number;
  initialSelectedId?: string | null;
  onInspect?: (id: string) => void;
  onSelect?: (id: string | null) => void;
  onFocusChange?: (id: string | null) => void;
} = {};

vi.mock('../viewport/SpatialViewport', () => ({
  SpatialViewport: ({
    frame,
    entities = [],
    children,
    minCameraDistance,
    maxCameraDistance,
    initialSelectedId,
    onInspect,
    onSelect,
    onFocusChange,
  }: {
    frame?: typeof MACRO_GALAXY_FRAME;
    entities?: SpatialEntityDefinition[];
    children?: React.ReactNode;
    minCameraDistance?: number;
    maxCameraDistance?: number;
    initialSelectedId?: string | null;
    onInspect?: (id: string) => void;
    onSelect?: (id: string | null) => void;
    onFocusChange?: (id: string | null) => void;
  }) => {
    capturedEntities = entities;
    capturedViewportProps = {
      frame,
      minCameraDistance,
      maxCameraDistance,
      initialSelectedId,
      onInspect,
      onSelect,
      onFocusChange,
    };
    return <div data-testid="spatial-viewport">{children}</div>;
  },
}));

vi.mock('../galaxy/RelativeVolumetricLayer', () => ({
  RelativeVolumetricLayer: () => <div data-testid="relative-volumetric-layer" />,
}));

vi.mock('../galaxy/GalaxyTileHullsLayer', () => ({
  GalaxyTileHullsLayer: ({
    onActiveEntitiesChange,
  }: {
    onActiveEntitiesChange?: (entities: readonly GalaxyTileEntityMetadata[]) => void;
  }) => {
    capturedTileEntitiesCallback = onActiveEntitiesChange;
    return <div data-testid="galaxy-tile-hulls-layer" />;
  },
}));

vi.mock('./GalaxyApertureSync', () => ({
  GalaxyApertureSync: (props: {
    grid: GalaxySpatialHashGrid;
    landmarkById: ReadonlyMap<string, SpatialEntityDefinition>;
    onCommittedActiveEntities?: (entities: SpatialEntityDefinition[]) => void;
  }) => {
    capturedSyncProps = props;
    return <div data-testid="galaxy-aperture-sync" />;
  },
}));

vi.mock('../galaxy/OuterGalaxyContourLayer', () => ({
  OuterGalaxyContourLayer: () => <div data-testid="outer-galaxy-contour-layer" />,
}));

import { GalaxyScene } from './GalaxyScene';

describe('GalaxyScene', () => {
  beforeEach(() => {
    capturedEntities = [];
    capturedTileEntitiesCallback = undefined;
    capturedSyncProps = {};
    capturedViewportProps = {};
    clearDetailsRepositoryCache();
    clearDataManifestCache();
    useCameraStore.getState().reset();
    useGalaxyApertureStore.getState().resetGalaxyApertureStore();
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    clearDetailsRepositoryCache();
    clearDataManifestCache();
    useGalaxyApertureStore.getState().resetGalaxyApertureStore();
  });

  it('mounts SpatialViewport with MACRO_GALAXY_FRAME, volumetric, tile hulls, and outer contour layers', () => {
    seedDetailRecord(SOL_REFERENCE_TARGET.id, {
      kind: 'system',
      record: {
        id: SOL_REFERENCE_TARGET.id,
        name: 'Sol',
        x: 0,
        y: 0,
        z: 0,
        dist: 0,
        sectorId: 'sector_+000_+000_+000',
        stars: [{ id: 'sol-A', name: 'Sol', componentDesignation: 'A', spectralType: 'G2V', mag: -26.74, absmag: 4.83, reticleType: 'stellar-system' }],
        planets: [],
      },
    });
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
        description: 'Galactic center',
        reticleType: 'stellar-cluster',
      },
    });

    const { getByTestId, queryByRole } = render(<GalaxyScene />);

    expect(capturedViewportProps.frame).toBe(MACRO_GALAXY_FRAME);
    expect(capturedViewportProps.minCameraDistance).toBe(MACRO_GALAXY_FRAME.camera.minDistance);
    expect(capturedViewportProps.maxCameraDistance).toBe(MACRO_GALAXY_FRAME.camera.maxDistance);
    expect(getByTestId('relative-volumetric-layer')).toBeInTheDocument();
    expect(getByTestId('galaxy-tile-hulls-layer')).toBeInTheDocument();
    expect(getByTestId('outer-galaxy-contour-layer')).toBeInTheDocument();
    // Zero extra display sliders or toggles
    expect(queryByRole('slider')).toBeNull();
    expect(queryByRole('switch')).toBeNull();
  });

  it('hydrates Sol and Galactic Centre landmarks strictly from detailsRepository without hardcoded display strings', async () => {
    seedDataManifest({
      v: 1,
      generatedAt: '2026-01-01T00:00:00.000Z',
      files: {
        'details/routing.json': 'details/routing.test.json',
        'details/sol-primary.json': 'details/sol-primary.test.json',
        'details/sectors/sector_+000_+000_+000.json': 'details/sectors/sector_+000_+000_+000.test.json',
        'details/structures/y.json': 'details/structures/y.test.json',
      },
    });

    const fetchMock = vi.fn<typeof fetch>(async (url) => {
      const u = String(url);
      if (u.includes('routing.test.json')) {
        return new Response(
          JSON.stringify({
            v: 1,
            k: ['sector_+000_+000_+000'],
            s: {},
            d: {
              [SOL_REFERENCE_TARGET.id]: 0,
              [GALACTIC_CENTRE_TARGET_ID]: -2,
            },
          }),
          { status: 200 },
        );
      }
      if (u.includes('sector_+000_+000_+000')) {
        return new Response(
          JSON.stringify({
            v: 1,
            i: 'sector_+000_+000_+000',
            c: 1,
            d: {
              [SOL_REFERENCE_TARGET.id]: {
                t: 'sys',
                n: 'Sol',
                p: [0, 0, 0],
                S: [{ i: 'sol-A', n: 'Sol', s: 'G2V', m: -26.74, M: 4.83, rt: 'stellar-system' }],
                E: [],
              },
            },
          }),
          { status: 200 },
        );
      }
      if (u.includes('sol-primary')) {
        return new Response(
          JSON.stringify({
            v: 1,
            i: 'sol-primary',
            c: 1,
            d: {
              [`${SOL_REFERENCE_TARGET.id}-A`]: { t: 'sol', n: 'Sol (Sun)', k: 1, r: 696340, rt: 'star' },
            },
          }),
          { status: 200 },
        );
      }
      if (u.includes('details/structures/y')) {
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

    render(<GalaxyScene />);

    // Structural uppercase fallback prior to async shard hydration
    expect(capturedEntities.find((e) => e.id === SOL_REFERENCE_TARGET.id)?.name).toBe('SOL');
    expect(capturedEntities.find((e) => e.id === SOL_REFERENCE_TARGET.id)?.position).toEqual([0, 0, 0]);

    await act(async () => {
      await vi.waitFor(() => {
        const sol = capturedEntities.find((e) => e.id === SOL_REFERENCE_TARGET.id);
        const sgrA = capturedEntities.find((e) => e.id === GALACTIC_CENTRE_TARGET_ID);
        expect(sol?.name).toBe('Sol');
        expect(sgrA?.name).toBe('Sagittarius A* (Galactic Center)');
        expect(sgrA?.position).toEqual([8.178, 0, 0]);
        expect(sgrA?.classification).toBe('stellar-cluster');
      });
    });
  });

  it('delegates inspect callbacks cleanly without mutating savedNeighbourhoodCamera directly in GalaxyScene', () => {
    seedDetailRecord(SOL_REFERENCE_TARGET.id, {
      kind: 'system',
      record: {
        id: SOL_REFERENCE_TARGET.id,
        name: 'Sol',
        x: 0,
        y: 0,
        z: 0,
        dist: 0,
        sectorId: 'sector_+000_+000_+000',
        stars: [{ id: 'sol-A', name: 'Sol', componentDesignation: 'A', spectralType: 'G2V', mag: -26.74, absmag: 4.83, reticleType: 'stellar-system' }],
        planets: [],
      },
    });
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
        description: 'Galactic center',
        reticleType: 'stellar-cluster',
      },
    });

    const stalePose = {
      position: [10, -20, 15] as [number, number, number],
      target: [10, 5, 0] as [number, number, number],
      up: [0, 0, 1] as [number, number, number],
      zoom: 1,
      focalDistance: 25,
      centerKey: '10,5,0',
    };
    useCameraStore.getState().setSavedNeighbourhoodCamera(stalePose);

    const onInspectEntity = vi.fn();
    const extraLandmark: SpatialEntityDefinition = {
      id: 'extra-landmark',
      name: 'Carina Nebula',
      position: [0.5, -2.3, 0],
      classification: 'stellar-cluster',
    };

    render(<GalaxyScene additionalEntities={[extraLandmark]} onInspectEntity={onInspectEntity} />);

    expect(capturedEntities.some((e) => e.id === 'extra-landmark')).toBe(true);

    act(() => {
      capturedViewportProps.onInspect?.(GALACTIC_CENTRE_TARGET_ID);
    });
    expect(useCameraStore.getState().savedNeighbourhoodCamera).toEqual(stalePose);
    expect(onInspectEntity).toHaveBeenCalledWith(GALACTIC_CENTRE_TARGET_ID);

    act(() => {
      capturedViewportProps.onInspect?.(SOL_REFERENCE_TARGET.id);
    });
    expect(useCameraStore.getState().savedNeighbourhoodCamera).toEqual(stalePose);
    expect(onInspectEntity).toHaveBeenCalledWith(SOL_REFERENCE_TARGET.id);
  });

  it('indexes streamed tile entities with landmarks, mounts GalaxyApertureSync, and updates active entities on commit', () => {
    const externalOnTileEntities = vi.fn();
    const tileCloud: GalaxyTileEllipsoidRecord = {
      entityId: 'co-miville-12',
      name: 'Cloud 12',
      kindCode: GalaxyHullKindCode.MolecularCloud,
      confidenceCode: GALAXY_CONFIDENCE_CONFIRMED,
      characteristicRadiusPc: 250,
      centerKpc: [1.2, 0.3, -0.1],
      semiAxesKpc: [0.3, 0.2, 0.2],
      quaternion: [0, 0, 0, 1],
    };

    const { getByTestId } = render(
      <GalaxyScene onActiveTileEntitiesChange={externalOnTileEntities} />,
    );

    expect(getByTestId('galaxy-aperture-sync')).toBeInTheDocument();
    expect(capturedSyncProps.grid?.getItemIndexById(SOL_REFERENCE_TARGET.id)).toBeDefined();

    act(() => {
      capturedTileEntitiesCallback?.([tileCloud]);
    });

    expect(externalOnTileEntities).toHaveBeenCalledWith([tileCloud]);
    expect(capturedSyncProps.grid?.getItemIndexById('co-miville-12')).toBeDefined();

    const committed: SpatialEntityDefinition[] = [
      {
        id: 'co-miville-12',
        name: 'Cloud 12',
        position: [1.2, 0.3, -0.1],
        classification: 'stellar-cluster',
        alwaysShowActiveLabel: true,
      },
    ];
    act(() => {
      capturedSyncProps.onCommittedActiveEntities?.(committed);
    });

    expect(capturedEntities).toEqual(committed);
  });

  it('suppresses Sol origin landmark when a sub-kiloparsec benchmark star is focused via useGalaxyApertureStore', () => {
    seedDetailRecord(SOL_REFERENCE_TARGET.id, {
      kind: 'system',
      record: {
        id: SOL_REFERENCE_TARGET.id,
        name: 'Origin Star',
        x: 0,
        y: 0,
        z: 0,
        dist: 0,
        sectorId: 'sector_+000_+000_+000',
        stars: [{ id: 'sol-A', name: 'Origin Star', componentDesignation: 'A', spectralType: 'G2V', mag: -26.74, absmag: 4.83, reticleType: 'stellar-system' }],
        planets: [],
      },
    });

    render(<GalaxyScene />);
    expect(capturedEntities.some((e) => e.id === SOL_REFERENCE_TARGET.id)).toBe(true);

    act(() => {
      useGalaxyApertureStore.getState().setFocusedOverrideEntity({
        id: DEFAULT_GUIDE_BENCHMARKS.stellarBenchmarkId,
        name: 'Nearby Benchmark',
        position: [0.003, 0.001, -0.003],
        classification: 'stellar-system',
      });
    });

    expect(capturedEntities.some((e) => e.id === SOL_REFERENCE_TARGET.id)).toBe(false);
    expect(
      capturedEntities.some((e) => e.id === DEFAULT_GUIDE_BENCHMARKS.stellarBenchmarkId),
    ).toBe(true);
    expect(capturedSyncProps.grid?.getItemIndexById(SOL_REFERENCE_TARGET.id)).toBeUndefined();
    expect(
      capturedSyncProps.grid?.getItemIndexById(DEFAULT_GUIDE_BENCHMARKS.stellarBenchmarkId),
    ).toBeDefined();
  });

  it('preserves committedApertureEntities array reference identity and resets useGalaxyApertureStore on unmount', () => {
    const { unmount } = render(<GalaxyScene />);
    const committed: SpatialEntityDefinition[] = [
      {
        id: 'co-miville-12',
        name: 'Cloud 12',
        position: [1.2, 0.3, -0.1],
        classification: 'stellar-cluster',
      },
    ];

    act(() => {
      capturedSyncProps.onCommittedActiveEntities?.(committed);
      useGalaxyApertureStore.getState().commitApertureSnapshot({
        rankedCandidates: [
          {
            id: 'co-miville-12',
            name: 'Cloud 12',
            positionKpc: [1.2, 0.3, -0.1],
            isLandmark: false,
          },
        ],
        activeOrderedIds: ['co-miville-12'],
        focusPointKpc: [0, 0, 0],
        apertureRadiusKpc: 4,
      });
    });

    expect(capturedEntities).toBe(committed);
    expect(useGalaxyApertureStore.getState().rankedCandidates).toHaveLength(1);

    unmount();
    expect(useGalaxyApertureStore.getState().rankedCandidates).toEqual([]);
    expect(useGalaxyApertureStore.getState().activeOrderedIds).toEqual([]);
  });
});
