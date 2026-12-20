import { describe, it, expect, vi, afterEach } from 'vitest';
import {
  hasRetainedBrowserWebGLProbeContext,
  probeBrowserWebGLGpuTelemetryOnce,
  resetBrowserWebGLProbeState,
} from './webglTelemetryProbe';

describe('webglTelemetryProbe', () => {
  afterEach(() => {
    resetBrowserWebGLProbeState();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('returns null cleanly when document is undefined', () => {
    vi.stubGlobal('document', undefined);
    expect(probeBrowserWebGLGpuTelemetryOnce()).toBeNull();
  });

  it('returns null cleanly when canvas getContext returns null as in jsdom', () => {
    const getContextSpy = vi.fn(() => null);
    vi.stubGlobal('document', {
      createElement: vi.fn(() => ({ width: 0, height: 0, getContext: getContextSpy })),
    });

    const expectedAttrs = { alpha: false, depth: false, stencil: false, antialias: false };
    expect(probeBrowserWebGLGpuTelemetryOnce()).toBeNull();
    expect(getContextSpy).toHaveBeenCalledWith('webgl2', expectedAttrs);
    expect(getContextSpy).toHaveBeenCalledWith('webgl', expectedAttrs);
  });

  it('extracts SwiftShader telemetry from mocked webgl2 context and memoises', () => {
    const unmaskedRendererParam = 0x9246;
    const mockGl = {
      MAX_TEXTURE_SIZE: 0x0d33,
      MAX_VERTEX_ATTRIBS: 0x8869,
      RENDERER: 0x1f01,
      getExtension: vi.fn((name: string) => {
        if (name === 'WEBGL_debug_renderer_info') {
          return { UNMASKED_RENDERER_WEBGL: unmaskedRendererParam };
        }
        return null;
      }),
      getParameter: vi.fn((param: number) => {
        if (param === 0x0d33) return 8192;
        if (param === 0x8869) return 16;
        if (param === unmaskedRendererParam) {
          return 'ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero)))';
        }
        return 'WebKit WebGL';
      }),
    };

    const getContextSpy = vi.fn((contextId: string) =>
      contextId === 'webgl2' ? mockGl : null,
    );
    const createElementSpy = vi.fn(() => ({ width: 0, height: 0, getContext: getContextSpy }));
    vi.stubGlobal('document', { createElement: createElementSpy });

    const first = probeBrowserWebGLGpuTelemetryOnce();
    expect(first).toEqual({
      gpuRenderer: 'ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero)))',
      maxTextureSize: 8192,
      maxVertexAttribs: 16,
    });
    expect(createElementSpy).toHaveBeenCalledTimes(1);
    expect(getContextSpy).toHaveBeenCalledTimes(1);

    const second = probeBrowserWebGLGpuTelemetryOnce();
    expect(second).toBe(first);
    expect(createElementSpy).toHaveBeenCalledTimes(1);
    expect(getContextSpy).toHaveBeenCalledTimes(1);
  });

  it('allows re-probing after resetBrowserWebGLProbeState', () => {
    const mockGl = {
      MAX_TEXTURE_SIZE: 0x0d33,
      MAX_VERTEX_ATTRIBS: 0x8869,
      RENDERER: 0x1f01,
      getExtension: vi.fn(() => null),
      getParameter: vi.fn((param: number) => {
        if (param === 0x0d33) return 4096;
        if (param === 0x8869) return 16;
        if (param === 0x1f01) return 'Google SwiftShader';
        return null;
      }),
    };
    const getContextSpy = vi.fn((contextId: string) =>
      contextId === 'webgl2' ? mockGl : null,
    );
    const createElementSpy = vi.fn(() => ({ width: 0, height: 0, getContext: getContextSpy }));
    vi.stubGlobal('document', { createElement: createElementSpy });

    expect(probeBrowserWebGLGpuTelemetryOnce()).toEqual({
      gpuRenderer: 'Google SwiftShader',
      maxTextureSize: 4096,
      maxVertexAttribs: 16,
    });
    expect(createElementSpy).toHaveBeenCalledTimes(1);
    expect(hasRetainedBrowserWebGLProbeContext()).toBe(true);

    resetBrowserWebGLProbeState();
    expect(hasRetainedBrowserWebGLProbeContext()).toBe(false);
    expect(probeBrowserWebGLGpuTelemetryOnce()).toEqual({
      gpuRenderer: 'Google SwiftShader',
      maxTextureSize: 4096,
      maxVertexAttribs: 16,
    });
    expect(createElementSpy).toHaveBeenCalledTimes(2);
  });

  it('reads and clears sessionStorage telemetry when window.document matches document', () => {
    const mockStorage = new Map<string, string>([
      [
        'starmap:webgl-gpu-telemetry',
        JSON.stringify({
          gpuRenderer: 'Google SwiftShader',
          maxTextureSize: 8192,
          maxVertexAttribs: 16,
        }),
      ],
    ]);
    const createElementSpy = vi.fn();
    const sharedDoc = { createElement: createElementSpy };
    vi.stubGlobal('document', sharedDoc);
    vi.stubGlobal('window', {
      document: sharedDoc,
      sessionStorage: {
        getItem: (key: string) => mockStorage.get(key) ?? null,
        setItem: (key: string, val: string) => { mockStorage.set(key, val); },
        removeItem: (key: string) => { mockStorage.delete(key); },
      },
    });

    expect(probeBrowserWebGLGpuTelemetryOnce()).toEqual({
      gpuRenderer: 'Google SwiftShader',
      maxTextureSize: 8192,
      maxVertexAttribs: 16,
    });
    expect(createElementSpy).not.toHaveBeenCalled();

    resetBrowserWebGLProbeState();
    expect(mockStorage.has('starmap:webgl-gpu-telemetry')).toBe(false);
  });
});
