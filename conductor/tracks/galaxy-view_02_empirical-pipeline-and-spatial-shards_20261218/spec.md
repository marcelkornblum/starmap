# Specification: Empirical Pipeline, `GALX` v2 Fields & Multi-LOD Spatial Shards

## 1. Overview

Implement the unconditional empirical acquisition pipeline, pure TypeScript binary/catalogue decoders, two-regime `GALX` v2 dual-LOD 3D volumetric fields, Taubin-smoothed 3D mesh and analytical ellipsoid `LOD 0/1/2` spatial tile shards, deduplicated galactic entity catalogue (`>= 15,000` entries), hybrid spatial-sector + 36-bucket structure dossiers (`details/sectors/*.json`, `details/sol-primary.<hash>.json`, `details/sol-minor/<0..z>.<hash>.json`, `details/structures/<0..z>.<hash>.json`, `details/routing.<hash>.json`), tiered search shards (`startup.json <= 1.5 MiB` + lazy `galactic-catalog.<bucket>.<hash>.json`), deterministic CI fixtures, and client binary repositories per ratified decisions `GV-002`, `GV-004`, `GV-005`, `GV-008`, `GV-012`, and `GV-013` in [`decision-log.md`](../../initiatives/galaxy-view/decision-log.md).

All coordinates emit directly in **Heliocentric Galactic J2000 XYZ** (`kpc` in galaxy volumetric fields and `LOD 0/1/2` spatial indices, `pc` in `details/` and `search/` records, Sol at `[0, 0, 0]`, `+X` toward `Sgr A*` at `8.178 kpc`).

---

## 2. Scope

- **Empirical Acquisition & Checksum Verification**:
  - Register all 13 verified galaxy/ISM datasets in [`scripts/sources.config.ts`](../../../scripts/sources.config.ts) and migrate existing Layer 3 surveys (`Cantat-Gaudin 2020`, `Harris 2010`, `Green 2019`, `ATNF VII/189`, `Strasbourg-ESO V/84`, `OpenNGC`) to CfA VizieR primary endpoints (`%2B`-encoded `-out.all=1&-out.max=unlimited`) with CDS fallback.
  - Upgrade [`scripts/fetch-sources.ts`](../../../scripts/fetch-sources.ts) for streamed `.part` writes with atomic rename, MD5/SHA-256 checksum verification, `timeoutMs: 1_800_000` for datasets exceeding `100 MiB`, `User-Agent: StarmapDataPipeline/2.0 (https://github.com/marcel/starmap)`, and unconditional hard-fail exits (`process.exit(1)`) on any missing, corrupt, checksum-mismatched, or empty source.
- **Pure TypeScript Readers & Kinematic Distance Solver**:
  - Implement `scripts/pipeline/fitsReader.ts` (`PRIMARY` / `IMAGE` / `BINTABLE` multi-HDU FITS reader), `scripts/pipeline/votableReader.ts`, `scripts/pipeline/tarGzReader.ts`, and `scripts/pipeline/healpix.ts` (nested/ring angular lookup and radial shell sampling).
  - Implement Reid et al. (2019) rotation-curve kinematic `VLSR` distance derivation (`R0 = 8.15 kpc`, `Theta0 = 236 km/s`) in the WISE H II parser when `Dist` is blank.
- **`GALX` v2 Dual-LOD 3D Field Codec & Two-Regime Synthesis**:
  - Author `src/utils/galaxyFieldCodec.ts` (`GALX` v2 encode/decode, `48`-byte little-endian header, IEEE 802.3 CRC32 verification, `sourceDigestBitmask`, and Z-interpolated `extractMidplaneSlice()`).
  - Author `scripts/pipeline/galaxyModels.ts` (`Wegg 2015` triaxial bar, `Robin 2022` Besançon thin/thick discs + outer flare/warp, `Reid 2019` Table 2 spiral-arm loci) and `scripts/pipeline/galaxyField.ts` (two-regime `<= 5 kpc` empirical synthesis + `0–25 kpc` full-disc empirical splats + `3.5–5.5 kpc` smooth blend into `> 5 kpc` `A = 85` `'projected'` completion).
