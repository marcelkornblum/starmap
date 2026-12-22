/** Shards index manifest schema version for pc-space GTIL v2 tiles. */
export const GALAXY_SHARDS_INDEX_VERSION = 2;

/** Supported spatial tile level-of-detail tiers (0 = 4000 pc, 1 = 1000 pc, 2 = 250 pc). */
export type GalaxyTileLod = 0 | 1 | 2;

/** Canonical symbol types emitted for galactic structures and GTIL entities. */
export const STRUCTURE_SYMBOL_TYPES = [
  'stellar-cluster',
  'ism',
  'nebula',
  'supernova-remnant',
  'pulsar',
  'black-hole',
  'barycentre',
  'neutron-star',
] as const;

export type StructureSymbolType = (typeof STRUCTURE_SYMBOL_TYPES)[number];

/** Low-byte mask storing the GTIL per-entity `StructureSymbolType` code. */
export const GTIL_RETICLE_TYPE_MASK = 0x00ff;

/** GTIL per-entity flag bit marking curated/landmark structures. */
export const GTIL_ENTITY_FLAG_LANDMARK = 1 << 8;

/** GTIL per-entity flag bit marking structures eligible for volumetric rendering. */
export const GTIL_ENTITY_FLAG_RENDER_ELIGIBLE = 1 << 9;

/** Maximum ellipsoid semi-axis (pc) eligible for volumetric hull rendering. */
export const MAX_RENDERABLE_ELLIPSOID_SEMI_AXIS_PC = 450;

const STRUCTURE_SYMBOL_SET: ReadonlySet<string> = new Set<string>(STRUCTURE_SYMBOL_TYPES);

const STRUCTURE_RETICLE_TO_CODE: Readonly<Record<StructureSymbolType, number>> = {
  'stellar-cluster': 0,
  ism: 1,
  nebula: 2,
  'supernova-remnant': 3,
  pulsar: 4,
  'black-hole': 5,
  barycentre: 6,
  'neutron-star': 7,
};

/** Checks whether an unknown value is a canonical `StructureSymbolType`. */
export function isStructureSymbolType(value: unknown): value is StructureSymbolType {
  return typeof value === 'string' && STRUCTURE_SYMBOL_SET.has(value);
}

/** Encodes a `StructureSymbolType` into its GTIL low-byte code. */
export function structureReticleTypeToCode(type: StructureSymbolType): number {
  return STRUCTURE_RETICLE_TO_CODE[type];
}

/** Decodes a GTIL low-byte code into its canonical `StructureSymbolType`. */
export function codeToStructureReticleType(code: number): StructureSymbolType {
  const symbol = STRUCTURE_SYMBOL_TYPES[code];
  if (!Number.isInteger(code) || symbol === undefined) {
    throw new Error(`Unknown GTIL reticleType code: ${code}`);
  }
  return symbol;
}

/** Axis-aligned 3D bounding box in Heliocentric Galactic J2000 parsecs. */
export type GalaxyTileAabb = readonly [
  xMin: number,
  yMin: number,
  zMin: number,
  xMax: number,
  yMax: number,
  zMax: number,
];

/** Spatial index entry describing a single GTIL v2 binary hull tile shard. */
export interface GalaxyShardTileDescriptor {
  readonly tileId: string;
  readonly lod: GalaxyTileLod;
  readonly logicalPath: string;
  readonly bounds: GalaxyTileAabb;
  readonly meshCount: number;
  readonly ellipsoidCount: number;
  readonly byteLength: number;
}

/** Manifest indexing all LOD 0, LOD 1, and LOD 2 GTIL v2 spatial hull shards. */
export interface GalaxyShardsIndexManifest {
  readonly v: number;
  readonly generatedAt: string;
  readonly sourceDigestBitmask: number;
  readonly totalEntities: number;
  readonly totalMeshes: number;
  readonly totalEllipsoids: number;
  readonly tiles: readonly GalaxyShardTileDescriptor[];
}
