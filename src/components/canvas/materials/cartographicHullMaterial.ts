import * as THREE from 'three';

export type CartographicHullKind = 'cloud' | 'bubble';

export interface CartographicHullMaterialOptions {
  readonly kind: CartographicHullKind;
  readonly color: string;
  readonly accentColor: string;
  readonly nearFadeRange?: readonly [number, number];
  readonly zoomFadeRange?: readonly [number, number];
  readonly opacityScale?: number;
  readonly closeOpacityScale?: number;
  readonly outsideGhostOpacity?: number;
  readonly reliefScale?: number;
  readonly apertureScoped?: boolean;
}

export const DEFAULT_CARTOGRAPHIC_HULL_NEAR_FADE_RANGE: readonly [number, number] = [0.22, 0.90];
export const DEFAULT_CARTOGRAPHIC_HULL_ZOOM_FADE_RANGE: readonly [number, number] = [9.0, 36.0];
export const DEFAULT_CARTOGRAPHIC_HULL_OPACITY_SCALE = 0.62;
export const DEFAULT_CARTOGRAPHIC_HULL_CLOSE_OPACITY_SCALE = 1.12;
export const DEFAULT_CARTOGRAPHIC_HULL_OUTSIDE_GHOST_OPACITY = 0.16;
export const DEFAULT_CARTOGRAPHIC_HULL_RELIEF_SCALE = 0.65;

const DEFAULT_CLOUD_ACCENT_MIX = 0.45;
const DEFAULT_BUBBLE_ACCENT_MIX = 0.32;
const DEFAULT_APERTURE_RADIUS = 4.5;
const DEFAULT_CAMERA_DISTANCE = 52.0;

/**
 * Vertex shader operating at true 1x vertical metric scale and exporting
 * world-space coordinates via `modelMatrix` so 3D aperture scoping remains
 * exact under parent cross-scale `sceneScale` transforms.
 */
export const CARTOGRAPHIC_HULL_VERTEX_SHADER = /* glsl */ `
  varying vec3 vViewNormal;
  varying vec3 vViewPos;
  varying vec3 vWorldPos;

  void main() {
    vec4 worldPos = modelMatrix * vec4(position, 1.0);
    vWorldPos = worldPos.xyz;

    vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
    vViewPos = mvPos.xyz;
    vViewNormal = normalize(normalMatrix * normal);
    gl_Position = projectionMatrix * mvPos;
  }
`;

/**
 * Fragment shader rendering Ordnance Survey-style perspective-invariant screen-space
 * cartographic hatching/hachures (clouds: 6x12 CSS-px staggered broken strokes;
 * bubbles: 7 CSS-px 45-degree hairline hatching) with grazing-silhouette feathering,
 * zero rim outlines, scale-agnostic fade ranges, and 3D spherical aperture attenuation.
 */
