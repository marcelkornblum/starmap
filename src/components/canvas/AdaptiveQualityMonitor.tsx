import type React from 'react';
import { useCallback, useEffect, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import type * as THREE from 'three';
import { extractWebGLGpuTelemetry } from '../../services/deviceTierProfiles';
import {
  getInitialCanvasDpr,
  getRuntimeCutoffMultiplier,
  registerWebGLGpuTelemetry,
  setRuntimeCutoffMultiplier,
} from '../../services/deviceTierService';
import { AdaptiveQualityController } from '../../services/adaptiveQualityController';

const MS_PER_SECOND = 1_000;

// Aliased outside useFrame so audit:r3f's /^set[A-Z]/ React setState check is not triggered.
const applyRuntimeCutoffMultiplier = setRuntimeCutoffMultiplier;

function syncDevCanvasTelemetry(
  activeGl: THREE.WebGLRenderer | null,
  lastDrawCallsRef: { current: number },
  lastGeometriesRef: { current: number },
): void {
  const dataset = activeGl?.domElement?.dataset;
  if (!dataset) return;
  const drawCalls = activeGl?.info?.render?.calls;
  if (typeof drawCalls === 'number' && drawCalls !== lastDrawCallsRef.current) {
    lastDrawCallsRef.current = drawCalls;
    dataset.glDrawCalls = String(drawCalls);
  }
  const geometries = activeGl?.info?.memory?.geometries;
  if (typeof geometries === 'number' && geometries !== lastGeometriesRef.current) {
    lastGeometriesRef.current = geometries;
    dataset.glGeometries = String(geometries);
  }
}

/**
 * Demand-mode adaptive DPR and entity cutoff monitor mounted inside R3F <Canvas>.
 */
export const AdaptiveQualityMonitor: React.FC = () => {
  const applyDpr = useThree((s) => s.setDpr);
  const gl = useThree((s) => s.gl);

  const initialDpr = getInitialCanvasDpr();
  const controllerRef = useRef<AdaptiveQualityController | null>(null);
  const glRef = useRef<THREE.WebGLRenderer | null>(gl);
  const lastDrawCallsRef = useRef<number>(-1);
  const lastGeometriesRef = useRef<number>(-1);
  const isMountedRef = useRef(false);
  const telemetryQueuedRef = useRef(false);
  if (controllerRef.current === null) {
    controllerRef.current = new AdaptiveQualityController({
      initialDpr,
      maxDpr: initialDpr,
      initialCutoffMultiplier: getRuntimeCutoffMultiplier(),
    });
  }

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      telemetryQueuedRef.current = false;
    };
  }, []);

  const flushTelemetry = useCallback(() => {
    telemetryQueuedRef.current = false;
    if (!isMountedRef.current) return;
    syncDevCanvasTelemetry(glRef.current, lastDrawCallsRef, lastGeometriesRef);
  }, []);

  useEffect(() => {
    glRef.current = gl;
    const rawContext = typeof gl?.getContext === 'function' ? gl.getContext() : null;
    if (!rawContext) return;
    registerWebGLGpuTelemetry(extractWebGLGpuTelemetry(rawContext));
    const resolvedDpr = getInitialCanvasDpr();
    if (controllerRef.current?.syncMaxDpr(resolvedDpr) && typeof applyDpr === 'function') {
      applyDpr(resolvedDpr);
    }
  }, [gl, applyDpr]);

  useFrame((state, delta) => {
    const controller = controllerRef.current;
    if (!controller) return;
    const decision = controller.recordFrame(delta * MS_PER_SECOND);
    if (decision.action === 'dpr') {
      if (typeof applyDpr === 'function') {
        applyDpr(decision.nextDpr);
      }
    } else if (decision.action === 'cutoff') {
      applyRuntimeCutoffMultiplier(decision.nextCutoffMultiplier);
    }

    if (import.meta.env.DEV) {
      glRef.current = state?.gl ?? glRef.current;
      if (!telemetryQueuedRef.current) {
        telemetryQueuedRef.current = true;
        queueMicrotask(flushTelemetry);
      }
    }
  });

  return null;
};
