import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import {
  CARTOGRAPHIC_HULL_VERTEX_SHADER,
  CARTOGRAPHIC_HULL_FRAGMENT_SHADER,
  createCartographicHullMaterial,
} from './cartographicHullMaterial';
import { createCartographicHullMaterial as createFromIndex } from './index';

describe('cartographicHullMaterial', () => {
  it('re-exports cartographic hull material factory from barrel index', () => {
    expect(createFromIndex).toBe(createCartographicHullMaterial);
  });

  it('creates a transparent double-sided ShaderMaterial without depth writes and disposes cleanly', () => {
    const material = createCartographicHullMaterial({
      kind: 'cloud',
      color: '#38bdf8',
      accentColor: '#f59e0b',
    });

    expect(material).toBeInstanceOf(THREE.ShaderMaterial);
    expect(material.transparent).toBe(true);
    expect(material.depthWrite).toBe(false);
    expect(material.side).toBe(THREE.DoubleSide);
    expect(() => material.dispose()).not.toThrow();
  });

  it('configures default uniform names, types, and calibrated values for clouds and bubbles', () => {
    const cloudMat = createCartographicHullMaterial({
      kind: 'cloud',
      color: '#38bdf8',
      accentColor: '#f59e0b',
    });
    const bubbleMat = createCartographicHullMaterial({
      kind: 'bubble',
      color: '#a78bfa',
      accentColor: '#94a3b8',
    });

    expect(cloudMat.uniforms.uKind.value).toBe(1.0);
    expect(bubbleMat.uniforms.uKind.value).toBe(0.0);

    expect(cloudMat.uniforms.uAccentMix.value).toBeCloseTo(0.45);
    expect(bubbleMat.uniforms.uAccentMix.value).toBeCloseTo(0.32);

    expect(cloudMat.uniforms.uColor.value).toBeInstanceOf(THREE.Color);
    expect((cloudMat.uniforms.uColor.value as THREE.Color).getHexString()).toBe('38bdf8');
    expect((cloudMat.uniforms.uAccentColor.value as THREE.Color).getHexString()).toBe('f59e0b');

    expect(cloudMat.uniforms.uNearFadeRange.value).toBeInstanceOf(THREE.Vector2);
    expect((cloudMat.uniforms.uNearFadeRange.value as THREE.Vector2).x).toBeCloseTo(0.22);
    expect((cloudMat.uniforms.uNearFadeRange.value as THREE.Vector2).y).toBeCloseTo(0.90);

    expect(cloudMat.uniforms.uZoomFadeRange.value).toBeInstanceOf(THREE.Vector2);
    expect((cloudMat.uniforms.uZoomFadeRange.value as THREE.Vector2).x).toBeCloseTo(9.0);
    expect((cloudMat.uniforms.uZoomFadeRange.value as THREE.Vector2).y).toBeCloseTo(36.0);

    expect(cloudMat.uniforms.uOpacityScale.value).toBeCloseTo(0.62);
    expect(cloudMat.uniforms.uCloseOpacityScale.value).toBeCloseTo(1.12);
    expect(cloudMat.uniforms.uOutsideGhostOpacity.value).toBeCloseTo(0.16);
    expect(cloudMat.uniforms.uReliefScale.value).toBeCloseTo(0.65);
    expect(cloudMat.uniforms.uApertureScoped.value).toBe(1.0);
    expect(cloudMat.uniforms.uInstrumentFade.value).toBe(1.0);
    expect(cloudMat.uniforms.uPixelRatio.value).toBe(1.0);
    expect(cloudMat.uniforms.uFocusTarget.value).toBeInstanceOf(THREE.Vector3);
    expect((cloudMat.uniforms.uFocusTarget.value as THREE.Vector3).length()).toBe(0);

    cloudMat.dispose();
    bubbleMat.dispose();
  });

  it('supports custom scale-agnostic nearFadeRange, zoomFadeRange, opacity scales, and apertureScoping', () => {
    const pcMaterial = createCartographicHullMaterial({
      kind: 'bubble',
      color: '#60a5fa',
      accentColor: '#cbd5e1',
      nearFadeRange: [2.0, 8.0],
      zoomFadeRange: [40.0, 200.0],
      opacityScale: 0.48,
      closeOpacityScale: 0.95,
      outsideGhostOpacity: 0.12,
      reliefScale: 0.005,
      apertureScoped: false,
    });

    const nearRange = pcMaterial.uniforms.uNearFadeRange.value as THREE.Vector2;
    const zoomRange = pcMaterial.uniforms.uZoomFadeRange.value as THREE.Vector2;
    expect(nearRange.x).toBeCloseTo(2.0);
    expect(nearRange.y).toBeCloseTo(8.0);
    expect(zoomRange.x).toBeCloseTo(40.0);
    expect(zoomRange.y).toBeCloseTo(200.0);
    expect(pcMaterial.uniforms.uOpacityScale.value).toBeCloseTo(0.48);
    expect(pcMaterial.uniforms.uCloseOpacityScale.value).toBeCloseTo(0.95);
    expect(pcMaterial.uniforms.uOutsideGhostOpacity.value).toBeCloseTo(0.12);
    expect(pcMaterial.uniforms.uReliefScale.value).toBeCloseTo(0.005);
    expect(pcMaterial.uniforms.uApertureScoped.value).toBe(0.0);

    pcMaterial.dispose();
  });

  it('computes world-space position via modelMatrix at true 1x vertical metric scale in vertex shader', () => {
    expect(CARTOGRAPHIC_HULL_VERTEX_SHADER).not.toContain('uZExag');
    expect(CARTOGRAPHIC_HULL_VERTEX_SHADER).toContain('vec4 worldPos = modelMatrix * vec4(position, 1.0);');
    expect(CARTOGRAPHIC_HULL_VERTEX_SHADER).toContain('vWorldPos = worldPos.xyz;');
    expect(CARTOGRAPHIC_HULL_VERTEX_SHADER).toContain('vViewPos = mvPos.xyz;');
    expect(CARTOGRAPHIC_HULL_VERTEX_SHADER).toContain('vViewNormal = normalize(normalMatrix * normal);');
  });

  it('encodes exact CSS-pixel pitches, grazing edge feathering, aperture scoping, and zero rim outline in fragment shader', () => {
    expect(CARTOGRAPHIC_HULL_FRAGMENT_SHADER).toContain('gl_FragCoord.xy / max(1.0, uPixelRatio)');
    expect(CARTOGRAPHIC_HULL_FRAGMENT_SHADER).toContain('smoothstep(0.10, 0.64, ndotv)');

    // Zero rim outline terms
    expect(CARTOGRAPHIC_HULL_FRAGMENT_SHADER).not.toContain('rimTerm');
    expect(CARTOGRAPHIC_HULL_FRAGMENT_SHADER).not.toContain('ghostOutline');
    expect(CARTOGRAPHIC_HULL_FRAGMENT_SHADER).not.toContain('cleanRim');

    // Cloud horizontal staggered broken-stroke hachures (6.0 x 12.0 px) and alpha calibration
    expect(CARTOGRAPHIC_HULL_FRAGMENT_SHADER).toContain('floor(screenPx.y / 6.0)');
    expect(CARTOGRAPHIC_HULL_FRAGMENT_SHADER).toContain('mod(rowIdx, 2.0) * 6.0) / 12.0');
    expect(CARTOGRAPHIC_HULL_FRAGMENT_SHADER).toContain('smoothstep(0.35, 0.90, yLocal)');
    expect(CARTOGRAPHIC_HULL_FRAGMENT_SHADER).toContain('smoothstep(0.08, 0.36, edgeFeather)');
    expect(CARTOGRAPHIC_HULL_FRAGMENT_SHADER).toContain('edgeFeather * 0.05 + pattern * 0.54');

    // Bubble 45-degree diagonal hairline hatching (7.0 px) and alpha calibration
    expect(CARTOGRAPHIC_HULL_FRAGMENT_SHADER).toContain('(screenPx.x + screenPx.y) * 0.70710678');
    expect(CARTOGRAPHIC_HULL_FRAGMENT_SHADER).toContain('fract(u45 / 7.0)');
    expect(CARTOGRAPHIC_HULL_FRAGMENT_SHADER).toContain('smoothstep(0.32, 0.85, d45)');
    expect(CARTOGRAPHIC_HULL_FRAGMENT_SHADER).toContain('smoothstep(0.08, 0.38, edgeFeather)');
    expect(CARTOGRAPHIC_HULL_FRAGMENT_SHADER).toContain('edgeFeather * 0.04 + pattern * 0.46');

    // World-space 3D spherical aperture scoping & scale-agnostic fades
    expect(CARTOGRAPHIC_HULL_FRAGMENT_SHADER).toContain('length(vWorldPos - uFocusTarget)');
    expect(CARTOGRAPHIC_HULL_FRAGMENT_SHADER).toContain('pattern * uOutsideGhostOpacity');
    expect(CARTOGRAPHIC_HULL_FRAGMENT_SHADER).toContain('smoothstep(uNearFadeRange.x, uNearFadeRange.y, length(vViewPos))');
    expect(CARTOGRAPHIC_HULL_FRAGMENT_SHADER).toContain('smoothstep(uZoomFadeRange.x, uZoomFadeRange.y, uCamDist)');
    expect(CARTOGRAPHIC_HULL_FRAGMENT_SHADER).toContain('uInstrumentFade');
    expect(CARTOGRAPHIC_HULL_FRAGMENT_SHADER).toContain('uniform float uReliefScale;');
    expect(CARTOGRAPHIC_HULL_FRAGMENT_SHADER).toContain('clamp(vWorldPos.z * uReliefScale + 0.5, 0.0, 1.0)');
    expect(CARTOGRAPHIC_HULL_FRAGMENT_SHADER).not.toContain('vWorldPos.z * 0.65');
    expect(CARTOGRAPHIC_HULL_FRAGMENT_SHADER).toContain('clamp(alpha, 0.0, 0.78)');
  });
});