- **Taubin-Smoothed 3D Meshes, Analytical Ellipsoids & `LOD 0/1/2` Spatial Shards**:
  - Author `scripts/pipeline/galaxyMeshBuilder.ts` (isosurface extraction, Taubin surface smoothing, and edge-collapse decimation for `O'Neill 2024`, `Cahlon 2023`, and `Vergely`/`Edenhofer` shells), `src/utils/galaxyTileCodec.ts`, and `scripts/pipeline/galaxyShards.ts` emitting `public/data/galaxy/shards/index.<hash>.json` and `public/data/galaxy/shards/tile_<lod>_<ix>_<iy>[_<iz>].<hash>.bin`.
- **Deduplicated Catalogue, Hybrid Spatial-Sector + 36-Bucket Structure Dossiers & Tiered Search Shards**:
  - Cross-match and deduplicate all galactic surveys (`>= 15,000` unique entities), preserve `PR #124` spatial-sector star dossiers (`details/sectors/`, `details/sol-primary.<hash>.json`, `details/sol-minor/<0..z>.<hash>.json`, compact `details/routing.<hash>.json`), emit 36-bucket `public/data/details/structures/<0..z>.<hash>.json` shards for galactic/ISM dossiers, update [`src/data/detailsRepository.ts`](../../../src/data/detailsRepository.ts), and emit `public/data/search/startup.<hash>.json` (`<= 1.5 MiB`) plus prefix-bucketed `public/data/search/galactic-catalog.<bucket>.<hash>.json` (`0..z`).
  - Wire [`scripts/pipeline/dataManifestWriter.ts`](../../../scripts/pipeline/dataManifestWriter.ts), [`scripts/guards/budgets.json`](../../../scripts/guards/budgets.json), [`scripts/audit-guards.ts`](../../../scripts/audit-guards.ts), [`scripts/build-fixture-data.ts`](../../../scripts/build-fixture-data.ts), and client binary repositories (`src/data/galaxyRepository.ts`, `src/data/galaxyTileRepository.ts`).

---

## 3. Out of Scope

- `/galaxy` route registration, `MACRO_GALAXY_FRAME`, `CartographicHullMaterial`, `RelativeVolumetricLayer`, `OuterGalaxyContourLayer`, `GalaxyTileStreamer`, and `CrossScaleStageHost` transitions (Track 03).
- `<BodiesPanel scope="galaxy" />`, `<DetailsPanel />` `'galaxy-region'` variant, `searchCorpusHelpers.ts` non-star `extras` fix, Search `targetView: 'galaxy'` routing, and `'theoretical'` → `'projected'` UI/token cutover (Track 04).
- `/neighbourhood` ISM hull rendering (`FS-016`) (Track 05).
- Multi-viewport E2E baselines and `docs/` promotion (Track 06).

---

## 4. Functional Requirements

### 4.1 Unconditional Empirical Acquisition & Checksum Verification (`GV-012`)

[`scripts/sources.config.ts`](../../../scripts/sources.config.ts) registers all 13 verified galaxy/ISM upstream endpoints alongside existing Layer 3 surveys migrated to CfA VizieR primary + CDS fallback:

