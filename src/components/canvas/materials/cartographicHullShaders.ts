import * as THREE from 'three';

export type CartographicHullPatternMode = 'cloud-hachure' | 'cavity-hatch';
export type CartographicHullPatternCode = 0 | 1;

export interface CartographicHullMaterialParameters {
  readonly patternMode?: CartographicHullPatternMode;
  readonly instanced?: boolean;
  readonly useVertexConfidence?: boolean;
  readonly color?: THREE.ColorRepresentation;
  readonly secondaryColor?: THREE.ColorRepresentation;
  readonly opacity?: number;
  readonly confidence?: number;
  readonly pixelRatio?: number;
  readonly focusTarget?: THREE.Vector3 | readonly [number, number, number];
  readonly apertureRadius?: number;
  readonly outsideAlphaScale?: number;
  readonly opacityScale?: number;
  readonly closeOpacityScale?: number;
  readonly nearFadeRange?: THREE.Vector2 | readonly [number, number];
  readonly zoomFadeRange?: THREE.Vector2 | readonly [number, number];
  readonly camDist?: number;
  readonly side?: THREE.Side;
}

export interface CartographicHullUniforms {
  [uniform: string]: THREE.IUniform;
  uColor: THREE.IUniform<THREE.Color>;
  uSecondaryColor: THREE.IUniform<THREE.Color>;
  uOpacity: THREE.IUniform<number>;
  uPatternMode: THREE.IUniform<CartographicHullPatternCode>;
  uConfidence: THREE.IUniform<number>;
  uPixelRatio: THREE.IUniform<number>;
  uFocusTarget: THREE.IUniform<THREE.Vector3>;
  uApertureRadius: THREE.IUniform<number>;
  uOutsideAlphaScale: THREE.IUniform<number>;
  uOpacityScale: THREE.IUniform<number>;
  uCloseOpacityScale: THREE.IUniform<number>;
  uNearFadeRange: THREE.IUniform<THREE.Vector2>;
  uZoomFadeRange: THREE.IUniform<THREE.Vector2>;
  uCamDist: THREE.IUniform<number>;
}

export const CARTOGRAPHIC_HULL_DEFAULT_CLOUD_COLOR = '#2aa198';
export const CARTOGRAPHIC_HULL_DEFAULT_CAVITY_COLOR = '#6c71c4';
export const CARTOGRAPHIC_HULL_DEFAULT_SECONDARY_COLOR = '#4bae93';
export const CARTOGRAPHIC_HULL_DEFAULT_OUTSIDE_ALPHA_SCALE = 0.16;
export const CARTOGRAPHIC_HULL_DEFAULT_APERTURE_RADIUS = 3.0;
export const CARTOGRAPHIC_HULL_DEFAULT_CONFIDENCE = 1.0;
export const CARTOGRAPHIC_HULL_DEFAULT_OPACITY = 1.0;
export const CARTOGRAPHIC_HULL_DEFAULT_PIXEL_RATIO = 1.0;
export const CARTOGRAPHIC_HULL_DEFAULT_CAM_DIST = 28.0;
export const CARTOGRAPHIC_HULL_DEFAULT_NEAR_FADE: readonly [number, number] = [0.05, 0.35];
export const CARTOGRAPHIC_HULL_DEFAULT_ZOOM_FADE: readonly [number, number] = [1.0, 8.0];

export function resolvePatternModeCode(mode: CartographicHullPatternMode): CartographicHullPatternCode {
  return mode === 'cavity-hatch' ? 1 : 0;
}

export const CARTOGRAPHIC_HULL_VERTEX_SHADER = /* glsl */ `
  uniform float uConfidence;

  #ifdef HULL_INSTANCED
    attribute float aConfidence;
  #else
    #ifdef HULL_VERTEX_CONFIDENCE
      attribute float aConfidence;
    #endif
  #endif

  varying vec3 vWorldPos;
  varying vec3 vViewPos;
  varying vec3 vViewNormal;
  varying float vConfidence;

  void main() {
    vec3 safeNormal = length(normal) > 1e-4 ? normal : vec3(0.0, 0.0, 1.0);

    #ifdef USE_INSTANCING
      vec4 localPos = vec4(position, 1.0);
      vec4 instancedPos = instanceMatrix * localPos;
      vec4 worldPosition = modelMatrix * instancedPos;

      mat3 im = mat3(instanceMatrix);
      vec3 invScaleSq = vec3(
        max(1e-6, dot(im[0], im[0])),
        max(1e-6, dot(im[1], im[1])),
        max(1e-6, dot(im[2], im[2]))
      );
      vec3 instNormalRaw = im * (safeNormal / invScaleSq);
      vec3 objNormal = instNormalRaw / max(1e-4, length(instNormalRaw));
    #else
      vec4 worldPosition = modelMatrix * vec4(position, 1.0);
      vec3 objNormal = safeNormal / max(1e-4, length(safeNormal));
    #endif

    vec4 mvPosition = viewMatrix * worldPosition;
    vWorldPos = worldPosition.xyz;
    vViewPos = mvPosition.xyz;

    vec3 viewNormalRaw = normalMatrix * objNormal;
    vViewNormal = viewNormalRaw / max(1e-4, length(viewNormalRaw));

    #ifdef HULL_INSTANCED
      vConfidence = clamp(aConfidence, 0.0, 1.0);
    #else
      #ifdef HULL_VERTEX_CONFIDENCE
        vConfidence = clamp(aConfidence, 0.0, 1.0);
      #else
        vConfidence = clamp(uConfidence, 0.0, 1.0);
      #endif
    #endif

    gl_Position = projectionMatrix * mvPosition;
  }
`;

