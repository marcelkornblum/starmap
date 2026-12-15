import * as THREE from 'three';
import type { DevicePerformanceTier } from '../../../../services/deviceTierService';

export const DEFAULT_VOLUMETRIC_INTENSITY_SCALE = 1.0;
export const DEFAULT_VOLUMETRIC_OUTSIDE_SCALE = 0.07;
export const MAX_VOLUMETRIC_STEPS = 26;

export const VOLUMETRIC_TIER_QUALITY: Readonly<
  Record<DevicePerformanceTier, { readonly steps: number; readonly maxPixelRatio: number }>
> = {
  tier1: { steps: 16, maxPixelRatio: 1.0 },
  tier2: { steps: 22, maxPixelRatio: 1.5 },
  tier3: { steps: 26, maxPixelRatio: 2.0 },
};

export interface RelativeVolumetricUniforms {
  readonly [uniform: string]: THREE.IUniform<unknown>;
  uDiscFieldTex: THREE.IUniform<THREE.Data3DTexture | null>;
  uLocalFieldTex: THREE.IUniform<THREE.Data3DTexture | null>;
  uDiscBoundsMin: THREE.IUniform<THREE.Vector3>;
  uDiscBoundsMax: THREE.IUniform<THREE.Vector3>;
  uLocalBoundsMin: THREE.IUniform<THREE.Vector3>;
  uLocalBoundsMax: THREE.IUniform<THREE.Vector3>;
  uDiscDims: THREE.IUniform<THREE.Vector3>;
  uLocalDims: THREE.IUniform<THREE.Vector3>;
  uChannelScalesDisc: THREE.IUniform<THREE.Vector4>;
  uChannelScalesLocal: THREE.IUniform<THREE.Vector4>;
  uSlabCenter: THREE.IUniform<THREE.Vector3>;
  uZHalfClip: THREE.IUniform<number>;
  uGalacticCenter: THREE.IUniform<THREE.Vector3>;
  uDiscOuterCutoffKpc: THREE.IUniform<number>;
  uModelMatrix: THREE.IUniform<THREE.Matrix4>;
  uInvModelMatrix: THREE.IUniform<THREE.Matrix4>;
  uFocusTarget: THREE.IUniform<THREE.Vector3>;
  uApertureRadius: THREE.IUniform<number>;
  uBaselineDensity: THREE.IUniform<number>;
  uIntensityScale: THREE.IUniform<number>;
  uOutsideScale: THREE.IUniform<number>;
  uInstrumentFade: THREE.IUniform<number>;
  uPixelRatio: THREE.IUniform<number>;
  uSteps: THREE.IUniform<number>;
  uArmColor: THREE.IUniform<THREE.Color>;
  uMinorColor: THREE.IUniform<THREE.Color>;
  uBarColor: THREE.IUniform<THREE.Color>;
  uCloudColor: THREE.IUniform<THREE.Color>;
  uBubbleColor: THREE.IUniform<THREE.Color>;
  uFocusColor: THREE.IUniform<THREE.Color>;
}

