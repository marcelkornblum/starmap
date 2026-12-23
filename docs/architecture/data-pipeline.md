# Data Pipeline Architecture

Starmap's runtime assets are produced by a deterministic, offline Node.js pipeline (`tsx`). The browser loads only precalculated, content-hashed files under `public/data/` via `manifest.json`; it never reads raw catalogues. File layouts, envelopes, and codecs are specified in [data-formats.md](../reference/data-formats.md); upstream sources are listed in [data-sources.md](../reference/data-sources.md).

---

## 1. Flow

```mermaid
flowchart TD
    Fetch["scripts/fetch-sources.ts\n(MD5/SHA-256 & minBytes checks)"]
    Raw["data/raw/*, data/hygdata_v3.csv\n(gitignored empirical surveys)"]
    Seed["data/seed/*.json\n(committed seeds + build-epoch.json)"]
    Layers["content/layers\n(LAYER_MANIFESTS)"]
    Build["scripts/build-data.ts\n→ pipeline/gaiaPipeline.ts"]
    Fixture["scripts/build-fixture-data.ts\n(fixtureMode: tests/fixtures/pipeline-raw/)"]
    GalField["pipeline/surveys/* + geometry/*\n→ galaxyField.ts + galaxyShards.ts"]
    Writer["pipeline/gaiaArtifactWriter.ts\n(in-memory staging + dataManifestWriter.ts)"]
    Out["public/data/* + manifest.json"]
    Precompress["scripts/precompress-dist-data.ts\n(dist/data/*.br Brotli sidecars)"]

    Fetch --> Raw
    Raw --> Build
    Raw --> GalField
    Seed --> Build
    Seed --> Fixture
    Layers --> Writer
    Build --> Writer
    Fixture --> Writer
    GalField --> Writer
    Writer --> Out
    Out --> Precompress
```

`npm run data:pipeline` runs `data:fetch` then `data:build`. `npm run data:refresh` forces a re-fetch, refreshes the build epoch, and rebuilds.

---

## 2. Entry Points

| Script | NPM Command | Role |
| :--- | :--- | :--- |
| `scripts/fetch-sources.ts` | `npm run data:fetch` | Walks `DATA_SOURCES_REGISTRY` (`scripts/sources.config.ts`) for enabled sources. Streams downloads to `.part` temporary files with atomic rename, HTML/LFS/TAP error rejection, `minBytes` floors, MD5/SHA-256 checksum verification, `1,800,000 ms` (`30 min`) timeout for payloads $> 100\text{ MiB}$, and exponential backoff retries (`500 ms` base). Verifies `declarative-seed` sources against `data/seed/`. `--refresh-epoch` rewrites `data/seed/build-epoch.json`. |
| `scripts/build-data.ts` | `npm run data:build` | Production CLI wrapper around `buildGaiaDataPipeline`. Requires all 13 empirical galaxy/ISM surveys (`ALL_EMPIRICAL_GALAXY_SOURCES_MASK = 0x1fff`) and emits `public/data/` + `manifest.json`. Output directories default to `public/data/{partitions,overlays,summaries,details,search}` and may be overridden via environment variables (`DATA_DIR`, `PARTITIONS_DIR`, `OVERLAYS_DIR`, `SUMMARIES_DIR`, `DETAILS_DIR`, `SEARCH_DIR`, `GCNS_GZ`, `OUTPUT_JSON`, `WRITE_STARS_JSON=1`). |
| `scripts/build-fixture-data.ts` | `npm run data:fixture` | Isolated deterministic test-fixture builder (`fixtureMode: true`). Reads exclusively from committed `tests/fixtures/pipeline-raw/` slices and `data/seed/`, producing small synthetic `GALX` v3 and `GTIL` v2 galaxy shards via `scripts/pipeline/fixtures/syntheticGalaxyFixtures.ts` without touching `data/raw/`. Supports `--if-missing` and `--data-dir`. |
| `scripts/precompress-dist-data.ts` | `npm run data:precompress` | Recursively compresses all `.json` and `.bin` artefacts in `dist/data/` into `.br` Brotli sidecars (quality `6`) while retaining the original uncompressed files. |

---

## 3. Pipeline Modules (`scripts/pipeline/`)

