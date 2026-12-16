import type {
  InteractionState,
  InteractionTier,
  JourneyChordLeg,
  JourneyChordLegGeometryData,
  JourneyChordRenderData,
  JourneyChordWaypoint,
  SpatialEntityDefinition,
  Vec3Tuple,
} from '../types/spatial';

export type {
  InteractionState,
  InteractionTier,
  JourneyChordLeg,
  JourneyChordLegGeometryData,
  JourneyChordRenderData,
  JourneyChordWaypoint,
  Vec3Tuple,
};

export const QUADRANTS = [
  { qx: 1, qy: 1 },
  { qx: -1, qy: 1 },
  { qx: -1, qy: -1 },
  { qx: 1, qy: -1 },
] as const;

/**
 * Calculates current focal aperture radius based on camera distance and reference metrics.
 */
export function computeApertureRadius(
  camDistance: number, baseRadius: number, referenceDistance: number, screenConstant = true, minRadius = 0,
): number {
  if (!screenConstant) return baseRadius;
  const effectiveRefDist = referenceDistance > 0 ? referenceDistance : 3.49 * baseRadius;
  return baseRadius * (Math.max(camDistance, minRadius) / effectiveRefDist);
}

const ORIGIN_VEC3: Vec3Tuple = [0, 0, 0];

/**
 * Computes scalar 3D Euclidean distance between two positions without heap allocations.
 */
export function computeDistance3D(pos: Vec3Tuple, origin: Vec3Tuple = ORIGIN_VEC3): number {
  return Math.hypot(pos[0] - origin[0], pos[1] - origin[1], pos[2] - origin[2]);
}

/**
 * Returns true if a position is within the aperture radius of origin.
 */
export function isInsideAperture(pos: Vec3Tuple, origin: Vec3Tuple, radius: number): boolean {
  const dx = pos[0] - origin[0];
  const dy = pos[1] - origin[1];
  const dz = pos[2] - origin[2];
  return dx * dx + dy * dy + dz * dz <= radius * radius;
}

export type EllipsoidHullLike =
  | { readonly positionKpc: Vec3Tuple; readonly semiAxesKpc: Vec3Tuple; readonly yawDeg: number }
  | { readonly positionPc: Vec3Tuple; readonly semiAxesPc: Vec3Tuple; readonly yawDeg: number };

const DEG_TO_RAD = Math.PI / 180;

/**
 * Tests whether a 3D sphere intersects a Z-yaw-oriented ellipsoid without per-call heap allocations.
 */
export function doesSphereIntersectOrientedEllipsoid(
  sx: number, sy: number, sz: number, sr: number,
  cx: number, cy: number, cz: number,
  rx: number, ry: number, rz: number, yawDeg: number,
): boolean {
  if (
    !Number.isFinite(sr) || sr < 0 ||
    !Number.isFinite(sx) || !Number.isFinite(sy) || !Number.isFinite(sz) ||
    !Number.isFinite(cx) || !Number.isFinite(cy) || !Number.isFinite(cz) ||
    !Number.isFinite(rx) || !Number.isFinite(ry) || !Number.isFinite(rz) || !Number.isFinite(yawDeg)
  ) {
    return false;
  }

  const dx = sx - cx;
  const dy = sy - cy;
  const dz = sz - cz;
  const yawRad = yawDeg * DEG_TO_RAD;
  const cosY = Math.cos(yawRad);
  const sinY = Math.sin(yawRad);
  const lx = dx * cosY + dy * sinY;
  const ly = -dx * sinY + dy * cosY;
  const lz = dz;

  if (rx <= 0 || ry <= 0 || rz <= 0) return lx * lx + ly * ly + lz * lz <= sr * sr;

  const ax = Math.abs(lx);
  const ay = Math.abs(ly);
  const az = Math.abs(lz);
  if (ax > rx + sr || ay > ry + sr || az > rz + sr) return false;

  const f0 = (ax / rx) ** 2 + (ay / ry) ** 2 + (az / rz) ** 2 - 1;
  if (f0 <= 0) return true;
  if (sr === 0) return false;

  const rx2 = rx * rx;
  const ry2 = ry * ry;
  const rz2 = rz * rz;
  const kx2 = (rx * ax) ** 2;
  const ky2 = (ry * ay) ** 2;
  const kz2 = (rz * az) ** 2;

  let lo = 0;
  let hi = Math.hypot(rx * ax, ry * ay, rz * az);
  let t = 0;
  let f = f0;

  for (let iter = 0; iter < 24; iter++) {
    const df = -2 * (kx2 / (rx2 + t) ** 3 + ky2 / (ry2 + t) ** 3 + kz2 / (rz2 + t) ** 3);
    let nextT = df < -1e-18 ? t - f / df : 0.5 * (lo + hi);
    if (nextT <= lo || nextT >= hi) nextT = 0.5 * (lo + hi);
    t = nextT;
    f = kx2 / (rx2 + t) ** 2 + ky2 / (ry2 + t) ** 2 + kz2 / (rz2 + t) ** 2 - 1;
    if (Math.abs(f) <= 1e-9 || hi - lo <= 1e-9 * (1 + t)) break;
    if (f > 0) lo = t;
    else hi = t;
  }

  const ex = ax - (rx2 * ax) / (rx2 + t);
  const ey = ay - (ry2 * ay) / (ry2 + t);
  const ez = az - (rz2 * az) / (rz2 + t);
  return ex * ex + ey * ey + ez * ez <= sr * sr;
}

