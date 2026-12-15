import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import React from 'react';
import { render, act } from '@testing-library/react';
import { MACRO_GALAXY_FRAME } from '../../../config/referenceFrames';
import type { GalaxyRegionsCatalog } from '../../../types/galaxyField';
import * as galaxyRepository from '../../../data/galaxyRepository';

let capturedOrbitControlsProps: Record<string, unknown> | null = null;
let capturedCameraControllerProps: Record<string, unknown> | null = null;
let capturedGalaxySceneProps: Record<string, unknown> | null = null;
let capturedShellProps: Record<string, unknown> | null = null;

vi.mock('@react-three/drei', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@react-three/drei')>();
  return {
    ...actual,
    OrbitControls: (props: Record<string, unknown>) => {
      capturedOrbitControlsProps = props;
      return <div data-testid="orbit-controls" />;
    },
  };
});

vi.mock('./galaxy/GalaxyCameraController', () => ({
  GalaxyCameraController: (props: Record<string, unknown>) => {
    capturedCameraControllerProps = props;
    return <div data-testid="galaxy-camera-controller" />;
  },
}));

vi.mock('./galaxy/GalaxyScene', () => ({
  GalaxyScene: (props: Record<string, unknown>) => {
    capturedGalaxySceneProps = props;
    return <div data-testid="galaxy-scene" />;
  },
}));

vi.mock('./StandaloneSceneShell', () => ({
  StandaloneSceneShell: (props: Record<string, unknown> & { children?: React.ReactNode }) => {
    capturedShellProps = props;
    return <div data-testid="standalone-scene-shell">{props.children}</div>;
  },
}));

import DefaultEntry, {
  GalaxySceneContent,
  GalaxyViewScene,
} from './GalaxySceneEntry';

const SAMPLE_CATALOG: GalaxyRegionsCatalog = {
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
  regions: [],
};

describe('GalaxySceneEntry', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    capturedOrbitControlsProps = null;
    capturedCameraControllerProps = null;
    capturedGalaxySceneProps = null;
    capturedShellProps = null;
    vi.spyOn(galaxyRepository, 'getCachedGalaxyRegionsCatalog').mockReturnValue(null);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('mounts OrbitControls with MACRO_GALAXY_FRAME bounds, GalaxyCameraController, and GalaxyScene', () => {
    const onDiveToRoute = vi.fn();
    const onInspectRegion = vi.fn();
    const onSelectRegion = vi.fn();
    const onFocusChange = vi.fn();

    const { getByTestId } = render(
      <GalaxySceneContent
        initialSelectedId="origin-node"
        onDiveToRoute={onDiveToRoute}
        onInspectRegion={onInspectRegion}
        onSelectRegion={onSelectRegion}
        onFocusChange={onFocusChange}
      />,
    );

    expect(DefaultEntry).toBe(GalaxySceneContent);
    expect(getByTestId('orbit-controls')).toBeTruthy();
    expect(getByTestId('galaxy-camera-controller')).toBeTruthy();
    expect(getByTestId('galaxy-scene')).toBeTruthy();

    expect(capturedOrbitControlsProps?.makeDefault).toBe(true);
    expect(capturedOrbitControlsProps?.enableDamping).toBe(true);
    expect(capturedOrbitControlsProps?.dampingFactor).toBe(0.08);
    expect(capturedOrbitControlsProps?.minDistance).toBe(MACRO_GALAXY_FRAME.camera.minDistance);
    expect(capturedOrbitControlsProps?.maxDistance).toBe(MACRO_GALAXY_FRAME.camera.maxDistance);

    expect(capturedGalaxySceneProps?.initialSelectedId).toBe('origin-node');
    expect(capturedGalaxySceneProps?.onDiveToRoute).toBe(onDiveToRoute);
    expect(capturedGalaxySceneProps?.onInspectRegion).toBe(onInspectRegion);
    expect(capturedGalaxySceneProps?.onSelectRegion).toBe(onSelectRegion);
    expect(capturedGalaxySceneProps?.onFocusChange).toBe(onFocusChange);
    expect(capturedGalaxySceneProps?.minCameraDistance).toBe(MACRO_GALAXY_FRAME.camera.minDistance);
    expect(capturedGalaxySceneProps?.maxCameraDistance).toBe(MACRO_GALAXY_FRAME.camera.maxDistance);
  });

  it('threads catalog presets to GalaxyCameraController when loaded or cached', () => {
    render(<GalaxySceneContent initialPresetKey="solarQuadrant" />);
    expect(capturedCameraControllerProps?.initialPreset).toBeUndefined();

    const onLoaded = capturedGalaxySceneProps?.onRegionsCatalogLoaded as
      | ((catalog: GalaxyRegionsCatalog) => void)
      | undefined;
    expect(typeof onLoaded).toBe('function');

    act(() => {
      onLoaded?.(SAMPLE_CATALOG);
    });

    expect(capturedCameraControllerProps?.initialPreset).toBe(SAMPLE_CATALOG.presets.solarQuadrant);
    expect(capturedCameraControllerProps?.arrivalPreset).toBe(SAMPLE_CATALOG.presets.solarQuadrant);
  });

  it('threads centerCoordinates and focusEntityId to GalaxyCameraController and resolves coordinates from catalog when omitted', () => {
    const catalogWithRegion: GalaxyRegionsCatalog = {
      ...SAMPLE_CATALOG,
      regions: [
        {
          id: 'orion-spur',
          slug: 'orion-spur',
          name: 'Orion Spur',
          kind: 'arm',
          positionKpc: [1.2, -0.4, 0.05],
          galactocentricRadiusKpc: 7.5,
          heliocentricDistanceKpc: 1.27,
          confidence: 'confirmed',
          regime: 'empirical',
          provenance: 'Test',
          summary: 'Arm',
        },
      ],
    };
    vi.spyOn(galaxyRepository, 'getCachedGalaxyRegionsCatalog').mockReturnValue(catalogWithRegion);

    const { rerender } = render(
      <GalaxySceneContent
        focusEntityId="orion-spur"
        centerCoordinates={[1.2, -0.4, 0.05]}
      />,
    );

    expect(capturedCameraControllerProps?.centerCoordinates).toEqual([1.2, -0.4, 0.05]);
    expect(capturedCameraControllerProps?.focusEntityId).toBe('orion-spur');

    rerender(<GalaxySceneContent focusEntityId="orion-spur" />);
    expect(capturedCameraControllerProps?.centerCoordinates).toEqual([1.2, -0.4, 0.05]);
    expect(capturedCameraControllerProps?.focusEntityId).toBe('orion-spur');
  });

  it('renders GalaxyViewScene inside StandaloneSceneShell with MACRO_GALAXY_FRAME camera', () => {
    const { getByTestId } = render(
      <GalaxyViewScene variant="fullscreen" className="custom-galaxy-shell" />,
    );

    expect(getByTestId('standalone-scene-shell')).toBeTruthy();
    expect(capturedShellProps?.variant).toBe('fullscreen');
    expect(capturedShellProps?.className).toBe('custom-galaxy-shell');
    expect(capturedShellProps?.camera).toEqual({
      position: MACRO_GALAXY_FRAME.camera.defaultPosition,
      up: [0, 0, 1],
      fov: MACRO_GALAXY_FRAME.camera.baseFov,
      far: MACRO_GALAXY_FRAME.camera.far,
    });
  });
});