| Module | Responsibility |
| :--- | :--- |
| `types.ts` | Pipeline option, summary, and cross-match types (`BuildPipelineOptions`, `PipelineSummary`). |
| `csvParser.ts`, `astroTextParsers.ts` | Synchronous/streaming CSV parsing, VizieR ASU TSV parsing, and sexagesimal coordinate parsers. |
| `fitsReader.ts` | Streaming/chunked FITS `PRIMARY`, `IMAGE`, and `BINTABLE` parser for multi-gigabyte dust and shell cubes. |
| `votableReader.ts` | VOTable XML / `TABLEDATA` / `BINARY2` parser (`Vergely-Lallement 2022`). |
| `tarGzReader.ts` | Gzipped tar archive reader (`Redfield & Linsky 2008` CLIC). |
| `healpix.ts` | `NEST` and `RING` HEALPix indexing, angular conversions, and Galactic Cartesian transforms. |
| `galacticKinematics.ts` | Galactic rotation-curve kinematic distance solver from `v_LSR`. |
| `seedCatalogs.ts` | Loads `data/seed/*.json` and resolves the deterministic build timestamp (`resolveBuildTimestampIso`). |
| `hygCrossMatch.ts` | Loads HYG v3 and IAU proper names; matches Gaia sources to HYG; derives Gaia 3D space velocities. |
| `exoplanets.ts`, `exoplanetCatalogParsers.ts`, `exoplanetHosts.ts`, `standaloneExoHostIngest.ts` | Merges OEC, NASA Exoplanet Archive, and Exoplanet.eu tables; matches planets to host stars; classifies planets and derives habitability and census fields. |
| `solAndSummary.ts`, `gaiaSeedIngest.ts` | Builds the Sol manifest, ingests the RECONS 10 pc supplement, matches circumstellar discs, and derives summary nodes. |
| `galacticStructures.ts` | Loads curated seed structures merged with Cantat-Gaudin, Harris, Green, ATNF, HASH/Strasbourg-ESO, and OpenNGC catalogues. |
| `bulkIdPrefixes.ts` | Pipeline-only bulk ID prefix definitions (`BULK_GALACTIC_STRUCTURE_PREFIXES`, minor body prefixes) omitted from `details/routing.json`. |
| `geometry/` | Generic mesh kernels: `meshTopology.ts`, `marchingCubes.ts`, `taubinSmoothing.ts`, `qemDecimation.ts`, and `primitives.ts`. |
| `surveys/` | One typed adapter per empirical dataset (`anderson2014WiseHii`, `cahlon2023`, `chen2020Clouds`, `edenhofer2024`, `gaiaDr3StarGrid`, `konietzka2024`, `miville2017Co`, `oneill2024`, `redfield2008`, `reid2019Masers`, `vergelyLallement2022`, `zucker2020`) plus `surveyPaths.ts` and `surveyParserUtils.ts`. |
| `fixtures/` | Isolated synthetic fixture generation (`syntheticGalaxyFixtures.ts`) for `fixtureMode: true` (`npm run data:fixture`). |
| `galaxyModels.ts`, `galaxyField.ts` | Two-regime volumetric synthesis (`<= 2 kpc`–`3.5 kpc` empirical ISM/Gaia tomography vs `<= 25 kpc` continuous Reid 2019 spiral-arm & Galactic Bar models) outputting `GALX` v3 `macro-disc-density` and `local-tomography-density` in pc. |
| `galaxyShards.ts` | Consolidates and deduplicates `15,000+` galactic/ISM entities, enforces empirical integrity gates, precalculates `reticleType` / `isLandmark` / render eligibility, and partitions hulls purely by size/prominence across `LOD 0/1/2` `GTIL` v2 tiles in pc. |
| `solarBodies.ts` | Builds Solar System bodies from the seed plus MPC distant, PHA, and comet tables. |
| `systemNomenclature.ts`, `multiStarConsolidation.ts` | Name-key helpers, alias merging, and consolidation of physical multiples into single system nodes. |
| `compactDataEncoder.ts`, `compactEntityEncoder.ts` | Encodes compact summaries, hybrid `details/sectors/`, `details/sol-primary`, `details/sol-minor/`, `details/structures/`, and `details/routing.json`. |
| `datasetLayerEncoder.ts`, `datasetLayerSearchBuilder.ts` | Encodes dataset layers (`overlays/layers/`) and 36-bucket reverse entity annotations. |
| `searchIndexBuilder.ts`, `searchEntryIndexers.ts`, `solarSearchIndexer.ts` | Builds `search/startup.json`, category shards, and 36 prefix-bucketed `search/galactic-catalog.<0..z>.json` shards. |
| `guideAndBaselinesEmitter.ts` | Emits `reference-baselines.json` and `guide-examples.json`. |
| `dataManifestWriter.ts` | Cleans stale artefacts (`cleanStaleDataArtifacts`) and hashes active shards into `public/data/manifest.json` (`writeHashedDataManifest`). |
| `gaiaPipeline.ts`, `gaiaArtifactWriter.ts` | Top-level orchestrator and atomic staging writer for every `public/data/` artefact. |

