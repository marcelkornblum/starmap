# Starmap Data Formats Reference

This document specifies the binary and compact JSON serialisation formats used for runtime assets in `public/data/`. All files are generated offline by the build pipeline (see [data-pipeline.md](../architecture/data-pipeline.md)); upstream sources are listed in [data-sources.md](./data-sources.md).

---

## 1. File Map & Envelopes

Runtime assets are content-hashed under `public/data/` (`<name>.<8-char-sha256>.<ext>`) and resolved at runtime via `public/data/manifest.json` (`src/data/dataManifestRepository.ts`):

| Logical Path Pattern | Format | Contents |
| :--- | :--- | :--- |
| `manifest.json` | JSON | `DataManifestFile`: `{ v, generatedAt, files }` mapping logical paths to 8-character SHA-256 content-hashed filenames. |
| `partitions/sector_<x>_<y>_<z>.bin` | Binary (`STAR`) | Spatial sector partitions of all stars within `100 pc` for zero-copy WebGL rendering. |
| `galaxy/macro-disc-density.bin` | Binary (`GALX` v3) | Macro Milky Way volumetric field (`256×256×24×4` `RGBA8` covering `[-10000, 26500] × [-19000, 19000] × [-1500, 1500]` pc). |
| `galaxy/local-tomography-density.bin` | Binary (`GALX` v3) | Local solar-neighbourhood ISM tomography field (`160×160×40×4` `RGBA8` covering `±3000 × ±3000 × ±750` pc). |
| `galaxy/shards/index.json` | JSON (`v: 2`) | `GalaxyShardsIndexManifest` (`GALAXY_SHARDS_INDEX_VERSION = 2`) indexing all `LOD 0/1/2` tile bounding boxes in pc, mesh/ellipsoid counts, and byte sizes. |
| `galaxy/shards/tile_<lod>_<ix>_<iy>[_<iz>].bin` | Binary (`GTIL` v3) | Multi-LOD volumetric hull tiles (`LOD 0`, `LOD 1`, `LOD 2`) in pc carrying Taubin-smoothed meshes, oriented ellipsoids, and precalculated `Uint16` entity flags / `reticleType` codes. |
| `summaries/sector_<x>_<y>_<z>.json` | JSON Envelope | Sector-grouped `ShardedBucketEnvelope<CompactSummaryNode>` shards for catalogued star systems. |
| `details/routing.json` | JSON | `DetailsRoutingIndex` (`{ v, k, s, d }`) mapping summary and detail IDs to sector indices or sentinel shards. |
| `details/sectors/sector_<x>_<y>_<z>.json` | JSON Envelope | Sector-co-located `CompactSystemManifest` records (`t: 'sys'`) for systems with planets, discs, or `mag <= 4`. |
| `details/structures/<0..z>.json` | JSON Envelope | 36-bucket modulo-FNV-1a dictionary shards (`t: 'str'`) for all `15,000+` galactic and ISM structures. |
| `details/sol-primary.json` | JSON Envelope | Primary Solar System bodies (`t: 'sol'`: Sun, planets, dwarf planets, major moons). |
| `details/sol-minor/<0..z>.json` | JSON Envelope | 36-bucket modulo-FNV-1a dictionary shards (`t: 'sol'`) for asteroids, PHAs, TNOs, and comets. |
| `overlays/layers/index.json`, `<layerId>.json`, `by-entity/<0..z>.json` | JSON Envelope | Dataset layers registry, per-layer manifests, and 36-bucket reverse entity annotation shards. |
| `search/startup.json` | JSON Envelope | Eager startup search tier ($\le 1.5\text{ MiB}$ / `1,572,864` B strict budget) covering priority targets and layers. |
| `search/{core,stars,planets,structures,minor-bodies,layers}.json` | JSON Envelope | Category-sharded search indices. |
| `search/galactic-catalog.<0..z>.json` | JSON Envelope | 36 prefix-bucketed search shards indexing the full deduplicated galactic and ISM structure catalogue. |
| `reference-baselines.json`, `guide-examples.json` | JSON | Precalculated metric baseline comparisons and interactive guide target examples. |

### JSON Envelopes

Sharded JSON files wrap their payload in a standard envelope:

