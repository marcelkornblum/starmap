import type { CelestialSymbolType } from '../../types/astro';
import { CELESTIAL_CLASSIFICATIONS, type CelestialClassification } from '../../types/spatial';
import { GalaxyHullKindCode } from '../../utils/galaxyTileCodec';

const ISM_HULL_SUBLABELS: ReadonlyMap<number, string> = new Map([
  [GalaxyHullKindCode.MolecularCloud, 'Molecular Cloud'],
  [GalaxyHullKindCode.HiiRegion, 'H II Region'],
  [GalaxyHullKindCode.CavityBubble, 'Superbubble Cavity'],
  [GalaxyHullKindCode.SupernovaRemnant, 'Supernova Remnant'],
  [GalaxyHullKindCode.StellarCluster, 'Stellar Cluster'],
  [GalaxyHullKindCode.RadcliffeSpine, 'Radcliffe Wave'],
  [GalaxyHullKindCode.LocalIsmCloud, 'Local ISM Cloud'],
]);

const CLASSIFICATION_CATEGORY_LABELS: ReadonlyMap<CelestialSymbolType, string> = new Map([
  ['star', 'Star System'],
  ['stellar-system', 'Star System'],
  ['multiple-system', 'Star System'],
  ['brown-dwarf', 'Star System'],
  ['white-dwarf', 'Star System'],
  ['stellar-cluster', 'Stellar Cluster'],
  ['supernova-remnant', 'Supernova Remnant'],
  ['nebula', 'Nebula'],
  ['ism', 'Interstellar Medium'],
  ['pulsar', 'Pulsar'],
  ['neutron-star', 'Neutron Star'],
  ['black-hole', 'Black Hole'],
  ['hazard', 'Relativistic Hazard'],
  ['barycentre', 'Spiral Arm / Landmark'],
]);

/** Default sublabel when an `'ism'` entity carries no recognised GTIL `kindCode`. */
export const DEFAULT_ISM_HULL_SUBLABEL = 'Interstellar Medium';

const VALID_CELESTIAL_CLASSIFICATIONS: ReadonlySet<string> = new Set<string>(
  CELESTIAL_CLASSIFICATIONS,
);

/** Resolves a human-readable sublabel for a GTIL `GalaxyHullKindCode` (consult only when `reticleType === 'ism'`). */
export function resolveIsmHullSublabel(kindCode: number | undefined): string | undefined {
  return kindCode !== undefined ? ISM_HULL_SUBLABELS.get(kindCode) : undefined;
}

/** Resolves the display category label from a stored `reticleType`, using `kindCode` strictly for `'ism'`. */
export function resolveClassificationCategoryLabel(
  reticleType: CelestialSymbolType,
  kindCode?: number,
  isLandmark?: boolean,
): string {
  if (isLandmark && reticleType === 'barycentre') {
    return 'Galactic Landmark';
  }
  if (reticleType === 'ism') {
    return resolveIsmHullSublabel(kindCode) ?? DEFAULT_ISM_HULL_SUBLABEL;
  }
  return CLASSIFICATION_CATEGORY_LABELS.get(reticleType) ?? 'Spiral Arm / Landmark';
}

/** Type guard verifying whether `value` is a valid `CelestialClassification`. */
export function isCelestialClassification(value: unknown): value is CelestialClassification {
  return typeof value === 'string' && VALID_CELESTIAL_CLASSIFICATIONS.has(value);
}

/** Returns `candidate` when it is a valid `CelestialClassification`, otherwise `fallback`. */
export function resolveCelestialClassification(
  candidate: unknown,
  fallback: CelestialClassification,
): CelestialClassification {
  return isCelestialClassification(candidate) ? candidate : fallback;
}