| Source ID | Primary Endpoint | Format & Size | Verified MD5 / Integrity Check |
| :--- | :--- | :--- | :--- |
| `ism-edenhofer-2024-1kpc` | `https://zenodo.org/api/records/10658339/files/mean_and_std_healpix.fits/content` | FITS (`3.25 GB`) | `md5:10c823a5fcf81b47b6e15530bcdf54dc` |
| `ism-edenhofer-2024-2kpc` | `https://zenodo.org/api/records/10658339/files/validation_with_less_data_but_2kpc_mean_and_std_healpix.fits/content` | FITS (`4.12 GB`) | `md5:0826b2f4cdfccad69bdc5e2d85bb4c54` |
| `ism-vergely-2022-3d-dust` | `https://zenodo.org/api/records/22129167/files/lallement_hpx7.vot/content` | VOTable (`28.3 MB`) | `md5:d03a4fbf22d778f3fb4e5437c032bc37` (`lallement_hpx7.vot`) |
| `ism-oneill-2024-local-bubble` | `https://dataverse.harvard.edu/api/access/datafile/8943783` | FITS (`138.4 MB`) | `md5:713c24265b5dc0f679b81399501e7ce4` |
| `ism-cahlon-2023-3d-clouds` | `https://dataverse.harvard.edu/api/access/datafile/7339962` & `https://dataverse.harvard.edu/api/access/datafile/7280031` | FITS (`17 KB` + `3.14 MB`) | `md5:b8223b4a3cec8fcda600c2cdaf19fc50` & `md5:3f5dc216edfba66983b84fb9e925335a` |
| `ism-konietzka-2024-radcliffe` | `https://dataverse.harvard.edu/api/access/datafile/8954305` & `https://dataverse.harvard.edu/api/access/datafile/7211929` | TSV (`47 KB` + `5 KB`) | `md5:a94482e6b07d90632546b3d7690dc9f5` & `md5:84254142b647e9bbef3af814184a1212` |
| `ism-zucker-2020-handbook` | `https://dataverse.harvard.edu/api/access/datafile/4361456` + CfA VizieR `J/A%2BA/633/A51/handbook` (`-out.all=1`) | Fixed-width / TSV (`56 KB`) | `md5:ef08c5035db746e8b2589773651b8eff` (`4361456`) |
| `ism-redfield-2008-clic` | `https://export.arxiv.org/src/0709.4480` | `tar.gz` (`660 KB`) | Non-empty Table 16 (`15` CLIC clouds) |
| `galaxy-gaia-dr3-star-grid` | `https://gea.esac.esa.int/tap-server/tap/sync` (fallback: `https://gaia.ari.uni-heidelberg.de/tap/sync`) | TAP ADQL | `parallax_over_error >= 5`, `parallax >= 0.2`, non-empty binned histogram |
| `galaxy-reid-2019-masers` | `https://vizier.cfa.harvard.edu/viz-bin/asu-tsv?-source=J/ApJ/885/131/table1&-out.all=1&-out.max=unlimited` | TSV | Non-empty HMSFR rows (`>= 150`) |
| `galaxy-miville-2017-co` | `https://vizier.cfa.harvard.edu/viz-bin/asu-tsv?-source=J/ApJ/834/57/table1&-out.all=1&-out.max=unlimited` | TSV | Non-empty rows (`~8,107` clouds) |
| `galaxy-anderson-2014-hii` | `https://vizier.cfa.harvard.edu/viz-bin/asu-tsv?-source=J/ApJS/212/1/wisecat&-out.all=1&-out.max=unlimited` | TSV | Non-empty rows with `Dist` or `VLSR` |
| `galaxy-chen-2020-clouds` | `https://vizier.cfa.harvard.edu/viz-bin/asu-tsv?-source=J/MNRAS/493/351/table1&-out.all=1&-out.max=unlimited` | TSV | Non-empty rows |

Acquisition rules enforced in [`scripts/fetch-sources.ts`](../../../scripts/fetch-sources.ts) and [`scripts/build-data.ts`](../../../scripts/build-data.ts):
- Stream response bodies directly to `<destPath>.part`, compute incremental MD5/SHA-256 digests (`DataSourceDefinition.expectedMd5` / `expectedSha256`), verify expected checksum and payload header (rejecting HTML/LFS error pages), and atomically rename `.part` to `<destPath>`.
- Apply `timeoutMs: 1_800_000` (`30 min`) when a source's declared size exceeds `100 MiB` (`104_857_600` B); send `User-Agent: StarmapDataPipeline/2.0 (https://github.com/marcel/starmap)`.
- Zero `optionalLargeVolumetric` flags and zero silent catch-and-skip fallbacks: any missing file, checksum mismatch, or empty table terminates `npm run data:fetch` or `npm run data:build` with exit code `1`.