```json
{
  "v": 1,
  "i": "0",
  "c": 671,
  "t": "2026-01-01T00:00:00.000Z",
  "d": { }
}
```

- `v`: Schema version (`COMPACT_SCHEMA_VERSION = 1`).
- `i`: Identifier or shard key (e.g. sector ID `'sector_+000_+000_+000'`, bucket `'0'`, or `'search-startup'`).
- `c`: Total record count.
- `t`: Deterministic ISO-8601 build timestamp (`SOURCE_DATE_EPOCH` or `data/seed/build-epoch.json`). Present on search envelopes and layer shards; omitted on `summaries/`, `details/sectors/`, `details/structures/`, `details/sol-primary`, and `details/sol-minor/` bucket envelopes.
- `d`: Payload. On sharded dictionaries (`summaries/`, `details/*`, `overlays/layers/by-entity/`), `d` is an object keyed by entity ID for $O(1)$ lookup `d[id]`. On search indices, `d` is an array.

---

## 2. Spatial Partitioning, Multi-LOD Tiles & Modulo-36 Sharding

Starmap combines spatial sectors, multi-LOD Galactic tiles, hybrid detail routing, and modulo-36/prefix bucketing to keep initial payloads bounded while supporting $O(1)$ entity resolution.

### 2.1 Spatial Sectors (`25 pc` cubes)
Space within `100 pc` is partitioned into uniform cubes of `25 pc` side length (`DEFAULT_SECTOR_SIZE_PC = 25` in [`src/utils/sectorMath.ts`](../../src/utils/sectorMath.ts)). Sector identifiers follow `sector_<+|-xxx>_<+|-yyy>_<+|-zzz>` (e.g. `sector_+000_+000_-025`), formatted via `formatSectorId(x, y, z)`. Both `partitions/*.bin`, `summaries/sector_*.json`, and `details/sectors/sector_*.json` share this spatial grid so star nodes and system manifests stay spatially co-located.

### 2.2 Multi-LOD Galactic Spatial Tiles (`LOD 0`, `LOD 1`, `LOD 2`)
Volumetric meshes and analytical ellipsoids in `galaxy/shards/` are partitioned across three hierarchical spatial tile tiers in Heliocentric Galactic J2000 parsecs (`scripts/pipeline/galaxyShards.ts`). Assignment is strictly size- and prominence-based (no per-consumer local-ISM LOD override):

| LOD | Tile Filename Pattern | Cell Dimensions | Membership Criteria |
| :---: | :--- | :--- | :--- |
| **LOD 0** | `tile_0_<ix>_<iy>.bin` | `4000 × 4000 pc` XY columns | Prominent structures (`characteristicRadiusPc >= 150`, `massSolar >= 5e5`, `memberCount >= 10_000`, or `memberCount >= 400 && characteristicRadiusPc >= 25`). Purely size-/prominence-based (no `isCanonicalSeed` override). |
| **LOD 1** | `tile_1_<ix>_<iy>.bin` | `1000 × 1000 pc` XY columns | Mid-scale structures not promoted to `LOD 0` with `25 <= characteristicRadiusPc < 150`. |
| **LOD 2** | `tile_2_<ix>_<iy>_<iz>.bin` | `250 × 250 × 250 pc` 3D cubes | Fine structures not promoted to `LOD 0` with `characteristicRadiusPc < 25` (including all 15 Redfield & Linsky 2008 CLIC clouds parsed with `\multicolumn` header expansion in `tarGzReader.ts`, `taurus-molecular-cloud`, `coalsack-nebula`, `orion-nebula`, and `zucker-ophiuchus-l1688`). |

### 2.3 Hybrid `details/routing.json` Dispatch & Modulo-36 Sharding
Non-spatial dictionaries (`details/structures/`, `details/sol-minor/`, `overlays/layers/by-entity/`) use 36 buckets (`0..9`, `a..z`) derived from the 32-bit FNV-1a hash of the entity ID:

$$\text{bucket} = (\text{fnv1a32}(\text{id}) \pmod{36})\text{.toString}(36)$$

Implemented as `getShardKey(id)` (`src/utils/compactDataCodec.ts`) and `getShardKeyFromHash(idHash)` (`src/utils/binarySectorCodec.ts`).

