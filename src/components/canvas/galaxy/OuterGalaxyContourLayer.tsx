import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { useFrame, useThree } from '@react-three/fiber';
import {
  GALACTIC_CONTOUR_QUAD_EXTENT_PC,
  PC_PER_KPC,
} from '../../../config/galacticConstants';
import { useIsomorphicLayoutEffect } from '../../../hooks/useIsomorphicLayoutEffect';
import { useThreeTokenStore } from '../../../stores/useThreeTokenStore';
import {
  extractMidplaneSlice,
  type GalaxyFieldPayload,
  type GalaxyMidplaneSlice,
} from '../../../utils/galaxyFieldCodec';
import { isRegisteredGpuConstrained, subscribeDeviceTier } from '../../../services/deviceTierService';
import { NOOP_RAYCAST } from '../engineConfig';
import { useSpatialFrameSafe } from '../instrument/spatialFrameContext';
import {
  CONTOUR_DEFAULT_APERTURE_RADIUS_KPC,
  CONTOUR_GALACTIC_CENTER_X_KPC,
  CONTOUR_GALACTIC_CENTER_Y_KPC,
  CONTOUR_SLICE_HEIGHT,
  CONTOUR_SLICE_WIDTH,
  DEFAULT_CONTOUR_BOUNDS_XY,
  createEmptyDataTexture,
  createMidplaneDataTexture,
  createOuterGalaxyContourMaterial,
} from '../materials/outerGalaxyContourShaders';

export interface OuterGalaxyContourLayerProps {
  readonly opacity?: number;
  readonly macroField?: GalaxyFieldPayload;
  readonly midplaneSlice?: GalaxyMidplaneSlice;
}

interface ContourGpuResources {
  readonly placeholderTex: THREE.DataTexture;
  readonly geometry: THREE.PlaneGeometry;
  readonly material: THREE.ShaderMaterial;
}

interface ContourBoundsXy {
  readonly xMin: number;
  readonly xMax: number;
  readonly yMin: number;
  readonly yMax: number;
}

interface ContourTokenColors {
  readonly gridPrimaryColor: string;
  readonly gridSecondaryColor: string;
  readonly bearingCoreColor: string;
  readonly categoryOrbit: string;
}

const MIN_POSITIVE_BOUND = 1e-4;
const RENDER_ORDER_CONTOURS = -5;
const CONSTRAINED_CONTOUR_DISC_MARGIN_KPC = GALACTIC_CONTOUR_QUAD_EXTENT_PC / PC_PER_KPC;

function applyContourBounds(mesh: THREE.Mesh, bounds: ContourBoundsXy): void {
  const constrained = isRegisteredGpuConstrained();
  const xMin = constrained ? Math.max(bounds.xMin, CONTOUR_GALACTIC_CENTER_X_KPC - CONSTRAINED_CONTOUR_DISC_MARGIN_KPC) : bounds.xMin;
  const xMax = constrained ? Math.min(bounds.xMax, CONTOUR_GALACTIC_CENTER_X_KPC + CONSTRAINED_CONTOUR_DISC_MARGIN_KPC) : bounds.xMax;
  const yMin = constrained ? Math.max(bounds.yMin, CONTOUR_GALACTIC_CENTER_Y_KPC - CONSTRAINED_CONTOUR_DISC_MARGIN_KPC) : bounds.yMin;
  const yMax = constrained ? Math.min(bounds.yMax, CONTOUR_GALACTIC_CENTER_Y_KPC + CONSTRAINED_CONTOUR_DISC_MARGIN_KPC) : bounds.yMax;
  mesh.position.set((xMin + xMax) * 0.5, (yMin + yMax) * 0.5, 0);
  mesh.scale.set(
    Math.max(MIN_POSITIVE_BOUND, xMax - xMin),
    Math.max(MIN_POSITIVE_BOUND, yMax - yMin),
    1,
  );
}

