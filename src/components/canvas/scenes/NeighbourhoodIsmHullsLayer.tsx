import type React from 'react';
import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { useFrame, useThree } from '@react-three/fiber';
import { useIsmStructuresOverlay } from '../../../hooks/useIsmStructuresOverlay';
import { useIsomorphicLayoutEffect } from '../../../hooks/useIsomorphicLayoutEffect';
import { useThreeTokenStore } from '../../../stores/useThreeTokenStore';
import type { IsmHullKind, IsmStructureRecord } from '../../../types/ismOverlay';
import { NOOP_RAYCAST } from '../engineConfig';
import { useSpatialFrame } from '../instrument/spatialFrameContext';
import {
  buildMergedHullGeometry,
  updateHullFrameUniforms,
  type CartographicHullInstance,
} from '../materials/cartographicHullGeometry';
import { createCartographicHullMaterial } from '../materials/cartographicHullMaterial';

export interface NeighbourhoodIsmHullsLayerProps {
  readonly structures?: readonly IsmStructureRecord[];
  readonly opacityScale?: number;
  readonly closeOpacityScale?: number;
  readonly apertureScoped?: boolean;
}

const NEIGHBOURHOOD_NEAR_FADE_RANGE_PC: readonly [number, number] = [2.0, 12.0];
const NEIGHBOURHOOD_ZOOM_FADE_RANGE_PC: readonly [number, number] = [15.0, 500.0];
const EMPTY_STRUCTURES: readonly IsmStructureRecord[] = [];

const DEFAULT_NEIGHBOURHOOD_OPACITY_SCALE = 0.16;
const DEFAULT_NEIGHBOURHOOD_CLOSE_OPACITY_SCALE = 0.24;
const NEIGHBOURHOOD_OUTSIDE_GHOST_OPACITY = 0.06;
const DEFAULT_NEIGHBOURHOOD_BUBBLE_OPACITY_SCALE = 0.22;
const DEFAULT_NEIGHBOURHOOD_BUBBLE_CLOSE_OPACITY_SCALE = 0.30;
const NEIGHBOURHOOD_BUBBLE_OUTSIDE_GHOST_OPACITY = 0.10;
const NEIGHBOURHOOD_RELIEF_SCALE = 0.005;

function collectHullInstancesByKind(
  structures: readonly IsmStructureRecord[],
  kind: IsmHullKind,
): readonly CartographicHullInstance[] {
  const result: CartographicHullInstance[] = [];
  for (const structure of structures) {
    if (structure.kind !== kind) continue;
    result.push({
      position: structure.positionPc,
      semiAxes: structure.semiAxesPc,
      yawDeg: structure.yawDeg,
    });
  }
  return result;
}

/**
 * Renders merged analytical ellipsoid hulls for neighbourhood-scale interstellar clouds
 * and cavity bubbles in parsecs using Track 03's cartographic hatching shader.
 */
