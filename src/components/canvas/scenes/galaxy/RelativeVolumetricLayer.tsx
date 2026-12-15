import type React from 'react';
import { useEffect, useMemo, useRef, useSyncExternalStore } from 'react';
import * as THREE from 'three';
import { useFrame, useThree } from '@react-three/fiber';
import { useIsomorphicLayoutEffect } from '../../../../hooks/useIsomorphicLayoutEffect';
import { useLazyRef } from '../../../../hooks/useLazyRef';
import {
  getDeviceTierBudget,
  subscribeDeviceTier,
  type DevicePerformanceTier,
} from '../../../../services/deviceTierService';
import { useThreeTokenStore } from '../../../../stores/useThreeTokenStore';
import type { DecodedGalaxyField, GalaxyFieldSample } from '../../../../types/galaxyField';
import { sampleGalaxyFieldTrilinear } from '../../../../utils/galaxyFieldCodec';
import { NOOP_RAYCAST } from '../../engineConfig';
import { useSpatialFrame } from '../../instrument/spatialFrameContext';
import {
  DEFAULT_VOLUMETRIC_INTENSITY_SCALE,
  DEFAULT_VOLUMETRIC_OUTSIDE_SCALE,
  VOLUMETRIC_TIER_QUALITY,
  createRelativeVolumetricMaterial,
} from './galaxyVolumetricShaders';

export interface RelativeVolumetricLayerProps {
  readonly discField: DecodedGalaxyField;
  readonly localField: DecodedGalaxyField;
  readonly discOuterCutoffKpc: number;
  readonly galacticCenterKpc: readonly [number, number, number];
  readonly intensityScale?: number;
  readonly outsideApertureScale?: number;
}

const FOCUS_DIRTY_EPSILON = 1e-4;

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

const getDeviceTierSnapshot = (): DevicePerformanceTier => getDeviceTierBudget().tier;

function createFieldTexture3D(field: DecodedGalaxyField): THREE.Data3DTexture {
  const { nx, ny, nz } = field.header;
  const tex = new THREE.Data3DTexture(field.data, nx, ny, nz);
  tex.format = THREE.RGBAFormat;
  tex.type = THREE.UnsignedByteType;
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.wrapR = THREE.ClampToEdgeWrapping;
  tex.unpackAlignment = 1;
  tex.needsUpdate = true;
  return tex;
}