### 4.2 Pure TypeScript Format Readers & Kinematic Distance Derivation

- **`scripts/pipeline/fitsReader.ts`**: Parses 2,880-byte FITS header blocks and data units for `PRIMARY`, `IMAGE` (`BITPIX` `8 / 16 / 32 / -32 / -64`), and `BINTABLE` (`TFORM` scalars and fixed vectors `rE`, `rD`, `rJ`, `rI`, `rK`, `rA`) with streaming buffer support for multi-gigabyte `Edenhofer 2024` cubes.
- **`scripts/pipeline/votableReader.ts` & `scripts/pipeline/tarGzReader.ts`**: Decode `lallement_hpx7.vot` (`TABLEDATA` / `BINARY2` streams) and extract Table 16 from `arXiv-0709.4480v1.tar.gz`.
- **`scripts/pipeline/healpix.ts`**: Implements `NESTED` and `RING` HEALPix pixel-to-direction `(l, b)` and inverse `(l, b)`-to-pixel indexing (`nside = 256` for Edenhofer, `nside = 128` for Lallement).
- **Anderson 2014 `VLSR` Fallback**: When `Dist` is blank in `wisecat`, solve kinematic distance using Reid et al. (2019) rotation parameters (`R0 = 8.15 kpc`, `Theta0 = 236 km/s`) with near/far disambiguation flags and assign `'candidate'` confidence (`A = 170`).

### 4.3 `GALX` v2 Dual-LOD 3D Field Contract (`src/utils/galaxyFieldCodec.ts`)

Both volumetric binary shards use a fixed `48`-byte little-endian header followed by tightly packed `RGBA8` `[stars, clouds, cavities, confidence]` voxels (`row-major` `x + nx * (y + ny * z)`):

*Exemplar binary header layout (`48` bytes little-endian):*

| Byte Offset | Type | Field | Contract Value |
| :--- | :--- | :--- | :--- |
| `0..3` | `char[4]` | `magic` | `"GALX"` (`0x47, 0x41, 0x4C, 0x58`) |
| `4..5` | `uint16` | `version` | `2` |
| `6` | `uint8` | `channels` | `4` (`RGBA8`) |
| `7` | `uint8` | `flags` | Bit `0`: exact midplane Z bounds; bit `1`: empirical inner fusion active |
| `8..13` | `uint16[3]` | `dims` | `[nx, ny, nz]` (`[256, 256, 24]` macro; `[160, 160, 40]` local) |
| `14..15` | `uint16` | `reserved` | `0` |
| `16..39` | `float32[6]` | `boundsKpc` | `[xMin, xMax, yMin, yMax, zMin, zMax]` |
| `40..43` | `uint32` | `payloadCrc32` | IEEE 802.3 CRC32 over `bytes[48..]` |
| `44..47` | `uint32` | `sourceDigestBitmask` | Bitmask recording every empirical dataset ingested during build |

Grid bounds and channel semantics:
- `public/data/galaxy/macro-disc-density.<hash>.bin`: `256 × 256 × 24 × 4` (`6,291,504` B raw), `x: [-10.0, 26.5]`, `y: [-19.0, 19.0]`, `z: [-1.5, 1.5]` kpc.
- `public/data/galaxy/local-tomography-density.<hash>.bin`: `160 × 160 × 40 × 4` (`4,096,048` B raw), `x: [-3.0, 3.0]`, `y: [-3.0, 3.0]`, `z: [-0.75, 0.75]` kpc.
- `RGBA8` channels: `R` = stellar density, `G` = molecular gas / dust cloud density, `B` = cavity / bubble evacuation mask, `A` = observational confidence (`255` = `confirmed`, `170` = `candidate`, `85` = `projected`, `0` = `empty`).
- `extractMidplaneSlice(field, width, height)` in `src/utils/galaxyFieldCodec.ts` bilinearly samples `X/Y` and linearly interpolates `Z = 0` across adjacent Z planes (`nz = 24` and `nz = 40` straddle `Z = 0` symmetrically) to produce `RGBA8` outer contour slice buffers with zero separate contour binary files.

