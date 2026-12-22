import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import React from 'react';
import ReactThreeTest from '@react-three/test-renderer';
import { render, screen, cleanup } from '@testing-library/react';
import { MACRO_GALAXY_FRAME } from '../../../config/referenceFrames';
import {
  GALACTIC_CENTRE_TARGET_ID,
  SOL_REFERENCE_TARGET,
} from '../../../config/referenceTargets';
import {
  clearDetailsRepositoryCache,
  seedDetailRecord,
} from '../../../data/detailsRepository';
import { useCameraStore } from '../../../stores/useCameraStore';
import { SafeHtmlPortalOutlet } from '../SafeHtml';
import { GALAXY_LANDING_POSE, GALAXY_SOLAR_QUADRANT_POSE } from './galaxyLandingHelpers';
import GalaxySceneEntryDefault, {
  GalaxySceneContent,
  GalaxyViewScene,
} from './GalaxySceneEntry';

let capturedCanvasCamera: {
  position?: readonly [number, number, number];
  up?: readonly [number, number, number];
  fov?: number;
  near?: number;
  far?: number;
} | undefined;

vi.mock('@react-three/fiber', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@react-three/fiber')>();
  return {
    ...actual,
    Canvas: ({
      camera,
    }: {
      camera?: {
        position?: readonly [number, number, number];
        up?: readonly [number, number, number];
        fov?: number;
        near?: number;
        far?: number;
      };
      children?: React.ReactNode;
    }) => {
      capturedCanvasCamera = camera;
      return <div data-testid="mock-canvas" />;
    },
  };
});

describe('GalaxySceneEntry', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    capturedCanvasCamera = undefined;
    document.body.innerHTML = '';
    clearDetailsRepositoryCache();
    useCameraStore.getState().reset();
  });

  afterEach(() => {
    cleanup();
    clearDetailsRepositoryCache();
  });

  it('exports default GalaxySceneContent matching named export and React.memo', () => {
    expect(GalaxySceneEntryDefault).toBe(GalaxySceneContent);
    expect((GalaxySceneContent as unknown as { $$typeof?: symbol }).$$typeof).toBe(
      Symbol.for('react.memo'),
    );
  });

  it('renders GalaxyViewScene wrapper with canonical landing and solarQuadrant cameras without consuming pendingSearchFrame', () => {
    useCameraStore.getState().requestSearchFrame([8.178, 0, 0], 14);

    const { container, rerender } = render(<GalaxyViewScene variant="fullscreen" />);
    expect(screen.getByTestId('mock-canvas')).toBeInTheDocument();
    expect(container.querySelector('[data-variant="fullscreen"]')).not.toBeNull();
    expect(capturedCanvasCamera?.position).toEqual(GALAXY_LANDING_POSE.position);
    expect(capturedCanvasCamera?.fov).toBe(MACRO_GALAXY_FRAME.camera.baseFov);
    expect(capturedCanvasCamera?.near).toBe(MACRO_GALAXY_FRAME.camera.near);
    expect(capturedCanvasCamera?.far).toBe(MACRO_GALAXY_FRAME.camera.far);
    // Must not clear pendingSearchFrame before GalaxyCameraController mounts inside Canvas
    expect(useCameraStore.getState().pendingSearchFrame).not.toBeNull();

    rerender(<GalaxyViewScene variant="card" poseMode="solar-quadrant" />);
    expect(container.querySelector('[data-variant="card"]')).not.toBeNull();
    expect(capturedCanvasCamera?.position).toEqual(GALAXY_SOLAR_QUADRANT_POSE.position);

    useCameraStore.getState().setSavedGalaxyCamera({
      position: [-6, -15, 9],
      target: [2, 1, 0],
      up: [0, 0, 1],
      zoom: 1.2,
      focalDistance: 19.62,
    });
    rerender(<GalaxyViewScene variant="card" poseMode="landing" />);
    expect(capturedCanvasCamera?.position).toEqual([-6, -15, 9]);

    rerender(<GalaxyViewScene variant="card" poseMode="solar-quadrant" />);
    expect(capturedCanvasCamera?.position).toEqual(GALAXY_SOLAR_QUADRANT_POSE.position);
  });

  it('renders GalaxySceneContent inside ReactThreeTestRenderer with OrbitControls 0.08–95 kpc bounds, grid, volumetric, contour, and landmark entities', async () => {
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

    const { unmount: unmountOutlet } = render(<SafeHtmlPortalOutlet />);
    const renderer = await ReactThreeTest.create(<GalaxySceneContent />);
    await ReactThreeTest.act(async () => {
      await renderer.advanceFrames(1, 0.016);
      await Promise.resolve();
    });

    expect(renderer.scene.findByProps({ name: 'cartographic-grid' })).toBeDefined();
    expect(renderer.scene.findByProps({ name: 'galaxy-relative-volumetric-layer' })).toBeDefined();
    expect(renderer.scene.findByProps({ name: 'galaxy-tile-hulls-layer' })).toBeDefined();
    expect(renderer.scene.findByProps({ name: 'galaxy-outer-contour-layer' })).toBeDefined();
    expect(renderer.scene.findByProps({ name: `celestial-entity-${SOL_REFERENCE_TARGET.id}` })).toBeDefined();
    expect(renderer.scene.findByProps({ name: `celestial-entity-${GALACTIC_CENTRE_TARGET_ID}` })).toBeDefined();

    const controlsNode = renderer.scene.find(
      (node) => typeof node.props.maxDistance === 'number' && typeof node.props.minDistance === 'number',
    );
    expect(controlsNode.props.minDistance).toBe(0.08);
    expect(controlsNode.props.maxDistance).toBe(95);

    await renderer.unmount();
    unmountOutlet();
  });
});
