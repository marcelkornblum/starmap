import * as THREE from 'three';

export interface OuterContourUniforms {
  readonly [uniform: string]: THREE.IUniform<unknown>;
  uGlobalTex: THREE.IUniform<THREE.DataTexture | null>;
  uLocalTex: THREE.IUniform<THREE.DataTexture | null>;
  uGlobalBounds: THREE.IUniform<THREE.Vector4>;
  uLocalBounds: THREE.IUniform<THREE.Vector4>;
  uPlaneCenter: THREE.IUniform<THREE.Vector2>;
  uGalacticCenter: THREE.IUniform<THREE.Vector2>;
  uDiscOuterCutoffKpc: THREE.IUniform<number>;
  uFocusTarget: THREE.IUniform<THREE.Vector3>;
  uApertureRadius: THREE.IUniform<number>;
  uInstrumentFade: THREE.IUniform<number>;
  uArmColor: THREE.IUniform<THREE.Color>;
  uMinorColor: THREE.IUniform<THREE.Color>;
  uBarColor: THREE.IUniform<THREE.Color>;
  uCloudColor: THREE.IUniform<THREE.Color>;
  uBubbleColor: THREE.IUniform<THREE.Color>;
}

export const OUTER_CONTOUR_VERTEX_SHADER = /* glsl */ `
  uniform vec2 uPlaneCenter;

  varying vec3 vWorldPos;
  varying vec2 vGalaxyPos;

  void main() {
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vWorldPos = wp.xyz;
    vGalaxyPos = position.xy + uPlaneCenter;
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

export const OUTER_CONTOUR_FRAGMENT_SHADER = /* glsl */ `
  precision highp float;
  precision highp sampler2D;

  uniform sampler2D uGlobalTex;
  uniform sampler2D uLocalTex;
  uniform vec4 uGlobalBounds;
  uniform vec4 uLocalBounds;
  uniform vec2 uGalacticCenter;
  uniform float uDiscOuterCutoffKpc;
  uniform vec3 uFocusTarget;
  uniform float uApertureRadius;
  uniform float uInstrumentFade;

  uniform vec3 uArmColor;
  uniform vec3 uMinorColor;
  uniform vec3 uBarColor;
  uniform vec3 uCloudColor;
  uniform vec3 uBubbleColor;

  varying vec3 vWorldPos;
  varying vec2 vGalaxyPos;

  vec4 catmullRomWeights(float t) {
    float t2 = t * t;
    float t3 = t2 * t;
    return vec4(
      -0.5 * t + t2 - 0.5 * t3,
      1.0 - 2.5 * t2 + 1.5 * t3,
      0.5 * t + 2.0 * t2 - 1.5 * t3,
      -0.5 * t2 + 0.5 * t3
    );
  }

  vec4 sampleFieldCatmullRom(sampler2D tex, vec2 xy, vec4 bounds) {
    ivec2 dims = textureSize(tex, 0);
    ivec2 maxCoord = max(dims - ivec2(1), ivec2(0));
    vec2 span = max(bounds.yw - bounds.xz, vec2(1e-5));
    vec2 norm = clamp((xy - bounds.xz) / span, 0.0, 1.0);
    vec2 f = norm * vec2(maxCoord);
    ivec2 base = ivec2(floor(f));
    vec2 frac = f - vec2(base);

    vec4 wx = catmullRomWeights(frac.x);
    vec4 wy = catmullRomWeights(frac.y);

    vec4 accum = vec4(0.0);
    for (int dy = -1; dy <= 2; dy++) {
      int iy = clamp(base.y + dy, 0, maxCoord.y);
      float wRow = dy == -1 ? wy.x : (dy == 0 ? wy.y : (dy == 1 ? wy.z : wy.w));
      vec4 rowSum = vec4(0.0);
      for (int dx = -1; dx <= 2; dx++) {
        int ix = clamp(base.x + dx, 0, maxCoord.x);
        float wCol = dx == -1 ? wx.x : (dx == 0 ? wx.y : (dx == 1 ? wx.z : wx.w));
        rowSum += texelFetch(tex, ivec2(ix, iy), 0) * wCol;
      }
      accum += rowSum * wRow;
    }
    return max(vec4(0.0), accum);
  }

  vec4 sampleMidplaneField(vec2 galaxyXY) {
    vec4 globalVal = sampleFieldCatmullRom(uGlobalTex, galaxyXY, uGlobalBounds);
    vec2 lSpan = max(uLocalBounds.yw - uLocalBounds.xz, vec2(1e-5));
    vec2 luv = (galaxyXY - uLocalBounds.xz) / lSpan;
    if (luv.x >= 0.0 && luv.x <= 1.0 && luv.y >= 0.0 && luv.y <= 1.0) {
      vec4 localVal = sampleFieldCatmullRom(uLocalTex, galaxyXY, uLocalBounds);
      float edgeDist = max(abs(luv.x - 0.5), abs(luv.y - 0.5)) * 2.0;
      float blend = smoothstep(0.84, 0.99, edgeDist);
      return mix(localVal, globalVal, blend);
    }
    return globalVal;
  }

  float contourLine(float val, float level, float fw) {
    float dist = abs(val - level) / max(0.002, fw);
    return 1.0 - smoothstep(0.35, 1.15, dist);
  }

  void main() {
    if (uInstrumentFade <= 0.005) discard;

    float rSphere = length(vWorldPos - uFocusTarget);
    float outsideMask = smoothstep(uApertureRadius * 0.94, uApertureRadius * 1.10, rSphere);
    if (outsideMask <= 0.005) discard;

    float rGc = length(vGalaxyPos - uGalacticCenter);
    float discMask = 1.0 - smoothstep(uDiscOuterCutoffKpc - 1.3, uDiscOuterCutoffKpc + 1.1, rGc);
    if (discMask <= 0.005) discard;

    vec4 raw = sampleMidplaneField(vGalaxyPos);
    float voidV = clamp(raw.a, 0.0, 1.0);
    float armV = raw.r * (1.0 - voidV);
    float barV = raw.g;
    float gasV = raw.b * (1.0 - voidV);

    float d = clamp(max(armV + barV, gasV * 0.92), 0.0, 1.35);
    float fw = fwidth(d);
    float fwv = fwidth(voidV);

    float iso1 = contourLine(d, 0.16, fw);
    float iso2 = contourLine(d, 0.34, fw);
    float iso3 = contourLine(d, 0.56, fw);
    float iso4 = contourLine(d, 0.82, fw);
    float cavityRim = contourLine(voidV, 0.42, fwv);

    vec3 tint = mix(uMinorColor, uArmColor, smoothstep(0.18, 0.72, armV) * 0.55);
    tint = mix(tint, uBarColor, clamp(barV * 0.65, 0.0, 0.75));
    tint = mix(tint, uCloudColor, clamp(gasV * 0.55, 0.0, 0.65));

    float contours = clamp(iso1 * 0.28 + iso2 * 0.45 + iso3 * 0.64 + iso4 * 0.78, 0.0, 1.0);
    vec3 col = mix(tint * 0.55, tint, contours);
    col = mix(col, uBubbleColor, cavityRim * 0.72);

    float bandFill = (floor(clamp(d, 0.0, 1.0) * 4.0) / 4.0) * 0.045;
    float alpha = clamp(bandFill + contours * 0.14 + cavityRim * 0.20, 0.0, 0.26);
    alpha *= outsideMask * discMask * uInstrumentFade;
    if (alpha <= 0.006) discard;

    gl_FragColor = vec4(col, alpha);
  }
