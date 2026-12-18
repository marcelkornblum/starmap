import * as THREE from 'three';
import {
  sampleGalaxyFieldTrilinear,
  type GalaxyFieldBoundsKpc,
  type GalaxyFieldPayload,
} from '../../../utils/galaxyFieldCodec';
import { DEFAULT_DARK_TOKEN_SNAPSHOT } from '../../../utils/threeTokenDefaults';
import {
  VOLUMETRIC_PATTERN_GLSL,
  VOLUMETRIC_RAYMARCH_HELPERS_GLSL,
} from './volumetricPatternGlsl';

export const DEFAULT_MACRO_BOUNDS_KPC: GalaxyFieldBoundsKpc = {
  xMin: -25,
  xMax: 25,
  yMin: -25,
  yMax: 25,
  zMin: -1.5,
  zMax: 1.5,
};

export const DEFAULT_LOCAL_BOUNDS_KPC: GalaxyFieldBoundsKpc = {
  xMin: -4,
  xMax: 4,
  yMin: -4,
  yMax: 4,
  zMin: -0.8,
  zMax: 0.8,
};

export const VOLUMETRIC_LOCKED_Z_EXAG = 1.0;
export const VOLUMETRIC_DEFAULT_APERTURE_RADIUS_KPC = 3.0;
export const VOLUMETRIC_DEFAULT_CAM_DIST_KPC = 28.0;

export const RELATIVE_VOLUMETRIC_VERTEX_SHADER = /* glsl */ `
  varying vec3 vWorldPos;

  void main() {
    vec4 worldPos4 = modelMatrix * vec4(position, 1.0);
    vWorldPos = worldPos4.xyz;
    gl_Position = projectionMatrix * viewMatrix * worldPos4;
  }
`;

