# Specification: Galaxy Binary Data Contract & Baseline Offline Pipeline

## 1. Overview

Lock the production binary 3D field format, region catalogue schema, deterministic offline pipeline stage, CI fixture builder, `manifest.json` registration, data budget update, and lazy client repository under `public/data/galaxy/` per ratified decisions `GV-001`, `GV-004`, `GV-005`, `GV-007`, `GV-009`, and `GV-011` in [`decision-log.md`](../../initiatives/galaxy-view/decision-log.md).

Track 02 consumes Track 01's already-aligned Heliocentric Galactic J2000 XYZ Layer 3 catalogues and seed data cleanly at `1 kpc = 1,000 pc` (zero cross-frame conversion hacks), populating both unattenuated dual-LOD `RGBA8` 3D density fields offline from the Gaia-calibrated parametric Milky Way disc/bar/arms model alongside `Cantat-Gaudin`, `Harris`, `OpenNGC`, deduplicated `data/seed/galactic-structures.json`, and curated macro seed data (`data/seed/galaxy-regions.json`). Downstream Tracks 03 and 04 consume these precalculated shards with zero throwaway client density code, and Track 05 upgrades `scripts/pipeline/galaxyField.ts` to empirical 3D tomography without changing any client binary contract.

## 2. Scope

- Shared TypeScript data contracts in `src/types/galaxyField.ts`, including 1:N `hulls?: readonly GalaxyRegionHull[]` per `GalaxyRegionRecord`.
- Binary 3D field codec (`src/utils/galaxyFieldCodec.ts`) supporting 56-byte little-endian header encoding/decoding, strict validation, mandatory Z-interpolated `Z=0` midplane slice extraction (`extractMidplaneSlice()`), and zero-allocation trilinear CPU density sampling (`sampleGalaxyFieldTrilinear()`).
- Curated macro region seed catalogue in `data/seed/galaxy-regions.json` (spiral arms, Galactic Bar / `Sgr A*`, dense gas/molecular clouds, superbubble cavities, Sol anchor with `diveTargetRoute: '/neighbourhood?center=sol'`, 1:N `hulls[]` on multi-segment filaments such as `radcliffe-wave` → `radcliffe-north` + `radcliffe-south`, pruned canonical `landing` and `solarQuadrant` camera presets, provenance, and `confirmed` / `candidate` / `projected` confidence tiers), deduplicated against Track 01's Galactic-aligned `data/seed/galactic-structures.json`.
- Offline generator stage (`scripts/pipeline/galaxyField.ts`) integrated into `scripts/build-data.ts` / `scripts/pipeline/gaiaArtifactWriter.ts` and `scripts/build-fixture-data.ts`, consuming Track 01's Galactic-aligned outputs at `1 kpc = 1,000 pc` and emitting unattenuated `RGBA8` fields with volumetric `bubbleRim` explicitly dropped (`GV-001`).
- Manifest registration (`SHARD_SUBDIRS` in `scripts/pipeline/dataManifestWriter.ts`), `data/seed/galaxy-regions.json` registration in `loadEntityCatalog` inside `scripts/audit-guards.ts` (`G-literals`), `scripts/guards/budgets.json` `data.maxTotalBytes` bump from the `~50.96 MiB` baseline raw total to `60 MiB` (`62,914,560` B), and enforcement of a `<= 1.2 MiB` gzipped `/galaxy` shard transfer cap.
- Lazy client binary/JSON repository (`src/data/galaxyRepository.ts`) resolving content-hashed URLs via `manifest.json` with promise deduplication and in-memory caching.

## 3. Out of Scope

- `/galaxy` route, `SpatialScale`/`SpatialUnit` extension, `MACRO_GALAXY_FRAME`, shared hull materials, volumetric/contour shaders, and 3D scene rendering (Track 03).
- `<BodiesPanel scope="galaxy" />` sphere–ellipsoid listing, `<DetailsPanel />` macro dossiers, `'theoretical'` → `'projected'` confidence cutover, and Search `structures` indexing (Track 04).
- Upstream empirical 3D dust/maser/CO survey ingestion (`Vergely`, `Edenhofer`, `Reid`, `Miville-Deschênes`, `Zucker/O'Neill`, WISE H II) in `scripts/pipeline/galaxyField.ts` (Track 05).
- Neighbourhood-scale volumetric ISM rendering (`FS-016`) in `NeighbourhoodScene.tsx` (Track 06).

