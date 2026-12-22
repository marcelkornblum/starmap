import type {
  CircumstellarDiskRecord,
  ExoplanetRecord,
  KeplerianOrbit,
  SatelliteRecord,
} from '../../src/types/astro';
import type {
  GalacticStructureRecord,
  SolarSystemBodyRecord,
} from '../../src/types/astroStructures';
import {
  CONFIDENCE_TO_CODE,
  DISK_KIND_TO_CODE,
  DISCOVERY_METHOD_TO_CODE,
  PLANET_COMP_TO_CODE,
  SOLAR_CLASS_TO_CODE,
  STRUCTURE_TYPE_TO_CODE,
} from '../../src/utils/compactDataConstants';
import type {
  CompactCircumstellarDisk,
  CompactExoplanet,
  CompactGalacticStructure,
  CompactSatelliteRecord,
  CompactSolarSystemBody,
  OrbitTuple,
} from '../../src/utils/compactDataTypes';
import {
  classifyPlanetPhysical,
  computePlanetSurfaceGravityG,
  isPlanetHabitableCandidate,
  isPlanetTidallyLocked,
} from '../../src/utils/planetaryPhysics';
import { computePlanetHazardMask } from '../../src/utils/astroHazards';
import {
  precalculateSolarSystemBodyFlags,
  resolveDefaultStructureDescription,
  resolvePlanetReticleType,
  resolveStructureReticleType,
} from '../../src/utils/astroPrecalculation';

export function encodeOrbitTuple(orbit: KeplerianOrbit): OrbitTuple;
export function encodeOrbitTuple(orbit?: KeplerianOrbit): OrbitTuple | undefined;
export function encodeOrbitTuple(orbit?: KeplerianOrbit): OrbitTuple | undefined {
  if (!orbit) return undefined;
  return [
    orbit.semiMajorAxis,
    orbit.eccentricity,
    orbit.inclination,
    orbit.ascendingNode,
    orbit.argumentOfPeriapsis,
    orbit.meanAnomaly,
    orbit.periodDays,
  ];
}

export function encodeSatellite(sat: SatelliteRecord): CompactSatelliteRecord {
  if (!sat.orbit) {
    throw new Error(`Satellite "${sat.id}" is missing required Keplerian orbit elements.`);
  }
  const compact: CompactSatelliteRecord = {
    i: sat.id,
    n: sat.name,
    p: sat.parentId,
    o: encodeOrbitTuple(sat.orbit),
  };
  if (sat.radiusKm !== undefined) compact.r = sat.radiusKm;
  if (sat.radiusEarth !== undefined) compact.re = sat.radiusEarth;
  if (sat.massEarth !== undefined) compact.me = sat.massEarth;
  if (sat.composition !== undefined) compact.c = sat.composition;
  if (sat.reticleType !== undefined) compact.rt = sat.reticleType;
  if (sat.description !== undefined) compact.d = sat.description;
  return compact;
}

export function encodeCircumstellarDisk(disk: CircumstellarDiskRecord): CompactCircumstellarDisk {
  const compact: CompactCircumstellarDisk = {
    i: disk.id,
    n: disk.name,
    k: DISK_KIND_TO_CODE[disk.kind] ?? 3,
    a: [disk.innerRadiusAu, disk.outerRadiusAu, disk.semiMajorAxisAu],
    c: disk.composition,
  };
  if (disk.tempK !== undefined) compact.T = disk.tempK;
  if (disk.confidence && disk.confidence !== 'confirmed') {
    const code = CONFIDENCE_TO_CODE[disk.confidence];
    if (code !== 1) compact.C = code as 2 | 3 | 4;
  }
  if (disk.reticleType) compact.rt = disk.reticleType;
  return compact;
}