`details/routing.json` (`DetailsRoutingIndex`) enables deterministic dispatch across the hybrid directory layout (`scripts/pipeline/compactDataEncoder.ts`, `src/data/detailsRepository.ts`):
- `k`: Sorted array of active `sector_*` identifiers.
- `s`: Map of system ID $\rightarrow$ sector index into `k` (resolves `summaries/sector_<k[idx]>.json`).
- `d`: Map of detail ID $\rightarrow$ sector index `>= 0` (`details/sectors/sector_<k[idx]>.json`) or sentinel code:
  - `-1`: `details/sol-primary.json`
  - `-2`: non-bulk structure in `details/structures/<getShardKey(id)>.json`
  - `-3`: non-bulk minor body in `details/sol-minor/<getShardKey(id)>.json`
- Pipeline bulk-prefix rules live exclusively in `scripts/pipeline/bulkIdPrefixes.ts` (never in `src/`). Bulk structures and minor bodies omit entries from `routing.json`. At runtime, `detailsRepository` accepts `{ id, kind }` lookups directly; slug-only cold deep links resolve the shard lazily via `resolveColdLinkShardPath` (`src/data/detailsShardResolver.ts`): first checking `details/routing.json`, then `search/galactic-catalog.<bucket>.json` (for structures, `k === 5`), then `search/minor-bodies.json` (for minor bodies, routing `B === 1` to `details/sol-minor/<bucket>.json`).

### 2.4 Galactic Catalog Prefix Bucketing (`search/galactic-catalog.<bucket>.json`)
The `15,000+` deduplicated galactic and ISM structures are indexed into 36 prefix shards `search/galactic-catalog.<0..z>.<hash>.json` (`scripts/pipeline/searchIndexBuilder.ts`). Each entry is placed into the bucket(s) of the leading `[0-9a-z]` character of its normalised name, ID, and space-delimited aliases (`getGalacticCatalogPrefixBucket`). At runtime, `resolveGalacticCatalogBucketForQuery` (`src/data/galacticCatalogSearchRepository.ts`) waits until a normalised alphanumeric search query reaches at least **2 characters** (`MIN_GALACTIC_BUCKET_QUERY_LENGTH = 2`) before lazily fetching the corresponding `[0-9a-z]` bucket shard.

---

## 3. Binary Sector Partition Format (`STAR` v1 `.bin`)

Spatial partitions in `public/data/partitions/` are encoded as 16-byte aligned binary files designed for zero-copy WebGL buffer creation. Codec implementation lives in [`src/utils/binarySectorCodec.ts`](../../src/utils/binarySectorCodec.ts).

### 3.1 Header (28 bytes)

| Byte Offset | Type | Field | Description |
| :---: | :---: | :--- | :--- |
| `0x00 .. 0x03` | `Uint32` | `magic` | Magic identifier `0x52415453` (ASCII `'STAR'`, little-endian) |
| `0x04 .. 0x07` | `Uint32` | `version` | Format version (`1`) |
| `0x08 .. 0x0B` | `Uint32` | `count` | Number of star records in this sector ($N$) |
| `0x0C .. 0x0F` | `Float32` | `originX` | Sector minimum X coordinate in parsecs |
| `0x10 .. 0x13` | `Float32` | `originY` | Sector minimum Y coordinate in parsecs |
| `0x14 .. 0x17` | `Float32` | `originZ` | Sector minimum Z coordinate in parsecs |
| `0x18 .. 0x1B` | `Float32` | `sectorSize` | Side length in parsecs (`25.0`) |

### 3.2 Star Records ($N \times 16$ bytes)

Beginning immediately at byte offset 28 (`0x1C`), star records occupy 16 contiguous bytes each:

| Relative Offset | Type | Field | Description |
| :---: | :---: | :--- | :--- |
| `+0x00` | `Float32` | `x` | Galactic X coordinate in parsecs |
| `+0x04` | `Float32` | `y` | Galactic Y coordinate in parsecs |
| `+0x08` | `Float32` | `z` | Galactic Z coordinate in parsecs |
| `+0x0C` | `Uint32` | `idHash` | Deterministic 32-bit FNV-1a hash of the entity ID string |

There is no string table. Textual attributes and details are resolved on demand via `details/routing.json` or `summaries/sector_*.json` and `details/sectors/sector_*.json`.

