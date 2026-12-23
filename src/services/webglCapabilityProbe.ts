import { extractWebGLGpuTelemetry, type WebGLGpuTelemetry } from './deviceTierProfiles';

export interface WebGLCapabilityProbeResult {
  readonly supported: boolean;
  readonly telemetry: WebGLGpuTelemetry | null;
}

const PROBE_CONTEXT_ATTRIBUTES: WebGLContextAttributes = {
  alpha: false,
  depth: false,
  stencil: false,
  antialias: false,
};

let cachedProbeResult: WebGLCapabilityProbeResult | null = null;

function releaseProbeContext(rawGl: unknown, canvas: { width: number; height: number }): void {
  if (typeof rawGl === 'object' && rawGl !== null && 'getExtension' in rawGl && typeof rawGl.getExtension === 'function') {
    try {
      const loseExt: unknown = rawGl.getExtension('WEBGL_lose_context');
      if (typeof loseExt === 'object' && loseExt !== null && 'loseContext' in loseExt && typeof loseExt.loseContext === 'function') {
        loseExt.loseContext();
      }
    } catch {
      // Ignore probe context-loss cleanup failures
    }
  }
  canvas.width = 0;
  canvas.height = 0;
}

/**
 * Probes browser WebGL support and GPU telemetry once via a temporary 1x1 canvas,
 * immediately releasing the context via `WEBGL_lose_context` with zero retained references.
 */
export function probeBrowserWebGLCapabilitiesOnce(): WebGLCapabilityProbeResult {
  if (cachedProbeResult !== null) {
    return cachedProbeResult;
  }
  if (typeof document === 'undefined' || typeof document.createElement !== 'function') {
    cachedProbeResult = { supported: false, telemetry: null };
    return cachedProbeResult;
  }

  let canvas: HTMLCanvasElement | null = null;
  let rawGl: unknown = null;
  try {
    canvas = document.createElement('canvas');
    canvas.width = 1;
    canvas.height = 1;
    rawGl =
      canvas.getContext('webgl2', PROBE_CONTEXT_ATTRIBUTES) ??
      canvas.getContext('webgl', PROBE_CONTEXT_ATTRIBUTES);
    if (!rawGl) {
      cachedProbeResult = { supported: false, telemetry: null };
      return cachedProbeResult;
    }
    const extracted = extractWebGLGpuTelemetry(
      rawGl as WebGLRenderingContext | WebGL2RenderingContext,
    );
    const hasTelemetry =
      extracted.gpuRenderer !== undefined ||
      extracted.maxTextureSize !== undefined ||
      extracted.maxVertexAttribs !== undefined;
    cachedProbeResult = { supported: true, telemetry: hasTelemetry ? extracted : null };
    return cachedProbeResult;
  } catch {
    cachedProbeResult = { supported: false, telemetry: null };
    return cachedProbeResult;
  } finally {
    if (canvas !== null) {
      releaseProbeContext(rawGl, canvas);
    }
  }
}

/**
 * Clears the memoised WebGL capability probe result so subsequent calls re-probe.
 */
export function resetBrowserWebGLCapabilityProbe(): void {
  cachedProbeResult = null;
}
