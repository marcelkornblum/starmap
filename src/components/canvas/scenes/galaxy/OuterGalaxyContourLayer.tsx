import type React from 'react';
import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { useFrame, useThree } from '@react-three/fiber';
import { useIsomorphicLayoutEffect } from '../../../../hooks/useIsomorphicLayoutEffect';
import { useThreeTokenStore } from '../../../../stores/useThreeTokenStore';
import type { DecodedGalaxyField, GalaxyMidplaneSlice } from '../../../../types/galaxyField';
import { extractMidplaneSlice } from '../../../../utils/galaxyFieldCodec';
import { NOOP_RAYCAST } from '../../engineConfig';
import { useSpatialFrame } from '../../instrument/spatialFrameContext';
import { createOuterContourMaterial } from './galaxyContourShaders';

export interface OuterGalaxyContourLayerProps {
  readonly discField: DecodedGalaxyField;
  readonly localField: DecodedGalaxyField;
  readonly discOuterCutoffKpc: number;
  readonly galacticCenterKpc: readonly [number, number, number];
}

const CONTOUR_PLANE_Z = 0.003;

function createMidplaneTexture(slice: GalaxyMidplaneSlice): THREE.DataTexture {
  const tex = new THREE.DataTexture(
    slice.data,
    slice.nx,
    slice.ny,
    THREE.RGBAFormat,
    THREE.FloatType,
  );
  tex.minFilter = THREE.NearestFilter;
  tex.magFilter = THREE.NearestFilter;
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.unpackAlignment = 1;
  tex.generateMipmaps = false;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Projects Z=0 cartographic density contour isolines outside the live 3D
 * CartographicInstrument sphere using bicubic Catmull-Rom midplane sampling.
 */
export const OuterGalaxyContourLayer: React.FC<OuterGalaxyContourLayerProps> = ({
  discField,
  localField,
  discOuterCutoffKpc,
  galacticCenterKpc,
}) => {
  const invalidate = useThree((s) => s.invalidate);
  const { frameRef } = useSpatialFrame();

  const gridPrimaryColor = useThreeTokenStore((s) => s.tokens.gridPrimaryColor);
  const gridSecondaryColor = useThreeTokenStore((s) => s.tokens.gridSecondaryColor);
  const bearingCoreColor = useThreeTokenStore((s) => s.tokens.bearingCoreColor);
  const categoryPlanet = useThreeTokenStore((s) => s.tokens.categoryPlanet);
  const categoryOrbit = useThreeTokenStore((s) => s.tokens.categoryOrbit);

  const slices = useMemo(
    () => ({
      globalSlice: extractMidplaneSlice(discField, 0),
      localSlice: extractMidplaneSlice(localField, 0),
    }),
    [discField, localField],
  );

  const textures = useMemo(
    () => ({
      globalTex: createMidplaneTexture(slices.globalSlice),
      localTex: createMidplaneTexture(slices.localSlice),
    }),
    [slices],
  );

  const gMin = slices.globalSlice.boundsMin;
  const gMax = slices.globalSlice.boundsMax;
  const lMin = slices.localSlice.boundsMin;
  const lMax = slices.localSlice.boundsMax;
  const planeWidth = gMax[0] - gMin[0];
  const planeHeight = gMax[1] - gMin[1];
  const planeCenterX = (gMin[0] + gMax[0]) * 0.5;
  const planeCenterY = (gMin[1] + gMax[1]) * 0.5;

  const planeGeom = useMemo(
    () => new THREE.PlaneGeometry(planeWidth, planeHeight, 1, 1),
    [planeWidth, planeHeight],
  );

  const material = useMemo(() => createOuterContourMaterial(), []);
  const matRef = useRef(material);

  useIsomorphicLayoutEffect(() => {
    matRef.current = material;
  }, [material]);

  useFrame(() => {
    const u = matRef.current.typedUniforms;
    const f = frameRef.current;
    u.uFocusTarget.value.copy(f.focusPoint);
    u.uApertureRadius.value = f.apertureRadius;
    u.uInstrumentFade.value = f.instrumentFade;
  });

  useEffect(() => {
    const u = matRef.current.typedUniforms;
    u.uGlobalTex.value = textures.globalTex;
    u.uLocalTex.value = textures.localTex;
    u.uGlobalBounds.value.set(gMin[0], gMax[0], gMin[1], gMax[1]);
    u.uLocalBounds.value.set(lMin[0], lMax[0], lMin[1], lMax[1]);
    u.uPlaneCenter.value.set(planeCenterX, planeCenterY);
    u.uGalacticCenter.value.set(galacticCenterKpc[0], galacticCenterKpc[1]);
    u.uDiscOuterCutoffKpc.value = discOuterCutoffKpc;
    invalidate();
  }, [
    textures,
    gMin,
    gMax,
    lMin,
    lMax,
    planeCenterX,
    planeCenterY,
    galacticCenterKpc,
    discOuterCutoffKpc,
    invalidate,
  ]);

  useEffect(() => {
    const u = matRef.current.typedUniforms;
    u.uArmColor.value.set(gridPrimaryColor);
    u.uMinorColor.value.set(gridSecondaryColor);
    u.uBarColor.value.set(bearingCoreColor);
    u.uCloudColor.value.set(categoryPlanet);
    u.uBubbleColor.value.set(categoryOrbit);
    invalidate();
  }, [
    gridPrimaryColor,
    gridSecondaryColor,
    bearingCoreColor,
    categoryPlanet,
    categoryOrbit,
    invalidate,
  ]);

  useEffect(() => {
    return () => {
      planeGeom.dispose();
    };
  }, [planeGeom]);

  useEffect(() => {
    return () => {
      textures.globalTex.dispose();
      textures.localTex.dispose();
    };
  }, [textures]);

  useEffect(() => {
    return () => {
      material.dispose();
    };
  }, [material]);

  return (
    <group name="galaxy-outer-contours">
      <mesh
        position={[planeCenterX, planeCenterY, CONTOUR_PLANE_Z]}
        geometry={planeGeom}
        material={material}
        raycast={NOOP_RAYCAST}
        frustumCulled={false}
      />
    </group>
  );
};