### 3.3 Zero-Copy Buffer Construction

`decodeBinarySector(buffer)` in [`src/utils/binarySectorCodec.ts`](../../src/utils/binarySectorCodec.ts) creates typed array views directly over the `ArrayBuffer`:
- `positions`: `Float32Array` of length $3N$ passing directly to Three.js `BufferAttribute`.
- `ids`: `Uint32Array` of length $N$ providing instantaneous entity hit-testing and ID hash resolution.

---

## 4. `GALX` v3 3D Volumetric Field Format (`.bin`)

Dual-LOD volumetric density fields in `public/data/galaxy/` store `RGBA8` 3D voxel grids in Heliocentric Galactic J2000 parsecs. Codec implementation lives in [`src/utils/galaxyFieldCodec.ts`](../../src/utils/galaxyFieldCodec.ts). Decoders reject older versions (`version !== 3`).

### 4.1 Header (48 bytes, little-endian)

| Byte Offset | Type | Field | Description |
| :---: | :---: | :--- | :--- |
| `0x00 .. 0x03` | `Uint8[4]` | `magic` | ASCII `'GALX'` |
| `0x04 .. 0x05` | `Uint16` | `version` | Format version (`GALAXY_FIELD_VERSION = 3`) |
| `0x06` | `Uint8` | `channels` | Channel count (`GALAXY_FIELD_CHANNELS = 4`, `RGBA8`) |
| `0x07` | `Uint8` | `flags` | Bitmask (`1 << 0`: `SYMMETRIC_MIDPLANE`, `1 << 1`: `EMPIRICAL_INNER`) |
| `0x08 .. 0x09` | `Uint16` | `nx` | Voxel count along Galactic X |
| `0x0A .. 0x0B` | `Uint16` | `ny` | Voxel count along Galactic Y |
| `0x0C .. 0x0D` | `Uint16` | `nz` | Voxel count along Galactic Z |
| `0x0E .. 0x0F` | `Uint16` | `reserved` | Reserved (`0`) |
| `0x10 .. 0x13` | `Float32` | `xMin` | Minimum X bound in pc |
| `0x14 .. 0x17` | `Float32` | `xMax` | Maximum X bound in pc |
| `0x18 .. 0x1B` | `Float32` | `yMin` | Minimum Y bound in pc |
| `0x1C .. 0x1F` | `Float32` | `yMax` | Maximum Y bound in pc |
| `0x20 .. 0x23` | `Float32` | `zMin` | Minimum Z bound in pc |
| `0x24 .. 0x27` | `Float32` | `zMax` | Maximum Z bound in pc |
| `0x28 .. 0x2B` | `Uint32` | `payloadCrc32` | Unsigned IEEE 802.3 CRC32 (`0xEDB88320`) over voxel payload bytes |
| `0x2C .. 0x2F` | `Uint32` | `sourceDigestBitmask` | 13-bit empirical provenance mask (`ALL_EMPIRICAL_GALAXY_SOURCES_MASK = 0x1fff`) |

### 4.2 `RGBA8` Voxel Payload (`0x30 .. EOF`)

Voxels occupy `nx * ny * nz * 4` contiguous bytes indexed by `(ix + nx * (iy + ny * iz)) * 4 + channel`:
- **Channel 0 (`R` — `stars`):** Normalised stellar density (`0..255`).
- **Channel 1 (`G` — `clouds`):** Normalised dense gas and molecular cloud dust density (`0..255`).
- **Channel 2 (`B` — `cavities`):** Normalised evacuated superbubble cavity strength (`0..255`).
- **Channel 3 (`A` — `confidence`):** Observational certainty code: `0` (`empty`), `85` (`projected`), `170` (`candidate`), `255` (`confirmed`).

### 4.3 Canonical Grid Profiles

Runtime field bounds (`bounds: GalaxyFieldBounds`) are read directly from the decoded `GALX` header rather than duplicated as client defaults:

