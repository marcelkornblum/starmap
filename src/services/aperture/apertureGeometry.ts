import type {
  ApertureAxisBounds,
  ApertureCandidate,
  ApertureEllipsoidGeometry,
  ApertureMeshGeometry,
} from './apertureTypes';

export const INNER_ANCHOR_RADIUS_RATIO = 0.68;
export const RIM_ENTRY_RADIUS_RATIO = 0.88;

const MIN_ELLIPSOID_SEMI_AXIS = 1e-4;
const QUATERNION_NORM_EPSILON_SQ = 1e-12;
const QUATERNION_CROSS_SCALE = 2;
const ELLIPSOID_SOLVER_TOLERANCE = 1e-9;
const MAX_ELLIPSOID_NEWTON_ITERATIONS = 24;
const ELLIPSOID_NEWTON_DERIVATIVE_FACTOR = -2;
const HALF_EXTENT_SCALE = 0.5;
const VERTEX_STRIDE = 3;
const DIST_EPSILON = 1e-9;
const ANCHOR_CENTER_EPSILON_SQ = 1e-12;

type RotationMatrix3Tuple = readonly [
  number, number, number,
  number, number, number,
  number, number, number,
];

const scratchTriPoint: [number, number, number] = [0, 0, 0];

function sanitizeSemiAxis(value: number): number {
  return Number.isFinite(value)
    ? Math.max(Math.abs(value), MIN_ELLIPSOID_SEMI_AXIS)
    : MIN_ELLIPSOID_SEMI_AXIS;
}

function computeRotationMatrixFromQuaternion(
  q: readonly [number, number, number, number],
): RotationMatrix3Tuple {
  const normSq = q[0] * q[0] + q[1] * q[1] + q[2] * q[2] + q[3] * q[3];
  if (!Number.isFinite(normSq) || normSq < QUATERNION_NORM_EPSILON_SQ) {
    return [1, 0, 0, 0, 1, 0, 0, 0, 1];
  }
  const inv = 1 / Math.sqrt(normSq);
  const qx = q[0] * inv, qy = q[1] * inv, qz = q[2] * inv, qw = q[3] * inv;
  const x2 = qx + qx, y2 = qy + qy, z2 = qz + qz;
  const xx = qx * x2, xy = qx * y2, xz = qx * z2, yy = qy * y2, yz = qy * z2, zz = qz * z2;
  const wx = qw * x2, wy = qw * y2, wz = qw * z2;
  return [
    1 - (yy + zz), xy - wz, xz + wy,
    xy + wz, 1 - (xx + zz), yz - wx,
    xz - wy, yz + wx, 1 - (xx + yy),
  ];
}

/** Computes the exact axis-aligned bounding box enclosing an oriented 3D ellipsoid. */
export function computeOrientedEllipsoidAabb(
  center: readonly [number, number, number],
  semiAxes: readonly [number, number, number],
  quaternion: readonly [number, number, number, number],
): ApertureAxisBounds {
  const r = computeRotationMatrixFromQuaternion(quaternion);
  const sx = sanitizeSemiAxis(semiAxes[0]);
  const sy = sanitizeSemiAxis(semiAxes[1]);
  const sz = sanitizeSemiAxis(semiAxes[2]);
  const hx = Math.hypot(r[0] * sx, r[1] * sy, r[2] * sz);
  const hy = Math.hypot(r[3] * sx, r[4] * sy, r[5] * sz);
  const hz = Math.hypot(r[6] * sx, r[7] * sy, r[8] * sz);
  return [center[0] - hx, center[1] - hy, center[2] - hz, center[0] + hx, center[1] + hy, center[2] + hz];
}

/** Tests exact sphere-AABB intersection using squared Euclidean distance to the nearest box point. */
export function intersectsSphereAabb(
  fx: number, fy: number, fz: number, radiusSq: number, aabb: ApertureAxisBounds,
): boolean {
  const dx = fx - Math.min(Math.max(fx, aabb[0]), aabb[3]);
  const dy = fy - Math.min(Math.max(fy, aabb[1]), aabb[4]);
  const dz = fz - Math.min(Math.max(fz, aabb[2]), aabb[5]);
  return dx * dx + dy * dy + dz * dz <= radiusSq;
}

