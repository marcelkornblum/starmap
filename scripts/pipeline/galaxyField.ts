import fs from 'node:fs';
import path from 'node:path';
import type { GalacticStructureRecord } from '../../src/types/astroStructures';
import type {
  GalaxyCameraPreset, GalaxyCameraPresetKey, GalaxyFieldSample,
  GalaxyFrameMeta, GalaxyRegionHull, GalaxyRegionRecord, GalaxyRegionsCatalog,
} from '../../src/types/galaxyField';
import {
  GALAXY_FIELD_CHANNELS, GALAXY_FIELD_MAGIC, GALAXY_FIELD_VERSION, encodeGalaxyField,
} from '../../src/utils/galaxyFieldCodec';
import {
  loadEmpiricalGalaxyCatalogs,
  type EmpiricalHiiRegionRecord,
  type EmpiricalMaserRecord,
  type EmpiricalMolecularCloudRecord,
} from './empiricalGalaxyCatalogs';
import {
  loadFitsCube3D,
  sampleFitsCube3D,
  type FitsCube3D,
  type FitsCubeBoundsKpc,
} from './fitsCubeReader';

type Vec3 = readonly [number, number, number];
export type GalaxyGridProfile = 'production' | 'fixture';

const DEG_TO_RAD = Math.PI / 180;
const MIN_CHANNEL_SCALE = 1e-4;
const STRUCTURE_GAS_PEAK = 0.28;
const STRUCTURE_GAS_TYPES: ReadonlySet<GalacticStructureRecord['type']> = new Set([
  'EmissionNebula', 'DarkNebula', 'InterstellarMedium', 'PlanetaryNebula',
]);
const EDENHOFER_DUST_FITS_FILENAME = 'edenhofer_2024_dust_cartesian.fits';
const VERGELY_DUST_FITS_FILENAME = 'vergely_2022_dust_50pc.fits';
const ONEILL_LOCAL_BUBBLE_FITS_FILENAME = 'oneill_2024_local_bubble_xyz.fits';
const EDENHOFER_FALLBACK_BOUNDS_KPC: FitsCubeBoundsKpc = {
  min: [-1.25, -1.25, -0.4],
  max: [1.25, 1.25, 0.4],
};
const VERGELY_FALLBACK_BOUNDS_KPC: FitsCubeBoundsKpc = {
  min: [-5, -5, -0.4],
  max: [5, 5, 0.4],
};
const ONEILL_FALLBACK_BOUNDS_KPC: FitsCubeBoundsKpc = {
  min: [-0.65, -0.65, -0.65],
  max: [0.65, 0.65, 0.65],
};
const REGIME_BLEND_INNER_KPC = 3.5;
const REGIME_BLEND_OUTER_KPC = 5.5;
const EDENHOFER_XY_TAPER_START_KPC = 1.0;
const EDENHOFER_XY_TAPER_END_KPC = 1.25;
const EDENHOFER_Z_TAPER_START_KPC = 0.28;
const EDENHOFER_Z_TAPER_END_KPC = 0.4;
const CUBE_XY_EDGE_TAPER_FRACTION = 0.075;
const CUBE_Z_EDGE_TAPER_FRACTION = 0.15;
const MASER_SIGMA_XY_KPC = 0.35;
const MASER_SIGMA_Z_KPC = 0.14;
const MASER_PEAK_WEIGHT = 0.38;
const CO_CLOUD_PEAK_WEIGHT = 0.55;
const HII_REGION_PEAK_WEIGHT = 0.5;
const MIN_CATALOG_RADIUS_KPC = 0.015;
const CLOUD_SIGMA_Z_RATIO = 0.45;
const THIN_DISC_MAX_SIGMA_Z_KPC = 0.14;
const GAUSSIAN_CUTOFF_SIGMA = 2.2;
const GAUSSIAN_CUTOFF_QSQ = GAUSSIAN_CUTOFF_SIGMA * GAUSSIAN_CUTOFF_SIGMA;
const GAUSSIAN_CUTOFF_FLOOR = Math.exp(-0.5 * GAUSSIAN_CUTOFF_QSQ);
const MIN_CATALOG_SPLAT_VALUE = 0.03;

export interface GalaxyGridSpec {
  readonly nx: number; readonly ny: number; readonly nz: number;
  readonly boundsMin: Vec3; readonly boundsMax: Vec3;
}

export const GALAXY_DISC_GRID_SPEC: GalaxyGridSpec = { nx: 256, ny: 256, nz: 24, boundsMin: [-10, -19, -1.5], boundsMax: [26.5, 19, 1.5] };
export const GALAXY_LOCAL_CAVITY_GRID_SPEC: GalaxyGridSpec = { nx: 128, ny: 128, nz: 32, boundsMin: [-2.0, -2.0, -0.8], boundsMax: [2.0, 2.0, 0.8] };
export const GALAXY_FIXTURE_DISC_GRID_SPEC: GalaxyGridSpec = { nx: 32, ny: 32, nz: 8, boundsMin: [-10, -19, -1.5], boundsMax: [26.5, 19, 1.5] };
export const GALAXY_FIXTURE_LOCAL_CAVITY_GRID_SPEC: GalaxyGridSpec = { nx: 16, ny: 16, nz: 8, boundsMin: [-2.0, -2.0, -0.8], boundsMax: [2.0, 2.0, 0.8] };

