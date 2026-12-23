import { GALAXY_CONFIDENCE_SOLID_THRESHOLD } from '../../../config/galacticConstants';

/**
 * Shared volumetric raymarch and stipple GLSL helpers (`+ 1.0` centres staggered `8x6` stipple dots on `2x2` pixel-quad boundaries).
 */
export const VOLUMETRIC_PATTERN_GLSL = /* glsl */ `
  float computeZoomT(float camDist) {
    float safeDist = max(camDist, 550.0);
    return clamp(log(safeDist / 550.0) / log(50000.0 / 550.0), 0.0, 1.0);
  }

  float computeLuminanceScale(float zoomT) {
    return mix(0.62, 1.0, sqrt(zoomT));
  }

  float computeAdaptiveGain(float baselineDensity) {
    return mix(2.0, 1.5, smoothstep(0.35, 0.90, clamp(baselineDensity / 0.55, 0.0, 1.0)));
  }

  float evaluateConfidenceStippleCadence(vec2 cellId, float rowIdx, float confidence) {
    float mod3 = mod(cellId.x + 2.0 * rowIdx, 3.0);
    float twoThirds = mod3 > 0.5 ? 1.0 : 0.0;
    float oneThird = mod3 < 0.5 ? 1.0 : 0.0;
    float candMask = mix(oneThird, twoThirds, smoothstep(0.35, 0.65, confidence));
    return mix(candMask, 1.0, smoothstep(0.68, 0.96, confidence));
  }

  float computeStippleCellDistSqPx(vec2 screenPx) {
    float cellW = 8.0;
    float cellH = 6.0;
    float rowIdx = floor(screenPx.y / cellH);
    float stagger = mod(rowIdx, 2.0) * 4.0;
    vec2 cellCoord = vec2(screenPx.x + stagger + 1.0, screenPx.y);
    vec2 cellUv = fract(cellCoord / vec2(cellW, cellH)) - 0.5;
    vec2 d = cellUv * vec2(cellW, cellH);
    return dot(d, d);
  }

  float computeStippleCellDistPx(vec2 screenPx) {
    return sqrt(computeStippleCellDistSqPx(screenPx));
  }

  vec4 evaluateVolumetricStipple(
    vec2 screenPx,
    float outAlpha,
    vec3 accumCol,
    float lumScale,
    float integratedConf,
    float outsideMix,
    vec3 gridSecondaryColor
  ) {
    float luma = dot(accumCol, vec3(0.2126, 0.7152, 0.0722)) * lumScale;
    float intensity = clamp(max(outAlpha * 1.15, luma * 0.92), 0.0, 1.0) * 0.86;
    vec3 inkCol = luma > 0.01 ? clamp(accumCol / max(0.32, luma) * 1.05, 0.0, 1.25) : accumCol;

    float cellW = 8.0;
    float cellH = 6.0;
    float rowIdx = floor(screenPx.y / cellH);
    float stagger = mod(rowIdx, 2.0) * 4.0;
    vec2 cellCoord = vec2(screenPx.x + stagger + 1.0, screenPx.y);
    vec2 cellId = floor(cellCoord / vec2(cellW, cellH));
    vec2 cellUv = fract(cellCoord / vec2(cellW, cellH)) - 0.5;
    float distPx = length(cellUv * vec2(cellW, cellH));

    float apertureIntensity = clamp(intensity * mix(1.22, 1.0, outsideMix), 0.0, 1.0);
    float dotR = mix(0.65, 2.50, smoothstep(0.04, 0.78, apertureIntensity));
    float dotMask = (1.0 - smoothstep(dotR - 0.48, dotR + 0.48, distPx)) * smoothstep(0.03, 0.12, apertureIntensity);
    dotMask *= evaluateConfidenceStippleCadence(cellId, rowIdx, integratedConf);

    float finalAlpha = clamp(outAlpha * 0.16 + dotMask * mix(0.36, 0.92, apertureIntensity), 0.0, 0.94);
    inkCol = mix(inkCol, gridSecondaryColor, 0.55 * outsideMix);
    finalAlpha *= mix(1.0, 0.13, outsideMix);
    return vec4(inkCol, finalAlpha);
  }
`;

