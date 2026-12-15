/**
 * Rank-0 type contracts for volumetric galaxy density fields and region catalogues.
 * Zero cross-layer imports permitted.
 */

export interface GalaxyFieldHeader {
  readonly magic: number;
  readonly version: number;
  readonly channels: number;
  readonly nx: number;
  readonly ny: number;
  readonly nz: number;
  readonly flags: number;
  readonly boundsMin: readonly [number, number, number];
  readonly boundsMax: readonly [number, number, number];
  readonly channelScales: readonly [number, number, number, number];
}

export interface DecodedGalaxyField {
  readonly header: GalaxyFieldHeader;
  readonly data: Uint8Array;
}

export interface GalaxyFieldSample {
  armDisc: number;
  barDensity: number;
  gasDensity: number;
  bubbleVoid: number;
}

export interface GalaxyMidplaneSlice {
  readonly nx: number;
  readonly ny: number;
  readonly zKpc: number;
  readonly boundsMin: readonly [number, number];
  readonly boundsMax: readonly [number, number];
  /** Interleaved nx * ny * 4 physical amplitudes: [armDisc, barDensity, gasDensity, bubbleVoid]. */
  readonly data: Float32Array;
}

export const GALAXY_REGION_KINDS = [
  'origin',
  'arm',
  'bar',
  'cloud',
  'bubble',
  'landmark',
] as const;

export type GalaxyRegionKind = (typeof GALAXY_REGION_KINDS)[number];

export const GALAXY_CONFIDENCE_TIERS = [
  'confirmed',
  'candidate',
  'projected',
] as const;

export type GalaxyConfidenceTier = (typeof GALAXY_CONFIDENCE_TIERS)[number];

export const GALAXY_DATA_REGIMES = [
  'empirical',
  'radio-kinematic',
  'parametric',
] as const;

export type GalaxyDataRegime = (typeof GALAXY_DATA_REGIMES)[number];

export interface GalaxyRegionHull {
  readonly id: string;
  readonly positionKpc: readonly [number, number, number];
  readonly semiAxesKpc: readonly [number, number, number];
  readonly yawDeg: number;
  readonly renderHull: boolean;
}

export interface GalaxyRegionRecord {
  readonly id: string;
  readonly slug: string;
  readonly name: string;
  readonly kind: GalaxyRegionKind;
  readonly positionKpc: readonly [number, number, number];
  readonly galactocentricRadiusKpc: number;
  readonly heliocentricDistanceKpc: number;
  readonly hulls?: readonly GalaxyRegionHull[];
  readonly confidence: GalaxyConfidenceTier;
  readonly regime: GalaxyDataRegime;
  readonly provenance: string;
  readonly summary: string;
  readonly diveTargetRoute?: string;
}

export const GALAXY_CAMERA_PRESET_KEYS = [
  'landing',
  'solarQuadrant',
] as const;

export type GalaxyCameraPresetKey = (typeof GALAXY_CAMERA_PRESET_KEYS)[number];

export interface GalaxyCameraPreset {
  readonly id: GalaxyCameraPresetKey;
  readonly label: string;
  readonly targetKpc: readonly [number, number, number];
  readonly distanceKpc: number;
  readonly azimuthDeg: number;
  readonly elevationDeg: number;
}

export interface GalaxyFrameMeta {
  readonly originId: string;
  readonly galacticCenterKpc: readonly [number, number, number];
  readonly discOuterCutoffKpc: number;
}

export interface GalaxyRegionsCatalog {
  readonly v: 1;
  readonly frameMeta: GalaxyFrameMeta;
  readonly presets: Readonly<Record<GalaxyCameraPresetKey, GalaxyCameraPreset>>;
  readonly regions: readonly GalaxyRegionRecord[];
}

function isStringMember<T extends string>(
  values: readonly T[],
  candidate: unknown,
): candidate is T {
  return typeof candidate === 'string' && (values as readonly string[]).includes(candidate);
}

export function isGalaxyRegionKind(candidate: unknown): candidate is GalaxyRegionKind {
  return isStringMember(GALAXY_REGION_KINDS, candidate);
}

export function isGalaxyConfidenceTier(candidate: unknown): candidate is GalaxyConfidenceTier {
  return isStringMember(GALAXY_CONFIDENCE_TIERS, candidate);
}

export function isGalaxyDataRegime(candidate: unknown): candidate is GalaxyDataRegime {
  return isStringMember(GALAXY_DATA_REGIMES, candidate);
}

export function isGalaxyCameraPresetKey(candidate: unknown): candidate is GalaxyCameraPresetKey {
  return isStringMember(GALAXY_CAMERA_PRESET_KEYS, candidate);
}