function applyContourColors(mat: THREE.ShaderMaterial, colors: ContourTokenColors): void {
  const uniforms = mat.uniforms;
  (uniforms.uGridPrimaryColor.value as THREE.Color).set(colors.gridPrimaryColor);
  (uniforms.uGridSecondaryColor.value as THREE.Color).set(colors.gridSecondaryColor);
  (uniforms.uBearingCoreColor.value as THREE.Color).set(colors.bearingCoreColor);
  (uniforms.uCategoryOrbit.value as THREE.Color).set(colors.categoryOrbit);
}

function applyContourOpacity(mat: THREE.ShaderMaterial, opacity: number): void {
  const safeOpacity = Number.isFinite(opacity) ? Math.min(1, Math.max(0, opacity)) : 1;
  mat.uniforms.uOpacity.value = safeOpacity;
}

function syncContourTextureFilter(tex: THREE.DataTexture | null, linear: boolean): void {
  if (!tex) return;
  const nextFilter = linear ? THREE.LinearFilter : THREE.NearestFilter;
  if (tex.minFilter !== nextFilter || tex.magFilter !== nextFilter) {
    tex.minFilter = nextFilter;
    tex.magFilter = nextFilter;
    tex.needsUpdate = true;
  }
}

function syncConstrainedDefine(mat: THREE.ShaderMaterial): boolean {
  const constrained = isRegisteredGpuConstrained();
  const hasDefine = Boolean(mat.defines?.CONSTRAINED_CONTOUR_GPU);
  if (constrained === hasDefine) return false;
  const nextDefines = { ...mat.defines };
  if (constrained) nextDefines.CONSTRAINED_CONTOUR_GPU = 1;
  else delete nextDefines.CONSTRAINED_CONTOUR_GPU;
  mat.defines = nextDefines;
  mat.needsUpdate = true;
  return true;
}

