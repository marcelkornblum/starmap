import React, { useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { useFrame, useThree } from '@react-three/fiber';
import { useThreeTokenStore } from '../../../stores/useThreeTokenStore';
import {
  fetchMacroGalaxyField,
  getCachedMacroGalaxyField,
  getMacroGalaxyMidplaneSlice,
} from '../../../data/galaxyRepository';
import {
  extractMidplaneSlice,
  type GalaxyFieldPayload,
} from '../../../utils/galaxyFieldCodec';
import { NOOP_RAYCAST } from '../engineConfig';
import { useSpatialFrameSafe } from '../instrument/spatialFrameContext';
import {
  CONTOUR_DEFAULT_APERTURE_RADIUS_KPC,
  CONTOUR_SLICE_HEIGHT,
  CONTOUR_SLICE_WIDTH,
  DEFAULT_CONTOUR_BOUNDS_XY,
  createEmptyDataTexture,
  createMidplaneDataTexture,
  createOuterGalaxyContourMaterial,
} from '../materials/outerGalaxyContourShaders';

export interface OuterGalaxyContourLayerProps {
  readonly opacity?: number;
}

const MIN_POSITIVE_BOUND = 1e-4;
const RENDER_ORDER_CONTOURS = -5;

export const OuterGalaxyContourLayer: React.FC<OuterGalaxyContourLayerProps> = React.memo(
  ({ opacity = 1 }) => {
    const frameCtx = useSpatialFrameSafe();
    const invalidate = useThree((s) => s.invalidate);

    const gridPrimaryColor = useThreeTokenStore((s) => s.tokens.gridPrimaryColor);
    const gridSecondaryColor = useThreeTokenStore((s) => s.tokens.gridSecondaryColor);
    const categoryOrbit = useThreeTokenStore((s) => s.tokens.categoryOrbit);

    const resources = useMemo(() => {
      const placeholderTex = createEmptyDataTexture();
      const geometry = new THREE.PlaneGeometry(1, 1);
      const material = createOuterGalaxyContourMaterial(placeholderTex);
      return { placeholderTex, geometry, material };
    }, []);

    const meshRef = useRef<THREE.Mesh>(null);
    const materialRef = useRef<THREE.ShaderMaterial>(resources.material);
    const sliceTexRef = useRef<THREE.DataTexture | null>(null);

    useLayoutEffect(() => {
      materialRef.current = resources.material;
    }, [resources]);

    useEffect(() => {
      const uniforms = materialRef.current.uniforms;
      (uniforms.uGridPrimaryColor.value as THREE.Color).set(gridPrimaryColor);
      (uniforms.uGridSecondaryColor.value as THREE.Color).set(gridSecondaryColor);
      (uniforms.uCategoryOrbit.value as THREE.Color).set(categoryOrbit);
      invalidate();
    }, [gridPrimaryColor, gridSecondaryColor, categoryOrbit, invalidate]);

    useEffect(() => {
      const safeOpacity = Number.isFinite(opacity) ? Math.min(1, Math.max(0, opacity)) : 1;
      materialRef.current.uniforms.uOpacity.value = safeOpacity;
      invalidate();
    }, [opacity, invalidate]);

    useLayoutEffect(() => {
      let active = true;
      const controller = new AbortController();
      const mat = materialRef.current;

      const applyMacroSlice = (field: GalaxyFieldPayload) => {
        if (!active) return;
        const slice =
          getMacroGalaxyMidplaneSlice(CONTOUR_SLICE_WIDTH, CONTOUR_SLICE_HEIGHT) ??
          extractMidplaneSlice(field, CONTOUR_SLICE_WIDTH, CONTOUR_SLICE_HEIGHT);

        const nextTex = createMidplaneDataTexture(slice);
        const prevTex = sliceTexRef.current;
        sliceTexRef.current = nextTex;

        const uniforms = mat.uniforms;
        uniforms.uMidplaneTex.value = nextTex;
        uniforms.uHasSlice.value = 1;

        const { xMin, xMax, yMin, yMax } = field.boundsKpc;
        (uniforms.uBoundsMin.value as THREE.Vector2).set(xMin, yMin);
        (uniforms.uBoundsMax.value as THREE.Vector2).set(xMax, yMax);

        if (meshRef.current) {
          meshRef.current.position.set((xMin + xMax) * 0.5, (yMin + yMax) * 0.5, 0);
          meshRef.current.scale.set(
            Math.max(MIN_POSITIVE_BOUND, xMax - xMin),
            Math.max(MIN_POSITIVE_BOUND, yMax - yMin),
            1,
          );
        }

        prevTex?.dispose();
        invalidate();
      };

      const cachedMacro = getCachedMacroGalaxyField();
      if (cachedMacro) {
        applyMacroSlice(cachedMacro);
      } else {
        void fetchMacroGalaxyField(undefined, controller.signal).then(applyMacroSlice, () => {
          // Aborted or failed loads keep uHasSlice = 0 until retried.
        });
      }

      return () => {
        active = false;
        controller.abort();
        sliceTexRef.current?.dispose();
        sliceTexRef.current = null;
        resources.placeholderTex.dispose();
        resources.geometry.dispose();
        resources.material.dispose();
      };
    }, [resources, invalidate]);

    useFrame(({ gl }) => {
      const uniforms = materialRef.current.uniforms;
      const pixelRatio = typeof gl.getPixelRatio === 'function' ? gl.getPixelRatio() : 1;
      uniforms.uPixelRatio.value = Math.max(1, Number.isFinite(pixelRatio) ? pixelRatio : 1);

      const frameState = frameCtx?.frameRef.current;
      if (frameState) {
        (uniforms.uFocusTarget.value as THREE.Vector3).copy(frameState.focusPoint);
        uniforms.uApertureRadius.value = Math.max(
          MIN_POSITIVE_BOUND,
          Number.isFinite(frameState.apertureRadius)
            ? frameState.apertureRadius
            : CONTOUR_DEFAULT_APERTURE_RADIUS_KPC,
        );
        uniforms.uInstrumentFade.value = Number.isFinite(frameState.instrumentFade)
          ? Math.min(1, Math.max(0, frameState.instrumentFade))
          : 1;
      }
    });

    return (
      <mesh
        ref={meshRef}
        name="galaxy-outer-contour-layer"
        geometry={resources.geometry}
        material={resources.material}
        position={[
          (DEFAULT_CONTOUR_BOUNDS_XY.xMin + DEFAULT_CONTOUR_BOUNDS_XY.xMax) * 0.5,
          (DEFAULT_CONTOUR_BOUNDS_XY.yMin + DEFAULT_CONTOUR_BOUNDS_XY.yMax) * 0.5,
          0,
        ]}
        scale={[
          DEFAULT_CONTOUR_BOUNDS_XY.xMax - DEFAULT_CONTOUR_BOUNDS_XY.xMin,
          DEFAULT_CONTOUR_BOUNDS_XY.yMax - DEFAULT_CONTOUR_BOUNDS_XY.yMin,
          1,
        ]}
        renderOrder={RENDER_ORDER_CONTOURS}
        frustumCulled={false}
        raycast={NOOP_RAYCAST}
      />
    );
  },
);
