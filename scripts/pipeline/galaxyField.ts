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

type Vec3 = readonly [number, number, number];
export type GalaxyGridProfile = 'production' | 'fixture';

const DEG_TO_RAD = Math.PI / 180;
const MIN_CHANNEL_SCALE = 1e-4;
const STRUCTURE_GAS_PEAK = 0.28;
const STRUCTURE_GAS_TYPES: ReadonlySet<GalacticStructureRecord['type']> = new Set([
  'EmissionNebula', 'DarkNebula', 'InterstellarMedium', 'PlanetaryNebula',
]);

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
export interface PreparedGalaxyFieldEvaluator {
  readonly gcX: number; readonly gcY: number; readonly gcZ: number; readonly discOuterCutoffKpc: number;
  readonly discScaleLengthKpc: number; readonly discScaleHeightKpc: number;
  readonly bar: PreparedHull & { readonly invCoreRadius: number }; readonly arms: readonly PreparedArm[];
  readonly clouds: readonly PreparedHull[]; readonly bubbles: readonly PreparedHull[];
  readonly structureClouds: readonly { cx: number; cy: number; cz: number; invRadiusSq: number; peak: number }[];
}
export interface WriteGalaxyFieldArtifactsOptions {
  readonly seed?: GalaxyRegionsSeed; readonly seedPath?: string;
  readonly allStructures?: readonly GalacticStructureRecord[]; readonly gridProfile?: GalaxyGridProfile;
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

/** Precomputes constants and hull geometries for zero-allocation field evaluation. */
export function prepareGalaxyFieldEvaluator(
  seed: GalaxyRegionsSeed, allStructures: readonly GalacticStructureRecord[] = [],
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

  return {
    gcX: frameMeta.galacticCenterKpc[0], gcY: frameMeta.galacticCenterKpc[1], gcZ: frameMeta.galacticCenterKpc[2],
    discOuterCutoffKpc: frameMeta.discOuterCutoffKpc,
    discScaleLengthKpc: parametricModel.discScaleLengthKpc, discScaleHeightKpc: parametricModel.discScaleHeightKpc,
    bar: { ...toPreparedHull(bar.centerKpc, bar.semiAxesKpc, bar.angleDeg, bar.peakWeight), invCoreRadius: 1 / bar.coreRadiusKpc },
    arms: preparedArms, clouds, bubbles, structureClouds,
  };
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

  const armDisc = Math.max(0, baseDisc + armDensity * 0.92);
  const clampedBar = Math.max(0, barDensity);
  const clampedGas = Math.max(0, gasDensity);
  const clampedVoid = clamp01(bubbleVoid);
  if (!out) return { armDisc, barDensity: clampedBar, gasDensity: clampedGas, bubbleVoid: clampedVoid };
  out.armDisc = armDisc; out.barDensity = clampedBar; out.gasDensity = clampedGas; out.bubbleVoid = clampedVoid;
  return out;
}

/** Generates and encodes a 3D RGBA8 GALX binary field buffer for the supplied grid spec. */
export function generateGalaxyField(
  seed: GalaxyRegionsSeed, spec: GalaxyGridSpec, allStructures: readonly GalacticStructureRecord[] = [],
): ArrayBuffer {
  const { nx, ny, nz, boundsMin, boundsMax } = spec;
  const evaluator = prepareGalaxyFieldEvaluator(seed, allStructures);
  const voxelCount = nx * ny * nz;
  const raw = new Float32Array(voxelCount * GALAXY_FIELD_CHANNELS);
  const sample: GalaxyFieldSample = { armDisc: 0, barDensity: 0, gasDensity: 0, bubbleVoid: 0 };
  let max0 = MIN_CHANNEL_SCALE, max1 = MIN_CHANNEL_SCALE, max2 = MIN_CHANNEL_SCALE, max3 = MIN_CHANNEL_SCALE;
  const [spanX, spanY, spanZ] = [boundsMax[0] - boundsMin[0], boundsMax[1] - boundsMin[1], boundsMax[2] - boundsMin[2]];

  for (let iz = 0, offset = 0; iz < nz; iz++) {
    const z = nz > 1 ? boundsMin[2] + (iz / (nz - 1)) * spanZ : boundsMin[2] + 0.5 * spanZ;
    for (let iy = 0; iy < ny; iy++) {
      const y = ny > 1 ? boundsMin[1] + (iy / (ny - 1)) * spanY : boundsMin[1] + 0.5 * spanY;
      for (let ix = 0; ix < nx; ix++, offset += GALAXY_FIELD_CHANNELS) {
        const x = nx > 1 ? boundsMin[0] + (ix / (nx - 1)) * spanX : boundsMin[0] + 0.5 * spanX;
        evaluateGalaxyFieldPoint(x, y, z, evaluator, sample);
        raw[offset] = sample.armDisc; raw[offset + 1] = sample.barDensity;
        raw[offset + 2] = sample.gasDensity; raw[offset + 3] = sample.bubbleVoid;
        if (sample.armDisc > max0) max0 = sample.armDisc;
        if (sample.barDensity > max1) max1 = sample.barDensity;
        if (sample.gasDensity > max2) max2 = sample.gasDensity;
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

  const discBuffer = generateGalaxyField(seed, discSpec, allStructures);
  const localBuffer = generateGalaxyField(seed, localSpec, allStructures);
  const regionsCatalog = buildGalaxyRegionsCatalog(seed);

  fs.writeFileSync(path.join(resolvedDir, 'disc-density.bin'), Buffer.from(discBuffer));
  fs.writeFileSync(path.join(resolvedDir, 'local-cavity-density.bin'), Buffer.from(localBuffer));
  fs.writeFileSync(path.join(resolvedDir, 'regions.json'), JSON.stringify(regionsCatalog), 'utf8');

  return { discBytes: discBuffer.byteLength, localCavityBytes: localBuffer.byteLength, regionCount: regionsCatalog.regions.length };
}
