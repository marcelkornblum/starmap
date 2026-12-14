# Implementation Plan: Empirical 3D Tomography Data Upgrade

## Phase 1: Empirical Catalogue Registration & Ingestion Parsers
- [ ] **Red/Green/Refactor**: Register `Vergely et al. (2022)` (`J/A+A/664/A174`), `Edenhofer et al. (2024)`, `Reid et al. (2019)` (`J/ApJ/885/131`), `Miville-Deschênes et al. (2017)` (`J/ApJ/834/57`), `Zucker/O'Neill` Local Bubble 3D mesh, and `Anderson et al.` WISE H II regions in `scripts/sources.config.ts` and `scripts/fetch-sources.ts`.
- [ ] **Red/Green/Refactor**: Implement coordinate transformation (`GALACTIC_FRAME` heliocentric kpc) and parser modules for the empirical dust cubes, Local Bubble mesh, VLBI maser ridges, CO clouds, and WISE H II catalogues with colocated unit tests against compact synthetic fixtures.
- [ ] **Phase 1 Checkpoint**: Run `standards` cleanup over touched files; verify `npm run lint`, `npm run typecheck`, `npm run audit:guards`, and `npm run test:coverage`; commit checkpoint.

## Phase 2: Two-Regime 3D Field Fusion & Confidence/Provenance Upgrade
- [ ] **Red/Green/Refactor**: Upgrade `scripts/pipeline/galaxyField.ts` to perform two-regime fusion (`<= 5 kpc` `Edenhofer`/`Vergely` dust & cavity tomography + `Zucker/O'Neill` Local Bubble shell, smoothly blended over `3.5–5.5 kpc` via `smoothstep` into `5–25 kpc` `Reid` VLBI + `Miville-Deschênes` CO + WISE H II + Gaia-calibrated Besançon disc/bar synthesis) emitting exact Track 01 `256×256×24` and `128×128×32` `RGBA8` binaries.
- [ ] **Red/Green/Refactor**: Update `data/seed/galaxy-regions.json` and `scripts/pipeline/galaxyField.ts` `regions.json` emission with empirical/radio-kinematic/parametric `regime`, `confirmed`/`candidate`/`projected` `confidence` tiers, and full literature `provenance`, updating unit tests.
- [ ] **Phase 2 Checkpoint**: Run `standards` cleanup over touched files; verify `npm run lint`, `npm run typecheck`, `npm run audit:guards`, and `npm run test:coverage`; commit checkpoint.

## Phase 3: Production Build, Deterministic CI Fixtures & Live `/galaxy` Visual Review
- [ ] **Red/Green/Refactor**: Run `npm run data:build` and verify `scripts/build-fixture-data.ts` (`npm run data:fixture`) determinism without network access; confirm `npm run audit:budgets`, `manifest.json` registration, and exact Track 01 binary contract compatibility with zero client code changes.
- [ ] **Phase 3 Checkpoint & Final Verification**: Run `standards` cleanup, `npm run check` (`lint`, `typecheck`, `audit:guards`, `audit:ui`, `audit:r3f`, `audit:budgets`), `npm run build`, `npm run audit:bundle`, `npm run test:coverage`, and 5-viewport `npm run capture:views` live `/galaxy` visual review (390×844, 768×1024, 1024×768, 1440×900, 2560×1440); complete dual `code-review` + `architecture-review` and append Track 04 entry to `CHANGELOG.md`.
