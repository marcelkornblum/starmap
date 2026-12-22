import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import React from 'react';
import { render, act, cleanup } from '@testing-library/react';
import { GALAXY_CONFIDENCE_CONFIRMED } from '../../../config/galacticConstants';
import { MACRO_GALAXY_FRAME } from '../../../config/referenceFrames';
import {
  DEFAULT_GUIDE_BENCHMARKS,
  GALACTIC_CENTRE_TARGET_ID,
  SOL_REFERENCE_TARGET,
} from '../../../config/referenceTargets';
import { clearDataManifestCache } from '../../../data/dataManifestRepository';
import {
  clearDetailsRepositoryCache,
  seedDetailRecord,
} from '../../../data/detailsRepository';
import type { ApertureCandidateSpatialIndex } from '../../../services/aperture/apertureTypes';
import { useApertureStore } from '../../../stores/useApertureStore';
import { useCameraStore } from '../../../stores/useCameraStore';
import {
  GalaxyHullKindCode,
  type GalaxyTileEllipsoidRecord,
  type GalaxyTileEntityMetadata,
} from '../../../utils/galaxyTileCodec';
import type { SpatialEntityDefinition } from '../entity';

let capturedEntities: SpatialEntityDefinition[] = [];
let capturedTileEntitiesCallback: ((entities: readonly GalaxyTileEntityMetadata[]) => void) | undefined;
let capturedViewportProps: {
  frame?: typeof MACRO_GALAXY_FRAME;
  apertureSource?: ApertureCandidateSpatialIndex;
  isApertureHydrated?: boolean;
  onCommittedActiveEntities?: (entities: SpatialEntityDefinition[]) => void;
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
    apertureSource,
    isApertureHydrated,
    onCommittedActiveEntities,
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
    apertureSource?: ApertureCandidateSpatialIndex;
    isApertureHydrated?: boolean;
    onCommittedActiveEntities?: (entities: SpatialEntityDefinition[]) => void;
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
      apertureSource,
      isApertureHydrated,
      onCommittedActiveEntities,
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

vi.mock('../galaxy/OuterGalaxyContourLayer', () => ({
  OuterGalaxyContourLayer: () => <div data-testid="outer-galaxy-contour-layer" />,
}));

import { GalaxyScene } from './GalaxyScene';

describe('GalaxyScene', () => {
  beforeEach(() => {
    capturedEntities = [];
    capturedTileEntitiesCallback = undefined;
    capturedViewportProps = {};
    clearDetailsRepositoryCache();
    clearDataManifestCache();
    useCameraStore.getState().reset();
    useApertureStore.getState().resetApertureStore();
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    clearDetailsRepositoryCache();
    clearDataManifestCache();
    useApertureStore.getState().resetApertureStore();
  });

  it('mounts SpatialViewport with MACRO_GALAXY_FRAME, volumetric, tile hulls, and outer contour layers', () => {
    seedDetailRecord(SOL_REFERENCE_TARGET.id, {
      kind: 'system',
      record: {
        id: SOL_REFERENCE_TARGET.id,
        name: 'Sol',
        x: 0, y: 0, z: 0, dist: 0,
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
        x: 8178, y: 0, z: 0, dist: 8178,
        designations: ['Sagittarius A*'],
        description: 'Galactic center',
        reticleType: 'stellar-cluster',
      },
    });

    const { getByTestId, queryByRole } = render(<GalaxyScene />);

    expect(capturedViewportProps.frame).toBe(MACRO_GALAXY_FRAME);
    expect(capturedViewportProps.isApertureHydrated).toBe(true);
    expect(capturedViewportProps.minCameraDistance).toBe(MACRO_GALAXY_FRAME.camera.minDistance);
    expect(capturedViewportProps.maxCameraDistance).toBe(MACRO_GALAXY_FRAME.camera.maxDistance);
    expect(getByTestId('relative-volumetric-layer')).toBeInTheDocument();
    expect(getByTestId('galaxy-tile-hulls-layer')).toBeInTheDocument();
    expect(getByTestId('outer-galaxy-contour-layer')).toBeInTheDocument();
    expect(queryByRole('slider')).toBeNull();
    expect(queryByRole('switch')).toBeNull();
  });

  it('resolves Sol and Galactic Centre landmarks from landmarkDetails prop without hardcoded display strings or canvas fetches', () => {
    const fetchMock = vi.fn<typeof fetch>();
    vi.stubGlobal('fetch', fetchMock);

    const { rerender } = render(<GalaxyScene />);

    expect(capturedEntities.find((e) => e.id === SOL_REFERENCE_TARGET.id)?.name).toBe('SOL');
    expect(capturedEntities.find((e) => e.id === SOL_REFERENCE_TARGET.id)?.position).toEqual([0, 0, 0]);
    expect(fetchMock).not.toHaveBeenCalled();

    rerender(
      <GalaxyScene
        galaxySceneData={{
          landmarkDetails: {
            solDetail: {
              kind: 'system',
              record: {
                id: SOL_REFERENCE_TARGET.id,
                name: 'Sol',
                x: 0, y: 0, z: 0, dist: 0,
                sectorId: 'sector_+000_+000_+000',
                stars: [{ id: 'sol-A', name: 'Sol', componentDesignation: 'A', spectralType: 'G2V', mag: -26.74, absmag: 4.83, reticleType: 'stellar-system' }],
                planets: [],
              },
            },
            galacticCentreDetail: {
              kind: 'structure',
              record: {
                id: GALACTIC_CENTRE_TARGET_ID,
                name: 'Sagittarius A* (Galactic Center)',
                type: 'DeepSkyLandmark',
                x: 8178, y: 0, z: 0, dist: 8178,
                designations: ['Sagittarius A*'],
                description: 'Galactic center',
                reticleType: 'stellar-cluster',
              },
            },
          },
        }}
      />,
    );

    const sol = capturedEntities.find((e) => e.id === SOL_REFERENCE_TARGET.id);
    const sgrA = capturedEntities.find((e) => e.id === GALACTIC_CENTRE_TARGET_ID);
    expect(sol?.name).toBe('Sol');
    expect(sgrA?.name).toBe('Sagittarius A* (Galactic Center)');
    expect(sgrA?.position).toEqual([8178, 0, 0]);
    expect(sgrA?.classification).toBe('stellar-cluster');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('delegates inspect callbacks cleanly without mutating savedNeighbourhoodCamera directly in GalaxyScene', () => {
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
      position: [500, -2_300, 0],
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

  it('supplies unified apertureSource combining tile entities with landmarks and updates active entities on commit', () => {
    const externalOnTileEntities = vi.fn();
    const tileCloud: GalaxyTileEllipsoidRecord = {
      entityId: 'co-miville-12',
      name: 'Cloud 12',
      kindCode: GalaxyHullKindCode.MolecularCloud,
      confidenceCode: GALAXY_CONFIDENCE_CONFIRMED,
      reticleType: 'ism',
      isLandmark: false,
      isRenderEligible: true,
      characteristicRadiusPc: 250,
      center: [1200, 300, -100],
      semiAxes: [300, 200, 200],
      quaternion: [0, 0, 0, 1],
    };

    render(<GalaxyScene onActiveTileEntitiesChange={externalOnTileEntities} />);

    expect(capturedViewportProps.apertureSource?.getItemIndexById(SOL_REFERENCE_TARGET.id)).toBeDefined();

    act(() => {
      capturedTileEntitiesCallback?.([tileCloud]);
    });

    expect(externalOnTileEntities).toHaveBeenCalledWith([tileCloud]);
    expect(capturedViewportProps.apertureSource?.getItemIndexById('co-miville-12')).toBeDefined();

    const committed: SpatialEntityDefinition[] = [
      {
        id: 'co-miville-12',
        name: 'Cloud 12',
        position: [1_200, 300, -100],
        classification: 'stellar-cluster',
      },
    ];
    act(() => {
      capturedViewportProps.onCommittedActiveEntities?.(committed);
    });

    expect(capturedEntities).toEqual(committed);
  });

  it('suppresses Sol origin landmark when a sub-kiloparsec benchmark star is focused via useApertureStore', () => {
    render(<GalaxyScene />);
    expect(capturedEntities.some((e) => e.id === SOL_REFERENCE_TARGET.id)).toBe(true);

    act(() => {
      useApertureStore.getState().setFocusedOverrideEntity({
        id: DEFAULT_GUIDE_BENCHMARKS.stellarBenchmarkId,
        name: 'Nearby Benchmark',
        position: [3, 1, -3],
        classification: 'stellar-system',
      });
    });

    expect(capturedEntities.some((e) => e.id === SOL_REFERENCE_TARGET.id)).toBe(false);
    expect(
      capturedEntities.some((e) => e.id === DEFAULT_GUIDE_BENCHMARKS.stellarBenchmarkId),
    ).toBe(true);
    expect(capturedViewportProps.apertureSource?.getItemIndexById(SOL_REFERENCE_TARGET.id)).toBeUndefined();
    expect(
      capturedViewportProps.apertureSource?.getItemIndexById(DEFAULT_GUIDE_BENCHMARKS.stellarBenchmarkId),
    ).toBeDefined();
  });

  it('preserves committedApertureEntities reference identity and resets galaxy-scoped useApertureStore on unmount', () => {
    const { unmount } = render(<GalaxyScene />);
    const committed: SpatialEntityDefinition[] = [
      {
        id: 'co-miville-12',
        name: 'Cloud 12',
        position: [1_200, 300, -100],
        classification: 'stellar-cluster',
      },
    ];

    act(() => {
      capturedViewportProps.onCommittedActiveEntities?.(committed);
      useApertureStore.getState().commitApertureSnapshot({
        scope: 'galaxy',
        rankedItems: [
          {
            item: {
              id: 'co-miville-12',
              name: 'Cloud 12',
              sourceKind: 'structure',
              position: [1_200, 300, -100],
              characteristicRadius: 250,
              aabb: [950, 50, -350, 1_450, 550, 150],
              geometry: { kind: 'sphere', radius: 250 },
              isLandmark: false,
              confidenceCode: GALAXY_CONFIDENCE_CONFIRMED,
            },
            distanceSq: 1,
            centerDistanceSq: 1,
            distanceToFocus: 1,
            anchorPosition: [1_200, 300, -100],
            isAnchorClamped: false,
            score: 1,
          },
        ],
        activeOrderedIds: ['co-miville-12'],
        activeSpatialEntities: committed,
        pinnedSpatialEntities: [],
        labelAnchorsById: {},
        totalInApertureCount: 1,
        effectiveCutoff: 96,
        viewportWidthPx: 1440,
        focusPoint: [0, 0, 0],
        apertureRadius: 4_000,
        revision: 1,
        isHydrated: true,
      });
    });

    expect(capturedEntities).toBe(committed);
    expect(useApertureStore.getState().rankedItems).toHaveLength(1);

    unmount();
    expect(useApertureStore.getState().rankedItems).toEqual([]);
    expect(useApertureStore.getState().activeOrderedIds).toEqual([]);
  });
});
