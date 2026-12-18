/** Supported spatial tile level-of-detail tiers (0 = 4 kpc, 1 = 1 kpc, 2 = 250 pc). */
export type GalaxyTileLod = 0 | 1 | 2;

/** Axis-aligned 3D bounding box in Heliocentric Galactic J2000 kiloparsecs. */
export type GalaxyTileAabbKpc = readonly [
  xMin: number,
  yMin: number,
  zMin: number,
  xMax: number,
  yMax: number,
  zMax: number,
];

/** Spatial index entry describing a single GTIL binary hull tile shard. */
export interface GalaxyShardTileDescriptor {
  readonly tileId: string;
  readonly lod: GalaxyTileLod;
  readonly logicalPath: string;
  readonly boundsKpc: GalaxyTileAabbKpc;
  readonly meshCount: number;
  readonly ellipsoidCount: number;
  readonly byteLength: number;
}

/** Manifest indexing all LOD 0, LOD 1, and LOD 2 GTIL spatial hull shards. */
export interface GalaxyShardsIndexManifest {
  readonly v: number;
  readonly generatedAt: string;
  readonly sourceDigestBitmask: number;
  readonly totalEntities: number;
  readonly totalMeshes: number;
  readonly totalEllipsoids: number;
  readonly tiles: readonly GalaxyShardTileDescriptor[];
}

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

/** Checks whether an entity ID carries a deterministic galactic structure prefix. */
export function isBulkGalacticStructureId(id: string): boolean {
  return BULK_GALACTIC_STRUCTURE_PREFIXES.some((prefix) => id.startsWith(prefix));
}
