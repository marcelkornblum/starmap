# Implementation Plan: Rename `/galaxy` to `/neighbourhood` Across Site & Codebase

Review mode: **Whole-Track Review in PR**. Execute all phases continuously with automated QA gates, dual review, 5-viewport visual verification, and PR + Gemini `/review` loop.

## Phase 1: Core Types, Utils, Stores, Services, Pipeline & Seed Data

- [ ] **Task 1.1: Rename core types, utils, hooks, stores, seed data & pipeline scripts** — Update `data/seed/guide-examples.json`, `scripts/pipeline/guideAndBaselinesEmitter.ts`, `scripts/guards/frame-time-baseline.json`, `src/types/`, `src/utils/spatialRoute.ts`, `src/hooks/useSpaLocation.ts`, `src/stores/useUIStore.ts`, `src/stores/useCameraStore.ts`, and their colocated tests.
- [ ] **Task 1.2: Rename `src/services/` modules & symbols to `neighbourhood`** — Rename `galaxyMinimap.ts` → `neighbourhoodMinimap.ts`, `galaxyBodiesExtractor.ts` → `neighbourhoodBodiesExtractor.ts`, and cut over `searchUrls.ts`, `detailsBreadcrumbs.ts`, `detailsCamera.ts`, `detailsNavigation.ts`, `layerCardNavigation.ts`, `journeyProfilesAndUrls.ts`, `journeyBuilder.ts`, `scalePreloader.ts`, and their colocated tests.
- [ ] **Task 1.3: Phase 1 Checkpoint** — Verify `npm run lint` and targeted Vitest across `src/utils/`, `src/stores/`, `src/services/`, and `scripts/` (full `typecheck` completes at Phase 2 after view/canvas imports cut over).

## Phase 2: Canvas, Domain Components, Router & Views

- [ ] **Task 2.1: Rename `src/components/canvas/` modules & `'neighbourhood'` scope** — Rename `GalaxyScene.tsx` → `NeighbourhoodScene.tsx`, `galaxyEntityMerge.ts` → `neighbourhoodEntityMerge.ts`, `galaxyFocusResolver.ts` → `neighbourhoodFocusResolver.ts`, `useGalaxyViewCamera.ts` → `useNeighbourhoodViewCamera.ts`, and update canvas components/tests.
- [ ] **Task 2.2: Rename `src/components/domain/` modules, `data-testid`/`data-scope`, & Storybook fixtures** — Rename `BodiesGalaxySystemRow` → `BodiesNeighbourhoodSystemRow`, update `BodiesPanel`, `ConsoleDock`, `consoleDockHelpers.ts`, `SpatialShell`, `CanvasLayer`, `RootCanvasHost`, `Search`, `Minimap`, `ControlBar`, stories, `.storybook/helpers/`, and colocated tests.
- [ ] **Task 2.3: Rename `src/router/` & `src/views/` modules, routes, breadcrumbs & `data-testid`** — Rename `mainGalaxyRoute` → `mainNeighbourhoodRoute` (`path: '/neighbourhood'`), `GalaxyView` → `NeighbourhoodView`, `useGalaxy*` → `useNeighbourhood*`, `galaxyCenterResolution` → `neighbourhoodCenterResolution`, `neighbourhood-view-root`, `Neighbourhood` breadcrumbs across views, Guide companion links, and colocated tests.
- [ ] **Task 2.4: Phase 2 Checkpoint** — Regenerate fixture/runtime data, run `npm run lint`, `npm run typecheck`, `npm run audit:guards`, `npm run audit:ui`, `npm run audit:r3f`, and unit tests; commit checkpoint on `feat/neighbourhood-route`.

## Phase 3: Integration Tests, E2E Suite, Docs Sync, Dual Review, Visual Check & PR Delivery

- [ ] **Task 3.1: Update `tests/`, `scripts/*.test.*`, and `e2e/` (renaming `e2e/galaxy-ui-sync.spec.ts` → `e2e/neighbourhood-ui-sync.spec.ts`)** — Cut over all 5 integration suites, 2 script tests, and 13 E2E specs.
- [ ] **Task 3.2: Synchronise `docs/` (`routing-and-state.md`, `view-requirements.md`, and any active `/galaxy` / `GalaxyView` references)** — Holistic canonical rewrite following `writing-and-docs.md`.
- [ ] **Task 3.3: Full QA Suite, Playwright E2E, 5-Viewport Capture & Dual Review** — Run `npm run lint`, `npm run typecheck`, `npm run audit:guards`, `npm run audit:ui`, `npm run audit:r3f`, `npm run build`, `npm run test:coverage`, targeted Playwright E2E, `npm run capture:views`, `code-review`, and `architecture-review`; resolve any findings.
- [ ] **Task 3.4: `CHANGELOG.md`, Registry & PR Delivery** — Update `CHANGELOG.md`, `conductor/tracks.md` (`[x]`), and Track 2 metadata/spec/plan; commit, push `feat/neighbourhood-route`, open PR via `gh pr create`, verify CI, and complete the Gemini `/review` loop until clean.