Shared constants and maths live in `src/config/galacticConstants.ts` (Rank 1: Galactic Centre distance `8178 pc`, disc radius and margins, `PC_PER_KPC`, `DEG_TO_RAD`, `GALACTIC_UP`, confidence codes) and `src/utils/` (`astroCoordinates.ts`, `sectorMath.ts`, `astroHazards.ts`, `planetaryPhysics.ts`, `astroPrecalculation.ts` incl. `resolveStructureReticleType`, `nomenclature.ts`, `starNaming.ts`), imported by the pipeline so build-time and runtime agree.

---

## 4. Outputs (`public/data/`)

All exported star positions, 3D space velocity vectors (`vx`, `vy`, `vz`), and Layer 3 galactic/ISM structures use **Heliocentric Galactic J2000 Cartesian** coordinates (`+X` $\rightarrow$ `Sgr A*`, `+Y` $\rightarrow$ `l = 90°`, `+Z` $\rightarrow$ NGP). Active runtime files carry an 8-character SHA-256 content hash (`<name>.<hash>.<ext>`) indexed in `manifest.json`:

| Logical Path | Content |
| :--- | :--- |
| `manifest.json` | Content-hashed logical-to-physical asset map (`DataManifestFile`). |
| `partitions/sector_<x>_<y>_<z>.bin` | Binary `STAR` v1 star positions per `25 pc` sector (all stars $\le 100\text{ pc}$, including uncatalogued). |
| `galaxy/macro-disc-density.bin` | `GALX` v3 macro Milky Way field (`256×256×24×4` `RGBA8`, `x: [-10000, 26500]`, `y: [-19000, 19000]`, `z: [-1500, 1500]` pc). |
| `galaxy/local-tomography-density.bin` | `GALX` v3 local ISM tomography field (`160×160×40×4` `RGBA8`, `±3000 × ±3000 × ±750` pc). |
| `galaxy/shards/index.json` | Manifest (`v: 2`) indexing all `LOD 0` (`4000×4000 pc`), `LOD 1` (`1000×1000 pc`), and `LOD 2` (`250×250×250 pc`) `GTIL` v2 shards in pc. |
| `galaxy/shards/tile_<lod>_<ix>_<iy>[_<iz>].bin` | `GTIL` v2 volumetric hull meshes and analytical ellipsoids in pc with packed `reticleType`, `isLandmark`, and render-eligible flags. |
| `summaries/sector_<x>_<y>_<z>.json` | Sector-grouped dictionary shards of `CompactSummaryNode` records (catalogued systems). |
| `details/routing.json` | Compact `DetailsRoutingIndex` (`{ v, k, s, d }`) mapping entity IDs to sectors or sentinel shards. |
| `details/sectors/sector_<x>_<y>_<z>.json` | Sector-co-located `CompactSystemManifest` records (`t: 'sys'`). |
| `details/structures/<0..z>.json` | 36-bucket dictionary shards of `CompactGalacticStructure` dossiers (`t: 'str'`). |
| `details/sol-primary.json`, `details/sol-minor/<0..z>.json` | Primary Solar System bodies and 36-bucket minor body shards (`t: 'sol'`). |
| `overlays/layers/index.json`, `<layerId>.json`, `by-entity/<0..z>.json` | Dataset layers and 36-bucket reverse entity annotation shards. |
| `search/startup.json` | Eager startup search shard ($\le 1.5\text{ MiB}$). |
| `search/{core,stars,planets,structures,minor-bodies,layers}.json` | Category search indices. |
| `search/galactic-catalog.<0..z>.json` | 36 prefix-bucketed search shards for `15,000+` deduplicated galactic/ISM structures. |
| `reference-baselines.json`, `guide-examples.json` | Reference metric baselines and interactive guide target examples. |

---

## 5. Two-Regime Galaxy Synthesis, Staging & Hard-Fail Invariants

