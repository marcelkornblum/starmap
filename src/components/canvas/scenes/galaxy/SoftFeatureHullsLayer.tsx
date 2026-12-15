import type React from 'react';
import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { useFrame, useThree } from '@react-three/fiber';
import { useIsomorphicLayoutEffect } from '../../../../hooks/useIsomorphicLayoutEffect';
import { useThreeTokenStore } from '../../../../stores/useThreeTokenStore';
import type { GalaxyRegionHull, GalaxyRegionKind, GalaxyRegionRecord } from '../../../../types/galaxyField';
import { DEG_TO_RADIANS } from '../../../../utils/astroCoordinates';
import { NOOP_RAYCAST } from '../../engineConfig';
import { useSpatialFrame } from '../../instrument/spatialFrameContext';
import {
  DEFAULT_CARTOGRAPHIC_HULL_CLOSE_OPACITY_SCALE,
  DEFAULT_CARTOGRAPHIC_HULL_NEAR_FADE_RANGE,
  DEFAULT_CARTOGRAPHIC_HULL_OPACITY_SCALE,
  DEFAULT_CARTOGRAPHIC_HULL_OUTSIDE_GHOST_OPACITY,
  DEFAULT_CARTOGRAPHIC_HULL_ZOOM_FADE_RANGE,
  createCartographicHullMaterial,
} from '../../materials';

export interface SoftFeatureHullsLayerProps {
  readonly regions: readonly GalaxyRegionRecord[];
  readonly opacityScale?: number;
  readonly closeOpacityScale?: number;
  readonly apertureScoped?: boolean;
}

const HULL_SEMI_AXIS_MARGIN = 0.92;
const SPHERE_WIDTH_SEGMENTS = 32;
const SPHERE_HEIGHT_SEGMENTS = 20;

function collectRenderableHulls(
  regions: readonly GalaxyRegionRecord[],
  kind: Extract<GalaxyRegionKind, 'cloud' | 'bubble'>,
): readonly GalaxyRegionHull[] {
  const result: GalaxyRegionHull[] = [];
  for (const region of regions) {
    if (region.kind !== kind || !region.hulls) continue;
    for (const hull of region.hulls) {
      if (hull.renderHull !== false) {
        result.push(hull);
      }
    }
  }
  return result;
}

function buildMergedHullGeometry(hulls: readonly GalaxyRegionHull[]): THREE.BufferGeometry | null {
  if (hulls.length === 0) return null;

  const baseGeom = new THREE.SphereGeometry(1, SPHERE_WIDTH_SEGMENTS, SPHERE_HEIGHT_SEGMENTS);
  const posAttr = baseGeom.getAttribute('position');
  const indexAttr = baseGeom.getIndex();
  if (!posAttr || !indexAttr) {
    baseGeom.dispose();
    return null;
  }

  const vertCount = posAttr.count;
  const idxCount = indexAttr.count;
  const totalVerts = hulls.length * vertCount;
  const positions = new Float32Array(totalVerts * 3);
  const normals = new Float32Array(totalVerts * 3);
  const indices = totalVerts > 65535
    ? new Uint32Array(hulls.length * idxCount)
    : new Uint16Array(hulls.length * idxCount);

  for (let h = 0; h < hulls.length; h++) {
    const hull = hulls[h];
    const rx = hull.semiAxesKpc[0] * HULL_SEMI_AXIS_MARGIN;
    const ry = hull.semiAxesKpc[1] * HULL_SEMI_AXIS_MARGIN;
    const rz = hull.semiAxesKpc[2] * HULL_SEMI_AXIS_MARGIN;
    const yawRad = hull.yawDeg * DEG_TO_RADIANS;
    const cosY = Math.cos(yawRad);
    const sinY = Math.sin(yawRad);
    const [hx, hy, hz] = hull.positionKpc;
    const vertOffset = h * vertCount;

    for (let v = 0; v < vertCount; v++) {
      const ux = posAttr.getX(v);
      const uy = posAttr.getY(v);
      const uz = posAttr.getZ(v);

      const lx = ux * rx;
      const ly = uy * ry;
      const lz = uz * rz;

      const outIdx = (vertOffset + v) * 3;
      positions[outIdx] = hx + lx * cosY - ly * sinY;
      positions[outIdx + 1] = hy + lx * sinY + ly * cosY;
      positions[outIdx + 2] = hz + lz;

      const nxLocal = ux / rx;
      const nyLocal = uy / ry;
      const nzLocal = uz / rz;
      const nLen = Math.hypot(nxLocal, nyLocal, nzLocal);
      const invLen = nLen > 1e-8 ? 1 / nLen : 1;
      const nxNorm = nxLocal * invLen;
      const nyNorm = nyLocal * invLen;
      const nzNorm = nzLocal * invLen;

      normals[outIdx] = nxNorm * cosY - nyNorm * sinY;
      normals[outIdx + 1] = nxNorm * sinY + nyNorm * cosY;
      normals[outIdx + 2] = nzNorm;
    }

    const idxOffset = h * idxCount;
    for (let i = 0; i < idxCount; i++) {
      indices[idxOffset + i] = indexAttr.getX(i) + vertOffset;
    }
  }

  baseGeom.dispose();

  const merged = new THREE.BufferGeometry();
  merged.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  merged.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  merged.setIndex(new THREE.BufferAttribute(indices, 1));
  merged.computeBoundingSphere();
  return merged;
}