export const RELATIVE_VERTEX_SHADER = /* glsl */ `
  varying vec3 vLocalPos;

  void main() {
    vLocalPos = position;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

export const RELATIVE_FRAGMENT_SHADER = /* glsl */ `
  precision highp float;
  precision highp sampler3D;

  varying vec3 vLocalPos;

  uniform sampler3D uDiscFieldTex;
  uniform sampler3D uLocalFieldTex;
  uniform vec3 uDiscBoundsMin;
  uniform vec3 uDiscBoundsMax;
  uniform vec3 uLocalBoundsMin;
  uniform vec3 uLocalBoundsMax;
  uniform vec3 uDiscDims;
  uniform vec3 uLocalDims;
  uniform vec4 uChannelScalesDisc;
  uniform vec4 uChannelScalesLocal;
  uniform vec3 uSlabCenter;
  uniform float uZHalfClip;
  uniform vec3 uGalacticCenter;
  uniform float uDiscOuterCutoffKpc;
  uniform mat4 uModelMatrix;
  uniform mat4 uInvModelMatrix;

  uniform vec3 uFocusTarget;
  uniform float uApertureRadius;
  uniform float uBaselineDensity;
  uniform float uIntensityScale;
  uniform float uOutsideScale;
  uniform float uInstrumentFade;
  uniform float uPixelRatio;
  uniform float uSteps;

  uniform vec3 uArmColor;
  uniform vec3 uMinorColor;
  uniform vec3 uBarColor;
  uniform vec3 uCloudColor;
  uniform vec3 uBubbleColor;
  uniform vec3 uFocusColor;

  float hash12(vec2 p) {
    vec3 p3 = fract(vec3(p.xyx) * 0.1031);
    p3 += dot(p3, p3.yzx + 33.33);
    return fract((p3.x + p3.y) * p3.z);
  }

  vec4 sampleDualField(vec3 pos) {
    vec3 dSpan = max(uDiscBoundsMax - uDiscBoundsMin, vec3(1e-5));
    vec3 dNorm = clamp((pos - uDiscBoundsMin) / dSpan, 0.0, 1.0);
    vec3 dUvw = (vec3(0.5) + dNorm * max(uDiscDims - vec3(1.0), vec3(0.0))) / max(uDiscDims, vec3(1.0));
    vec4 discSample = texture(uDiscFieldTex, dUvw) * uChannelScalesDisc;

    vec3 lSpan = max(uLocalBoundsMax - uLocalBoundsMin, vec3(1e-5));
    vec3 lNorm = (pos - uLocalBoundsMin) / lSpan;
    if (all(greaterThanEqual(lNorm, vec3(0.0))) && all(lessThanEqual(lNorm, vec3(1.0)))) {
      vec3 lUvw = (vec3(0.5) + lNorm * max(uLocalDims - vec3(1.0), vec3(0.0))) / max(uLocalDims, vec3(1.0));
      vec4 localSample = texture(uLocalFieldTex, lUvw) * uChannelScalesLocal;
      vec3 edgeDist = abs(lNorm - 0.5) * 2.0;
      float edgeMax = max(edgeDist.x, max(edgeDist.y, edgeDist.z));
      float blendToDisc = smoothstep(0.82, 0.99, edgeMax);
      return mix(localSample, discSample, blendToDisc);
    }
    return discSample;
  }

  vec4 applyStaggeredHalftoneStipple(vec3 accumCol, float outAlpha, float pixelRatio) {
    vec2 screenPx = gl_FragCoord.xy / max(1.0, pixelRatio);
    float luma = max(accumCol.r, max(accumCol.g, accumCol.b));
    float intensity = clamp(max(outAlpha * 1.15, luma * 0.92), 0.0, 1.0);
    vec3 inkCol = luma > 0.01 ? clamp(accumCol / max(0.32, luma) * 1.05, 0.0, 1.25) : accumCol;

    vec2 cell = vec2(8.0, 6.0);
    float row = floor(screenPx.y / cell.y);
    vec2 shifted = vec2(screenPx.x + mod(row, 2.0) * 4.0, screenPx.y);
    vec2 local = (fract(shifted / cell) - 0.5) * cell;
    float distPx = length(local);
    float dotR = mix(0.45, 2.35, smoothstep(0.05, 0.92, intensity));
    float dotMask = (1.0 - smoothstep(dotR - 0.48, dotR + 0.48, distPx)) * smoothstep(0.04, 0.14, intensity);

    float washAlpha = outAlpha * 0.16;
    float finalAlpha = clamp(washAlpha + dotMask * mix(0.26, 0.88, intensity), 0.0, 0.92) * uInstrumentFade;
    vec3 finalCol = mix(accumCol * 0.6, inkCol, dotMask);
    return vec4(finalCol, finalAlpha);
  }

  void main() {
    if (uInstrumentFade <= 0.005) discard;

    vec3 rayOrigin = (uInvModelMatrix * vec4(cameraPosition, 1.0)).xyz + uSlabCenter;
    vec3 hitGalaxy = vLocalPos + uSlabCenter;
    vec3 rayDir = normalize(hitGalaxy - rayOrigin);

    vec3 safeDir = rayDir + vec3(
      rayDir.x >= 0.0 ? 1e-6 : -1e-6,
      rayDir.y >= 0.0 ? 1e-6 : -1e-6,
      rayDir.z >= 0.0 ? 1e-6 : -1e-6
    );
    vec3 invDir = 1.0 / safeDir;
    vec3 t0 = (uDiscBoundsMin - rayOrigin) * invDir;
    vec3 t1 = (uDiscBoundsMax - rayOrigin) * invDir;
    vec3 tMinV = min(t0, t1);
    vec3 tMaxV = max(t0, t1);
    float tNear = max(max(tMinV.x, tMinV.y), tMinV.z);
    float tFar = min(min(tMaxV.x, tMaxV.y), tMaxV.z);
    if (tFar <= max(0.0, tNear)) discard;

    vec3 focusLocal = (uInvModelMatrix * vec4(uFocusTarget, 1.0)).xyz + uSlabCenter;
    float localCamDist = length(focusLocal - rayOrigin);
    float zoomT = clamp((localCamDist - 1.2) / 36.0, 0.0, 1.0);
    float tFocus = dot(focusLocal - rayOrigin, rayDir);
    float halfSpan = mix(2.4, 28.0, zoomT);
    float tStart = max(0.0, max(tNear, tFocus - halfSpan));
    float tEnd = min(tFar, tFocus + halfSpan);

    if (abs(rayDir.z) > 1e-6) {
      float tz0 = (-uZHalfClip - rayOrigin.z) / rayDir.z;
      float tz1 = (uZHalfClip - rayOrigin.z) / rayDir.z;
      tStart = max(tStart, min(tz0, tz1));
      tEnd = min(tEnd, max(tz0, tz1));
    } else if (abs(rayOrigin.z) > uZHalfClip) {
      discard;
    }

    float span = tEnd - tStart;
    if (span <= 0.005) discard;

    const int MAX_STEPS = ${MAX_VOLUMETRIC_STEPS};
    int activeSteps = clamp(int(uSteps + 0.5), 1, MAX_STEPS);
    float dt = span / float(activeSteps);
    float jitter = hash12(gl_FragCoord.xy) * dt;

    float lumScale = mix(0.62, 1.0, pow(zoomT, 0.45)) * uIntensityScale;
    float maxAlpha = mix(0.46, 0.92, pow(zoomT, 0.45)) * uIntensityScale;
    float adaptiveGain = mix(2.0, 1.5, smoothstep(0.35, 0.90, clamp(uBaselineDensity / 0.55, 0.0, 1.0)));
    float baseSubStellar = uBaselineDensity * mix(0.32, 0.0, zoomT);
    float baseSubGas = uBaselineDensity * mix(0.15, 0.0, zoomT);

    vec3 accum = vec3(0.0);
    float trans = 1.0;

    for (int i = 0; i < MAX_STEPS; i++) {
      if (i >= activeSteps) break;
      float t = tStart + (float(i) + 0.35) * dt + jitter * 0.5;
      if (t >= tEnd || trans < 0.05) break;

      vec3 pos = rayOrigin + rayDir * t;
      float rGc = length(pos.xy - uGalacticCenter.xy);
      float outerFade = 1.0 - smoothstep(uDiscOuterCutoffKpc - 1.5, uDiscOuterCutoffKpc + 1.5, rGc);
      if (outerFade <= 0.002) continue;

      vec4 raw = sampleDualField(pos);
      float bubbleVoid = clamp(raw.a, 0.0, 1.0);
      float carvedArm = raw.r * (1.0 - bubbleVoid);
      float carvedGas = raw.b * (1.0 - bubbleVoid);
      float barTerm = raw.g;

      float relStellar = max(0.0, (carvedArm + barTerm) * adaptiveGain - baseSubStellar);
      float relBar = max(0.0, barTerm * adaptiveGain);
      float relGas = max(0.0, carvedGas * adaptiveGain - baseSubGas);
      float d = max(relStellar, relGas * 0.95) * outerFade;

      if (d > 0.02) {
        vec3 worldPos = (uModelMatrix * vec4(pos - uSlabCenter, 1.0)).xyz;
        float outsideMix = uOutsideScale < 0.999
          ? smoothstep(uApertureRadius * 0.94, uApertureRadius * 1.04, length(worldPos - uFocusTarget))
          : 0.0;
        float scopeFactor = mix(1.0, uOutsideScale, outsideMix);

        vec3 col = mix(uMinorColor, uArmColor, smoothstep(0.12, 0.60, relStellar));
        col = mix(col, uFocusColor, smoothstep(0.65, 1.20, relStellar));
        col = mix(col, uBarColor, clamp(relBar * 0.78, 0.0, 0.95));
        col = mix(col, uCloudColor, clamp(relGas * 0.90, 0.0, 0.92));
        float rimBand = smoothstep(0.08, 0.38, bubbleVoid) * (1.0 - smoothstep(0.68, 0.92, bubbleVoid));
        col = mix(col, uBubbleColor, clamp(rimBand * 0.55, 0.0, 0.65));
        col = mix(col, uMinorColor, outsideMix * 0.55);

        float sigma = d * dt * mix(1.05, 0.58, zoomT) * mix(1.0, 0.28, outsideMix);
        float stepAlpha = 1.0 - exp(-sigma);
        accum += trans * col * stepAlpha * (1.85 * lumScale * scopeFactor);
        trans *= (1.0 - stepAlpha);
      }
    }

    float outAlpha = clamp((1.0 - trans) * lumScale, 0.0, maxAlpha);
    if (outAlpha < 0.01) discard;
    vec4 shaded = applyStaggeredHalftoneStipple(accum, outAlpha, uPixelRatio);
    if (shaded.a < 0.01) discard;
    gl_FragColor = shaded;
  }