export const RELATIVE_VOLUMETRIC_FRAGMENT_SHADER = /* glsl */ `
  uniform sampler3D uMacroField;
  uniform sampler3D uLocalField;
  uniform float uHasMacroField;
  uniform float uHasLocalField;
  uniform vec3 uMacroMin;
  uniform vec3 uMacroMax;
  uniform vec3 uLocalMin;
  uniform vec3 uLocalMax;
  uniform float uZExag;
  uniform float uBaselineDensity;
  uniform vec3 uFocusTarget;
  uniform float uApertureRadius;
  uniform float uCamDist;
  uniform float uPixelRatio;
  uniform float uInstrumentFade;
  uniform float uOpacity;
  uniform vec3 uGridPrimaryColor;
  uniform vec3 uGridSecondaryColor;
  uniform vec3 uBearingCoreColor;
  uniform vec3 uStateFocus;
  uniform vec3 uCategoryPlanet;
  uniform vec3 uCategoryOrbit;

  varying vec3 vWorldPos;

  ${VOLUMETRIC_PATTERN_GLSL}
  ${VOLUMETRIC_RAYMARCH_HELPERS_GLSL}

  void main() {
    if (uHasMacroField < 0.5 || uInstrumentFade <= 0.002 || uOpacity <= 0.002) {
      discard;
    }

    float safeZExag = max(1e-4, uZExag);
    vec3 scaledMin = vec3(uMacroMin.xy, uMacroMin.z * safeZExag);
    vec3 scaledMax = vec3(uMacroMax.xy, uMacroMax.z * safeZExag);

    vec3 rayOrigin;
    vec3 rayDir;
    if (isOrthographic) {
      vec3 forwardRaw = -vec3(viewMatrix[0][2], viewMatrix[1][2], viewMatrix[2][2]);
      rayDir = forwardRaw / max(1e-4, length(forwardRaw));
      rayOrigin = vWorldPos - rayDir * 200.0;
    } else {
      vec3 rayDelta = vWorldPos - cameraPosition;
      rayDir = rayDelta / max(1e-4, length(rayDelta));
      rayOrigin = cameraPosition;
    }

    vec2 hit = intersectAabb(rayOrigin, rayDir, scaledMin, scaledMax);
    float tNear = max(0.0, hit.x);
    float tFar = hit.y;
    if (tFar <= tNear + 1e-4) {
      discard;
    }

    float zoomT = computeZoomT(uCamDist);
    float lumScale = computeLuminanceScale(zoomT);
    float adaptiveGain = computeAdaptiveGain(uBaselineDensity);
    float halfSpan = mix(2.4, 28.0, zoomT);
    float tFocus = dot(uFocusTarget - rayOrigin, rayDir);
    float tStart = max(tNear, tFocus - halfSpan);
    float tEnd = min(tFar, tFocus + halfSpan);
    if (tEnd <= tStart + 1e-4) {
      discard;
    }

    const int RAYMARCH_STEPS = 26;
    float dt = (tEnd - tStart) / float(RAYMARCH_STEPS);
    float safeAperture = max(1e-4, uApertureRadius);
    float baseSub = uBaselineDensity * 0.16 * (1.0 - zoomT);

    vec3 accumCol = vec3(0.0);
    float outAlpha = 0.0;
    float confSum = 0.0;
    float outMixSum = 0.0;
    float confWeightSum = 0.0;

    for (int i = 0; i < 26; i++) {
      float t = tStart + (float(i) + 0.5) * dt;
      vec3 pos = rayOrigin + rayDir * t;
      vec3 fieldPos = vec3(pos.xy, pos.z / safeZExag);

      vec4 sampleVal = sampleDualGalaxyField(
        uMacroField, uLocalField, uHasLocalField,
        uMacroMin, uMacroMax, uLocalMin, uLocalMax, fieldPos
      );
      float starD = max(0.0, sampleVal.r - baseSub) * adaptiveGain;
      float cloudD = max(0.0, sampleVal.g - baseSub * 0.7) * adaptiveGain;
      float cavD = sampleVal.b;

      float effCloud = max(0.0, cloudD * (1.0 - 0.35 * cavD));
      float stepDensity = starD + effCloud * 0.45;
      if (stepDensity > 0.002) {
        float stepAlpha = (1.0 - exp(-stepDensity * dt * 0.42)) * (1.0 - outAlpha);
        float rSample = length(pos - uFocusTarget);
        float sampleOutMix = smoothstep(0.94 * safeAperture, 1.04 * safeAperture, rSample);

        vec3 starCol = mix(uGridSecondaryColor, uGridPrimaryColor, smoothstep(0.05, 0.45, starD));
        starCol = mix(starCol, uBearingCoreColor, smoothstep(0.55, 0.95, starD));
        starCol = mix(starCol, uStateFocus, 0.18 * (1.0 - sampleOutMix) * smoothstep(0.25, 0.85, starD));
        vec3 stepCol = starCol * starD + uCategoryPlanet * (effCloud * 0.45) + uCategoryOrbit * (cavD * 0.12);
        stepCol /= max(1e-4, stepDensity);

        accumCol += stepCol * stepAlpha;
        outAlpha += stepAlpha;
        confSum += sampleVal.a * stepAlpha;
        outMixSum += sampleOutMix * stepAlpha;
        confWeightSum += stepAlpha;
      }
    }

    if (outAlpha <= 0.003 || confWeightSum <= 1e-5) {
      discard;
    }

    float integratedConf = clamp(confSum / confWeightSum, 0.0, 1.0);
    float outsideMix = clamp(outMixSum / confWeightSum, 0.0, 1.0);
    vec2 screenPx = gl_FragCoord.xy / max(1.0, uPixelRatio);
    vec4 stipple = evaluateVolumetricStipple(
      screenPx, outAlpha, accumCol, lumScale, integratedConf, outsideMix, uGridSecondaryColor
    );

    float finalAlpha = stipple.a * uInstrumentFade * uOpacity;
    if (finalAlpha <= 0.002) {
      discard;
    }
    gl_FragColor = vec4(stipple.rgb, finalAlpha);
  }
`;

export function createEmptyData3DTexture(): THREE.Data3DTexture {
  const tex = new THREE.Data3DTexture(new Uint8Array(4), 1, 1, 1);
  tex.format = THREE.RGBAFormat;
  tex.type = THREE.UnsignedByteType;
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.wrapR = THREE.ClampToEdgeWrapping;
  tex.generateMipmaps = false;
  tex.unpackAlignment = 1;
  tex.needsUpdate = true;
  return tex;
}

