import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import ReactThreeTest from '@react-three/test-renderer';
import * as THREE from 'three';
import type { IsmStructureRecord, IsmStructuresOverlay } from '../../../types/ismOverlay';
import { GALACTIC_FRAME } from '../../../config/referenceFrames';
import { useThreeTokenStore } from '../../../stores/useThreeTokenStore';
import * as ismOverlayRepository from '../../../data/ismOverlayRepository';
import { NOOP_RAYCAST } from '../engineConfig';
import * as cartographicHullMaterial from '../materials/cartographicHullMaterial';
import { SpatialFrameProvider } from '../instrument/SpatialFrameProvider';
import {
  resetCrossScaleInstrumentFade,
  setCrossScaleInstrumentFade,
} from '../instrument/crossScaleFadeState';
import { NeighbourhoodIsmHullsLayer } from './NeighbourhoodIsmHullsLayer';

function makeStructure(overrides: Partial<IsmStructureRecord>): IsmStructureRecord {
  return {
    id: 'test-structure-1',
    slug: 'test-structure-1',
    name: 'Test Structure 1',
    kind: 'cloud',
    type: 'InterstellarMedium',
    positionPc: [0, 0, 0],
    radiusPc: 10,
    semiAxesPc: [10, 10, 10],
    yawDeg: 0,
    confidence: 'confirmed',
    ...overrides,
  };
}

function getMeshInstance(node: { instance: unknown }): THREE.Mesh {
  if (!(node.instance instanceof THREE.Mesh)) {
    throw new Error('Expected THREE.Mesh instance');
  }
  return node.instance;
}

function getShaderMaterial(mesh: THREE.Mesh): THREE.ShaderMaterial {
  if (!(mesh.material instanceof THREE.ShaderMaterial)) {
    throw new Error('Expected THREE.ShaderMaterial on mesh');
  }
  return mesh.material;
}

function getVector2Uniform(mat: THREE.ShaderMaterial, key: string): THREE.Vector2 {
  const val = mat.uniforms[key]?.value;
  if (!(val instanceof THREE.Vector2)) {
    throw new Error(`Expected THREE.Vector2 uniform "${key}"`);
  }
  return val;
}

function getVector3Uniform(mat: THREE.ShaderMaterial, key: string): THREE.Vector3 {
  const val = mat.uniforms[key]?.value;
  if (!(val instanceof THREE.Vector3)) {
    throw new Error(`Expected THREE.Vector3 uniform "${key}"`);
  }
  return val;
}

function getColorUniform(mat: THREE.ShaderMaterial, key: string): THREE.Color {
  const val = mat.uniforms[key]?.value;
  if (!(val instanceof THREE.Color)) {
    throw new Error(`Expected THREE.Color uniform "${key}"`);
  }
  return val;
}