export interface GalaxySeedArm {
  readonly id: string; readonly name: string; readonly pitchDeg: number; readonly refRadiusKpc: number;
  readonly refAngleDeg: number; readonly halfWidthKpc: number; readonly peakWeight: number;
  readonly startRadiusKpc: number; readonly endRadiusKpc: number; readonly angleSpanDeg: number;
}
export interface GalaxySeedBar {
  readonly centerKpc: Vec3; readonly angleDeg: number; readonly semiAxesKpc: Vec3;
  readonly peakWeight: number; readonly coreRadiusKpc: number;
}
export interface GalaxySeedHull extends GalaxyRegionHull { readonly density?: number; readonly voidStrength?: number }
export interface GalaxySeedRegion
  extends Omit<GalaxyRegionRecord, 'galactocentricRadiusKpc' | 'heliocentricDistanceKpc' | 'hulls'> {
  readonly hulls?: readonly GalaxySeedHull[];
}
export interface GalaxyRegionsSeed {
  readonly v: 1; readonly frameMeta: GalaxyFrameMeta;
  readonly presets: Readonly<Record<GalaxyCameraPresetKey, GalaxyCameraPreset>>;
  readonly parametricModel: {
    readonly discScaleLengthKpc: number; readonly discScaleHeightKpc: number;
    readonly bar: GalaxySeedBar; readonly arms: readonly GalaxySeedArm[];
  };
  readonly regions: readonly GalaxySeedRegion[];
}
interface PreparedArm {
  readonly k: number; readonly sinPitch: number; readonly refAngleRad: number; readonly refRadiusKpc: number;
  readonly halfWidthKpc: number; readonly peakWeight: number; readonly startRadiusKpc: number;
  readonly endRadiusKpc: number; readonly angleSpanDeg: number; readonly halfSpanRad: number;
}
interface PreparedHull {
  readonly cx: number; readonly cy: number; readonly cz: number; readonly cosY: number; readonly sinY: number;
  readonly invAx: number; readonly invAy: number; readonly invAz: number; readonly weight: number;
}
export interface EmpiricalGalaxyInputs {
  readonly edenhoferDustCube?: FitsCube3D | null;
  readonly vergelyDustCube?: FitsCube3D | null;
  readonly localBubbleCube?: FitsCube3D | null;
  readonly masers?: readonly EmpiricalMaserRecord[];
  readonly molecularClouds?: readonly EmpiricalMolecularCloudRecord[];
  readonly hiiRegions?: readonly EmpiricalHiiRegionRecord[];
}
export interface EmpiricalCatalogGrids {
  readonly maserArmGrid: Float32Array;
  readonly catalogGasGrid: Float32Array;
}
export interface PrepareGalaxyFieldEvaluatorOptions {
  readonly applyCatalogsPerPoint?: boolean;
}
export interface PreparedGalaxyFieldEvaluator {
  readonly gcX: number; readonly gcY: number; readonly gcZ: number; readonly discOuterCutoffKpc: number;
  readonly discScaleLengthKpc: number; readonly discScaleHeightKpc: number;
  readonly bar: PreparedHull & { readonly invCoreRadius: number }; readonly arms: readonly PreparedArm[];
  readonly clouds: readonly PreparedHull[]; readonly bubbles: readonly PreparedHull[];
  readonly structureClouds: readonly { cx: number; cy: number; cz: number; invRadiusSq: number; peak: number }[];
  readonly edenhoferDustCube: FitsCube3D | null;
  readonly vergelyDustCube: FitsCube3D | null;
  readonly localBubbleCube: FitsCube3D | null;
  readonly masers: readonly EmpiricalMaserRecord[];
  readonly molecularClouds: readonly EmpiricalMolecularCloudRecord[];
  readonly hiiRegions: readonly EmpiricalHiiRegionRecord[];
  readonly applyCatalogsPerPoint: boolean;
}
export interface WriteGalaxyFieldArtifactsOptions {
  readonly seed?: GalaxyRegionsSeed; readonly seedPath?: string;
  readonly allStructures?: readonly GalacticStructureRecord[]; readonly gridProfile?: GalaxyGridProfile;
  readonly rawDir?: string; readonly empiricalInputs?: EmpiricalGalaxyInputs;
}

const clamp01 = (v: number): number => (v < 0 ? 0 : v > 1 ? 1 : v);
const round4 = (v: number): number => Math.round(v * 10_000) / 10_000;

function smoothstep(edge0: number, edge1: number, x: number): number {
  const span = edge1 - edge0;
  if (span === 0) return x >= edge1 ? 1 : 0;
  const t = clamp01((x - edge0) / span);
  return t * t * (3 - 2 * t);
}

function wrapSignedPi(angleRad: number): number {
  let wrapped = (angleRad + Math.PI) % (Math.PI * 2);
  if (wrapped < 0) wrapped += Math.PI * 2;
  return wrapped - Math.PI;
}

function assertPositiveFinite(value: number, label: string): void {
  if (!Number.isFinite(value) || value <= 0) {
    throw new Error(`Invalid galaxy seed parameter "${label}": expected finite positive number, got ${value}`);
  }
}

function validateGalaxyRegionsSeed(seed: GalaxyRegionsSeed): void {
  const { parametricModel, regions } = seed;
  assertPositiveFinite(parametricModel.discScaleLengthKpc, 'parametricModel.discScaleLengthKpc');
  assertPositiveFinite(parametricModel.discScaleHeightKpc, 'parametricModel.discScaleHeightKpc');
  assertPositiveFinite(parametricModel.bar.coreRadiusKpc, 'parametricModel.bar.coreRadiusKpc');
  for (const [i, axis] of parametricModel.bar.semiAxesKpc.entries()) {
    assertPositiveFinite(axis, `parametricModel.bar.semiAxesKpc[${i}]`);
  }
  for (const arm of parametricModel.arms) {
    assertPositiveFinite(arm.halfWidthKpc, `arms[${arm.id}].halfWidthKpc`);
    assertPositiveFinite(arm.refRadiusKpc, `arms[${arm.id}].refRadiusKpc`);
    const tanPitch = Math.tan(arm.pitchDeg * DEG_TO_RAD);
    if (!Number.isFinite(arm.pitchDeg) || !Number.isFinite(tanPitch) || Math.abs(tanPitch) < 1e-9) {
      throw new Error(`Invalid galaxy seed parameter "arms[${arm.id}].pitchDeg": tan(pitchRad) must be finite and non-zero`);
    }
  }
  for (const region of regions) {
    for (const hull of region.hulls ?? []) {
      for (const [i, axis] of hull.semiAxesKpc.entries()) {
        assertPositiveFinite(axis, `regions[${region.id}].hulls[${hull.id}].semiAxesKpc[${i}]`);
      }
    }
  }
}

/** Loads and validates the macro galaxy seed catalogue from `data/seed/galaxy-regions.json`. */
export function loadGalaxyRegionsSeed(
  seedPath = path.resolve(process.cwd(), 'data/seed/galaxy-regions.json'),
): GalaxyRegionsSeed {
  const seed = JSON.parse(fs.readFileSync(seedPath, 'utf8')) as GalaxyRegionsSeed;
  validateGalaxyRegionsSeed(seed);
  return seed;
}