`;

export function createOuterContourUniforms(): OuterContourUniforms {
  return {
    uGlobalTex: { value: null },
    uLocalTex: { value: null },
    uGlobalBounds: { value: new THREE.Vector4(-10, 26.5, -19, 19) },
    uLocalBounds: { value: new THREE.Vector4(-2, 2, -2, 2) },
    uPlaneCenter: { value: new THREE.Vector2() },
    uGalacticCenter: { value: new THREE.Vector2() },
    uDiscOuterCutoffKpc: { value: 16.5 },
    uFocusTarget: { value: new THREE.Vector3() },
    uApertureRadius: { value: 4.5 },
    uInstrumentFade: { value: 1.0 },
    uArmColor: { value: new THREE.Color() },
    uMinorColor: { value: new THREE.Color() },
    uBarColor: { value: new THREE.Color() },
    uCloudColor: { value: new THREE.Color() },
    uBubbleColor: { value: new THREE.Color() },
  };
}

export class OuterContourMaterial extends THREE.ShaderMaterial {
  readonly typedUniforms: OuterContourUniforms;

  constructor(uniforms: OuterContourUniforms = createOuterContourUniforms()) {
    super({
      vertexShader: OUTER_CONTOUR_VERTEX_SHADER,
      fragmentShader: OUTER_CONTOUR_FRAGMENT_SHADER,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      uniforms,
    });
    this.typedUniforms = uniforms;
  }
}

export function createOuterContourMaterial(): OuterContourMaterial {
  return new OuterContourMaterial();
}