export const CARTOGRAPHIC_HULL_FRAGMENT_SHADER = /* glsl */ `
  precision highp float;

  uniform float uCamDist;
  uniform float uOpacityScale;
  uniform float uCloseOpacityScale;
  uniform float uOutsideGhostOpacity;
  uniform float uReliefScale;
  uniform float uAccentMix;
  uniform float uKind;
  uniform float uPixelRatio;
  uniform vec3 uFocusTarget;
  uniform float uApertureRadius;
  uniform float uApertureScoped;
  uniform float uInstrumentFade;
  uniform vec2 uNearFadeRange;
  uniform vec2 uZoomFadeRange;
  uniform vec3 uColor;
  uniform vec3 uAccentColor;

  varying vec3 vViewNormal;
  varying vec3 vViewPos;
  varying vec3 vWorldPos;

  void main() {
    float ndotv = abs(dot(normalize(vViewNormal), normalize(-vViewPos)));
    float edgeFeather = smoothstep(0.10, 0.64, ndotv);

    float outsideMix = uApertureScoped > 0.5
      ? smoothstep(uApertureRadius * 0.92, uApertureRadius * 1.06, length(vWorldPos - uFocusTarget))
      : 0.0;

    vec2 screenPx = gl_FragCoord.xy / max(1.0, uPixelRatio);
    float pattern = 0.0;
    float insideAlpha = 0.0;

    if (uKind > 0.5) {
      // Clouds: staggered horizontal broken-stroke hachures at 6.0 x 12.0 CSS-px pitch
      float rowIdx = floor(screenPx.y / 6.0);
      float yLocal = abs(fract(screenPx.y / 6.0) - 0.5) * 6.0;
      float lineMask = 1.0 - smoothstep(0.35, 0.90, yLocal);
      float xPhase = fract((screenPx.x + mod(rowIdx, 2.0) * 6.0) / 12.0);
      float dashMask = smoothstep(0.08, 0.16, xPhase) * (1.0 - smoothstep(0.56, 0.64, xPhase));
      pattern = lineMask * dashMask * smoothstep(0.08, 0.36, edgeFeather);
      insideAlpha = edgeFeather * 0.05 + pattern * 0.54;
    } else {
      // Bubbles (cavities): 45-degree hairline hatching at 7.0 CSS-px pitch
      float u45 = (screenPx.x + screenPx.y) * 0.70710678;
      float d45 = abs(fract(u45 / 7.0) - 0.5) * 7.0;
      float hatchLine = 1.0 - smoothstep(0.32, 0.85, d45);
      pattern = hatchLine * smoothstep(0.08, 0.38, edgeFeather);
      insideAlpha = edgeFeather * 0.04 + pattern * 0.46;
    }

    float outsideAlpha = pattern * uOutsideGhostOpacity;
    float baseMask = mix(insideAlpha, outsideAlpha, outsideMix);
    if (baseMask <= 0.004) discard;

    float nearFade = smoothstep(uNearFadeRange.x, uNearFadeRange.y, length(vViewPos));
    float zoomMix = smoothstep(uZoomFadeRange.x, uZoomFadeRange.y, uCamDist);
    float scaleFactor = mix(uCloseOpacityScale, uOpacityScale, zoomMix);

    float alpha = baseMask * nearFade * scaleFactor * uInstrumentFade;
    if (alpha <= 0.008) discard;

    float relief = clamp(vWorldPos.z * uReliefScale + 0.5, 0.0, 1.0);
    vec3 col = mix(uColor, uAccentColor, uAccentMix * (1.0 - ndotv * 0.4) * (0.6 + 0.4 * relief));
    col = mix(col, uAccentColor, outsideMix * 0.20);
    gl_FragColor = vec4(col, clamp(alpha, 0.0, 0.78));
  }
`;

/**
 * Instantiates a hook-free cartographic hull `THREE.ShaderMaterial` for clouds
 * or bubble cavities. Consumers must dispose the returned material inside a
 * colocated `useEffect` cleanup.
 */
export function createCartographicHullMaterial(
  options: CartographicHullMaterialOptions,
): THREE.ShaderMaterial {
  const {
    kind,
    color,
    accentColor,
    nearFadeRange = DEFAULT_CARTOGRAPHIC_HULL_NEAR_FADE_RANGE,
    zoomFadeRange = DEFAULT_CARTOGRAPHIC_HULL_ZOOM_FADE_RANGE,
    opacityScale = DEFAULT_CARTOGRAPHIC_HULL_OPACITY_SCALE,
    closeOpacityScale = DEFAULT_CARTOGRAPHIC_HULL_CLOSE_OPACITY_SCALE,
    outsideGhostOpacity = DEFAULT_CARTOGRAPHIC_HULL_OUTSIDE_GHOST_OPACITY,
    reliefScale = DEFAULT_CARTOGRAPHIC_HULL_RELIEF_SCALE,
    apertureScoped = true,
  } = options;

  const isCloud = kind === 'cloud';

  return new THREE.ShaderMaterial({
    vertexShader: CARTOGRAPHIC_HULL_VERTEX_SHADER,
    fragmentShader: CARTOGRAPHIC_HULL_FRAGMENT_SHADER,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    uniforms: {
      uCamDist: { value: DEFAULT_CAMERA_DISTANCE },
      uOpacityScale: { value: opacityScale },
      uCloseOpacityScale: { value: closeOpacityScale },
      uOutsideGhostOpacity: { value: outsideGhostOpacity },
      uReliefScale: { value: reliefScale },
      uAccentMix: { value: isCloud ? DEFAULT_CLOUD_ACCENT_MIX : DEFAULT_BUBBLE_ACCENT_MIX },
      uKind: { value: isCloud ? 1.0 : 0.0 },
      uPixelRatio: { value: 1.0 },
      uFocusTarget: { value: new THREE.Vector3(0, 0, 0) },
      uApertureRadius: { value: DEFAULT_APERTURE_RADIUS },
      uApertureScoped: { value: apertureScoped ? 1.0 : 0.0 },
      uInstrumentFade: { value: 1.0 },
      uNearFadeRange: { value: new THREE.Vector2(nearFadeRange[0], nearFadeRange[1]) },
      uZoomFadeRange: { value: new THREE.Vector2(zoomFadeRange[0], zoomFadeRange[1]) },
      uColor: { value: new THREE.Color(color) },
      uAccentColor: { value: new THREE.Color(accentColor) },
    },
  });
}