/** Evaluates the Gaia-inspired galactic warp elevation (kpc) at galactocentric coordinates. */
export function evaluateGalacticWarpZ(gx: number, gy: number, rGc: number): number {
  if (rGc <= 9.0) return 0;
  const radialTerm = Math.min(1.0, (rGc - 9.0) / 7.5);
  return 0.28 * radialTerm * radialTerm * Math.sin(Math.atan2(gy, gx) - 0.35);
}

function evaluateOrganicModulation(x: number, y: number, z: number): number {
  const wave1 = Math.sin(x * 1.15 + y * 0.85) * Math.cos(y * 1.05 - x * 0.72);
  const wave2 = Math.sin(x * 2.4 - y * 2.1 + z * 3.0) * 0.5;
  return 1.0 + 0.16 * wave1 + 0.08 * wave2;
}

function toPreparedHull(pos: Vec3, semiAxes: Vec3, yawDeg: number, weight: number): PreparedHull {
  const yawRad = yawDeg * DEG_TO_RAD;
  return {
    cx: pos[0], cy: pos[1], cz: pos[2], cosY: Math.cos(-yawRad), sinY: Math.sin(-yawRad),
    invAx: 1 / semiAxes[0], invAy: 1 / semiAxes[1], invAz: 1 / semiAxes[2], weight,
  };
}

function hullLocalDistSq(x: number, y: number, z: number, h: PreparedHull): number {
  const dx = x - h.cx, dy = y - h.cy, dz = z - h.cz;
  const lx = (dx * h.cosY - dy * h.sinY) * h.invAx;
  const ly = (dx * h.sinY + dy * h.cosY) * h.invAy;
  const lz = dz * h.invAz;
  return lx * lx + ly * ly + lz * lz;
}

function getCubeBunit(cube: FitsCube3D): string | undefined {
  const withBunit = cube as FitsCube3D & { readonly bunit?: unknown };
  if (typeof withBunit.bunit === 'string') return withBunit.bunit;
  const card = cube.cards.BUNIT;
  return typeof card === 'string' ? card : undefined;
}

/** Normalises FITS dust extinction values into `[0, 1]` using unit-aware physical scaling. */
export function normaliseDustExtinctionSignal(value: number, bunit?: string): number {
  if (!Number.isFinite(value)) return 0;
  const unit = (bunit ?? '').trim().toLowerCase();
  if (unit === 'mag/pc' || unit === 'mag pc-1' || unit === 'mag / pc') {
    const magPerKpc = Math.max(0, value) * 1000;
    return clamp01(1 - Math.exp(-magPerKpc * 0.65));
  }
  if (unit === 'mag/kpc' || unit === 'mag kpc-1' || unit === 'mag / kpc') {
    return clamp01(1 - Math.exp(-Math.max(0, value) * 0.65));
  }
  return clamp01(1 - Math.exp(-Math.max(0, value) * 2.5));
}

function normaliseLocalBubbleSignal(value: number, bunit?: string): number {
  if (!Number.isFinite(value)) return 0;
  const unit = (bunit ?? '').trim().toLowerCase();
  if (/cm[\s*^]*-3|1\/cm3/.test(unit)) {
    return clamp01(1 - Math.exp(-Math.max(0, value) * 1.2));
  }
  return clamp01(value);
}

function axisEdgeTaper(coord: number, minKpc: number, maxKpc: number, taperFraction: number): number {
  const span = maxKpc - minKpc;
  if (span <= 0) return coord === minKpc ? 1 : 0;
  const distToEdge = Math.min(coord - minKpc, maxKpc - coord);
  if (distToEdge <= 0) return 0;
  return smoothstep(0, span * taperFraction, distToEdge);
}

/** Smoothly tapers empirical cube contributions to `0` near cube faces to prevent hard boundary steps. */
export function cubeEdgeWeight(x: number, y: number, z: number, cube: FitsCube3D): number {
  const [minX, minY, minZ] = cube.boundsMinKpc;
  const [maxX, maxY, maxZ] = cube.boundsMaxKpc;
  return (
    axisEdgeTaper(x, minX, maxX, CUBE_XY_EDGE_TAPER_FRACTION) *
    axisEdgeTaper(y, minY, maxY, CUBE_XY_EDGE_TAPER_FRACTION) *
    axisEdgeTaper(z, minZ, maxZ, CUBE_Z_EDGE_TAPER_FRACTION)
  );
}

function edenhoferDomainWeight(x: number, y: number, z: number): number {
  return (
    (1 - smoothstep(EDENHOFER_XY_TAPER_START_KPC, EDENHOFER_XY_TAPER_END_KPC, Math.abs(x))) *
    (1 - smoothstep(EDENHOFER_XY_TAPER_START_KPC, EDENHOFER_XY_TAPER_END_KPC, Math.abs(y))) *
    (1 - smoothstep(EDENHOFER_Z_TAPER_START_KPC, EDENHOFER_Z_TAPER_END_KPC, Math.abs(z)))
  );
}

/** Computes shared XY and thin-disc-capped Z Gaussian sigmas for CO cloud and H II region kernels. */
export function computeCatalogKernelSigmas(
  radiusKpc: number,
  minXyKpc: number,
  minZKpc: number,
): readonly [number, number] {
  const sigmaXy = Math.max(radiusKpc, minXyKpc);
  const sigmaZ = Math.max(minZKpc, Math.min(radiusKpc * CLOUD_SIGMA_Z_RATIO, THIN_DISC_MAX_SIGMA_Z_KPC));
  return [sigmaXy, sigmaZ];
}

