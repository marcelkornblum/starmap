# Implementation Plan: Empirical 3D Tomography Data Upgrade

## Phase 0: Source Format, Streaming Fetch & Parser Contract
- [x] **Red/Green/Refactor**: Audit and pin exact downloadable artefact formats, canonical URLs, checksums, and expected byte sizes for `Vergely et al. (2022)` (`J/A+A/664/A174`), `Edenhofer et al. (2024)`, `Reid et al. (2019)` (`J/ApJ/885/131`), `Miville-Deschênes et al. (2017)` (`J/ApJ/834/57`), `Zucker/O'Neill` Local Bubble mesh, and `Anderson et al.` WISE H II regions in `scripts/sources.config.ts`.
- [x] **Red/Green/Refactor**: Upgrade `scripts/fetch-sources.ts` (`downloadFile` and `fetch-sources.test.ts`) to stream large payloads directly to disk (eliminating `response.arrayBuffer()` OOM risk) and honour configurable per-source download timeouts beyond 60 s.
- [x] **Red/Green/Refactor**: Record the required binary/mesh parser dependencies (or offline pre-binned converter contract) in `conductor/tech-stack.md` before writing ingestion parsers.
- [x] **Phase 0 Checkpoint**: Run `standards` cleanup over touched files; verify `npm run lint`, `npm run typecheck`, `npm run audit:guards`, and `npm run test:coverage`; commit Phase 0 gate checkpoint.

## Phase 1: Empirical Catalogue Ingestion & Galactic Coordinate Parsers
- [ ] **Red/Green/Refactor**: Implement parser modules and Heliocentric `GALACTIC_FRAME` kpc coordinate transformations for empirical dust cubes (`Vergely`, `Edenhofer`), `Zucker/O'Neill` Local Bubble mesh, VLBI maser ridges (`Reid`), CO clouds (`Miville-Deschênes`), and WISE H II catalogues with colocated unit tests against compact synthetic fixtures.
- [ ] **Phase 1 Checkpoint**: Run `standards` cleanup over touched files; verify `npm run lint`, `npm run typecheck`, `npm run audit:guards`, and `npm run test:coverage`; commit checkpoint.

## Phase 2: Two-Regime 3D Field Fusion & Confidence/Provenance Upgrade
- [ ] **Red/Green/Refactor**: Upgrade `scripts/pipeline/galaxyField.ts` to perform two-regime fusion (`<= 5 kpc` `Edenhofer`/`Vergely` dust & cavity tomography + `Zucker/O'Neill` Local Bubble shell, smoothly blended over `3.5–5.5 kpc` via `smoothstep` into `5–25 kpc` `Reid` VLBI + `Miville-Deschênes` CO + WISE H II + Gaia-calibrated Besançon disc/bar synthesis), emitting exact Track 02 unattenuated `RGBA8` binaries with header `channelScales` (`disc-density.bin`: `256×256×24`, `x: [-10, 26.5]`, `y: [-19, 19]`, `z: [-1.5, 1.5]` kpc; `local-cavity-density.bin`: `128×128×32`, `x: [-2.0, 2.0]`, `y: [-2.0, 2.0]`, `z: [-0.8, 0.8]` kpc).
- [ ] **Red/Green/Refactor**: Update `data/seed/galaxy-regions.json` and `scripts/pipeline/galaxyField.ts` `regions.json` emission (including 1:N `hulls[]`) with empirical/radio-kinematic/parametric `regime`, `confirmed`/`candidate`/`projected` `confidence` tiers (`GV-008`), and full literature `provenance`, updating colocated unit tests.
- [ ] **Phase 2 Checkpoint**: Run `standards` cleanup over touched files; verify `npm run lint`, `npm run typecheck`, `npm run audit:guards`, and `npm run test:coverage`; commit checkpoint.

## Phase 3: Production Build, Deterministic CI Fixtures & Live `/galaxy` Visual Review
- [ ] **Red/Green/Refactor**: Run `npm run data:build` and verify `scripts/build-fixture-data.ts` (`npm run data:fixture`) determinism without network access; confirm `npm run audit:budgets`, `public/data/manifest.json` registration, and exact Track 02 binary contract compatibility with zero client runtime code changes.
- [ ] **Phase 3 Checkpoint & Final Verification**: Run `standards` cleanup, `npm run check` (`lint`, `typecheck`, `audit:guards`, `audit:ui`, `audit:r3f`, `audit:budgets`), `npm run build`, `npm run audit:bundle`, `npm run test:coverage`, and 5-viewport `npm run capture:views` live `/galaxy` visual review (`390×844`, `768×1024`, `1024×768`, `1440×900`, `2560×1440`); complete dual `code-review` + `architecture-review` and append Track 05 entry to `CHANGELOG.md`.