function closestPointOnTriangle(
  px: number, py: number, pz: number,
  ax: number, ay: number, az: number,
  bx: number, by: number, bz: number,
  cx: number, cy: number, cz: number,
  out: [number, number, number],
): void {
  const abx = bx - ax, aby = by - ay, abz = bz - az;
  const acx = cx - ax, acy = cy - ay, acz = cz - az;
  const apx = px - ax, apy = py - ay, apz = pz - az;

  const d1 = abx * apx + aby * apy + abz * apz, d2 = acx * apx + acy * apy + acz * apz;
  if (d1 <= 0 && d2 <= 0) { out[0] = ax; out[1] = ay; out[2] = az; return; }

  const bpx = px - bx, bpy = py - by, bpz = pz - bz;
  const d3 = abx * bpx + aby * bpy + abz * bpz, d4 = acx * bpx + acy * bpy + acz * bpz;
  if (d3 >= 0 && d4 <= d3) { out[0] = bx; out[1] = by; out[2] = bz; return; }

  const vc = d1 * d4 - d3 * d2;
  if (vc <= 0 && d1 >= 0 && d3 <= 0) {
    const denom = d1 - d3, v = denom > 0 ? d1 / denom : 0;
    out[0] = ax + v * abx; out[1] = ay + v * aby; out[2] = az + v * abz; return;
  }

  const cpx = px - cx, cpy = py - cy, cpz = pz - cz;
  const d5 = abx * cpx + aby * cpy + abz * cpz, d6 = acx * cpx + acy * cpy + acz * cpz;
  if (d6 >= 0 && d5 <= d6) { out[0] = cx; out[1] = cy; out[2] = cz; return; }

  const vb = d5 * d2 - d1 * d6;
  if (vb <= 0 && d2 >= 0 && d6 <= 0) {
    const denom = d2 - d6, w = denom > 0 ? d2 / denom : 0;
    out[0] = ax + w * acx; out[1] = ay + w * acy; out[2] = az + w * acz; return;
  }

  const va = d3 * d6 - d5 * d4;
  if (va <= 0 && d4 - d3 >= 0 && d5 - d6 >= 0) {
    const e1 = d4 - d3, denom = e1 + (d5 - d6), w = denom > 0 ? e1 / denom : 0;
    out[0] = bx + w * (cx - bx); out[1] = by + w * (cy - by); out[2] = bz + w * (cz - bz); return;
  }

  const sum = va + vb + vc, invSum = sum > 0 ? 1 / sum : 0, v = vb * invSum, w = vc * invSum;
  out[0] = ax + v * abx + w * acx; out[1] = ay + v * aby + w * acy; out[2] = az + v * abz + w * acz;
}

function closestPointOnEllipsoid(
  center: readonly [number, number, number],
  ellipsoid: ApertureEllipsoidGeometry,
  focus: readonly [number, number, number],
  outClosestPoint: [number, number, number],
): number {
  const fx = focus[0], fy = focus[1], fz = focus[2];
  const dx = fx - center[0], dy = fy - center[1], dz = fz - center[2];
  const q = ellipsoid.quaternion;
  const normSq = q[0] * q[0] + q[1] * q[1] + q[2] * q[2] + q[3] * q[3];
  const hasQuat = Number.isFinite(normSq) && normSq >= QUATERNION_NORM_EPSILON_SQ;

  let qx = 0, qy = 0, qz = 0, qw = 1;
  let lx = dx, ly = dy, lz = dz;
  if (hasQuat) {
    const inv = 1 / Math.sqrt(normSq);
    qx = q[0] * inv; qy = q[1] * inv; qz = q[2] * inv; qw = q[3] * inv;
    const tx = QUATERNION_CROSS_SCALE * (-qy * dz + qz * dy);
    const ty = QUATERNION_CROSS_SCALE * (-qz * dx + qx * dz);
    const tz = QUATERNION_CROSS_SCALE * (-qx * dy + qy * dx);
    lx = dx + qw * tx + (-qy * tz + qz * ty);
    ly = dy + qw * ty + (-qz * tx + qx * tz);
    lz = dz + qw * tz + (-qx * ty + qy * tx);
  }

  const sx = sanitizeSemiAxis(ellipsoid.semiAxes[0]);
  const sy = sanitizeSemiAxis(ellipsoid.semiAxes[1]);
  const sz = sanitizeSemiAxis(ellipsoid.semiAxes[2]);
  const ux = lx / sx, uy = ly / sy, uz = lz / sz;
  if (ux * ux + uy * uy + uz * uz <= 1) {
    outClosestPoint[0] = fx; outClosestPoint[1] = fy; outClosestPoint[2] = fz;
    return 0;
  }

  const px = Math.abs(lx), py = Math.abs(ly), pz = Math.abs(lz);
  const bx = sx * sx, by = sy * sy, bz = sz * sz;
  const ax = (sx * px) * (sx * px), ay = (sy * py) * (sy * py), az = (sz * pz) * (sz * pz);
  let lo = 0, hi = Math.sqrt(ax + ay + az), t = 0;
  for (let iter = 0; iter < MAX_ELLIPSOID_NEWTON_ITERATIONS; iter++) {
    const tx = t + bx, ty = t + by, tz = t + bz;
    const f = ax / (tx * tx) + ay / (ty * ty) + az / (tz * tz) - 1;
    if (Math.abs(f) <= ELLIPSOID_SOLVER_TOLERANCE) break;
    if (f > 0) lo = t; else hi = t;
    const df = ELLIPSOID_NEWTON_DERIVATIVE_FACTOR * (ax / (tx * tx * tx) + ay / (ty * ty * ty) + az / (tz * tz * tz));
    const nextT = df < 0 ? t - f / df : HALF_EXTENT_SCALE * (lo + hi);
    t = nextT > lo && nextT < hi ? nextT : HALF_EXTENT_SCALE * (lo + hi);
  }
  const lpx = (bx * lx) / (t + bx), lpy = (by * ly) / (t + by), lpz = (bz * lz) / (t + bz);
  let wx = lpx, wy = lpy, wz = lpz;
  if (hasQuat) {
    const tx = QUATERNION_CROSS_SCALE * (qy * lpz - qz * lpy);
    const ty = QUATERNION_CROSS_SCALE * (qz * lpx - qx * lpz);
    const tz = QUATERNION_CROSS_SCALE * (qx * lpy - qy * lpx);
    wx = lpx + qw * tx + (qy * tz - qz * ty);
    wy = lpy + qw * ty + (qz * tx - qx * tz);
    wz = lpz + qw * tz + (qx * ty - qy * tx);
  }
  const cx = center[0] + wx, cy = center[1] + wy, cz = center[2] + wz;
  outClosestPoint[0] = cx; outClosestPoint[1] = cy; outClosestPoint[2] = cz;
  return (cx - fx) * (cx - fx) + (cy - fy) * (cy - fy) + (cz - fz) * (cz - fz);
}