## 4. Functional Requirements

### 4.1 Binary 3D Field Format (`GalaxyFieldBinaryHeader` + Unattenuated `RGBA8` Payload)
- **Header (`56` bytes, little-endian)**:
  - `magic` (`Uint32`): `0x47414C58` (`'GALX'`)
  - `version` (`Uint16`): `1`
  - `channels` (`Uint16`): `4`
  - `nx`, `ny`, `nz` (`Uint16` × 3)
  - `flags` (`Uint16`): `0`
  - `boundsMin` (`Float32` × 3): `[xMin, yMin, zMin]` in heliocentric `GALACTIC_FRAME` kpc (`+X` toward `Sgr A*` at `8.18 kpc`, `+Y` along $l = 90^\circ$, `+Z` North Galactic Pole, Sol at `[0, 0, 0]`)
  - `boundsMax` (`Float32` × 3): `[xMax, yMax, zMax]` in heliocentric kpc
  - `channelScales` (`Float32` × 4): multipliers carried in the header (read as `uChannelScales` in Track 03) mapping `[0..1]` normalised `Uint8` channels back to physical amplitude without hardcoding client scale constants.
- **Unattenuated Voxel Payload (`nx * ny * nz * 4` bytes, `Uint8Array`, Z-major `((z * ny + y) * nx + x) * 4`)**:
  - `R`: `armDisc` (`baseDisc + arms` pre-void, excluding `bar` for zero bar bleed and unattenuated by cavities so Track 03 performs single-pass shader cavity carving without double void attenuation)
  - `G`: `barDensity` (triaxial Galactic Bar & core)
  - `B`: `gasDensity` (dense gas / molecular clouds)
  - `A`: `bubbleVoid` (evacuated superbubble cavity fraction)
  - Volumetric `bubbleRim` is explicitly omitted per `GV-001` (cavities rely on hatched hulls and outer `Z=0` contours).
- **Production Shards (`npm run data:build`)**:
  - `public/data/galaxy/disc-density.bin`: `256 × 256 × 24 × 4` + 56 B (`6,291,512` B, `~6.29 MB` raw), `x: [-10, 26.5]`, `y: [-19, 19]`, `z: [-1.5, 1.5]` kpc — symmetrically enclosing `Sgr A*` at `8.18 + 16.5 = 24.68 kpc` and the outer contour fade at `25.78 kpc`.
  - `public/data/galaxy/local-cavity-density.bin`: `128 × 128 × 32 × 4` + 56 B (`2,097,208` B, `~2.10 MB` raw), `x: [-2.0, 2.0]`, `y: [-2.0, 2.0]`, `z: [-0.8, 0.8]` kpc (`~31.25 pc` XY / `50 pc` Z voxels preserving resolution for Track 05 local empirical tomography).
- **Fixture Shards (`npm run data:fixture`)**:
  - Same header and schema at compact resolution (`32 × 32 × 8` and `16 × 16 × 8`, `< 45 KB` combined) emitted deterministically without external network fetches.
- **Midplane Contours (`extractMidplaneSlice()`)**:
  - Slices `Z=0` directly from decoded 3D field buffers (zero redundant contour binary files) using **mandatory Z-interpolation** between the bracketing Z planes straddling `z = 0` (`zGrid` surrounding `nz / 2`) so even-`nz` grids (`24`, `32`) suffer zero half-voxel vertical offset.

### 4.2 Region Catalogue (`public/data/galaxy/regions.json` & `data/seed/galaxy-regions.json`)
- Versioned compact JSON (`{ v: 1, frameMeta, presets, regions }`):
  - `frameMeta`: `originId`, `galacticCenterKpc`, `discOuterCutoffKpc`.
  - `presets`: pruned strictly to the two canonical viewpoints (`GV-009`): `landing` and `solarQuadrant` (`target: [0.4, 0.2, 0]`, `distance: 10.5`, `azimuth: 24°`, `elevation: 34°`).
  - `regions[]`: typed `GalaxyRegionRecord` entries carrying `id`, `slug`, `name`, `kind` (`'origin' | 'arm' | 'bar' | 'cloud' | 'bubble' | 'landmark'`), `positionKpc`, optional 1:N `hulls?: readonly GalaxyRegionHull[]` (supporting multi-ellipsoid filaments such as `radcliffe-wave` → `radcliffe-north` + `radcliffe-south`, each carrying `id`, `positionKpc` / offset, `semiAxesKpc`, `yawDeg`, `renderHull`), precalculated `galactocentricRadiusKpc` and `heliocentricDistanceKpc`, `confidence` (`'confirmed' | 'candidate' | 'projected'`), `regime` (`'empirical' | 'radio-kinematic' | 'parametric'`), `provenance`, `summary`, and optional `diveTargetRoute` (`'/neighbourhood?center=sol'` on Sol).
  - Deduplicate `sagittarius-a-star` and `local-bubble` against Track 01's Galactic-aligned `data/seed/galactic-structures.json` with consistent coordinates and single authoritative metadata ownership.
  - `scripts/pipeline/galaxyField.ts` consumes Track 01's Heliocentric Galactic J2000 XYZ Layer 3 / seed data at `1 kpc = 1,000 pc`.

