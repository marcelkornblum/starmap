import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import React from 'react';
import { render, waitFor, act } from '@testing-library/react';
import { MACRO_GALAXY_FRAME } from '../../../../config/referenceFrames';
import type { SpatialEntityDefinition } from '../../entity';
import type {
  DecodedGalaxyField,
  GalaxyRegionsCatalog,
} from '../../../../types/galaxyField';
import type { ReferenceFrame } from '../../../../types/spatial';
import * as galaxyRepository from '../../../../data/galaxyRepository';

let capturedViewportProps: {
  frame?: ReferenceFrame;
  entities?: SpatialEntityDefinition[];
  enableFocusTransition?: boolean;
  disableDefaultApertureEvaluator?: boolean;
  onInspect?: (id: string) => void;
  onSelect?: (id: string | null) => void;
  onFocusChange?: (id: string | null) => void;
  minCameraDistance?: number;
  maxCameraDistance?: number;
} = {};

let capturedVolumetricProps: Record<string, unknown> | null = null;
let capturedContourProps: Record<string, unknown> | null = null;
let capturedHullsProps: Record<string, unknown> | null = null;
let capturedApertureSyncProps: Record<string, unknown> | null = null;

vi.mock('../../viewport/SpatialViewport', () => ({
  SpatialViewport: (props: {
    frame?: ReferenceFrame;
    entities?: SpatialEntityDefinition[];
    enableFocusTransition?: boolean;
    disableDefaultApertureEvaluator?: boolean;
    onInspect?: (id: string) => void;
    onSelect?: (id: string | null) => void;
    onFocusChange?: (id: string | null) => void;
    minCameraDistance?: number;
    maxCameraDistance?: number;
    children?: React.ReactNode;
  }) => {
    capturedViewportProps = props;
    return <div data-testid="spatial-viewport">{props.children}</div>;
  },
}));

vi.mock('./GalaxyApertureSync', () => ({
  GalaxyApertureSync: (props: Record<string, unknown>) => {
    capturedApertureSyncProps = props;
    return <div data-testid="galaxy-aperture-sync" />;
  },
}));

vi.mock('./RelativeVolumetricLayer', () => ({
  RelativeVolumetricLayer: (props: Record<string, unknown>) => {
    capturedVolumetricProps = props;
    return <div data-testid="relative-volumetric-layer" />;
  },
}));

vi.mock('./OuterGalaxyContourLayer', () => ({
  OuterGalaxyContourLayer: (props: Record<string, unknown>) => {
    capturedContourProps = props;
    return <div data-testid="outer-galaxy-contour-layer" />;
  },
}));

vi.mock('./SoftFeatureHullsLayer', () => ({
  SoftFeatureHullsLayer: (props: Record<string, unknown>) => {
    capturedHullsProps = props;
    return <div data-testid="soft-feature-hulls-layer" />;
  },
}));

import { GalaxyScene } from './GalaxyScene';

function makeSyntheticField(): DecodedGalaxyField {
  return {
    header: {
      magic: 0x47414c31,
      version: 1,
      channels: 4,
      nx: 2,
      ny: 2,
      nz: 2,
      flags: 0,
      boundsMin: [-10, -10, -1],
      boundsMax: [10, 10, 1],
      channelScales: [1, 1, 1, 1],
    },
    data: new Uint8Array(2 * 2 * 2 * 4),
  };
}

