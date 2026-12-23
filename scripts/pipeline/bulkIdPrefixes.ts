import type { GalacticStructureRecord, SolarSystemBodyRecord } from '../../src/types/astroStructures';

/** Deterministic ID prefixes emitted for sharded galactic and ISM structures. */
export const BULK_GALACTIC_STRUCTURE_PREFIXES = [
  'co-miville-',
  'hii-wise-',
  'cloud-chen-',
  'cloud-cahlon-',
  'maser-reid-',
  'clic-',
  'radcliffe-',
  'zucker-',
  'cluster-',
  'globular-',
  'pulsar-',
  'snr-',
  'pne-',
  'ngc-',
] as const;

/** Deterministic ID prefixes emitted for bulk MPC minor bodies in sol-minor shards. */
export const MINOR_BODY_INFERRED_PREFIXES = ['pha-', 'distant-', 'comet-'] as const;

/** Checks whether an entity ID carries a deterministic galactic structure prefix. */
export function isBulkGalacticStructureId(id: string): boolean {
  return BULK_GALACTIC_STRUCTURE_PREFIXES.some((prefix) => id.startsWith(prefix));
}

/** Checks whether a solar system body ID carries a bulk MPC minor-body prefix. */
export function isBulkMinorBodyId(id: string): boolean {
  return MINOR_BODY_INFERRED_PREFIXES.some((prefix) => id.startsWith(prefix));
}

/** Determines whether a solar system body belongs in the core search index. */
export function isCoreSearchMinorBody(body: SolarSystemBodyRecord): boolean {
  if (body.isCoreSearch !== undefined) {
    return body.isCoreSearch;
  }
  return !isBulkMinorBodyId(body.id);
}

/** Determines whether a galactic structure belongs in the core search index. */
export function isCoreSearchStructure(struct: GalacticStructureRecord): boolean {
  const isCuratedStructure = !isBulkGalacticStructureId(struct.id);
  return (
    isCuratedStructure ||
    struct.type === 'DeepSkyLandmark' ||
    struct.designations.some((d) => d.startsWith('M ') || /^M\d+$/i.test(d)) ||
    struct.dist <= 200
  );
}
