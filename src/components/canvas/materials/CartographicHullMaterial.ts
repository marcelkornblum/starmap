import * as THREE from 'three';
import {
  CARTOGRAPHIC_HULL_DEFAULT_APERTURE_RADIUS,
  CARTOGRAPHIC_HULL_DEFAULT_CAM_DIST,
  CARTOGRAPHIC_HULL_DEFAULT_CAVITY_COLOR,
  CARTOGRAPHIC_HULL_DEFAULT_CLOUD_COLOR,
  CARTOGRAPHIC_HULL_DEFAULT_CONFIDENCE,
  CARTOGRAPHIC_HULL_DEFAULT_NEAR_FADE,
  CARTOGRAPHIC_HULL_DEFAULT_OPACITY,
  CARTOGRAPHIC_HULL_DEFAULT_OUTSIDE_ALPHA_SCALE,
  CARTOGRAPHIC_HULL_DEFAULT_PIXEL_RATIO,
  CARTOGRAPHIC_HULL_DEFAULT_SECONDARY_COLOR,
  CARTOGRAPHIC_HULL_DEFAULT_ZOOM_FADE,
  CARTOGRAPHIC_HULL_FRAGMENT_SHADER,
  CARTOGRAPHIC_HULL_VERTEX_SHADER,
  type CartographicHullMaterialParameters,
  type CartographicHullPatternMode,
  type CartographicHullUniforms,
  resolvePatternModeCode,
} from './cartographicHullShaders';

const MIN_POSITIVE_BOUND = 1e-4;
const MIN_FADE_SPAN = 1e-4;

