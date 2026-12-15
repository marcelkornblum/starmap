import type { CelestialSymbolType } from '../../types/astro';
import type {
  GalaxyRegionHull,
  GalaxyRegionKind,
  GalaxyRegionRecord,
} from '../../types/galaxyField';
import type {
  GalaxyBodiesSummary,
  GalaxyBodyRegionItem,
  GalaxyKpcQuantity,
} from './detailsHierarchyTypes';

export const GALAXY_APERTURE_QUANTISATION_KPC = 0.02;

const DEG_TO_RAD = Math.PI / 180;
const QUANTISE_STEPS_PER_KPC = 50;

const GALAXY_KIND_TO_RETICLE: Readonly<Record<GalaxyRegionKind, CelestialSymbolType>> = {
  origin: 'star',
  landmark: 'black-hole',
  bar: 'barycentre',
  arm: 'stellar-cluster',
  cloud: 'nebula',
  bubble: 'ism',
};

export interface ExtractGalaxyBodiesInput {
  readonly regions: readonly GalaxyRegionRecord[];
  readonly focusPoint: readonly [number, number, number];
  readonly apertureRadiusKpc: number;
  readonly focusedRegionId?: string | null;
  readonly selectedRegionIds?: readonly string[];
  readonly hoveredRegionId?: string | null;
}

function isValidSphereQuery(cx: number, cy: number, cz: number, radius: number): boolean {
  return (
    Number.isFinite(radius) &&
    radius >= 0 &&
    Number.isFinite(cx) &&
    Number.isFinite(cy) &&
    Number.isFinite(cz)
  );
}

/**
 * Quantises a kiloparsec coordinate or radius to the nearest 0.02 kpc step.
 */
export function quantiseGalaxyKpc(value: number): number {
  if (!Number.isFinite(value)) return 0;
  const quantised = Math.round(value / GALAXY_APERTURE_QUANTISATION_KPC) / QUANTISE_STEPS_PER_KPC;
  return quantised === 0 ? 0 : quantised;
}

/**
 * Tests whether a 3D sphere intersects an oriented ellipsoid hull without per-call heap allocations.
 */
