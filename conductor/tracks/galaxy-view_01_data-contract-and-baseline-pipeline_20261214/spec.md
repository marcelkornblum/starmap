# Specification: Galaxy Binary Data Contract & Baseline Offline Pipeline

## 1. Overview

Lock the production binary 3D field format, region catalogue schema, deterministic offline pipeline stage, CI fixture builder, `manifest.json` registration, data budget update, and lazy client repository under `public/data/galaxy/` per ratified decisions `GV-004` and `GV-005` in [`decision-log.md`](../../initiatives/galaxy-view/decision-log.md).

Track 01 populates both binary 3D density fields offline from the Gaia-calibrated parametric Milky Way disc/bar/arms model plus existing Layer 3 catalogues (`Cantat-Gaudin`, `Harris`, `OpenNGC`, `data/seed/galactic-structures.json`) and curated macro seed data (`data/seed/galaxy-regions.json`). Downstream Tracks 02 and 03 consume these precalculated shards with zero throwaway client density code, and Track 04 upgrades the offline field generator to empirical 3D tomography without changing any client binary contract.

## 2. Scope

- Shared TypeScript data contracts in `src/types/galaxyField.ts`.
- Binary 3D field codec (`src/utils/galaxyFieldCodec.ts`) supporting header encoding/decoding, strict validation, `Z=0` midplane slice extraction, and zero-allocation trilinear CPU density sampling (for `uBaselineDensity`).
- Curated macro region seed catalogue in `data/seed/galaxy-regions.json` (spiral arms, Galactic Bar / `Sgr A*`, dense gas/molecular clouds, superbubble cavities, Sol anchor, camera presets, provenance, and `confirmed` / `candidate` / `projected` confidence tiers).
- Offline generator stage (`scripts/pipeline/galaxyField.ts`) integrated into `scripts/build-data.ts` / `scripts/pipeline/gaiaArtifactWriter.ts` and `scripts/build-fixture-data.ts`.
- Manifest registration (`SHARD_SUBDIRS` in `scripts/pipeline/dataManifestWriter.ts`) and `scripts/guards/budgets.json` `data.maxTotalBytes` bump from `50 MiB` to `60 MiB` (`62,914,560` B).
- Lazy client binary/JSON repository (`src/data/galaxyRepository.ts`) resolving content-hashed URLs via `manifest.json` with promise deduplication and in-memory caching.

## 3. Out of Scope

- `/galaxy` route, `SpatialScale`/`SpatialUnit` extension, `MACRO_GALAXY_FRAME`, 3D shaders, and scene rendering (Track 02).
- `<BodiesPanel scope="galaxy" />`, `<DetailsPanel />` macro dossiers, confidence badge CSS alignment, and Search integration (Track 03).
- Upstream empirical 3D dust/maser/CO survey ingestion (`Vergely`, `Edenhofer`, `Reid`, `Miville-Deschênes`, `Zucker/O'Neill`, WISE H II) (Track 04).
- Neighbourhood-scale volumetric ISM rendering (`FS-016`) (Track 05).

## 4. Functional Requirements

### 4.1 Binary 3D Field Format (`GalaxyFieldBinaryHeader` + `RGBA8` Payload)
- **Header (`48` bytes, little-endian)**:
  - `magic` (`Uint32`): `0x47414C58` (`'GALX'`)
  - `version` (`Uint16`): `1`
  - `channels` (`Uint16`): `4`
  - `nx`, `ny`, `nz` (`Uint16` × 3)
  - `flags` (`Uint16`): `0`
  - `boundsMin` (`Float32` × 3): `[xMin, yMin, zMin]` in heliocentric `GALACTIC_FRAME` kpc (`+X` toward `Sgr A*` at `8.18 kpc`, `+Y` along $l = 90^\circ$, `+Z` North Galactic Pole, Sol at `[0, 0, 0]`)
  - `boundsMax` (`Float32` × 3): `[xMax, yMax, zMax]` in heliocentric kpc
  - `channelScales` (`Float32` × 4): `[1.4, 1.4, 1.4, 1.0]` multipliers mapping `[0..1]` normalised uint8 channels back to physical amplitude
- **Voxel Payload (`nx * ny * nz * 4` bytes, `Uint8Array`, Z-major `((z * ny + y) * nx + x) * 4`)**:
  - `R`: `armDisc` (stellar disc + spiral arms excluding bar core)
  - `G`: `barDensity` (triaxial Galactic Bar & core)
  - `B`: `gasDensity` (dense gas / molecular clouds)
  - `A`: `bubbleVoid` (evacuated superbubble cavity fraction)
