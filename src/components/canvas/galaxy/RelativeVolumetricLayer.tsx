import React, { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { useFrame, useThree } from '@react-three/fiber';
import { useIsomorphicLayoutEffect } from '../../../hooks/useIsomorphicLayoutEffect';
import { useLazyRef } from '../../../hooks/useLazyRef';
import { isRegisteredGpuConstrained, subscribeDeviceTier } from '../../../services/deviceTierService';
import { useThreeTokenStore } from '../../../stores/useThreeTokenStore';
import { copyVector3WorldToData, scaleScalarWorldToData } from '../../../utils/frameScale';
import type { GalaxyFieldBounds, GalaxyFieldPayload } from '../../../utils/galaxyFieldCodec';
import { NOOP_RAYCAST } from '../engineConfig';
import { useSpatialFrameSafe } from '../instrument/spatialFrameContext';
import {
  VOLUMETRIC_DEFAULT_APERTURE_RADIUS_PC,
  VOLUMETRIC_DEFAULT_CAM_DIST_PC,
  computeFocalBaselineDensity,
  createEmptyData3DTexture,
  createGalaxyData3DTexture,
  createRelativeVolumetricMaterial,
} from '../materials/relativeVolumetricShaders';
import {
  BASELINE_MOVE_EPSILON_SQ,
  MIN_POSITIVE_METRIC,
  RENDER_ORDER_BACKDROP,
  applyVolumetricBounds,
  applyVolumetricColors,
  applyVolumetricOpacity,
  applyVolumetricStepBudget,
  syncParentInvModelMatrix,
  syncTextureFilter,
  type BaselineDensityCache,
  type VolumetricBoundsCache,
  type VolumetricGpuResources,
  type VolumetricTokenColors,
} from './relativeVolumetricHelpers';

export interface RelativeVolumetricLayerProps {
  readonly opacity?: number;
  readonly macroField?: GalaxyFieldPayload;
  readonly localField?: GalaxyFieldPayload;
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
    const macroBoundsRef = useRef<GalaxyFieldBounds | null>(null);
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
      macroBoundsRef.current = null;
      setResources({ placeholderMacro, placeholderLocal, geometry, material });

      return () => {
        materialRef.current = null;
        placeholderMacroRef.current = null;
        placeholderLocalRef.current = null;
        macroFieldRef.current = undefined;
        localFieldRef.current = undefined;
        macroBoundsRef.current = null;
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
        macroBoundsRef.current = null;
        macroTexRef.current = null;
        mat.uniforms.uMacroField.value = placeholderMacro;
        mat.uniforms.uHasMacroField.value = 0;
        if (meshRef.current) meshRef.current.visible = false;
        prevTex?.dispose();
        invalidateRef.current();
        return;
      }
      macroFieldRef.current = macroField;
      macroBoundsRef.current = macroField.bounds;
      const nextTex = createGalaxyData3DTexture(macroField, !isRegisteredGpuConstrained());
      macroTexRef.current = nextTex;
      mat.uniforms.uMacroField.value = nextTex;
      mat.uniforms.uHasMacroField.value = 1;
      const { xMin, xMax, yMin, yMax, zMin, zMax } = macroField.bounds;
      (mat.uniforms.uMacroMin.value as THREE.Vector3).set(xMin, yMin, zMin);
      (mat.uniforms.uMacroMax.value as THREE.Vector3).set(xMax, yMax, zMax);
      if (meshRef.current) {
        meshRef.current.visible = true;
        applyVolumetricBounds(meshRef.current, macroField.bounds);
      }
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
      const { xMin, xMax, yMin, yMax, zMin, zMax } = localField.bounds;
      (mat.uniforms.uLocalMin.value as THREE.Vector3).set(xMin, yMin, zMin);
      (mat.uniforms.uLocalMax.value as THREE.Vector3).set(xMax, yMax, zMax);
      prevTex?.dispose();
      invalidateRef.current();
    }, [resources, localField]);

    useIsomorphicLayoutEffect(() => {
      const mesh = meshRef.current;
      if (!mesh) return;
      if (macroBoundsRef.current) {
        mesh.visible = true;
        applyVolumetricBounds(mesh, macroBoundsRef.current);
      } else {
        mesh.visible = false;
      }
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
      syncParentInvModelMatrix(meshRef.current, uniforms.uInvModelMatrix as { value: THREE.Matrix4 });
      const pixelRatio = typeof gl.getPixelRatio === 'function' ? gl.getPixelRatio() : 1;
      uniforms.uPixelRatio.value = Math.max(1, Number.isFinite(pixelRatio) ? pixelRatio : 1);
      const frame = frameCtx?.frame;
      const frameState = frameCtx?.frameRef.current;
      const focusVec = uniforms.uFocusTarget.value as THREE.Vector3;
      if (frameState) {
        copyVector3WorldToData(focusVec, frameState.focusPoint, frame);
        uniforms.uApertureRadius.value = Math.max(
          MIN_POSITIVE_METRIC,
          Number.isFinite(frameState.apertureRadius)
            ? scaleScalarWorldToData(frameState.apertureRadius, frame)
            : VOLUMETRIC_DEFAULT_APERTURE_RADIUS_PC,
        );
        uniforms.uCamDist.value = Math.max(
          MIN_POSITIVE_METRIC,
          Number.isFinite(frameState.cameraDistance)
            ? scaleScalarWorldToData(frameState.cameraDistance, frame)
            : VOLUMETRIC_DEFAULT_CAM_DIST_PC,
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
      const activeBounds = macroBoundsRef.current;
      const curAperture = Number(uniforms.uApertureRadius.value);
      if (meshRef.current && activeBounds && (isConstrained || lb.constrained)) {
        if (
          lb.constrained !== isConstrained || lb.bounds !== activeBounds ||
          (isConstrained && (lb.x !== focusVec.x || lb.y !== focusVec.y || lb.z !== focusVec.z || lb.aperture !== curAperture))
        ) {
          applyVolumetricBounds(meshRef.current, activeBounds, focusVec, curAperture);
          lb.constrained = isConstrained; lb.bounds = activeBounds;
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
        visible={Boolean(macroField)}
        geometry={resources.geometry}
        material={resources.material}
        renderOrder={RENDER_ORDER_BACKDROP}
        frustumCulled={false}
        raycast={NOOP_RAYCAST}
      />
    );
  },
);
