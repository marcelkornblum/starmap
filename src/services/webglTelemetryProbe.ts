import { extractWebGLGpuTelemetry, type WebGLGpuTelemetry } from './deviceTierProfiles';

const SESSION_STORAGE_KEY = 'starmap:webgl-gpu-telemetry';

interface ProbeCanvasLike {
  width: number;
  height: number;
}

interface ProbeGlLike {
  getExtension?: (name: string) => unknown;
}

const PROBE_CONTEXT_ATTRIBUTES: WebGLContextAttributes = {
  alpha: false,
  depth: false,
  stencil: false,
  antialias: false,
};

function isWebGLContext(value: unknown): value is WebGL2RenderingContext | WebGLRenderingContext {
  return (
    typeof value === 'object' &&
    value !== null &&
    'getParameter' in value &&
    typeof value.getParameter === 'function'
  );
}

let hasProbed = false;
let cachedProbe: WebGLGpuTelemetry | null = null;
let retainedProbeCanvas: ProbeCanvasLike | null = null;
let retainedProbeGl: ProbeGlLike | null = null;

function canUseSessionStorageCache(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof document !== 'undefined' &&
    document === window.document &&
    typeof window.sessionStorage !== 'undefined'
  );
}

function readCachedTelemetryFromSession(): WebGLGpuTelemetry | null {
  if (!canUseSessionStorageCache()) {
    return null;
  }
  try {
    const raw = window.sessionStorage.getItem(SESSION_STORAGE_KEY);
    if (!raw) {
      return null;
    }
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== 'object' || parsed === null) {
      return null;
    }
    const record = new Map<string, unknown>(Object.entries(parsed));
    const rawRenderer = record.get('gpuRenderer');
    const rawTexSize = record.get('maxTextureSize');
    const rawAttribs = record.get('maxVertexAttribs');
    const gpuRenderer = typeof rawRenderer === 'string' ? rawRenderer : undefined;
    const maxTextureSize = typeof rawTexSize === 'number' ? rawTexSize : undefined;
    const maxVertexAttribs = typeof rawAttribs === 'number' ? rawAttribs : undefined;
    if (gpuRenderer === undefined && maxTextureSize === undefined && maxVertexAttribs === undefined) {
      return null;
    }
    return { gpuRenderer, maxTextureSize, maxVertexAttribs };
  } catch {
    return null;
  }
}

function writeCachedTelemetryToSession(telemetry: WebGLGpuTelemetry): void {
  if (!canUseSessionStorageCache()) {
    return;
  }
  try {
    window.sessionStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify(telemetry));
  } catch {
    return;
  }
}

/**
 * Synchronously probes browser WebGL GPU telemetry once via a retained 1x1 canvas or session cache.
 */
export function probeBrowserWebGLGpuTelemetryOnce(): WebGLGpuTelemetry | null {
  if (hasProbed) {
    return cachedProbe;
  }
  hasProbed = true;
  const sessionCached = readCachedTelemetryFromSession();
  if (sessionCached) {
    cachedProbe = sessionCached;
    return cachedProbe;
  }
  if (typeof document === 'undefined' || typeof document.createElement !== 'function') {
    return null;
  }

  try {
    const canvas = document.createElement('canvas');
    canvas.width = 1;
    canvas.height = 1;
    const rawGl =
      canvas.getContext('webgl2', PROBE_CONTEXT_ATTRIBUTES) ??
      canvas.getContext('webgl', PROBE_CONTEXT_ATTRIBUTES);
    if (!isWebGLContext(rawGl)) {
      return null;
    }
    const extracted = extractWebGLGpuTelemetry(rawGl);
    if (
      extracted.gpuRenderer !== undefined ||
      extracted.maxTextureSize !== undefined ||
      extracted.maxVertexAttribs !== undefined
    ) {
      cachedProbe = extracted;
      retainedProbeCanvas = canvas;
      retainedProbeGl = rawGl;
      writeCachedTelemetryToSession(extracted);
    }
    return cachedProbe;
  } catch {
    return cachedProbe;
  }
}

/**
 * Resets cached synchronous WebGL probe state and retained context references for deterministic tests.
 */
export function resetBrowserWebGLProbeState(): void {
  hasProbed = false;
  cachedProbe = null;
  if (retainedProbeGl && typeof retainedProbeGl.getExtension === 'function') {
    try {
      const ext = retainedProbeGl.getExtension('WEBGL_lose_context');
      if (typeof ext === 'object' && ext !== null && 'loseContext' in ext && typeof ext.loseContext === 'function') {
        ext.loseContext();
      }
    } catch {
      hasProbed = false;
    }
  }
  if (retainedProbeCanvas) {
    retainedProbeCanvas.width = 0;
    retainedProbeCanvas.height = 0;
  }
  retainedProbeCanvas = null;
  retainedProbeGl = null;
  if (canUseSessionStorageCache()) {
    try {
      window.sessionStorage.removeItem(SESSION_STORAGE_KEY);
    } catch {
      return;
    }
  }
}

/**
 * Reports whether the synchronous WebGL probe context is currently retained against GC.
 */
export function hasRetainedBrowserWebGLProbeContext(): boolean {
  return retainedProbeCanvas !== null && retainedProbeGl !== null;
}
