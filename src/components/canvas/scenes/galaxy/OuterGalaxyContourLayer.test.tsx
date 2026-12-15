import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import ReactThreeTest from '@react-three/test-renderer';
import * as THREE from 'three';
import type { DecodedGalaxyField } from '../../../../types/galaxyField';
import * as galaxyFieldCodec from '../../../../utils/galaxyFieldCodec';
import { NOOP_RAYCAST } from '../../engineConfig';
import { SpatialFrameProvider } from '../../instrument/SpatialFrameProvider';
import {
  resetCrossScaleInstrumentFade,
  setCrossScaleInstrumentFade,
} from '../../instrument/crossScaleFadeState';
import { MACRO_GALAXY_FRAME } from '../../../../config/referenceFrames';
import { useThreeTokenStore } from '../../../../stores/useThreeTokenStore';
import {
  OUTER_CONTOUR_FRAGMENT_SHADER,
  OUTER_CONTOUR_VERTEX_SHADER,
  createOuterContourMaterial,
} from './galaxyContourShaders';
import { OuterGalaxyContourLayer } from './OuterGalaxyContourLayer';

function makeSyntheticField(
  nx: number,
  ny: number,
  nz: number,
  boundsMin: readonly [number, number, number],
  boundsMax: readonly [number, number, number],
  channelScales: readonly [number, number, number, number],
): DecodedGalaxyField {
  const data = new Uint8Array(nx * ny * nz * 4);
  for (let i = 0; i < data.length; i += 4) {
    data[i] = 160;
    data[i + 1] = 80;
    data[i + 2] = 60;
    data[i + 3] = 20;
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

describe('galaxyContourShaders', () => {
  it('creates a ShaderMaterial with smooth Catmull-Rom texelFetch isoline uniforms', () => {
    const mat = createOuterContourMaterial();
    expect(mat).toBeInstanceOf(THREE.ShaderMaterial);
    expect(mat.transparent).toBe(true);
    expect(mat.depthWrite).toBe(false);
    expect(mat.side).toBe(THREE.DoubleSide);

    expect(mat.uniforms.uGlobalTex.value).toBeNull();
    expect(mat.uniforms.uLocalTex.value).toBeNull();
    expect(mat.uniforms.uGlobalBounds.value).toBeInstanceOf(THREE.Vector4);
    expect(mat.uniforms.uLocalBounds.value).toBeInstanceOf(THREE.Vector4);
    expect(mat.uniforms.uPlaneCenter.value).toBeInstanceOf(THREE.Vector2);
    expect(mat.uniforms.uGalacticCenter.value).toBeInstanceOf(THREE.Vector2);
    expect(mat.uniforms.uDiscOuterCutoffKpc.value).toBeGreaterThan(0);
    expect(mat.uniforms.uFocusTarget.value).toBeInstanceOf(THREE.Vector3);
    expect(mat.uniforms.uInstrumentFade.value).toBe(1);

    expect(OUTER_CONTOUR_VERTEX_SHADER).toContain('vWorldPos');
    expect(OUTER_CONTOUR_VERTEX_SHADER).toContain('vGalaxyPos');
    expect(OUTER_CONTOUR_FRAGMENT_SHADER).toContain('texelFetch');
    expect(OUTER_CONTOUR_FRAGMENT_SHADER).toContain('catmullRomWeights');
    expect(OUTER_CONTOUR_FRAGMENT_SHADER).toContain('fwidth');
    expect(OUTER_CONTOUR_FRAGMENT_SHADER).toContain('0.16');
    expect(OUTER_CONTOUR_FRAGMENT_SHADER).toContain('0.34');
    expect(OUTER_CONTOUR_FRAGMENT_SHADER).toContain('0.56');
    expect(OUTER_CONTOUR_FRAGMENT_SHADER).toContain('0.82');
    expect(OUTER_CONTOUR_FRAGMENT_SHADER).toContain('0.42');
    expect(OUTER_CONTOUR_FRAGMENT_SHADER).toContain('uDiscOuterCutoffKpc');
    expect(OUTER_CONTOUR_FRAGMENT_SHADER).toContain('uInstrumentFade');

    mat.dispose();
  });
});

describe('OuterGalaxyContourLayer', () => {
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
      [1.0, 1.2, 0.8, 0.9],
    );
    localField = makeSyntheticField(
      4,
      4,
      4,
      [-2, -2, -0.8],
      [2, 2, 0.8],
      [0.9, 0.1, 0.7, 0.94],
    );
    useThreeTokenStore.getState().resetTokens();
    resetCrossScaleInstrumentFade();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    resetCrossScaleInstrumentFade();
    useThreeTokenStore.getState().resetTokens();
  });

  it('extracts Z=0 midplane slices once into FloatType NearestFilter DataTextures at z=0.003 with NOOP_RAYCAST', async () => {
    const sliceSpy = vi.spyOn(galaxyFieldCodec, 'extractMidplaneSlice');

    const renderer = await ReactThreeTest.create(
      <SpatialFrameProvider frame={MACRO_GALAXY_FRAME} focusPoint={[0, 0, 0]}>
        <OuterGalaxyContourLayer
          discField={discField}
          localField={localField}
          discOuterCutoffKpc={16.5}
          galacticCenterKpc={galacticCenterKpc}
        />
      </SpatialFrameProvider>,
    );

    expect(sliceSpy).toHaveBeenCalledTimes(2);
    expect(sliceSpy).toHaveBeenNthCalledWith(1, discField, 0);
    expect(sliceSpy).toHaveBeenNthCalledWith(2, localField, 0);

    const meshNode = renderer.scene.find((node) => node.type === 'Mesh');
    expect(meshNode.props.raycast).toBe(NOOP_RAYCAST);

    const mesh = meshNode.instance as THREE.Mesh;
    expect(mesh.position.x).toBeCloseTo(8.25);
    expect(mesh.position.y).toBeCloseTo(0);
    expect(mesh.position.z).toBeCloseTo(0.003);

    const mat = mesh.material as THREE.ShaderMaterial;
    const globalTex = mat.uniforms.uGlobalTex.value as THREE.DataTexture;
    const localTex = mat.uniforms.uLocalTex.value as THREE.DataTexture;

    expect(globalTex).toBeInstanceOf(THREE.DataTexture);
    expect(localTex).toBeInstanceOf(THREE.DataTexture);
    expect(globalTex.format).toBe(THREE.RGBAFormat);
    expect(globalTex.type).toBe(THREE.FloatType);
    expect(globalTex.minFilter).toBe(THREE.NearestFilter);
    expect(globalTex.magFilter).toBe(THREE.NearestFilter);
    expect(localTex.type).toBe(THREE.FloatType);
    expect(localTex.minFilter).toBe(THREE.NearestFilter);

    expect((mat.uniforms.uGlobalBounds.value as THREE.Vector4).toArray()).toEqual([-10, 26.5, -19, 19]);
    expect((mat.uniforms.uLocalBounds.value as THREE.Vector4).toArray()).toEqual([-2, 2, -2, 2]);
    expect(mat.uniforms.uDiscOuterCutoffKpc.value).toBeCloseTo(16.5);

    // Re-render with identical fields does not re-extract slices
    await renderer.update(
      <SpatialFrameProvider frame={MACRO_GALAXY_FRAME} focusPoint={[0, 0, 0]}>
        <OuterGalaxyContourLayer
          discField={discField}
          localField={localField}
          discOuterCutoffKpc={16.5}
          galacticCenterKpc={galacticCenterKpc}
        />
      </SpatialFrameProvider>,
    );
    expect(sliceSpy).toHaveBeenCalledTimes(2);

    await renderer.unmount();
  });

  it('updates atomic colour tokens and frame uniforms (focusPoint, apertureRadius, instrumentFade)', async () => {
    const renderer = await ReactThreeTest.create(
      <SpatialFrameProvider frame={MACRO_GALAXY_FRAME} focusPoint={[1, 2, 0]}>
        <OuterGalaxyContourLayer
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
        gridPrimaryColor: '#224466',
        categoryOrbit: '#88aacc',
      });
    });

    await renderer.update(
      <SpatialFrameProvider frame={MACRO_GALAXY_FRAME} focusPoint={[1, 2, 0]}>
        <OuterGalaxyContourLayer
          discField={discField}
          localField={localField}
          discOuterCutoffKpc={16.5}
          galacticCenterKpc={galacticCenterKpc}
        />
      </SpatialFrameProvider>,
    );

    expect(mesh.material).toBe(mat);
    expect((mat.uniforms.uArmColor.value as THREE.Color).getHexString()).toBe('224466');
    expect((mat.uniforms.uBubbleColor.value as THREE.Color).getHexString()).toBe('88aacc');

    setCrossScaleInstrumentFade(0.25);
    await renderer.advanceFrames(1, 0.016);
    expect(mat.uniforms.uInstrumentFade.value).toBeCloseTo(0.25);
    expect((mat.uniforms.uFocusTarget.value as THREE.Vector3).toArray()).toEqual([1, 2, 0]);
    expect(mat.uniforms.uApertureRadius.value).toBeGreaterThan(0);

    await renderer.unmount();
  });

  it('disposes PlaneGeometry, ShaderMaterial, and both DataTextures on unmount', async () => {
    const renderer = await ReactThreeTest.create(
      <SpatialFrameProvider frame={MACRO_GALAXY_FRAME} focusPoint={[0, 0, 0]}>
        <OuterGalaxyContourLayer
          discField={discField}
          localField={localField}
          discOuterCutoffKpc={16.5}
          galacticCenterKpc={galacticCenterKpc}
        />
      </SpatialFrameProvider>,
    );

    const mesh = renderer.scene.find((node) => node.type === 'Mesh').instance as THREE.Mesh;
    const geom = mesh.geometry as THREE.PlaneGeometry;
    const mat = mesh.material as THREE.ShaderMaterial;
    const globalTex = mat.uniforms.uGlobalTex.value as THREE.DataTexture;
    const localTex = mat.uniforms.uLocalTex.value as THREE.DataTexture;

    const geomDispose = vi.spyOn(geom, 'dispose');
    const matDispose = vi.spyOn(mat, 'dispose');
    const globalDispose = vi.spyOn(globalTex, 'dispose');
    const localDispose = vi.spyOn(localTex, 'dispose');

    await renderer.unmount();

    expect(geomDispose).toHaveBeenCalledTimes(1);
    expect(matDispose).toHaveBeenCalledTimes(1);
    expect(globalDispose).toHaveBeenCalledTimes(1);
    expect(localDispose).toHaveBeenCalledTimes(1);
  });
});