describe('NeighbourhoodIsmHullsLayer', () => {
  beforeEach(() => {
    useThreeTokenStore.getState().resetTokens();
    resetCrossScaleInstrumentFade();
    ismOverlayRepository.clearIsmOverlayRepositoryCache();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    resetCrossScaleInstrumentFade();
    useThreeTokenStore.getState().resetTokens();
    ismOverlayRepository.clearIsmOverlayRepositoryCache();
  });

  it('merges cloud and bubble structures with semiAxesPc * 0.92, yaw rotation around Z, translation to positionPc, and analytical outward normals', async () => {
    const structures: IsmStructureRecord[] = [
      makeStructure({
        id: 'test-cloud-1',
        slug: 'test-cloud-1',
        name: 'Test Cloud 1',
        kind: 'cloud',
        positionPc: [10, -20, 5],
        radiusPc: 12,
        semiAxesPc: [12, 6, 3],
        yawDeg: 0,
      }),
      makeStructure({
        id: 'test-cloud-2',
        slug: 'test-cloud-2',
        name: 'Test Cloud 2',
        kind: 'cloud',
        positionPc: [-15, 8, -2],
        radiusPc: 5,
        semiAxesPc: [5, 5, 5],
        yawDeg: 0,
      }),
      makeStructure({
        id: 'test-bubble-1',
        slug: 'test-bubble-1',
        name: 'Test Bubble 1',
        kind: 'bubble',
        positionPc: [4, -6, 2],
        radiusPc: 30,
        semiAxesPc: [30, 10, 15],
        yawDeg: 90,
      }),
    ];

    const renderer = await ReactThreeTest.create(
      <SpatialFrameProvider frame={GALACTIC_FRAME} focusPoint={[0, 0, 0]}>
        <NeighbourhoodIsmHullsLayer structures={structures} />
      </SpatialFrameProvider>,
    );

    const meshNodes = renderer.scene.findAll((node) => node.type === 'Mesh');
    expect(meshNodes).toHaveLength(2);

    const cloudNode = renderer.scene.findByProps({ name: 'neighbourhood-ism-cloud-hulls' });
    const bubbleNode = renderer.scene.findByProps({ name: 'neighbourhood-ism-bubble-hulls' });

    expect(cloudNode.props.raycast).toBe(NOOP_RAYCAST);
    expect(cloudNode.props.frustumCulled).toBe(false);
    expect(bubbleNode.props.raycast).toBe(NOOP_RAYCAST);
    expect(bubbleNode.props.frustumCulled).toBe(false);

    const template = new THREE.SphereGeometry(1, 32, 20);
    const singleVertCount = template.getAttribute('position').count;
    template.dispose();

    const cloudGeom = getMeshInstance(cloudNode).geometry;
    expect(cloudGeom.getAttribute('position').count).toBe(singleVertCount * 2);

    const bubbleGeom = getMeshInstance(bubbleNode).geometry;
    expect(bubbleGeom.getAttribute('position').count).toBe(singleVertCount);

    // Rotated bubble bounds: semiAxesPc [30, 10, 15] * 0.92 rotated 90 deg around Z, translated to [4, -6, 2]
    // => X span = 4 +/- 10 * 0.92, Y span = -6 +/- 30 * 0.92, Z span = 2 +/- 15 * 0.92
    bubbleGeom.computeBoundingBox();
    const box = bubbleGeom.boundingBox;
    expect(box).not.toBeNull();
    if (box) {
      expect(box.max.x).toBeCloseTo(4 + 10 * 0.92, 4);
      expect(box.min.x).toBeCloseTo(4 - 10 * 0.92, 4);
      expect(box.max.y).toBeCloseTo(-6 + 30 * 0.92, 4);
      expect(box.min.y).toBeCloseTo(-6 - 30 * 0.92, 4);
      expect(box.max.z).toBeCloseTo(2 + 15 * 0.92, 4);
      expect(box.min.z).toBeCloseTo(2 - 15 * 0.92, 4);
    }

    const posAttr = bubbleGeom.getAttribute('position');
    const normAttr = bubbleGeom.getAttribute('normal');
    let maxYIdx = 0;
    let maxZIdx = 0;
    for (let i = 0; i < posAttr.count; i++) {
      if (posAttr.getY(i) > posAttr.getY(maxYIdx)) maxYIdx = i;
      if (posAttr.getZ(i) > posAttr.getZ(maxZIdx)) maxZIdx = i;
      const len = Math.hypot(normAttr.getX(i), normAttr.getY(i), normAttr.getZ(i));
      expect(len).toBeCloseTo(1, 4);
    }
    expect(normAttr.getY(maxYIdx)).toBeGreaterThan(0.95);
    expect(normAttr.getZ(maxZIdx)).toBeGreaterThan(0.95);

    await renderer.unmount();
  });

  it('calls createCartographicHullMaterial for cloud and bubble with pc-scale fade uniforms, reacts to token changes, and updates frame uniforms', async () => {
    const createSpy = vi.spyOn(cartographicHullMaterial, 'createCartographicHullMaterial');
    const loadSpy = vi.spyOn(ismOverlayRepository, 'loadIsmStructuresOverlay');

    const structures: IsmStructureRecord[] = [
      makeStructure({ id: 'test-cloud-1', kind: 'cloud' }),
      makeStructure({ id: 'test-bubble-1', kind: 'bubble' }),
    ];

    const renderer = await ReactThreeTest.create(
      <SpatialFrameProvider frame={GALACTIC_FRAME} focusPoint={[12.5, -4.5, 1.25]}>
        <NeighbourhoodIsmHullsLayer structures={structures} />
      </SpatialFrameProvider>,
    );

    expect(loadSpy).not.toHaveBeenCalled();
    expect(createSpy).toHaveBeenCalledTimes(2);
    expect(createSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        kind: 'cloud',
        nearFadeRange: [2.0, 12.0],
        zoomFadeRange: [15.0, 500.0],
        opacityScale: 0.16,
        closeOpacityScale: 0.24,
        outsideGhostOpacity: 0.06,
        reliefScale: 0.005,
      }),
    );
    expect(createSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        kind: 'bubble',
        nearFadeRange: [2.0, 12.0],
        zoomFadeRange: [15.0, 500.0],
        opacityScale: 0.22,
        closeOpacityScale: 0.30,
        outsideGhostOpacity: 0.10,
        reliefScale: 0.005,
      }),
    );

    const cloudMesh = getMeshInstance(renderer.scene.findByProps({ name: 'neighbourhood-ism-cloud-hulls' }));
    const bubbleMesh = getMeshInstance(renderer.scene.findByProps({ name: 'neighbourhood-ism-bubble-hulls' }));
    const cloudMat = getShaderMaterial(cloudMesh);
    const bubbleMat = getShaderMaterial(bubbleMesh);

    expect(getVector2Uniform(cloudMat, 'uNearFadeRange').toArray()).toEqual([2.0, 12.0]);
    expect(getVector2Uniform(cloudMat, 'uZoomFadeRange').toArray()).toEqual([15.0, 500.0]);
    expect(cloudMat.uniforms.uOutsideGhostOpacity.value).toBeCloseTo(0.06);
    expect(bubbleMat.uniforms.uOutsideGhostOpacity.value).toBeCloseTo(0.10);
    expect(cloudMat.uniforms.uReliefScale.value).toBeCloseTo(0.005);
    expect(bubbleMat.uniforms.uReliefScale.value).toBeCloseTo(0.005);
    expect(cloudMat.uniforms.uOpacityScale.value).toBeCloseTo(0.16);
    expect(cloudMat.uniforms.uCloseOpacityScale.value).toBeCloseTo(0.24);
    expect(bubbleMat.uniforms.uOpacityScale.value).toBeCloseTo(0.22);
    expect(bubbleMat.uniforms.uCloseOpacityScale.value).toBeCloseTo(0.30);
    expect(cloudMat.uniforms.uApertureScoped.value).toBe(1);
    expect(bubbleMat.uniforms.uApertureScoped.value).toBe(1);
    expect(cloudMat.uniforms.uKind.value).toBe(1);
    expect(bubbleMat.uniforms.uKind.value).toBe(0);

    const currentTokens = useThreeTokenStore.getState().tokens;
    await ReactThreeTest.act(async () => {
      useThreeTokenStore.getState().setTokens({
        ...currentTokens,
        categoryPlanet: '#112233',
        stateFocus: '#445566',
        categoryOrbit: '#778899',
        gridSecondaryColor: '#aabbcc',
      });
    });

    await renderer.update(
      <SpatialFrameProvider frame={GALACTIC_FRAME} focusPoint={[12.5, -4.5, 1.25]}>
        <NeighbourhoodIsmHullsLayer
          structures={structures}
          opacityScale={0.72}
          closeOpacityScale={1.05}
          apertureScoped={false}
        />
      </SpatialFrameProvider>,
    );

    expect(cloudMesh.material).toBe(cloudMat);
    expect(bubbleMesh.material).toBe(bubbleMat);
    expect(getColorUniform(cloudMat, 'uColor').getHexString()).toBe('112233');
    expect(getColorUniform(cloudMat, 'uAccentColor').getHexString()).toBe('445566');
    expect(getColorUniform(bubbleMat, 'uColor').getHexString()).toBe('778899');
    expect(getColorUniform(bubbleMat, 'uAccentColor').getHexString()).toBe('aabbcc');
    expect(cloudMat.uniforms.uOpacityScale.value).toBeCloseTo(0.72);
    expect(cloudMat.uniforms.uCloseOpacityScale.value).toBeCloseTo(1.05);
    expect(cloudMat.uniforms.uApertureScoped.value).toBe(0);
    expect(bubbleMat.uniforms.uOpacityScale.value).toBeCloseTo(0.72);
    expect(bubbleMat.uniforms.uCloseOpacityScale.value).toBeCloseTo(1.05);
    expect(bubbleMat.uniforms.uApertureScoped.value).toBe(0);

    setCrossScaleInstrumentFade(0.38);
    await renderer.advanceFrames(1, 0.016);

    for (const mat of [cloudMat, bubbleMat]) {
      expect(getVector3Uniform(mat, 'uFocusTarget').toArray()).toEqual([12.5, -4.5, 1.25]);
      expect(mat.uniforms.uCamDist.value).toBeGreaterThan(0);
      expect(mat.uniforms.uApertureRadius.value).toBeGreaterThan(0);
      expect(mat.uniforms.uPixelRatio.value).toBeGreaterThanOrEqual(1);
      expect(mat.uniforms.uInstrumentFade.value).toBeCloseTo(0.38);
    }

    await renderer.unmount();
  });

  it('lazily loads ISM structures when structures prop is omitted, uses cached overlay immediately, and aborts cleanly on unmount', async () => {
    const cachedOverlay: IsmStructuresOverlay = {
      v: 1,
      structures: [
        makeStructure({ id: 'test-cached-bubble', kind: 'bubble' }),
      ],
    };
    const getCachedSpy = vi
      .spyOn(ismOverlayRepository, 'getCachedIsmStructuresOverlay')
      .mockReturnValue(cachedOverlay);
    const loadResolvedSpy = vi
      .spyOn(ismOverlayRepository, 'loadIsmStructuresOverlay')
      .mockResolvedValue(cachedOverlay);

    const cachedRenderer = await ReactThreeTest.create(
      <SpatialFrameProvider frame={GALACTIC_FRAME} focusPoint={[0, 0, 0]}>
        <NeighbourhoodIsmHullsLayer />
      </SpatialFrameProvider>,
    );

    expect(getCachedSpy).toHaveBeenCalled();
    expect(cachedRenderer.scene.findAll((node) => node.type === 'Mesh')).toHaveLength(1);
    expect(cachedRenderer.scene.findByProps({ name: 'neighbourhood-ism-bubble-hulls' })).toBeDefined();
    await cachedRenderer.unmount();

    // Uncached lazy load + abort on unmount
    getCachedSpy.mockReturnValue(null);
    let capturedSignal: AbortSignal | undefined;
    let rejectLoad: ((err: unknown) => void) | undefined;

    loadResolvedSpy.mockImplementation((options) => {
      capturedSignal = options?.signal;
      return new Promise<IsmStructuresOverlay>((_resolve, reject) => {
        rejectLoad = reject;
      });
    });

    const lazyRenderer = await ReactThreeTest.create(
      <SpatialFrameProvider frame={GALACTIC_FRAME} focusPoint={[0, 0, 0]}>
        <NeighbourhoodIsmHullsLayer />
      </SpatialFrameProvider>,
    );

    expect(loadResolvedSpy).toHaveBeenCalledWith({ signal: expect.any(AbortSignal) });
    expect(lazyRenderer.scene.findAll((node) => node.type === 'Mesh')).toHaveLength(0);
    expect(capturedSignal?.aborted).toBe(false);

    await lazyRenderer.unmount();
    expect(capturedSignal?.aborted).toBe(true);
    rejectLoad?.(new DOMException('The operation was aborted.', 'AbortError'));
    await Promise.resolve();

    // Uncached lazy load that resolves before unmount
    const resolvedOverlay: IsmStructuresOverlay = {
      v: 1,
      structures: [
        makeStructure({ id: 'test-lazy-cloud', kind: 'cloud' }),
        makeStructure({ id: 'test-lazy-bubble', kind: 'bubble' }),
      ],
    };
    loadResolvedSpy.mockResolvedValue(resolvedOverlay);

    const resolvedRenderer = await ReactThreeTest.create(
      <SpatialFrameProvider frame={GALACTIC_FRAME} focusPoint={[0, 0, 0]}>
        <NeighbourhoodIsmHullsLayer />
      </SpatialFrameProvider>,
    );

    await ReactThreeTest.act(async () => {
      await Promise.resolve();
    });

    expect(resolvedRenderer.scene.findAll((node) => node.type === 'Mesh')).toHaveLength(2);
    await resolvedRenderer.unmount();
  });

  it('disposes both BufferGeometries and both ShaderMaterials on unmount and handles empty structures', async () => {
    const emptyRenderer = await ReactThreeTest.create(
      <SpatialFrameProvider frame={GALACTIC_FRAME} focusPoint={[0, 0, 0]}>
        <NeighbourhoodIsmHullsLayer structures={[]} />
      </SpatialFrameProvider>,
    );
    expect(emptyRenderer.scene.findAll((node) => node.type === 'Mesh')).toHaveLength(0);
    await emptyRenderer.unmount();

    const structures: IsmStructureRecord[] = [
      makeStructure({ id: 'test-cloud-dispose', kind: 'cloud' }),
      makeStructure({ id: 'test-bubble-dispose', kind: 'bubble' }),
    ];

    const renderer = await ReactThreeTest.create(
      <SpatialFrameProvider frame={GALACTIC_FRAME} focusPoint={[0, 0, 0]}>
        <NeighbourhoodIsmHullsLayer structures={structures} />
      </SpatialFrameProvider>,
    );

    const cloudMesh = getMeshInstance(renderer.scene.findByProps({ name: 'neighbourhood-ism-cloud-hulls' }));
    const bubbleMesh = getMeshInstance(renderer.scene.findByProps({ name: 'neighbourhood-ism-bubble-hulls' }));

    const cloudGeomDispose = vi.spyOn(cloudMesh.geometry, 'dispose');
    const bubbleGeomDispose = vi.spyOn(bubbleMesh.geometry, 'dispose');
    const cloudMatDispose = vi.spyOn(getShaderMaterial(cloudMesh), 'dispose');
    const bubbleMatDispose = vi.spyOn(getShaderMaterial(bubbleMesh), 'dispose');

    await renderer.unmount();

    expect(cloudGeomDispose).toHaveBeenCalledTimes(1);
    expect(bubbleGeomDispose).toHaveBeenCalledTimes(1);
    expect(cloudMatDispose).toHaveBeenCalledTimes(1);
    expect(bubbleMatDispose).toHaveBeenCalledTimes(1);
  });
});
