import * as THREE from 'three';
import {
  GALACTIC_CENTRE_DISTANCE_PC,
  GALACTIC_DISC_RADIUS_PC,
  GALAXY_CONTOUR_SLICE_HEIGHT,
  GALAXY_CONTOUR_SLICE_WIDTH,
  PC_PER_KPC,
} from '../../../config/galacticConstants';
import type { GalaxyMidplaneSlice } from '../../../utils/galaxyFieldCodec';
import { DEFAULT_DARK_TOKEN_SNAPSHOT } from '../../../utils/threeTokenDefaults';
import { CONTOUR_ISOLINE_GLSL } from './volumetricPatternGlsl';

export const CONTOUR_GALACTIC_CENTER_X_KPC = GALACTIC_CENTRE_DISTANCE_PC / PC_PER_KPC;
const CONTOUR_DISC_CUTOFF_RADIUS_SQ = (GALACTIC_DISC_RADIUS_PC / PC_PER_KPC) ** 2;
export const CONTOUR_GALACTIC_CENTER_Y_KPC = 0;
export const CONTOUR_SLICE_WIDTH = GALAXY_CONTOUR_SLICE_WIDTH;
export const CONTOUR_SLICE_HEIGHT = GALAXY_CONTOUR_SLICE_HEIGHT;
export const CONTOUR_DEFAULT_APERTURE_RADIUS_KPC = 3.0;
const CONTOUR_DASH_CYCLE_PX = 12.0;
const CONTOUR_MAX_DASH_HALF_WIDTH_WITH_AA_PX = 5.48;

export const DEFAULT_CONTOUR_BOUNDS_XY = {
  xMin: -25,
  xMax: 25,
  yMin: -25,
  yMax: 25,
} as const;

export const OUTER_GALAXY_CONTOUR_VERTEX_SHADER = /* glsl */ `
  varying vec3 vWorldPos;

  void main() {
    vec4 worldPos4 = modelMatrix * vec4(position, 1.0);
    vWorldPos = worldPos4.xyz;
    gl_Position = projectionMatrix * viewMatrix * worldPos4;
  }
`;

