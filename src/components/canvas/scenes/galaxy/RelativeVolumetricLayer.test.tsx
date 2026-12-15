import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import ReactThreeTest from '@react-three/test-renderer';
import * as THREE from 'three';
import type { DecodedGalaxyField } from '../../../../types/galaxyField';
import * as galaxyFieldCodec from '../../../../utils/galaxyFieldCodec';
import * as deviceTierService from '../../../../services/deviceTierService';
import { NOOP_RAYCAST } from '../../engineConfig';
import { SpatialFrameProvider } from '../../instrument/SpatialFrameProvider';
import {
  resetCrossScaleInstrumentFade,
  setCrossScaleInstrumentFade,
} from '../../instrument/crossScaleFadeState';
import { MACRO_GALAXY_FRAME } from '../../../../config/referenceFrames';
import { useThreeTokenStore } from '../../../../stores/useThreeTokenStore';
import {
  MAX_VOLUMETRIC_STEPS,
  RELATIVE_FRAGMENT_SHADER,
  RELATIVE_VERTEX_SHADER,
  VOLUMETRIC_TIER_QUALITY,
  createRelativeVolumetricMaterial,
} from './galaxyVolumetricShaders';
import { RelativeVolumetricLayer } from './RelativeVolumetricLayer';

function makeSyntheticField(
  nx: number,
  ny: number,
  nz: number,
  boundsMin: readonly [number, number, number],
  boundsMax: readonly [number, number, number],
  channelScales: readonly [number, number, number, number],
  fill: readonly [number, number, number, number] = [128, 64, 96, 32],
): DecodedGalaxyField {
  const data = new Uint8Array(nx * ny * nz * 4);
  for (let i = 0; i < data.length; i += 4) {
    data[i] = fill[0];
    data[i + 1] = fill[1];
    data[i + 2] = fill[2];
    data[i + 3] = fill[3];
  }
  return {
    header: {
      magic: galaxyFieldCodec.GALAXY_FIELD_MAGIC,
      version: galaxyFieldCodec.GALAXY_FIELD_VERSION,
      channels: galaxyFieldCodec.GALAXY_FIELD_CHANNELS,
      nx,
      ny,
      nz,
      flags: 0,
      boundsMin,
      boundsMax,
      channelScales,
    },
    data,
  };
}

function makeTierBudget(tier: deviceTierService.DevicePerformanceTier): deviceTierService.DeviceTierBudget {
  return {
    ...deviceTierService.DEVICE_TIER_BUDGETS[tier],
    tier,
  };
}

