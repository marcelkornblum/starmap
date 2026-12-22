import { describe, it, expect, beforeEach, vi, afterEach } from 'vitest';
import React, { createElement } from 'react';
import { render, screen, act } from '@testing-library/react';
import * as THREE from 'three';
import { CanvasLayer } from './CanvasLayer';
import { preloadWebGLHost } from './canvasWebGLHostLoader';
import * as scalePreloader from '../../../services/navigation/scalePreloader';
import { canMountWebGLCanvas } from './webglSupport';
import { _resetWebGLSupportedForTesting } from './webglSupport.testing';
import {
  getRegisteredWebGLGpuTelemetry,
  probeBrowserDeviceCapabilities,
  resetDeviceTierRuntimeState,
} from '../../../services/deviceTierService';
import { useCanvasStageStore } from '../../../stores/useCanvasStageStore';
import { RootCanvasStageContext } from './RootCanvasStageContext';
import { useCameraStore } from '../../../stores/useCameraStore';
import {
  CanvasRouterBridgeContext,
  type AppRouterAdapter,
} from '../../../hooks/useSpaLocation';
import {
  SpatialEntityStoreContext,
  useOptionalSpatialEntityStoreApi,
} from '../../canvas/entity/SpatialEntityContext';
import { createSpatialEntityStore } from '../../canvas/entity/SpatialEntityStore';
import {
  CrossScaleChoreographyController,
  useCrossScaleChoreography,
} from '../../canvas/instrument/CrossScaleChoreographyContext';

const observedChoreographyControllers: CrossScaleChoreographyController[] = [];

vi.mock('@react-three/drei', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@react-three/drei')>();
  return {
    ...actual,
    Html: ({ children, 'data-testid': testId }: { children: React.ReactNode; 'data-testid'?: string }) =>
      createElement('div', { 'data-testid': testId ?? 'drei-html' }, children),
    OrbitControls: () => createElement('div', { 'data-testid': 'orbit-controls' }),
    Sphere: ({ children }: { children?: React.ReactNode }) =>
      createElement('mesh', null, children),
  };
});

vi.mock('../../canvas/scenes/GalaxySceneEntry', () => ({
  default: (props: { poseMode?: string }) =>
    createElement('div', { 'data-testid': 'mock-galaxy-scene', 'data-pose-mode': props.poseMode }),
  GalaxySceneContent: (props: { poseMode?: string }) =>
    createElement('div', { 'data-testid': 'mock-galaxy-scene', 'data-pose-mode': props.poseMode }),
}));

vi.mock('../../canvas/scenes/GalacticSceneEntry', () => ({
  default: () => createElement('div', { 'data-testid': 'mock-galactic-scene' }),
  GalacticSceneContent: () => createElement('div', { 'data-testid': 'mock-galactic-scene' }),
}));

vi.mock('../../canvas/scenes/SystemSceneEntry', () => ({
  default: () => createElement('div', { 'data-testid': 'mock-system-scene' }),
  SystemSceneContent: () => createElement('div', { 'data-testid': 'mock-system-scene' }),
}));

vi.mock('../../canvas/scenes/PlanetarySceneEntry', () => {
  const MockPlanetarySceneContent = (props: {
    planetId?: string;
    centerId?: string;
    centerCoordinates?: readonly [number, number, number];
    onInspectSatellite?: (id: string) => void;
    onSelectEntity?: (id: string | null) => void;
  }) => {
    const store = useOptionalSpatialEntityStoreApi();
    const choreographyController = useCrossScaleChoreography();
    observedChoreographyControllers.push(choreographyController);
    return createElement('div', {
      'data-testid': 'mock-planetary-scene',
      'data-has-inspect': String(Boolean(props.onInspectSatellite)),
      'data-has-select': String(Boolean(props.onSelectEntity)),
      'data-has-bridged-store': String(Boolean(store)),
      'data-center-id': props.centerId,
      'data-center-coords': props.centerCoordinates?.join(','),
    });
  };
  return {
    default: MockPlanetarySceneContent,
    PlanetarySceneContent: MockPlanetarySceneContent,
  };
});

vi.mock('../../canvas/SceneTokenBridge', () => ({
  SceneTokenBridge: () => createElement('div', { 'data-testid': 'mock-theme-token-bridge' }),
}));