`;

export function createRelativeVolumetricUniforms(): RelativeVolumetricUniforms {
  return {
    uDiscFieldTex: { value: null },
    uLocalFieldTex: { value: null },
    uDiscBoundsMin: { value: new THREE.Vector3(-10, -19, -1.5) },
    uDiscBoundsMax: { value: new THREE.Vector3(26.5, 19, 1.5) },
    uLocalBoundsMin: { value: new THREE.Vector3(-2, -2, -0.8) },
    uLocalBoundsMax: { value: new THREE.Vector3(2, 2, 0.8) },
    uDiscDims: { value: new THREE.Vector3(1, 1, 1) },
    uLocalDims: { value: new THREE.Vector3(1, 1, 1) },
    uChannelScalesDisc: { value: new THREE.Vector4(1, 1, 1, 1) },
    uChannelScalesLocal: { value: new THREE.Vector4(1, 1, 1, 1) },
    uSlabCenter: { value: new THREE.Vector3() },
    uZHalfClip: { value: 1.5 },
    uGalacticCenter: { value: new THREE.Vector3() },
    uDiscOuterCutoffKpc: { value: 16.5 },
    uModelMatrix: { value: new THREE.Matrix4() },
    uInvModelMatrix: { value: new THREE.Matrix4() },
    uFocusTarget: { value: new THREE.Vector3() },
    uApertureRadius: { value: 4.5 },
    uBaselineDensity: { value: 0.0 },
    uIntensityScale: { value: DEFAULT_VOLUMETRIC_INTENSITY_SCALE },
    uOutsideScale: { value: DEFAULT_VOLUMETRIC_OUTSIDE_SCALE },
    uInstrumentFade: { value: 1.0 },
    uPixelRatio: { value: 1.0 },
    uSteps: { value: VOLUMETRIC_TIER_QUALITY.tier3.steps },
    uArmColor: { value: new THREE.Color() },
    uMinorColor: { value: new THREE.Color() },
    uBarColor: { value: new THREE.Color() },
    uCloudColor: { value: new THREE.Color() },
    uBubbleColor: { value: new THREE.Color() },
    uFocusColor: { value: new THREE.Color() },
  };
}

export class RelativeVolumetricMaterial extends THREE.ShaderMaterial {
  readonly typedUniforms: RelativeVolumetricUniforms;

  constructor(uniforms: RelativeVolumetricUniforms = createRelativeVolumetricUniforms()) {
    super({
      vertexShader: RELATIVE_VERTEX_SHADER,
      fragmentShader: RELATIVE_FRAGMENT_SHADER,
      side: THREE.BackSide,
      transparent: true,
      depthWrite: false,
      uniforms,
    });
    this.typedUniforms = uniforms;
  }
}

export function createRelativeVolumetricMaterial(): RelativeVolumetricMaterial {
  return new RelativeVolumetricMaterial();
}