### 5.1 Two-Regime Volumetric Synthesis (`<= 2 kpc` Empirical vs `<= 25 kpc` Macro Disc)
`scripts/pipeline/galaxyField.ts` synthesises both `GALX` v3 grids in pc across two seamlessly blended regimes without inner suppression or synthetic procedural modulation:
- **Inner Empirical Regime ($\le 2\text{ kpc}$–$3.5\text{ kpc}$ ISM / $\le 5\text{ kpc}$ Gaia DR3):** Combines `Edenhofer 2024` (`1.25 kpc` and `2.0 kpc` HEALPix dust cubes), `Vergely 2022` (`lallement_hpx7.vot`), `O'Neill 2024` Local Bubble shell, inverted-extinction cavities, `Cahlon 2023`, `Konietzka 2024` Radcliffe Wave, `Zucker 2020`, `Redfield 2008` CLIC, and `Gaia DR3` 3D star-density bins, encoded with `confirmed` (`A = 255`) or `candidate` (`A = 170`) confidence.
- **Outer & Continuous Milky Way Disc ($\le 25\text{ kpc}$):** Evaluates continuous `Reid 2019` Table 2 VLBI-maser-fitted spiral-arm ridges and the `27°` Galactic Bar (`galaxyModels.ts`) overlaid with `Reid 2019` masers, `Miville-Deschênes 2017` CO clouds, `Anderson 2014` WISE H II regions, and `Chen 2020` clouds, tagging far-side model extrapolations `projected` (`A = 85`).

### 5.2 Atomic In-Memory Staging & Hard-Fail Semantics
`gaiaArtifactWriter.ts` enforces fail-closed invariants in production (`npm run data:build`):
1. **In-Memory Staging Before Cleanup:** Volumetric fields, structure consolidation, spatial shards, hybrid summaries/details, and search indices are fully generated and validated in memory **before** `cleanStaleDataArtifacts()` removes prior `public/data/` outputs.
2. **Complete Empirical Provenance Gate:** `buildEmpiricalGalaxyFields()` must record `sourceDigestBitmask === ALL_EMPIRICAL_GALAXY_SOURCES_MASK` (`0x1fff`, all 13 empirical surveys). Missing, corrupt, or truncated inputs cause an immediate non-zero exit with zero silent synthetic fallbacks.
3. **Empirical Consolidation Gates:** `consolidateGalacticAndIsmCatalog()` asserts $\ge 1,000$ Local Bubble mesh triangles, $\ge 40$ Cahlon 2023 3D cloud meshes, and $\ge 15,000$ deduplicated galactic/ISM structures.
4. **Startup Search Budget Gate:** `search/startup.json` must remain $\le 1,572,864$ bytes (`1.5 MiB`).
5. **Isolated Fixture Mode:** Synthetic galaxy/ISM data is strictly isolated to `fixtureMode: true` via `npm run data:fixture` (`scripts/build-fixture-data.ts`).

### 5.3 Inclusion Rules & Reproducibility
- **Sector Partitions:** Every ingested star $\le 100\text{ pc}$, grouped by `formatSectorId(x, y, z)` (`25 pc` cubes).
- **Catalogued Summaries & Search:** Systems with a HYG match, distance $\le 10\text{ pc}$, `V <= 6.5`, or a matched planet.
- **System Manifests (`details/sectors/`):** Catalogued systems with planets, matched circumstellar discs, or `mag <= 4.0`; Sol and RECONS supplements are always included.
- **Build Epoch & Inputs:** Timestamps resolve strictly from `overrideEpoch` $>$ `SOURCE_DATE_EPOCH` $>$ `data/seed/build-epoch.json`. `data/seed/` is committed; `data/raw/` and `data/hygdata_v3.csv` are gitignored.
- **Budget Auditing (`npm run audit:budgets`):** [`scripts/audit-budgets.ts`](../../scripts/audit-budgets.ts) enforces [`scripts/guards/budgets.json`](../../scripts/guards/budgets.json) against `public/data/` (`manifest.json` consistency, zero orphan files, `maxTotalBytes = 94,371,840` B, `maxStartupSearchBytes = 1,572,864` B) and `dist/` bundle limits (`--bundle`).

---

## 6. Precalculated Attributes & Retired Artefacts

Runtime UI and services read derived attributes directly from decoded data rather than computing them: planet composition counts, habitable-candidate flags, planet census and system tag bitmasks, hazard masks, canonical `reticleType` (via `resolveStructureReticleType`), `isLandmark`, render-eligible flags, `parentBodyId` hierarchy, and `DataConfidence` (`confirmed`, `candidate`, `projected`, `unverified`). Bit assignments live in [`src/utils/compactDataConstants.ts`](../../src/utils/compactDataConstants.ts) and [`src/types/galaxyShards.ts`](../../src/types/galaxyShards.ts).

The unsharded `public/data/stars.json` is retired from `public/data/`. `build-data.ts` emits the intermediate star list to `data/stars.json` only when `WRITE_STARS_JSON=1` is set; the browser never fetches it.