function closestPointOnMesh(
  center: readonly [number, number, number],
  mesh: ApertureMeshGeometry,
  focus: readonly [number, number, number],
  outClosestPoint: [number, number, number],
): number {
  const { positions, indices, excludeCenter } = mesh;
  const fx = focus[0], fy = focus[1], fz = focus[2];
  const vertCount = Math.floor(positions.length / VERTEX_STRIDE);
  let bestDistSq = Infinity;
  let bestX = center[0], bestY = center[1], bestZ = center[2];

  if (indices && indices.length >= VERTEX_STRIDE) {
    for (let i = 0; i + 2 < indices.length; i += VERTEX_STRIDE) {
      const i0 = indices[i], i1 = indices[i + 1], i2 = indices[i + 2];
      if (i0 === undefined || i1 === undefined || i2 === undefined || i0 >= vertCount || i1 >= vertCount || i2 >= vertCount) continue;
      const b0 = i0 * VERTEX_STRIDE, b1 = i1 * VERTEX_STRIDE, b2 = i2 * VERTEX_STRIDE;
      closestPointOnTriangle(
        fx, fy, fz,
        positions[b0] ?? 0, positions[b0 + 1] ?? 0, positions[b0 + 2] ?? 0,
        positions[b1] ?? 0, positions[b1 + 1] ?? 0, positions[b1 + 2] ?? 0,
        positions[b2] ?? 0, positions[b2 + 1] ?? 0, positions[b2 + 2] ?? 0,
        scratchTriPoint,
      );
      const dx = scratchTriPoint[0] - fx, dy = scratchTriPoint[1] - fy, dz = scratchTriPoint[2] - fz;
      const dSq = dx * dx + dy * dy + dz * dz;
      if (dSq < bestDistSq) {
        bestDistSq = dSq; bestX = scratchTriPoint[0]; bestY = scratchTriPoint[1]; bestZ = scratchTriPoint[2];
      }
    }
  } else {
    for (let v = 0; v < vertCount; v++) {
      const base = v * VERTEX_STRIDE;
      const vx = positions[base] ?? 0, vy = positions[base + 1] ?? 0, vz = positions[base + 2] ?? 0;
      const dx = vx - fx, dy = vy - fy, dz = vz - fz;
      const dSq = dx * dx + dy * dy + dz * dz;
      if (dSq < bestDistSq) { bestDistSq = dSq; bestX = vx; bestY = vy; bestZ = vz; }
    }
  }

  if (!excludeCenter || bestDistSq === Infinity) {
    const cx = center[0], cy = center[1], cz = center[2];
    const dSq = (cx - fx) * (cx - fx) + (cy - fy) * (cy - fy) + (cz - fz) * (cz - fz);
    if (dSq < bestDistSq) { bestDistSq = dSq; bestX = cx; bestY = cy; bestZ = cz; }
  }

  outClosestPoint[0] = bestX; outClosestPoint[1] = bestY; outClosestPoint[2] = bestZ;
  return bestDistSq;
}

/**
 * Computes squared closest-point distance `dNearSq` from `focus` to `candidate`
 * and writes the closest point into `outClosestPoint` with zero heap allocations.
 * For `'point'` candidates this reduces strictly to centre-in-sphere `dSq`.
 */