/** Loads optional FITS dust/bubble cubes and VizieR empirical catalogues from `rawDir` without throwing on missing files. */
export function loadEmpiricalGalaxyInputs(rawDir: string): EmpiricalGalaxyInputs {
  if (!rawDir.trim()) {
    return {
      edenhoferDustCube: null,
      vergelyDustCube: null,
      localBubbleCube: null,
      masers: [],
      molecularClouds: [],
      hiiRegions: [],
    };
  }

  const catalogs = loadEmpiricalGalaxyCatalogs(rawDir);
  const edenhoferDustCube = loadFitsCube3D(path.join(rawDir, EDENHOFER_DUST_FITS_FILENAME), {
    fallbackBoundsKpc: EDENHOFER_FALLBACK_BOUNDS_KPC,
  });
  const vergelyDustCube = loadFitsCube3D(path.join(rawDir, VERGELY_DUST_FITS_FILENAME), {
    fallbackBoundsKpc: VERGELY_FALLBACK_BOUNDS_KPC,
  });
  const localBubbleCube = loadFitsCube3D(path.join(rawDir, ONEILL_LOCAL_BUBBLE_FITS_FILENAME), {
    fallbackBoundsKpc: ONEILL_FALLBACK_BOUNDS_KPC,
  });

  return {
    edenhoferDustCube,
    vergelyDustCube,
    localBubbleCube,
    masers: catalogs.masers,
    molecularClouds: catalogs.molecularClouds,
    hiiRegions: catalogs.hiiRegions,
  };
}

/** Precomputes constants and hull geometries for zero-allocation field evaluation. */
export function prepareGalaxyFieldEvaluator(
  seed: GalaxyRegionsSeed,
  allStructures: readonly GalacticStructureRecord[] = [],
  empirical?: EmpiricalGalaxyInputs,
  options?: PrepareGalaxyFieldEvaluatorOptions,
): PreparedGalaxyFieldEvaluator {
  validateGalaxyRegionsSeed(seed);
  const { frameMeta, parametricModel, regions } = seed;
  const { bar, arms } = parametricModel;
  const preparedArms: PreparedArm[] = arms.map((arm) => {
    const pitchRad = arm.pitchDeg * DEG_TO_RAD;
    return {
      k: Math.tan(pitchRad), sinPitch: Math.sin(pitchRad), refAngleRad: arm.refAngleDeg * DEG_TO_RAD,
      refRadiusKpc: arm.refRadiusKpc, halfWidthKpc: arm.halfWidthKpc, peakWeight: arm.peakWeight,
      startRadiusKpc: arm.startRadiusKpc, endRadiusKpc: arm.endRadiusKpc,
      angleSpanDeg: arm.angleSpanDeg, halfSpanRad: arm.angleSpanDeg * 0.5 * DEG_TO_RAD,
    };
  });

  const clouds: PreparedHull[] = [];
  const bubbles: PreparedHull[] = [];
  const regionIds = new Set<string>();
  for (const region of regions) {
    regionIds.add(region.id);
    for (const hull of region.hulls ?? []) {
      if (region.kind === 'cloud' && hull.density !== undefined) {
        clouds.push(toPreparedHull(hull.positionKpc, hull.semiAxesKpc, hull.yawDeg, hull.density));
      } else if (region.kind === 'bubble' && hull.voidStrength !== undefined) {
        bubbles.push(toPreparedHull(hull.positionKpc, hull.semiAxesKpc, hull.yawDeg, hull.voidStrength));
      }
    }
  }

  const structureClouds: PreparedGalaxyFieldEvaluator['structureClouds'][number][] = [];
  for (const s of allStructures) {
    if (
      regionIds.has(s.id) || !STRUCTURE_GAS_TYPES.has(s.type) ||
      !Number.isFinite(s.x) || !Number.isFinite(s.y) || !Number.isFinite(s.z) ||
      typeof s.radiusPc !== 'number' || !Number.isFinite(s.radiusPc) || s.radiusPc <= 0
    ) continue;
    const radiusKpc = s.radiusPc / 1000;
    // Skip sub-voxel CLIC/local clouds (< 15 pc); deferred to Track 06 (FS-016) analytical hulls rather than aliased onto 31-143 pc voxel grids.
    if (radiusKpc < 0.015) continue;
    structureClouds.push({
      cx: s.x / 1000, cy: s.y / 1000, cz: s.z / 1000,
      invRadiusSq: 1 / (radiusKpc * radiusKpc), peak: STRUCTURE_GAS_PEAK,
    });
  }

  const masers = empirical?.masers ?? [];
  const molecularClouds = empirical?.molecularClouds ?? [];
  const hiiRegions = empirical?.hiiRegions ?? [];

  return {
    gcX: frameMeta.galacticCenterKpc[0], gcY: frameMeta.galacticCenterKpc[1], gcZ: frameMeta.galacticCenterKpc[2],
    discOuterCutoffKpc: frameMeta.discOuterCutoffKpc,
    discScaleLengthKpc: parametricModel.discScaleLengthKpc, discScaleHeightKpc: parametricModel.discScaleHeightKpc,
    bar: { ...toPreparedHull(bar.centerKpc, bar.semiAxesKpc, bar.angleDeg, bar.peakWeight), invCoreRadius: 1 / bar.coreRadiusKpc },
    arms: preparedArms, clouds, bubbles, structureClouds,
    edenhoferDustCube: empirical?.edenhoferDustCube ?? null,
    vergelyDustCube: empirical?.vergelyDustCube ?? null,
    localBubbleCube: empirical?.localBubbleCube ?? null,
    masers,
    molecularClouds,
    hiiRegions,
    applyCatalogsPerPoint: options?.applyCatalogsPerPoint ?? true,
  };
}

function evaluateCompactGaussianKernel(qSq: number): number {
  if (qSq >= GAUSSIAN_CUTOFF_QSQ) return 0;
  const rawGauss = Math.exp(-0.5 * qSq);
  return Math.max(0, (rawGauss - GAUSSIAN_CUTOFF_FLOOR) / (1 - GAUSSIAN_CUTOFF_FLOOR));
}