describe('galaxyVolumetricShaders', () => {
  it('creates a ShaderMaterial with dual 3D texture uniforms and true 1x metric scale', () => {
    const mat = createRelativeVolumetricMaterial();
    expect(mat).toBeInstanceOf(THREE.ShaderMaterial);
    expect(mat.side).toBe(THREE.BackSide);
    expect(mat.transparent).toBe(true);
    expect(mat.depthWrite).toBe(false);

    expect(mat.uniforms.uDiscFieldTex.value).toBeNull();
    expect(mat.uniforms.uLocalFieldTex.value).toBeNull();
    expect(mat.uniforms.uInvModelMatrix.value).toBeInstanceOf(THREE.Matrix4);
    expect(mat.uniforms.uModelMatrix.value).toBeInstanceOf(THREE.Matrix4);
    expect(mat.uniforms.uChannelScalesDisc.value).toBeInstanceOf(THREE.Vector4);
    expect(mat.uniforms.uChannelScalesLocal.value).toBeInstanceOf(THREE.Vector4);
    expect(mat.uniforms.uDiscOuterCutoffKpc.value).toBeGreaterThan(0);
    expect(mat.uniforms.uOutsideScale.value).toBeCloseTo(0.07);
    expect(mat.uniforms.uZExag).toBeUndefined();
    expect(mat.uniforms.uContrast).toBeUndefined();
    expect(mat.uniforms.bandContrast).toBeUndefined();

    mat.dispose();
  });

  it('implements local/model-space raymarching, Z-slab clipping, single-pass carving, adaptive gain, and 8x6 stipple', () => {
    expect(RELATIVE_VERTEX_SHADER).toContain('vLocalPos');
    expect(RELATIVE_FRAGMENT_SHADER).toContain('uInvModelMatrix');
    expect(RELATIVE_FRAGMENT_SHADER).toContain('uZHalfClip');
    expect(RELATIVE_FRAGMENT_SHADER).toContain('1.0 - bubbleVoid');
    expect(RELATIVE_FRAGMENT_SHADER).toContain('uDiscOuterCutoffKpc');
    expect(RELATIVE_FRAGMENT_SHADER).toContain('mix(2.0, 1.5, smoothstep(0.35, 0.90, clamp(uBaselineDensity / 0.55, 0.0, 1.0)))');
    expect(RELATIVE_FRAGMENT_SHADER).toContain('vec2(8.0, 6.0)');
    expect(RELATIVE_FRAGMENT_SHADER).toContain('4.0');
    expect(RELATIVE_FRAGMENT_SHADER).toContain('uInstrumentFade');
    expect(RELATIVE_FRAGMENT_SHADER).toContain(`MAX_STEPS = ${MAX_VOLUMETRIC_STEPS}`);
    expect(RELATIVE_FRAGMENT_SHADER).not.toContain('uZExag');
    expect(RELATIVE_FRAGMENT_SHADER).not.toContain('bandContrast');
    expect(RELATIVE_FRAGMENT_SHADER).not.toContain('floor(rawD * 7.0)');
  });

  it('defines device tier raymarch steps (16/22/26) without artificial DPR caps', () => {
    expect(VOLUMETRIC_TIER_QUALITY.tier1).toEqual({ steps: 16 });
    expect(VOLUMETRIC_TIER_QUALITY.tier2).toEqual({ steps: 22 });
    expect(VOLUMETRIC_TIER_QUALITY.tier3).toEqual({ steps: 26 });
  });
});