export function encodeExoplanet(planet: ExoplanetRecord): CompactExoplanet {
  const comp = planet.composition ?? classifyPlanetPhysical(planet);
  const compCode = PLANET_COMP_TO_CODE[comp];
  const compact: CompactExoplanet = {
    i: planet.id,
    n: planet.name,
    l: planet.letter,
    c: compCode,
  };
  if (planet.discoveryYear !== undefined) compact.y = planet.discoveryYear;
  if (planet.discoveryMethod) {
    compact.d = DISCOVERY_METHOD_TO_CODE[planet.discoveryMethod] ?? planet.discoveryMethod;
  }
  if (planet.massMearth !== undefined) {
    compact.e = planet.massMearth;
  } else if (planet.massMjup !== undefined) {
    compact.j = planet.massMjup;
  }
  if (planet.radiusRearth !== undefined) {
    compact.r = planet.radiusRearth;
  } else if (planet.radiusRjup !== undefined) {
    compact.R = planet.radiusRjup;
  }
  if (planet.equilibriumTempK !== undefined) compact.T = planet.equilibriumTempK;
  if (planet.esi !== undefined && Number.isFinite(planet.esi)) {
    compact.s = Math.round(planet.esi * 1000) / 1000;
  }
  const rawSurfaceGravityG = planet.surfaceGravityG ?? computePlanetSurfaceGravityG(planet);
  const surfaceGravityG =
    rawSurfaceGravityG !== undefined && Number.isFinite(rawSurfaceGravityG)
      ? rawSurfaceGravityG
      : undefined;
  if (surfaceGravityG !== undefined) compact.g = surfaceGravityG;

  const isTidallyLocked =
    planet.isTidallyLocked ??
    isPlanetTidallyLocked({
      periodDays: planet.orbit?.periodDays,
      semiMajorAxisAu: planet.orbit?.semiMajorAxis,
    });
  if (isTidallyLocked) compact.tl = 1;

  const hazardMask =
    planet.hazardMask ??
    computePlanetHazardMask({
      equilibriumTempK: planet.equilibriumTempK,
      surfaceGravityG,
      periodDays: planet.orbit?.periodDays,
      semiMajorAxisAu: planet.orbit?.semiMajorAxis,
      eccentricity: planet.orbit?.eccentricity,
    });
  if (hazardMask > 0) compact.H = hazardMask;

  const isHz =
    planet.isHabitableCandidate ??
    isPlanetHabitableCandidate({
      equilibriumTempK: planet.equilibriumTempK,
      esi: planet.esi,
      semiMajorAxis: planet.orbit?.semiMajorAxis,
    });
  if (isHz) compact.h = 1;
  if (planet.axialTiltDeg !== undefined) compact.at = planet.axialTiltDeg;
  if (planet.rings && planet.rings.length > 0) {
    compact.rg = planet.rings.map((r) => [r.id, r.name, r.innerRadiusAu, r.outerRadiusAu]);
  }

  const orbitTuple = encodeOrbitTuple(planet.orbit);
  if (orbitTuple) compact.o = orbitTuple;
  if (planet.confidence && planet.confidence !== 'confirmed') {
    const code = CONFIDENCE_TO_CODE[planet.confidence];
    if (code !== 1) compact.C = code;
  }
  if (planet.projectedFlags && planet.projectedFlags > 0) compact.f = planet.projectedFlags;
  compact.rt = planet.reticleType ?? resolvePlanetReticleType(comp);
  if (planet.satellites && planet.satellites.length > 0) {
    compact.sat = planet.satellites.map(encodeSatellite);
  }
  return compact;
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

export function encodeGalacticStructure(
  struct: GalacticStructureRecord,
  options?: { omitId?: boolean },
): CompactGalacticStructure {
  const k = STRUCTURE_TYPE_TO_CODE[struct.type] ?? 10;
  const compact: CompactGalacticStructure = {
    n: struct.name,
    k,
    p: [
      round2(struct.x),
      round2(struct.y),
      round2(struct.z),
    ],
  };
  if (!options?.omitId) compact.i = struct.id;
  if (struct.radiusPc !== undefined && struct.radiusPc !== null) compact.r = struct.radiusPc;
  if (
    struct.semiAxesPc &&
    struct.semiAxesPc.length === 3 &&
    Number.isFinite(struct.semiAxesPc[0]) &&
    Number.isFinite(struct.semiAxesPc[1]) &&
    Number.isFinite(struct.semiAxesPc[2])
  ) {
    compact.sa = [
      round2(struct.semiAxesPc[0]),
      round2(struct.semiAxesPc[1]),
      round2(struct.semiAxesPc[2]),
    ];
  }
  if (struct.distanceSigmaPc !== undefined && Number.isFinite(struct.distanceSigmaPc)) {
    compact.ds = round2(struct.distanceSigmaPc);
  }
  if (struct.vlsrKms !== undefined && Number.isFinite(struct.vlsrKms)) {
    compact.vl = round2(struct.vlsrKms);
  }
  if (struct.massSolar !== undefined && Number.isFinite(struct.massSolar)) {
    compact.ms = Math.round(struct.massSolar * 10) / 10;
  }
  if (struct.ageMyr !== undefined && struct.ageMyr !== null) compact.a = struct.ageMyr;
  if (struct.memberCount !== undefined && struct.memberCount !== null) compact.c = struct.memberCount;
  const extraDesig = struct.designations.filter((d) => d !== struct.name);
  if (extraDesig.length > 0) compact.g = extraDesig;
  const defaultDesc = resolveDefaultStructureDescription(struct.type);
  if (struct.description && struct.description !== defaultDesc) compact.d = struct.description;
  const trimmedCitation = struct.sourceCitation?.trim();
  if (trimmedCitation) compact.sc = trimmedCitation;
  if (struct.confidence && struct.confidence !== 'confirmed') {
    const code = CONFIDENCE_TO_CODE[struct.confidence];
    if (code !== 1) compact.C = code;
  }
  if (struct.projectedFlags && struct.projectedFlags > 0) compact.f = struct.projectedFlags;
  compact.rt = struct.reticleType ?? resolveStructureReticleType(struct.type);
  if (struct.isLandmark === true) compact.l = 1;
  return compact;
}

export function encodeSolarSystemBody(
  rawBody: SolarSystemBodyRecord,
  options?: { omitId?: boolean },
): CompactSolarSystemBody {
  const body =
    rawBody.reticleType !== undefined && rawBody.targetStarId !== undefined
      ? rawBody
      : precalculateSolarSystemBodyFlags(rawBody);

  const compact: CompactSolarSystemBody = {
    n: body.name,
    k: SOLAR_CLASS_TO_CODE[body.classification] ?? 6,
    r: body.meanRadiusKm,
  };
  if (!options?.omitId) compact.i = body.id;
  if (body.parentBodyId && body.parentBodyId !== 'sol') compact.b = body.parentBodyId;
  if (body.massKg !== undefined) compact.m = body.massKg;
  if (body.gm !== undefined) compact.g = body.gm;
  if (body.albedo !== undefined) compact.a = body.albedo;
  if (body.rotationalPeriodHours !== undefined) compact.R = body.rotationalPeriodHours;
  if (body.axialTiltDeg !== undefined) compact.at = body.axialTiltDeg;
  if (body.rings && body.rings.length > 0) {
    compact.rg = body.rings.map((r) => [r.id, r.name, r.innerRadiusAu, r.outerRadiusAu]);
  }
  const orbitTuple = encodeOrbitTuple(body.orbit);
  if (orbitTuple) compact.o = orbitTuple;
  if (body.tags && body.tags.length > 0) compact.tags = body.tags;
  if (body.confidence && body.confidence !== 'confirmed') {
    const code = CONFIDENCE_TO_CODE[body.confidence];
    if (code !== 1) compact.C = code;
  }
  if (body.projectedFlags && body.projectedFlags > 0) compact.f = body.projectedFlags;
  if (body.reticleType) compact.rt = body.reticleType;
  if (body.isHabitableCandidate) compact.z = 1;
  if (body.beltZone) compact.e = body.beltZone;
  if (body.targetStarId) compact.s = body.targetStarId;
  if (body.composition) compact.u = body.composition;
  if (body.surfaceGravityG !== undefined && Number.isFinite(body.surfaceGravityG)) {
    compact.sg = body.surfaceGravityG;
  }
  if (body.hazardMask && body.hazardMask > 0) compact.H = body.hazardMask;
  if (body.isTidallyLocked) compact.tl = 1;
  if (body.isCoreSearch) compact.core = 1;

  return compact;
}
