import { describe, it, expect, vi, beforeEach } from 'vitest';
import ReactThreeTest from '@react-three/test-renderer';
import { render, screen, fireEvent } from '@testing-library/react';
import GalacticSceneEntryDefault, {
  GalacticViewScene,
  GalacticSceneContent,
} from './GalacticSceneEntry';
import SystemSceneEntryDefault, {
  SystemViewScene,
  SystemSceneContent,
} from './SystemSceneEntry';
import PlanetarySceneEntryDefault, {
  PlanetaryViewScene,
  PlanetarySceneContent,
} from './PlanetarySceneEntry';
import { InteractiveNavigator } from './InteractiveNavigator';
import { NEIGHBOURHOOD_SCENE_MAX_STREAMED_ENTITIES } from './NeighbourhoodScene';
import { SYSTEM_FRAME, PLANETARY_FRAME } from '../../../config/referenceFrames';
import * as galacticCameraHelpers from './galacticCameraHelpers';
import * as planetaryEntityResolver from './planetaryEntityResolver';
import * as planetPalettes from '../../../data/planetPalettes';
import type { SpatialEntityDefinition } from '../entity';
import type { StarDossierData } from './SystemScene';
import { SafeHtmlPortalOutlet } from '../SafeHtml';

// Mock Canvas for React DOM wrapper tests so R3F fiber nodes are not passed to react-dom
vi.mock('@react-three/fiber', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@react-three/fiber')>();
  return {
    ...actual,
    Canvas: ({ children: _children }: { children?: React.ReactNode }) => (
      <div data-testid="mock-canvas" />
    ),
  };
});

const mockAdditionalEntities: readonly SpatialEntityDefinition[] = [
  {
    id: 'sol',
    name: 'Sol',
    position: [0, 0, 0],
    classification: 'star',
    spectralType: 'G2V',
  },
  {
    id: 'alpha-centauri',
    name: 'Alpha Centauri',
    position: [-1.34, -0.2, 0.1],
    classification: 'star',
    spectralType: 'G2V',
  },
  {
    id: 'tau-ceti',
    name: 'Tau Ceti',
    position: [3.16, 1.54, -1.0],
    classification: 'star',
    spectralType: 'G8V',
  },
];

const mockSolSystem: StarDossierData = {
  id: 'sol',
  name: 'Sol',
  spectralType: 'G2V',
  planets: [
    {
      id: 'earth',
      name: 'Earth',
      letter: 'b',
      composition: 'terrestrial',
      orbit: {
        semiMajorAxis: 1.0,
        eccentricity: 0.017,
        inclination: 0,
        ascendingNode: 0,
        argumentOfPeriapsis: 0,
        meanAnomaly: 0,
        periodDays: 365.25,
      },
    },
  ],
};

