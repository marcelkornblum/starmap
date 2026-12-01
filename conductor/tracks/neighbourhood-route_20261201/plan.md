# Implementation Plan: Rename `/galaxy` to `/neighbourhood` Across Site & Codebase

Review mode: **Whole-Track Review in PR**. Execute all phases continuously with automated QA gates, dual review, 5-viewport visual verification, and PR + Gemini `/review` loop.

## Phase 1: Core Types, Utils, Stores, Services, Pipeline & Seed Data

- [x] **Task 1.1: Rename core types, utils, hooks, stores, seed data & pipeline scripts** — Updated `data/seed/guide-examples.json`, `scripts/guards/frame-time-baseline.json`, `scripts/pipeline/guideAndBaselinesEmitter.ts`, `src/types/`, `src/utils/`, `src/hooks/`, and `src/stores/` (`53/53` test files, `447/447` tests passed).
- [x] **Task 1.2: Rename `src/services/` modules & symbols to `neighbourhood`** — Renamed `galaxyMinimap`, `galaxyBodiesExtractor`, and `galaxyFocusResolver` (with tests) to `neighbourhood*` and cut over all URL builders, breadcrumbs, scope literals, and journey copy across `src/services/` (`62/62` test files, `420/420` tests passed).
- [x] **Task 1.3: Phase 1 Checkpoint** — Verified `0` lint errors and `0` remaining non-astronomical `galaxy` matches across Phase 1 scopes.

## Phase 2: Canvas, Domain Components, Router & Views

- [x] **Task 2.1: Rename `src/components/canvas/` modules & `'neighbourhood'` scope** — Renamed `GalaxyScene`, `galaxyEntityMerge`, `useGalaxyViewCamera` (plus stories/tests) and cut over all scopes, camera-store refs, and imports (`105/105` test files, `690/690` tests passed, `0` lint errors).
- [x] **Task 2.2: Rename `src/components/domain/` modules, `data-testid`/`data-scope`, & Storybook fixtures** — Renamed `BodiesGalaxySystemRow` → `BodiesNeighbourhoodSystemRow` and cut over `BodiesPanel`, `ConsoleDock`, `consoleDockHelpers`, `SpatialShell`, `CanvasLayer`, `Search`, `DetailsPanel`, `Minimap`, stories, and `.storybook/helpers/` (`57/57` test files, `414/414` tests passed, `0` lint errors).
- [x] **Task 2.3: Rename `src/router/` & `src/views/` modules, routes, breadcrumbs & `data-testid`** — Renamed `GalaxyView` → `NeighbourhoodView` and all 7 `useGalaxy*` / `galaxyCenterResolution` modules (+ tests), updated `mainNeighbourhoodRoute` (`/neighbourhood`), `RootLayout`, `SearchView`, `SystemView`, `PlanetView`, and Guide companion links (`0` lint errors, `0` remaining `galaxy` matches).
- [x] **Task 2.4: Phase 2 Checkpoint** — Verified `src/router` + `src/views` (`35/35` files, `208/208` tests passed), `src/components/canvas/` (`105/105` files, `690/690` tests passed), and `src/components/domain/` (`57/57` files, `414/414` tests passed).

## Phase 3: Integration Tests, E2E Suite, Docs Sync, Dual Review, Visual Check & PR Delivery

- [x] **Task 3.1: Update `tests/`, `scripts/*.test.*`, and `e2e/` (renaming `e2e/galaxy-ui-sync.spec.ts` → `e2e/neighbourhood-ui-sync.spec.ts`)** — Cut over all 5 integration suites, script tests, and 14 E2E specs (`40/40` Vitest files, `304/304` tests passed, `0` lint errors).
- [x] **Task 3.2: Synchronise `docs/` (`routing-and-state.md`, `view-requirements.md`, and any active `/galaxy` / `GalaxyView` references)** — Updated 7 docs under `docs/architecture/` and `docs/design/` (`0` remaining `galaxy` matches while preserving astronomical `Galactic*` terms).
- [x] **Task 3.3: Full QA Suite, Playwright E2E, 5-Viewport Capture & Dual Review** — Passed `npm run lint` (`0` warnings/errors), `npm run typecheck`, `npm run audit:guards`, `npm run audit:ui`, `npm run audit:r3f`, `npm run build`, `npm run test:coverage` (`414/414` files, `2900/2900` tests), targeted Playwright E2E (`20/20` passed across `neighbourhood-ui-sync`, `url-contracts`, `journey-2`, `journey-3`, `journey-4`), 5-viewport `capture:views` (`20` screenshots), and dual review cleanups.
- [x] **Task 3.4: `CHANGELOG.md`, Registry & PR Delivery** — Updated `CHANGELOG.md`, `conductor/tracks.md` (`[x]`), and Track 2 metadata/spec/plan; committing, pushing `feat/neighbourhood-route`, opening PR via `gh pr create`, verifying CI, and completing the Gemini `/review` loop.
