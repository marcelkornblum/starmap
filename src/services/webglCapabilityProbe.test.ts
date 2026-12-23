import { describe, it, expect, vi, afterEach } from 'vitest';
import {
  probeBrowserWebGLCapabilitiesOnce,
  resetBrowserWebGLCapabilityProbe,
} from './webglCapabilityProbe';

const EXPECTED_ATTRS = { alpha: false, depth: false, stencil: false, antialias: false };

describe('webglCapabilityProbe', () => {
  afterEach(() => {
    resetBrowserWebGLCapabilityProbe();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('returns unsupported with null telemetry when document is undefined', () => {
    vi.stubGlobal('document', undefined);
    expect(probeBrowserWebGLCapabilitiesOnce()).toEqual({
      supported: false,
      telemetry: null,
    });
  });

  it('returns unsupported with null telemetry when webgl2 and webgl return null and zeroes canvas', () => {
    const getContextSpy = vi.fn(() => null);
    const canvas = { width: 0, height: 0, getContext: getContextSpy };
    vi.stubGlobal('document', {
      createElement: vi.fn(() => canvas),
    });

    expect(probeBrowserWebGLCapabilitiesOnce()).toEqual({
      supported: false,
      telemetry: null,
    });
    expect(getContextSpy).toHaveBeenCalledWith('webgl2', EXPECTED_ATTRS);
    expect(getContextSpy).toHaveBeenCalledWith('webgl', EXPECTED_ATTRS);
    expect(canvas.width).toBe(0);
    expect(canvas.height).toBe(0);
  });

  it('extracts webgl2 telemetry, calls loseContext immediately, zeroes canvas, memoises, and ignores sessionStorage', () => {
    const unmaskedRendererParam = 0x9246;
    const loseContextSpy = vi.fn();
    const mockGl = {
      MAX_TEXTURE_SIZE: 0x0d33,
      MAX_VERTEX_ATTRIBS: 0x8869,
      RENDERER: 0x1f01,
      getExtension: vi.fn((name: string) => {
        if (name === 'WEBGL_debug_renderer_info') {
          return { UNMASKED_RENDERER_WEBGL: unmaskedRendererParam };
        }
        if (name === 'WEBGL_lose_context') {
          return { loseContext: loseContextSpy };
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
    const canvas = { width: 0, height: 0, getContext: getContextSpy };
    const createElementSpy = vi.fn(() => canvas);
    const sessionGetSpy = vi.fn(() =>
      JSON.stringify({ gpuRenderer: 'Stale Session GPU', maxTextureSize: 4096 }),
    );
    const sessionSetSpy = vi.fn();
    const sharedDoc = { createElement: createElementSpy };
    vi.stubGlobal('document', sharedDoc);
    vi.stubGlobal('window', {
      document: sharedDoc,
      sessionStorage: {
        getItem: sessionGetSpy,
        setItem: sessionSetSpy,
        removeItem: vi.fn(),
      },
    });

    const first = probeBrowserWebGLCapabilitiesOnce();
    expect(first).toEqual({
      supported: true,
      telemetry: {
        gpuRenderer: 'ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero)))',
        maxTextureSize: 8192,
        maxVertexAttribs: 16,
      },
    });
    expect(loseContextSpy).toHaveBeenCalledTimes(1);
    expect(canvas.width).toBe(0);
    expect(canvas.height).toBe(0);
    expect(sessionGetSpy).not.toHaveBeenCalled();
    expect(sessionSetSpy).not.toHaveBeenCalled();

    const second = probeBrowserWebGLCapabilitiesOnce();
    expect(second).toBe(first);
    expect(createElementSpy).toHaveBeenCalledTimes(1);
    expect(getContextSpy).toHaveBeenCalledTimes(1);
    expect(loseContextSpy).toHaveBeenCalledTimes(1);
  });

  it('falls back to webgl when webgl2 returns null and releases context', () => {
    const loseContextSpy = vi.fn();
    const mockGl = {
      MAX_TEXTURE_SIZE: 0x0d33,
      MAX_VERTEX_ATTRIBS: 0x8869,
      RENDERER: 0x1f01,
      getExtension: vi.fn((name: string) =>
        name === 'WEBGL_lose_context' ? { loseContext: loseContextSpy } : null,
      ),
      getParameter: vi.fn((param: number) => {
        if (param === 0x0d33) return 4096;
        if (param === 0x8869) return 16;
        if (param === 0x1f01) return 'Google SwiftShader';
        return null;
      }),
    };
    const getContextSpy = vi.fn((contextId: string) =>
      contextId === 'webgl' ? mockGl : null,
    );
    const canvas = { width: 0, height: 0, getContext: getContextSpy };
    vi.stubGlobal('document', { createElement: vi.fn(() => canvas) });

    expect(probeBrowserWebGLCapabilitiesOnce()).toEqual({
      supported: true,
      telemetry: {
        gpuRenderer: 'Google SwiftShader',
        maxTextureSize: 4096,
        maxVertexAttribs: 16,
      },
    });
    expect(getContextSpy).toHaveBeenCalledWith('webgl2', EXPECTED_ATTRS);
    expect(getContextSpy).toHaveBeenCalledWith('webgl', EXPECTED_ATTRS);
    expect(loseContextSpy).toHaveBeenCalledTimes(1);
    expect(canvas.width).toBe(0);
    expect(canvas.height).toBe(0);
  });

  it('returns supported with null telemetry for minimal truthy context and zeroes canvas', () => {
    const canvas = { width: 0, height: 0, getContext: vi.fn(() => ({})) };
    vi.stubGlobal('document', { createElement: vi.fn(() => canvas) });

    expect(probeBrowserWebGLCapabilitiesOnce()).toEqual({
      supported: true,
      telemetry: null,
    });
    expect(canvas.width).toBe(0);
    expect(canvas.height).toBe(0);
  });

  it('tolerates getContext exceptions and loseContext exceptions cleanly', () => {
    const throwingCanvas = {
      width: 0,
      height: 0,
      getContext: vi.fn(() => {
        throw new Error('context blocked');
      }),
    };
    vi.stubGlobal('document', { createElement: vi.fn(() => throwingCanvas) });

    expect(probeBrowserWebGLCapabilitiesOnce()).toEqual({
      supported: false,
      telemetry: null,
    });
    expect(throwingCanvas.width).toBe(0);
    expect(throwingCanvas.height).toBe(0);

    resetBrowserWebGLCapabilityProbe();

    const loseContextSpy = vi.fn(() => {
      throw new Error('loseContext failed');
    });
    const mockGl = {
      MAX_TEXTURE_SIZE: 0x0d33,
      MAX_VERTEX_ATTRIBS: 0x8869,
      RENDERER: 0x1f01,
      getExtension: vi.fn((name: string) =>
        name === 'WEBGL_lose_context' ? { loseContext: loseContextSpy } : null,
      ),
      getParameter: vi.fn((param: number) => {
        if (param === 0x0d33) return 8192;
        if (param === 0x8869) return 16;
        if (param === 0x1f01) return 'Apple M2 Pro';
        return null;
      }),
    };
    const canvas = { width: 0, height: 0, getContext: vi.fn(() => mockGl) };
    vi.stubGlobal('document', { createElement: vi.fn(() => canvas) });

    expect(probeBrowserWebGLCapabilitiesOnce()).toEqual({
      supported: true,
      telemetry: {
        gpuRenderer: 'Apple M2 Pro',
        maxTextureSize: 8192,
        maxVertexAttribs: 16,
      },
    });
    expect(loseContextSpy).toHaveBeenCalledTimes(1);
    expect(canvas.width).toBe(0);
    expect(canvas.height).toBe(0);
  });

  it('allows re-probing after resetBrowserWebGLCapabilityProbe', () => {
    const loseContextSpy = vi.fn();
    const mockGl = {
      MAX_TEXTURE_SIZE: 0x0d33,
      MAX_VERTEX_ATTRIBS: 0x8869,
      RENDERER: 0x1f01,
      getExtension: vi.fn((name: string) =>
        name === 'WEBGL_lose_context' ? { loseContext: loseContextSpy } : null,
      ),
      getParameter: vi.fn((param: number) => {
        if (param === 0x0d33) return 4096;
        if (param === 0x8869) return 16;
        if (param === 0x1f01) return 'Google SwiftShader';
        return null;
      }),
    };
    const createElementSpy = vi.fn(() => ({
      width: 0,
      height: 0,
      getContext: vi.fn((contextId: string) => (contextId === 'webgl2' ? mockGl : null)),
    }));
    vi.stubGlobal('document', { createElement: createElementSpy });

    expect(probeBrowserWebGLCapabilitiesOnce().supported).toBe(true);
    expect(createElementSpy).toHaveBeenCalledTimes(1);

    resetBrowserWebGLCapabilityProbe();
    expect(probeBrowserWebGLCapabilitiesOnce().supported).toBe(true);
    expect(createElementSpy).toHaveBeenCalledTimes(2);
    expect(loseContextSpy).toHaveBeenCalledTimes(2);
  });
});