function updateHullFrameUniforms(
  mat: THREE.ShaderMaterial,
  focusPoint: THREE.Vector3,
  cameraDistance: number,
  apertureRadius: number,
  pixelRatio: number,
  instrumentFade: number,
): void {
  (mat.uniforms.uFocusTarget.value as THREE.Vector3).copy(focusPoint);
  mat.uniforms.uCamDist.value = cameraDistance;
  mat.uniforms.uApertureRadius.value = apertureRadius;
  mat.uniforms.uPixelRatio.value = pixelRatio;
  mat.uniforms.uInstrumentFade.value = instrumentFade;
}

/**
 * Renders merged smooth analytical ellipsoid hulls for galactic clouds and
 * cavity bubbles at true 1x vertical metric scale using Ordnance Survey hatching.
 */
export const SoftFeatureHullsLayer: React.FC<SoftFeatureHullsLayerProps> = ({
  regions,
  opacityScale = DEFAULT_CARTOGRAPHIC_HULL_OPACITY_SCALE,
  closeOpacityScale = DEFAULT_CARTOGRAPHIC_HULL_CLOSE_OPACITY_SCALE,
  apertureScoped = true,
}) => {
  const invalidate = useThree((s) => s.invalidate);
  const { frameRef } = useSpatialFrame();

  const categoryPlanet = useThreeTokenStore((s) => s.tokens.categoryPlanet);
  const stateFocus = useThreeTokenStore((s) => s.tokens.stateFocus);
  const categoryOrbit = useThreeTokenStore((s) => s.tokens.categoryOrbit);
  const gridSecondaryColor = useThreeTokenStore((s) => s.tokens.gridSecondaryColor);

  const cloudHulls = useMemo(() => collectRenderableHulls(regions, 'cloud'), [regions]);
  const bubbleHulls = useMemo(() => collectRenderableHulls(regions, 'bubble'), [regions]);

  const cloudGeom = useMemo(() => buildMergedHullGeometry(cloudHulls), [cloudHulls]);
  const bubbleGeom = useMemo(() => buildMergedHullGeometry(bubbleHulls), [bubbleHulls]);

  const cloudMaterial = useMemo(() => {
    const tokens = useThreeTokenStore.getState().tokens;
    return createCartographicHullMaterial({
      kind: 'cloud',
      color: tokens.categoryPlanet,
      accentColor: tokens.stateFocus,
      nearFadeRange: DEFAULT_CARTOGRAPHIC_HULL_NEAR_FADE_RANGE,
      zoomFadeRange: DEFAULT_CARTOGRAPHIC_HULL_ZOOM_FADE_RANGE,
      outsideGhostOpacity: DEFAULT_CARTOGRAPHIC_HULL_OUTSIDE_GHOST_OPACITY,
    });
  }, []);

  const bubbleMaterial = useMemo(() => {
    const tokens = useThreeTokenStore.getState().tokens;
    return createCartographicHullMaterial({
      kind: 'bubble',
      color: tokens.categoryOrbit,
      accentColor: tokens.gridSecondaryColor,
      nearFadeRange: DEFAULT_CARTOGRAPHIC_HULL_NEAR_FADE_RANGE,
      zoomFadeRange: DEFAULT_CARTOGRAPHIC_HULL_ZOOM_FADE_RANGE,
      outsideGhostOpacity: DEFAULT_CARTOGRAPHIC_HULL_OUTSIDE_GHOST_OPACITY,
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
    (cloudMatRef.current.uniforms.uColor.value as THREE.Color).set(categoryPlanet);
    (cloudMatRef.current.uniforms.uAccentColor.value as THREE.Color).set(stateFocus);
    (bubbleMatRef.current.uniforms.uColor.value as THREE.Color).set(categoryOrbit);
    (bubbleMatRef.current.uniforms.uAccentColor.value as THREE.Color).set(gridSecondaryColor);
    invalidate();
  }, [categoryPlanet, stateFocus, categoryOrbit, gridSecondaryColor, invalidate]);

  useEffect(() => {
    const scopedVal = apertureScoped ? 1.0 : 0.0;
    for (const mat of [cloudMatRef.current, bubbleMatRef.current]) {
      mat.uniforms.uOpacityScale.value = opacityScale;
      mat.uniforms.uCloseOpacityScale.value = closeOpacityScale;
      mat.uniforms.uApertureScoped.value = scopedVal;
    }
    invalidate();
  }, [opacityScale, closeOpacityScale, apertureScoped, invalidate]);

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
    <group name="galaxy-soft-feature-hulls">
      {cloudGeom ? (
        <mesh
          name="galaxy-cloud-hulls"
          geometry={cloudGeom}
          material={cloudMaterial}
          raycast={NOOP_RAYCAST}
          frustumCulled={false}
        />
      ) : null}
      {bubbleGeom ? (
        <mesh
          name="galaxy-bubble-hulls"
          geometry={bubbleGeom}
          material={bubbleMaterial}
          raycast={NOOP_RAYCAST}
          frustumCulled={false}
        />
      ) : null}
    </group>
  );
};
