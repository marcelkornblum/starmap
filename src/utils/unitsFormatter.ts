import { PC_PER_KPC } from '../config/galacticConstants';

/** Distance threshold (pc) at which display telemetry switches from `pc` to `kpc`. */
export const DISTANCE_KPC_DISPLAY_THRESHOLD_PC = 500;

/** Characteristic radius threshold (pc) at which display telemetry switches from `pc` to `kpc`. */
export const RADIUS_KPC_DISPLAY_THRESHOLD_PC = PC_PER_KPC;

export interface FormattedDistanceQuantity {
  readonly value: number;
  readonly unit: 'pc' | 'kpc';
}

export interface FormattedDimensionsQuantity {
  readonly value: string;
  readonly semiAxes: readonly [number, number, number];
  readonly unit: 'pc' | 'kpc';
}

export interface FormatDistanceOptions {
  readonly thresholdPc?: number;
  readonly decimals?: number;
  readonly zeroUnit?: 'pc' | 'kpc';
}

export interface FormatCoordinatesResult {
  readonly label: string;
  readonly value: string;
  readonly unit: 'pc' | 'kpc';
}

function roundToDecimals(value: number, decimals: number): number {
  const scale = 10 ** decimals;
  const rounded = Math.round(value * scale) / scale;
  return rounded === 0 ? 0 : rounded;
}

/**
 * Formats a parsec distance into a structured `{ value, unit }` quantity (`pc` or `kpc`).
 * Uses `PC_PER_KPC` as the sole display-unit conversion boundary.
 */
export function formatDistancePc(
  distancePc: number,
  options?: FormatDistanceOptions,
): FormattedDistanceQuantity {
  const thresholdPc = options?.thresholdPc ?? DISTANCE_KPC_DISPLAY_THRESHOLD_PC;
  const decimals = options?.decimals ?? 2;
  const zeroUnit = options?.zeroUnit ?? 'pc';
  if (!Number.isFinite(distancePc) || Math.abs(distancePc) <= 1e-6) {
    return { value: 0, unit: zeroUnit };
  }
  const absPc = Math.abs(distancePc);
  if (absPc >= thresholdPc) {
    return { value: roundToDecimals(distancePc / PC_PER_KPC, decimals), unit: 'kpc' };
  }
  return {
    value: decimals === 0 ? Math.round(distancePc) : roundToDecimals(distancePc, decimals),
    unit: 'pc',
  };
}

/** Formats a parsec distance and optional positive uncertainty in one shared unit (`pc` or `kpc`). */
export function formatDistancePairPc(
  distancePc: number | undefined,
  uncertaintyPc: number | undefined,
  options?: FormatDistanceOptions,
): {
  readonly distance?: FormattedDistanceQuantity;
  readonly distanceUncertainty?: FormattedDistanceQuantity;
} {
  if (distancePc === undefined || !Number.isFinite(distancePc)) {
    return {};
  }
  const thresholdPc = options?.thresholdPc ?? DISTANCE_KPC_DISPLAY_THRESHOLD_PC;
  const decimals = options?.decimals ?? 2;
  const zeroUnit = options?.zeroUnit ?? 'pc';
  const useKpc = Math.abs(distancePc) >= thresholdPc;
  const unit: 'pc' | 'kpc' = useKpc ? 'kpc' : Math.abs(distancePc) <= 1e-6 ? zeroUnit : 'pc';
  const distance: FormattedDistanceQuantity = {
    value:
      Math.abs(distancePc) <= 1e-6
        ? 0
        : roundToDecimals(useKpc ? distancePc / PC_PER_KPC : distancePc, decimals),
    unit,
  };
  if (uncertaintyPc === undefined || !Number.isFinite(uncertaintyPc) || uncertaintyPc <= 0) {
    return { distance };
  }
  const distanceUncertainty: FormattedDistanceQuantity = {
    value: roundToDecimals(unit === 'kpc' ? uncertaintyPc / PC_PER_KPC : uncertaintyPc, decimals),
    unit,
  };
  return { distance, distanceUncertainty };
}

/** Formats 3D ellipsoid semi-axes (pc) into a shared-unit display tuple and label string. */
export function formatDimensionsPc(
  semiAxesPc: readonly [number, number, number] | undefined,
  decimals = 2,
): FormattedDimensionsQuantity | undefined {
  if (!semiAxesPc) return undefined;
  const [a, b, c] = semiAxesPc;
  if (!Number.isFinite(a) || !Number.isFinite(b) || !Number.isFinite(c)) {
    return undefined;
  }
  const useKpc = Math.max(Math.abs(a), Math.abs(b), Math.abs(c)) >= RADIUS_KPC_DISPLAY_THRESHOLD_PC;
  const unit: 'pc' | 'kpc' = useKpc ? 'kpc' : 'pc';
  const scaled: readonly [number, number, number] = useKpc
    ? [
        roundToDecimals(a / PC_PER_KPC, decimals),
        roundToDecimals(b / PC_PER_KPC, decimals),
        roundToDecimals(c / PC_PER_KPC, decimals),
      ]
    : [roundToDecimals(a, decimals), roundToDecimals(b, decimals), roundToDecimals(c, decimals)];
  return {
    value: `${scaled[0]} × ${scaled[1]} × ${scaled[2]}`,
    semiAxes: scaled,
    unit,
  };
}

/** Formats Galactic Cartesian coordinates (pc) into `pc` or `kpc` display strings. */
export function formatCoordinatesPc(
  coordinatesPc: readonly number[],
  options?: {
    readonly useKpcThresholdPc?: number;
    readonly forcePc?: boolean;
    readonly decimals?: number;
  },
): FormatCoordinatesResult {
  const thresholdPc = options?.useKpcThresholdPc ?? DISTANCE_KPC_DISPLAY_THRESHOLD_PC;
  const decimals = options?.decimals ?? 3;
  const distPc = Math.hypot(
    coordinatesPc[0] ?? 0,
    coordinatesPc[1] ?? 0,
    coordinatesPc[2] ?? 0,
  );
  const useKpc = !options?.forcePc && distPc >= thresholdPc;
  if (useKpc) {
    return {
      label: 'Coordinates (Galactic kpc)',
      value: coordinatesPc.map((c) => roundToDecimals(c / PC_PER_KPC, decimals)).join(', '),
      unit: 'kpc',
    };
  }
  return {
    label: 'Coordinates (Galactic pc)',
    value: coordinatesPc.map((c) => roundToDecimals(c, decimals)).join(', '),
    unit: 'pc',
  };
}
