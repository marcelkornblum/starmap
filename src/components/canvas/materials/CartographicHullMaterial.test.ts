import { describe, it, expect, vi } from 'vitest';
import * as THREE from 'three';
import { GALAXY_CONFIDENCE_SOLID_THRESHOLD } from '../../../config/galacticConstants';
import {
  CartographicHullMaterial,
} from './CartographicHullMaterial';
import {
  CARTOGRAPHIC_HULL_VERTEX_SHADER,
  CARTOGRAPHIC_HULL_FRAGMENT_SHADER,
  CARTOGRAPHIC_HULL_DEFAULT_OUTSIDE_ALPHA_SCALE,
  resolvePatternModeCode,
} from './cartographicHullShaders';

function countChar(source: string, ch: string): number {
  let count = 0;
  for (let i = 0; i < source.length; i++) {
    if (source[i] === ch) count += 1;
  }
  return count;
}

describe('CartographicHullMaterial & cartographicHullShaders', () => {
  it('resolves pattern mode codes deterministically', () => {
    expect(resolvePatternModeCode('cloud-hachure')).toBe(0);
    expect(resolvePatternModeCode('cavity-hatch')).toBe(1);
    expect(CARTOGRAPHIC_HULL_DEFAULT_OUTSIDE_ALPHA_SCALE).toBeCloseTo(0.16);
  });

  it('constructs non-instanced cloud-hachure material with required uniforms and transparent defaults', () => {
    const mat = new CartographicHullMaterial();

    expect(mat).toBeInstanceOf(THREE.ShaderMaterial);
    expect(mat.patternMode).toBe('cloud-hachure');
    expect(mat.instanced).toBe(false);
    expect(mat.transparent).toBe(true);
    expect(mat.depthWrite).toBe(false);
    expect(mat.side).toBe(THREE.DoubleSide);
    expect(mat.defines?.HULL_INSTANCED).toBeUndefined();

    expect(mat.uniforms.uPatternMode.value).toBe(0);
    expect(mat.uniforms.uConfidence.value).toBe(1.0);
    expect(mat.uniforms.uPixelRatio.value).toBe(1.0);
    expect(mat.uniforms.uColor.value).toBeInstanceOf(THREE.Color);
    expect(mat.uniforms.uSecondaryColor.value).toBeInstanceOf(THREE.Color);
    expect(mat.uniforms.uFocusTarget.value).toBeInstanceOf(THREE.Vector3);
    expect(mat.uniforms.uApertureRadius.value).toBe(3_000.0);
    expect(mat.uniforms.uOutsideAlphaScale.value).toBeCloseTo(0.16);
    expect(mat.uniforms.uOpacityScale.value).toBe(1.0);
    expect(mat.uniforms.uCloseOpacityScale.value).toBe(1.0);
    expect(mat.uniforms.uNearFadeRange.value).toBeInstanceOf(THREE.Vector2);
    expect((mat.uniforms.uNearFadeRange.value as THREE.Vector2).toArray()).toEqual([50.0, 350.0]);
    expect(mat.uniforms.uZoomFadeRange.value).toBeInstanceOf(THREE.Vector2);
    expect((mat.uniforms.uZoomFadeRange.value as THREE.Vector2).toArray()).toEqual([1_000.0, 8_000.0]);
    expect(mat.uniforms.uCamDist.value).toBe(28_000.0);
    expect(mat.uniforms.uOpacity.value).toBe(1.0);

    mat.dispose();
  });

  it('declares every uniform in GLSL with matching types, balanced braces, and no built-in redefinitions', () => {
    const mat = new CartographicHullMaterial();
    const combinedShader = `${CARTOGRAPHIC_HULL_VERTEX_SHADER}\n${CARTOGRAPHIC_HULL_FRAGMENT_SHADER}`;

    expect(CARTOGRAPHIC_HULL_VERTEX_SHADER).toContain('void main()');
    expect(CARTOGRAPHIC_HULL_FRAGMENT_SHADER).toContain('void main()');
    expect(countChar(CARTOGRAPHIC_HULL_VERTEX_SHADER, '{')).toBe(
      countChar(CARTOGRAPHIC_HULL_VERTEX_SHADER, '}'),
    );
    expect(countChar(CARTOGRAPHIC_HULL_FRAGMENT_SHADER, '{')).toBe(
      countChar(CARTOGRAPHIC_HULL_FRAGMENT_SHADER, '}'),
    );

    // Three.js injects position, normal, and instanceMatrix automatically; redeclaring causes GLSL errors
    expect(CARTOGRAPHIC_HULL_VERTEX_SHADER).not.toMatch(/attribute\s+vec3\s+position\s*;/);
    expect(CARTOGRAPHIC_HULL_VERTEX_SHADER).not.toMatch(/attribute\s+vec3\s+normal\s*;/);
    expect(CARTOGRAPHIC_HULL_VERTEX_SHADER).not.toMatch(/attribute\s+mat4\s+instanceMatrix\s*;/);

    const expectedTypes: Record<string, string> = {
      uColor: 'vec3',
      uSecondaryColor: 'vec3',
      uOpacity: 'float',
      uPatternMode: 'int',
      uConfidence: 'float',
      uPixelRatio: 'float',
      uFocusTarget: 'vec3',
      uApertureRadius: 'float',
      uOutsideAlphaScale: 'float',
      uOpacityScale: 'float',
      uCloseOpacityScale: 'float',
      uNearFadeRange: 'vec2',
      uZoomFadeRange: 'vec2',
      uCamDist: 'float',
    };

    for (const key of Object.keys(mat.uniforms)) {
      const glslType = expectedTypes[key];
      expect(glslType).toBeDefined();
      expect(combinedShader).toMatch(new RegExp(`uniform\\s+${glslType}\\s+${key}\\b`));
    }

    mat.dispose();
  });

  it('implements screen-space CSS pixel hachure, cavity hatch, edge feather, spherical scope, and zero-axis guards', () => {
    expect(CARTOGRAPHIC_HULL_FRAGMENT_SHADER).toContain('gl_FragCoord.xy / max(1.0, uPixelRatio)');
    expect(CARTOGRAPHIC_HULL_FRAGMENT_SHADER).toContain('smoothstep(0.10, 0.64,');
    expect(CARTOGRAPHIC_HULL_FRAGMENT_SHADER).toContain('0.70710678');
    expect(CARTOGRAPHIC_HULL_FRAGMENT_SHADER).toContain('6.0');
    expect(CARTOGRAPHIC_HULL_FRAGMENT_SHADER).toContain('12.0');
    expect(CARTOGRAPHIC_HULL_FRAGMENT_SHADER).toContain('7.0');
    expect(CARTOGRAPHIC_HULL_FRAGMENT_SHADER).toContain('0.54');
    expect(CARTOGRAPHIC_HULL_FRAGMENT_SHADER).toContain('0.05');
    expect(CARTOGRAPHIC_HULL_FRAGMENT_SHADER).toContain('0.46');
    expect(CARTOGRAPHIC_HULL_FRAGMENT_SHADER).toContain('0.04');
    expect(CARTOGRAPHIC_HULL_FRAGMENT_SHADER).toContain('0.92 *');
    expect(CARTOGRAPHIC_HULL_FRAGMENT_SHADER).toContain('1.06 *');

    // Zero-axis and zero-length normalisation guards
    expect(CARTOGRAPHIC_HULL_VERTEX_SHADER).toContain('max(1e-6,');
    expect(CARTOGRAPHIC_HULL_VERTEX_SHADER).toContain('max(1e-4, length(');
    expect(CARTOGRAPHIC_HULL_FRAGMENT_SHADER).toContain('inversesqrt(max(1e-8, dot(');
    expect(CARTOGRAPHIC_HULL_VERTEX_SHADER).toContain('maxSemiAxisSq');
    expect(CARTOGRAPHIC_HULL_VERTEX_SHADER).toContain('* modelScaleSq');
    expect(CARTOGRAPHIC_HULL_FRAGMENT_SHADER).toContain('vDataPos - uFocusTarget');
    expect(CARTOGRAPHIC_HULL_FRAGMENT_SHADER).toContain('/ max(1e-6, vModelScale)');
    expect(CARTOGRAPHIC_HULL_VERTEX_SHADER).toContain('minProjRadius');
    expect(CARTOGRAPHIC_HULL_FRAGMENT_SHADER).toContain(
      `#define GALAXY_CONFIDENCE_SOLID_THRESHOLD ${GALAXY_CONFIDENCE_SOLID_THRESHOLD.toFixed(3)}`,
    );
    expect(CARTOGRAPHIC_HULL_FRAGMENT_SHADER).not.toContain('confidence >= 0.85');
    expect(CARTOGRAPHIC_HULL_VERTEX_SHADER).toContain('gl_Position = vec4(2.0, 2.0, 2.0, 1.0);');
  });

  it('supports instanced analytical ellipsoids with instanceMatrix and aConfidence attribute', () => {
    const mat = new CartographicHullMaterial({
      instanced: true,
      patternMode: 'cavity-hatch',
      color: '#6c71c4',
      secondaryColor: '#4bae93',
    });

    expect(mat.instanced).toBe(true);
    expect(mat.useVertexConfidence).toBe(false);
    expect(mat.patternMode).toBe('cavity-hatch');
    expect(mat.uniforms.uPatternMode.value).toBe(1);
    expect(mat.defines?.HULL_INSTANCED).toBe(1);
    expect(mat.defines?.HULL_VERTEX_CONFIDENCE).toBeUndefined();
    expect(CARTOGRAPHIC_HULL_VERTEX_SHADER).toContain('#ifdef USE_INSTANCING');
    expect(CARTOGRAPHIC_HULL_VERTEX_SHADER).toContain('instanceMatrix');
    expect(CARTOGRAPHIC_HULL_VERTEX_SHADER).toContain('#ifdef HULL_INSTANCED');
    expect(CARTOGRAPHIC_HULL_VERTEX_SHADER).toContain('attribute float aConfidence;');

    const sphereGeom = new THREE.SphereGeometry(1, 12, 8);
    const confArray = new Float32Array([1.0, 0.67, 0.33]);
    sphereGeom.setAttribute('aConfidence', new THREE.InstancedBufferAttribute(confArray, 1));
    const mesh = new THREE.InstancedMesh(sphereGeom, mat, 3);
    expect(mesh.material).toBe(mat);

    mesh.dispose();
    sphereGeom.dispose();
    mat.dispose();
  });

  it('supports per-vertex aConfidence on non-instanced merged meshes via useVertexConfidence', () => {
    const defaultMat = new CartographicHullMaterial();
    expect(defaultMat.useVertexConfidence).toBe(false);
    expect(defaultMat.defines?.HULL_VERTEX_CONFIDENCE).toBeUndefined();
    defaultMat.dispose();

    const mat = new CartographicHullMaterial({
      patternMode: 'cloud-hachure',
      useVertexConfidence: true,
    });

    expect(mat.instanced).toBe(false);
    expect(mat.useVertexConfidence).toBe(true);
    expect(mat.defines?.HULL_INSTANCED).toBeUndefined();
    expect(mat.defines?.HULL_VERTEX_CONFIDENCE).toBe(1);
    expect(CARTOGRAPHIC_HULL_VERTEX_SHADER).toContain('HULL_VERTEX_CONFIDENCE');

    mat.dispose();
  });

  it('updates token colours, pattern mode, scope, and fades in-place without shader recompilation', () => {
    const mat = new CartographicHullMaterial({
      color: '#2aa198',
      secondaryColor: '#31d69c',
      confidence: 0.67,
    });
    const initialUniformsRef = mat.uniforms;
    const initialColorRef = mat.uniforms.uColor.value;
    const initialVersion = mat.version;

    mat.setColor('#ff5500');
    mat.setSecondaryColor('#112233');
    mat.setPatternMode('cavity-hatch');
    mat.setOpacity(0.8);
    mat.setConfidence(0.33);
    mat.setPixelRatio(2);
    mat.setScope([1.5, -2.0, 0.25], 8.5, 22.0);
    mat.setFadeRanges([0.2, 1.4], [2.0, 14.0]);
    mat.setOpacityScales(0.95, 0.72, 0.16);

    expect(mat.uniforms).toBe(initialUniformsRef);
    expect(mat.uniforms.uColor.value).toBe(initialColorRef);
    expect(mat.version).toBe(initialVersion);
    expect((mat.uniforms.uColor.value as THREE.Color).getHexString()).toBe('ff5500');
    expect((mat.uniforms.uSecondaryColor.value as THREE.Color).getHexString()).toBe('112233');
    expect(mat.patternMode).toBe('cavity-hatch');
    expect(mat.uniforms.uPatternMode.value).toBe(1);
    expect(mat.uniforms.uOpacity.value).toBeCloseTo(0.8);
    expect(mat.uniforms.uConfidence.value).toBeCloseTo(0.33);
    expect(mat.uniforms.uPixelRatio.value).toBe(2);

    const focusVec = mat.uniforms.uFocusTarget.value as THREE.Vector3;
    expect(focusVec.x).toBeCloseTo(1.5);
    expect(focusVec.y).toBeCloseTo(-2.0);
    expect(focusVec.z).toBeCloseTo(0.25);
    expect(mat.uniforms.uApertureRadius.value).toBeCloseTo(8.5);
    expect(mat.uniforms.uCamDist.value).toBeCloseTo(22.0);

    const nearRange = mat.uniforms.uNearFadeRange.value as THREE.Vector2;
    const zoomRange = mat.uniforms.uZoomFadeRange.value as THREE.Vector2;
    expect(nearRange.x).toBeCloseTo(0.2);
    expect(nearRange.y).toBeCloseTo(1.4);
    expect(zoomRange.x).toBeCloseTo(2.0);
    expect(zoomRange.y).toBeCloseTo(14.0);
    expect(mat.uniforms.uOpacityScale.value).toBeCloseTo(0.95);
    expect(mat.uniforms.uCloseOpacityScale.value).toBeCloseTo(0.72);
    expect(mat.uniforms.uOutsideAlphaScale.value).toBeCloseTo(0.16);

    mat.dispose();
  });

  it('guards non-finite and degenerate scalar inputs and emits dispose event', () => {
    const mat = new CartographicHullMaterial();
    const disposeSpy = vi.fn();
    mat.addEventListener('dispose', disposeSpy);

    mat.setScope([Number.NaN, 1, 2], -5, Number.NaN);
    mat.setPixelRatio(0);
    mat.setConfidence(Number.POSITIVE_INFINITY);
    mat.setFadeRanges([5, 2], [Number.NaN, 4]);

    const focus = mat.uniforms.uFocusTarget.value as THREE.Vector3;
    expect(Number.isFinite(focus.x)).toBe(true);
    expect(mat.uniforms.uApertureRadius.value).toBeGreaterThan(0);
    expect(mat.uniforms.uCamDist.value).toBeGreaterThan(0);
    expect(mat.uniforms.uPixelRatio.value).toBeGreaterThanOrEqual(1);
    expect(mat.uniforms.uConfidence.value).toBeLessThanOrEqual(1);

    const nearRange = mat.uniforms.uNearFadeRange.value as THREE.Vector2;
    expect(nearRange.y).toBeGreaterThan(nearRange.x);

    mat.dispose();
    expect(disposeSpy).toHaveBeenCalledTimes(1);
  });
});