function splatGaussianPeakToGrid(
  grid: Float32Array,
  spec: GalaxyGridSpec,
  stepX: number,
  stepY: number,
  stepZ: number,
  cx: number,
  cy: number,
  cz: number,
  sigmaXy: number,
  sigmaZ: number,
  peak: number,
): void {
  if (peak < MIN_CATALOG_SPLAT_VALUE || sigmaXy <= 0 || sigmaZ <= 0) return;

  const { nx, ny, nz, boundsMin, boundsMax } = spec;
  const rx = GAUSSIAN_CUTOFF_SIGMA * sigmaXy;
  const rz = GAUSSIAN_CUTOFF_SIGMA * sigmaZ;
  if (Math.hypot(cx, cy, cz) + Math.max(rx, rz) <= REGIME_BLEND_INNER_KPC) return;

  const ixMin = nx > 1 ? Math.max(0, Math.floor((cx - rx - boundsMin[0]) / stepX)) : 0;
  const ixMax = nx > 1 ? Math.min(nx - 1, Math.ceil((cx + rx - boundsMin[0]) / stepX)) : 0;
  if (ixMin > ixMax) return;

  const iyMin = ny > 1 ? Math.max(0, Math.floor((cy - rx - boundsMin[1]) / stepY)) : 0;
  const iyMax = ny > 1 ? Math.min(ny - 1, Math.ceil((cy + rx - boundsMin[1]) / stepY)) : 0;
  if (iyMin > iyMax) return;

  const izMin = nz > 1 ? Math.max(0, Math.floor((cz - rz - boundsMin[2]) / stepZ)) : 0;
  const izMax = nz > 1 ? Math.min(nz - 1, Math.ceil((cz + rz - boundsMin[2]) / stepZ)) : 0;
  if (izMin > izMax) return;

  const invSigmaXy = 1 / sigmaXy;
  const invSigmaZ = 1 / sigmaZ;
  const singleX = boundsMin[0] + 0.5 * (boundsMax[0] - boundsMin[0]);
  const singleY = boundsMin[1] + 0.5 * (boundsMax[1] - boundsMin[1]);
  const singleZ = boundsMin[2] + 0.5 * (boundsMax[2] - boundsMin[2]);

  for (let iz = izMin; iz <= izMax; iz++) {
    const z = nz > 1 ? boundsMin[2] + iz * stepZ : singleZ;
    const dzNorm = (z - cz) * invSigmaZ;
    const dzSq = dzNorm * dzNorm;
    if (dzSq >= GAUSSIAN_CUTOFF_QSQ) continue;

    const zOffset = iz * ny * nx;
    for (let iy = iyMin; iy <= iyMax; iy++) {
      const y = ny > 1 ? boundsMin[1] + iy * stepY : singleY;
      const dyNorm = (y - cy) * invSigmaXy;
      const dyzSq = dzSq + dyNorm * dyNorm;
      if (dyzSq >= GAUSSIAN_CUTOFF_QSQ) continue;

      const rowOffset = zOffset + iy * nx;
      for (let ix = ixMin; ix <= ixMax; ix++) {
        const x = nx > 1 ? boundsMin[0] + ix * stepX : singleX;
        const farBlend = smoothstep(REGIME_BLEND_INNER_KPC, REGIME_BLEND_OUTER_KPC, Math.hypot(x, y, z));
        if (farBlend <= 0) continue;

        const dxNorm = (x - cx) * invSigmaXy;
        const qSq = dyzSq + dxNorm * dxNorm;
        if (qSq >= GAUSSIAN_CUTOFF_QSQ) continue;

        const value = peak * farBlend * evaluateCompactGaussianKernel(qSq);
        if (value < MIN_CATALOG_SPLAT_VALUE) continue;
        const idx = rowOffset + ix;
        if (value > (grid[idx] ?? 0)) {
          grid[idx] = value;
        }
      }
    }
  }
}

interface RadiusCatalogPoint {
  readonly xKpc: number;
  readonly yKpc: number;
  readonly zKpc: number;
  readonly radiusKpc: number;
  readonly weight: number;
}

function splatRadiusCatalogToGrid(
  grid: Float32Array,
  spec: GalaxyGridSpec,
  stepX: number,
  stepY: number,
  stepZ: number,
  voxelWidthXy: number,
  records: readonly RadiusCatalogPoint[],
  peakScale: number,
): void {
  for (const record of records) {
    const [sigmaXy, sigmaZ] = computeCatalogKernelSigmas(record.radiusKpc, voxelWidthXy, stepZ);
    splatGaussianPeakToGrid(
      grid,
      spec,
      stepX,
      stepY,
      stepZ,
      record.xKpc,
      record.yKpc,
      record.zKpc,
      sigmaXy,
      sigmaZ,
      peakScale * clamp01(record.weight),
    );
  }
}

function evaluateRadiusCatalogGas(
  x: number,
  y: number,
  z: number,
  records: readonly RadiusCatalogPoint[],
  peakScale: number,
  farBlend: number,
  currentGas: number,
): number {
  let maxGas = currentGas;
  for (const record of records) {
    const [sigmaXy, sigmaZ] = computeCatalogKernelSigmas(
      record.radiusKpc,
      MIN_CATALOG_RADIUS_KPC,
      MIN_CATALOG_RADIUS_KPC,
    );
    const dx = (x - record.xKpc) / sigmaXy;
    const dy = (y - record.yKpc) / sigmaXy;
    const dz = (z - record.zKpc) / sigmaZ;
    const qSq = dx * dx + dy * dy + dz * dz;
    if (qSq < GAUSSIAN_CUTOFF_QSQ) {
      const candidate =
        peakScale * clamp01(record.weight) * farBlend * evaluateCompactGaussianKernel(qSq);
      if (candidate >= MIN_CATALOG_SPLAT_VALUE && candidate > maxGas) {
        maxGas = candidate;
      }
    }
  }
  return maxGas;
}

function evaluateMaserArmBoost(
  x: number,
  y: number,
  z: number,
  masers: readonly EmpiricalMaserRecord[],
  farBlend: number,
): number {
  let maserBoost = 0;
  for (const m of masers) {
    const dxM = (x - m.xKpc) / MASER_SIGMA_XY_KPC;
    const dyM = (y - m.yKpc) / MASER_SIGMA_XY_KPC;
    const dzM = (z - m.zKpc) / MASER_SIGMA_Z_KPC;
    const qSq = dxM * dxM + dyM * dyM + dzM * dzM;
    if (qSq < GAUSSIAN_CUTOFF_QSQ) {
      const candidate =
        MASER_PEAK_WEIGHT * clamp01(m.weight) * farBlend * evaluateCompactGaussianKernel(qSq);
      if (candidate >= MIN_CATALOG_SPLAT_VALUE && candidate > maserBoost) {
        maserBoost = candidate;
      }
    }
  }
  return maserBoost;
}

