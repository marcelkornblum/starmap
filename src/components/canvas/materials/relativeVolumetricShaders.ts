import * as THREE from 'three';
import { GALACTIC_CENTRE_DISTANCE_PC, GALACTIC_VOLUMETRIC_CUTOFF_RADIUS_PC, PC_PER_KPC } from '../../../config/galacticConstants';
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

export const DEFAULT_MACRO_BOUNDS_KPC: GalaxyFieldBoundsKpc = { xMin: -25, xMax: 25, yMin: -25, yMax: 25, zMin: -1.5, zMax: 1.5 };

export const DEFAULT_LOCAL_BOUNDS_KPC: GalaxyFieldBoundsKpc = { xMin: -4, xMax: 4, yMin: -4, yMax: 4, zMin: -0.8, zMax: 0.8 };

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
  uniform vec2 uGalacticCenterXY;
  uniform float uDiscCutoffRadiusSq;
  uniform float uCamDist;
  uniform float uPixelRatio;
  uniform int uRaymarchSteps;
  uniform int uWashRaymarchSteps;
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

    vec2 screenPx = gl_FragCoord.xy / max(1.0, uPixelRatio);
    float cellDistSqPx = computeStippleCellDistSqPx(screenPx);
    if (uWashRaymarchSteps <= 0 && cellDistSqPx > 0.90) {
      discard;
    }
    float cellDistPx = uWashRaymarchSteps <= 0 ? sqrt(cellDistSqPx) : computeStippleCellDistPx(screenPx);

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

    float safeAperture = max(1e-4, uApertureRadius);
    vec3 closestToFocus = (rayOrigin + rayDir * tFocus) - uFocusTarget;
    float minFocusDistSq = dot(closestToFocus, closestToFocus);
    float outerAperture = 1.04 * safeAperture;
    bool rayOutsideAperture = minFocusDistSq >= outerAperture * outerAperture;
    if (rayOutsideAperture && cellDistPx > 2.85) {
      discard;
    }
    int baseSteps = cellDistPx > 2.85 ? uWashRaymarchSteps : uRaymarchSteps;
    if (baseSteps <= 0) {
      discard;
    }
    int activeSteps = clamp(rayOutsideAperture && uRaymarchSteps <= 6 ? min(baseSteps, 1) : baseSteps, 1, 26);
    float dt = (tEnd - tStart) / float(activeSteps);
    float effectiveHasLocal = uHasLocalField * (1.0 - smoothstep(10.0, 16.0, uCamDist));
    float baseSub = uBaselineDensity * 0.16 * (1.0 - zoomT);
    vec3 midPos = rayOrigin + rayDir * (0.5 * (tStart + tEnd));
    float rayOutMix = rayOutsideAperture ? 1.0 : smoothstep(0.94 * safeAperture, 1.04 * safeAperture, length(midPos - uFocusTarget));

    float starAcc = 0.0, cloudAcc = 0.0, cavAcc = 0.0, weightSum = 0.0;
    float outAlpha = 0.0, confSum = 0.0, confWeightSum = 0.0;

    for (int i = 0; i < 26; i++) {
      if (i >= activeSteps || outAlpha >= 0.92) {
        break;
      }
      float t = tStart + (float(i) + 0.5) * dt;
      vec3 pos = rayOrigin + rayDir * t;
      vec3 fieldPos = vec3(pos.xy, pos.z / safeZExag);
      vec2 dGal = fieldPos.xy - uGalacticCenterXY;
      if (dot(dGal, dGal) > uDiscCutoffRadiusSq) {
        continue;
      }

      vec4 sampleVal = sampleDualGalaxyField(
        uMacroField, uLocalField, effectiveHasLocal,
        uMacroMin, uMacroMax, uLocalMin, uLocalMax, fieldPos
      );
      float starD = max(0.0, sampleVal.r - baseSub) * adaptiveGain;
      float cloudD = max(0.0, sampleVal.g - baseSub * 0.7) * adaptiveGain;
      float cavD = sampleVal.b;

      float effCloud = max(0.0, cloudD * (1.0 - 0.35 * cavD));
      float stepDensity = starD + effCloud * 0.45;
      if (stepDensity > 0.002) {
        float optDepth = stepDensity * dt * 0.42;
        float stepAlpha = (optDepth / (1.0 + 0.5 * optDepth)) * (1.0 - outAlpha);
        float weight = stepAlpha / max(1e-4, stepDensity);
        starAcc += starD * weight;
        cloudAcc += (effCloud * 0.45) * weight;
        cavAcc += (cavD * 0.12) * weight;
        weightSum += weight;
        outAlpha += stepAlpha;
        confSum += sampleVal.a * stepAlpha;
        confWeightSum += stepAlpha;
      }
    }

    if (outAlpha <= 0.003 || confWeightSum <= 1e-5) {
      discard;
    }

    float meanStarD = starAcc / max(1e-4, weightSum);
    vec3 starCol = mix(uGridSecondaryColor, uGridPrimaryColor, smoothstep(0.05, 0.45, meanStarD));
    starCol = mix(starCol, uBearingCoreColor, smoothstep(0.55, 0.95, meanStarD));
    starCol = mix(starCol, uStateFocus, 0.18 * (1.0 - rayOutMix) * smoothstep(0.25, 0.85, meanStarD));
    vec3 accumCol = starCol * starAcc + uCategoryPlanet * cloudAcc + uCategoryOrbit * cavAcc;
    float integratedConf = clamp(confSum / confWeightSum, 0.0, 1.0);
    float outsideMix = rayOutMix;
    vec4 stipple = evaluateVolumetricStipple(
      screenPx, outAlpha, accumCol, lumScale, integratedConf, outsideMix, uGridSecondaryColor
    );

    float finalAlpha = stipple.a * uInstrumentFade * uOpacity;
    if (finalAlpha <= 0.008) {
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

export function createGalaxyData3DTexture(
  field: GalaxyFieldPayload,
  linearFilter = true,
): THREE.Data3DTexture {
  const tex = new THREE.Data3DTexture(
    field.voxels,
    field.dims.nx,
    field.dims.ny,
    field.dims.nz,
  );
  const filter = linearFilter ? THREE.LinearFilter : THREE.NearestFilter;
  tex.format = THREE.RGBAFormat;
  tex.type = THREE.UnsignedByteType;
  tex.minFilter = filter;
  tex.magFilter = filter;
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
      uGalacticCenterXY: { value: new THREE.Vector2(GALACTIC_CENTRE_DISTANCE_PC / PC_PER_KPC, 0) },
      uDiscCutoffRadiusSq: { value: (GALACTIC_VOLUMETRIC_CUTOFF_RADIUS_PC / PC_PER_KPC) ** 2 },
      uCamDist: { value: VOLUMETRIC_DEFAULT_CAM_DIST_KPC },
      uPixelRatio: { value: 1 },
      uRaymarchSteps: { value: 26 },
      uWashRaymarchSteps: { value: 6 },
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
