# Specification: Empirical 3D Tomography Data Upgrade

## 1. Overview

Upgrade Starmap's offline galactic field pipeline (`scripts/pipeline/galaxyField.ts`) from Track 02's baseline parametric synthesis to the **two-regime empirical 3D tomography fusion model** documented in [`data-feasibility.md`](../../initiatives/galaxy-view/data-feasibility.md) per ratified decisions `GV-004`, `GV-005`, `GV-008`, and `GV-011` in [`decision-log.md`](../../initiatives/galaxy-view/decision-log.md).

Because Track 01 aligns all Neighbourhood and seed coordinates onto Heliocentric Galactic J2000 XYZ, Track 02 locks the dual-LOD `RGBA8` binary schema, and Track 03 wires `/galaxy` client shaders to consume those shards directly, Track 05 upgrades data fidelity, scientific provenance, and confidence metadata inside `scripts/`, `data/`, and `conductor/tech-stack.md` with **zero client shader or binary loader changes**.

## 2. Scope

- **Phase 0 Gate — Source Format, Streaming Fetch & Parser Contract**:
  - Pin exact downloadable artefact formats, canonical URLs, and expected byte sizes in `scripts/sources.config.ts` for:
    - `Vergely et al. (2022)` 3D extinction cubes (`VizieR J/A+A/664/A174`, `10 × 10 × 0.8 kpc`).
    - `Edenhofer et al. (2024)` high-resolution 3D dust map (`69 pc – 1.25 kpc`).
    - `Reid et al. (2019)` VLBI maser spiral-arm spine (`VizieR J/ApJ/885/131`).
    - `Miville-Deschênes et al. (2017)` whole-disc ${}^{12}\text{CO}$ molecular cloud catalogue (`VizieR J/ApJ/834/57`).
    - `Zucker et al. (2022) / O'Neill et al.` Local Bubble 3D shell mesh (`Harvard Dataverse`).
    - `Anderson et al.` WISE Galactic H II regions catalogue.
  - Upgrade `scripts/fetch-sources.ts` (`downloadFile`) with streaming download-to-disk (`response.body` streaming write and streaming decompression) and configurable per-source timeouts so multi-hundred-MB volumetric files avoid `response.arrayBuffer()` OOM failures and hardcoded `60_000 ms` timeouts.
  - Record every required binary/mesh parser library or offline pre-binned converter contract in [`conductor/tech-stack.md`](../../../conductor/tech-stack.md) before writing ingestion code.
- **Two-Regime Offline Data Fusion (`scripts/pipeline/galaxyField.ts`)**:
  - **Regime 1 (`≤ 5 kpc` from Sol)**: empirical 3D dust extinction (`Edenhofer` inner `1.25 kpc` core + `Vergely` multi-scale cubes) and inverted-extinction cavity extraction (`Loop I`, `Orion-Eridanus`, `Gum`, `Cygnus X`, plus `Zucker/O'Neill` Local Bubble shell).
  - **Smooth radial transition**: `smoothstep` blend over `3.5–5.5 kpc` heliocentric radius preventing seam discontinuities between empirical dust cubes and outer-disc models.
  - **Regime 2 (`5–25 kpc` Galactocentric)**: `Reid et al.` VLBI maser arm ridges, `Miville-Deschênes` CO molecular clouds, WISE H II star-forming complexes, and Gaia-calibrated Besançon thin/thick disc and $27^\circ$ boxy bar profile.
  - Coordinate alignment into Track 01/02 Heliocentric `GALACTIC_FRAME` kpc (`+X` toward `Sgr A*` at `8.18 kpc`, `+Y` along $l = 90^\circ$, `+Z` NGP, Sol at `[0, 0, 0]`).
- **Locked Track 02 Binary & Region Contracts (`GV-005`, `GV-008`)**:
  - `public/data/galaxy/disc-density.bin`: `256 × 256 × 24 × 4` + 56 B header (`x: [-10, 26.5]`, `y: [-19, 19]`, `z: [-1.5, 1.5]` kpc).
  - `public/data/galaxy/local-cavity-density.bin`: `128 × 128 × 32 × 4` + 56 B header (`x: [-2.0, 2.0]`, `y: [-2.0, 2.0]`, `z: [-0.8, 0.8]` kpc, `~31.25 pc` XY / `50 pc` Z voxels).
  - Unattenuated `RGBA8` packing (`R=armDisc` unattenuated disc+arms excluding `bar` for zero bar bleed, `G=barDensity`, `B=gasDensity`, `A=bubbleVoid`, preserving single-pass shader cavity carving) + header `channelScales` (`GV-005`).
  - `public/data/galaxy/regions.json` (including 1:N `hulls[]` per region) upgraded with empirical/radio-kinematic/parametric `regime`, observational confidence tiers (`confirmed` / `candidate` / `projected` per `GV-008`), and literature `provenance`.
- **CI Fixtures, Budgets & Visual Verification**:
  - Deterministic offline CI fixture verification in `scripts/build-fixture-data.ts`, `manifest.json` registration, `npm run audit:budgets`, and 5-viewport live `/galaxy` visual review (`npm run capture:views`).

## 3. Out of Scope

