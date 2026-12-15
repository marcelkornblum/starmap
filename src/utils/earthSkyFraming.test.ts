import { describe, it, expect } from 'vitest';
import { GALACTIC_FRAME } from '../config/referenceFrames';
import {
  NCP_GALACTIC_UNIT,
  equatorialToGalacticCartesian,
} from './astroCoordinates';
import {
  DEFAULT_SEARCH_FRAMING_PADDING,
  MIN_SEARCH_FRAMING_DISTANCE_PC,
} from './searchFraming';
import type { ViewportSafeRect } from './viewportSafeRect';
import {
  MIN_BEHIND_SOL_PC,
  MIN_FRONT_CLEARANCE_PC,
  computeEarthSkyFraming,
  type EarthSkyFramingResult,
} from './earthSkyFraming';

type Vec3 = readonly [number, number, number];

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

function normalize(v: Vec3): [number, number, number] {
  const len = Math.hypot(v[0], v[1], v[2]);
  return [v[0] / len, v[1] / len, v[2] / len];
}

function computeCameraPosition(result: EarthSkyFramingResult): [number, number, number] {
  // CameraTransitionPose convention: position = target + direction * distance
  return [
    result.target[0] + result.direction[0] * result.distance,
    result.target[1] + result.direction[1] * result.distance,
    result.target[2] + result.direction[2] * result.distance,
  ];
}

function computeScreenBasis(result: EarthSkyFramingResult): {
  lookDir: [number, number, number];
  right: [number, number, number];
  camUp: [number, number, number];
} {
  const lookDir: [number, number, number] = [
    -result.direction[0],
    -result.direction[1],
    -result.direction[2],
  ];
  const right = normalize(cross(lookDir, result.up));
  const camUp = normalize(cross(right, lookDir));
  return { lookDir, right, camUp };
}

function computeExpectedTangents(
  fovDeg: number,
  viewportWidth: number,
  viewportHeight: number,
  safeRect?: ViewportSafeRect | null,
): { vTan: number; hTan: number } {
  const tanVHalf = Math.tan((fovDeg * Math.PI) / 360);
  if (safeRect && !safeRect.bypass && safeRect.width > 0 && safeRect.height > 0) {
    const denomH = Math.max(safeRect.height + safeRect.top + safeRect.bottom, 1);
    return {
      vTan: Math.max(tanVHalf * (safeRect.height / denomH), 0.05),
      hTan: Math.max(tanVHalf * (safeRect.width / denomH), 0.05),
    };
  }
  return {
    vTan: Math.max(tanVHalf, 0.05),
    hTan: Math.max(tanVHalf * (viewportWidth / Math.max(viewportHeight, 1)), 0.05),
  };
}

function expectAllStarsInsideFrustum(
  stars: readonly Vec3[],
  result: EarthSkyFramingResult,
  options?: {
    fovDeg?: number;
    viewportWidth?: number;
    viewportHeight?: number;
    safeRect?: ViewportSafeRect | null;
    padding?: number;
  },
): void {
  const fovDeg = options?.fovDeg ?? GALACTIC_FRAME.camera.baseFov;
  const viewportWidth = options?.viewportWidth ?? 1440;
  const viewportHeight = options?.viewportHeight ?? 900;
  const padding = options?.padding ?? DEFAULT_SEARCH_FRAMING_PADDING;
  const { vTan, hTan } = computeExpectedTangents(
    fovDeg,
    viewportWidth,
    viewportHeight,
    options?.safeRect,
  );
  const camPos = computeCameraPosition(result);
  const { lookDir, right, camUp } = computeScreenBasis(result);

  for (const p of stars) {
    const rel: Vec3 = [p[0] - camPos[0], p[1] - camPos[1], p[2] - camPos[2]];
    const depth = dot(rel, lookDir);
    const x = Math.abs(dot(rel, right));
    const y = Math.abs(dot(rel, camUp));
    expect(depth).toBeGreaterThanOrEqual(MIN_FRONT_CLEARANCE_PC - 1e-6);
    expect((x * padding) / depth).toBeLessThanOrEqual(hTan + 1e-6);
    expect((y * padding) / depth).toBeLessThanOrEqual(vTan + 1e-6);
  }
}