### 4.4 Two-Regime Physical Synthesis (`GV-013`)

`scripts/pipeline/galaxyField.ts` and `scripts/pipeline/galaxyModels.ts` populate both `GALX` v2 grids with zero procedural `sin`/`cos` modulation and zero hardcoded cloud or void seed arrays:

1. **Empirical Inner Regime (`rSol <= 5 kpc`)**:
   - Sample `Edenhofer 2024` (`1.25 kpc` and `2.0 kpc`) and `Vergely 2022` (`lallement_hpx7.vot` 3D extinction inversion) into `G` (`clouds`), extract low-extinction pockets + `O'Neill 2024` Local Bubble shell interior into `B` (`cavities`), and accumulate `Gaia DR3` TAP 3D star-density bins into `R` (`stars`), assigning `A = 255` (`confirmed`) inside high-precision bounds (`<= 1.25 kpc` / high SNR) and `A = 170` (`candidate`) in outer empirical shells (`1.25–5.0 kpc`).
   - Splat full-disc `0–25 kpc` catalogues (`Reid 2019` masers at `A = 255`, `Miville-Deschênes 2017` CO clouds at `A = 170`, `Anderson 2014` WISE H II at `A = 170`, `Chen 2020` clouds at `A = 255`/`170`) across the entire grid with zero inner suppression inside `5 kpc`.
2. **Model-Completed Far-Disc Regime (`rSol > 5 kpc`)**:
   - Compute a smooth `smoothstep(3.5, 5.5, rSol)` blend weight transitioning from empirical density into `Wegg et al. (2015)` `27°` triaxial boxy/peanut Galactic Bar, `Robin et al. (2022)` Besançon thin/thick exponential discs + outer flare/warp, and `Reid et al. (2019)` Table 2 log-periodic spiral-arm ridges.
   - Where model completion supplies `R`/`G` without overlapping `Reid`/`Miville-Deschênes`/`Anderson` empirical splats, stamp `A = 85` (`projected`).

### 4.5 Taubin-Smoothed 3D Meshes, Analytical Ellipsoids & `LOD 0/1/2` Spatial Shards

- **3D Surface Extraction (`scripts/pipeline/galaxyMeshBuilder.ts`)**:
  - Extract closed triangle surfaces from `O'Neill 2024` Local Bubble (`>= 1,000` triangles), `Cahlon 2023` filtered 3D cloud volumes (`>= 40` distinct meshes), and `Vergely 2022` / `Edenhofer 2024` high-density dust/cavity isosurfaces.
  - Apply volume-preserving Taubin $\lambda|\mu$ smoothing and quadratic edge-collapse decimation per LOD tier, outputting outward-verified vertex positions, unit normals, and `uint16` triangle indices (`<= 65,535` vertices per `GTIL` mesh block).
- **Analytical 3D-Oriented Ellipsoids**:
  - Encode catalogue-only clouds and complexes (`Miville-Deschênes 2017`, `Anderson 2014`, `Chen 2020`, `Zucker 2020`, `Redfield 2008`) as `[centerKpc[3], semiAxesKpc[3], quaternion[4], classCode, confidenceCode, entityHash]` descriptors ready for `THREE.InstancedMesh` batching.
