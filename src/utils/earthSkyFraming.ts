import { GALACTIC_UP } from '../config/galacticConstants';
import { GALACTIC_FRAME } from '../config/referenceFrames';
import { NCP_GALACTIC_UNIT } from './astroCoordinates';
import {
  DEFAULT_SEARCH_FRAMING_PADDING,
  MIN_SEARCH_FRAMING_DISTANCE_PC,
  type SearchFramingBoundsOptions,
} from './searchFraming';
import type { ViewportSafeRect } from './viewportSafeRect';

export const MIN_BEHIND_SOL_PC = 2;
export const MIN_FRONT_CLEARANCE_PC = 2;

const DEFAULT_VIEWPORT_WIDTH = 1440;
const DEFAULT_VIEWPORT_HEIGHT = 900;
const ORIGIN_EPSILON_PC = 1e-4;
const MIN_LIMITING_TAN = 0.05;
const POLAR_DOT_THRESHOLD = 0.999;

type Vec3 = readonly [number, number, number];

export interface EarthSkyFramingResult {
  target: [number, number, number];
  distance: number;
  /**
   * Unit vector matching `CameraTransitionPose.direction` (points from `target` toward `camera`,
   * so `cameraPosition = target + direction * distance` and `direction = -lookDir`).
   */
  direction: [number, number, number];
  up: [number, number, number];
  matchCount: number;
}

function normalizeZero(value: number): number {
  return value === 0 ? 0 : value;
}

function clamp(value: number, min: number, max: number): number {
  if (value <= min) return min;
  if (value >= max) return max;
  return value;
}

function isFinitePosition(pos: Vec3 | undefined): pos is Vec3 {
  return (
    pos !== undefined &&
    Number.isFinite(pos[0]) &&
    Number.isFinite(pos[1]) &&
    Number.isFinite(pos[2])
  );
}

function resolvePositiveOption(value: number | undefined, fallback: number): number {
  return value !== undefined && Number.isFinite(value) && value > 0 ? value : fallback;
}

function dot(a: Vec3, b: Vec3): number {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}

function cross(a: Vec3, b: Vec3): [number, number, number] {
  return [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0],
  ];
}

function normalizeVec3(v: Vec3): [number, number, number] {
  const len = Math.hypot(v[0], v[1], v[2]);
  if (len <= 1e-12) {
    return [0, 0, 0];
  }
  return [
    normalizeZero(v[0] / len),
    normalizeZero(v[1] / len),
    normalizeZero(v[2] / len),
  ];
}

function computeViewportTangents(
  fovDeg: number,
  fullW: number,
  fullH: number,
  safeRect?: ViewportSafeRect | null,
): { readonly vTan: number; readonly hTan: number } {
  const tanVHalf = Math.tan((fovDeg * Math.PI) / 360);
  const hasActiveSafeRect = Boolean(
    safeRect && !safeRect.bypass && safeRect.width > 0 && safeRect.height > 0,
  );

  let vTan: number;
  let hTan: number;
  if (hasActiveSafeRect && safeRect) {
    const safeFullH = safeRect.height + safeRect.top + safeRect.bottom;
    const denomH = Math.max(safeFullH, 1);
    vTan = tanVHalf * (safeRect.height / denomH);
    hTan = tanVHalf * (safeRect.width / denomH);
  } else {
    vTan = tanVHalf;
    hTan = tanVHalf * (fullW / Math.max(fullH, 1));
  }

  return {
    vTan: Math.max(vTan, MIN_LIMITING_TAN),
    hTan: Math.max(hTan, MIN_LIMITING_TAN),
  };
}

function computeMedian(values: readonly number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) {
    return sorted[mid] ?? 0;
  }
  return ((sorted[mid - 1] ?? 0) + (sorted[mid] ?? 0)) / 2;
}

/**
 * Computes an Earth-sky (behind-Sol) camera pose that looks outward along the angular mean
 * viewing ray of a star set, backing the camera behind Sol along `-lookDir` until every star
 * clears `MIN_FRONT_CLEARANCE_PC` and projects within the padded viewport safe rectangle.
 */