describe('SpatialScenes Storybook Suite', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    document.body.innerHTML = '';
  });

  describe('View Scene DOM Wrappers (Card & Fullscreen Canvas Containers)', () => {
    it('renders GalacticViewScene with canvas wrapper and data-variant', () => {
      const { container } = render(
        <GalacticViewScene additionalEntities={mockAdditionalEntities} variant="card" />,
      );
      expect(screen.getByTestId('mock-canvas')).toBeInTheDocument();
      expect(container.querySelector('[data-variant="card"]')).not.toBeNull();
    });

    it('renders SystemViewScene with canvas wrapper and data-variant', () => {
      const { container } = render(
        <SystemViewScene system={mockSolSystem} variant="fullscreen" />,
      );
      expect(screen.getByTestId('mock-canvas')).toBeInTheDocument();
      expect(container.querySelector('[data-variant="fullscreen"]')).not.toBeNull();
    });

    it('renders PlanetaryViewScene with canvas wrapper', () => {
      render(<PlanetaryViewScene planetId="earth" />);
      expect(screen.getByTestId('mock-canvas')).toBeInTheDocument();
    });

    it('accepts centerCoordinates array and object for camera positioning', () => {
      const { unmount } = render(
        <GalacticViewScene centerCoordinates={[-1.4, -3.2, 0.4]} />,
      );
      expect(screen.getByTestId('mock-canvas')).toBeInTheDocument();
      unmount();

      render(
        <GalacticViewScene centerCoordinates={{ x: -1.4, y: -3.2, z: 0.4 }} />,
      );
      expect(screen.getByTestId('mock-canvas')).toBeInTheDocument();
    });

    it('exports NEIGHBOURHOOD_SCENE_MAX_STREAMED_ENTITIES = 1200', () => {
      expect(NEIGHBOURHOOD_SCENE_MAX_STREAMED_ENTITIES).toBe(1200);
    });
  });

  describe('InteractiveNavigator', () => {
    it('renders initial scale canvas cleanly', () => {
      render(<InteractiveNavigator additionalEntities={mockAdditionalEntities} />);
      expect(screen.getByTestId('mock-canvas')).toBeInTheDocument();
    });

    it('maintains a single persistent <Canvas> element when scale transitions via Escape key', () => {
      render(
        <InteractiveNavigator
          initialScale="planet"
          initialPlanetId="earth"
        />,
      );

      const canvasPlanet = screen.getByTestId('mock-canvas');
      expect(canvasPlanet).toBeDefined();

      // Press Escape -> scale transitions to 'system'
      fireEvent.keyDown(window, { key: 'Escape' });

      const canvasSystem = screen.getByTestId('mock-canvas');
      expect(canvasSystem).toBe(canvasPlanet);

      // Press Escape -> scale transitions to 'neighbourhood'
      fireEvent.keyDown(window, { key: 'Escape' });

      const canvasNeighbourhood = screen.getByTestId('mock-canvas');
      expect(canvasNeighbourhood).toBe(canvasPlanet);
    });
  });

  describe('R3F Scene Contents via ReactThreeTestRenderer', () => {
    it('renders GalacticSceneContent with cartographic grid and celestial entities', async () => {
      const { unmount: unmountOutlet } = render(<SafeHtmlPortalOutlet />);

      const renderer = await ReactThreeTest.create(
        <GalacticSceneContent additionalEntities={mockAdditionalEntities} />,
      );

      expect(renderer.scene.findByProps({ name: 'cartographic-grid' })).toBeDefined();
      expect(renderer.scene.findByProps({ name: 'celestial-entity-sol' })).toBeDefined();
      expect(renderer.scene.findByProps({ name: 'celestial-entity-alpha-centauri' })).toBeDefined();
      expect(renderer.scene.findByProps({ name: 'celestial-entity-tau-ceti' })).toBeDefined();

      await renderer.unmount();
      unmountOutlet();
    });

    it('renders SystemSceneContent with cartographic grid and host star', async () => {
      const { unmount: unmountOutlet } = render(<SafeHtmlPortalOutlet />);

      const renderer = await ReactThreeTest.create(
        <SystemSceneContent system={mockSolSystem} />,
      );

      expect(renderer.scene.findByProps({ name: 'cartographic-grid' })).toBeDefined();
      expect(renderer.scene.findByProps({ name: 'celestial-entity-sol' })).toBeDefined();
      expect(renderer.scene.findByProps({ name: 'celestial-entity-earth' })).toBeDefined();

      await renderer.unmount();
      unmountOutlet();
    });

    it('renders PlanetarySceneContent with cartographic grid and planet entity and forwards centerId', async () => {
      const { unmount: unmountOutlet } = render(<SafeHtmlPortalOutlet />);

      const renderer = await ReactThreeTest.create(
        <PlanetarySceneContent
          planetId="earth"
          centerId="moon"
          centerCoordinates={[12, 3, -4]}
        />,
      );

      expect(renderer.scene.findByProps({ name: 'cartographic-grid' })).toBeDefined();
      expect(renderer.scene.findByProps({ name: 'celestial-entity-earth' })).toBeDefined();

      await renderer.unmount();
      unmountOutlet();
    });

    it('exports default scene content components from each independent scene entry', () => {
      expect(GalacticSceneEntryDefault).toBe(GalacticSceneContent);
      expect(SystemSceneEntryDefault).toBe(SystemSceneContent);
      expect(PlanetarySceneEntryDefault).toBe(PlanetarySceneContent);
      expect((SystemSceneContent as unknown as { $$typeof?: symbol }).$$typeof).toBe(
        Symbol.for('react.memo'),
      );
      expect((PlanetarySceneContent as unknown as { $$typeof?: symbol }).$$typeof).toBe(
        Symbol.for('react.memo'),
      );
    });

    it('aligns SystemSceneContent OrbitControls maxDistance to SYSTEM_FRAME.camera.maxDistance (150)', async () => {
      const { unmount: unmountOutlet } = render(<SafeHtmlPortalOutlet />);
      const renderer = await ReactThreeTest.create(
        <SystemSceneContent system={mockSolSystem} />,
      );

      const controlsNode = renderer.scene.find(
        (node) => typeof node.props.maxDistance === 'number',
      );
      expect(controlsNode.props.maxDistance).toBe(SYSTEM_FRAME.camera.maxDistance);

      await renderer.unmount();
      unmountOutlet();
    });

    it('aligns PlanetarySceneContent fov to PLANETARY_FRAME.camera.baseFov (30) and resolves planetary entities once', async () => {
      const { unmount: unmountOutlet } = render(<SafeHtmlPortalOutlet />);
      const applyPoseSpy = vi.spyOn(galacticCameraHelpers, 'applyImmediateCameraPose');
      const resolveSpy = vi.spyOn(planetaryEntityResolver, 'resolvePlanetaryEntitiesAndTarget');

      const renderer = await ReactThreeTest.create(
        <PlanetarySceneContent planetId="earth" />,
      );

      expect(resolveSpy).toHaveBeenCalledTimes(1);
      const lastCall = applyPoseSpy.mock.calls.at(-1);
      expect(lastCall?.[6]).toBe(PLANETARY_FRAME.camera.baseFov);

      resolveSpy.mockRestore();
      applyPoseSpy.mockRestore();
      await renderer.unmount();
      unmountOutlet();
    });

    it('forwards resolved gas-giant classification from PlanetarySceneContent rather than hardcoding terrestrial', async () => {
      const { unmount: unmountOutlet } = render(<SafeHtmlPortalOutlet />);
      const paletteSpy = vi.spyOn(planetPalettes, 'getClassificationPalette');

      const renderer = await ReactThreeTest.create(
        <PlanetarySceneContent
          planetId="saturn"
          planet={{
            id: 'saturn',
            name: 'Saturn',
            letter: 'f',
            composition: 'gas-giant',
          }}
        />,
      );

      expect(paletteSpy).toHaveBeenCalledWith('gas-giant');
      paletteSpy.mockRestore();
      await renderer.unmount();
      unmountOutlet();
    });
  });
});