export const OUTER_GALAXY_CONTOUR_FRAGMENT_SHADER = /* glsl */ `
  #define CONTOUR_DISC_CUTOFF_RADIUS_SQ ${CONTOUR_DISC_CUTOFF_RADIUS_SQ.toFixed(2)}
  uniform sampler2D uMidplaneTex;
  uniform float uHasSlice;
  uniform vec2 uBoundsMin;
  uniform vec2 uBoundsMax;
  uniform vec2 uGalacticCenterXY;
  uniform vec3 uFocusTarget;
  uniform float uApertureRadius;
  uniform float uPixelRatio;
  uniform float uInstrumentFade;
  uniform float uOpacity;
  uniform vec3 uGridPrimaryColor;
  uniform vec3 uGridSecondaryColor;
  uniform vec3 uBearingCoreColor;
  uniform vec3 uCategoryOrbit;

  varying vec3 vWorldPos;

  ${CONTOUR_ISOLINE_GLSL}

  void main() {
    if (uHasSlice < 0.5 || uInstrumentFade <= 0.002 || uOpacity <= 0.002) {
      discard;
    }

    vec2 dGc = vWorldPos.xy - uGalacticCenterXY;
    float rGcSq = dot(dGc, dGc);
    float safeAperture = max(1e-4, uApertureRadius);
    vec3 dFocus = vWorldPos - uFocusTarget;
    float rFocusSq = dot(dFocus, dFocus);
    float innerLens = 0.93 * safeAperture;
    vec2 boundsSpan = max(vec2(1e-4), uBoundsMax - uBoundsMin);
    vec2 uv = (vWorldPos.xy - uBoundsMin) / boundsSpan;

    #ifdef CONSTRAINED_CONTOUR_GPU
      if (rGcSq >= CONTOUR_DISC_CUTOFF_RADIUS_SQ || rFocusSq <= innerLens * innerLens) {
        discard;
      }
      vec2 preScreenPx = gl_FragCoord.xy / max(1.0, uPixelRatio);
      float preDashCycle = ${CONTOUR_DASH_CYCLE_PX.toFixed(1)};
      float preDashDist = abs(fract(((preScreenPx.x + preScreenPx.y) * 0.70710678) / preDashCycle) - 0.5) * preDashCycle;
      if (preDashDist > ${CONTOUR_MAX_DASH_HALF_WIDTH_WITH_AA_PX.toFixed(2)}) {
        discard;
      }
      vec4 sliceVal = texture2D(uMidplaneTex, clamp(uv, 0.0, 1.0));
      float starDensity = sliceVal.r;
      float confidence = sliceVal.a;
      if (starDensity < 0.11) {
        discard;
      }
      float gradStar = 0.018;
      float nearestLevel = starDensity < 0.25 ? 0.16 : (starDensity < 0.45 ? 0.34 : (starDensity < 0.69 ? 0.56 : 0.82));
      float nearestWeight = starDensity < 0.25 ? 0.34 : (starDensity < 0.45 ? 0.55 : (starDensity < 0.69 ? 0.76 : 0.92));
      if (abs(starDensity - nearestLevel) > gradStar * 1.15) {
        discard;
      }
      float starIso = clamp(evaluateIsolineMaskWithGrad(starDensity, nearestLevel, 1.0 / gradStar) * nearestWeight, 0.0, 1.0);
      float cavityIso = 0.0;
      if (starIso <= 0.015) {
        discard;
      }
      float steppedFill = 0.0;
    #else
      vec4 sliceVal = texture2D(uMidplaneTex, clamp(uv, 0.0, 1.0));
      float starDensity = sliceVal.r;
      float cavityDensity = sliceVal.b;
      float confidence = sliceVal.a;
      // Evaluate screen-space derivatives across all 2x2 pixel quads before per-fragment discards
      float gradStar = max(fwidth(starDensity), 1e-4);
      float gradCavity = max(fwidth(cavityDensity), 1e-4);
      if (rGcSq >= CONTOUR_DISC_CUTOFF_RADIUS_SQ || rFocusSq <= innerLens * innerLens) {
        discard;
      }
      if (starDensity < 0.16 - gradStar * 1.2 && abs(cavityDensity - 0.42) > gradCavity * 1.2) {
        discard;
      }
      float invGradStar = 1.0 / gradStar;
      float iso0 = evaluateIsolineMaskWithGrad(starDensity, 0.16, invGradStar);
      float iso1 = evaluateIsolineMaskWithGrad(starDensity, 0.34, invGradStar);
      float iso2 = evaluateIsolineMaskWithGrad(starDensity, 0.56, invGradStar);
      float iso3 = evaluateIsolineMaskWithGrad(starDensity, 0.82, invGradStar);
      float starIso = clamp(
        max(max(iso0 * 0.34, iso1 * 0.55), max(iso2 * 0.76, iso3 * 0.92)),
        0.0,
        1.0
      );
      float cavityIso = evaluateIsolineMaskWithGrad(cavityDensity, 0.42, 1.0 / gradCavity);
      float band0 = smoothstep(0.16 - gradStar, 0.16 + gradStar, starDensity);
      float band1 = smoothstep(0.34 - gradStar, 0.34 + gradStar, starDensity);
      float band2 = smoothstep(0.56 - gradStar, 0.56 + gradStar, starDensity);
      float band3 = smoothstep(0.82 - gradStar, 0.82 + gradStar, starDensity);
      float steppedFill = (band0 + band1 + band2 + band3) * 0.055;
    #endif

    if (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0) {
      discard;
    }

    float r = sqrt(rFocusSq);
    float outsideLens = smoothstep(0.94 * safeAperture, 1.10 * safeAperture, r);
    float rGc = sqrt(rGcSq);
    float discEdgeFade = 1.0 - smoothstep(15.2, 17.6, rGc);
    if (outsideLens <= 0.002 || discEdgeFade <= 0.002) {
      discard;
    }

    vec2 screenPx = gl_FragCoord.xy / max(1.0, uPixelRatio);
    float dashMask = evaluateContourDashMask(screenPx, confidence);
    float starLineAlpha = starIso * dashMask * 0.38;
    float cavityLineAlpha = cavityIso * dashMask * 0.20;
    float combinedContour = min(0.42, steppedFill + max(starLineAlpha, cavityLineAlpha));
    float finalAlpha = min(0.42, combinedContour * outsideLens * discEdgeFade * uInstrumentFade * uOpacity);
    if (finalAlpha <= 0.002) {
      discard;
    }

    vec3 starInk = mix(uGridSecondaryColor, uGridPrimaryColor, clamp(0.35 + 0.65 * starIso, 0.0, 1.0));
    float barWarmth = smoothstep(0.72, 0.94, starDensity);
    starInk = mix(starInk, uBearingCoreColor, barWarmth * 0.78);
    float cavityWeight = cavityLineAlpha / max(1e-4, starLineAlpha + cavityLineAlpha + steppedFill);
    vec3 outColor = mix(starInk, uCategoryOrbit, clamp(cavityWeight, 0.0, 1.0));
    gl_FragColor = vec4(outColor, finalAlpha);
  }
`;