function makeSyntheticCatalog(): GalaxyRegionsCatalog {
  return {
    v: 1,
    frameMeta: {
      originId: 'origin-node',
      galacticCenterKpc: [8.178, 0, 0],
      discOuterCutoffKpc: 16.5,
    },
    presets: {
      landing: {
        id: 'landing',
        label: 'Galactic Overview',
        targetKpc: [8.178, 0, 0],
        distanceKpc: 52,
        azimuthDeg: 22,
        elevationDeg: 38,
      },
      solarQuadrant: {
        id: 'solarQuadrant',
        label: 'Solar Quadrant',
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
        positionKpc: [0, 0, 0.02],
        galactocentricRadiusKpc: 8.178,
        heliocentricDistanceKpc: 0,
        confidence: 'confirmed',
        regime: 'empirical',
        provenance: 'Test',
        summary: 'Origin',
        diveTargetRoute: '/neighbourhood?center=origin-node',
      },
      {
        id: 'landmark-node',
        slug: 'landmark-node',
        name: 'Landmark Node',
        kind: 'landmark',
        positionKpc: [8.178, 0, -0.35],
        galactocentricRadiusKpc: 0,
        heliocentricDistanceKpc: 8.178,
        confidence: 'confirmed',
        regime: 'empirical',
        provenance: 'Test',
        summary: 'Core',
      },
      {
        id: 'bar-node',
        slug: 'bar-node',
        name: 'Bar Node',
        kind: 'bar',
        positionKpc: [8.178, 0.1, 0],
        galactocentricRadiusKpc: 0.1,
        heliocentricDistanceKpc: 8.178,
        confidence: 'confirmed',
        regime: 'parametric',
        provenance: 'Test',
        summary: 'Bar',
      },
      {
        id: 'arm-node',
        slug: 'arm-node',
        name: 'Arm Node',
        kind: 'arm',
        positionKpc: [3.2, -1.1, 0.12],
        galactocentricRadiusKpc: 5.1,
        heliocentricDistanceKpc: 3.4,
        confidence: 'confirmed',
        regime: 'radio-kinematic',
        provenance: 'Test',
        summary: 'Arm',
      },
      {
        id: 'cloud-node',
        slug: 'cloud-node',
        name: 'Cloud Node',
        kind: 'cloud',
        positionKpc: [1, 1, 0.2],
        galactocentricRadiusKpc: 7.2,
        heliocentricDistanceKpc: 1.4,
        confidence: 'candidate',
        regime: 'empirical',
        provenance: 'Test',
        summary: 'Cloud',
        hulls: [
          {
            id: 'cloud-hull-1',
            positionKpc: [1, 1, 0.2],
            semiAxesKpc: [1, 1, 0.5],
            yawDeg: 0,
            renderHull: true,
          },
        ],
      },
      {
        id: 'bubble-dive-node',
        slug: 'bubble-dive-node',
        name: 'Bubble Dive Node',
        kind: 'bubble',
        positionKpc: [-0.2, 0.3, 0.05],
        galactocentricRadiusKpc: 8.3,
        heliocentricDistanceKpc: 0.36,
        confidence: 'confirmed',
        regime: 'empirical',
        provenance: 'Test',
        summary: 'Bubble with dive target',
        diveTargetRoute: '/neighbourhood?center=bubble-dive-node',
      },
    ],
  };
}