/**
 * Tests whether a 3D sphere intersects an oriented ellipsoid hull (kpc or pc) without allocations.
 */
export function doesSphereIntersectEllipsoidHull(
  sx: number, sy: number, sz: number, sr: number,
  hull: EllipsoidHullLike, semiAxisScale = 1,
): boolean {
  if (!Number.isFinite(semiAxisScale) || semiAxisScale < 0) return false;
  const pos = 'positionKpc' in hull ? hull.positionKpc : hull.positionPc;
  const axes = 'semiAxesKpc' in hull ? hull.semiAxesKpc : hull.semiAxesPc;
  return doesSphereIntersectOrientedEllipsoid(
    sx, sy, sz, sr, pos[0], pos[1], pos[2],
    axes[0] * semiAxisScale, axes[1] * semiAxisScale, axes[2] * semiAxisScale, hull.yawDeg,
  );
}

function accumulateApertureEntity(
  entity: SpatialEntityDefinition,
  fx: number, fy: number, fz: number, apertureRadius: number, rSq: number,
  allowStellarEvaluation: boolean, out: Set<string>, stellarScratch: Set<string>,
): void {
  const isIsm = entity.classification === 'ism';
  if (!isIsm && !allowStellarEvaluation) return;
  const pos = entity.position;
  const x = Array.isArray(pos) ? pos[0] : pos.x;
  const y = Array.isArray(pos) ? pos[1] : pos.y;
  const z = Array.isArray(pos) ? pos[2] : pos.z;
  const dx = x - fx;
  const dy = y - fy;
  const dz = z - fz;
  const dSq = dx * dx + dy * dy + dz * dz;
  if (isIsm) {
    const r = typeof entity.volumetricRadius === 'number' && Number.isFinite(entity.volumetricRadius) && entity.volumetricRadius > 0
      ? entity.volumetricRadius
      : 0;
    if (dSq <= (apertureRadius + r) ** 2) out.add(entity.id);
  } else if (dSq <= rSq) {
    stellarScratch.add(entity.id);
  }
}

function isEntityArray(
  entities: readonly SpatialEntityDefinition[] | Record<string, SpatialEntityDefinition>,
): entities is readonly SpatialEntityDefinition[] {
  return Array.isArray(entities);
}

/**
 * Populates caller-supplied aperture ID sets for entity arrays or entity dictionaries without heap allocations.
 */
export function evaluateApertureEntities(
  entities: readonly SpatialEntityDefinition[] | Record<string, SpatialEntityDefinition>,
  fx: number, fy: number, fz: number, apertureRadius: number,
  allowStellarEvaluation: boolean, activeCutoff: number,
  out: Set<string>, stellarScratch: Set<string>,
): void {
  out.clear();
  stellarScratch.clear();
  if (!Number.isFinite(apertureRadius) || apertureRadius <= 0) return;
  const rSq = apertureRadius * apertureRadius;
  if (isEntityArray(entities)) {
    for (let i = 0; i < entities.length; i++) {
      const entity = entities[i];
      if (entity) accumulateApertureEntity(entity, fx, fy, fz, apertureRadius, rSq, allowStellarEvaluation, out, stellarScratch);
    }
  } else {
    for (const id in entities) {
      if (!Object.prototype.hasOwnProperty.call(entities, id)) continue;
      const entity = entities[id];
      if (entity) accumulateApertureEntity(entity, fx, fy, fz, apertureRadius, rSq, allowStellarEvaluation, out, stellarScratch);
    }
  }
  if (allowStellarEvaluation && stellarScratch.size <= activeCutoff) {
    for (const id of stellarScratch) out.add(id);
  }
}

/**
 * Calculates continuous alpha fade across the feathered aperture perimeter buffer.
 */
