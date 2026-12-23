import * as THREE from 'three';
import { GALAXY_CONFIDENCE_SOLID_THRESHOLD } from '../../../config/galacticConstants';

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
export const CARTOGRAPHIC_HULL_DEFAULT_APERTURE_RADIUS = 3_000.0;
export const CARTOGRAPHIC_HULL_DEFAULT_CONFIDENCE = 1.0;
export const CARTOGRAPHIC_HULL_DEFAULT_OPACITY = 1.0;
export const CARTOGRAPHIC_HULL_DEFAULT_PIXEL_RATIO = 1.0;
export const CARTOGRAPHIC_HULL_DEFAULT_CAM_DIST = 28_000.0;
export const CARTOGRAPHIC_HULL_DEFAULT_NEAR_FADE: readonly [number, number] = [50.0, 350.0];
export const CARTOGRAPHIC_HULL_DEFAULT_ZOOM_FADE: readonly [number, number] = [1_000.0, 8_000.0];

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

  varying vec3 vDataPos;
  varying float vModelScale;
  varying vec3 vViewPos;
  varying vec3 vViewNormal;
  varying float vConfidence;

  void main() {
    vec3 safeNormal = length(normal) > 1e-4 ? normal : vec3(0.0, 0.0, 1.0);
    float modelScaleSq = max(1e-12, dot(modelMatrix[0].xyz, modelMatrix[0].xyz));
    float modelScale = sqrt(modelScaleSq);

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
      vec4 mvPosition = viewMatrix * worldPosition;
      float maxSemiAxisSq = max(invScaleSq.x, max(invScaleSq.y, invScaleSq.z)) * modelScaleSq;
      float minProjRadius = max(1e-5, abs(mvPosition.z) * 0.0025);
      if (maxSemiAxisSq < minProjRadius * minProjRadius) {
        gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
        return;
      }
      vec3 instNormalRaw = im * (safeNormal / invScaleSq);
      vec3 objNormal = instNormalRaw / max(1e-4, length(instNormalRaw));
      vDataPos = instancedPos.xyz;
    #else
      vec4 worldPosition = modelMatrix * vec4(position, 1.0);
      vec4 mvPosition = viewMatrix * worldPosition;
      vec3 objNormal = safeNormal / max(1e-4, length(safeNormal));
      vDataPos = position;
    #endif

    vModelScale = modelScale;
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
  #define GALAXY_CONFIDENCE_SOLID_THRESHOLD ${GALAXY_CONFIDENCE_SOLID_THRESHOLD.toFixed(3)}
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

  varying vec3 vDataPos;
  varying float vModelScale;
  varying vec3 vViewPos;
  varying vec3 vViewNormal;
  varying float vConfidence;

  float evaluateCloudHachure(vec2 screenPx, float confidence, float interiorWash) {
    float rowPitch = 6.0;
    float dashCycle = 12.0;
    float rowIdx = floor(screenPx.y / rowPitch);
    float distY = abs(fract(screenPx.y / rowPitch) - 0.5) * rowPitch;
    float stagger = mod(rowIdx, 2.0) * 6.0;
    float dashDist = abs(fract((screenPx.x + stagger) / dashCycle) - 0.5) * dashCycle;

    float halfWidth = mix(0.35, 0.90, confidence);
    if (interiorWash <= 0.001 && distY >= halfWidth + 0.42) { return 0.0; }
    float strokeY = 1.0 - smoothstep(max(0.0, halfWidth - 0.42), halfWidth + 0.42, distY);

    float duty = mix(0.24, 0.76, confidence);
    float dashHalf = 0.5 * duty * dashCycle;
    float dashMask = 1.0 - smoothstep(max(0.0, dashHalf - 0.55), dashHalf + 0.55, dashDist);
    float hachure = strokeY * dashMask;
    return mix(interiorWash, 0.54, hachure);
  }

  float evaluateCavityHatch(vec2 screenPx, float confidence, float interiorWash) {
    float u45 = (screenPx.x + screenPx.y) * 0.70710678;
    float pitch = 7.0;
    float distPerp = abs(fract(u45 / pitch) - 0.5) * pitch;
    float halfWidth = mix(0.32, 0.85, confidence);
    if (interiorWash <= 0.001 && distPerp >= halfWidth + 0.40) { return 0.0; }

    float v45 = (screenPx.x - screenPx.y) * 0.70710678;
    float lineIdx = floor(u45 / pitch);
    float lineMask = 1.0 - smoothstep(max(0.0, halfWidth - 0.40), halfWidth + 0.40, distPerp);

    float dashCycle = 14.0;
    float vStagger = mod(lineIdx, 2.0) * 7.0;
    float dashDist = abs(fract((v45 + vStagger) / dashCycle) - 0.5) * dashCycle;
    float dashDuty = mix(0.30, 0.72, clamp((confidence - 0.25) / 0.50, 0.0, 1.0));
    float dashHalf = 0.5 * dashDuty * dashCycle;
    float brokenDash = 1.0 - smoothstep(max(0.0, dashHalf - 0.55), dashHalf + 0.55, dashDist);
    float dashMask = confidence >= GALAXY_CONFIDENCE_SOLID_THRESHOLD ? 1.0 : brokenDash;

    float hatch = lineMask * dashMask;
    return mix(interiorWash, 0.46, hatch);
  }

  void main() {
    if (uOpacity <= 0.004) {
      discard;
    }

    float zoomEdge0 = uZoomFadeRange.x;
    float zoomEdge1 = max(zoomEdge0 + 1e-4, uZoomFadeRange.y);
    float scaleFactor = mix(uCloseOpacityScale, uOpacityScale, smoothstep(zoomEdge0, zoomEdge1, uCamDist));
    if (scaleFactor * uOpacity <= 0.004) {
      discard;
    }

    float safeAperture = max(1e-4, uApertureRadius);
    vec3 dData = vDataPos - uFocusTarget;
    float rSq = dot(dData, dData);
    float farEdge = 6.5 * safeAperture;
    if (rSq >= farEdge * farEdge) {
      discard;
    }
    float innerEdge = 0.92 * safeAperture;
    float outerEdge = 1.06 * safeAperture;
    float farFadeStart = 3.2 * safeAperture;
    float rWorld = (rSq > innerEdge * innerEdge && rSq < outerEdge * outerEdge) || rSq > farFadeStart * farFadeStart
      ? sqrt(rSq)
      : 0.0;
    float apertureMix = rSq <= innerEdge * innerEdge
      ? 0.0
      : (rSq >= outerEdge * outerEdge ? 1.0 : smoothstep(innerEdge, outerEdge, rWorld));
    float farFade = rSq <= farFadeStart * farFadeStart
      ? 1.0
      : 1.0 - smoothstep(farFadeStart, farEdge, rWorld);
    float scopeAlpha = mix(1.0, uOutsideAlphaScale, apertureMix) * farFade;
    if (scopeAlpha * scaleFactor * uOpacity <= 0.004) {
      discard;
    }

    vec2 screenPx = gl_FragCoord.xy / max(1.0, uPixelRatio);
    if (apertureMix >= 0.999) {
      float gapDist = (uPatternMode == 1)
        ? abs(fract(((screenPx.x + screenPx.y) * 0.70710678) / 7.0) - 0.5) * 7.0
        : abs(fract(screenPx.y / 6.0) - 0.5) * 6.0;
      if (gapDist >= 1.32) {
        discard;
      }
    }

    vec3 nView = vViewNormal * inversesqrt(max(1e-8, dot(vViewNormal, vViewNormal)));
    float viewDistSq = max(1e-8, dot(vViewPos, vViewPos));
    float invViewDist = inversesqrt(viewDistSq);
    float viewDist = (viewDistSq * invViewDist) / max(1e-6, vModelScale);
    vec3 vDir = (-vViewPos) * invViewDist;
    float ndotv = abs(dot(nView, vDir));
    if (ndotv <= 0.105) {
      discard;
    }
    float edgeFeather = smoothstep(0.10, 0.64, ndotv);

    float nearEdge0 = uNearFadeRange.x;
    float nearEdge1 = max(nearEdge0 + 1e-4, uNearFadeRange.y);
    float nearFade = smoothstep(nearEdge0, nearEdge1, viewDist);

    float baseEnvelope = edgeFeather * nearFade * scaleFactor * scopeAlpha * uOpacity;
    if (baseEnvelope <= 0.004) {
      discard;
    }

    float interiorWash = (uPatternMode == 1)
      ? mix(0.04, 0.0, apertureMix)
      : mix(0.05, 0.0, apertureMix);
    float patternAlpha = (uPatternMode == 1)
      ? evaluateCavityHatch(screenPx, vConfidence, interiorWash)
      : evaluateCloudHachure(screenPx, vConfidence, interiorWash);

    float finalAlpha = patternAlpha * baseEnvelope;
    if (finalAlpha <= 0.002) {
      discard;
    }

    vec3 inkCol = mix(uColor, uSecondaryColor, 0.25 * apertureMix);
    gl_FragColor = vec4(inkCol, clamp(finalAlpha, 0.0, 1.0));
  }
`;