export const CARTOGRAPHIC_HULL_FRAGMENT_SHADER = /* glsl */ `
  uniform vec3 uColor;
  uniform vec3 uSecondaryColor;
  uniform float uOpacity;
  uniform int uPatternMode;
  uniform float uPixelRatio;
  uniform vec3 uFocusTarget;
  uniform float uApertureRadius;
  uniform float uOutsideAlphaScale;
  uniform float uOpacityScale;
  uniform float uCloseOpacityScale;
  uniform vec2 uNearFadeRange;
  uniform vec2 uZoomFadeRange;
  uniform float uCamDist;

  varying vec3 vWorldPos;
  varying vec3 vViewPos;
  varying vec3 vViewNormal;
  varying float vConfidence;

  float evaluateCloudHachure(vec2 screenPx, float confidence) {
    float rowPitch = 6.0;
    float dashCycle = 12.0;
    float rowIdx = floor(screenPx.y / rowPitch);
    float distY = abs(fract(screenPx.y / rowPitch) - 0.5) * rowPitch;
    float stagger = mod(rowIdx, 2.0) * 6.0;
    float dashDist = abs(fract((screenPx.x + stagger) / dashCycle) - 0.5) * dashCycle;

    float halfWidth = mix(0.35, 0.90, confidence);
    float strokeY = 1.0 - smoothstep(max(0.0, halfWidth - 0.42), halfWidth + 0.42, distY);

    float duty = mix(0.24, 0.76, confidence);
    float dashHalf = 0.5 * duty * dashCycle;
    float dashMask = 1.0 - smoothstep(max(0.0, dashHalf - 0.55), dashHalf + 0.55, dashDist);
    float hachure = strokeY * dashMask;
    return mix(0.05, 0.54, hachure);
  }

  float evaluateCavityHatch(vec2 screenPx, float confidence) {
    float u45 = (screenPx.x + screenPx.y) * 0.70710678;
    float v45 = (screenPx.x - screenPx.y) * 0.70710678;
    float pitch = 7.0;
    float lineIdx = floor(u45 / pitch);
    float distPerp = abs(fract(u45 / pitch) - 0.5) * pitch;

    float halfWidth = mix(0.32, 0.85, confidence);
    float lineMask = 1.0 - smoothstep(max(0.0, halfWidth - 0.40), halfWidth + 0.40, distPerp);

    float dashCycle = 14.0;
    float vStagger = mod(lineIdx, 2.0) * 7.0;
    float dashDist = abs(fract((v45 + vStagger) / dashCycle) - 0.5) * dashCycle;
    float dashDuty = mix(0.30, 0.72, clamp((confidence - 0.25) / 0.50, 0.0, 1.0));
    float dashHalf = 0.5 * dashDuty * dashCycle;
    float brokenDash = 1.0 - smoothstep(max(0.0, dashHalf - 0.55), dashHalf + 0.55, dashDist);
    float dashMask = confidence >= 0.85 ? 1.0 : brokenDash;

    float hatch = lineMask * dashMask;
    return mix(0.04, 0.46, hatch);
  }

  void main() {
    vec2 screenPx = gl_FragCoord.xy / max(1.0, uPixelRatio);

    vec3 nView = vViewNormal / max(1e-4, length(vViewNormal));
    vec3 vDir = (-vViewPos) / max(1e-4, length(vViewPos));
    float ndotv = abs(dot(nView, vDir));
    float edgeFeather = smoothstep(0.10, 0.64, ndotv);

    float viewDist = length(vViewPos);
    float nearEdge0 = uNearFadeRange.x;
    float nearEdge1 = max(nearEdge0 + 1e-4, uNearFadeRange.y);
    float nearFade = smoothstep(nearEdge0, nearEdge1, viewDist);

    float zoomEdge0 = uZoomFadeRange.x;
    float zoomEdge1 = max(zoomEdge0 + 1e-4, uZoomFadeRange.y);
    float scaleFactor = mix(uCloseOpacityScale, uOpacityScale, smoothstep(zoomEdge0, zoomEdge1, uCamDist));

    float safeAperture = max(1e-4, uApertureRadius);
    float r = length(vWorldPos - uFocusTarget);
    float apertureMix = smoothstep(0.92 * safeAperture, 1.06 * safeAperture, r);
    float scopeAlpha = mix(1.0, uOutsideAlphaScale, apertureMix);

    float patternAlpha = (uPatternMode == 1)
      ? evaluateCavityHatch(screenPx, vConfidence)
      : evaluateCloudHachure(screenPx, vConfidence);

    float finalAlpha = patternAlpha * edgeFeather * nearFade * scaleFactor * scopeAlpha * uOpacity;
    if (finalAlpha <= 0.002) {
      discard;
    }

    vec3 inkCol = mix(uColor, uSecondaryColor, 0.25 * apertureMix);
    gl_FragColor = vec4(inkCol, clamp(finalAlpha, 0.0, 1.0));
  }
`;
