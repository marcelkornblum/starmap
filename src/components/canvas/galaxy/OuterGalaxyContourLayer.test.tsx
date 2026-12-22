import React, { useLayoutEffect } from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import ReactThreeTest from '@react-three/test-renderer';
import { useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { OuterGalaxyContourLayer } from './OuterGalaxyContourLayer';
import { SpatialFrameProvider } from '../instrument/SpatialFrameProvider';
import {
  GALACTIC_DISC_RADIUS_PC,
  GALAXY_CONFIDENCE_CANDIDATE,
  GALAXY_CONFIDENCE_SOLID_THRESHOLD,
} from '../../../config/galacticConstants';
import { GALACTIC_FRAME, MACRO_GALAXY_FRAME } from '../../../config/referenceFrames';
import { extractMidplaneSlice } from '../../../utils/galaxyFieldCodec';
import {
  registerWebGLGpuTelemetry,
  resetDeviceTierRuntimeState,
} from '../../../services/deviceTierService';
import { NOOP_RAYCAST } from '../engineConfig';
import { useThreeTokenStore } from '../../../stores/useThreeTokenStore';
import {
  clearDataManifestCache,
} from '../../../data/dataManifestRepository';
import {
  clearGalaxyRepositoryCache,
} from '../../../data/galaxyRepository';
import {
  GALAXY_FIELD_FLAG_SYMMETRIC_MIDPLANE,
  GALAXY_SOURCE_BIT_GAIA_DR3_STAR_GRID,
  type GalaxyFieldPayload,
} from '../../../utils/galaxyFieldCodec';
import {
  OUTER_GALAXY_CONTOUR_FRAGMENT_SHADER,
  OUTER_GALAXY_CONTOUR_VERTEX_SHADER,
  createEmptyDataTexture,
  createOuterGalaxyContourMaterial,
} from '../materials/outerGalaxyContourShaders';
import { CONTOUR_ISOLINE_GLSL } from '../materials/volumetricPatternGlsl';

function createMacroField(
  bounds: GalaxyFieldPayload['bounds'],
  dims: GalaxyFieldPayload['dims'],
  rgba: readonly [number, number, number, number],
): GalaxyFieldPayload {
  const voxels = new Uint8Array(dims.nx * dims.ny * dims.nz * 4);
  for (let i = 0; i < voxels.length; i += 4) {
    voxels[i] = rgba[0];
    voxels[i + 1] = rgba[1];
    voxels[i + 2] = rgba[2];
    voxels[i + 3] = rgba[3];
  }
  return {
    version: 3,
    channels: 4,
    flags: GALAXY_FIELD_FLAG_SYMMETRIC_MIDPLANE,
    dims,
    bounds,
    sourceDigestBitmask: GALAXY_SOURCE_BIT_GAIA_DR3_STAR_GRID,
    payloadCrc32: 0x05060708,
    voxels,
  };
}

describe('OuterGalaxyContourLayer', () => {
  beforeEach(() => {
    clearGalaxyRepositoryCache();
    clearDataManifestCache();
    useThreeTokenStore.getState().resetTokens();
    resetDeviceTierRuntimeState();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    clearGalaxyRepositoryCache();
    clearDataManifestCache();
    useThreeTokenStore.getState().resetTokens();
    resetDeviceTierRuntimeState();
  });

  it('declares all outer contour uniforms and implements aperture discard, 4 isolines, cavity contour, stepped fill, and disc edge fade', () => {
    const dummyTex = createEmptyDataTexture();
    const mat = createOuterGalaxyContourMaterial(dummyTex);
    const combined = `${OUTER_GALAXY_CONTOUR_VERTEX_SHADER}\n${OUTER_GALAXY_CONTOUR_FRAGMENT_SHADER}`;

    const expectedTypes: Record<string, string> = {
      uMidplaneTex: 'sampler2D',
      uHasSlice: 'float',
      uInvModelMatrix: 'mat4',
      uBoundsMin: 'vec2',
      uBoundsMax: 'vec2',
      uGalacticCenterXY: 'vec2',
      uFocusTarget: 'vec3',
      uApertureRadius: 'float',
      uPixelRatio: 'float',
      uInstrumentFade: 'float',
      uOpacity: 'float',
      uGridPrimaryColor: 'vec3',
      uGridSecondaryColor: 'vec3',
      uBearingCoreColor: 'vec3',
      uCategoryOrbit: 'vec3',
    };

    for (const key of Object.keys(mat.uniforms)) {
      const glslType = expectedTypes[key];
      expect(glslType).toBeDefined();
      expect(combined).toMatch(new RegExp(`uniform\\s+${glslType}\\s+${key}\\b`));
    }

    expect(OUTER_GALAXY_CONTOUR_FRAGMENT_SHADER).toContain('0.94 *');
    expect(OUTER_GALAXY_CONTOUR_FRAGMENT_SHADER).toContain('1.10 *');
    expect(OUTER_GALAXY_CONTOUR_FRAGMENT_SHADER).toContain('0.16');
    expect(OUTER_GALAXY_CONTOUR_FRAGMENT_SHADER).toContain('0.34');
    expect(OUTER_GALAXY_CONTOUR_FRAGMENT_SHADER).toContain('0.55');
    expect(OUTER_GALAXY_CONTOUR_FRAGMENT_SHADER).toContain('0.56');
    expect(OUTER_GALAXY_CONTOUR_FRAGMENT_SHADER).toContain('0.76');
    expect(OUTER_GALAXY_CONTOUR_FRAGMENT_SHADER).toContain('0.82');
    expect(OUTER_GALAXY_CONTOUR_FRAGMENT_SHADER).toContain('0.92');
    expect(OUTER_GALAXY_CONTOUR_FRAGMENT_SHADER).toContain('0.42');
    expect(OUTER_GALAXY_CONTOUR_FRAGMENT_SHADER).toContain('0.055');
    expect(OUTER_GALAXY_CONTOUR_FRAGMENT_SHADER).toContain('0.38');
    expect(OUTER_GALAXY_CONTOUR_FRAGMENT_SHADER).toContain('0.72');
    expect(OUTER_GALAXY_CONTOUR_FRAGMENT_SHADER).toContain('0.58');
    expect(OUTER_GALAXY_CONTOUR_FRAGMENT_SHADER).toContain('uBearingCoreColor');
    expect(OUTER_GALAXY_CONTOUR_FRAGMENT_SHADER).toContain('smoothstep(0.35, 1.15, dist)');
    expect(OUTER_GALAXY_CONTOUR_FRAGMENT_SHADER).toContain('smoothstep(15200.0, 17600.0, rGc)');
    const expectedCutoffSq = (GALACTIC_DISC_RADIUS_PC ** 2).toFixed(2);
    expect(OUTER_GALAXY_CONTOUR_FRAGMENT_SHADER).toContain(
      `#define CONTOUR_DISC_CUTOFF_RADIUS_SQ ${expectedCutoffSq}`,
    );
    expect(OUTER_GALAXY_CONTOUR_FRAGMENT_SHADER).not.toContain('17.8 * 17.8');
    expect(CONTOUR_ISOLINE_GLSL).toContain(
      `#define GALAXY_CONFIDENCE_SOLID_THRESHOLD ${GALAXY_CONFIDENCE_SOLID_THRESHOLD.toFixed(3)}`,
    );
    expect(CONTOUR_ISOLINE_GLSL).not.toContain('confidence >= 0.85');

    dummyTex.dispose();
    mat.dispose();
  });

  it('extracts a 256x256 Z=0 midplane DataTexture from macroField prop, attaches NOOP_RAYCAST, and disposes resources on unmount', async () => {
    const macro = createMacroField(
      { xMin: -25_000, xMax: 25_000, yMin: -25_000, yMax: 25_000, zMin: -1_500, zMax: 1_500 },
      { nx: 4, ny: 4, nz: 3 },
      [128, 64, 110, GALAXY_CONFIDENCE_CANDIDATE],
    );

    const renderer = await ReactThreeTest.create(
      <SpatialFrameProvider frame={GALACTIC_FRAME}>
        <OuterGalaxyContourLayer macroField={macro} />
      </SpatialFrameProvider>,
    );

    const meshNode = renderer.scene.find((node) => node.props.name === 'galaxy-outer-contour-layer');
    expect(meshNode.props.raycast).toBe(NOOP_RAYCAST);

    const mesh = meshNode.instance as THREE.Mesh;
    expect(mesh.visible).toBe(true);
    expect(mesh.geometry).toBeInstanceOf(THREE.PlaneGeometry);
    expect(mesh.position.z).toBe(0);
    expect(mesh.scale.x).toBeCloseTo(50_000);
    expect(mesh.scale.y).toBeCloseTo(50_000);

    const mat = mesh.material as THREE.ShaderMaterial;
    expect(mat.transparent).toBe(true);
    expect(mat.depthWrite).toBe(false);
    expect(mat.side).toBe(THREE.DoubleSide);
    expect(mat.uniforms.uHasSlice.value).toBe(1);

    const galCenter = mat.uniforms.uGalacticCenterXY.value as THREE.Vector2;
    expect(galCenter.x).toBeCloseTo(8_178);
    expect(galCenter.y).toBe(0);

    const tex = mat.uniforms.uMidplaneTex.value as THREE.DataTexture;
    expect(tex).toBeInstanceOf(THREE.DataTexture);
    expect(tex.format).toBe(THREE.RGBAFormat);
    expect(tex.type).toBe(THREE.UnsignedByteType);
    expect(tex.minFilter).toBe(THREE.LinearFilter);
    expect(tex.magFilter).toBe(THREE.LinearFilter);
    expect(tex.image.width).toBe(256);
    expect(tex.image.height).toBe(256);

    await renderer.advanceFrames(1, 0.016);
    expect(mat.uniforms.uApertureRadius.value).toBeGreaterThan(0);
    expect(mat.uniforms.uPixelRatio.value).toBeGreaterThanOrEqual(1);

    const geomDisposeSpy = vi.spyOn(mesh.geometry, 'dispose');
    const matDisposeSpy = vi.spyOn(mat, 'dispose');
    const texDisposeSpy = vi.spyOn(tex, 'dispose');

    await renderer.unmount();
    expect(geomDisposeSpy).toHaveBeenCalledTimes(1);
    expect(matDisposeSpy).toHaveBeenCalledTimes(1);
    expect(texDisposeSpy).toHaveBeenCalledTimes(1);
  });

  it('applies asynchronously supplied macroField prop, disposes replaced texture, and updates token colours in-place', async () => {
    const macro = createMacroField(
      { xMin: -10_000, xMax: 26_500, yMin: -19_000, yMax: 19_000, zMin: -1_500, zMax: 1_500 },
      { nx: 2, ny: 2, nz: 2 },
      [115, 115, 115, 115],
    );

    const renderer = await ReactThreeTest.create(
      <SpatialFrameProvider frame={GALACTIC_FRAME}>
        <OuterGalaxyContourLayer />
      </SpatialFrameProvider>,
    );

    const mesh = renderer.scene.find((node) => node.props.name === 'galaxy-outer-contour-layer').instance as THREE.Mesh;
    const mat = mesh.material as THREE.ShaderMaterial;
    const initialVersion = mat.version;
    expect(mesh.visible).toBe(false);
    expect(mat.uniforms.uHasSlice.value).toBe(0);

    await ReactThreeTest.act(async () => {
      await renderer.update(
        <SpatialFrameProvider frame={GALACTIC_FRAME}>
          <OuterGalaxyContourLayer macroField={macro} />
        </SpatialFrameProvider>,
      );
    });

    expect(mesh.visible).toBe(true);
    expect(mat.uniforms.uHasSlice.value).toBe(1);
    expect(mesh.position.x).toBeCloseTo(8_250);
    expect(mesh.scale.x).toBeCloseTo(36_500);
    expect(mesh.scale.y).toBeCloseTo(38_000);

    await ReactThreeTest.act(async () => {
      const currentTokens = useThreeTokenStore.getState().tokens;
      useThreeTokenStore.getState().setTokens({
        ...currentTokens,
        gridPrimaryColor: '#22cc88',
        gridSecondaryColor: '#336677',
        bearingCoreColor: '#eab308',
        categoryOrbit: '#8866dd',
      });
    });

    await renderer.advanceFrames(1, 0.016);
    expect(mesh.material).toBe(mat);
    expect(mat.version).toBe(initialVersion);
    expect((mat.uniforms.uGridPrimaryColor.value as THREE.Color).getHexString()).toBe('22cc88');
    expect((mat.uniforms.uGridSecondaryColor.value as THREE.Color).getHexString()).toBe('336677');
    const bearingCoreUniform = mat.uniforms.uBearingCoreColor?.value;
    expect(bearingCoreUniform).toBeInstanceOf(THREE.Color);
    if (bearingCoreUniform instanceof THREE.Color) {
      expect(bearingCoreUniform.getHexString()).toBe('eab308');
    }
    expect((mat.uniforms.uCategoryOrbit.value as THREE.Color).getHexString()).toBe('8866dd');

    await renderer.unmount();
  });

  it('survives React.StrictMode double-mount cleanly and preserves loaded GALX bounds when opacity updates or invalidate changes', async () => {
    const disposedObjects = new Set<unknown>();
    const origGeomDispose = THREE.PlaneGeometry.prototype.dispose;
    const origMatDispose = THREE.ShaderMaterial.prototype.dispose;
    const origTexDispose = THREE.DataTexture.prototype.dispose;
    const geomProtoSpy = vi
      .spyOn(THREE.PlaneGeometry.prototype, 'dispose')
      .mockImplementation(function (this: THREE.PlaneGeometry) {
        disposedObjects.add(this);
        return origGeomDispose.call(this);
      });
    const matProtoSpy = vi
      .spyOn(THREE.ShaderMaterial.prototype, 'dispose')
      .mockImplementation(function (this: THREE.ShaderMaterial) {
        disposedObjects.add(this);
        return origMatDispose.call(this);
      });
    const texProtoSpy = vi
      .spyOn(THREE.DataTexture.prototype, 'dispose')
      .mockImplementation(function (this: THREE.DataTexture) {
        disposedObjects.add(this);
        return origTexDispose.call(this);
      });

    const macro = createMacroField(
      { xMin: -10_000, xMax: 26_500, yMin: -19_000, yMax: 19_000, zMin: -1_500, zMax: 1_500 },
      { nx: 4, ny: 4, nz: 3 },
      [130, 70, 105, GALAXY_CONFIDENCE_CANDIDATE],
    );

    let setStoreState: ((partial: { invalidate: () => void }) => void) | undefined;
    const CaptureSet: React.FC = () => {
      const set = useThree((s) => s.set);
      useLayoutEffect(() => {
        setStoreState = set as unknown as (partial: { invalidate: () => void }) => void;
      }, [set]);
      return null;
    };

    const renderer = await ReactThreeTest.create(
      <React.StrictMode>
        <SpatialFrameProvider frame={GALACTIC_FRAME}>
          <CaptureSet />
          <OuterGalaxyContourLayer opacity={0.65} macroField={macro} />
        </SpatialFrameProvider>
      </React.StrictMode>,
    );

    geomProtoSpy.mockRestore();
    matProtoSpy.mockRestore();
    texProtoSpy.mockRestore();

    const meshNode = renderer.scene.find((node) => node.props.name === 'galaxy-outer-contour-layer');
    expect(meshNode.props.position).toBeUndefined();
    expect(meshNode.props.scale).toBeUndefined();
    const mesh = meshNode.instance as THREE.Mesh;
    const mat = mesh.material as THREE.ShaderMaterial;
    const midplaneTex = mat.uniforms.uMidplaneTex.value as THREE.DataTexture;

    expect(disposedObjects.has(mesh.geometry)).toBe(false);
    expect(disposedObjects.has(mat)).toBe(false);
    expect(disposedObjects.has(midplaneTex)).toBe(false);

    expect(mesh.geometry).toBeInstanceOf(THREE.PlaneGeometry);
    expect(mat.uniforms.uHasSlice.value).toBe(1);
    expect(mat.uniforms.uOpacity.value).toBeCloseTo(0.65);
    expect(mesh.position.x).toBeCloseTo(8_250);
    expect(mesh.scale.x).toBeCloseTo(36_500);
    expect(mesh.scale.y).toBeCloseTo(38_000);

    const geomDisposeSpy = vi.spyOn(mesh.geometry, 'dispose');
    const matDisposeSpy = vi.spyOn(mat, 'dispose');
    const texDisposeSpy = vi.spyOn(midplaneTex, 'dispose');

    const nextInvalidate = vi.fn();
    await ReactThreeTest.act(async () => {
      setStoreState?.({ invalidate: nextInvalidate });
    });

    await ReactThreeTest.act(async () => {
      await renderer.update(
        <React.StrictMode>
          <SpatialFrameProvider frame={GALACTIC_FRAME}>
            <CaptureSet />
            <OuterGalaxyContourLayer opacity={0.35} macroField={macro} />
          </SpatialFrameProvider>
        </React.StrictMode>,
      );
    });

    expect(nextInvalidate).toHaveBeenCalled();
    expect(mat.uniforms.uOpacity.value).toBeCloseTo(0.35);
    expect(mesh.position.x).toBeCloseTo(8_250);
    expect(mesh.scale.x).toBeCloseTo(36_500);
    expect(mesh.scale.y).toBeCloseTo(38_000);
    expect(geomDisposeSpy).not.toHaveBeenCalled();
    expect(matDisposeSpy).not.toHaveBeenCalled();
    expect(texDisposeSpy).not.toHaveBeenCalled();

    await renderer.unmount();
    expect(geomDisposeSpy).toHaveBeenCalledTimes(1);
    expect(matDisposeSpy).toHaveBeenCalledTimes(1);
    expect(texDisposeSpy).toHaveBeenCalledTimes(1);
  });

  it('uses NearestFilter, CONSTRAINED_CONTOUR_GPU define, and 35700x35700 clamped bounds when SwiftShader GPU telemetry is registered', async () => {
    registerWebGLGpuTelemetry({ gpuRenderer: 'Google SwiftShader' });
    const macro = createMacroField(
      { xMin: -25_000, xMax: 27_000, yMin: -25_000, yMax: 25_000, zMin: -1_500, zMax: 1_500 },
      { nx: 4, ny: 4, nz: 3 },
      [128, 64, 110, GALAXY_CONFIDENCE_CANDIDATE],
    );

    const renderer = await ReactThreeTest.create(
      <SpatialFrameProvider frame={GALACTIC_FRAME}>
        <OuterGalaxyContourLayer macroField={macro} />
      </SpatialFrameProvider>,
    );

    const mesh = renderer.scene.find((node) => node.props.name === 'galaxy-outer-contour-layer')
      .instance as THREE.Mesh;
    const mat = mesh.material as THREE.ShaderMaterial;
    const tex = mat.uniforms.uMidplaneTex.value as THREE.DataTexture;

    expect(tex.minFilter).toBe(THREE.NearestFilter);
    expect(tex.magFilter).toBe(THREE.NearestFilter);
    expect(mat.defines?.CONSTRAINED_CONTOUR_GPU).toBe(1);
    expect(mesh.position.x).toBeCloseTo(8_178);
    expect(mesh.position.y).toBeCloseTo(0);
    expect(mesh.scale.x).toBeCloseTo(35_700);
    expect(mesh.scale.y).toBeCloseTo(35_700);

    await renderer.unmount();
  });

  it('inverts parent worldUnitsPerPc scale under MACRO_GALAXY_FRAME and syncs/clears midplaneSlice uniforms', async () => {
    const macro = createMacroField(
      { xMin: -10_000, xMax: 26_000, yMin: -18_000, yMax: 18_000, zMin: -1_500, zMax: 1_500 },
      { nx: 4, ny: 4, nz: 3 },
      [140, 80, 120, GALAXY_CONFIDENCE_SOLID_THRESHOLD],
    );
    const slice = extractMidplaneSlice(macro);
    const SyncMacroCamera: React.FC = () => {
      const camera = useThree((s) => s.camera);
      useLayoutEffect(() => {
        camera.position.set(...MACRO_GALAXY_FRAME.camera.defaultPosition);
      }, [camera]);
      return null;
    };

    const renderer = await ReactThreeTest.create(
      <SpatialFrameProvider
        frame={MACRO_GALAXY_FRAME}
        focusPoint={MACRO_GALAXY_FRAME.camera.defaultTarget}
        lockToFocusPoint={false}
      >
        <SyncMacroCamera />
        <group scale={MACRO_GALAXY_FRAME.worldUnitsPerPc}>
          <OuterGalaxyContourLayer midplaneSlice={slice} />
        </group>
      </SpatialFrameProvider>,
    );

    const mesh = renderer.scene.find((node) => node.props.name === 'galaxy-outer-contour-layer')
      .instance as THREE.Mesh;
    const mat = mesh.material as THREE.ShaderMaterial;

    await renderer.advanceFrames(1, 0.016);

    const inv = (mat.uniforms.uInvModelMatrix.value as THREE.Matrix4).elements;
    expect(inv[0]).toBeCloseTo(1 / MACRO_GALAXY_FRAME.worldUnitsPerPc, 3);
    expect(inv[5]).toBeCloseTo(1 / MACRO_GALAXY_FRAME.worldUnitsPerPc, 3);
    expect(inv[10]).toBeCloseTo(1 / MACRO_GALAXY_FRAME.worldUnitsPerPc, 3);
    expect(mat.uniforms.uHasSlice.value).toBe(1);
    expect(mat.uniforms.uApertureRadius.value).toBeGreaterThan(0);
    expect((mat.uniforms.uFocusTarget.value as THREE.Vector3).x).toBeCloseTo(
      MACRO_GALAXY_FRAME.camera.defaultTarget[0] / MACRO_GALAXY_FRAME.worldUnitsPerPc,
      1,
    );

    await ReactThreeTest.act(async () => {
      await renderer.update(
        <SpatialFrameProvider
          frame={MACRO_GALAXY_FRAME}
          focusPoint={MACRO_GALAXY_FRAME.camera.defaultTarget}
          lockToFocusPoint={false}
        >
          <SyncMacroCamera />
          <group scale={MACRO_GALAXY_FRAME.worldUnitsPerPc}>
            <OuterGalaxyContourLayer midplaneSlice={undefined} macroField={undefined} />
          </group>
        </SpatialFrameProvider>,
      );
    });

    expect(mat.uniforms.uHasSlice.value).toBe(0);
    expect(mesh.visible).toBe(false);

    await renderer.unmount();
  });
});