- **Production Shards (`npm run data:build`)**:
  - `public/data/galaxy/disc-density.bin`: `256 × 256 × 24 × 4` + 48 B (`6,291,504` B), `x: [-10, 22]`, `y: [-17, 17]`, `z: [-1.5, 1.5]` kpc.
  - `public/data/galaxy/local-cavity-density.bin`: `128 × 128 × 32 × 4` + 48 B (`2,097,200` B), `x: [-3.6, 3.6]`, `y: [-3.6, 3.6]`, `z: [-0.8, 0.8]` kpc.
- **Fixture Shards (`npm run data:fixture`)**:
  - Same header and schema at compact resolution (`32 × 32 × 8` and `16 × 16 × 8`, `< 45 KB` combined) emitted deterministically without external network fetches.
- **Midplane Contours**: `extractMidplaneSlice()` slices `Z=0` directly from the decoded 3D field buffers (zero redundant contour binary files).

### 4.2 Region Catalogue (`public/data/galaxy/regions.json`)
- Versioned compact JSON (`{ v: 1, frameMeta, presets, regions }`):
  - `frameMeta`: `originId`, `galacticCenterKpc`, `discOuterCutoffKpc`.
  - `presets`: canonical macro camera viewpoints (`disc-overview`, `solar-quadrant`, `local-cavity`, `galactic-core`, `edge-profile`).
  - `regions[]`: typed records carrying `id`, `slug`, `name`, `kind` (`'origin' | 'arm' | 'bar' | 'cloud' | 'bubble' | 'landmark'`), `positionKpc`, optional `semiAxesKpc` / `yawDeg` / `renderHull` (for Track 02 analytical hulls and Track 03 sphere–ellipsoid aperture tests), precalculated `galactocentricRadiusKpc` and `heliocentricDistanceKpc`, `confidence` (`'confirmed' | 'candidate' | 'projected'`), `regime` (`'empirical' | 'radio-kinematic' | 'parametric'`), `provenance`, `summary`, and optional `diveTargetRoute` (`'/neighbourhood'` on Sol).

### 4.3 Manifest, Budgets & Client Repository
- `scripts/pipeline/dataManifestWriter.ts` includes `'galaxy'` in `SHARD_SUBDIRS` so all `public/data/galaxy/*` files receive 8-char SHA-256 content hashes in `public/data/manifest.json`.
- `scripts/guards/budgets.json` raises `data.maxTotalBytes` to `62914560` (`60 MiB`).
- `src/data/galaxyRepository.ts` lazily fetches `galaxy/disc-density.bin`, `galaxy/local-cavity-density.bin`, and `galaxy/regions.json` via `manifest.json`, deduplicating concurrent requests and caching decoded results cleanly.

## 5. Non-Functional Requirements

- **Zero hardcoded entities in `src/`**: All region names, positions, ellipsoids, presets, and provenance live in `data/seed/galaxy-regions.json` and generated shards (`audit:guards` `G-literals` clean).
- **Zero-allocation hot-path sampling**: `sampleGalaxyFieldTrilinear()` writes into a caller-supplied mutable output object/tuple with zero per-call object allocations.
- **Deterministic builds**: Identical inputs produce byte-identical binary and JSON shards and identical SHA-256 manifest hashes.
- **Bundle neutrality**: No `galaxyRepository` or `galaxyFieldCodec` imports on the application entry chunk (`audit:bundle` stays `< 30 KB` JS gzip).

## 6. Acceptance Criteria

1. `npm run data:build` emits hashed `galaxy/disc-density.*.bin` (`256×256×24`), `galaxy/local-cavity-density.*.bin` (`128×128×32`), and `galaxy/regions.*.json` registered in `public/data/manifest.json`.
2. `npm run data:fixture` emits compact valid shards offline in milliseconds and passes manifest/orphan checks.
3. Unit tests cover binary round-trip encoding/decoding, corrupt header/length rejection, `Z=0` midplane extraction, trilinear sampling accuracy, pipeline generation, manifest contract, and repository caching/deduplication/error paths.
4. `npm run check` (`lint`, `typecheck`, `audit:guards`, `audit:ui`, `audit:r3f`, `audit:budgets`), `npm run build`, `npm run audit:bundle`, and `npm run test:coverage` all pass with zero new suppressions.