function finiteOrDefault(value: number | undefined, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

function positiveFiniteOrDefault(value: number | undefined, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0
    ? value
    : fallback;
}

function clampUnit(value: number | undefined, fallback: number): number {
  const safe = finiteOrDefault(value, fallback);
  return Math.min(1, Math.max(0, safe));
}

function resolveColor(
  value: THREE.ColorRepresentation | undefined,
  fallback: string,
): THREE.Color {
  if (value instanceof THREE.Color) {
    return value.clone();
  }
  return new THREE.Color(value !== undefined ? value : fallback);
}

function resolveVector3(
  value: THREE.Vector3 | readonly [number, number, number] | undefined,
): THREE.Vector3 {
  if (value instanceof THREE.Vector3) {
    return new THREE.Vector3(
      finiteOrDefault(value.x, 0),
      finiteOrDefault(value.y, 0),
      finiteOrDefault(value.z, 0),
    );
  }
  if (Array.isArray(value)) {
    return new THREE.Vector3(
      finiteOrDefault(value[0], 0),
      finiteOrDefault(value[1], 0),
      finiteOrDefault(value[2], 0),
    );
  }
  return new THREE.Vector3(0, 0, 0);
}

function writeFadeVector2(
  target: THREE.Vector2,
  source: THREE.Vector2 | readonly [number, number] | undefined,
  fallback: readonly [number, number],
): void {
  const rawX = source instanceof THREE.Vector2 ? source.x : source?.[0];
  const rawY = source instanceof THREE.Vector2 ? source.y : source?.[1];
  const x = Math.max(0, finiteOrDefault(rawX, fallback[0]));
  const y = Math.max(x + MIN_FADE_SPAN, finiteOrDefault(rawY, fallback[1]));
  target.set(x, y);
}

/**
 * Scale-agnostic screen-space cartographic hull material supporting both
 * Taubin-smoothed indexed meshes and instanced analytical 3D ellipsoids.
 */
export class CartographicHullMaterial extends THREE.ShaderMaterial {
  declare uniforms: CartographicHullUniforms;
  private _patternMode: CartographicHullPatternMode;
  private readonly _instanced: boolean;
  private readonly _useVertexConfidence: boolean;

  constructor(params: CartographicHullMaterialParameters = {}) {
    const patternMode: CartographicHullPatternMode = params.patternMode ?? 'cloud-hachure';
    const instanced = Boolean(params.instanced);
    const useVertexConfidence = Boolean(params.useVertexConfidence);
    const defaultPrimary =
      patternMode === 'cavity-hatch'
        ? CARTOGRAPHIC_HULL_DEFAULT_CAVITY_COLOR
        : CARTOGRAPHIC_HULL_DEFAULT_CLOUD_COLOR;

    const nearFadeRange = new THREE.Vector2();
    writeFadeVector2(nearFadeRange, params.nearFadeRange, CARTOGRAPHIC_HULL_DEFAULT_NEAR_FADE);

    const zoomFadeRange = new THREE.Vector2();
    writeFadeVector2(zoomFadeRange, params.zoomFadeRange, CARTOGRAPHIC_HULL_DEFAULT_ZOOM_FADE);

    const uniforms: CartographicHullUniforms = {
      uColor: { value: resolveColor(params.color, defaultPrimary) },
      uSecondaryColor: {
        value: resolveColor(params.secondaryColor, CARTOGRAPHIC_HULL_DEFAULT_SECONDARY_COLOR),
      },
      uOpacity: { value: clampUnit(params.opacity, CARTOGRAPHIC_HULL_DEFAULT_OPACITY) },
      uPatternMode: { value: resolvePatternModeCode(patternMode) },
      uConfidence: { value: clampUnit(params.confidence, CARTOGRAPHIC_HULL_DEFAULT_CONFIDENCE) },
      uPixelRatio: {
        value: Math.max(
          CARTOGRAPHIC_HULL_DEFAULT_PIXEL_RATIO,
          finiteOrDefault(params.pixelRatio, CARTOGRAPHIC_HULL_DEFAULT_PIXEL_RATIO),
        ),
      },
      uFocusTarget: { value: resolveVector3(params.focusTarget) },
      uApertureRadius: {
        value: positiveFiniteOrDefault(
          params.apertureRadius,
          CARTOGRAPHIC_HULL_DEFAULT_APERTURE_RADIUS,
        ),
      },
      uOutsideAlphaScale: {
        value: clampUnit(
          params.outsideAlphaScale,
          CARTOGRAPHIC_HULL_DEFAULT_OUTSIDE_ALPHA_SCALE,
        ),
      },
      uOpacityScale: { value: clampUnit(params.opacityScale, CARTOGRAPHIC_HULL_DEFAULT_OPACITY) },
      uCloseOpacityScale: {
        value: clampUnit(params.closeOpacityScale, CARTOGRAPHIC_HULL_DEFAULT_OPACITY),
      },
      uNearFadeRange: { value: nearFadeRange },
      uZoomFadeRange: { value: zoomFadeRange },
      uCamDist: {
        value: positiveFiniteOrDefault(params.camDist, CARTOGRAPHIC_HULL_DEFAULT_CAM_DIST),
      },
    };

    const defines: Record<string, number> = {};
    if (instanced) defines.HULL_INSTANCED = 1;
    if (useVertexConfidence) defines.HULL_VERTEX_CONFIDENCE = 1;

    super({
      uniforms,
      vertexShader: CARTOGRAPHIC_HULL_VERTEX_SHADER,
      fragmentShader: CARTOGRAPHIC_HULL_FRAGMENT_SHADER,
      defines,
      transparent: true,
      depthWrite: false,
      depthTest: true,
      side: params.side ?? THREE.DoubleSide,
    });

    this._patternMode = patternMode;
    this._instanced = instanced;
    this._useVertexConfidence = useVertexConfidence;
  }

  get patternMode(): CartographicHullPatternMode {
    return this._patternMode;
  }

  get instanced(): boolean {
    return this._instanced;
  }

  get useVertexConfidence(): boolean {
    return this._useVertexConfidence;
  }

  get color(): THREE.Color {
    return this.uniforms.uColor.value;
  }

  get secondaryColor(): THREE.Color {
    return this.uniforms.uSecondaryColor.value;
  }

  setPatternMode(mode: CartographicHullPatternMode): void {
    this._patternMode = mode;
    this.uniforms.uPatternMode.value = resolvePatternModeCode(mode);
  }

  setColor(color: THREE.ColorRepresentation): void {
    if (color instanceof THREE.Color) {
      this.uniforms.uColor.value.copy(color);
    } else {
      this.uniforms.uColor.value.set(color);
    }
  }

  setSecondaryColor(color: THREE.ColorRepresentation): void {
    if (color instanceof THREE.Color) {
      this.uniforms.uSecondaryColor.value.copy(color);
    } else {
      this.uniforms.uSecondaryColor.value.set(color);
    }
  }

  setOpacity(opacity: number): void {
    this.uniforms.uOpacity.value = clampUnit(opacity, CARTOGRAPHIC_HULL_DEFAULT_OPACITY);
  }

  setConfidence(confidence: number): void {
    this.uniforms.uConfidence.value = clampUnit(confidence, CARTOGRAPHIC_HULL_DEFAULT_CONFIDENCE);
  }

  setPixelRatio(pixelRatio: number): void {
    this.uniforms.uPixelRatio.value = Math.max(
      CARTOGRAPHIC_HULL_DEFAULT_PIXEL_RATIO,
      finiteOrDefault(pixelRatio, CARTOGRAPHIC_HULL_DEFAULT_PIXEL_RATIO),
    );
  }

  setScope(
    focusTarget: THREE.Vector3 | readonly [number, number, number],
    apertureRadius: number,
    camDist?: number,
  ): void {
    if (focusTarget instanceof THREE.Vector3) {
      this.uniforms.uFocusTarget.value.set(
        finiteOrDefault(focusTarget.x, 0),
        finiteOrDefault(focusTarget.y, 0),
        finiteOrDefault(focusTarget.z, 0),
      );
    } else {
      this.uniforms.uFocusTarget.value.set(
        finiteOrDefault(focusTarget[0], 0),
        finiteOrDefault(focusTarget[1], 0),
        finiteOrDefault(focusTarget[2], 0),
      );
    }
    this.uniforms.uApertureRadius.value = Math.max(
      MIN_POSITIVE_BOUND,
      positiveFiniteOrDefault(apertureRadius, CARTOGRAPHIC_HULL_DEFAULT_APERTURE_RADIUS),
    );
    if (camDist !== undefined) {
      this.uniforms.uCamDist.value = Math.max(
        MIN_POSITIVE_BOUND,
        positiveFiniteOrDefault(camDist, CARTOGRAPHIC_HULL_DEFAULT_CAM_DIST),
      );
    }
  }

  setFadeRanges(
    nearFadeRange: THREE.Vector2 | readonly [number, number],
    zoomFadeRange: THREE.Vector2 | readonly [number, number],
  ): void {
    writeFadeVector2(
      this.uniforms.uNearFadeRange.value,
      nearFadeRange,
      CARTOGRAPHIC_HULL_DEFAULT_NEAR_FADE,
    );
    writeFadeVector2(
      this.uniforms.uZoomFadeRange.value,
      zoomFadeRange,
      CARTOGRAPHIC_HULL_DEFAULT_ZOOM_FADE,
    );
  }

  setOpacityScales(
    opacityScale: number,
    closeOpacityScale: number,
    outsideAlphaScale?: number,
  ): void {
    this.uniforms.uOpacityScale.value = clampUnit(
      opacityScale,
      CARTOGRAPHIC_HULL_DEFAULT_OPACITY,
    );
    this.uniforms.uCloseOpacityScale.value = clampUnit(
      closeOpacityScale,
      CARTOGRAPHIC_HULL_DEFAULT_OPACITY,
    );
    if (outsideAlphaScale !== undefined) {
      this.uniforms.uOutsideAlphaScale.value = clampUnit(
        outsideAlphaScale,
        CARTOGRAPHIC_HULL_DEFAULT_OUTSIDE_ALPHA_SCALE,
      );
    }
  }
}
