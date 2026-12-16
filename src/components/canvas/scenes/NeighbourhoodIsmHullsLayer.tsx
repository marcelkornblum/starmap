import type React from 'react';
import { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { useFrame, useThree } from '@react-three/fiber';
import { getCachedIsmStructuresOverlay, loadIsmStructuresOverlay } from '../../../data/ismOverlayRepository';
import { useIsomorphicLayoutEffect } from '../../../hooks/useIsomorphicLayoutEffect';
import { useThreeTokenStore } from '../../../stores/useThreeTokenStore';
import type { IsmHullKind, IsmStructureRecord } from '../../../types/ismOverlay';
import { DEG_TO_RADIANS } from '../../../utils/astroCoordinates';
import { NOOP_RAYCAST } from '../engineConfig';
import { useSpatialFrame } from '../instrument/spatialFrameContext';
import {
  DEFAULT_CARTOGRAPHIC_HULL_OUTSIDE_GHOST_OPACITY,
  createCartographicHullMaterial,
} from '../materials/cartographicHullMaterial';

export interface NeighbourhoodIsmHullsLayerProps {
  readonly structures?: readonly IsmStructureRecord[];
  readonly opacityScale?: number;
  readonly closeOpacityScale?: number;
  readonly apertureScoped?: boolean;
}

const NEIGHBOURHOOD_NEAR_FADE_RANGE_PC: readonly [number, number] = [2.0, 12.0];
const NEIGHBOURHOOD_ZOOM_FADE_RANGE_PC: readonly [number, number] = [15.0, 500.0];
const EMPTY_STRUCTURES: readonly IsmStructureRecord[] = [];

const DEFAULT_NEIGHBOURHOOD_OPACITY_SCALE = 0.56;
const DEFAULT_NEIGHBOURHOOD_CLOSE_OPACITY_SCALE = 0.92;
const HULL_SEMI_AXIS_MARGIN = 0.92;
const SPHERE_WIDTH_SEGMENTS = 32;
const SPHERE_HEIGHT_SEGMENTS = 20;

function isAbortError(err: unknown): boolean {
  if (err instanceof DOMException) return err.name === 'AbortError';
  if (typeof err === 'object' && err !== null && 'name' in err) {
    return Reflect.get(err, 'name') === 'AbortError';
  }
  return false;
}

function filterStructuresByKind(
  structures: readonly IsmStructureRecord[],
  kind: IsmHullKind,
): readonly IsmStructureRecord[] {
  return structures.filter((structure) => structure.kind === kind);
}

function buildMergedHullGeometry(structures: readonly IsmStructureRecord[]): THREE.BufferGeometry | null {
  if (structures.length === 0) return null;

  const baseGeom = new THREE.SphereGeometry(1, SPHERE_WIDTH_SEGMENTS, SPHERE_HEIGHT_SEGMENTS);
  const posAttr = baseGeom.getAttribute('position');
  const indexAttr = baseGeom.getIndex();
  if (!posAttr || !indexAttr) {
    baseGeom.dispose();
    return null;
  }

  const vertCount = posAttr.count;
  const idxCount = indexAttr.count;
  const totalVerts = structures.length * vertCount;
  const positions = new Float32Array(totalVerts * 3);
  const normals = new Float32Array(totalVerts * 3);
  const indices = totalVerts > 65535
    ? new Uint32Array(structures.length * idxCount)
    : new Uint16Array(structures.length * idxCount);

  for (let s = 0; s < structures.length; s++) {
    const structure = structures[s];
    const rx = structure.semiAxesPc[0] * HULL_SEMI_AXIS_MARGIN;
    const ry = structure.semiAxesPc[1] * HULL_SEMI_AXIS_MARGIN;
    const rz = structure.semiAxesPc[2] * HULL_SEMI_AXIS_MARGIN;
    const yawRad = structure.yawDeg * DEG_TO_RADIANS;
    const cosY = Math.cos(yawRad);
    const sinY = Math.sin(yawRad);
    const [px, py, pz] = structure.positionPc;
    const vertOffset = s * vertCount;

    for (let v = 0; v < vertCount; v++) {
      const ux = posAttr.getX(v);
      const uy = posAttr.getY(v);
      const uz = posAttr.getZ(v);

      const lx = ux * rx;
      const ly = uy * ry;
      const lz = uz * rz;

      const outIdx = (vertOffset + v) * 3;
      positions[outIdx] = px + lx * cosY - ly * sinY;
      positions[outIdx + 1] = py + lx * sinY + ly * cosY;
      positions[outIdx + 2] = pz + lz;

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

    const idxOffset = s * idxCount;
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
  const focusUniform = mat.uniforms.uFocusTarget?.value;
  if (focusUniform instanceof THREE.Vector3) {
    focusUniform.copy(focusPoint);
  }
  if (mat.uniforms.uCamDist) mat.uniforms.uCamDist.value = cameraDistance;
  if (mat.uniforms.uApertureRadius) mat.uniforms.uApertureRadius.value = apertureRadius;
  if (mat.uniforms.uPixelRatio) mat.uniforms.uPixelRatio.value = pixelRatio;
  if (mat.uniforms.uInstrumentFade) mat.uniforms.uInstrumentFade.value = instrumentFade;
}

/**
 * Renders merged analytical ellipsoid hulls for neighbourhood-scale interstellar clouds
 * and cavity bubbles in parsecs using Track 03's cartographic hatching shader.
 */
export const NeighbourhoodIsmHullsLayer: React.FC<NeighbourhoodIsmHullsLayerProps> = ({
  structures,
  opacityScale = DEFAULT_NEIGHBOURHOOD_OPACITY_SCALE,
  closeOpacityScale = DEFAULT_NEIGHBOURHOOD_CLOSE_OPACITY_SCALE,
  apertureScoped = true,
}) => {
  const invalidate = useThree((s) => s.invalidate);
  const { frameRef } = useSpatialFrame();

  const [loadedStructures, setLoadedStructures] = useState<readonly IsmStructureRecord[] | null>(
    () => (structures === undefined ? getCachedIsmStructuresOverlay()?.structures ?? null : null),
  );

  useEffect(() => {
    if (structures !== undefined || loadedStructures !== null) {
      return;
    }

    const controller = new AbortController();
    loadIsmStructuresOverlay({ signal: controller.signal })
      .then((overlay) => {
        if (controller.signal.aborted) return;
        setLoadedStructures(overlay.structures);
      })
      .catch((err: unknown) => {
        if (controller.signal.aborted || isAbortError(err)) return;
        console.warn('[NeighbourhoodIsmHullsLayer] Failed to load ISM structures overlay:', err);
      });

    return () => {
      controller.abort();
    };
  }, [structures, loadedStructures]);

  const activeStructures = structures ?? loadedStructures ?? EMPTY_STRUCTURES;

  const categoryPlanet = useThreeTokenStore((s) => s.tokens.categoryPlanet);
  const stateFocus = useThreeTokenStore((s) => s.tokens.stateFocus);
  const categoryOrbit = useThreeTokenStore((s) => s.tokens.categoryOrbit);
  const gridSecondaryColor = useThreeTokenStore((s) => s.tokens.gridSecondaryColor);

  const cloudStructures = useMemo(
    () => filterStructuresByKind(activeStructures, 'cloud'),
    [activeStructures],
  );
  const bubbleStructures = useMemo(
    () => filterStructuresByKind(activeStructures, 'bubble'),
    [activeStructures],
  );

  const cloudGeom = useMemo(() => buildMergedHullGeometry(cloudStructures), [cloudStructures]);
  const bubbleGeom = useMemo(() => buildMergedHullGeometry(bubbleStructures), [bubbleStructures]);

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
      outsideGhostOpacity: DEFAULT_CARTOGRAPHIC_HULL_OUTSIDE_GHOST_OPACITY,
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
      opacityScale: DEFAULT_NEIGHBOURHOOD_OPACITY_SCALE,
      closeOpacityScale: DEFAULT_NEIGHBOURHOOD_CLOSE_OPACITY_SCALE,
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
    for (const mat of [cloudMatRef.current, bubbleMatRef.current]) {
      if (mat.uniforms.uOpacityScale) mat.uniforms.uOpacityScale.value = opacityScale;
      if (mat.uniforms.uCloseOpacityScale) mat.uniforms.uCloseOpacityScale.value = closeOpacityScale;
      if (mat.uniforms.uApertureScoped) mat.uniforms.uApertureScoped.value = scopedVal;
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