describe('earthSkyFraming utility', () => {
  it('returns null for degenerate inputs (empty, non-finite, all-origin, antipodal cancellation)', () => {
    expect(computeEarthSkyFraming([])).toBeNull();
    expect(
      computeEarthSkyFraming([
        [Number.NaN, 0, 0],
        [0, Number.POSITIVE_INFINITY, 0],
        [0, 0, Number.NEGATIVE_INFINITY],
      ]),
    ).toBeNull();
    expect(computeEarthSkyFraming([[0, 0, 0]])).toBeNull();
    expect(
      computeEarthSkyFraming([
        [0, 0, 0],
        [1e-5, -1e-5, 0],
      ]),
    ).toBeNull();
    expect(
      computeEarthSkyFraming([
        [10, 0, 0],
        [-10, 0, 0],
      ]),
    ).toBeNull();
    expect(
      computeEarthSkyFraming([
        [5, 0, 0],
        [-5, 0, 0],
        [0, 20, 0],
        [0, -20, 0],
      ]),
    ).toBeNull();
  });

  it('frames a narrow constellation from minimal behind-Sol offset (dBehind = 2)', () => {
    const stars: Vec3[] = [
      [20, 0.4, 0.3],
      [24, -0.4, 0.2],
      [28, 0, -0.4],
    ];
    const result = computeEarthSkyFraming(stars);
    expect(result).not.toBeNull();
    if (!result) return;

    expect(result.matchCount).toBe(3);
    expect(result.up).toEqual(NCP_GALACTIC_UNIT);
    // direction points from target toward camera (-lookDir)
    expect(result.direction[0]).toBeLessThan(-0.99);
    expect(Math.hypot(...result.direction)).toBeCloseTo(1, 6);

    const camPos = computeCameraPosition(result);
    const lookDir: Vec3 = [-result.direction[0], -result.direction[1], -result.direction[2]];
    const dBehind = -dot(camPos, lookDir);
    expect(dBehind).toBeCloseTo(MIN_BEHIND_SOL_PC, 5);
    expect(result.distance).toBeGreaterThanOrEqual(MIN_SEARCH_FRAMING_DISTANCE_PC);
    expectAllStarsInsideFrustum(stars, result);
  });

  it('pulls back behind Sol for a wide constellation so every star projects inside hTan and vTan with padding', () => {
    const stars: Vec3[] = [
      [10, 16, 0],
      [10, -16, 0],
      [10, 0, 12],
      [10, 0, -12],
    ];
    const result = computeEarthSkyFraming(stars);
    expect(result).not.toBeNull();
    if (!result) return;

    const camPos = computeCameraPosition(result);
    const lookDir: Vec3 = [-result.direction[0], -result.direction[1], -result.direction[2]];
    const dBehind = -dot(camPos, lookDir);
    expect(dBehind).toBeGreaterThan(MIN_BEHIND_SOL_PC);
    expect(result.direction).toEqual([-1, 0, 0]);
    expectAllStarsInsideFrustum(stars, result);
  });

  it('frames a nearby star and distant star mix with all stars strictly in front of camera and inside frustum', () => {
    const stars: Vec3[] = [
      [1.3, 0.25, -0.15],
      [15, 4, -2],
      [80, -12, 9],
      [120, 18, 12],
    ];
    const result = computeEarthSkyFraming(stars);
    expect(result).not.toBeNull();
    if (!result) return;

    const camPos = computeCameraPosition(result);
    const lookDir: Vec3 = [-result.direction[0], -result.direction[1], -result.direction[2]];
    const dBehind = -dot(camPos, lookDir);
    expect(dBehind).toBeGreaterThanOrEqual(MIN_BEHIND_SOL_PC - 1e-6);
    expectAllStarsInsideFrustum(stars, result);
  });

  it('clamps distance to maxDistance for deep constellations while preserving behind-Sol camera and safeRect framing', () => {
    const stars: Vec3[] = [
      [75, -8, 10],
      [150, 12, -14],
      [250, -5, 18],
      [400, 16, 6],
      [600, -10, -12],
    ];
    const safeRect: ViewportSafeRect = {
      top: 72,
      right: 320,
      bottom: 96,
      left: 48,
      width: 1072,
      height: 732,
      bypass: false,
    };
    const result = computeEarthSkyFraming(stars, {
      maxDistance: 120,
      safeRect,
      viewportWidth: 1440,
      viewportHeight: 900,
    });
    expect(result).not.toBeNull();
    if (!result) return;

    expect(result.distance).toBeLessThanOrEqual(120);
    expect(result.distance).toBe(120);

    const camPos = computeCameraPosition(result);
    const lookDir: Vec3 = [-result.direction[0], -result.direction[1], -result.direction[2]];
    const dBehind = -dot(camPos, lookDir);
    expect(dBehind).toBeGreaterThanOrEqual(MIN_BEHIND_SOL_PC - 1e-6);
    // Camera lies strictly on the ray -dBehind * lookDir
    expect(camPos[0]).toBeCloseTo(-dBehind * lookDir[0], 5);
    expect(camPos[1]).toBeCloseTo(-dBehind * lookDir[1], 5);
    expect(camPos[2]).toBeCloseTo(-dBehind * lookDir[2], 5);

    expectAllStarsInsideFrustum(stars, result, { safeRect });
  });

  it('pulls the camera further back when safeRect insets constrain the viewport', () => {
    const stars: Vec3[] = [
      [12, 12, 8],
      [12, -12, -8],
    ];
    const fullViewport = computeEarthSkyFraming(stars, {
      viewportWidth: 1440,
      viewportHeight: 900,
    });
    const insetSafeRect: ViewportSafeRect = {
      top: 90,
      right: 360,
      bottom: 120,
      left: 60,
      width: 1020,
      height: 690,
      bypass: false,
    };
    const insetResult = computeEarthSkyFraming(stars, {
      viewportWidth: 1440,
      viewportHeight: 900,
      safeRect: insetSafeRect,
    });
    const bypassedResult = computeEarthSkyFraming(stars, {
      viewportWidth: 1440,
      viewportHeight: 900,
      safeRect: { ...insetSafeRect, bypass: true },
    });

    expect(fullViewport).not.toBeNull();
    expect(insetResult).not.toBeNull();
    expect(bypassedResult).not.toBeNull();
    if (!fullViewport || !insetResult || !bypassedResult) return;

    expect(insetResult.distance).toBeGreaterThan(fullViewport.distance);
    expect(bypassedResult.distance).toBeCloseTo(fullViewport.distance, 6);
    expectAllStarsInsideFrustum(stars, insetResult, { safeRect: insetSafeRect });
  });

  it('uses fallback up [0, 0, 1] without NaN for near-celestial-polar constellations', () => {
    const northPoleStars: Vec3[] = [
      [
        NCP_GALACTIC_UNIT[0] * 50 + 0.3,
        NCP_GALACTIC_UNIT[1] * 50 + 0.2,
        NCP_GALACTIC_UNIT[2] * 50 - 0.1,
      ],
      [
        NCP_GALACTIC_UNIT[0] * 60 - 0.3,
        NCP_GALACTIC_UNIT[1] * 60 - 0.1,
        NCP_GALACTIC_UNIT[2] * 60 + 0.2,
      ],
      [
        NCP_GALACTIC_UNIT[0] * 55,
        NCP_GALACTIC_UNIT[1] * 55 - 0.1,
        NCP_GALACTIC_UNIT[2] * 55 - 0.1,
      ],
    ];
    const north = computeEarthSkyFraming(northPoleStars);
    expect(north).not.toBeNull();
    if (!north) return;

    expect(north.up).toEqual([0, 0, 1]);
    for (const val of [...north.target, ...north.direction, ...north.up, north.distance]) {
      expect(Number.isFinite(val)).toBe(true);
    }
    expect(Math.hypot(...north.direction)).toBeCloseTo(1, 6);
    expectAllStarsInsideFrustum(northPoleStars, north);

    const southPoleStars: Vec3[] = [
      [
        -NCP_GALACTIC_UNIT[0] * 50 + 0.2,
        -NCP_GALACTIC_UNIT[1] * 50 - 0.2,
        -NCP_GALACTIC_UNIT[2] * 50 + 0.1,
      ],
      [
        -NCP_GALACTIC_UNIT[0] * 60 - 0.2,
        -NCP_GALACTIC_UNIT[1] * 60 + 0.2,
        -NCP_GALACTIC_UNIT[2] * 60 - 0.1,
      ],
    ];
    const south = computeEarthSkyFraming(southPoleStars);
    expect(south).not.toBeNull();
    if (!south) return;

    expect(south.up).toEqual([0, 0, 1]);
    for (const val of [...south.target, ...south.direction, ...south.up, south.distance]) {
      expect(Number.isFinite(val)).toBe(true);
    }
    expectAllStarsInsideFrustum(southPoleStars, south);
  });

  it('keeps Orion upright by placing Betelgeuse above Rigel along camera up', () => {
    const betelgeuse = equatorialToGalacticCartesian(5.9195, 7.407, 168);
    const rigel = equatorialToGalacticCartesian(5.2423, -8.202, 264);
    const framing = computeEarthSkyFraming([betelgeuse, rigel]);

    expect(framing).not.toBeNull();
    if (!framing) return;

    const { camUp } = computeScreenBasis(framing);
    const betelgeuseDir = normalize(betelgeuse);
    const rigelDir = normalize(rigel);
    const deltaDir: Vec3 = [
      betelgeuseDir[0] - rigelDir[0],
      betelgeuseDir[1] - rigelDir[1],
      betelgeuseDir[2] - rigelDir[2],
    ];

    expect(dot(deltaDir, camUp)).toBeGreaterThan(0);
    expectAllStarsInsideFrustum([betelgeuse, rigel], framing);
  });

  it('filters out non-finite coordinates and clamps distance above minDistance', () => {
    const result = computeEarthSkyFraming([
      [Number.NaN, 1, 2],
      [3, 0, 0],
    ]);
    expect(result).not.toBeNull();
    if (!result) return;

    expect(result.matchCount).toBe(1);
    expect(result.distance).toBe(MIN_SEARCH_FRAMING_DISTANCE_PC);
    const camPos = computeCameraPosition(result);
    expect(camPos).toEqual([-MIN_BEHIND_SOL_PC, 0, 0]);
    expect(Math.hypot(
      camPos[0] - result.target[0],
      camPos[1] - result.target[1],
      camPos[2] - result.target[2],
    )).toBeCloseTo(result.distance, 6);
  });
});