### 4.3 Manifest, `G-literals`, Budgets & Client Repository
- `scripts/pipeline/dataManifestWriter.ts` includes `'galaxy'` in `SHARD_SUBDIRS` so all `public/data/galaxy/*` files receive 8-char SHA-256 content hashes in `public/data/manifest.json`.
- `scripts/audit-guards.ts` adds `data/seed/galaxy-regions.json` to `loadEntityCatalog` so `G-literals` enforces zero hardcoded galactic region names or coordinates in `src/`.
- `scripts/guards/budgets.json` raises `data.maxTotalBytes` from the `~50.96 MiB` baseline raw payload to `62914560` (`60 MiB`), and enforces a `<= 1.2 MiB` gzipped `/galaxy` shard transfer cap across `disc-density.bin`, `local-cavity-density.bin`, and `regions.json`.
- `src/data/galaxyRepository.ts` lazily fetches `galaxy/disc-density.bin`, `galaxy/local-cavity-density.bin`, and `galaxy/regions.json` via `manifest.json`, deduplicating concurrent requests and caching decoded results cleanly.

## 5. Non-Functional Requirements

- **Zero hardcoded entities in `src/`**: All region names, slugs, ellipsoids, presets, and provenance live in `data/seed/galaxy-regions.json` and generated shards (`audit:guards` `G-literals` clean, enforced via `loadEntityCatalog`).
- **Zero-allocation hot-path sampling**: `sampleGalaxyFieldTrilinear()` writes into a caller-supplied mutable output object/tuple with zero per-call object allocations.
- **Deterministic builds**: Identical inputs produce byte-identical binary and JSON shards and identical SHA-256 manifest hashes.
- **Bundle & transfer discipline**: No `galaxyRepository` or `galaxyFieldCodec` imports on the application entry chunk (`audit:bundle` stays `< 30 KB` JS gzip), and combined `/galaxy` shard transfer size remains `<= 1.2 MiB` gzipped.

## 6. Acceptance Criteria

1. `npm run data:build` emits hashed `galaxy/disc-density.*.bin` (`256×256×24`, `x: [-10, 26.5]`, `y: [-19, 19]`, `z: [-1.5, 1.5]` kpc), `galaxy/local-cavity-density.*.bin` (`128×128×32`, `x: [-2.0, 2.0]`, `y: [-2.0, 2.0]`, `z: [-0.8, 0.8]` kpc), and `galaxy/regions.*.json` registered in `public/data/manifest.json`, with combined `/galaxy` gzipped transfer `<= 1.2 MiB`.
2. `npm run data:fixture` emits compact valid shards offline in milliseconds and passes manifest/orphan and `audit:budgets` (`60 MiB` raw ceiling) checks.
3. Unit tests cover binary round-trip encoding/decoding, `channelScales` header parsing, corrupt header/length rejection, Z-interpolated `extractMidplaneSlice()`, zero-allocation trilinear sampling accuracy, 1:N `hulls[]` schema/seed validation, Sol `diveTargetRoute: '/neighbourhood?center=sol'`, pruned presets (`landing`, `solarQuadrant`), pipeline generation at `1 kpc = 1,000 pc`, manifest contract, and repository caching/deduplication/error paths.
4. `npm run check` (`lint`, `typecheck`, `audit:guards` including `data/seed/galaxy-regions.json` in `G-literals`, `audit:ui`, `audit:r3f`, `audit:budgets`), `npm run build`, `npm run audit:bundle`, and `npm run test:coverage` all pass with zero new suppressions.