vi.mock('@react-three/fiber', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@react-three/fiber')>();
  return {
    ...actual,
    Canvas: ({
      children,
      className,
      dpr,
      frameloop,
      gl,
    }: {
      children?: React.ReactNode;
      className?: string;
      dpr?: number;
      frameloop?: string;
      gl?: { antialias?: boolean; alpha?: boolean };
    }) =>
      createElement(
        'div',
        {
          'data-testid': 'mock-canvas',
          'data-dpr': dpr !== undefined ? String(dpr) : undefined,
          'data-frameloop': frameloop,
          'data-gl-antialias': gl?.antialias !== undefined ? String(gl.antialias) : undefined,
          className,
        },
        children,
      ),
    useFrame: vi.fn(),
    useThree: (selector?: (s: unknown) => unknown) => {
      const state = {
        camera: new THREE.PerspectiveCamera(45, 1, 0.1, 1000),
        gl: { setClearColor: vi.fn() },
        scene: new THREE.Scene(),
        controls: { target: new THREE.Vector3(), update: vi.fn() },
      };
      return selector ? selector(state) : state;
    },
  };
});

describe('CanvasLayer Domain Component', () => {
  let originalGetContext: typeof HTMLCanvasElement.prototype.getContext;

  beforeEach(() => {
    observedChoreographyControllers.length = 0;
    originalGetContext = HTMLCanvasElement.prototype.getContext;
    act(() => {
      useCanvasStageStore.getState().resetCanvasStageStore();
      useCameraStore.getState().reset();
    });
    _resetWebGLSupportedForTesting();
  });

  afterEach(() => {
    HTMLCanvasElement.prototype.getContext = originalGetContext;
    _resetWebGLSupportedForTesting();
    resetDeviceTierRuntimeState();
  });

  describe('Standalone Direct Mode (when isRootCanvasMounted is false)', () => {
    it('renders direct canvas layer container with telemetry attributes', () => {
      render(
        <CanvasLayer
          scope="neighbourhood"
          targetId="sol"
          centerId="sol"
          centerCoordinates={[1, 2, 3]}
          cameraAzimuthDeg={45}
          cameraElevationDeg={30}
          cameraDistance={120}
          journeyLegs={[{ from: 'sol', to: 'alpha-centauri', distancePc: 1.34 } as never]}
          activeJourneyMethod="direct-subspace"
        />,
      );

      const layer = screen.getByTestId('canvas-layer');
      expect(layer).toBeDefined();
      expect(layer.getAttribute('data-scope')).toBe('neighbourhood');
      expect(layer.getAttribute('data-target-id')).toBe('sol');
      expect(layer.getAttribute('data-center-id')).toBe('sol');
      expect(layer.getAttribute('data-center-coords')).toBe('1,2,3');
      expect(layer.getAttribute('data-camera-az')).toBe('45');
      expect(layer.getAttribute('data-camera-el')).toBe('30');
      expect(layer.getAttribute('data-camera-dist')).toBe('120');
      expect(layer.getAttribute('data-journey-legs-count')).toBe('1');
      expect(layer.getAttribute('data-journey-method')).toBe('direct-subspace');
      expect(layer.getAttribute('aria-label')).toBe('neighbourhood 3D canvas layer');
    });

    it('honours custom testId in direct mode', () => {
      render(<CanvasLayer scope="system" testId="custom-canvas-direct" />);

      const layer = screen.getByTestId('custom-canvas-direct');
      expect(layer).toBeDefined();
      expect(layer.getAttribute('data-scope')).toBe('system');
    });

    it('omits optional data attributes when props are undefined', () => {
      render(<CanvasLayer scope="planet" />);

      const layer = screen.getByTestId('canvas-layer');
      expect(layer.getAttribute('data-scope')).toBe('planet');
      expect(layer.getAttribute('data-target-id')).toBeNull();
      expect(layer.getAttribute('data-center-id')).toBeNull();
      expect(layer.getAttribute('data-center-coords')).toBeNull();
      expect(layer.getAttribute('data-journey-legs-count')).toBeNull();
      expect(layer.getAttribute('data-journey-method')).toBeNull();
    });

    it('reports webgl support accurately via canMountWebGLCanvas', () => {
      // By default in jsdom, getContext('webgl') / getContext('webgl2') returns null
      expect(canMountWebGLCanvas()).toBe(false);

      _resetWebGLSupportedForTesting();

      // Mock HTMLCanvasElement.prototype.getContext
      HTMLCanvasElement.prototype.getContext = vi.fn().mockImplementation((contextId: string) => {
        if (contextId === 'webgl2' || contextId === 'webgl') {
          return {} as WebGLRenderingContext;
        }
        return null;
      });

      expect(canMountWebGLCanvas()).toBe(true);
    });

    it('probes WebGL GPU telemetry and releases the temporary probe context via WEBGL_lose_context', () => {
      const loseContext = vi.fn();
      const UNMASKED_RENDERER_WEBGL = 0x9246;
      const mockGl = {
        MAX_TEXTURE_SIZE: 0x0d33,
        MAX_VERTEX_ATTRIBS: 0x8869,
        RENDERER: 0x1f01,
        getExtension: vi.fn((name: string) => {
          if (name === 'WEBGL_debug_renderer_info') return { UNMASKED_RENDERER_WEBGL };
          if (name === 'WEBGL_lose_context') return { loseContext };
          return null;
        }),
        getParameter: vi.fn((param: number) => {
          if (param === 0x0d33) return 16384;
          if (param === 0x8869) return 16;
          if (param === UNMASKED_RENDERER_WEBGL) return 'NVIDIA GeForce RTX 4090';
          return 'WebGL';
        }),
      } as unknown as WebGLRenderingContext;

      const getContextSpy = vi.fn().mockImplementation((contextId: string) => {
        if (contextId === 'webgl2') return mockGl;
        return null;
      });
      HTMLCanvasElement.prototype.getContext = getContextSpy;
      _resetWebGLSupportedForTesting();

      expect(canMountWebGLCanvas()).toBe(true);
      expect(getRegisteredWebGLGpuTelemetry()).toEqual({
        gpuRenderer: 'NVIDIA GeForce RTX 4090',
        maxTextureSize: 16384,
        maxVertexAttribs: 16,
      });
      expect(probeBrowserDeviceCapabilities()).toMatchObject({
        gpuRenderer: 'NVIDIA GeForce RTX 4090',
        maxTextureSize: 16384,
        maxVertexAttribs: 16,
      });
      expect(getContextSpy).toHaveBeenCalledTimes(1);
      expect(loseContext).toHaveBeenCalledTimes(1);
    });

    it('maintains a single persistent <Canvas> element when scope transitions neighbourhood -> system -> planet in direct mode', async () => {
      HTMLCanvasElement.prototype.getContext = vi.fn().mockImplementation((contextId: string) => {
        if (contextId === 'webgl2' || contextId === 'webgl') {
          return {} as WebGLRenderingContext;
        }
        return null;
      });
      _resetWebGLSupportedForTesting();

      const { rerender } = render(
        <CanvasLayer
          scope="neighbourhood"
          centerId="sol"
        />,
      );

      const canvasNeighbourhood = await screen.findByTestId('mock-canvas');
      expect(canvasNeighbourhood).toBeDefined();

      // Transition to system scope
      rerender(
        <CanvasLayer
          scope="system"
          targetId="sol"
          centerId="sol"
        />,
      );

      const canvasSystem = await screen.findByTestId('mock-canvas');
      expect(canvasSystem).toBe(canvasNeighbourhood);

      // Transition to planet scope
      rerender(
        <CanvasLayer
          scope="planet"
          targetId="earth"
        />,
      );

      const canvasPlanet = await screen.findByTestId('mock-canvas');
      expect(canvasPlanet).toBe(canvasNeighbourhood);
    });
  });

  describe('Root Canvas Host and Slot Delegation (Decision 2 Option B)', () => {
    it('renders as a metadata slot with data-slot="true" and syncs props to useCanvasStageStore when isRootCanvasMounted is true', () => {
      act(() => {
        useCanvasStageStore.getState().setRootCanvasMounted(true);
      });

      render(
        <CanvasLayer
          scope="system"
          targetId="tau-ceti"
          centerId="tau-ceti"
          cameraDistance={40}
        />,
      );

      // In slot mode, renders canvas-layer-slot by default
      const slot = screen.getByTestId('canvas-layer-slot');
      expect(slot).toBeDefined();
      expect(slot.getAttribute('data-slot')).toBe('true');
      expect(slot.getAttribute('data-scope')).toBe('system');
      expect(slot.getAttribute('data-target-id')).toBe('tau-ceti');
      expect(slot.getAttribute('data-center-id')).toBe('tau-ceti');
      expect(slot.getAttribute('data-camera-dist')).toBe('40');

      // Syncs props to store
      const storedProps = useCanvasStageStore.getState().stageProps;
      expect(storedProps).not.toBeNull();
      expect(storedProps?.scope).toBe('system');
      expect(storedProps?.targetId).toBe('tau-ceti');
      expect(storedProps?.centerId).toBe('tau-ceti');
      expect(storedProps?.cameraDistance).toBe(40);
    });

    it('allows custom testId override on slot', () => {
      act(() => {
        useCanvasStageStore.getState().setRootCanvasMounted(true);
      });

      render(
        <CanvasLayer
          scope="neighbourhood"
          testId="my-custom-slot"
        />,
      );

      expect(screen.getByTestId('my-custom-slot')).toBeInTheDocument();
      expect(screen.queryByTestId('canvas-layer-slot')).toBeNull();
    });

    it('renders as a metadata slot when wrapped in RootCanvasStageContext.Provider even if isRootCanvasMounted is false', () => {
      render(
        <RootCanvasStageContext.Provider value={true}>
          <CanvasLayer scope="neighbourhood" centerId="sol" />
        </RootCanvasStageContext.Provider>,
      );

      const slot = screen.getByTestId('canvas-layer-slot');
      expect(slot).toBeInTheDocument();
      expect(slot.getAttribute('data-slot')).toBe('true');
      expect(screen.queryByTestId('mock-canvas')).toBeNull();
    });

    it('bridges outer SpatialEntityStoreContext and forwards onInspect and onSelect to PlanetarySceneContent in direct mode', async () => {
      HTMLCanvasElement.prototype.getContext = vi.fn().mockImplementation((contextId: string) => {
        if (contextId === 'webgl2' || contextId === 'webgl') {
          return {} as WebGLRenderingContext;
        }
        return null;
      });
      _resetWebGLSupportedForTesting();

      const testStore = createSpatialEntityStore();
      const onInspect = vi.fn();
      const onSelect = vi.fn();

      render(
        <SpatialEntityStoreContext.Provider value={testStore}>
          <CanvasLayer
            scope="planet"
            targetId="earth"
            centerId="moon"
            centerCoordinates={[10, 2, -1]}
            onInspect={onInspect}
            onSelect={onSelect}
          />
        </SpatialEntityStoreContext.Provider>,
      );

      const planetScene = await screen.findByTestId('mock-planetary-scene');
      expect(planetScene.getAttribute('data-has-inspect')).toBe('true');
      expect(planetScene.getAttribute('data-has-select')).toBe('true');
      expect(planetScene.getAttribute('data-has-bridged-store')).toBe('true');
      expect(planetScene.getAttribute('data-center-id')).toBe('moon');
      expect(planetScene.getAttribute('data-center-coords')).toBe('10,2,-1');
    });

    it('uses frameloop="demand" in standalone direct mode', async () => {
      HTMLCanvasElement.prototype.getContext = vi.fn().mockImplementation((contextId: string) => {
        if (contextId === 'webgl2' || contextId === 'webgl') {
          return {} as WebGLRenderingContext;
        }
        return null;
      });
      _resetWebGLSupportedForTesting();

      render(<CanvasLayer scope="neighbourhood" centerId="sol" />);

      const canvas = await screen.findByTestId('mock-canvas');
      expect(canvas.getAttribute('data-frameloop')).toBe('demand');
      expect(await screen.findByTestId('mock-galactic-scene')).toBeInTheDocument();
    });

    it('gates frameloop to "never" and unmounts spatial scene when isRootHost has activeSlotCount === 0, then mounts on activeSlotCount > 0', async () => {
      HTMLCanvasElement.prototype.getContext = vi.fn().mockImplementation((contextId: string) => {
        if (contextId === 'webgl2' || contextId === 'webgl') {
          return {} as WebGLRenderingContext;
        }
        return null;
      });
      _resetWebGLSupportedForTesting();

      render(<CanvasLayer isRootHost scope="neighbourhood" centerId="sol" />);

      const canvas = await screen.findByTestId('mock-canvas');
      expect(canvas.getAttribute('data-frameloop')).toBe('never');
      expect(screen.getByTestId('mock-theme-token-bridge')).toBeInTheDocument();
      expect(screen.queryByTestId('mock-galactic-scene')).toBeNull();

      // Activate a slot and set stageProps
      act(() => {
        useCanvasStageStore.getState().mountSlot();
        useCanvasStageStore.getState().setStageProps({ scope: 'neighbourhood', centerId: 'sol' });
      });

      expect(screen.getByTestId('mock-canvas')).toBe(canvas);
      expect(canvas.getAttribute('data-frameloop')).toBe('demand');
      expect(await screen.findByTestId('mock-galactic-scene')).toBeInTheDocument();

      // Unmount slot (e.g. navigating to /search or /guide)
      act(() => {
        useCanvasStageStore.getState().unmountSlot();
      });

      expect(screen.getByTestId('mock-canvas')).toBe(canvas);
      expect(canvas.getAttribute('data-frameloop')).toBe('never');
      expect(screen.getByTestId('mock-theme-token-bridge')).toBeInTheDocument();
      expect(screen.queryByTestId('mock-galactic-scene')).toBeNull();
    });

    it('keeps frameloop="demand" and spatial scene mounted when router is on a spatial route with stageProps even if activeSlotCount === 0, and pauses on /guide', async () => {
      HTMLCanvasElement.prototype.getContext = vi.fn().mockImplementation((contextId: string) => {
        if (contextId === 'webgl2' || contextId === 'webgl') {
          return {} as WebGLRenderingContext;
        }
        return null;
      });
      _resetWebGLSupportedForTesting();

      let currentPathname = '/system/sol';
      const historyListeners = new Set<() => void>();
      const mockRouter: AppRouterAdapter = {
        get state() {
          return { location: { pathname: currentPathname, searchStr: '' } };
        },
        history: {
          subscribe: (cb) => {
            historyListeners.add(cb);
            return () => historyListeners.delete(cb);
          },
        },
      };

      act(() => {
        useCanvasStageStore.getState().setStageProps({ scope: 'neighbourhood', centerId: 'sol' });
      });

      render(
        <CanvasRouterBridgeContext.Provider value={mockRouter}>
          <CanvasLayer isRootHost scope="neighbourhood" centerId="sol" />
        </CanvasRouterBridgeContext.Provider>,
      );

      const canvas = await screen.findByTestId('mock-canvas');
      expect(useCanvasStageStore.getState().activeSlotCount).toBe(0);
      expect(canvas.getAttribute('data-frameloop')).toBe('demand');
      expect(await screen.findByTestId('mock-galactic-scene')).toBeInTheDocument();

      act(() => {
        currentPathname = '/guide';
        for (const listener of historyListeners) listener();
      });

      expect(canvas.getAttribute('data-frameloop')).toBe('never');
      expect(screen.queryByTestId('mock-galactic-scene')).toBeNull();
    });

    it('preloadWebGLHost eagerly preloads CanvasWebGLHost and scene entry only when WebGL is supported', () => {
      const preloadSpy = vi
        .spyOn(scalePreloader, 'preloadSceneEntry')
        .mockResolvedValue(undefined);

      preloadWebGLHost('system');
      expect(preloadSpy).not.toHaveBeenCalled();

      HTMLCanvasElement.prototype.getContext = vi.fn().mockImplementation((contextId: string) => {
        if (contextId === 'webgl2' || contextId === 'webgl') {
          return {} as WebGLRenderingContext;
        }
        return null;
      });
      _resetWebGLSupportedForTesting();

      preloadWebGLHost('system');
      expect(preloadSpy).toHaveBeenCalledWith('system');
    });

    it('provides an isolated CrossScaleChoreographyController per CanvasWebGLHost instance', async () => {
      HTMLCanvasElement.prototype.getContext = vi.fn().mockImplementation((contextId: string) => {
        if (contextId === 'webgl2' || contextId === 'webgl') {
          return {} as WebGLRenderingContext;
        }
        return null;
      });
      _resetWebGLSupportedForTesting();

      render(
        <div>
          <CanvasLayer scope="planet" targetId="earth" testId="canvas-one" />
          <CanvasLayer scope="planet" targetId="mars" testId="canvas-two" />
        </div>,
      );

      const scenes = await screen.findAllByTestId('mock-planetary-scene');
      expect(scenes).toHaveLength(2);
      expect(observedChoreographyControllers).toHaveLength(2);
      expect(observedChoreographyControllers[0]).not.toBe(observedChoreographyControllers[1]);
    });

    it('forwards scope="galaxy" and poseMode="solar-quadrant" in both direct and slot modes', async () => {
      HTMLCanvasElement.prototype.getContext = vi.fn().mockImplementation((contextId: string) => {
        if (contextId === 'webgl2' || contextId === 'webgl') {
          return {} as WebGLRenderingContext;
        }
        return null;
      });
      _resetWebGLSupportedForTesting();

      const { unmount } = render(<CanvasLayer scope="galaxy" poseMode="solar-quadrant" />);
      const directLayer = screen.getByTestId('canvas-layer');
      expect(directLayer.getAttribute('data-scope')).toBe('galaxy');
      expect(directLayer.getAttribute('data-pose-mode')).toBe('solar-quadrant');
      const galaxyScene = await screen.findByTestId('mock-galaxy-scene');
      expect(galaxyScene.getAttribute('data-pose-mode')).toBe('solar-quadrant');
      unmount();

      act(() => {
        useCanvasStageStore.getState().setRootCanvasMounted(true);
      });
      render(<CanvasLayer scope="galaxy" poseMode="solar-quadrant" />);
      const slot = screen.getByTestId('canvas-layer-slot');
      expect(slot.getAttribute('data-scope')).toBe('galaxy');
      expect(slot.getAttribute('data-pose-mode')).toBe('solar-quadrant');
      expect(useCanvasStageStore.getState().stageProps?.poseMode).toBe('solar-quadrant');
    });

    it('disables 4x MSAA antialiasing for constrained software renderers while keeping it enabled on hardware GPUs', async () => {
      const UNMASKED_RENDERER_WEBGL = 0x9246;
      const createMockGl = (renderer: string) => ({
        MAX_TEXTURE_SIZE: 0x0d33,
        MAX_VERTEX_ATTRIBS: 0x8869,
        RENDERER: 0x1f01,
        getExtension: vi.fn((name: string) =>
          name === 'WEBGL_debug_renderer_info' ? { UNMASKED_RENDERER_WEBGL } : null,
        ),
        getParameter: vi.fn((param: number) => {
          if (param === 0x0d33) return 8192;
          if (param === 0x8869) return 16;
          if (param === UNMASKED_RENDERER_WEBGL) return renderer;
          return renderer;
        }),
      });

      HTMLCanvasElement.prototype.getContext = vi.fn().mockImplementation((contextId: string) =>
        contextId === 'webgl2' ? createMockGl('Google SwiftShader') : null,
      );
      _resetWebGLSupportedForTesting();
      resetDeviceTierRuntimeState();

      const { unmount } = render(<CanvasLayer scope="galaxy" />);
      const swCanvas = await screen.findByTestId('mock-canvas');
      expect(swCanvas.getAttribute('data-gl-antialias')).toBe('false');
      expect(swCanvas.getAttribute('data-dpr')).toBe('1');
      unmount();

      HTMLCanvasElement.prototype.getContext = vi.fn().mockImplementation((contextId: string) =>
        contextId === 'webgl2' ? createMockGl('NVIDIA GeForce RTX 4090') : null,
      );
      _resetWebGLSupportedForTesting();
      resetDeviceTierRuntimeState();

      render(<CanvasLayer scope="galaxy" />);
      const hwCanvas = await screen.findByTestId('mock-canvas');
      expect(hwCanvas.getAttribute('data-gl-antialias')).toBe('true');
      expect(hwCanvas.getAttribute('data-dpr')).toBe('1');
    });
  });
});