/**
 * Pre-splats empirical Reid VLBI masers, Miville-Deschênes CO clouds, and WISE H II regions
 * into voxel-aligned grids in `O(N * kernel)` time, avoiding per-voxel catalogue loops.
 */
export function splatEmpiricalCatalogsToGrid(
  spec: GalaxyGridSpec,
  empirical?: EmpiricalGalaxyInputs,
): EmpiricalCatalogGrids {
  const { nx, ny, nz, boundsMin, boundsMax } = spec;
  const voxelCount = nx * ny * nz;
  const maserArmGrid = new Float32Array(voxelCount);
  const catalogGasGrid = new Float32Array(voxelCount);
  if (!empirical) {
    return { maserArmGrid, catalogGasGrid };
  }

  const spanX = boundsMax[0] - boundsMin[0];
  const spanY = boundsMax[1] - boundsMin[1];
  const spanZ = boundsMax[2] - boundsMin[2];
  const stepX = nx > 1 ? spanX / (nx - 1) : spanX;
  const stepY = ny > 1 ? spanY / (ny - 1) : spanY;
  const stepZ = nz > 1 ? spanZ / (nz - 1) : spanZ;
  const voxelWidthXy = Math.max(stepX, stepY);

  const maserSigmaXy = Math.max(MASER_SIGMA_XY_KPC, 0.55 * voxelWidthXy);
  const maserSigmaZ = Math.max(MASER_SIGMA_Z_KPC, 0.55 * stepZ);
  for (const m of empirical.masers ?? []) {
    splatGaussianPeakToGrid(
      maserArmGrid,
      spec,
      stepX,
      stepY,
      stepZ,
      m.xKpc,
      m.yKpc,
      m.zKpc,
      maserSigmaXy,
      maserSigmaZ,
      MASER_PEAK_WEIGHT * clamp01(m.weight),
    );
  }

  splatRadiusCatalogToGrid(
    catalogGasGrid,
    spec,
    stepX,
    stepY,
    stepZ,
    voxelWidthXy,
    empirical.molecularClouds ?? [],
    CO_CLOUD_PEAK_WEIGHT,
  );
  splatRadiusCatalogToGrid(
    catalogGasGrid,
    spec,
    stepX,
    stepY,
    stepZ,
    voxelWidthXy,
    empirical.hiiRegions ?? [],
    HII_REGION_PEAK_WEIGHT,
  );

  return { maserArmGrid, catalogGasGrid };
}