export const OuterGalaxyContourLayer: React.FC<OuterGalaxyContourLayerProps> = React.memo(
  ({ opacity = 1, macroField, midplaneSlice }) => {
    const frameCtx = useSpatialFrameSafe();
    const invalidate = useThree((s) => s.invalidate);

    const gridPrimaryColor = useThreeTokenStore((s) => s.tokens.gridPrimaryColor);
    const gridSecondaryColor = useThreeTokenStore((s) => s.tokens.gridSecondaryColor);
    const bearingCoreColor = useThreeTokenStore((s) => s.tokens.bearingCoreColor);
    const categoryOrbit = useThreeTokenStore((s) => s.tokens.categoryOrbit);

    const [resources, setResources] = useState<ContourGpuResources | null>(null);
    const meshRef = useRef<THREE.Mesh>(null);
    const materialRef = useRef<THREE.ShaderMaterial | null>(null);
    const placeholderTexRef = useRef<THREE.DataTexture | null>(null);
    const sliceTexRef = useRef<THREE.DataTexture | null>(null);
    const contourBoundsRef = useRef<ContourBoundsXy>(DEFAULT_CONTOUR_BOUNDS_XY);
    const invalidateRef = useRef(invalidate);
    const opacityRef = useRef(opacity);
    const tokensRef = useRef<ContourTokenColors>({
      gridPrimaryColor,
      gridSecondaryColor,
      bearingCoreColor,
      categoryOrbit,
    });

    useIsomorphicLayoutEffect(() => {
      invalidateRef.current = invalidate;
      opacityRef.current = opacity;
      tokensRef.current = {
        gridPrimaryColor,
        gridSecondaryColor,
        bearingCoreColor,
        categoryOrbit,
      };
    });

    useIsomorphicLayoutEffect(() => {
      const placeholderTex = createEmptyDataTexture();
      const geometry = new THREE.PlaneGeometry(1, 1);
      const material = createOuterGalaxyContourMaterial(placeholderTex);

      applyContourColors(material, tokensRef.current);
      applyContourOpacity(material, opacityRef.current);
      syncConstrainedDefine(material);
      materialRef.current = material;
      placeholderTexRef.current = placeholderTex;
      contourBoundsRef.current = DEFAULT_CONTOUR_BOUNDS_XY;
      setResources({ placeholderTex, geometry, material });

      return () => {
        materialRef.current = null;
        placeholderTexRef.current = null;
        contourBoundsRef.current = DEFAULT_CONTOUR_BOUNDS_XY;
        sliceTexRef.current?.dispose();
        sliceTexRef.current = null;
        placeholderTex.dispose();
        geometry.dispose();
        material.dispose();
      };
    }, []);

    useIsomorphicLayoutEffect(() => {
      const mat = materialRef.current;
      const placeholderTex = placeholderTexRef.current;
      if (!mat || !placeholderTex) return;
      const uniforms = mat.uniforms;
      const prevTex = sliceTexRef.current;

      const resolvedSlice =
        midplaneSlice ??
        (macroField ? extractMidplaneSlice(macroField, CONTOUR_SLICE_WIDTH, CONTOUR_SLICE_HEIGHT) : undefined);

      if (!resolvedSlice) {
        sliceTexRef.current = null;
        contourBoundsRef.current = DEFAULT_CONTOUR_BOUNDS_XY;
        uniforms.uMidplaneTex.value = placeholderTex;
        uniforms.uHasSlice.value = 0;
        if (meshRef.current) {
          applyContourBounds(meshRef.current, contourBoundsRef.current);
        }
        prevTex?.dispose();
        invalidateRef.current();
        return;
      }

      const nextTex = createMidplaneDataTexture(resolvedSlice, !isRegisteredGpuConstrained());
      sliceTexRef.current = nextTex;
      uniforms.uMidplaneTex.value = nextTex;
      uniforms.uHasSlice.value = 1;

      const bounds = macroField?.boundsKpc ?? DEFAULT_CONTOUR_BOUNDS_XY;
      contourBoundsRef.current = {
        xMin: bounds.xMin,
        xMax: bounds.xMax,
        yMin: bounds.yMin,
        yMax: bounds.yMax,
      };
      (uniforms.uBoundsMin.value as THREE.Vector2).set(bounds.xMin, bounds.yMin);
      (uniforms.uBoundsMax.value as THREE.Vector2).set(bounds.xMax, bounds.yMax);

      if (meshRef.current) {
        applyContourBounds(meshRef.current, contourBoundsRef.current);
      }

      prevTex?.dispose();
      invalidateRef.current();
    }, [resources, macroField, midplaneSlice]);

    useIsomorphicLayoutEffect(() => {
      if (meshRef.current) {
        applyContourBounds(meshRef.current, contourBoundsRef.current);
      }
    }, [resources]);

    useEffect(() => {
      const mat = materialRef.current;
      if (!mat) return;
      applyContourColors(mat, { gridPrimaryColor, gridSecondaryColor, bearingCoreColor, categoryOrbit });
      invalidateRef.current();
    }, [resources, gridPrimaryColor, gridSecondaryColor, bearingCoreColor, categoryOrbit]);

    useEffect(() => {
      const mat = materialRef.current;
      if (!mat) return;
      applyContourOpacity(mat, opacity);
      invalidateRef.current();
    }, [resources, opacity]);

    useEffect(() => {
      const mat = materialRef.current;
      if (!mat) return;
      const syncDefine = () => {
        const defineChanged = syncConstrainedDefine(mat);
        syncContourTextureFilter(sliceTexRef.current, !isRegisteredGpuConstrained());
        if (defineChanged) {
          if (meshRef.current) {
            applyContourBounds(meshRef.current, contourBoundsRef.current);
          }
          invalidateRef.current();
        }
      };
      syncDefine();
      return subscribeDeviceTier(syncDefine);
    }, [resources]);

    useFrame(({ gl }) => {
      const mat = materialRef.current;
      if (!mat) return;
      const uniforms = mat.uniforms;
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

    if (!resources) return null;

    return (
      <mesh
        ref={meshRef}
        name="galaxy-outer-contour-layer"
        geometry={resources.geometry}
        material={resources.material}
        renderOrder={RENDER_ORDER_CONTOURS}
        frustumCulled={false}
        raycast={NOOP_RAYCAST}
      />
    );
  },
);