describe('RelativeVolumetricLayer', () => {
  const galacticCenterKpc: readonly [number, number, number] = [8.178, 0, 0];
  let discField: DecodedGalaxyField;
  let localField: DecodedGalaxyField;

  beforeEach(() => {
    discField = makeSyntheticField(
      8,
      8,
      4,
      [-10, -19, -1.5],
      [26.5, 19, 1.5],
      [1.1, 1.4, 0.9, 0.95],
      [200, 120, 80, 0],
    );
    localField = makeSyntheticField(
      4,
      4,
      4,
      [-2, -2, -0.8],
      [2, 2, 0.8],
      [0.8, 0.2, 0.7, 0.94],
      [100, 0, 100, 240],
    );
    useThreeTokenStore.getState().resetTokens();
    resetCrossScaleInstrumentFade();
    deviceTierService.resetDeviceTierRuntimeState();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    deviceTierService.resetDeviceTierRuntimeState();
    resetCrossScaleInstrumentFade();
    useThreeTokenStore.getState().resetTokens();
  });

  it('uploads Data3DTextures with linear filtering, binds metadata uniforms, and sets NOOP_RAYCAST', async () => {
    const renderer = await ReactThreeTest.create(
      <SpatialFrameProvider frame={MACRO_GALAXY_FRAME} focusPoint={[5, 0, 0]}>
        <RelativeVolumetricLayer
          discField={discField}
          localField={localField}
          discOuterCutoffKpc={16.5}
          galacticCenterKpc={galacticCenterKpc}
        />
      </SpatialFrameProvider>,
    );

    const meshNode = renderer.scene.find((node) => node.type === 'Mesh');
    expect(meshNode.props.raycast).toBe(NOOP_RAYCAST);

    const mesh = meshNode.instance as THREE.Mesh;
    expect(mesh.position.x).toBeCloseTo(8.25);
    expect(mesh.position.y).toBeCloseTo(0);
    expect(mesh.position.z).toBeCloseTo(0);

    const mat = mesh.material as THREE.ShaderMaterial;
    const discTex = mat.uniforms.uDiscFieldTex.value as THREE.Data3DTexture;
    const localTex = mat.uniforms.uLocalFieldTex.value as THREE.Data3DTexture;

    expect(discTex).toBeInstanceOf(THREE.Data3DTexture);
    expect(localTex).toBeInstanceOf(THREE.Data3DTexture);
    expect(discTex.format).toBe(THREE.RGBAFormat);
    expect(discTex.type).toBe(THREE.UnsignedByteType);
    expect(discTex.minFilter).toBe(THREE.LinearFilter);
    expect(discTex.magFilter).toBe(THREE.LinearFilter);
    expect(discTex.unpackAlignment).toBe(1);
    expect(discTex.image.width).toBe(8);
    expect(discTex.image.height).toBe(8);
    expect(discTex.image.depth).toBe(4);
    expect(localTex.image.width).toBe(4);
    expect(localTex.image.height).toBe(4);
    expect(localTex.image.depth).toBe(4);

    expect((mat.uniforms.uChannelScalesDisc.value as THREE.Vector4).toArray()).toEqual([1.1, 1.4, 0.9, 0.95]);
    expect((mat.uniforms.uChannelScalesLocal.value as THREE.Vector4).toArray()).toEqual([0.8, 0.2, 0.7, 0.94]);
    expect(mat.uniforms.uDiscOuterCutoffKpc.value).toBeCloseTo(16.5);
    expect(mat.uniforms.uZHalfClip.value).toBeCloseTo(1.5);
    expect((mat.uniforms.uGalacticCenter.value as THREE.Vector3).toArray()).toEqual([8.178, 0, 0]);
    expect(mat.uniforms.uOutsideScale.value).toBeCloseTo(0.07);

    await renderer.unmount();
  });

  it('updates atomic colour token uniforms without recreating the ShaderMaterial', async () => {
    const renderer = await ReactThreeTest.create(
      <SpatialFrameProvider frame={MACRO_GALAXY_FRAME} focusPoint={[0, 0, 0]}>
        <RelativeVolumetricLayer
          discField={discField}
          localField={localField}
          discOuterCutoffKpc={16.5}
          galacticCenterKpc={galacticCenterKpc}
        />
      </SpatialFrameProvider>,
    );

    const mesh = renderer.scene.find((node) => node.type === 'Mesh').instance as THREE.Mesh;
    const mat = mesh.material as THREE.ShaderMaterial;

    const currentTokens = useThreeTokenStore.getState().tokens;
    await ReactThreeTest.act(async () => {
      useThreeTokenStore.getState().setTokens({
        ...currentTokens,
        gridPrimaryColor: '#123456',
        stateFocus: '#abcdef',
      });
    });

    await renderer.update(
      <SpatialFrameProvider frame={MACRO_GALAXY_FRAME} focusPoint={[0, 0, 0]}>
        <RelativeVolumetricLayer
          discField={discField}
          localField={localField}
          discOuterCutoffKpc={16.5}
          galacticCenterKpc={galacticCenterKpc}
        />
      </SpatialFrameProvider>,
    );

    expect(mesh.material).toBe(mat);
    expect((mat.uniforms.uArmColor.value as THREE.Color).getHexString()).toBe('123456');
    expect((mat.uniforms.uFocusColor.value as THREE.Color).getHexString()).toBe('abcdef');

    await renderer.unmount();
  });

  it('scales step count dynamically with deviceTierService updates while preserving actual renderer DPR on uPixelRatio', async () => {
    const budgetSpy = vi.spyOn(deviceTierService, 'getDeviceTierBudget').mockReturnValue(makeTierBudget('tier3'));

    const renderer = await ReactThreeTest.create(
      <SpatialFrameProvider frame={MACRO_GALAXY_FRAME} focusPoint={[0, 0, 0]}>
        <RelativeVolumetricLayer
          discField={discField}
          localField={localField}
          discOuterCutoffKpc={16.5}
          galacticCenterKpc={galacticCenterKpc}
        />
      </SpatialFrameProvider>,
      { dpr: 2 },
    );

    const mesh = renderer.scene.find((node) => node.type === 'Mesh').instance as THREE.Mesh;
    const mat = mesh.material as THREE.ShaderMaterial;
    expect(mat.uniforms.uSteps.value).toBe(26);

    budgetSpy.mockReturnValue(makeTierBudget('tier1'));
    await ReactThreeTest.act(async () => {
      deviceTierService.registerWebGLGpuTelemetry({ gpuRenderer: 'Google SwiftShader' });
    });

    await renderer.advanceFrames(1, 0.016);
    expect(mat.uniforms.uSteps.value).toBe(16);
    expect(mat.uniforms.uPixelRatio.value).toBe(2);

    await renderer.unmount();
  });

  it('dirty-checks focusPoint before sampleGalaxyFieldTrilinear and updates model matrices & instrumentFade', async () => {
    const sampleSpy = vi.spyOn(galaxyFieldCodec, 'sampleGalaxyFieldTrilinear');

    const renderer = await ReactThreeTest.create(
      <SpatialFrameProvider frame={MACRO_GALAXY_FRAME} focusPoint={[6, 0, 0]}>
        <group scale={[2, 2, 2]}>
          <RelativeVolumetricLayer
            discField={discField}
            localField={localField}
            discOuterCutoffKpc={16.5}
            galacticCenterKpc={galacticCenterKpc}
          />
        </group>
      </SpatialFrameProvider>,
    );

    const mesh = renderer.scene.find((node) => node.type === 'Mesh').instance as THREE.Mesh;
    const mat = mesh.material as THREE.ShaderMaterial;

    setCrossScaleInstrumentFade(0.45);
    await renderer.advanceFrames(1, 0.016);
    expect(sampleSpy).toHaveBeenCalledTimes(1);
    expect(sampleSpy.mock.calls[0][0]).toBe(discField);
    expect(mat.uniforms.uInstrumentFade.value).toBeCloseTo(0.45);
    expect(mat.uniforms.uBaselineDensity.value).toBeGreaterThan(0);

    const invDet = (mat.uniforms.uInvModelMatrix.value as THREE.Matrix4).determinant();
    expect(invDet).toBeCloseTo(0.125); // 1 / 2^3 for group scale 2

    // Stationary focusPoint: must skip CPU trilinear sampling
    await renderer.advanceFrames(1, 0.016);
    expect(sampleSpy).toHaveBeenCalledTimes(1);

    // Move inside localField bounds: samples both discField and localField with distinct scratch objects
    await renderer.update(
      <SpatialFrameProvider frame={MACRO_GALAXY_FRAME} focusPoint={[0.1, 0.1, 0]}>
        <group scale={[2, 2, 2]}>
          <RelativeVolumetricLayer
            discField={discField}
            localField={localField}
            discOuterCutoffKpc={16.5}
            galacticCenterKpc={galacticCenterKpc}
          />
        </group>
      </SpatialFrameProvider>,
    );
    await renderer.advanceFrames(1, 0.016);
    expect(sampleSpy).toHaveBeenCalledTimes(3);
    expect(sampleSpy.mock.calls[1][0]).toBe(discField);
    expect(sampleSpy.mock.calls[2][0]).toBe(localField);
    expect(sampleSpy.mock.calls[1][4]).not.toBe(sampleSpy.mock.calls[2][4]);

    await renderer.unmount();
  });

  it('smoothstep-blends uBaselineDensity between localField and discField across the [0.82, 0.99] local edge zone without a step jump', async () => {
    const denseDisc = makeSyntheticField(
      4,
      4,
      4,
      [-10, -10, -2],
      [10, 10, 2],
      [1, 1, 1, 1],
      [255, 0, 0, 0],
    );
    const sparseLocal = makeSyntheticField(
      4,
      4,
      4,
      [-2, -2, -0.8],
      [2, 2, 0.8],
      [1, 1, 1, 1],
      [0, 0, 0, 0],
    );

    const renderer = await ReactThreeTest.create(
      <SpatialFrameProvider frame={MACRO_GALAXY_FRAME} focusPoint={[0, 0, 0]}>
        <RelativeVolumetricLayer
          discField={denseDisc}
          localField={sparseLocal}
          discOuterCutoffKpc={16.5}
          galacticCenterKpc={galacticCenterKpc}
        />
      </SpatialFrameProvider>,
    );

    const mesh = renderer.scene.find((node) => node.type === 'Mesh').instance as THREE.Mesh;
    const mat = mesh.material as THREE.ShaderMaterial;

    // Interior (edgeMax = 0 <= 0.82): pure localField -> 0
    await renderer.advanceFrames(1, 0.016);
    expect(mat.uniforms.uBaselineDensity.value).toBeCloseTo(0, 5);

    // Mid-edge band (x = 1.81 -> edgeMax = 0.905): smoothstep(0.82, 0.99, 0.905) = 0.5
    await renderer.update(
      <SpatialFrameProvider frame={MACRO_GALAXY_FRAME} focusPoint={[1.81, 0, 0]}>
        <RelativeVolumetricLayer
          discField={denseDisc}
          localField={sparseLocal}
          discOuterCutoffKpc={16.5}
          galacticCenterKpc={galacticCenterKpc}
        />
      </SpatialFrameProvider>,
    );
    await renderer.advanceFrames(1, 0.016);
    expect(mat.uniforms.uBaselineDensity.value).toBeCloseTo(0.275, 4);

    // Boundary just inside (x = 1.99 -> edgeMax = 0.995 >= 0.99): 100% discField -> 0.55
    await renderer.update(
      <SpatialFrameProvider frame={MACRO_GALAXY_FRAME} focusPoint={[1.99, 0, 0]}>
        <RelativeVolumetricLayer
          discField={denseDisc}
          localField={sparseLocal}
          discOuterCutoffKpc={16.5}
          galacticCenterKpc={galacticCenterKpc}
        />
      </SpatialFrameProvider>,
    );
    await renderer.advanceFrames(1, 0.016);
    expect(mat.uniforms.uBaselineDensity.value).toBeCloseTo(0.55, 5);

    // Just outside (x = 2.01): matches boundary continuously
    await renderer.update(
      <SpatialFrameProvider frame={MACRO_GALAXY_FRAME} focusPoint={[2.01, 0, 0]}>
        <RelativeVolumetricLayer
          discField={denseDisc}
          localField={sparseLocal}
          discOuterCutoffKpc={16.5}
          galacticCenterKpc={galacticCenterKpc}
        />
      </SpatialFrameProvider>,
    );
    await renderer.advanceFrames(1, 0.016);
    expect(mat.uniforms.uBaselineDensity.value).toBeCloseTo(0.55, 5);

    await renderer.unmount();
  });

  it('disposes BoxGeometry, ShaderMaterial, and both Data3DTextures on unmount', async () => {
    const renderer = await ReactThreeTest.create(
      <SpatialFrameProvider frame={MACRO_GALAXY_FRAME} focusPoint={[0, 0, 0]}>
        <RelativeVolumetricLayer
          discField={discField}
          localField={localField}
          discOuterCutoffKpc={16.5}
          galacticCenterKpc={galacticCenterKpc}
        />
      </SpatialFrameProvider>,
    );

    const mesh = renderer.scene.find((node) => node.type === 'Mesh').instance as THREE.Mesh;
    const geom = mesh.geometry as THREE.BoxGeometry;
    const mat = mesh.material as THREE.ShaderMaterial;
    const discTex = mat.uniforms.uDiscFieldTex.value as THREE.Data3DTexture;
    const localTex = mat.uniforms.uLocalFieldTex.value as THREE.Data3DTexture;

    const geomDispose = vi.spyOn(geom, 'dispose');
    const matDispose = vi.spyOn(mat, 'dispose');
    const discDispose = vi.spyOn(discTex, 'dispose');
    const localDispose = vi.spyOn(localTex, 'dispose');

    await renderer.unmount();

    expect(geomDispose).toHaveBeenCalledTimes(1);
    expect(matDispose).toHaveBeenCalledTimes(1);
    expect(discDispose).toHaveBeenCalledTimes(1);
    expect(localDispose).toHaveBeenCalledTimes(1);
  });
});