| Logical Asset | Dimensions (`nx × ny × nz × 4`) | Bounds (`pc`) | Payload + Header Size |
| :--- | :--- | :--- | :--- |
| `galaxy/macro-disc-density.bin` | `256 × 256 × 24 × 4` | `x: [-10000, 26500]`, `y: [-19000, 19000]`, `z: [-1500, 1500]` | `6,291,504` B |
| `galaxy/local-tomography-density.bin` | `160 × 160 × 40 × 4` | `x: [-3000, 3000]`, `y: [-3000, 3000]`, `z: [-750, 750]` | `4,096,048` B |

`decodeGalaxyField`, `sampleGalaxyFieldTrilinear`, and `extractMidplaneSlice` (`Z = 0` contour slice extraction) are implemented in [`src/utils/galaxyFieldCodec.ts`](../../src/utils/galaxyFieldCodec.ts).

---

## 5. `GTIL` v3 Multi-LOD Spatial Hull Tile Format (`.bin`)

Spatial hull tiles in `public/data/galaxy/shards/` store 4-byte-aligned Taubin-smoothed triangle meshes and 3D-oriented analytical ellipsoids in Heliocentric Galactic J2000 parsecs. Codec implementation lives in [`src/utils/galaxyTileCodec.ts`](../../src/utils/galaxyTileCodec.ts) and [`src/utils/galaxyTileCodecHelpers.ts`](../../src/utils/galaxyTileCodecHelpers.ts). Decoders reject older versions (`version !== 3`).

### 5.1 Header (24 bytes, little-endian)

| Byte Offset | Type | Field | Description |
| :---: | :---: | :--- | :--- |
| `0x00 .. 0x03` | `Uint8[4]` | `magic` | ASCII `'GTIL'` |
| `0x04 .. 0x05` | `Uint16` | `version` | Format version (`GALAXY_TILE_VERSION = 3`) |
| `0x06` | `Uint8` | `lod` | Tile LOD (`0`, `1`, or `2`) |
| `0x07` | `Uint8` | `flags` | Tile flags (`0`) |
| `0x08 .. 0x0B` | `Uint32` | `meshCount` | Number of sequential mesh blocks |
| `0x0C .. 0x0F` | `Uint32` | `ellipsoidCount` | Number of sequential analytical ellipsoid records |
| `0x10 .. 0x13` | `Uint32` | `payloadCrc32` | Unsigned IEEE 802.3 CRC32 over bytes `0x18 .. EOF` |
| `0x14 .. 0x17` | `Uint32` | `sourceDigestBitmask` | Empirical source provenance bitmask |

### 5.2 String Table & Entity Metadata Prefix

1. **String Table (`0x18 ..`):** `Uint32` `stringCount`, followed by `stringCount` × `Uint32` UTF-8 byte lengths, followed by raw UTF-8 string bytes, zero-padded to a 4-byte boundary.
2. **28-Byte Entity Metadata Prefix (`ENTITY_HEADER_BYTES = 28`):** Shared by every mesh block and ellipsoid record:
   - `+0x00` (`Uint32`): `entityIdIndex`
   - `+0x04` (`Uint32`): `nameIndex`
   - `+0x08` (`Uint8`): `kindCode` (`GalaxyHullKindCode` `0..6`)
   - `+0x09` (`Uint8`): `confidenceCode` (`85 | 170 | 255`)
   - `+0x0A .. +0x0B` (`Uint16`): packed `entityFlags` (`GTIL_RETICLE_TYPE_MASK = 0x00ff` for `StructureSymbolType` code `0..6`; bit `8` = `GTIL_ENTITY_FLAG_LANDMARK`; bit `9` = `GTIL_ENTITY_FLAG_RENDER_ELIGIBLE`; bits `10..15` reserved `0` and rejected on decode if set)
   - `+0x0C .. +0x0F` (`Float32`): `characteristicRadiusPc`
   - `+0x10 .. +0x1B` (`Float32[3]`): `center` (`[x, y, z]` in pc)

### 5.3 Mesh Blocks & Ellipsoid Records

- **Mesh Blocks (`meshCount` blocks, `MESH_HEADER_BYTES = 36`):**
  - `0x00 .. 0x1B`: 28-byte entity metadata prefix
  - `0x1C .. 0x1F` (`Uint32`): `vertexCount` ($\le 65,535$)
  - `0x20 .. 0x23` (`Uint32`): `indexCount` (multiple of 3)
  - `Float32[vertexCount * 3]`: `positions` (in pc)
  - `Float32[vertexCount * 3]`: `normals`
  - `Uint16[indexCount]`: triangle `indices`, zero-padded to a 4-byte boundary (`align4(indexCount * 2)`).