export function computeCandidateClosestPoint(
  candidate: ApertureCandidate,
  focus: readonly [number, number, number],
  outClosestPoint: [number, number, number],
): number {
  const { geometry, position } = candidate;
  if (geometry.kind === 'point') {
    const cx = position[0], cy = position[1], cz = position[2];
    outClosestPoint[0] = cx; outClosestPoint[1] = cy; outClosestPoint[2] = cz;
    const dx = cx - focus[0], dy = cy - focus[1], dz = cz - focus[2];
    return dx * dx + dy * dy + dz * dz;
  }
  if (geometry.kind === 'ellipsoid') {
    return closestPointOnEllipsoid(position, geometry, focus, outClosestPoint);
  }
  if (geometry.kind === 'mesh' && geometry.positions.length >= VERTEX_STRIDE) {
    return closestPointOnMesh(position, geometry, focus, outClosestPoint);
  }
  const cx = position[0], cy = position[1], cz = position[2];
  const dx = cx - focus[0], dy = cy - focus[1], dz = cz - focus[2];
  const d = Math.hypot(dx, dy, dz);
  const r = geometry.kind === 'sphere' ? Math.max(0, geometry.radius) : Math.max(0, candidate.characteristicRadius);
  if (d <= r || d < DIST_EPSILON) {
    if (r === 0) {
      outClosestPoint[0] = cx; outClosestPoint[1] = cy; outClosestPoint[2] = cz;
      return d * d;
    }
    outClosestPoint[0] = focus[0]; outClosestPoint[1] = focus[1]; outClosestPoint[2] = focus[2];
    return 0;
  }
  const scale = r / d;
  outClosestPoint[0] = cx - dx * scale; outClosestPoint[1] = cy - dy * scale; outClosestPoint[2] = cz - dz * scale;
  const gap = d - r;
  return gap * gap;
}

/**
 * Computes a C0-continuous in-aperture anchor position for reticles, stalks, and labels.
 * Returns `true` when the anchor was clamped away from `center`.
 */
export function computeInApertureAnchorPosition(
  center: readonly [number, number, number],
  closestPoint: readonly [number, number, number],
  focus: readonly [number, number, number],
  apertureRadius: number,
  outAnchor: [number, number, number],
): boolean {
  if (!Number.isFinite(apertureRadius) || apertureRadius <= 0) {
    outAnchor[0] = center[0]; outAnchor[1] = center[1]; outAnchor[2] = center[2];
    return false;
  }
  const rInner = apertureRadius * INNER_ANCHOR_RADIUS_RATIO;
  const rRim = apertureRadius * RIM_ENTRY_RADIUS_RATIO;
  const dcx = center[0] - focus[0], dcy = center[1] - focus[1], dcz = center[2] - focus[2];
  const centerDistSq = dcx * dcx + dcy * dcy + dcz * dcz;
  if (centerDistSq <= rInner * rInner) {
    outAnchor[0] = center[0]; outAnchor[1] = center[1]; outAnchor[2] = center[2];
    return false;
  }

  let ex = closestPoint[0], ey = closestPoint[1], ez = closestPoint[2];
  const px = ex - focus[0], py = ey - focus[1], pz = ez - focus[2], pDist = Math.hypot(px, py, pz);
  if (pDist > rRim && pDist > 0) {
    const scale = rRim / pDist;
    ex = focus[0] + px * scale; ey = focus[1] + py * scale; ez = focus[2] + pz * scale;
  }

  const efx = ex - focus[0], efy = ey - focus[1], efz = ez - focus[2];
  const entryDistSq = efx * efx + efy * efy + efz * efz;
  if (entryDistSq >= rInner * rInner) {
    outAnchor[0] = ex; outAnchor[1] = ey; outAnchor[2] = ez;
    const dx = ex - center[0], dy = ey - center[1], dz = ez - center[2];
    return dx * dx + dy * dy + dz * dz > ANCHOR_CENTER_EPSILON_SQ;
  }

  const entryDist = Math.sqrt(entryDistSq);
  const centerDist = Math.sqrt(centerDistSq);
  const denom = centerDist - entryDist;
  if (denom <= DIST_EPSILON) {
    outAnchor[0] = ex; outAnchor[1] = ey; outAnchor[2] = ez;
  } else {
    const u = (rInner - entryDist) / denom;
    outAnchor[0] = ex + u * (center[0] - ex);
    outAnchor[1] = ey + u * (center[1] - ey);
    outAnchor[2] = ez + u * (center[2] - ez);
  }
  const dx = outAnchor[0] - center[0], dy = outAnchor[1] - center[1], dz = outAnchor[2] - center[2];
  return dx * dx + dy * dy + dz * dz > ANCHOR_CENTER_EPSILON_SQ;
}