export function computeEarthSkyFraming(
  positions: readonly Vec3[],
  options?: SearchFramingBoundsOptions,
): EarthSkyFramingResult | null {
  const validPositions: Vec3[] = [];
  let sumX = 0;
  let sumY = 0;
  let sumZ = 0;
  let nonOriginCount = 0;

  for (const pos of positions) {
    if (!isFinitePosition(pos)) continue;
    validPositions.push(pos);
    const len = Math.hypot(pos[0], pos[1], pos[2]);
    if (len > ORIGIN_EPSILON_PC) {
      sumX += pos[0] / len;
      sumY += pos[1] / len;
      sumZ += pos[2] / len;
      nonOriginCount += 1;
    }
  }

  if (nonOriginCount === 0) {
    return null;
  }

  const sumLen = Math.hypot(sumX, sumY, sumZ);
  if (sumLen < ORIGIN_EPSILON_PC) {
    return null;
  }

  const lookDir: [number, number, number] = [
    normalizeZero(sumX / sumLen),
    normalizeZero(sumY / sumLen),
    normalizeZero(sumZ / sumLen),
  ];

  const polarDot = Math.abs(dot(lookDir, NCP_GALACTIC_UNIT));
  const worldUp: [number, number, number] =
    polarDot > POLAR_DOT_THRESHOLD
      ? [GALACTIC_UP[0], GALACTIC_UP[1], GALACTIC_UP[2]]
      : [NCP_GALACTIC_UNIT[0], NCP_GALACTIC_UNIT[1], NCP_GALACTIC_UNIT[2]];
  const right = normalizeVec3(cross(lookDir, worldUp));
  const camUp = normalizeVec3(cross(right, lookDir));

  const fovDeg = resolvePositiveOption(options?.fovDeg, GALACTIC_FRAME.camera.baseFov);
  const fullW = resolvePositiveOption(options?.viewportWidth, DEFAULT_VIEWPORT_WIDTH);
  const fullH = resolvePositiveOption(options?.viewportHeight, DEFAULT_VIEWPORT_HEIGHT);
  const padding = resolvePositiveOption(options?.padding, DEFAULT_SEARCH_FRAMING_PADDING);
  const minDistance = resolvePositiveOption(options?.minDistance, MIN_SEARCH_FRAMING_DISTANCE_PC);
  const rawMaxDistance = resolvePositiveOption(
    options?.maxDistance,
    GALACTIC_FRAME.camera.maxDistance,
  );
  const maxDistance = Math.max(minDistance, rawMaxDistance);

  const { vTan, hTan } = computeViewportTangents(fovDeg, fullW, fullH, options?.safeRect);

  let dBehind = MIN_BEHIND_SOL_PC;
  const alongValues: number[] = [];

  for (const p of validPositions) {
    const along = dot(p, lookDir);
    const u = dot(p, right);
    const v = dot(p, camUp);
    alongValues.push(along);

    dBehind = Math.max(
      dBehind,
      MIN_FRONT_CLEARANCE_PC - along,
      (Math.abs(u) * padding) / hTan - along,
      (Math.abs(v) * padding) / vTan - along,
    );
  }

  const medianAlong = computeMedian(alongValues);
  const rawDistance = medianAlong + dBehind;
  const distance = clamp(rawDistance, minDistance, maxDistance);
  const targetDepth = distance - dBehind;

  return {
    target: [
      normalizeZero(lookDir[0] * targetDepth),
      normalizeZero(lookDir[1] * targetDepth),
      normalizeZero(lookDir[2] * targetDepth),
    ],
    distance,
    direction: [
      normalizeZero(-lookDir[0]),
      normalizeZero(-lookDir[1]),
      normalizeZero(-lookDir[2]),
    ],
    up: [worldUp[0], worldUp[1], worldUp[2]],
    matchCount: validPositions.length,
  };
}