export function createEmptyDataTexture(): THREE.DataTexture {
  const tex = new THREE.DataTexture(
    new Uint8Array(4),
    1,
    1,
    THREE.RGBAFormat,
    THREE.UnsignedByteType,
  );
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.generateMipmaps = false;
  tex.unpackAlignment = 1;
  tex.needsUpdate = true;
  return tex;
}

export function createMidplaneDataTexture(
  slice: GalaxyMidplaneSlice,
  linearFilter = true,
): THREE.DataTexture {
  const tex = new THREE.DataTexture(
    slice.rgba,
    slice.width,
    slice.height,
    THREE.RGBAFormat,
    THREE.UnsignedByteType,
  );
  const filter = linearFilter ? THREE.LinearFilter : THREE.NearestFilter;
  tex.minFilter = filter;
  tex.magFilter = filter;
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.generateMipmaps = false;
  tex.unpackAlignment = 1;
  tex.needsUpdate = true;
  return tex;
}

export function createOuterGalaxyContourMaterial(
  midplaneTex: THREE.DataTexture,
): THREE.ShaderMaterial {
  const defaults = DEFAULT_DARK_TOKEN_SNAPSHOT;
  return new THREE.ShaderMaterial({
    uniforms: {
      uMidplaneTex: { value: midplaneTex },
      uHasSlice: { value: 0 },
      uBoundsMin: {
        value: new THREE.Vector2(DEFAULT_CONTOUR_BOUNDS_XY.xMin, DEFAULT_CONTOUR_BOUNDS_XY.yMin),
      },
      uBoundsMax: {
        value: new THREE.Vector2(DEFAULT_CONTOUR_BOUNDS_XY.xMax, DEFAULT_CONTOUR_BOUNDS_XY.yMax),
      },
      uGalacticCenterXY: {
        value: new THREE.Vector2(CONTOUR_GALACTIC_CENTER_X_KPC, CONTOUR_GALACTIC_CENTER_Y_KPC),
      },
      uFocusTarget: { value: new THREE.Vector3(0, 0, 0) },
      uApertureRadius: { value: CONTOUR_DEFAULT_APERTURE_RADIUS_KPC },
      uPixelRatio: { value: 1 },
      uInstrumentFade: { value: 1 },
      uOpacity: { value: 1 },
      uGridPrimaryColor: { value: new THREE.Color(defaults.gridPrimaryColor) },
      uGridSecondaryColor: { value: new THREE.Color(defaults.gridSecondaryColor) },
      uBearingCoreColor: { value: new THREE.Color(defaults.bearingCoreColor) },
      uCategoryOrbit: { value: new THREE.Color(defaults.categoryOrbit) },
    },
    vertexShader: OUTER_GALAXY_CONTOUR_VERTEX_SHADER,
    fragmentShader: OUTER_GALAXY_CONTOUR_FRAGMENT_SHADER,
    transparent: true,
    depthWrite: false,
    depthTest: true,
    side: THREE.DoubleSide,
  });
}