- Any modifications to client binary codecs (`src/utils/galaxyFieldCodec.ts`), repository (`src/data/galaxyRepository.ts`), or WebGL shaders/scene layers (`RelativeVolumetricLayer`, `OuterGalaxyContourLayer`, `SoftFeatureHullsLayer`).
- Neighbourhood-scale volumetric ISM rendering (`FS-016`) (Track 06).

## 4. Functional Requirements

### 4.1 Phase 0: Source Format, Streaming Fetch & Parser Contract
- Pin exact downloadable artefact formats (e.g. FITS, HDF5, TSV/VOTable, OBJ/PLY, or pre-binned intermediate), canonical upstream URLs/DOIs, checksums, and expected byte sizes in `scripts/sources.config.ts`.
- Refactor `downloadFile` in `scripts/fetch-sources.ts` to stream response bodies directly to disk via Node streams rather than buffering entire payloads with `response.arrayBuffer()`, and support per-source timeout overrides for large volumetric downloads.
- Document every binary/mesh parser dependency or offline pre-binned converter contract in `conductor/tech-stack.md` before implementing ingestion parsers.
- Keep `npm run data:fixture` (`scripts/build-fixture-data.ts`) strictly deterministic and offline with zero external network fetches.

### 4.2 Two-Regime Offline 3D Fusion (`scripts/pipeline/galaxyField.ts`)
- Resample `Edenhofer (2024)` (`≤ 1.25 kpc`) and `Vergely et al. (2022)` (`≤ 5 kpc`) into Heliocentric `GALACTIC_FRAME` kpc coordinates, extracting dust/gas density (`B`) and low-extinction evacuated cavities (`A`) alongside the `Zucker/O'Neill` Local Bubble shell.
- Apply a `smoothstep(3.5, 5.5, rHeliocentricKpc)` transition blending empirical tomography seamlessly into `Reid et al.` VLBI maser arm ridges, `Miville-Deschênes` CO clouds, WISE H II knots, and Gaia-calibrated Besançon disc/bar stellar density (`R`, `G`).
- Emit exact Track 02 binary headers (`magic: 0x47414C58`, `version: 1`, `channels: 4`, header `channelScales`) and unattenuated `RGBA8` payloads across locked domain bounds (`disc-density.bin`: `256 × 256 × 24`, `x: [-10, 26.5]`, `y: [-19, 19]`, `z: [-1.5, 1.5]` kpc; `local-cavity-density.bin`: `128 × 128 × 32`, `x: [-2.0, 2.0]`, `y: [-2.0, 2.0]`, `z: [-0.8, 0.8]` kpc).

### 4.3 Confidence Tiers, `hulls[]` & Provenance Upgrade (`regions.json`)
- Update `data/seed/galaxy-regions.json` and `scripts/pipeline/galaxyField.ts` `regions.json` emission (preserving 1:N `hulls[]` per region) with:
  - `confirmed` (`empirical` regime) for `≤ 5 kpc` tomographically resolved features, Local Bubble shell, and VLBI-anchored arm segments;
  - `candidate` (`radio-kinematic`) for far-side CO/WISE complexes; and
  - `projected` (`parametric`) for extrapolated far-disc density and synthetic far-arm completions.
- Record authoritative literature citations and source catalogue identifiers in each region's `provenance` field.

## 5. Non-Functional Requirements

- **Zero client runtime changes**: `src/` files must require zero binary-format or shader edits to render upgraded Track 05 shards.
- **Streaming fetch safety**: `scripts/fetch-sources.ts` must stream multi-hundred-MB downloads safely to disk without `arrayBuffer()` OOM spikes or premature 60 s aborts.
- **Deterministic builds & budget compliance (`audit:budgets`)**: Repeated `npm run data:build` and `npm run data:fixture` invocations yield identical SHA-256 hashes in `public/data/manifest.json` and remain within the `60 MiB` (`62,914,560` B) data budget and `<= 1.2 MiB` gzipped `/galaxy` transfer cap.
- **Test isolation**: Pipeline ingestion and fusion unit tests use compact synthetic fixture inputs with zero live network calls.

## 6. Acceptance Criteria

1. Phase 0 gate passes before ingestion implementation: `scripts/sources.config.ts` pins exact artefact formats, URLs, and byte sizes; `scripts/fetch-sources.ts` supports streaming downloads and per-source timeouts; and `conductor/tech-stack.md` records the parser / pre-binned converter contract.
2. `npm run data:build` emits deterministic `disc-density.*.bin` (`256×256×24`, `x: [-10, 26.5]`, `y: [-19, 19]`, `z: [-1.5, 1.5]` kpc), `local-cavity-density.*.bin` (`128×128×32`, `x: [-2.0, 2.0]`, `y: [-2.0, 2.0]`, `z: [-0.8, 0.8]` kpc, `~31.25 pc` voxels) with unattenuated `RGBA8` packing and header `channelScales`, plus `regions.*.json` (with 1:N `hulls[]`, `confirmed` / `candidate` / `projected` confidence tiers, and provenance), passing `audit:budgets` with zero client shader or loader changes.
3. `npm run data:fixture` (`scripts/build-fixture-data.ts`) emits deterministic compact CI shards offline without network access.
4. `npm run check` (`lint`, `typecheck`, `audit:guards`, `audit:ui`, `audit:r3f`, `audit:budgets`), `npm run build`, `npm run audit:bundle`, `npm run test:coverage`, and 5-viewport `npm run capture:views` live `/galaxy` visual review all pass.
