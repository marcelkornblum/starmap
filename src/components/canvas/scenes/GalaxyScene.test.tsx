import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import React from 'react';
import { render, act, cleanup } from '@testing-library/react';
import { MACRO_GALAXY_FRAME } from '../../../config/referenceFrames';
import {
  GALACTIC_CENTRE_TARGET_ID,
  SOL_REFERENCE_TARGET,
} from '../../../config/referenceTargets';
import { clearDataManifestCache, seedDataManifest } from '../../../data/dataManifestRepository';
import {
  clearDetailsRepositoryCache,
  seedDetailRecord,
} from '../../../data/detailsRepository';
import { useCameraStore } from '../../../stores/useCameraStore';
import type { SpatialEntityDefinition } from '../entity';

let capturedEntities: SpatialEntityDefinition[] = [];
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
  GalaxyTileHullsLayer: () => <div data-testid="galaxy-tile-hulls-layer" />,
}));

vi.mock('../galaxy/OuterGalaxyContourLayer', () => ({
  OuterGalaxyContourLayer: () => <div data-testid="outer-galaxy-contour-layer" />,
}));

import { GalaxyScene } from './GalaxyScene';

describe('GalaxyScene', () => {
  beforeEach(() => {
    capturedEntities = [];
    capturedViewportProps = {};
    clearDetailsRepositoryCache();
    clearDataManifestCache();
    useCameraStore.getState().reset();
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    clearDetailsRepositoryCache();
    clearDataManifestCache();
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
});