/** Evaluates unattenuated Milky Way channels at heliocentric Galactic J2000 (x, y, z) kpc (GV-001/005/009). */
export function evaluateGalaxyFieldPoint(
  x: number, y: number, z: number, ev: PreparedGalaxyFieldEvaluator, out?: GalaxyFieldSample,
): GalaxyFieldSample {
  const gx = x - ev.gcX, gy = y - ev.gcY, rGc = Math.hypot(gx, gy);
  const gz = z - ev.gcZ - evaluateGalacticWarpZ(gx, gy, rGc);
  const scaleHeight = ev.discScaleHeightKpc * (1.0 + 0.45 * smoothstep(8.0, 16.0, rGc));
  const zFalloff = Math.exp(-0.5 * (gz / scaleHeight) ** 2);
  const radialDisc = Math.exp(-rGc / ev.discScaleLengthKpc) *
    (1.0 - smoothstep(ev.discOuterCutoffKpc - 2.5, ev.discOuterCutoffKpc + 1.5, rGc));
  const baseDisc = 0.28 * radialDisc * zFalloff;

  let armDensity = 0;
  if (rGc > 1.2) {
    const theta = Math.atan2(gy, gx);
    for (const arm of ev.arms) {
      const thetaTarget = arm.refAngleRad + Math.log(Math.max(0.25, rGc) / arm.refRadiusKpc) / arm.k;
      const perpDist = Math.abs(wrapSignedPi(theta - thetaTarget)) * rGc * arm.sinPitch;
      const radialGate = smoothstep(arm.startRadiusKpc - 0.7, arm.startRadiusKpc + 0.9, rGc) *
        (1.0 - smoothstep(arm.endRadiusKpc - 1.5, arm.endRadiusKpc + 0.9, rGc));
      const spanGate = arm.angleSpanDeg < 350
        ? 1.0 - smoothstep(arm.halfSpanRad * 0.65, arm.halfSpanRad, Math.abs(wrapSignedPi(theta - arm.refAngleRad)))
        : 1.0;
      const candidate = arm.peakWeight * Math.exp(-0.5 * (perpDist / arm.halfWidthKpc) ** 2) * radialGate * spanGate;
      if (candidate > armDensity) armDensity = candidate;
    }
    armDensity *= evaluateOrganicModulation(x, y, gz) * zFalloff * (0.45 + 0.55 * (1.0 - smoothstep(10.0, 16.5, rGc)));
  }

  const bx0 = x - ev.bar.cx, by0 = y - ev.bar.cy, bz0 = z - ev.bar.cz;
  const ux = (bx0 * ev.bar.cosY - by0 * ev.bar.sinY) * ev.bar.invAx;
  const uy = (bx0 * ev.bar.sinY + by0 * ev.bar.cosY) * ev.bar.invAy;
  const uz = bz0 * ev.bar.invAz;
  const boxyNorm = Math.pow(ux ** 4 + uy ** 4, 0.25) + uz * uz * 0.85;
  const coreNorm = Math.hypot(bx0, by0, bz0 * 1.4) * ev.bar.invCoreRadius;
  const barDensity = Math.min(1.6, ev.bar.weight * (0.72 * Math.exp(-1.8 * boxyNorm ** 2) + 0.65 * Math.exp(-0.5 * coreNorm ** 2)));

  let gasDensity = armDensity * 0.42 * evaluateOrganicModulation(1.4 * x, 1.4 * y, gz);
  for (const c of ev.clouds) {
    const qSq = hullLocalDistSq(x, y, z, c);
    if (qSq < 6.0) gasDensity = Math.max(gasDensity, c.weight * Math.exp(-1.15 * qSq));
  }
  for (const sc of ev.structureClouds) {
    const qSq = ((x - sc.cx) ** 2 + (y - sc.cy) ** 2 + (z - sc.cz) ** 2) * sc.invRadiusSq;
    if (qSq < 6.0) gasDensity = Math.max(gasDensity, sc.peak * Math.exp(-1.15 * qSq));
  }

  let bubbleVoid = 0;
  for (const b of ev.bubbles) {
    const qSq = hullLocalDistSq(x, y, z, b);
    if (qSq < 2.25) bubbleVoid = Math.max(bubbleVoid, (1.0 - smoothstep(0.68, 1.02, Math.sqrt(qSq))) * b.weight);
  }

  let armDisc = Math.max(0, baseDisc + armDensity * 0.92);
  const clampedBar = Math.max(0, barDensity);
  let clampedGas = Math.max(0, gasDensity);
  let clampedVoid = clamp01(bubbleVoid);

  const rHelio = Math.hypot(x, y, z);
  const farBlend = smoothstep(REGIME_BLEND_INNER_KPC, REGIME_BLEND_OUTER_KPC, rHelio);
  const localWeight = 1 - farBlend;

  if (localWeight > 0) {
    let eSignal = 0;
    let eWeight = 0;
    if (ev.edenhoferDustCube) {
      const eRaw = sampleFitsCube3D(ev.edenhoferDustCube, x, y, z);
      if (eRaw !== null && Number.isFinite(eRaw)) {
        eWeight = Math.min(cubeEdgeWeight(x, y, z, ev.edenhoferDustCube), edenhoferDomainWeight(x, y, z));
        if (eWeight > 0) {
          eSignal = normaliseDustExtinctionSignal(eRaw, getCubeBunit(ev.edenhoferDustCube));
        }
      }
    }

    let vSignal = 0;
    let vWeight = 0;
    if (ev.vergelyDustCube) {
      const vRaw = sampleFitsCube3D(ev.vergelyDustCube, x, y, z);
      if (vRaw !== null && Number.isFinite(vRaw)) {
        vWeight = cubeEdgeWeight(x, y, z, ev.vergelyDustCube);
        if (vWeight > 0) {
          vSignal = normaliseDustExtinctionSignal(vRaw, getCubeBunit(ev.vergelyDustCube));
        }
      }
    }

    const dustEdgeWeight = Math.max(eWeight, vWeight);
    if (dustEdgeWeight > 0) {
      const dustSignal =
        eWeight > 0 && vWeight > 0
          ? eSignal * eWeight + vSignal * (1 - eWeight)
          : eWeight > 0
            ? eSignal
            : vSignal;
      const w = 0.65 * localWeight * dustEdgeWeight;
      const empiricalVoid =
        clamp01(1 - dustSignal * 2.2) * (1 - smoothstep(0.18, 0.45, Math.abs(z)));
      clampedGas = clampedGas * (1 - w) + dustSignal * 1.15 * w;
      clampedVoid = Math.max(clampedVoid, empiricalVoid * 0.72 * localWeight * dustEdgeWeight);
    }

    if (ev.localBubbleCube) {
      const lb = sampleFitsCube3D(ev.localBubbleCube, x, y, z);
      if (lb !== null && Number.isFinite(lb)) {
        const shellSignal = normaliseLocalBubbleSignal(lb, getCubeBunit(ev.localBubbleCube));
        if (shellSignal > 0.2) {
          clampedGas = Math.max(clampedGas, shellSignal * 0.9 * localWeight);
        } else if (shellSignal < 0.05 && rHelio < 0.32) {
          clampedVoid = Math.max(clampedVoid, 0.92 * localWeight);
        }
      }
    }
  }

  if (ev.applyCatalogsPerPoint && farBlend > 0) {
    armDisc += evaluateMaserArmBoost(x, y, z, ev.masers, farBlend);

    const coGas = evaluateRadiusCatalogGas(
      x,
      y,
      z,
      ev.molecularClouds,
      CO_CLOUD_PEAK_WEIGHT,
      farBlend,
      0,
    );
    const catalogGas = evaluateRadiusCatalogGas(
      x,
      y,
      z,
      ev.hiiRegions,
      HII_REGION_PEAK_WEIGHT,
      farBlend,
      coGas,
    );
    clampedGas = Math.max(clampedGas, catalogGas);
  }

  clampedVoid = clamp01(clampedVoid);
  if (!out) return { armDisc, barDensity: clampedBar, gasDensity: clampedGas, bubbleVoid: clampedVoid };
  out.armDisc = armDisc; out.barDensity = clampedBar; out.gasDensity = clampedGas; out.bubbleVoid = clampedVoid;
  return out;
}

