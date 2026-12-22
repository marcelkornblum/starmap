import React, { useLayoutEffect } from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import ReactThreeTest from '@react-three/test-renderer';
import { useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { RelativeVolumetricLayer } from './RelativeVolumetricLayer';
import { SpatialFrameProvider } from '../instrument/SpatialFrameProvider';
import {
  GALACTIC_CENTRE_DISTANCE_PC,
  GALACTIC_VOLUMETRIC_CUTOFF_RADIUS_PC,
  GALAXY_CONFIDENCE_CANDIDATE,
  GALAXY_CONFIDENCE_CONFIRMED,
  PC_PER_KPC,
} from '../../../config/galacticConstants';
import { GALACTIC_FRAME } from '../../../config/referenceFrames';
import { NOOP_RAYCAST } from '../engineConfig';
import {
  classifyDeviceTier,
  registerWebGLGpuTelemetry,
  resetDeviceTierRuntimeState,
} from '../../../services/deviceTierService';
import { useThreeTokenStore } from '../../../stores/useThreeTokenStore';
import {
  clearDataManifestCache,
  seedDataManifest,
} from '../../../data/dataManifestRepository';
import {
  clearGalaxyRepositoryCache,
  LOCAL_GALAXY_FIELD_LOGICAL_PATH,
  MACRO_GALAXY_FIELD_LOGICAL_PATH,
  seedGalaxyFields,
} from '../../../data/galaxyRepository';
import {
  encodeGalaxyField,
  GALAXY_FIELD_FLAG_EMPIRICAL_INNER,
  GALAXY_FIELD_FLAG_SYMMETRIC_MIDPLANE,
  GALAXY_SOURCE_BIT_GAIA_DR3_STAR_GRID,
  type GalaxyFieldPayload,
} from '../../../utils/galaxyFieldCodec';
import {
  RELATIVE_VOLUMETRIC_FRAGMENT_SHADER,
  RELATIVE_VOLUMETRIC_VERTEX_SHADER,
  computeFocalBaselineDensity,
  createEmptyData3DTexture,
  createRelativeVolumetricMaterial,
} from '../materials/relativeVolumetricShaders';

function createSampleField(
  boundsKpc: GalaxyFieldPayload['boundsKpc'],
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
    version: 2,
    channels: 4,
    flags: GALAXY_FIELD_FLAG_SYMMETRIC_MIDPLANE | GALAXY_FIELD_FLAG_EMPIRICAL_INNER,
    dims,
    boundsKpc,
    sourceDigestBitmask: GALAXY_SOURCE_BIT_GAIA_DR3_STAR_GRID,
    payloadCrc32: 0x01020304,
    voxels,
  };
}

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  const buf = new ArrayBuffer(bytes.byteLength);
  new Uint8Array(buf).set(bytes);
  return buf;
}