export const RelativeVolumetricLayer: React.FC<RelativeVolumetricLayerProps> = ({
  discField,
  localField,
  discOuterCutoffKpc,
  galacticCenterKpc,
  intensityScale = DEFAULT_VOLUMETRIC_INTENSITY_SCALE,
  outsideApertureScale = DEFAULT_VOLUMETRIC_OUTSIDE_SCALE,
}) => {
  const invalidate = useThree((s) => s.invalidate);
  const { frameRef } = useSpatialFrame();

  const deviceTier = useSyncExternalStore(
    subscribeDeviceTier,
    getDeviceTierSnapshot,
    getDeviceTierSnapshot,
  );

  const gridPrimaryColor = useThreeTokenStore((s) => s.tokens.gridPrimaryColor);
  const gridSecondaryColor = useThreeTokenStore((s) => s.tokens.gridSecondaryColor);
  const bearingCoreColor = useThreeTokenStore((s) => s.tokens.bearingCoreColor);
  const categoryPlanet = useThreeTokenStore((s) => s.tokens.categoryPlanet);
  const categoryOrbit = useThreeTokenStore((s) => s.tokens.categoryOrbit);
  const stateFocus = useThreeTokenStore((s) => s.tokens.stateFocus);

  const discMin = discField.header.boundsMin;
  const discMax = discField.header.boundsMax;
  const slabSizeX = discMax[0] - discMin[0];
  const slabSizeY = discMax[1] - discMin[1];
  const slabSizeZ = discMax[2] - discMin[2];
  const slabCenterX = (discMin[0] + discMax[0]) * 0.5;
  const slabCenterY = (discMin[1] + discMax[1]) * 0.5;
  const slabCenterZ = (discMin[2] + discMax[2]) * 0.5;

  const boxGeom = useMemo(
    () => new THREE.BoxGeometry(slabSizeX, slabSizeY, slabSizeZ),
    [slabSizeX, slabSizeY, slabSizeZ],
  );

  const textures = useMemo(
    () => ({
      discTex: createFieldTexture3D(discField),
      localTex: createFieldTexture3D(localField),
    }),
    [discField, localField],
  );

  const material = useMemo(() => createRelativeVolumetricMaterial(), []);
  const matRef = useRef(material);
  const meshRef = useRef<THREE.Mesh | null>(null);

  const discFieldRef = useRef(discField);
  const localFieldRef = useRef(localField);
  const slabCenterRef = useLazyRef(() => new THREE.Vector3(slabCenterX, slabCenterY, slabCenterZ));
  const lastFocusRef = useLazyRef(() => new THREE.Vector3(Number.NaN, Number.NaN, Number.NaN));
  const scratchLocalFocusRef = useLazyRef(() => new THREE.Vector3());
  const sampleScratchRef = useLazyRef<GalaxyFieldSample>(() => ({
    armDisc: 0,
    barDensity: 0,
    gasDensity: 0,
    bubbleVoid: 0,
  }));
  const discSampleScratchRef = useLazyRef<GalaxyFieldSample>(() => ({
    armDisc: 0,
    barDensity: 0,
    gasDensity: 0,
    bubbleVoid: 0,
  }));

  useIsomorphicLayoutEffect(() => {
    matRef.current = material;
    discFieldRef.current = discField;
    localFieldRef.current = localField;
    slabCenterRef.current.set(slabCenterX, slabCenterY, slabCenterZ);
  }, [material, discField, localField, slabCenterX, slabCenterY, slabCenterZ, slabCenterRef]);

  useFrame(({ gl }) => {
    const u = matRef.current.typedUniforms;
    const fp = frameRef.current.focusPoint;
    const mesh = meshRef.current;
    if (mesh) {
      mesh.updateWorldMatrix(true, false);
      u.uModelMatrix.value.copy(mesh.matrixWorld);
      u.uInvModelMatrix.value.copy(mesh.matrixWorld).invert();
    }

    u.uFocusTarget.value.copy(fp);
    u.uApertureRadius.value = frameRef.current.apertureRadius;
    u.uInstrumentFade.value = frameRef.current.instrumentFade;
    const rawDpr = typeof gl?.getPixelRatio === 'function' ? gl.getPixelRatio() : 1;
    u.uPixelRatio.value = Math.max(1, rawDpr);

    const localFocus = scratchLocalFocusRef.current
      .copy(fp)
      .applyMatrix4(u.uInvModelMatrix.value)
      .add(slabCenterRef.current);
    const lastFocus = lastFocusRef.current;
    const deltaSum =
      Math.abs(localFocus.x - lastFocus.x) +
      Math.abs(localFocus.y - lastFocus.y) +
      Math.abs(localFocus.z - lastFocus.z);

    if (!(deltaSum <= FOCUS_DIRTY_EPSILON)) {
      lastFocus.copy(localFocus);
      const discSample = sampleGalaxyFieldTrilinear(
        discFieldRef.current,
        localFocus.x,
        localFocus.y,
        localFocus.z,
        discSampleScratchRef.current,
      );

      let armDisc = discSample.armDisc;
      let barDensity = discSample.barDensity;
      let gasDensity = discSample.gasDensity;
      let bubbleVoid = discSample.bubbleVoid;

      const local = localFieldRef.current;
      const lbMin = local.header.boundsMin;
      const lbMax = local.header.boundsMax;
      const inLocal =
        localFocus.x >= lbMin[0] &&
        localFocus.x <= lbMax[0] &&
        localFocus.y >= lbMin[1] &&
        localFocus.y <= lbMax[1] &&
        localFocus.z >= lbMin[2] &&
        localFocus.z <= lbMax[2];

      if (inLocal) {
        const localSample = sampleGalaxyFieldTrilinear(
          local,
          localFocus.x,
          localFocus.y,
          localFocus.z,
          sampleScratchRef.current,
        );
        const spanX = Math.max(lbMax[0] - lbMin[0], 1e-5);
        const spanY = Math.max(lbMax[1] - lbMin[1], 1e-5);
        const spanZ = Math.max(lbMax[2] - lbMin[2], 1e-5);
        const edgeX = Math.abs((localFocus.x - lbMin[0]) / spanX - 0.5) * 2;
        const edgeY = Math.abs((localFocus.y - lbMin[1]) / spanY - 0.5) * 2;
        const edgeZ = Math.abs((localFocus.z - lbMin[2]) / spanZ - 0.5) * 2;
        const edgeMax = Math.max(edgeX, edgeY, edgeZ);
        const blendToDisc = smoothstep(0.82, 0.99, edgeMax);
        const localWeight = 1 - blendToDisc;

        armDisc = localSample.armDisc * localWeight + discSample.armDisc * blendToDisc;
        barDensity = localSample.barDensity * localWeight + discSample.barDensity * blendToDisc;
        gasDensity = localSample.gasDensity * localWeight + discSample.gasDensity * blendToDisc;
        bubbleVoid = localSample.bubbleVoid * localWeight + discSample.bubbleVoid * blendToDisc;
      }

      const carvedArm = armDisc * (1 - bubbleVoid);
      const carvedGas = gasDensity * (1 - bubbleVoid);
      const totalDensity = Math.max(carvedArm + barDensity, carvedGas * 0.95);
      u.uBaselineDensity.value = Math.min(0.65, totalDensity * 0.55);
    }
  });

  useEffect(() => {
    const u = matRef.current.typedUniforms;
    const dh = discField.header;
    const lh = localField.header;
    u.uDiscFieldTex.value = textures.discTex;
    u.uLocalFieldTex.value = textures.localTex;
    u.uDiscBoundsMin.value.set(dh.boundsMin[0], dh.boundsMin[1], dh.boundsMin[2]);
    u.uDiscBoundsMax.value.set(dh.boundsMax[0], dh.boundsMax[1], dh.boundsMax[2]);
    u.uLocalBoundsMin.value.set(lh.boundsMin[0], lh.boundsMin[1], lh.boundsMin[2]);
    u.uLocalBoundsMax.value.set(lh.boundsMax[0], lh.boundsMax[1], lh.boundsMax[2]);
    u.uDiscDims.value.set(dh.nx, dh.ny, dh.nz);
    u.uLocalDims.value.set(lh.nx, lh.ny, lh.nz);
    u.uChannelScalesDisc.value.set(
      dh.channelScales[0],
      dh.channelScales[1],
      dh.channelScales[2],
      dh.channelScales[3],
    );
    u.uChannelScalesLocal.value.set(
      lh.channelScales[0],
      lh.channelScales[1],
      lh.channelScales[2],
      lh.channelScales[3],
    );
    u.uSlabCenter.value.set(slabCenterX, slabCenterY, slabCenterZ);
    u.uZHalfClip.value = Math.max(Math.abs(dh.boundsMin[2]), Math.abs(dh.boundsMax[2]));
    u.uGalacticCenter.value.set(galacticCenterKpc[0], galacticCenterKpc[1], galacticCenterKpc[2]);
    u.uDiscOuterCutoffKpc.value = discOuterCutoffKpc;
    u.uIntensityScale.value = intensityScale;
    u.uOutsideScale.value = outsideApertureScale;
    lastFocusRef.current.set(Number.NaN, Number.NaN, Number.NaN);
    invalidate();
  }, [
    lastFocusRef,
    discField,
    localField,
    textures,
    slabCenterX,
    slabCenterY,
    slabCenterZ,
    discOuterCutoffKpc,
    galacticCenterKpc,
    intensityScale,
    outsideApertureScale,
    invalidate,
  ]);

  useEffect(() => {
    const quality = VOLUMETRIC_TIER_QUALITY[deviceTier];
    matRef.current.typedUniforms.uSteps.value = quality.steps;
    invalidate();
  }, [deviceTier, invalidate]);

  useEffect(() => {
    const u = matRef.current.typedUniforms;
    u.uArmColor.value.set(gridPrimaryColor);
    u.uMinorColor.value.set(gridSecondaryColor);
    u.uBarColor.value.set(bearingCoreColor);
    u.uCloudColor.value.set(categoryPlanet);
    u.uBubbleColor.value.set(categoryOrbit);
    u.uFocusColor.value.set(stateFocus);
    invalidate();
  }, [
    gridPrimaryColor,
    gridSecondaryColor,
    bearingCoreColor,
    categoryPlanet,
    categoryOrbit,
    stateFocus,
    invalidate,
  ]);

  useEffect(() => {
    return () => {
      boxGeom.dispose();
    };
  }, [boxGeom]);

  useEffect(() => {
    return () => {
      textures.discTex.dispose();
      textures.localTex.dispose();
    };
  }, [textures]);

  useEffect(() => {
    return () => {
      material.dispose();
    };
  }, [material]);

  return (
    <group name="galaxy-relative-volumetric">
      <mesh
        ref={meshRef}
        position={[slabCenterX, slabCenterY, slabCenterZ]}
        geometry={boxGeom}
        material={material}
        raycast={NOOP_RAYCAST}
      />
    </group>
  );
};
