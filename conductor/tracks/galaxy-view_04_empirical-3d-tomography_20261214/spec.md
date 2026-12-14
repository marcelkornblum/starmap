# Specification: Empirical 3D Tomography Data Upgrade

## 1. Overview

Upgrade Starmap's offline galactic field pipeline (`scripts/pipeline/galaxyField.ts`) from Track 01's baseline parametric synthesis to the **two-regime empirical 3D tomography fusion model** documented in [`data-feasibility.md`](../../initiatives/galaxy-view/data-feasibility.md) per ratified decisions `GV-004` and `GV-005` in [`decision-log.md`](../../initiatives/galaxy-view/decision-log.md).

Because Track 01 locked the dual-LOD `RGBA8` binary schema and Track 02 wired the client shaders to consume those shards directly, this track upgrades data fidelity, scientific provenance, and confidence metadata entirely inside `scripts/` and `data/` with **zero client shader or binary loader changes**.

## 2. Scope

- Catalogue registration and offline fetchers in `scripts/sources.config.ts` and `scripts/fetch-sources.ts`:
  - `Vergely et al. (2022)` 3D extinction cubes (`VizieR J/A+A/664/A174`, `10 × 10 × 0.8 kpc`).
  - `Edenhofer et al. (2024)` high-resolution 3D dust map (`69 pc – 1.25 kpc`).
  - `Reid et al. (2019)` VLBI maser spiral-arm spine (`VizieR J/ApJ/885/131`).
  - `Miville-Deschênes et al. (2017)` whole-disc ${}^{12}\text{CO}$ molecular cloud catalogue (`VizieR J/ApJ/834/57`).
  - `Zucker et al. (2022) / O'Neill et al.` Local Bubble 3D shell mesh (`Harvard Dataverse`).
  - `Anderson et al.` WISE Galactic H II regions catalogue.
- Two-regime offline data fusion in `scripts/pipeline/galaxyField.ts`:
  - **Regime 1 (`≤ 5 kpc` from Sol)**: empirical 3D dust extinction (`Edenhofer` inner `1.25 kpc` core + `Vergely` multi-scale cubes) and inverted-extinction cavity extraction (`Loop I`, `Orion-Eridanus`, `Gum`, `Cygnus X`, plus `Zucker/O'Neill` Local Bubble shell).
  - **Smooth radial transition**: `smoothstep` blend over `3.5–5.5 kpc` heliocentric radius preventing seam discontinuities between empirical dust cubes and outer-disc models.
  - **Regime 2 (`5–25 kpc` Galactocentric)**: `Reid et al.` VLBI maser arm ridges, `Miville-Deschênes` CO molecular clouds, WISE H II star-forming complexes, and Gaia-calibrated Besançon thin/thick disc and $27^\circ$ boxy bar profile.
  - Coordinate alignment into heliocentric `GALACTIC_FRAME` kpc (`+X` toward `Sgr A*` at `8.18 kpc`, `+Y` along $l = 90^\circ$, `+Z` NGP, Sol at `[0, 0, 0]`).
- Exact Track 01 binary emission (`disc-density.bin` at `256 × 256 × 24 × 4` + 48 B; `local-cavity-density.bin` at `128 × 128 × 32 × 4` + 48 B; `regions.json`) with zero client loader or shader changes.
- Region catalogue provenance and observational confidence tier upgrades (`confirmed` / `candidate` / `projected`) matching the empirical vs radio-kinematic vs extrapolated boundary.
- Deterministic offline CI fixture verification in `scripts/build-fixture-data.ts`, `audit:budgets`, and 5-viewport live `/galaxy` visual review.

## 3. Out of Scope

- Any modifications to client binary codecs (`src/utils/galaxyFieldCodec.ts`), repository (`src/data/galaxyRepository.ts`), or WebGL shaders/scene layers (`RelativeVolumetricLayer`, `OuterGalaxyContourLayer`, `SoftFeatureHullsLayer`).
- Neighbourhood-scale volumetric ISM rendering (`FS-016`) (Track 05).

## 4. Functional Requirements

### 4.1 Upstream Source Registration & Ingestion
- Register `Vergely (2022)`, `Edenhofer (2024)`, `Reid (2019)`, `Miville-Deschênes (2017)`, `Zucker/O'Neill`, and `WISE H II` in `scripts/sources.config.ts` with explicit pinning, checksums/integrity validation, and download/cache paths in `scripts/fetch-sources.ts`.
- Keep `npm run data:fixture` (`scripts/build-fixture-data.ts`) strictly deterministic and offline with zero external network fetches.

### 4.2 Two-Regime Offline 3D Fusion (`scripts/pipeline/galaxyField.ts`)
- Resample `Edenhofer (2024)` (`≤ 1.25 kpc`) and `Vergely et al. (2022)` (`≤ 5 kpc`) into heliocentric `GALACTIC_FRAME` kpc coordinates, extracting dust/gas density (`B`) and low-extinction evacuated cavities (`A`) alongside the `Zucker/O'Neill` Local Bubble shell.
- Apply a `smoothstep(3.5, 5.5, rHeliocentricKpc)` transition blending empirical tomography seamlessly into `Reid et al.` VLBI maser arm ridges, `Miville-Deschênes` CO clouds, WISE H II knots, and Gaia-calibrated Besançon disc/bar stellar density (`R`, `G`).
- Emit exact Track 01 binary headers (`magic: 0x47414C58`, `version: 1`, `channels: 4`, `256 × 256 × 24` and `128 × 128 × 32` `RGBA8`).

### 4.3 Confidence Tiers & Provenance Upgrade (`regions.json`)
- Assign `confirmed` (`empirical` regime) to `≤ 5 kpc` tomographically resolved features, Local Bubble shell, and VLBI-anchored arm segments; `candidate` (`radio-kinematic`) to far-side CO/WISE complexes; and `projected` (`parametric`) to extrapolated far-disc density and synthetic far-arm completions.
- Record authoritative literature citations and source catalogue identifiers in each region's `provenance` field.

## 5. Non-Functional Requirements

- **Zero client runtime changes**: `src/` files must require zero binary-format or shader edits to render upgraded Track 04 shards.
- **Deterministic builds & budget compliance (`audit:budgets`)**: Repeated `npm run data:build` and `npm run data:fixture` invocations yield identical SHA-256 hashes in `public/data/manifest.json` and remain within the `60 MiB` (`62,914,560` B) data budget.
- **Test isolation**: Pipeline ingestion and fusion unit tests use compact synthetic fixture inputs in unit tests with zero live network calls.

## 6. Acceptance Criteria

1. `scripts/sources.config.ts` and `scripts/fetch-sources.ts` cleanly register and ingest all six empirical survey datasets (`Vergely`, `Edenhofer`, `Reid`, `Miville-Deschênes`, `Zucker/O'Neill`, `WISE H II`).
2. `npm run data:build` emits deterministic `disc-density.*.bin` (`256×256×24`), `local-cavity-density.*.bin` (`128×128×32`), and `regions.*.json` passing `audit:budgets` and rendering cleanly in `/galaxy` with zero client shader or loader changes.
3. `npm run data:fixture` emits deterministic compact CI shards offline without network access.
4. `npm run check` (`lint`, `typecheck`, `audit:guards`, `audit:ui`, `audit:r3f`, `audit:budgets`), `npm run test:coverage`, and 5-viewport `npm run capture:views` live `/galaxy` visual review all pass.
