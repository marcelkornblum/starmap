import React, { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { useFrame, useThree } from '@react-three/fiber';
import { useIsomorphicLayoutEffect } from '../../../hooks/useIsomorphicLayoutEffect';
import { useLazyRef } from '../../../hooks/useLazyRef';
import { useThreeTokenStore } from '../../../stores/useThreeTokenStore';
import type { GalaxyFieldBoundsKpc, GalaxyFieldPayload } from '../../../utils/galaxyFieldCodec';
import { classifyDeviceTier, isRegisteredGpuConstrained, subscribeDeviceTier } from '../../../services/deviceTierService';
import { NOOP_RAYCAST } from '../engineConfig';
import { useSpatialFrameSafe } from '../instrument/spatialFrameContext';
import { DEFAULT_MACRO_BOUNDS_KPC, VOLUMETRIC_DEFAULT_APERTURE_RADIUS_KPC, VOLUMETRIC_DEFAULT_CAM_DIST_KPC, VOLUMETRIC_LOCKED_Z_EXAG, computeFocalBaselineDensity, createEmptyData3DTexture, createGalaxyData3DTexture, createRelativeVolumetricMaterial } from '../materials/relativeVolumetricShaders';

export interface RelativeVolumetricLayerProps {
  readonly opacity?: number;
  readonly macroField?: GalaxyFieldPayload;
  readonly localField?: GalaxyFieldPayload;
}
interface VolumetricGpuResources {
  readonly placeholderMacro: THREE.Data3DTexture; readonly placeholderLocal: THREE.Data3DTexture;
  readonly geometry: THREE.BoxGeometry; readonly material: THREE.ShaderMaterial;
}
interface VolumetricTokenColors {
  readonly gridPrimaryColor: string; readonly gridSecondaryColor: string; readonly bearingCoreColor: string;
  readonly stateFocus: string; readonly categoryPlanet: string; readonly categoryOrbit: string;
}

const MIN_POSITIVE_METRIC = 1e-4, RENDER_ORDER_BACKDROP = -10, BASELINE_MOVE_EPSILON_SQ = 0.005 * 0.005;
const CONSTRAINED_VOLUMETRIC_APERTURE_SCALE = 0.48;
const CONSTRAINED_VOLUMETRIC_HALF_Z_KPC = 0.12;
interface VolumetricStepBudget { readonly raymarchSteps: number; readonly washSteps: number; }
interface BaselineDensityCache {
  macroField: GalaxyFieldPayload | undefined; localField: GalaxyFieldPayload | undefined;
  x: number; y: number; z: number; value: number; hasValue: boolean;
}
interface VolumetricBoundsCache {
  constrained: boolean; bounds: GalaxyFieldBoundsKpc | null;
  x: number; y: number; z: number; aperture: number;
}
function resolveVolumetricStepBudget(): VolumetricStepBudget {
  if (isRegisteredGpuConstrained()) return { raymarchSteps: 1, washSteps: 0 };
  return classifyDeviceTier() === 'tier1' ? { raymarchSteps: 16, washSteps: 4 } : { raymarchSteps: 26, washSteps: 6 };
}

function syncTextureFilter(tex: THREE.Data3DTexture | null, linear: boolean): void {
  if (!tex) return;
  const nextFilter = linear ? THREE.LinearFilter : THREE.NearestFilter;
  if (tex.minFilter !== nextFilter || tex.magFilter !== nextFilter) {
    tex.minFilter = nextFilter;
    tex.magFilter = nextFilter;
    tex.needsUpdate = true;
  }
}

function applyVolumetricStepBudget(mat: THREE.ShaderMaterial): void {
  const { raymarchSteps, washSteps } = resolveVolumetricStepBudget();
  mat.uniforms.uRaymarchSteps.value = raymarchSteps;
  mat.uniforms.uWashRaymarchSteps.value = washSteps;
}

function applyVolumetricBounds(
  mesh: THREE.Mesh, boundsKpc: GalaxyFieldBoundsKpc, focusVec?: THREE.Vector3, apertureRadius?: number,
): void {
  const r = focusVec && apertureRadius && isRegisteredGpuConstrained() ? apertureRadius * CONSTRAINED_VOLUMETRIC_APERTURE_SCALE : 0;
  const xMin = r > 0 && focusVec ? Math.max(boundsKpc.xMin, focusVec.x - r) : boundsKpc.xMin;
  const xMax = r > 0 && focusVec ? Math.min(boundsKpc.xMax, focusVec.x + r) : boundsKpc.xMax;
  const yMin = r > 0 && focusVec ? Math.max(boundsKpc.yMin, focusVec.y - r) : boundsKpc.yMin;
  const yMax = r > 0 && focusVec ? Math.min(boundsKpc.yMax, focusVec.y + r) : boundsKpc.yMax;
  const zMin = r > 0 ? Math.max(boundsKpc.zMin, -CONSTRAINED_VOLUMETRIC_HALF_Z_KPC) : boundsKpc.zMin;
  const zMax = r > 0 ? Math.min(boundsKpc.zMax, CONSTRAINED_VOLUMETRIC_HALF_Z_KPC) : boundsKpc.zMax;
  mesh.position.set((xMin + xMax) * 0.5, (yMin + yMax) * 0.5, (zMin + zMax) * 0.5);
  mesh.scale.set(
    Math.max(MIN_POSITIVE_METRIC, xMax - xMin),
    Math.max(MIN_POSITIVE_METRIC, yMax - yMin),
    Math.max(MIN_POSITIVE_METRIC, zMax - zMin) * VOLUMETRIC_LOCKED_Z_EXAG,
  );
}

function applyVolumetricColors(mat: THREE.ShaderMaterial, colors: VolumetricTokenColors): void {
  const uniforms = mat.uniforms;
  (uniforms.uGridPrimaryColor.value as THREE.Color).set(colors.gridPrimaryColor);
  (uniforms.uGridSecondaryColor.value as THREE.Color).set(colors.gridSecondaryColor);
  (uniforms.uBearingCoreColor.value as THREE.Color).set(colors.bearingCoreColor);
  (uniforms.uStateFocus.value as THREE.Color).set(colors.stateFocus);
  (uniforms.uCategoryPlanet.value as THREE.Color).set(colors.categoryPlanet);
  (uniforms.uCategoryOrbit.value as THREE.Color).set(colors.categoryOrbit);
}

function applyVolumetricOpacity(mat: THREE.ShaderMaterial, opacity: number): void {
  const safeOpacity = Number.isFinite(opacity) ? Math.min(1, Math.max(0, opacity)) : 1;
  mat.uniforms.uOpacity.value = safeOpacity;
}

export const RelativeVolumetricLayer: React.FC<RelativeVolumetricLayerProps> = React.memo(
  ({ opacity = 1, macroField, localField }) => {
    const frameCtx = useSpatialFrameSafe();
    const invalidate = useThree((s) => s.invalidate);

    const gridPrimaryColor = useThreeTokenStore((s) => s.tokens.gridPrimaryColor);
    const gridSecondaryColor = useThreeTokenStore((s) => s.tokens.gridSecondaryColor);
    const bearingCoreColor = useThreeTokenStore((s) => s.tokens.bearingCoreColor);
    const stateFocus = useThreeTokenStore((s) => s.tokens.stateFocus);
    const categoryPlanet = useThreeTokenStore((s) => s.tokens.categoryPlanet);
    const categoryOrbit = useThreeTokenStore((s) => s.tokens.categoryOrbit);
    const tokens = useMemo<VolumetricTokenColors>(
      () => ({ gridPrimaryColor, gridSecondaryColor, bearingCoreColor, stateFocus, categoryPlanet, categoryOrbit }),
      [gridPrimaryColor, gridSecondaryColor, bearingCoreColor, stateFocus, categoryPlanet, categoryOrbit],
    );

    const [resources, setResources] = useState<VolumetricGpuResources | null>(null);
    const meshRef = useRef<THREE.Mesh>(null);
    const materialRef = useRef<THREE.ShaderMaterial | null>(null);
    const placeholderMacroRef = useRef<THREE.Data3DTexture | null>(null);
    const placeholderLocalRef = useRef<THREE.Data3DTexture | null>(null);
    const macroFieldRef = useRef<GalaxyFieldPayload | undefined>(undefined);
    const localFieldRef = useRef<GalaxyFieldPayload | undefined>(undefined);
    const macroBoundsRef = useRef<GalaxyFieldBoundsKpc>(DEFAULT_MACRO_BOUNDS_KPC);
    const macroTexRef = useRef<THREE.Data3DTexture | null>(null);
    const localTexRef = useRef<THREE.Data3DTexture | null>(null);
    const invalidateRef = useRef(invalidate);
    const opacityRef = useRef(opacity);
    const tokensRef = useRef<VolumetricTokenColors>(tokens);
    const scratchRgbaRef = useLazyRef(() => new Float32Array(4));
    const baselineCacheRef = useRef<BaselineDensityCache>({
      macroField: undefined, localField: undefined, x: 0, y: 0, z: 0, value: 0, hasValue: false,
    });
    const lastBoundsRef = useRef<VolumetricBoundsCache>({
      constrained: false, bounds: null,
      x: Number.NaN, y: Number.NaN, z: Number.NaN, aperture: Number.NaN,
    });

    useIsomorphicLayoutEffect(() => {
      invalidateRef.current = invalidate;
      opacityRef.current = opacity;
      tokensRef.current = tokens;
    });

    useIsomorphicLayoutEffect(() => {
      const placeholderMacro = createEmptyData3DTexture();
      const placeholderLocal = createEmptyData3DTexture();
      const geometry = new THREE.BoxGeometry(1, 1, 1);
      const material = createRelativeVolumetricMaterial(placeholderMacro, placeholderLocal);

      applyVolumetricColors(material, tokensRef.current);
      applyVolumetricOpacity(material, opacityRef.current);
      applyVolumetricStepBudget(material);
      materialRef.current = material;
      placeholderMacroRef.current = placeholderMacro;
      placeholderLocalRef.current = placeholderLocal;
      macroBoundsRef.current = DEFAULT_MACRO_BOUNDS_KPC;
      setResources({ placeholderMacro, placeholderLocal, geometry, material });

      return () => {
        materialRef.current = null;
        placeholderMacroRef.current = null;
        placeholderLocalRef.current = null;
        macroFieldRef.current = undefined;
        localFieldRef.current = undefined;
        macroBoundsRef.current = DEFAULT_MACRO_BOUNDS_KPC;
        macroTexRef.current?.dispose(); macroTexRef.current = null;
        localTexRef.current?.dispose(); localTexRef.current = null;
        placeholderMacro.dispose(); placeholderLocal.dispose();
        geometry.dispose(); material.dispose();
      };
    }, []);

    useIsomorphicLayoutEffect(() => {
      const mat = materialRef.current;
      const placeholderMacro = placeholderMacroRef.current;
      if (!mat || !placeholderMacro) return;
      const prevTex = macroTexRef.current;
      if (!macroField) {
        macroFieldRef.current = undefined;
        macroBoundsRef.current = DEFAULT_MACRO_BOUNDS_KPC;
        macroTexRef.current = null;
        mat.uniforms.uMacroField.value = placeholderMacro;
        mat.uniforms.uHasMacroField.value = 0;
        if (meshRef.current) applyVolumetricBounds(meshRef.current, macroBoundsRef.current);
        prevTex?.dispose();
        invalidateRef.current();
        return;
      }
      macroFieldRef.current = macroField;
      macroBoundsRef.current = macroField.boundsKpc;
      const nextTex = createGalaxyData3DTexture(macroField, !isRegisteredGpuConstrained());
      macroTexRef.current = nextTex;
      mat.uniforms.uMacroField.value = nextTex;
      mat.uniforms.uHasMacroField.value = 1;
      const { xMin, xMax, yMin, yMax, zMin, zMax } = macroField.boundsKpc;
      (mat.uniforms.uMacroMin.value as THREE.Vector3).set(xMin, yMin, zMin);
      (mat.uniforms.uMacroMax.value as THREE.Vector3).set(xMax, yMax, zMax);
      if (meshRef.current) applyVolumetricBounds(meshRef.current, macroField.boundsKpc);
      prevTex?.dispose();
      invalidateRef.current();
    }, [resources, macroField]);

    useIsomorphicLayoutEffect(() => {
      const mat = materialRef.current;
      const placeholderLocal = placeholderLocalRef.current;
      if (!mat || !placeholderLocal) return;
      const prevTex = localTexRef.current;
      if (!localField) {
        localFieldRef.current = undefined;
        localTexRef.current = null;
        mat.uniforms.uLocalField.value = placeholderLocal;
        mat.uniforms.uHasLocalField.value = 0;
        prevTex?.dispose();
        invalidateRef.current();
        return;
      }
      localFieldRef.current = localField;
      const nextTex = createGalaxyData3DTexture(localField, !isRegisteredGpuConstrained());
      localTexRef.current = nextTex;
      mat.uniforms.uLocalField.value = nextTex;
      mat.uniforms.uHasLocalField.value = 1;
      const { xMin, xMax, yMin, yMax, zMin, zMax } = localField.boundsKpc;
      (mat.uniforms.uLocalMin.value as THREE.Vector3).set(xMin, yMin, zMin);
      (mat.uniforms.uLocalMax.value as THREE.Vector3).set(xMax, yMax, zMax);
      prevTex?.dispose();
      invalidateRef.current();
    }, [resources, localField]);

    useIsomorphicLayoutEffect(() => {
      if (meshRef.current) applyVolumetricBounds(meshRef.current, macroBoundsRef.current);
    }, [resources]);

    useEffect(() => {
      const mat = materialRef.current;
      if (!mat) return;
      applyVolumetricColors(mat, tokens);
      invalidateRef.current();
    }, [resources, tokens]);

    useEffect(() => {
      const mat = materialRef.current;
      if (!mat) return;
      applyVolumetricOpacity(mat, opacity);
      invalidateRef.current();
    }, [resources, opacity]);

    useEffect(() => {
      const mat = materialRef.current;
      if (!mat) return;
      const syncStepBudget = () => {
        applyVolumetricStepBudget(mat);
        const linear = !isRegisteredGpuConstrained();
        syncTextureFilter(macroTexRef.current, linear);
        syncTextureFilter(localTexRef.current, linear);
        invalidateRef.current();
      };
      syncStepBudget();
      return subscribeDeviceTier(syncStepBudget);
    }, [resources]);

    useFrame(({ gl }) => {
      const mat = materialRef.current;
      if (!mat) return;
      const uniforms = mat.uniforms;
      const pixelRatio = typeof gl.getPixelRatio === 'function' ? gl.getPixelRatio() : 1;
      uniforms.uPixelRatio.value = Math.max(1, Number.isFinite(pixelRatio) ? pixelRatio : 1);
      const frameState = frameCtx?.frameRef.current;
      const focusVec = uniforms.uFocusTarget.value as THREE.Vector3;
      if (frameState) {
        focusVec.copy(frameState.focusPoint);
        uniforms.uApertureRadius.value = Math.max(
          MIN_POSITIVE_METRIC,
          Number.isFinite(frameState.apertureRadius) ? frameState.apertureRadius : VOLUMETRIC_DEFAULT_APERTURE_RADIUS_KPC,
        );
        uniforms.uCamDist.value = Math.max(
          MIN_POSITIVE_METRIC,
          Number.isFinite(frameState.cameraDistance) ? frameState.cameraDistance : VOLUMETRIC_DEFAULT_CAM_DIST_KPC,
        );
        uniforms.uInstrumentFade.value = Number.isFinite(frameState.instrumentFade)
          ? Math.min(1, Math.max(0, frameState.instrumentFade))
          : 1;
      }
      const curMacro = macroFieldRef.current;
      const curLocal = localFieldRef.current;
      const cache = baselineCacheRef.current;
      const dx = focusVec.x - cache.x, dy = focusVec.y - cache.y, dz = focusVec.z - cache.z;
      if (!cache.hasValue || cache.macroField !== curMacro || cache.localField !== curLocal || dx * dx + dy * dy + dz * dz > BASELINE_MOVE_EPSILON_SQ) {
        cache.macroField = curMacro; cache.localField = curLocal;
        cache.x = focusVec.x; cache.y = focusVec.y; cache.z = focusVec.z;
        cache.value = computeFocalBaselineDensity(curMacro, curLocal, focusVec.x, focusVec.y, focusVec.z, scratchRgbaRef.current);
        cache.hasValue = true;
      }
      const isConstrained = isRegisteredGpuConstrained();
      const lb = lastBoundsRef.current;
      const curAperture = Number(uniforms.uApertureRadius.value);
      if (meshRef.current && (isConstrained || lb.constrained)) {
        if (
          lb.constrained !== isConstrained || lb.bounds !== macroBoundsRef.current ||
          (isConstrained && (lb.x !== focusVec.x || lb.y !== focusVec.y || lb.z !== focusVec.z || lb.aperture !== curAperture))
        ) {
          applyVolumetricBounds(meshRef.current, macroBoundsRef.current, focusVec, curAperture);
          lb.constrained = isConstrained; lb.bounds = macroBoundsRef.current;
          lb.x = focusVec.x; lb.y = focusVec.y; lb.z = focusVec.z; lb.aperture = curAperture;
        }
      }
      uniforms.uBaselineDensity.value = cache.value;
    });

    if (!resources) return null;

    return (
      <mesh
        ref={meshRef}
        name="galaxy-relative-volumetric-layer"
        geometry={resources.geometry}
        material={resources.material}
        renderOrder={RENDER_ORDER_BACKDROP}
        frustumCulled={false}
        raycast={NOOP_RAYCAST}
      />
    );
  },
);