export const NeighbourhoodIsmHullsLayer: React.FC<NeighbourhoodIsmHullsLayerProps> = ({
  structures,
  opacityScale,
  closeOpacityScale,
  apertureScoped = true,
}) => {
  const cloudOpacityScale = opacityScale ?? DEFAULT_NEIGHBOURHOOD_OPACITY_SCALE;
  const cloudCloseOpacityScale = closeOpacityScale ?? DEFAULT_NEIGHBOURHOOD_CLOSE_OPACITY_SCALE;
  const bubbleOpacityScale = opacityScale ?? DEFAULT_NEIGHBOURHOOD_BUBBLE_OPACITY_SCALE;
  const bubbleCloseOpacityScale = closeOpacityScale ?? DEFAULT_NEIGHBOURHOOD_BUBBLE_CLOSE_OPACITY_SCALE;
  const invalidate = useThree((s) => s.invalidate);
  const { frameRef } = useSpatialFrame();

  const activeStructures = useIsmStructuresOverlay(structures) ?? EMPTY_STRUCTURES;

  const categoryPlanet = useThreeTokenStore((s) => s.tokens.categoryPlanet);
  const stateFocus = useThreeTokenStore((s) => s.tokens.stateFocus);
  const categoryOrbit = useThreeTokenStore((s) => s.tokens.categoryOrbit);
  const gridSecondaryColor = useThreeTokenStore((s) => s.tokens.gridSecondaryColor);

  const cloudHulls = useMemo(
    () => collectHullInstancesByKind(activeStructures, 'cloud'),
    [activeStructures],
  );
  const bubbleHulls = useMemo(
    () => collectHullInstancesByKind(activeStructures, 'bubble'),
    [activeStructures],
  );

  const cloudGeom = useMemo(() => buildMergedHullGeometry(cloudHulls), [cloudHulls]);
  const bubbleGeom = useMemo(() => buildMergedHullGeometry(bubbleHulls), [bubbleHulls]);

  const cloudMaterial = useMemo(() => {
    const tokens = useThreeTokenStore.getState().tokens;
    return createCartographicHullMaterial({
      kind: 'cloud',
      color: tokens.categoryPlanet,
      accentColor: tokens.stateFocus,
      nearFadeRange: NEIGHBOURHOOD_NEAR_FADE_RANGE_PC,
      zoomFadeRange: NEIGHBOURHOOD_ZOOM_FADE_RANGE_PC,
      opacityScale: DEFAULT_NEIGHBOURHOOD_OPACITY_SCALE,
      closeOpacityScale: DEFAULT_NEIGHBOURHOOD_CLOSE_OPACITY_SCALE,
      outsideGhostOpacity: NEIGHBOURHOOD_OUTSIDE_GHOST_OPACITY,
      reliefScale: NEIGHBOURHOOD_RELIEF_SCALE,
    });
  }, []);

  const bubbleMaterial = useMemo(() => {
    const tokens = useThreeTokenStore.getState().tokens;
    return createCartographicHullMaterial({
      kind: 'bubble',
      color: tokens.categoryOrbit,
      accentColor: tokens.gridSecondaryColor,
      nearFadeRange: NEIGHBOURHOOD_NEAR_FADE_RANGE_PC,
      zoomFadeRange: NEIGHBOURHOOD_ZOOM_FADE_RANGE_PC,
      opacityScale: DEFAULT_NEIGHBOURHOOD_BUBBLE_OPACITY_SCALE,
      closeOpacityScale: DEFAULT_NEIGHBOURHOOD_BUBBLE_CLOSE_OPACITY_SCALE,
      outsideGhostOpacity: NEIGHBOURHOOD_BUBBLE_OUTSIDE_GHOST_OPACITY,
      reliefScale: NEIGHBOURHOOD_RELIEF_SCALE,
    });
  }, []);

  const cloudMatRef = useRef(cloudMaterial);
  const bubbleMatRef = useRef(bubbleMaterial);

  useIsomorphicLayoutEffect(() => {
    cloudMatRef.current = cloudMaterial;
    bubbleMatRef.current = bubbleMaterial;
  }, [cloudMaterial, bubbleMaterial]);

  useFrame(({ gl }) => {
    const f = frameRef.current;
    if (!f) return;
    const dpr = typeof gl?.getPixelRatio === 'function' ? gl.getPixelRatio() : 1;
    updateHullFrameUniforms(
      cloudMatRef.current,
      f.focusPoint,
      f.cameraDistance,
      f.apertureRadius,
      dpr,
      f.instrumentFade,
    );
    updateHullFrameUniforms(
      bubbleMatRef.current,
      f.focusPoint,
      f.cameraDistance,
      f.apertureRadius,
      dpr,
      f.instrumentFade,
    );
  });

  useEffect(() => {
    const cloudColor = cloudMatRef.current.uniforms.uColor?.value;
    const cloudAccent = cloudMatRef.current.uniforms.uAccentColor?.value;
    const bubbleColor = bubbleMatRef.current.uniforms.uColor?.value;
    const bubbleAccent = bubbleMatRef.current.uniforms.uAccentColor?.value;
    if (cloudColor instanceof THREE.Color) cloudColor.set(categoryPlanet);
    if (cloudAccent instanceof THREE.Color) cloudAccent.set(stateFocus);
    if (bubbleColor instanceof THREE.Color) bubbleColor.set(categoryOrbit);
    if (bubbleAccent instanceof THREE.Color) bubbleAccent.set(gridSecondaryColor);
    invalidate();
  }, [categoryPlanet, stateFocus, categoryOrbit, gridSecondaryColor, invalidate]);

  useEffect(() => {
    const scopedVal = apertureScoped ? 1.0 : 0.0;
    const cloudMat = cloudMatRef.current;
    const bubbleMat = bubbleMatRef.current;
    if (cloudMat.uniforms.uOpacityScale) cloudMat.uniforms.uOpacityScale.value = cloudOpacityScale;
    if (cloudMat.uniforms.uCloseOpacityScale) {
      cloudMat.uniforms.uCloseOpacityScale.value = cloudCloseOpacityScale;
    }
    if (cloudMat.uniforms.uApertureScoped) cloudMat.uniforms.uApertureScoped.value = scopedVal;
    if (bubbleMat.uniforms.uOpacityScale) bubbleMat.uniforms.uOpacityScale.value = bubbleOpacityScale;
    if (bubbleMat.uniforms.uCloseOpacityScale) {
      bubbleMat.uniforms.uCloseOpacityScale.value = bubbleCloseOpacityScale;
    }
    if (bubbleMat.uniforms.uApertureScoped) bubbleMat.uniforms.uApertureScoped.value = scopedVal;
    invalidate();
  }, [
    cloudOpacityScale,
    cloudCloseOpacityScale,
    bubbleOpacityScale,
    bubbleCloseOpacityScale,
    apertureScoped,
    invalidate,
  ]);

  useEffect(() => {
    return () => {
      cloudGeom?.dispose();
    };
  }, [cloudGeom]);

  useEffect(() => {
    return () => {
      bubbleGeom?.dispose();
    };
  }, [bubbleGeom]);

  useEffect(() => {
    return () => {
      cloudMaterial.dispose();
      bubbleMaterial.dispose();
    };
  }, [cloudMaterial, bubbleMaterial]);

  return (
    <group name="neighbourhood-ism-hulls">
      {cloudGeom ? (
        <mesh
          name="neighbourhood-ism-cloud-hulls"
          geometry={cloudGeom}
          material={cloudMaterial}
          raycast={NOOP_RAYCAST}
          frustumCulled={false}
        />
      ) : null}
      {bubbleGeom ? (
        <mesh
          name="neighbourhood-ism-bubble-hulls"
          geometry={bubbleGeom}
          material={bubbleMaterial}
          raycast={NOOP_RAYCAST}
          frustumCulled={false}
        />
      ) : null}
    </group>
  );
};