- **Multi-LOD Spatial Partitioning (`scripts/pipeline/galaxyShards.ts` & `src/utils/galaxyTileCodec.ts`)**:
  - Partition all meshes and ellipsoids across three spatial LOD grids:
    - **`LOD 0`**: `4 × 4 kpc` XY tiles (`r >= 150 pc` & canonical galactic landmarks).
    - **`LOD 1`**: `1 × 1 kpc` XY tiles (`25 <= r < 150 pc`).
    - **`LOD 2`**: `250 × 250 × 250 pc` 3D tiles (`r < 25 pc`, covering the Solar Neighbourhood continuity volume).
  - Emit `public/data/galaxy/shards/index.<hash>.json` (tile AABBs, byte offsets/manifest logical keys, LOD bounds, entity counts) and `public/data/galaxy/shards/tile_<lod>_<ix>_<iy>[_<iz>].<hash>.bin` using a compact little-endian `"GTIL"` binary tile codec (`src/utils/galaxyTileCodec.ts`).

*Exemplar `GTIL` tile header layout (`24` bytes little-endian):*

| Byte Offset | Type | Field | Contract Value |
| :--- | :--- | :--- | :--- |
| `0..3` | `char[4]` | `magic` | `"GTIL"` (`0x47, 0x54, 0x49, 0x4C`) |
| `4..5` | `uint16` | `version` | `1` |
| `6` | `uint8` | `lod` | `0`, `1`, or `2` |
| `7` | `uint8` | `flags` | Reserved (`0`) |
| `8..11` | `uint32` | `meshCount` | Number of `TaubinMeshBlock` entries |
| `12..15` | `uint32` | `ellipsoidCount` | Number of `OrientedEllipsoidRecord` entries |
| `16..19` | `uint32` | `payloadCrc32` | IEEE 802.3 CRC32 over `bytes[24..]` |
| `20..23` | `uint32` | `sourceDigestBitmask` | Source digest bitmask inherited from build |

### 4.6 Deduplicated Catalogue, Hybrid Spatial-Sector + 36-Bucket Structure Dossiers, Tiered Search & Client Repositories

- **Cross-Survey Deduplication**: Reconcile overlapping entries across `Miville-Deschênes`, `Anderson`, `Chen`, `Cahlon`, `Reid`, `Konietzka`, `Zucker`, `Redfield`, `data/seed/galactic-structures.json`, and Layer 3 surveys (`Cantat-Gaudin`, `Harris`, `Green`, `ATNF`, `Strasbourg-ESO`, `OpenNGC`), emitting `>= 15,000` unique galactic entities.
- **Hybrid Spatial-Sector + 36-Bucket Structure Dossiers (`GV-008`)**:
  - Preserve `PR #124` spatial-sector co-location for star manifests (`public/data/details/sectors/*.json`, `public/data/details/sol-primary.<hash>.json`, and `public/data/details/sol-minor/<0..z>.<hash>.json`) paired with compact `public/data/details/routing.<hash>.json`, and shard all `>= 15,000` galactic structures/regions into lazy 36-bucket `public/data/details/structures/<0..z>.<hash>.json` shards keyed by `getShardKey(id)` in [`src/data/detailsRepository.ts`](../../../src/data/detailsRepository.ts) and [`scripts/pipeline/compactDataEncoder.ts`](../../../scripts/pipeline/compactDataEncoder.ts).
- **Tiered Search Index (`GV-008`)**:
  - Keep `public/data/search/startup.<hash>.json` strictly `<= 1.5 MiB` (`1,572,864` B) containing curated landmarks, stars within `10 pc`, naked-eye stars, Solar System primaries, and layer targets.
  - Emit the full `>= 15,000`-entity galactic catalogue into lazy prefix-bucketed `public/data/search/galactic-catalog.<bucket>.<hash>.json` (`0..z`) shards.
