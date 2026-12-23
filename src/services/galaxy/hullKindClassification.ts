import type { CelestialClassification } from '../../types/spatial';
import { GalaxyHullKindCode } from '../../utils/galaxyTileCodec';

/** Canonical 3D/2D reticle classification and human-readable category label for a GTIL `kindCode`. */
export interface HullKindClassificationResolution {
  readonly reticleType: CelestialClassification;
  readonly categoryLabel: string;
}

const HULL_KIND_CLASSIFICATION_MAP: ReadonlyMap<number, HullKindClassificationResolution> = new Map([
  [GalaxyHullKindCode.MolecularCloud, { reticleType: 'nebula', categoryLabel: 'Molecular Cloud' }],
  [GalaxyHullKindCode.HiiRegion, { reticleType: 'nebula', categoryLabel: 'H II Region' }],
  [GalaxyHullKindCode.CavityBubble, { reticleType: 'ism', categoryLabel: 'Superbubble Cavity' }],
  [GalaxyHullKindCode.SupernovaRemnant, { reticleType: 'supernova-remnant', categoryLabel: 'Supernova Remnant' }],
  [GalaxyHullKindCode.StellarCluster, { reticleType: 'stellar-cluster', categoryLabel: 'Stellar Cluster' }],
  [GalaxyHullKindCode.RadcliffeSpine, { reticleType: 'ism', categoryLabel: 'Radcliffe Wave' }],
  [GalaxyHullKindCode.LocalIsmCloud, { reticleType: 'ism', categoryLabel: 'Local ISM Cloud' }],
]);

/** Default ISM classification fallback when a volumetric hull carries an unrecognised `kindCode`. */
export const DEFAULT_ISM_HULL_CLASSIFICATION: HullKindClassificationResolution = {
  reticleType: 'ism',
  categoryLabel: 'Interstellar Medium',
};

const VALID_CELESTIAL_CLASSIFICATIONS: ReadonlySet<string> = new Set<CelestialClassification>([
  'star',
  'white-dwarf',
  'brown-dwarf',
  'neutron-star',
  'black-hole',
  'stellar-system',
  'hazard',
  'barycentre',
  'stellar-cluster',
  'construct',
  'ism',
  'nebula',
  'supernova-remnant',
  'terrestrial',
  'super-earth',
  'ice-giant',
  'gas-giant',
]);

/** Resolves a GTIL `GalaxyHullKindCode` to its canonical reticle classification and category label, if mapped. */
export function resolveHullKindClassification(
  kindCode: number | undefined,
): HullKindClassificationResolution | undefined {
  return kindCode !== undefined ? HULL_KIND_CLASSIFICATION_MAP.get(kindCode) : undefined;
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