/** Generates and encodes a 3D RGBA8 GALX binary field buffer for the supplied grid spec. */
export function generateGalaxyField(
  seed: GalaxyRegionsSeed,
  spec: GalaxyGridSpec,
  allStructures: readonly GalacticStructureRecord[] = [],
  empirical?: EmpiricalGalaxyInputs,
): ArrayBuffer {
  const { nx, ny, nz, boundsMin, boundsMax } = spec;
  const evaluator = prepareGalaxyFieldEvaluator(seed, allStructures, empirical, {
    applyCatalogsPerPoint: false,
  });
  const { maserArmGrid, catalogGasGrid } = splatEmpiricalCatalogsToGrid(spec, empirical);
  const voxelCount = nx * ny * nz;
  const raw = new Float32Array(voxelCount * GALAXY_FIELD_CHANNELS);
  const sample: GalaxyFieldSample = { armDisc: 0, barDensity: 0, gasDensity: 0, bubbleVoid: 0 };
  let max0 = MIN_CHANNEL_SCALE, max1 = MIN_CHANNEL_SCALE, max2 = MIN_CHANNEL_SCALE, max3 = MIN_CHANNEL_SCALE;
  const [spanX, spanY, spanZ] = [boundsMax[0] - boundsMin[0], boundsMax[1] - boundsMin[1], boundsMax[2] - boundsMin[2]];

  for (let iz = 0, voxelIdx = 0, offset = 0; iz < nz; iz++) {
    const z = nz > 1 ? boundsMin[2] + (iz / (nz - 1)) * spanZ : boundsMin[2] + 0.5 * spanZ;
    for (let iy = 0; iy < ny; iy++) {
      const y = ny > 1 ? boundsMin[1] + (iy / (ny - 1)) * spanY : boundsMin[1] + 0.5 * spanY;
      for (let ix = 0; ix < nx; ix++, voxelIdx++, offset += GALAXY_FIELD_CHANNELS) {
        const x = nx > 1 ? boundsMin[0] + (ix / (nx - 1)) * spanX : boundsMin[0] + 0.5 * spanX;
        evaluateGalaxyFieldPoint(x, y, z, evaluator, sample);
        const armDisc = sample.armDisc + (maserArmGrid[voxelIdx] ?? 0);
        const gasDensity = Math.max(sample.gasDensity, catalogGasGrid[voxelIdx] ?? 0);
        raw[offset] = armDisc; raw[offset + 1] = sample.barDensity;
        raw[offset + 2] = gasDensity; raw[offset + 3] = sample.bubbleVoid;
        if (armDisc > max0) max0 = armDisc;
        if (sample.barDensity > max1) max1 = sample.barDensity;
        if (gasDensity > max2) max2 = gasDensity;
        if (sample.bubbleVoid > max3) max3 = sample.bubbleVoid;
      }
    }
  }

  const scales: readonly [number, number, number, number] = [Math.fround(max0), Math.fround(max1), Math.fround(max2), Math.fround(max3)];
  const quantised = new Uint8Array(voxelCount * GALAXY_FIELD_CHANNELS);
  for (let i = 0; i < raw.length; i += GALAXY_FIELD_CHANNELS) {
    quantised[i] = Math.round(clamp01((raw[i] ?? 0) / scales[0]) * 255);
    quantised[i + 1] = Math.round(clamp01((raw[i + 1] ?? 0) / scales[1]) * 255);
    quantised[i + 2] = Math.round(clamp01((raw[i + 2] ?? 0) / scales[2]) * 255);
    quantised[i + 3] = Math.round(clamp01((raw[i + 3] ?? 0) / scales[3]) * 255);
  }

  return encodeGalaxyField({
    header: {
      magic: GALAXY_FIELD_MAGIC, version: GALAXY_FIELD_VERSION, channels: GALAXY_FIELD_CHANNELS,
      nx, ny, nz, flags: 0, boundsMin: [...boundsMin], boundsMax: [...boundsMax], channelScales: scales,
    },
    data: quantised,
  });
}

/** Strips offline parametric/density fields from the seed and precalculates radial distances. */
export function buildGalaxyRegionsCatalog(seed: GalaxyRegionsSeed): GalaxyRegionsCatalog {
  const [gcX, gcY, gcZ] = seed.frameMeta.galacticCenterKpc;
  const regions: GalaxyRegionRecord[] = seed.regions.map((r) => {
    const [px, py, pz] = r.positionKpc;
    const hulls: readonly GalaxyRegionHull[] | undefined = r.hulls?.map((h) => ({
      id: h.id, positionKpc: h.positionKpc, semiAxesKpc: h.semiAxesKpc, yawDeg: h.yawDeg, renderHull: h.renderHull,
    }));
    return {
      id: r.id, slug: r.slug, name: r.name, kind: r.kind, positionKpc: r.positionKpc,
      galactocentricRadiusKpc: round4(Math.hypot(px - gcX, py - gcY, pz - gcZ)),
      heliocentricDistanceKpc: round4(Math.hypot(px, py, pz)),
      ...(hulls ? { hulls } : {}), confidence: r.confidence, regime: r.regime,
      provenance: r.provenance, summary: r.summary, ...(r.diveTargetRoute ? { diveTargetRoute: r.diveTargetRoute } : {}),
    };
  });
  return { v: 1, frameMeta: seed.frameMeta, presets: seed.presets, regions };
}

/** Emits `disc-density.bin`, `local-cavity-density.bin`, and `regions.json` into `galaxyDir`. */
export function writeGalaxyFieldArtifacts(
  galaxyDir: string, options?: WriteGalaxyFieldArtifactsOptions,
): { readonly discBytes: number; readonly localCavityBytes: number; readonly regionCount: number } {
  const resolvedDir = path.resolve(galaxyDir);
  fs.mkdirSync(resolvedDir, { recursive: true });
  const seed = options?.seed ?? loadGalaxyRegionsSeed(options?.seedPath);
  const allStructures = options?.allStructures ?? [];
  const profile = options?.gridProfile ?? 'production';
  const discSpec = profile === 'fixture' ? GALAXY_FIXTURE_DISC_GRID_SPEC : GALAXY_DISC_GRID_SPEC;
  const localSpec = profile === 'fixture' ? GALAXY_FIXTURE_LOCAL_CAVITY_GRID_SPEC : GALAXY_LOCAL_CAVITY_GRID_SPEC;

  let empiricalInputs: EmpiricalGalaxyInputs | undefined;
  if (options?.empiricalInputs !== undefined) {
    empiricalInputs = options.empiricalInputs;
  } else if (profile !== 'fixture' && options?.rawDir !== '') {
    const rawDir = options?.rawDir ?? path.resolve(process.cwd(), 'data/raw');
    empiricalInputs = loadEmpiricalGalaxyInputs(rawDir);
  }

  const discBuffer = generateGalaxyField(seed, discSpec, allStructures, empiricalInputs);
  const localBuffer = generateGalaxyField(seed, localSpec, allStructures, empiricalInputs);
  const regionsCatalog = buildGalaxyRegionsCatalog(seed);

  fs.writeFileSync(path.join(resolvedDir, 'disc-density.bin'), Buffer.from(discBuffer));
  fs.writeFileSync(path.join(resolvedDir, 'local-cavity-density.bin'), Buffer.from(localBuffer));
  fs.writeFileSync(path.join(resolvedDir, 'regions.json'), JSON.stringify(regionsCatalog), 'utf8');

  return { discBytes: discBuffer.byteLength, localCavityBytes: localBuffer.byteLength, regionCount: regionsCatalog.regions.length };
}
