import React, { useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { useFrame, useThree } from '@react-three/fiber';
import { useLazyRef } from '../../../hooks/useLazyRef';
import { useThreeTokenStore } from '../../../stores/useThreeTokenStore';
import {
  fetchLocalGalaxyField,
  fetchMacroGalaxyField,
  getCachedLocalGalaxyField,
  getCachedMacroGalaxyField,
} from '../../../data/galaxyRepository';
import type { GalaxyFieldPayload } from '../../../utils/galaxyFieldCodec';
import { NOOP_RAYCAST } from '../engineConfig';
import { useSpatialFrameSafe } from '../instrument/spatialFrameContext';
import {
  DEFAULT_MACRO_BOUNDS_KPC,
  VOLUMETRIC_DEFAULT_APERTURE_RADIUS_KPC,
  VOLUMETRIC_DEFAULT_CAM_DIST_KPC,
  VOLUMETRIC_LOCKED_Z_EXAG,
  computeFocalBaselineDensity,
  createEmptyData3DTexture,
  createGalaxyData3DTexture,
  createRelativeVolumetricMaterial,
} from '../materials/relativeVolumetricShaders';

export interface RelativeVolumetricLayerProps {
  readonly opacity?: number;
}

const MIN_POSITIVE_METRIC = 1e-4;
const RENDER_ORDER_BACKDROP = -10;

export const RelativeVolumetricLayer: React.FC<RelativeVolumetricLayerProps> = React.memo(
  ({ opacity = 1 }) => {
    const frameCtx = useSpatialFrameSafe();
    const invalidate = useThree((s) => s.invalidate);

    const gridPrimaryColor = useThreeTokenStore((s) => s.tokens.gridPrimaryColor);
    const gridSecondaryColor = useThreeTokenStore((s) => s.tokens.gridSecondaryColor);
    const bearingCoreColor = useThreeTokenStore((s) => s.tokens.bearingCoreColor);
    const stateFocus = useThreeTokenStore((s) => s.tokens.stateFocus);
    const categoryPlanet = useThreeTokenStore((s) => s.tokens.categoryPlanet);
    const categoryOrbit = useThreeTokenStore((s) => s.tokens.categoryOrbit);

    const resources = useMemo(() => {
      const placeholderMacro = createEmptyData3DTexture();
      const placeholderLocal = createEmptyData3DTexture();
      const geometry = new THREE.BoxGeometry(1, 1, 1);
      const material = createRelativeVolumetricMaterial(placeholderMacro, placeholderLocal);
      return { placeholderMacro, placeholderLocal, geometry, material };
    }, []);

    const meshRef = useRef<THREE.Mesh>(null);
    const materialRef = useRef<THREE.ShaderMaterial>(resources.material);
    const macroFieldRef = useRef<GalaxyFieldPayload | undefined>(undefined);
    const localFieldRef = useRef<GalaxyFieldPayload | undefined>(undefined);
    const macroTexRef = useRef<THREE.Data3DTexture | null>(null);
    const localTexRef = useRef<THREE.Data3DTexture | null>(null);
    const scratchRgbaRef = useLazyRef(() => new Float32Array(4));

    useLayoutEffect(() => {
      materialRef.current = resources.material;
    }, [resources]);

    useEffect(() => {
      const uniforms = materialRef.current.uniforms;
      (uniforms.uGridPrimaryColor.value as THREE.Color).set(gridPrimaryColor);
      (uniforms.uGridSecondaryColor.value as THREE.Color).set(gridSecondaryColor);
      (uniforms.uBearingCoreColor.value as THREE.Color).set(bearingCoreColor);
      (uniforms.uStateFocus.value as THREE.Color).set(stateFocus);
      (uniforms.uCategoryPlanet.value as THREE.Color).set(categoryPlanet);
      (uniforms.uCategoryOrbit.value as THREE.Color).set(categoryOrbit);
      invalidate();
    }, [
      gridPrimaryColor,
      gridSecondaryColor,
      bearingCoreColor,
      stateFocus,
      categoryPlanet,
      categoryOrbit,
      invalidate,
    ]);

    useEffect(() => {
      const safeOpacity = Number.isFinite(opacity) ? Math.min(1, Math.max(0, opacity)) : 1;
      materialRef.current.uniforms.uOpacity.value = safeOpacity;
      invalidate();
    }, [opacity, invalidate]);

    useLayoutEffect(() => {
      let active = true;
      const controller = new AbortController();
      const mat = materialRef.current;

      const applyMacroField = (field: GalaxyFieldPayload) => {
        if (!active) return;
        macroFieldRef.current = field;
        const nextTex = createGalaxyData3DTexture(field);
        const prevTex = macroTexRef.current;
        macroTexRef.current = nextTex;
        mat.uniforms.uMacroField.value = nextTex;
        mat.uniforms.uHasMacroField.value = 1;
        const { xMin, xMax, yMin, yMax, zMin, zMax } = field.boundsKpc;
        (mat.uniforms.uMacroMin.value as THREE.Vector3).set(xMin, yMin, zMin);
        (mat.uniforms.uMacroMax.value as THREE.Vector3).set(xMax, yMax, zMax);
        if (meshRef.current) {
          meshRef.current.position.set(
            (xMin + xMax) * 0.5,
            (yMin + yMax) * 0.5,
            (zMin + zMax) * 0.5,
          );
          meshRef.current.scale.set(
            Math.max(MIN_POSITIVE_METRIC, xMax - xMin),
            Math.max(MIN_POSITIVE_METRIC, yMax - yMin),
            Math.max(MIN_POSITIVE_METRIC, zMax - zMin) * VOLUMETRIC_LOCKED_Z_EXAG,
          );
        }
        prevTex?.dispose();
        invalidate();
      };

      const applyLocalField = (field: GalaxyFieldPayload) => {
        if (!active) return;
        localFieldRef.current = field;
        const nextTex = createGalaxyData3DTexture(field);
        const prevTex = localTexRef.current;
        localTexRef.current = nextTex;
        mat.uniforms.uLocalField.value = nextTex;
        mat.uniforms.uHasLocalField.value = 1;
        const { xMin, xMax, yMin, yMax, zMin, zMax } = field.boundsKpc;
        (mat.uniforms.uLocalMin.value as THREE.Vector3).set(xMin, yMin, zMin);
        (mat.uniforms.uLocalMax.value as THREE.Vector3).set(xMax, yMax, zMax);
        prevTex?.dispose();
        invalidate();
      };

      const cachedMacro = getCachedMacroGalaxyField();
      if (cachedMacro) {
        applyMacroField(cachedMacro);
      } else {
        void fetchMacroGalaxyField(undefined, controller.signal).then(applyMacroField, () => {
          // Aborted or failed loads leave uHasMacroField = 0 until retried.
        });
      }

      const cachedLocal = getCachedLocalGalaxyField();
      if (cachedLocal) {
        applyLocalField(cachedLocal);
      } else {
        void fetchLocalGalaxyField(undefined, controller.signal).then(applyLocalField, () => {
          // Local tomography is optional when macro disc is already active.
        });
      }

      return () => {
        active = false;
        controller.abort();
        macroFieldRef.current = undefined;
        localFieldRef.current = undefined;
        macroTexRef.current?.dispose();
        macroTexRef.current = null;
        localTexRef.current?.dispose();
        localTexRef.current = null;
        resources.placeholderMacro.dispose();
        resources.placeholderLocal.dispose();
        resources.geometry.dispose();
        resources.material.dispose();
      };
    }, [resources, invalidate]);

    useFrame(({ gl }) => {
      const uniforms = materialRef.current.uniforms;
      const pixelRatio = typeof gl.getPixelRatio === 'function' ? gl.getPixelRatio() : 1;
      uniforms.uPixelRatio.value = Math.max(1, Number.isFinite(pixelRatio) ? pixelRatio : 1);

      const frameState = frameCtx?.frameRef.current;
      const focusVec = uniforms.uFocusTarget.value as THREE.Vector3;
      if (frameState) {
        focusVec.copy(frameState.focusPoint);
        uniforms.uApertureRadius.value = Math.max(
          MIN_POSITIVE_METRIC,
          Number.isFinite(frameState.apertureRadius)
            ? frameState.apertureRadius
            : VOLUMETRIC_DEFAULT_APERTURE_RADIUS_KPC,
        );
        uniforms.uCamDist.value = Math.max(
          MIN_POSITIVE_METRIC,
          Number.isFinite(frameState.cameraDistance)
            ? frameState.cameraDistance
            : VOLUMETRIC_DEFAULT_CAM_DIST_KPC,
        );
        uniforms.uInstrumentFade.value = Number.isFinite(frameState.instrumentFade)
          ? Math.min(1, Math.max(0, frameState.instrumentFade))
          : 1;
      }

      uniforms.uBaselineDensity.value = computeFocalBaselineDensity(
        macroFieldRef.current,
        localFieldRef.current,
        focusVec.x,
        focusVec.y,
        focusVec.z,
        scratchRgbaRef.current,
      );
    });

    return (
      <mesh
        ref={meshRef}
        name="galaxy-relative-volumetric-layer"
        geometry={resources.geometry}
        material={resources.material}
        position={[
          (DEFAULT_MACRO_BOUNDS_KPC.xMin + DEFAULT_MACRO_BOUNDS_KPC.xMax) * 0.5,
          (DEFAULT_MACRO_BOUNDS_KPC.yMin + DEFAULT_MACRO_BOUNDS_KPC.yMax) * 0.5,
          (DEFAULT_MACRO_BOUNDS_KPC.zMin + DEFAULT_MACRO_BOUNDS_KPC.zMax) * 0.5,
        ]}
        scale={[
          DEFAULT_MACRO_BOUNDS_KPC.xMax - DEFAULT_MACRO_BOUNDS_KPC.xMin,
          DEFAULT_MACRO_BOUNDS_KPC.yMax - DEFAULT_MACRO_BOUNDS_KPC.yMin,
          DEFAULT_MACRO_BOUNDS_KPC.zMax - DEFAULT_MACRO_BOUNDS_KPC.zMin,
        ]}
        renderOrder={RENDER_ORDER_BACKDROP}
        frustumCulled={false}
        raycast={NOOP_RAYCAST}
      />
    );
  },
);