export const VOLUMETRIC_RAYMARCH_HELPERS_GLSL = /* glsl */ `
  vec2 intersectAabb(vec3 ro, vec3 rd, vec3 boxMin, vec3 boxMax) {
    vec3 safeRd = vec3(
      abs(rd.x) > 1e-6 ? rd.x : (rd.x >= 0.0 ? 1e-6 : -1e-6),
      abs(rd.y) > 1e-6 ? rd.y : (rd.y >= 0.0 ? 1e-6 : -1e-6),
      abs(rd.z) > 1e-6 ? rd.z : (rd.z >= 0.0 ? 1e-6 : -1e-6)
    );
    vec3 invDir = 1.0 / safeRd;
    vec3 t0 = (boxMin - ro) * invDir;
    vec3 t1 = (boxMax - ro) * invDir;
    vec3 tSmall = min(t0, t1);
    vec3 tBig = max(t0, t1);
    float tNear = max(max(tSmall.x, tSmall.y), tSmall.z);
    float tFar = min(min(tBig.x, tBig.y), tBig.z);
    return vec2(tNear, tFar);
  }

  vec4 sampleDualGalaxyField(
    sampler3D macroField,
    sampler3D localField,
    float hasLocalField,
    vec3 macroMin,
    vec3 macroMax,
    vec3 localMin,
    vec3 localMax,
    vec3 fieldPos
  ) {
    vec3 macroSpan = max(vec3(1e-4), macroMax - macroMin);
    vec3 macroUvw = (fieldPos - macroMin) / macroSpan;
    if (
      macroUvw.x < 0.0 || macroUvw.x > 1.0 ||
      macroUvw.y < 0.0 || macroUvw.y > 1.0 ||
      macroUvw.z < 0.0 || macroUvw.z > 1.0
    ) {
      return vec4(0.0);
    }

    vec4 macroSample = texture(macroField, clamp(macroUvw, 0.0, 1.0));
    if (hasLocalField < 0.5) {
      return macroSample;
    }

    vec3 localSpan = max(vec3(1e-4), localMax - localMin);
    vec3 localUvw = (fieldPos - localMin) / localSpan;
    if (
      localUvw.x <= 0.0 || localUvw.x >= 1.0 ||
      localUvw.y <= 0.0 || localUvw.y >= 1.0 ||
      localUvw.z <= 0.0 || localUvw.z >= 1.0
    ) {
      return macroSample;
    }

    vec3 edgeDist = min(localUvw, 1.0 - localUvw);
    float weightXY = smoothstep(0.0, 0.14, min(edgeDist.x, edgeDist.y));
    float weightZ = smoothstep(0.0, 0.14, edgeDist.z);
    float localBlend = weightXY * weightZ * hasLocalField;
    vec4 localSample = texture(localField, clamp(localUvw, 0.0, 1.0));
    return mix(macroSample, localSample, localBlend);
  }
`;

export const CONTOUR_ISOLINE_GLSL = /* glsl */ `
  #define GALAXY_CONFIDENCE_SOLID_THRESHOLD ${GALAXY_CONFIDENCE_SOLID_THRESHOLD.toFixed(3)}
  float evaluateIsolineMaskWithGrad(float fieldVal, float level, float invGrad) {
    float dist = abs(fieldVal - level) * invGrad;
    return 1.0 - smoothstep(0.35, 1.15, dist);
  }

  float evaluateIsolineMask(float fieldVal, float level) {
    float grad = max(fwidth(fieldVal), 1e-4);
    return evaluateIsolineMaskWithGrad(fieldVal, level, 1.0 / grad);
  }

  float evaluateContourDashMask(vec2 screenPx, float confidence) {
    float pathPx = (screenPx.x + screenPx.y) * 0.70710678;
    float dashCycle = 12.0;
    float dashDist = abs(fract(pathPx / dashCycle) - 0.5) * dashCycle;
    float dashDuty = mix(0.58, 0.82, clamp((confidence - 0.25) / 0.50, 0.0, 1.0));
    float dashHalf = 0.5 * dashDuty * dashCycle;
    float broken = 1.0 - smoothstep(max(0.0, dashHalf - 0.6), dashHalf + 0.6, dashDist);
    return confidence >= GALAXY_CONFIDENCE_SOLID_THRESHOLD ? 1.0 : broken;
  }
`;