- **Manifest, Budgets, Guardrails & Fixtures**:
  - Register `galaxy/*.bin`, `galaxy/shards/*`, `details/sectors/*.json`, `details/sol-primary.json`, `details/sol-minor/<0..z>.json`, `details/structures/<0..z>.json`, `details/routing.json`, and `search/galactic-catalog.<0..z>.json` in [`scripts/pipeline/dataManifestWriter.ts`](../../../scripts/pipeline/dataManifestWriter.ts).
  - Update [`scripts/guards/budgets.json`](../../../scripts/guards/budgets.json) (`data.maxTotalBytes` calibrated for empirical shards whilst retaining `maxStartupSearchBytes: 1_572_864`) and [`scripts/audit-guards.ts`](../../../scripts/audit-guards.ts) `G-literals` seed loading.
  - Isolate synthetic fixture shards (`GALX` v2 + `LOD 0/1/2` sample tiles + `galactic-catalog` sample buckets + hybrid `details/sectors/`, `details/sol-*`, `details/structures/<0..z>.json`, and `details/routing.json`) strictly inside [`scripts/build-fixture-data.ts`](../../../scripts/build-fixture-data.ts) (`npm run data:fixture`).
- **Client Binary Repositories**:
  - `src/data/galaxyRepository.ts`: fetches, verifies `GALX` v2 headers (`magic`, `version`, bounds, `payloadCrc32`), caches `macro-disc-density` and `local-tomography-density` decoded payloads, and exposes `extractMidplaneSlice()`.
  - `src/data/galaxyTileRepository.ts`: fetches `galaxy/shards/index.json` and streams binary `tile_<lod>_...bin` buffers through a bounded LRU cache (`BoundedLruCache`) via `resolveManifestDataUrl`.

---

## 5. Non-Functional Requirements

- **Hard-Fail Empirical Integrity**: `npm run data:fetch` and `npm run data:build` abort with exit code `1` on any missing file, checksum mismatch, or empty upstream dataset.
- **Deterministic Build Outputs**: `npm run data:build` and `npm run data:fixture` produce identical SHA-256 content hashes for identical inputs (`resolveBuildTimestampIso()`, zero `new Date()` / `Date.now()` in `scripts/pipeline/`).
- **Bundle & Payload Discipline**: `public/data/search/startup.<hash>.json` remains `<= 1.5 MiB`; `/galaxy` initial boot transfer (`macro-disc-density` + `shards/index` + initial `LOD 0` tiles) remains `<= 1.5 MiB` gzipped; `npm run audit:budgets` passes with zero orphan files.

---

## 6. Acceptance Criteria

1. `npm run data:fetch` downloads and verifies MD5/SHA-256 digests across all 13 empirical endpoints and Layer 3 surveys using streamed `.part` writes, `timeoutMs: 1_800_000` for `> 100 MiB` files, and `User-Agent: StarmapDataPipeline/2.0 (https://github.com/marcel/starmap)`.
2. `npm run data:build` emits valid `GALX` v2 `macro-disc-density.<hash>.bin` (`256×256×24×4`) and `local-tomography-density.<hash>.bin` (`160×160×40×4`) with non-zero `sourceDigestBitmask` verifying every empirical source, valid IEEE 802.3 CRC32s, and zero procedural `sin`/`cos` modulation or hardcoded cloud/void seed arrays.
3. Offline mesh and shard builders emit `O'Neill 2024` Local Bubble (`>= 1,000` triangles), `Cahlon 2023` 3D clouds (`>= 40` distinct meshes), analytical oriented ellipsoids, and `LOD 0/1/2` spatial tiles indexed by `public/data/galaxy/shards/index.<hash>.json`.
4. Cross-survey deduplication produces `>= 15,000` unique galactic entities sharded into lazy 36-bucket `public/data/details/structures/<0..z>.<hash>.json` dossiers (alongside `details/sectors/*.json`, `details/sol-primary.<hash>.json`, `details/sol-minor/<0..z>.<hash>.json`, and `details/routing.<hash>.json`) and lazy `public/data/search/galactic-catalog.<bucket>.<hash>.json` shards whilst `public/data/search/startup.<hash>.json` remains `<= 1.5 MiB` (`1,572,864` B).
5. `npm run data:fixture` builds deterministic synthetic fixture shards without touching `data/raw/`, and `src/data/galaxyRepository.ts`, `src/data/galaxyTileRepository.ts`, and `src/data/detailsRepository.ts` pass colocated unit tests, `npm run check`, `npm run build`, and `npm run test:coverage`.