describe('RelativeVolumetricLayer', () => {
  beforeEach(() => {
    resetDeviceTierRuntimeState();
    clearGalaxyRepositoryCache();
    clearDataManifestCache();
    useThreeTokenStore.getState().resetTokens();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    resetDeviceTierRuntimeState();
    clearGalaxyRepositoryCache();
    clearDataManifestCache();
    useThreeTokenStore.getState().resetTokens();
  });

  it('declares all uniforms in GLSL shaders and enforces visual-brief raymarch and stipple invariants', () => {
    const dummyMacro = createEmptyData3DTexture();
    const dummyLocal = createEmptyData3DTexture();
    const mat = createRelativeVolumetricMaterial(dummyMacro, dummyLocal);
    const combined = `${RELATIVE_VOLUMETRIC_VERTEX_SHADER}\n${RELATIVE_VOLUMETRIC_FRAGMENT_SHADER}`;

    const expectedTypes: Record<string, string> = {
      uMacroField: 'sampler3D',
      uLocalField: 'sampler3D',
      uHasMacroField: 'float',
      uHasLocalField: 'float',
      uMacroMin: 'vec3',
      uMacroMax: 'vec3',
      uLocalMin: 'vec3',
      uLocalMax: 'vec3',
      uZExag: 'float',
      uBaselineDensity: 'float',
      uFocusTarget: 'vec3',
      uApertureRadius: 'float',
      uGalacticCenterXY: 'vec2',
      uDiscCutoffRadiusSq: 'float',
      uCamDist: 'float',
      uPixelRatio: 'float',
      uRaymarchSteps: 'int',
      uWashRaymarchSteps: 'int',
      uInstrumentFade: 'float',
      uOpacity: 'float',
      uGridPrimaryColor: 'vec3',
      uGridSecondaryColor: 'vec3',
      uBearingCoreColor: 'vec3',
      uStateFocus: 'vec3',
      uCategoryPlanet: 'vec3',
      uCategoryOrbit: 'vec3',
    };

    for (const key of Object.keys(mat.uniforms)) {
      const glslType = expectedTypes[key];
      expect(glslType).toBeDefined();
      expect(combined).toMatch(new RegExp(`uniform\\s+${glslType}\\s+${key}\\b`));
    }

    expect(RELATIVE_VOLUMETRIC_FRAGMENT_SHADER).toContain('26');
    expect(RELATIVE_VOLUMETRIC_FRAGMENT_SHADER).toContain('mix(2.4, 28.0, zoomT)');
    expect(RELATIVE_VOLUMETRIC_FRAGMENT_SHADER).toContain('uZExag');
    expect(RELATIVE_VOLUMETRIC_FRAGMENT_SHADER).toContain(
      'mix(2.0, 1.5, smoothstep(0.35, 0.90, clamp(baselineDensity / 0.55, 0.0, 1.0)))',
    );
    expect(RELATIVE_VOLUMETRIC_FRAGMENT_SHADER).toContain('mix(0.62, 1.0, sqrt(zoomT))');
    expect(RELATIVE_VOLUMETRIC_FRAGMENT_SHADER).toContain('dotR = mix(0.45, 2.35, smoothstep(0.05, 0.92, intensity))');
    expect(RELATIVE_VOLUMETRIC_FRAGMENT_SHADER).toContain('0.13');
    expect(RELATIVE_VOLUMETRIC_FRAGMENT_SHADER).toContain('0.55');
    expect(RELATIVE_VOLUMETRIC_FRAGMENT_SHADER).toContain('computeStippleCellDistPx');
    expect(RELATIVE_VOLUMETRIC_FRAGMENT_SHADER).toContain('smoothstep(10.0, 16.0, uCamDist)');
    expect((mat.uniforms.uGalacticCenterXY.value as THREE.Vector2).x).toBeCloseTo(
      GALACTIC_CENTRE_DISTANCE_PC / PC_PER_KPC,
      6,
    );
    expect(mat.uniforms.uDiscCutoffRadiusSq.value).toBeCloseTo(
      (GALACTIC_VOLUMETRIC_CUTOFF_RADIUS_PC / PC_PER_KPC) ** 2,
      6,
    );

    dummyMacro.dispose();
    dummyLocal.dispose();
    mat.dispose();
  });

  it('computes focal baseline density cleanly from local inside localBounds and macro outside with zero allocations', () => {
    const macro = createSampleField(
      { xMin: -25, xMax: 25, yMin: -25, yMax: 25, zMin: -1.5, zMax: 1.5 },
      { nx: 4, ny: 4, nz: 3 },
      [51, 20, 0, GALAXY_CONFIDENCE_CANDIDATE],
    );
    const local = createSampleField(
      { xMin: -4, xMax: 4, yMin: -4, yMax: 4, zMin: -0.8, zMax: 0.8 },
      { nx: 4, ny: 4, nz: 4 },
      [153, 80, 0, GALAXY_CONFIDENCE_CONFIRMED],
    );
    const scratch = new Float32Array(4);

    expect(computeFocalBaselineDensity(undefined, undefined, 0, 0, 0, scratch)).toBe(0);
    expect(computeFocalBaselineDensity(macro, local, 0, 0, 0, scratch)).toBeCloseTo(153 / 255);
    expect(computeFocalBaselineDensity(macro, local, 12, 0, 0, scratch)).toBeCloseTo(51 / 255);
  });

  it('uploads cached macro and local GALX v2 fields into Data3DTextures, attaches NOOP_RAYCAST, and disposes resources on unmount', async () => {
    const macro = createSampleField(
      { xMin: -25, xMax: 25, yMin: -25, yMax: 25, zMin: -1.5, zMax: 1.5 },
      { nx: 4, ny: 4, nz: 3 },
      [110, 40, 20, GALAXY_CONFIDENCE_CANDIDATE],
    );
    const local = createSampleField(
      { xMin: -4, xMax: 4, yMin: -4, yMax: 4, zMin: -0.8, zMax: 0.8 },
      { nx: 4, ny: 4, nz: 4 },
      [140, 80, 60, GALAXY_CONFIDENCE_CONFIRMED],
    );
    seedGalaxyFields({ macro, local });

    const renderer = await ReactThreeTest.create(
      <SpatialFrameProvider frame={GALACTIC_FRAME}>
        <RelativeVolumetricLayer />
      </SpatialFrameProvider>,
    );

    const meshNode = renderer.scene.find((node) => node.props.name === 'galaxy-relative-volumetric-layer');
    expect(meshNode.props.raycast).toBe(NOOP_RAYCAST);

    const mesh = meshNode.instance as THREE.Mesh;
    expect(mesh.geometry).toBeInstanceOf(THREE.BoxGeometry);
    expect(mesh.scale.x).toBeCloseTo(50);
    expect(mesh.scale.y).toBeCloseTo(50);
    expect(mesh.scale.z).toBeCloseTo(3);

    const mat = mesh.material as THREE.ShaderMaterial;
    expect(mat).toBeInstanceOf(THREE.ShaderMaterial);
    expect(mat.transparent).toBe(true);
    expect(mat.depthWrite).toBe(false);
    expect(mat.side).toBe(THREE.BackSide);

    const macroTex = mat.uniforms.uMacroField.value as THREE.Data3DTexture;
    const localTex = mat.uniforms.uLocalField.value as THREE.Data3DTexture;
    expect(macroTex).toBeInstanceOf(THREE.Data3DTexture);
    expect(localTex).toBeInstanceOf(THREE.Data3DTexture);
    expect(macroTex.format).toBe(THREE.RGBAFormat);
    expect(macroTex.type).toBe(THREE.UnsignedByteType);
    expect(macroTex.minFilter).toBe(THREE.LinearFilter);
    expect(macroTex.magFilter).toBe(THREE.LinearFilter);
    expect(macroTex.wrapS).toBe(THREE.ClampToEdgeWrapping);
    expect(macroTex.image.width).toBe(4);
    expect(macroTex.image.depth).toBe(3);
    expect(localTex.image.depth).toBe(4);

    expect(mat.uniforms.uHasMacroField.value).toBe(1);
    expect(mat.uniforms.uHasLocalField.value).toBe(1);
    expect(mat.uniforms.uZExag.value).toBe(1.0);

    await renderer.advanceFrames(1, 0.016);
    // Focus point (0, 0, 0) lies inside local field -> baseline sampled from local field (140/255)
    expect(mat.uniforms.uBaselineDensity.value).toBeGreaterThan(0.4);
    expect(mat.uniforms.uApertureRadius.value).toBeGreaterThan(0);

    const geomDisposeSpy = vi.spyOn(mesh.geometry, 'dispose');
    const matDisposeSpy = vi.spyOn(mat, 'dispose');
    const macroDisposeSpy = vi.spyOn(macroTex, 'dispose');
    const localDisposeSpy = vi.spyOn(localTex, 'dispose');

    await renderer.unmount();
    expect(geomDisposeSpy).toHaveBeenCalledTimes(1);
    expect(matDisposeSpy).toHaveBeenCalledTimes(1);
    expect(macroDisposeSpy).toHaveBeenCalledTimes(1);
    expect(localDisposeSpy).toHaveBeenCalledTimes(1);
  });

  it('fetches macro and local fields when uncached and updates token colours in-place without recreating material', async () => {
    seedDataManifest({
      v: 1,
      generatedAt: '2026-01-01T00:00:00.000Z',
      files: {
        [MACRO_GALAXY_FIELD_LOGICAL_PATH]: 'galaxy/macro-disc-density.test.bin',
        [LOCAL_GALAXY_FIELD_LOGICAL_PATH]: 'galaxy/local-tomography-density.test.bin',
      },
    });

    const macroBytes = encodeGalaxyField({
      flags: GALAXY_FIELD_FLAG_SYMMETRIC_MIDPLANE,
      dims: { nx: 2, ny: 2, nz: 2 },
      boundsKpc: { xMin: -10, xMax: 26.5, yMin: -19, yMax: 19, zMin: -1.5, zMax: 1.5 },
      sourceDigestBitmask: GALAXY_SOURCE_BIT_GAIA_DR3_STAR_GRID,
      voxels: new Uint8Array(2 * 2 * 2 * 4).fill(90),
    });
    const localBytes = encodeGalaxyField({
      flags: GALAXY_FIELD_FLAG_EMPIRICAL_INNER,
      dims: { nx: 2, ny: 2, nz: 2 },
      boundsKpc: { xMin: -3, xMax: 3, yMin: -3, yMax: 3, zMin: -0.75, zMax: 0.75 },
      sourceDigestBitmask: GALAXY_SOURCE_BIT_GAIA_DR3_STAR_GRID,
      voxels: new Uint8Array(2 * 2 * 2 * 4).fill(150),
    });

    const fetchMock = vi.fn<typeof fetch>(async (url) => {
      const urlStr = String(url);
      if (urlStr.includes('macro-disc-density')) {
        return new Response(toArrayBuffer(macroBytes), { status: 200 });
      }
      if (urlStr.includes('local-tomography-density')) {
        return new Response(toArrayBuffer(localBytes), { status: 200 });
      }
      return new Response('Not Found', { status: 404 });
    });
    vi.stubGlobal('fetch', fetchMock);

    const renderer = await ReactThreeTest.create(
      <SpatialFrameProvider frame={GALACTIC_FRAME}>
        <RelativeVolumetricLayer />
      </SpatialFrameProvider>,
    );

    const mesh = renderer.scene.find((node) => node.props.name === 'galaxy-relative-volumetric-layer').instance as THREE.Mesh;
    const mat = mesh.material as THREE.ShaderMaterial;
    const initialVersion = mat.version;

    await vi.waitFor(() => {
      expect(mat.uniforms.uHasMacroField.value).toBe(1);
      expect(mat.uniforms.uHasLocalField.value).toBe(1);
    });

    expect(mesh.position.x).toBeCloseTo(8.25);
    expect(mesh.scale.x).toBeCloseTo(36.5);

    await ReactThreeTest.act(async () => {
      const currentTokens = useThreeTokenStore.getState().tokens;
      useThreeTokenStore.getState().setTokens({
        ...currentTokens,
        gridPrimaryColor: '#12ab34',
        gridSecondaryColor: '#345678',
        bearingCoreColor: '#fedcba',
        stateFocus: '#00ffaa',
        categoryPlanet: '#aa5500',
        categoryOrbit: '#6677cc',
      });
    });

    await renderer.advanceFrames(1, 0.016);
    expect(mesh.material).toBe(mat);
    expect(mat.version).toBe(initialVersion);
    expect((mat.uniforms.uGridPrimaryColor.value as THREE.Color).getHexString()).toBe('12ab34');
    expect((mat.uniforms.uGridSecondaryColor.value as THREE.Color).getHexString()).toBe('345678');
    expect((mat.uniforms.uBearingCoreColor.value as THREE.Color).getHexString()).toBe('fedcba');
    expect((mat.uniforms.uStateFocus.value as THREE.Color).getHexString()).toBe('00ffaa');
    expect((mat.uniforms.uCategoryPlanet.value as THREE.Color).getHexString()).toBe('aa5500');
    expect((mat.uniforms.uCategoryOrbit.value as THREE.Color).getHexString()).toBe('6677cc');

    await renderer.unmount();
  });

  it('survives React.StrictMode double-mount cleanly and preserves loaded GALX bounds when opacity updates or invalidate changes', async () => {
    const disposedObjects = new Set<unknown>();
    const origGeomDispose = THREE.BoxGeometry.prototype.dispose;
    const origMatDispose = THREE.ShaderMaterial.prototype.dispose;
    const origTexDispose = THREE.Data3DTexture.prototype.dispose;
    const geomProtoSpy = vi
      .spyOn(THREE.BoxGeometry.prototype, 'dispose')
      .mockImplementation(function (this: THREE.BoxGeometry) {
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
      .spyOn(THREE.Data3DTexture.prototype, 'dispose')
      .mockImplementation(function (this: THREE.Data3DTexture) {
        disposedObjects.add(this);
        return origTexDispose.call(this);
      });

    const macro = createSampleField(
      { xMin: -10, xMax: 26.5, yMin: -19, yMax: 19, zMin: -1.5, zMax: 1.5 },
      { nx: 4, ny: 4, nz: 3 },
      [120, 50, 20, GALAXY_CONFIDENCE_CONFIRMED],
    );
    const local = createSampleField(
      { xMin: -3, xMax: 3, yMin: -3, yMax: 3, zMin: -0.75, zMax: 0.75 },
      { nx: 4, ny: 4, nz: 4 },
      [160, 90, 60, GALAXY_CONFIDENCE_CONFIRMED],
    );
    seedGalaxyFields({ macro, local });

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
          <RelativeVolumetricLayer opacity={0.75} />
        </SpatialFrameProvider>
      </React.StrictMode>,
    );

    geomProtoSpy.mockRestore();
    matProtoSpy.mockRestore();
    texProtoSpy.mockRestore();

    const meshNode = renderer.scene.find((node) => node.props.name === 'galaxy-relative-volumetric-layer');
    expect(meshNode.props.position).toBeUndefined();
    expect(meshNode.props.scale).toBeUndefined();
    const mesh = meshNode.instance as THREE.Mesh;
    const mat = mesh.material as THREE.ShaderMaterial;
    const macroTex = mat.uniforms.uMacroField.value as THREE.Data3DTexture;
    const localTex = mat.uniforms.uLocalField.value as THREE.Data3DTexture;

    expect(disposedObjects.has(mesh.geometry)).toBe(false);
    expect(disposedObjects.has(mat)).toBe(false);
    expect(disposedObjects.has(macroTex)).toBe(false);
    expect(disposedObjects.has(localTex)).toBe(false);

    expect(mesh.geometry).toBeInstanceOf(THREE.BoxGeometry);
    expect(mat.uniforms.uHasMacroField.value).toBe(1);
    expect(mat.uniforms.uHasLocalField.value).toBe(1);
    expect(mat.uniforms.uOpacity.value).toBeCloseTo(0.75);
    expect(mesh.position.x).toBeCloseTo(8.25);
    expect(mesh.scale.x).toBeCloseTo(36.5);
    expect(mesh.scale.y).toBeCloseTo(38);
    expect(mesh.scale.z).toBeCloseTo(3);

    await renderer.advanceFrames(1, 0.016);
    expect(mat.uniforms.uBaselineDensity.value).toBeGreaterThan(0.5);

    const geomDisposeSpy = vi.spyOn(mesh.geometry, 'dispose');
    const matDisposeSpy = vi.spyOn(mat, 'dispose');
    const macroDisposeSpy = vi.spyOn(macroTex, 'dispose');
    const localDisposeSpy = vi.spyOn(localTex, 'dispose');

    const nextInvalidate = vi.fn();
    await ReactThreeTest.act(async () => {
      setStoreState?.({ invalidate: nextInvalidate });
    });

    await ReactThreeTest.act(async () => {
      await renderer.update(
        <React.StrictMode>
          <SpatialFrameProvider frame={GALACTIC_FRAME}>
            <CaptureSet />
            <RelativeVolumetricLayer opacity={0.4} />
          </SpatialFrameProvider>
        </React.StrictMode>,
      );
    });

    expect(nextInvalidate).toHaveBeenCalled();
    expect(mat.uniforms.uOpacity.value).toBeCloseTo(0.4);
    expect(mesh.position.x).toBeCloseTo(8.25);
    expect(mesh.scale.x).toBeCloseTo(36.5);
    expect(mesh.scale.y).toBeCloseTo(38);
    expect(mesh.scale.z).toBeCloseTo(3);
    expect(geomDisposeSpy).not.toHaveBeenCalled();
    expect(matDisposeSpy).not.toHaveBeenCalled();
    expect(macroDisposeSpy).not.toHaveBeenCalled();
    expect(localDisposeSpy).not.toHaveBeenCalled();

    await renderer.unmount();
    expect(geomDisposeSpy).toHaveBeenCalledTimes(1);
    expect(matDisposeSpy).toHaveBeenCalledTimes(1);
    expect(macroDisposeSpy).toHaveBeenCalledTimes(1);
    expect(localDisposeSpy).toHaveBeenCalledTimes(1);
  });

  it('resolves volumetric raymarch step budgets by tier and updates in-place when SwiftShader GPU telemetry registers', async () => {
    vi.stubGlobal('navigator', { deviceMemory: 16, hardwareConcurrency: 12 });
    expect(classifyDeviceTier()).toBe('tier3');

    const renderer = await ReactThreeTest.create(
      <SpatialFrameProvider frame={GALACTIC_FRAME}>
        <RelativeVolumetricLayer />
      </SpatialFrameProvider>,
    );

    const mesh = renderer.scene.find((node) => node.props.name === 'galaxy-relative-volumetric-layer')
      .instance;
    if (!(mesh instanceof THREE.Mesh) || !(mesh.material instanceof THREE.ShaderMaterial)) {
      throw new Error('Expected volumetric mesh with ShaderMaterial');
    }
    const mat = mesh.material;

    expect(mat.uniforms.uRaymarchSteps.value).toBe(26);
    expect(mat.uniforms.uWashRaymarchSteps.value).toBe(6);

    await ReactThreeTest.act(async () => {
      registerWebGLGpuTelemetry({ gpuRenderer: 'ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device))' });
    });

    expect(mat.uniforms.uRaymarchSteps.value).toBe(1);
    expect(mat.uniforms.uWashRaymarchSteps.value).toBe(0);

    await renderer.unmount();

    resetDeviceTierRuntimeState();
    vi.stubGlobal('navigator', { deviceMemory: 4, hardwareConcurrency: 4 });
    expect(classifyDeviceTier()).toBe('tier1');

    const tier1Renderer = await ReactThreeTest.create(
      <SpatialFrameProvider frame={GALACTIC_FRAME}>
        <RelativeVolumetricLayer />
      </SpatialFrameProvider>,
    );
    const tier1Mesh = tier1Renderer.scene.find(
      (node) => node.props.name === 'galaxy-relative-volumetric-layer',
    ).instance;
    if (!(tier1Mesh instanceof THREE.Mesh) || !(tier1Mesh.material instanceof THREE.ShaderMaterial)) {
      throw new Error('Expected tier1 volumetric mesh with ShaderMaterial');
    }
    const tier1Mat = tier1Mesh.material;

    expect(tier1Mat.uniforms.uRaymarchSteps.value).toBe(16);
    expect(tier1Mat.uniforms.uWashRaymarchSteps.value).toBe(4);

    await tier1Renderer.unmount();
  });
});