- **Analytical Ellipsoid Records (`ellipsoidCount` × `56` bytes, `ELLIPSOID_RECORD_BYTES = 56`):**
  - `0x00 .. 0x1B`: 28-byte entity metadata prefix
  - `0x1C .. 0x27` (`Float32[3]`): `semiAxes` in pc (clamped $\ge$ `GALAXY_TILE_MIN_SEMI_AXIS_PC = 0.1`)
  - `0x28 .. 0x37` (`Float32[4]`): unit `quaternion` (`[qx, qy, qz, qw]`)

### 5.4 `GalaxyHullKindCode`, `StructureSymbolType` Table & Unified Streaming Contract

| Code | Canonical `GalaxyHullKind` | Meaning |
| :---: | :--- | :--- |
| `0` | `'molecular-cloud'` | Molecular dust cloud complex |
| `1` | `'hii-region'` | Ionised H II region or nebula |
| `2` | `'cavity-bubble'` | Evacuated superbubble shell (e.g. Local Bubble) |
| `3` | `'supernova-remnant'` | Supernova remnant shell |
| `4` | `'stellar-cluster'` | Open cluster, globular cluster, or landmark hull |
| `5` | `'radcliffe-spine'` | Radcliffe Wave filament spine |
| `6` | `'local-ism-cloud'` | Local Interstellar Cloud (`CLIC`) envelope |

Shared `StructureSymbolType` low-byte codes (`0..6`, defined in [`src/types/galaxyShards.ts`](../../src/types/galaxyShards.ts)):

| Code | `StructureSymbolType` |
| :---: | :--- |
| `0` | `'stellar-cluster'` |
| `1` | `'ism'` |
| `2` | `'nebula'` |
| `3` | `'supernova-remnant'` |
| `4` | `'pulsar'` |
| `5` | `'black-hole'` |
| `6` | `'barycentre'` |

Both `/galaxy` and `/neighbourhood` consume `GTIL` v3 tiles directly in parsec data space via the single [`GalaxyTileStreamer`](../../src/services/galaxy/galaxyTileStreamer.ts) and [`GalaxyTileHullsLayer`](../../src/components/canvas/galaxy/GalaxyTileHullsLayer.tsx), differentiated strictly by [`TileHullsSceneConfig`](../../src/components/canvas/galaxy/tileHullsConfig.ts) (`GALAXY_TILE_HULLS_CONFIG` vs `NEIGHBOURHOOD_TILE_HULLS_CONFIG`). Near-focus tiles across every LOD are streamed for `/neighbourhood`, bounded by `maxSelectionRadiusPc`, `getMaxResidentTiles`, `MAX_NEIGHBOURHOOD_HULL_DRAW_CALLS = 4`, and an `80 pc` `GalaxySpatialHashGrid` (`NEIGHBOURHOOD_ISM_CELL_SIZE_PC = 80`).

---

## 6. Compact JSON Schemas & Codec Pointers

Runtime JSON schemas use single-character keys, packed numeric tuples, and bitmasks to minimise network payload and memory footprint. Universal default values are omitted. Canonical schemas and constants are defined strictly in TypeScript:

### 6.1 Schema Interfaces
- **Content-Hashed Asset Manifest:** `DataManifest` in [`src/data/dataManifestRepository.ts`](../../src/data/dataManifestRepository.ts) and `DataManifestFile` in [`scripts/pipeline/dataManifestWriter.ts`](../../scripts/pipeline/dataManifestWriter.ts).
- **Galaxy Spatial Tile Manifest:** `GalaxyShardsIndexManifest`, `GalaxyShardTileDescriptor` in [`src/types/galaxyShards.ts`](../../src/types/galaxyShards.ts).
- **System Summaries & Details:** `CompactSummaryNode`, `CompactSystemManifest`, `CompactStellarComponent`, `CompactExoplanet`, `CompactCircumstellarDisk`, `DetailsRoutingIndex` in [`src/utils/compactDataTypes.ts`](../../src/utils/compactDataTypes.ts).
- **Galactic Structures & Solar System Bodies:** `CompactGalacticStructure`, `CompactSolarSystemBody`, `CompactDetailRecord` in [`src/utils/compactDataTypes.ts`](../../src/utils/compactDataTypes.ts).
- **Search Indices:** `CompactSearchEntry`, `SearchSummaryTuple`, `SearchIndexEnvelope` in [`src/utils/compactDataTypes.ts`](../../src/utils/compactDataTypes.ts).
- **Dataset Layers & Annotations:** `DatasetLayerManifest` in [`src/types/datasetLayers.ts`](../../src/types/datasetLayers.ts); `CompactLayerManifest`, `CompactLayerEntry`, `CompactEntityAnnotation` in [`src/utils/datasetLayerTypes.ts`](../../src/utils/datasetLayerTypes.ts).

