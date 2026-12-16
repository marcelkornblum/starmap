import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import {
  HULL_SEMI_AXIS_MARGIN,
  buildMergedHullGeometry,
  updateHullFrameUniforms,
  type CartographicHullInstance,
} from './cartographicHullGeometry';
import { createCartographicHullMaterial } from './cartographicHullMaterial';

describe('cartographicHullGeometry', () => {
  it('exports HULL_SEMI_AXIS_MARGIN as 0.92', () => {
    expect(HULL_SEMI_AXIS_MARGIN).toBe(0.92);
  });

  it('returns null from buildMergedHullGeometry when given an empty instance list', () => {
    expect(buildMergedHullGeometry([])).toBeNull();
  });

  it('merges hull instances with 0.92 semi-axis margin, Z-yaw rotation, translation, and unit analytical normals', () => {
    const instances: readonly CartographicHullInstance[] = [
      {
        position: [4, -6, 2],
        semiAxes: [30, 10, 15],
        yawDeg: 90,
      },
      {
        position: [-10, 5, -3],
        semiAxes: [5, 4, 2],
        yawDeg: 0,
      },
    ];

    const merged = buildMergedHullGeometry(instances);
    expect(merged).toBeInstanceOf(THREE.BufferGeometry);
    if (!merged) return;

    const template = new THREE.SphereGeometry(1, 32, 20);
    const singleVertCount = template.getAttribute('position').count;
    const singleIdxCount = template.getIndex()!.count;
    template.dispose();

    const posAttr = merged.getAttribute('position');
    const normAttr = merged.getAttribute('normal');
    const idxAttr = merged.getIndex();

    expect(posAttr.count).toBe(singleVertCount * 2);
    expect(normAttr.count).toBe(singleVertCount * 2);
    expect(idxAttr?.count).toBe(singleIdxCount * 2);
    expect(merged.boundingSphere).not.toBeNull();

    // Check first hull slice bounds independently via vertex slice [0, singleVertCount)
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    let minZ = Infinity;
    let maxZ = -Infinity;
    let maxYIdx = 0;
    let maxZIdx = 0;

    for (let i = 0; i < singleVertCount; i++) {
      const x = posAttr.getX(i);
      const y = posAttr.getY(i);
      const z = posAttr.getZ(i);
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) {
        maxY = y;
        maxYIdx = i;
      }
      if (z < minZ) minZ = z;
      if (z > maxZ) {
        maxZ = z;
        maxZIdx = i;
      }
    }

    expect(maxX).toBeCloseTo(4 + 10 * 0.92, 4);
    expect(minX).toBeCloseTo(4 - 10 * 0.92, 4);
    expect(maxY).toBeCloseTo(-6 + 30 * 0.92, 4);
    expect(minY).toBeCloseTo(-6 - 30 * 0.92, 4);
    expect(maxZ).toBeCloseTo(2 + 15 * 0.92, 4);
    expect(minZ).toBeCloseTo(2 - 15 * 0.92, 4);

    for (let i = 0; i < posAttr.count; i++) {
      const len = Math.hypot(normAttr.getX(i), normAttr.getY(i), normAttr.getZ(i));
      expect(len).toBeCloseTo(1, 4);
    }
    expect(normAttr.getY(maxYIdx)).toBeGreaterThan(0.95);
    expect(normAttr.getZ(maxZIdx)).toBeGreaterThan(0.95);

    merged.dispose();
  });

  it('updates frame uniforms on ShaderMaterial and safely ignores null', () => {
    const material = createCartographicHullMaterial({
      kind: 'cloud',
      color: '#38bdf8',
      accentColor: '#f59e0b',
    });

    const focus = new THREE.Vector3(12.5, -4.5, 1.25);
    updateHullFrameUniforms(material, focus, 85.0, 14.0, 2.0, 0.42);

    expect((material.uniforms.uFocusTarget.value as THREE.Vector3).toArray()).toEqual([12.5, -4.5, 1.25]);
    expect(material.uniforms.uCamDist.value).toBe(85.0);
    expect(material.uniforms.uApertureRadius.value).toBe(14.0);
    expect(material.uniforms.uPixelRatio.value).toBe(2.0);
    expect(material.uniforms.uInstrumentFade.value).toBe(0.42);

    expect(() =>
      updateHullFrameUniforms(null, focus, 10, 5, 1, 1),
    ).not.toThrow();

    material.dispose();
  });
});