export function doesSphereIntersectEllipsoidHull(
  sphereCenterX: number,
  sphereCenterY: number,
  sphereCenterZ: number,
  sphereRadius: number,
  hull: GalaxyRegionHull,
): boolean {
  if (!isValidSphereQuery(sphereCenterX, sphereCenterY, sphereCenterZ, sphereRadius)) {
    return false;
  }

  const dx = sphereCenterX - hull.positionKpc[0];
  const dy = sphereCenterY - hull.positionKpc[1];
  const dz = sphereCenterZ - hull.positionKpc[2];

  // Rotate world delta by -yawDeg around Z into the hull's axis-aligned local frame.
  const yawRad = hull.yawDeg * DEG_TO_RAD;
  const cosY = Math.cos(yawRad);
  const sinY = Math.sin(yawRad);
  const lx = dx * cosY + dy * sinY;
  const ly = -dx * sinY + dy * cosY;
  const lz = dz;

  const rx = hull.semiAxesKpc[0];
  const ry = hull.semiAxesKpc[1];
  const rz = hull.semiAxesKpc[2];
  if (rx <= 0 || ry <= 0 || rz <= 0) {
    return lx * lx + ly * ly + lz * lz <= sphereRadius * sphereRadius;
  }

  const ax = Math.abs(lx);
  const ay = Math.abs(ly);
  const az = Math.abs(lz);
  if (ax > rx + sphereRadius || ay > ry + sphereRadius || az > rz + sphereRadius) {
    return false;
  }

  const f0 = (ax / rx) ** 2 + (ay / ry) ** 2 + (az / rz) ** 2 - 1;
  if (f0 <= 0) return true;
  if (sphereRadius === 0) return false;

  const rx2 = rx * rx;
  const ry2 = ry * ry;
  const rz2 = rz * rz;
  const kx2 = (rx * ax) ** 2;
  const ky2 = (ry * ay) ** 2;
  const kz2 = (rz * az) ** 2;

  // Safeguarded Newton-bisection for the unique positive Lagrange multiplier t.
  let lo = 0;
  let hi = Math.hypot(rx * ax, ry * ay, rz * az);
  let t = 0;
  let f = f0;

  for (let iter = 0; iter < 24; iter++) {
    const dxDen = rx2 + t;
    const dyDen = ry2 + t;
    const dzDen = rz2 + t;
    const df = -2 * (kx2 / dxDen ** 3 + ky2 / dyDen ** 3 + kz2 / dzDen ** 3);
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
  return ex * ex + ey * ey + ez * ez <= sphereRadius * sphereRadius;
}

/**
 * Tests whether a 3D sphere intersects any hull in a region (1:N) or its point anchor fallback.
 */
export function doesSphereIntersectGalaxyRegion(
  sphereCenterX: number,
  sphereCenterY: number,
  sphereCenterZ: number,
  sphereRadius: number,
  region: GalaxyRegionRecord,
): boolean {
  if (!isValidSphereQuery(sphereCenterX, sphereCenterY, sphereCenterZ, sphereRadius)) {
    return false;
  }

  const hulls = region.hulls;
  if (hulls && hulls.length > 0) {
    for (let i = 0; i < hulls.length; i++) {
      const hull = hulls[i];
      if (hull && doesSphereIntersectEllipsoidHull(sphereCenterX, sphereCenterY, sphereCenterZ, sphereRadius, hull)) {
        return true;
      }
    }
    return false;
  }

  const dx = sphereCenterX - region.positionKpc[0];
  const dy = sphereCenterY - region.positionKpc[1];
  const dz = sphereCenterZ - region.positionKpc[2];
  return dx * dx + dy * dy + dz * dz <= sphereRadius * sphereRadius;
}

/**
 * Clears and populates a caller-supplied Set<string> with overlapping galactic region IDs
 * without performing any per-call heap allocations.
 */
export function collectGalaxyApertureRegionIds(
  regions: readonly GalaxyRegionRecord[],
  focusX: number,
  focusY: number,
  focusZ: number,
  apertureRadius: number,
  out: Set<string>,
): Set<string> {
  out.clear();
  for (let i = 0; i < regions.length; i++) {
    const region = regions[i];
    if (region && doesSphereIntersectGalaxyRegion(focusX, focusY, focusZ, apertureRadius, region)) {
      out.add(region.id);
    }
  }
  return out;
}

function roundKpc(value: number, decimals: 2 | 3 = 2): number {
  if (!Number.isFinite(value)) return 0;
  const factor = decimals === 3 ? 1000 : 100;
  const rounded = Math.round(value * factor) / factor;
  return rounded === 0 ? 0 : rounded;
}

/**
 * Computes the pairwise bounding extent (in kpc, rounded to 2 d.p.) across a region's hulls.
 */
export function computeGalaxyRegionSpanKpc(
  hulls?: readonly GalaxyRegionHull[],
): number | undefined {
  if (!hulls || hulls.length === 0) return undefined;

  let maxSpan = 0;
  for (let i = 0; i < hulls.length; i++) {
    const hi = hulls[i];
    if (!hi) continue;
    const maxAxisI = Math.max(hi.semiAxesKpc[0], hi.semiAxesKpc[1], hi.semiAxesKpc[2]);
    if (2 * maxAxisI > maxSpan) maxSpan = 2 * maxAxisI;
    for (let j = i + 1; j < hulls.length; j++) {
      const hj = hulls[j];
      if (!hj) continue;
      const maxAxisJ = Math.max(hj.semiAxesKpc[0], hj.semiAxesKpc[1], hj.semiAxesKpc[2]);
      const dist = Math.hypot(
        hi.positionKpc[0] - hj.positionKpc[0],
        hi.positionKpc[1] - hj.positionKpc[1],
        hi.positionKpc[2] - hj.positionKpc[2],
      );
      if (dist + maxAxisI + maxAxisJ > maxSpan) maxSpan = dist + maxAxisI + maxAxisJ;
    }
  }

  return maxSpan > 0 && Number.isFinite(maxSpan) ? roundKpc(maxSpan, 2) : undefined;
}

/**
 * Builds the `GalaxyBodiesSummary` for `/galaxy` from quantised focus coordinates and aperture radius.
 */
export function extractGalaxyBodiesSummary(
  input: ExtractGalaxyBodiesInput,
): GalaxyBodiesSummary {
  const { regions, focusPoint, apertureRadiusKpc, focusedRegionId, selectedRegionIds, hoveredRegionId } = input;
  const qFocusX = quantiseGalaxyKpc(focusPoint[0]);
  const qFocusY = quantiseGalaxyKpc(focusPoint[1]);
  const qFocusZ = quantiseGalaxyKpc(focusPoint[2]);
  const qApertureRadiusKpc = Math.max(0, quantiseGalaxyKpc(apertureRadiusKpc));

  const selectedSet = new Set<string>(selectedRegionIds ?? []);
  const items: GalaxyBodyRegionItem[] = [];
  let matchedFocusedRegion: GalaxyRegionRecord | undefined;

  for (let i = 0; i < regions.length; i++) {
    const region = regions[i];
    if (!region) continue;

    const isFocused = Boolean(focusedRegionId) && (region.id === focusedRegionId || region.slug === focusedRegionId);
    if (isFocused) matchedFocusedRegion = region;

    if (!doesSphereIntersectGalaxyRegion(qFocusX, qFocusY, qFocusZ, qApertureRadiusKpc, region)) {
      continue;
    }

    const rawDist = Math.hypot(
      region.positionKpc[0] - qFocusX,
      region.positionKpc[1] - qFocusY,
      region.positionKpc[2] - qFocusZ,
    );
    const spanKpc = computeGalaxyRegionSpanKpc(region.hulls);
    const span: GalaxyKpcQuantity | undefined =
      spanKpc !== undefined ? { value: spanKpc, unit: 'kpc' } : undefined;

    items.push({
      id: region.id,
      slug: region.slug,
      name: region.name,
      kind: region.kind,
      reticleType: GALAXY_KIND_TO_RETICLE[region.kind],
      confidence: region.confidence,
      regime: region.regime,
      href: `/galaxy?focus=${encodeURIComponent(region.slug)}`,
      isFocused,
      isSelected: selectedSet.has(region.id) || selectedSet.has(region.slug),
      distanceFromFocus: { value: roundKpc(rawDist, 2), unit: 'kpc' },
      heliocentricDistance: { value: roundKpc(region.heliocentricDistanceKpc, 3), unit: 'kpc' },
      galactocentricRadius: { value: roundKpc(region.galactocentricRadiusKpc, 3), unit: 'kpc' },
      ...(span !== undefined ? { span } : {}),
    });
  }

  items.sort((a, b) => {
    const delta = a.distanceFromFocus.value - b.distanceFromFocus.value;
    if (delta !== 0) return delta;
    return a.name < b.name ? -1 : a.name > b.name ? 1 : 0;
  });

  return {
    scope: 'galaxy',
    focusPointKpc: [qFocusX, qFocusY, qFocusZ],
    apertureRadiusKpc: qApertureRadiusKpc,
    ...(matchedFocusedRegion
      ? { focusedRegionId: matchedFocusedRegion.id, focusedRegionName: matchedFocusedRegion.name }
      : focusedRegionId
        ? { focusedRegionId }
        : {}),
    ...(selectedRegionIds && selectedRegionIds.length > 0 ? { selectedEntityIds: selectedRegionIds } : {}),
    ...(hoveredRegionId !== undefined ? { hoveredEntityId: hoveredRegionId } : {}),
    regions: items,
  };
}