export function computePerimeterFade(
  dist: number,
  radius: number,
  featherThreshold = 0.8,
): number {
  if (radius <= 0 || dist >= radius) return 0;
  const innerR = radius * featherThreshold;
  if (dist <= innerR) return 1.0;
  const t = (radius - dist) / (radius - innerR);
  return t * t * (3 - 2 * t);
}

function isStringArray(v: ReadonlySet<string> | readonly string[]): v is readonly string[] {
  return Array.isArray(v);
}

function hasIdInCollection(collection: ReadonlySet<string> | readonly string[] | undefined, id: string): boolean {
  if (!collection) return false;
  return isStringArray(collection) ? collection.includes(id) : collection.has(id);
}

/**
 * Derives interaction tier for any given entity based on hover/selection/focus/aperture state.
 */
export function deriveEntityTier(id: string, state: InteractionState): InteractionTier {
  if (id === state.focusedId || hasIdInCollection(state.focusedIds, id)) return 'focused';
  if (id === state.selectedId || id === state.hoveredId || hasIdInCollection(state.selectedIds, id)) return 'selected';
  return hasIdInCollection(state.apertureIds, id) ? 'active' : 'passive';
}

/**
 * Stalks render strictly for 'selected' and 'focused' tiers.
 */
export function isStalkVisible(tier: InteractionTier): boolean {
  return tier === 'selected' || tier === 'focused';
}

/**
 * Datum footprints exist if and only if the stalk exists.
 */
export function isFootprintVisible(tier: InteractionTier): boolean {
  return isStalkVisible(tier);
}

/**
 * A selected or focused entity forces its orbit to render regardless of layer toggle.
 */
export function isOrbitForceRendered(tier: InteractionTier): boolean {
  return tier === 'selected' || tier === 'focused';
}

/**
 * Builds deterministic 3D render data for a sequence of route legs.
 */
export function buildJourneyChordRenderData(
  legs: readonly JourneyChordLeg[],
): JourneyChordRenderData {
  if (!legs || legs.length === 0) {
    return {
      legs: [],
      waypoints: [],
      totalEuclideanLength: 0,
    };
  }

  const geometryLegs: JourneyChordLegGeometryData[] = [];
  const waypointsMap = new Map<string, JourneyChordWaypoint>();
  let totalLength = 0;

  for (let i = 0; i < legs.length; i++) {
    const leg = legs[i];
    if (leg === undefined) continue;
    const [x1, y1, z1] = leg.fromPosition;
    const [x2, y2, z2] = leg.toPosition;

    const dx = x2 - x1;
    const dy = y2 - y1;
    const dz = z2 - z1;
    const euclideanLength = Math.sqrt(dx * dx + dy * dy + dz * dz);
    totalLength += euclideanLength;

    const midpoint: readonly [number, number, number] = [
      (x1 + x2) / 2,
      (y1 + y2) / 2,
      (z1 + z2) / 2,
    ];

    const elevationProjectionSegments =
      Math.abs(dz) > 1e-3
        ? [x1, y1, z1, x2, y2, z1, x2, y2, z1, x2, y2, z2]
        : undefined;

    geometryLegs.push({
      id: leg.id,
      stepIndex: leg.stepIndex ?? i,
      fromId: leg.fromId,
      toId: leg.toId,
      positions: [x1, y1, z1, x2, y2, z2],
      midpoint,
      euclideanLength,
      deltaZ: dz,
      elevationProjectionSegments,
      distanceLabel: leg.distanceLabel,
      secondaryLabel: leg.secondaryLabel,
      lineStyle: leg.lineStyle ?? 'solid',
    });

    if (i === 0 && !waypointsMap.has(leg.fromId)) {
      waypointsMap.set(leg.fromId, {
        id: leg.fromId,
        name: leg.fromName,
        position: leg.fromPosition,
        role: 'origin',
        stepIndex: 0,
      });
    }

    const isFinalDestination = i === legs.length - 1;
    const role: 'waypoint' | 'destination' = isFinalDestination
      ? 'destination'
      : 'waypoint';

    const existing = waypointsMap.get(leg.toId);
    if (!existing) {
      waypointsMap.set(leg.toId, {
        id: leg.toId,
        name: leg.toName,
        position: leg.toPosition,
        role,
        stepIndex: i + 1,
      });
    } else if (isFinalDestination) {
      waypointsMap.set(leg.toId, {
        ...existing,
        role: 'destination',
      });
    }
  }

  return {
    legs: geometryLegs,
    waypoints: Array.from(waypointsMap.values()),
    totalEuclideanLength: totalLength,
  };
}
