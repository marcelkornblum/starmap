import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import ReactThreeTest from '@react-three/test-renderer';
import * as THREE from 'three';
import type { GalaxyRegionRecord } from '../../../../types/galaxyField';
import { MACRO_GALAXY_FRAME } from '../../../../config/referenceFrames';
import { useThreeTokenStore } from '../../../../stores/useThreeTokenStore';
import { NOOP_RAYCAST } from '../../engineConfig';
import { SpatialFrameProvider } from '../../instrument/SpatialFrameProvider';
import {
  resetCrossScaleInstrumentFade,
  setCrossScaleInstrumentFade,
} from '../../instrument/crossScaleFadeState';
import { SoftFeatureHullsLayer } from './SoftFeatureHullsLayer';

function makeRegion(overrides: Partial<GalaxyRegionRecord>): GalaxyRegionRecord {
  return {
    id: 'test-region',
    slug: 'test-region',
    name: 'Test Region',
    kind: 'cloud',
    positionKpc: [0, 0, 0],
    galactocentricRadiusKpc: 8.0,
    heliocentricDistanceKpc: 1.0,
    confidence: 'confirmed',
    regime: 'empirical',
    provenance: 'Test provenance',
    summary: 'Test summary',
    ...overrides,
  };
}

describe('SoftFeatureHullsLayer', () => {
  beforeEach(() => {
    useThreeTokenStore.getState().resetTokens();
    resetCrossScaleInstrumentFade();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    resetCrossScaleInstrumentFade();
    useThreeTokenStore.getState().resetTokens();
  });

  it('merges 1:N cloud and bubble hulls at true 1x Z scale with yaw rotation and analytical outward normals', async () => {
    const regions: GalaxyRegionRecord[] = [
      makeRegion({
        id: 'cloud-complex',
        kind: 'cloud',
        hulls: [
          {
            id: 'cloud-a',
            positionKpc: [1, -2, 0.5],
            semiAxesKpc: [4, 2, 1],
            yawDeg: 0,
            renderHull: true,
          },
          {
            id: 'cloud-b',
            positionKpc: [5, 0, 0],
            semiAxesKpc: [1, 1, 1],
            yawDeg: 0,
            renderHull: true,
          },
          {
            id: 'cloud-hidden',
            positionKpc: [10, 10, 10],
            semiAxesKpc: [3, 3, 3],
            yawDeg: 0,
            renderHull: false,
          },
        ],
      }),
      makeRegion({
        id: 'bubble-cavity',
        kind: 'bubble',
        hulls: [
          {
            id: 'bubble-rotated',
            positionKpc: [0, 0, 0],
            semiAxesKpc: [10, 2, 4],
            yawDeg: 90,
            renderHull: true,
          },
        ],
      }),
      makeRegion({
        id: 'bar-excluded',
        kind: 'bar',
        hulls: [
          {
            id: 'bar-hull',
            positionKpc: [8, 0, 0],
            semiAxesKpc: [4, 1.3, 0.5],
            yawDeg: -27,
            renderHull: true,
          },
        ],
      }),
    ];

    const renderer = await ReactThreeTest.create(
      <SpatialFrameProvider frame={MACRO_GALAXY_FRAME} focusPoint={[0, 0, 0]}>
        <SoftFeatureHullsLayer regions={regions} />
      </SpatialFrameProvider>,
    );

    const meshNodes = renderer.scene.findAll((node) => node.type === 'Mesh');
    expect(meshNodes).toHaveLength(2);

    const cloudNode = renderer.scene.findByProps({ name: 'galaxy-cloud-hulls' });
    const bubbleNode = renderer.scene.findByProps({ name: 'galaxy-bubble-hulls' });

    expect(cloudNode.props.raycast).toBe(NOOP_RAYCAST);
    expect(cloudNode.props.frustumCulled).toBe(false);
    expect(bubbleNode.props.raycast).toBe(NOOP_RAYCAST);
    expect(bubbleNode.props.frustumCulled).toBe(false);

    const template = new THREE.SphereGeometry(1, 32, 20);
    const singleVertCount = template.getAttribute('position').count;
    template.dispose();

    const cloudGeom = (cloudNode.instance as THREE.Mesh).geometry as THREE.BufferGeometry;
    // 2 visible cloud hulls merged; hidden hull excluded
    expect(cloudGeom.getAttribute('position').count).toBe(singleVertCount * 2);

    const bubbleGeom = (bubbleNode.instance as THREE.Mesh).geometry as THREE.BufferGeometry;
    expect(bubbleGeom.getAttribute('position').count).toBe(singleVertCount);

    // Check rotated bubble bounds: semiAxes [10, 2, 4] * 0.92 rotated 90 deg around Z
    // => X span = +/- 2 * 0.92 = 1.84, Y span = +/- 10 * 0.92 = 9.2, Z span = +/- 4 * 0.92 = 3.68 (true 1x Z!)
    bubbleGeom.computeBoundingBox();
    const box = bubbleGeom.boundingBox!;
    expect(box.max.x).toBeCloseTo(2 * 0.92, 4);
    expect(box.min.x).toBeCloseTo(-2 * 0.92, 4);
    expect(box.max.y).toBeCloseTo(10 * 0.92, 4);
    expect(box.min.y).toBeCloseTo(-10 * 0.92, 4);
    expect(box.max.z).toBeCloseTo(4 * 0.92, 4);
    expect(box.min.z).toBeCloseTo(-4 * 0.92, 4);

    // Verify analytical outward normals are unit length and match outward direction at poles/extrema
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

  it('binds cartographic hull uniforms, updates semantic colour tokens without recreating materials, and updates frame uniforms', async () => {
    const regions: GalaxyRegionRecord[] = [
      makeRegion({
        id: 'cloud-one',
        kind: 'cloud',
        hulls: [
          {
            id: 'c1',
            positionKpc: [0, 0, 0],
            semiAxesKpc: [2, 1, 1],
            yawDeg: 0,
            renderHull: true,
          },
        ],
      }),
      makeRegion({
        id: 'bubble-one',
        kind: 'bubble',
        hulls: [
          {
            id: 'b1',
            positionKpc: [0, 0, 0],
            semiAxesKpc: [1, 1, 1],
            yawDeg: 0,
            renderHull: true,
          },
        ],
      }),
    ];

    const renderer = await ReactThreeTest.create(
      <SpatialFrameProvider frame={MACRO_GALAXY_FRAME} focusPoint={[2.5, -1.5, 0.25]}>
        <SoftFeatureHullsLayer
          regions={regions}
          opacityScale={0.5}
          closeOpacityScale={0.95}
          apertureScoped={false}
        />
      </SpatialFrameProvider>,
    );

    const cloudMesh = renderer.scene.findByProps({ name: 'galaxy-cloud-hulls' }).instance as THREE.Mesh;
    const bubbleMesh = renderer.scene.findByProps({ name: 'galaxy-bubble-hulls' }).instance as THREE.Mesh;
    const cloudMat = cloudMesh.material as THREE.ShaderMaterial;
    const bubbleMat = bubbleMesh.material as THREE.ShaderMaterial;

    expect((cloudMat.uniforms.uNearFadeRange.value as THREE.Vector2).toArray()).toEqual([0.22, 0.9]);
    expect((cloudMat.uniforms.uZoomFadeRange.value as THREE.Vector2).toArray()).toEqual([9.0, 36.0]);
    expect(cloudMat.uniforms.uOutsideGhostOpacity.value).toBeCloseTo(0.16);
    expect(cloudMat.uniforms.uOpacityScale.value).toBeCloseTo(0.5);
    expect(cloudMat.uniforms.uCloseOpacityScale.value).toBeCloseTo(0.95);
    expect(cloudMat.uniforms.uApertureScoped.value).toBe(0);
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
      <SpatialFrameProvider frame={MACRO_GALAXY_FRAME} focusPoint={[2.5, -1.5, 0.25]}>
        <SoftFeatureHullsLayer
          regions={regions}
          opacityScale={0.75}
          closeOpacityScale={1.1}
          apertureScoped={true}
        />
      </SpatialFrameProvider>,
    );

    expect(cloudMesh.material).toBe(cloudMat);
    expect(bubbleMesh.material).toBe(bubbleMat);
    expect((cloudMat.uniforms.uColor.value as THREE.Color).getHexString()).toBe('112233');
    expect((cloudMat.uniforms.uAccentColor.value as THREE.Color).getHexString()).toBe('445566');
    expect((bubbleMat.uniforms.uColor.value as THREE.Color).getHexString()).toBe('778899');
    expect((bubbleMat.uniforms.uAccentColor.value as THREE.Color).getHexString()).toBe('aabbcc');
    expect(cloudMat.uniforms.uOpacityScale.value).toBeCloseTo(0.75);
    expect(cloudMat.uniforms.uCloseOpacityScale.value).toBeCloseTo(1.1);
    expect(cloudMat.uniforms.uApertureScoped.value).toBe(1);

    setCrossScaleInstrumentFade(0.42);
    await renderer.advanceFrames(1, 0.016);

    for (const mat of [cloudMat, bubbleMat]) {
      expect((mat.uniforms.uFocusTarget.value as THREE.Vector3).toArray()).toEqual([2.5, -1.5, 0.25]);
      expect(mat.uniforms.uCamDist.value).toBeGreaterThan(0);
      expect(mat.uniforms.uApertureRadius.value).toBeGreaterThan(0);
      expect(mat.uniforms.uPixelRatio.value).toBeGreaterThanOrEqual(1);
      expect(mat.uniforms.uInstrumentFade.value).toBeCloseTo(0.42);
    }

    await renderer.unmount();
  });

  it('disposes both BufferGeometries and both ShaderMaterials on unmount and handles empty hulls', async () => {
    const emptyRenderer = await ReactThreeTest.create(
      <SpatialFrameProvider frame={MACRO_GALAXY_FRAME} focusPoint={[0, 0, 0]}>
        <SoftFeatureHullsLayer regions={[]} />
      </SpatialFrameProvider>,
    );
    expect(emptyRenderer.scene.findAll((node) => node.type === 'Mesh')).toHaveLength(0);
    await emptyRenderer.unmount();

    const regions: GalaxyRegionRecord[] = [
      makeRegion({
        id: 'cloud-dispose',
        kind: 'cloud',
        hulls: [
          { id: 'c1', positionKpc: [0, 0, 0], semiAxesKpc: [1, 1, 1], yawDeg: 0, renderHull: true },
        ],
      }),
      makeRegion({
        id: 'bubble-dispose',
        kind: 'bubble',
        hulls: [
          { id: 'b1', positionKpc: [0, 0, 0], semiAxesKpc: [1, 1, 1], yawDeg: 0, renderHull: true },
        ],
      }),
    ];

    const renderer = await ReactThreeTest.create(
      <SpatialFrameProvider frame={MACRO_GALAXY_FRAME} focusPoint={[0, 0, 0]}>
        <SoftFeatureHullsLayer regions={regions} />
      </SpatialFrameProvider>,
    );

    const cloudMesh = renderer.scene.findByProps({ name: 'galaxy-cloud-hulls' }).instance as THREE.Mesh;
    const bubbleMesh = renderer.scene.findByProps({ name: 'galaxy-bubble-hulls' }).instance as THREE.Mesh;

    const cloudGeomDispose = vi.spyOn(cloudMesh.geometry, 'dispose');
    const bubbleGeomDispose = vi.spyOn(bubbleMesh.geometry, 'dispose');
    const cloudMatDispose = vi.spyOn(cloudMesh.material as THREE.ShaderMaterial, 'dispose');
    const bubbleMatDispose = vi.spyOn(bubbleMesh.material as THREE.ShaderMaterial, 'dispose');

    await renderer.unmount();

    expect(cloudGeomDispose).toHaveBeenCalledTimes(1);
    expect(bubbleGeomDispose).toHaveBeenCalledTimes(1);
    expect(cloudMatDispose).toHaveBeenCalledTimes(1);
    expect(bubbleMatDispose).toHaveBeenCalledTimes(1);
  });
});