export function createGalaxyData3DTexture(field: GalaxyFieldPayload): THREE.Data3DTexture {
  const tex = new THREE.Data3DTexture(
    field.voxels,
    field.dims.nx,
    field.dims.ny,
    field.dims.nz,
  );
  tex.format = THREE.RGBAFormat;
  tex.type = THREE.UnsignedByteType;
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.wrapR = THREE.ClampToEdgeWrapping;
  tex.generateMipmaps = false;
  tex.unpackAlignment = 1;
  tex.needsUpdate = true;
  return tex;
}

export function createRelativeVolumetricMaterial(
  macroTex: THREE.Data3DTexture,
  localTex: THREE.Data3DTexture,
): THREE.ShaderMaterial {
  const defaults = DEFAULT_DARK_TOKEN_SNAPSHOT;
  return new THREE.ShaderMaterial({
    uniforms: {
      uMacroField: { value: macroTex },
      uLocalField: { value: localTex },
      uHasMacroField: { value: 0 },
      uHasLocalField: { value: 0 },
      uMacroMin: { value: new THREE.Vector3(DEFAULT_MACRO_BOUNDS_KPC.xMin, DEFAULT_MACRO_BOUNDS_KPC.yMin, DEFAULT_MACRO_BOUNDS_KPC.zMin) },
      uMacroMax: { value: new THREE.Vector3(DEFAULT_MACRO_BOUNDS_KPC.xMax, DEFAULT_MACRO_BOUNDS_KPC.yMax, DEFAULT_MACRO_BOUNDS_KPC.zMax) },
      uLocalMin: { value: new THREE.Vector3(DEFAULT_LOCAL_BOUNDS_KPC.xMin, DEFAULT_LOCAL_BOUNDS_KPC.yMin, DEFAULT_LOCAL_BOUNDS_KPC.zMin) },
      uLocalMax: { value: new THREE.Vector3(DEFAULT_LOCAL_BOUNDS_KPC.xMax, DEFAULT_LOCAL_BOUNDS_KPC.yMax, DEFAULT_LOCAL_BOUNDS_KPC.zMax) },
      uZExag: { value: VOLUMETRIC_LOCKED_Z_EXAG },
      uBaselineDensity: { value: 0 },
      uFocusTarget: { value: new THREE.Vector3(0, 0, 0) },
      uApertureRadius: { value: VOLUMETRIC_DEFAULT_APERTURE_RADIUS_KPC },
      uCamDist: { value: VOLUMETRIC_DEFAULT_CAM_DIST_KPC },
      uPixelRatio: { value: 1 },
      uInstrumentFade: { value: 1 },
      uOpacity: { value: 1 },
      uGridPrimaryColor: { value: new THREE.Color(defaults.gridPrimaryColor) },
      uGridSecondaryColor: { value: new THREE.Color(defaults.gridSecondaryColor) },
      uBearingCoreColor: { value: new THREE.Color(defaults.bearingCoreColor) },
      uStateFocus: { value: new THREE.Color(defaults.stateFocus) },
      uCategoryPlanet: { value: new THREE.Color(defaults.categoryPlanet) },
      uCategoryOrbit: { value: new THREE.Color(defaults.categoryOrbit) },
    },
    vertexShader: RELATIVE_VOLUMETRIC_VERTEX_SHADER,
    fragmentShader: RELATIVE_VOLUMETRIC_FRAGMENT_SHADER,
    transparent: true,
    depthWrite: false,
    depthTest: false,
    side: THREE.BackSide,
  });
}

export function computeFocalBaselineDensity(
  macroField: GalaxyFieldPayload | undefined,
  localField: GalaxyFieldPayload | undefined,
  xKpc: number,
  yKpc: number,
  zKpc: number,
  scratchRgba: Float32Array,
): number {
  const inLocal =
    localField !== undefined &&
    xKpc >= localField.boundsKpc.xMin &&
    xKpc <= localField.boundsKpc.xMax &&
    yKpc >= localField.boundsKpc.yMin &&
    yKpc <= localField.boundsKpc.yMax &&
    zKpc >= localField.boundsKpc.zMin &&
    zKpc <= localField.boundsKpc.zMax;

  const activeField = inLocal ? localField : macroField;
  if (!activeField) {
    return 0;
  }
  sampleGalaxyFieldTrilinear(activeField, xKpc, yKpc, zKpc, scratchRgba);
  const stars = scratchRgba[0] ?? 0;
  const clouds = scratchRgba[1] ?? 0;
  return Math.min(1, Math.max(stars, clouds * 0.5));
}