describe('GalaxyScene', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    capturedViewportProps = {};
    capturedVolumetricProps = null;
    capturedContourProps = null;
    capturedHullsProps = null;
    capturedApertureSyncProps = null;
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('renders synchronously from repository caches without flash and passes MACRO_GALAXY_FRAME and layers', () => {
    const discField = makeSyntheticField();
    const localField = makeSyntheticField();
    const catalog = makeSyntheticCatalog();

    vi.spyOn(galaxyRepository, 'getCachedGalaxyDiscField').mockReturnValue(discField);
    vi.spyOn(galaxyRepository, 'getCachedGalaxyLocalCavityField').mockReturnValue(localField);
    vi.spyOn(galaxyRepository, 'getCachedGalaxyRegionsCatalog').mockReturnValue(catalog);

    const loadDiscSpy = vi.spyOn(galaxyRepository, 'loadGalaxyDiscField');
    const onRegionsCatalogLoaded = vi.fn();

    const { getByTestId } = render(
      <GalaxyScene
        minCameraDistance={0.55}
        maxCameraDistance={95}
        onRegionsCatalogLoaded={onRegionsCatalogLoaded}
      />,
    );

    expect(loadDiscSpy).not.toHaveBeenCalled();
    expect(getByTestId('spatial-viewport')).toBeTruthy();
    expect(getByTestId('relative-volumetric-layer')).toBeTruthy();
    expect(getByTestId('outer-galaxy-contour-layer')).toBeTruthy();
    expect(getByTestId('soft-feature-hulls-layer')).toBeTruthy();
    expect(getByTestId('galaxy-aperture-sync')).toBeTruthy();

    expect(capturedViewportProps.frame).toBe(MACRO_GALAXY_FRAME);
    expect(capturedViewportProps.enableFocusTransition).toBe(false);
    expect(capturedViewportProps.disableDefaultApertureEvaluator).toBe(true);
    expect(capturedViewportProps.minCameraDistance).toBe(0.55);
    expect(capturedViewportProps.maxCameraDistance).toBe(95);
    expect(capturedApertureSyncProps?.regions).toBe(catalog.regions);
    expect(capturedVolumetricProps?.discOuterCutoffKpc).toBe(16.5);
    expect(capturedVolumetricProps?.galacticCenterKpc).toEqual([8.178, 0, 0]);
    expect(capturedContourProps?.discOuterCutoffKpc).toBe(16.5);
    expect(capturedHullsProps?.regions).toBe(catalog.regions);
    expect(onRegionsCatalogLoaded).toHaveBeenCalledWith(catalog);
  });

  it('lazily loads shards with AbortController on cold mount and aborts on unmount', async () => {
    const discField = makeSyntheticField();
    const localField = makeSyntheticField();
    const catalog = makeSyntheticCatalog();

    vi.spyOn(galaxyRepository, 'getCachedGalaxyDiscField').mockReturnValue(null);
    vi.spyOn(galaxyRepository, 'getCachedGalaxyLocalCavityField').mockReturnValue(null);
    vi.spyOn(galaxyRepository, 'getCachedGalaxyRegionsCatalog').mockReturnValue(null);

    let receivedSignal: AbortSignal | undefined;
    vi.spyOn(galaxyRepository, 'loadGalaxyDiscField').mockImplementation((signal) => {
      receivedSignal = signal;
      return new Promise<DecodedGalaxyField>(() => {});
    });
    vi.spyOn(galaxyRepository, 'loadGalaxyLocalCavityField').mockResolvedValue(localField);
    vi.spyOn(galaxyRepository, 'loadGalaxyRegionsCatalog').mockResolvedValue(catalog);

    const onRegionsCatalogLoaded = vi.fn();
    const { queryByTestId, unmount } = render(
      <GalaxyScene onRegionsCatalogLoaded={onRegionsCatalogLoaded} />,
    );

    expect(queryByTestId('relative-volumetric-layer')).toBeNull();
    expect(receivedSignal?.aborted).toBe(false);

    unmount();
    expect(receivedSignal?.aborted).toBe(true);

    // Cold mount and resolve cleanly
    vi.spyOn(galaxyRepository, 'loadGalaxyDiscField').mockResolvedValue(discField);
    render(<GalaxyScene onRegionsCatalogLoaded={onRegionsCatalogLoaded} />);

    await waitFor(() => {
      expect(capturedVolumetricProps).not.toBeNull();
    });
    expect(onRegionsCatalogLoaded).toHaveBeenCalledWith(catalog);
  });

  it('maps all catalog regions (including clouds and bubbles) with expanded classifications and routes diveTargetRoute double-clicks via onDiveToRoute', () => {
    const discField = makeSyntheticField();
    const localField = makeSyntheticField();
    const catalog = makeSyntheticCatalog();

    vi.spyOn(galaxyRepository, 'getCachedGalaxyDiscField').mockReturnValue(discField);
    vi.spyOn(galaxyRepository, 'getCachedGalaxyLocalCavityField').mockReturnValue(localField);
    vi.spyOn(galaxyRepository, 'getCachedGalaxyRegionsCatalog').mockReturnValue(catalog);

    const onDiveToRoute = vi.fn();
    const onInspectRegion = vi.fn();

    render(
      <GalaxyScene
        onDiveToRoute={onDiveToRoute}
        onInspectRegion={onInspectRegion}
      />,
    );

    const entities = capturedViewportProps.entities ?? [];
    const ids = entities.map((e) => e.id);
    expect(ids).toEqual([
      'origin-node',
      'landmark-node',
      'bar-node',
      'arm-node',
      'cloud-node',
      'bubble-dive-node',
    ]);

    expect(entities.find((e) => e.id === 'origin-node')?.classification).toBe('star');
    expect(entities.find((e) => e.id === 'landmark-node')?.classification).toBe('black-hole');
    expect(entities.find((e) => e.id === 'bar-node')?.classification).toBe('barycentre');
    expect(entities.find((e) => e.id === 'arm-node')?.classification).toBe('stellar-cluster');
    expect(entities.find((e) => e.id === 'cloud-node')?.classification).toBe('nebula');
    expect(entities.find((e) => e.id === 'bubble-dive-node')?.classification).toBe('ism');

    const landmark = entities.find((e) => e.id === 'landmark-node');
    expect(landmark?.position).toEqual([8.178, 0, -0.35]);

    act(() => {
      capturedViewportProps.onInspect?.('origin-node');
    });
    expect(onDiveToRoute).toHaveBeenCalledWith('/neighbourhood?center=origin-node');
    expect(onInspectRegion).not.toHaveBeenCalled();

    act(() => {
      capturedViewportProps.onInspect?.('landmark-node');
    });
    expect(onInspectRegion).toHaveBeenCalledWith('landmark-node');
    expect(onDiveToRoute).toHaveBeenCalledTimes(1);
  });

  it('falls back to onFocusChange when inspecting a non-dive region without onInspectRegion', () => {
    const discField = makeSyntheticField();
    const localField = makeSyntheticField();
    const catalog = makeSyntheticCatalog();

    vi.spyOn(galaxyRepository, 'getCachedGalaxyDiscField').mockReturnValue(discField);
    vi.spyOn(galaxyRepository, 'getCachedGalaxyLocalCavityField').mockReturnValue(localField);
    vi.spyOn(galaxyRepository, 'getCachedGalaxyRegionsCatalog').mockReturnValue(catalog);

    const onFocusChange = vi.fn();
    render(<GalaxyScene onFocusChange={onFocusChange} />);

    act(() => {
      capturedViewportProps.onInspect?.('landmark-node');
    });
    expect(onFocusChange).toHaveBeenCalledWith('landmark-node');
  });
});