### 6.2 Encoders and Decoders
- **Compact Data Codec:** [`src/utils/compactDataCodec.ts`](../../src/utils/compactDataCodec.ts) and [`src/utils/compactEntityDecoder.ts`](../../src/utils/compactEntityDecoder.ts).
- **Galaxy Volumetric & Tile Codecs:** [`src/utils/galaxyFieldCodec.ts`](../../src/utils/galaxyFieldCodec.ts) and [`src/utils/galaxyTileCodec.ts`](../../src/utils/galaxyTileCodec.ts).
- **Dataset Layer Codec:** [`src/utils/datasetLayerCodec.ts`](../../src/utils/datasetLayerCodec.ts).
- **Pipeline Encoders:** [`scripts/pipeline/compactDataEncoder.ts`](../../scripts/pipeline/compactDataEncoder.ts), [`scripts/pipeline/compactEntityEncoder.ts`](../../scripts/pipeline/compactEntityEncoder.ts), [`scripts/pipeline/datasetLayerEncoder.ts`](../../scripts/pipeline/datasetLayerEncoder.ts), [`scripts/pipeline/dataManifestWriter.ts`](../../scripts/pipeline/dataManifestWriter.ts).

### 6.3 Numeric Tuples, Confidence Tiers & Constant Mappings
Bitmasks and enumeration codes are defined in [`src/utils/compactDataConstants.ts`](../../src/utils/compactDataConstants.ts) and [`src/types/astro.ts`](../../src/types/astro.ts):
- **3D Vectors:** `[x, y, z]` strictly in parsecs across all runtime contracts (including `GALX` v3, `GTIL` v3, and `shards/index.json` v2), `[vx, vy, vz]` in km/s.
- **Keplerian Orbit Tuple (`OrbitTuple`):** `[a, e, i, Ω, ω, M0, P]` ($a$ in AU, $e$ eccentricity, $i$ inclination in degrees, $\Omega$ longitude of ascending node in degrees, $\omega$ argument of periapsis in degrees, $M_0$ mean anomaly in degrees, $P$ period in Earth days).
- **Observational Confidence (`DataConfidence`):** `'confirmed' | 'candidate' | 'projected' | 'unverified'`, where `'projected'` denotes model-derived, extrapolated, or far-disc analytical values (`GV-008`). Mapped via `CONFIDENCE_TO_CODE` (`confirmed: 1`, `candidate: 2`, `projected: 3`, `unverified: 4` in JSON schemas; `255 / 170 / 85 / 0` in `GALX`/`GTIL` binary payloads).
- **Projected Attribute Flags:** `PROJECTED_SYSTEM_FLAGS` (`SPECT: 1`, `RADIAL_VELOCITY: 2`) and `PROJECTED_BODY_FLAGS` (`EQUILIBRIUM_TEMP: 1`, `MASS: 2`, `RADIUS: 4`, `ESI: 8`, `DIST: 16`).
- **Other Bitmasks & Classification Codes:** `PLANET_CENSUS_BITS`, `SYSTEM_TAG_BITS`, `SYSTEM_HAZARD_BITS`, `PLANET_HAZARD_BITS`, `STRUCTURE_TYPE_TO_CODE`, `SOLAR_CLASS_TO_CODE`, `DISCOVERY_METHOD_TO_CODE`, `PLANET_COMP_TO_CODE`, `DISK_KIND_TO_CODE`, `LAYER_KIND_TO_CODE`, `TARGET_TYPE_TO_CODE`.
