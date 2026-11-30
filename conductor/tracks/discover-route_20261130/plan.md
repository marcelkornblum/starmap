# Implementation Plan: Dedicated Discover Route & Spatial Tour Workspace

Review mode: **Phase-by-Phase Review**. Complete each phase, commit its checkpoint on the active feature branch, and halt for review before starting the next phase.

## Phase 1: Spatial Route Parsing, Layer URL Builders & Workspace Store Cutover

- [x] **Task 1.1: Extend `src/utils/spatialRoute.ts` (`parseSpatialRouteTarget` for `/discover`, `/discover/system/$id`, `/discover/planet/$id` + `isDiscoverPathname`)** — Added `isDiscoverPathname`, `extractPathSegments`, and `parseScopeAndSlug` in `src/utils/spatialRoute.ts` with 12/12 passing tests in `src/utils/spatialRoute.test.ts`.
- [x] **Task 1.2: Cut over layer URL builders to `/discover*`** — Replaced `buildLayerGalaxyHref` with `buildLayerDiscoverHref` in `searchUrls.ts`; updated `layerCardNavigation.ts` (`resolveLayerItemTargetHref`, `buildLayerCloseHref`), `layerCardService.ts`, `detailsCanonAnnotations.ts`, `detailsCamera.ts`, `detailsNavigation.ts`, `CanonLayerItem`, and `discoverPanelHelpers.ts` (deferring `DiscoverPanel`'s `router.navigate` `to: '/discover'` to Phase 2 alongside router registration).
- [x] **Task 1.3: Cut over `src/stores/useUIStore.ts` (`lastDiscoverHref`, remove `isDiscoverOpen` & `isLayerCardOpen`) and `resolveConsoleDockConfig` / `isSpatialMapPath` in `src/components/domain/SpatialShell/spatialShellHelpers.ts`** — Removed `isLayerCardOpen`/`setLayerCardOpen`, added deduplicated `lastDiscoverHref`/`setLastDiscoverHref` in `useUIStore.ts` (keeping `isDiscoverOpen` temporarily until Phase 2 updates `SpatialShell`/`ConsoleDock`/`useKeyboardShortcuts`), and added `discoverHref` resolution in `resolveConsoleDockConfig` (`isSpatialMapPath` + `isDiscoverPathname`).
- [ ] **Task 1.4: Phase 1 Checkpoint** — Run `standards` cleanup, `npm run lint`, `npm run typecheck`, `npm run audit:guards`, `npm run test:coverage`, commit checkpoint, and HALT for review.

## Phase 2: Router, Views, `ConsoleDock`, `SpatialShell` & Global `Directions` Disablement

- [ ] **Task 2.1: Update `ConsoleDock` (`discoverHref` link, remove `isDiscoverOpen`/`onSelectDiscover`), `DiscoverPanel` (`/discover` navigation on Random Layer, hide close button when `onClose` omitted), and `useKeyboardShortcuts` (remove `isDiscoverOpen` branch)** with component/hook tests and stories.
- [ ] **Task 2.2: Add `buildDiscoverBreadcrumbs` (`src/services/details/detailsBreadcrumbs.ts`) and update `SpatialShell` (`lastMapHref` vs `lastDiscoverHref` persistence, render `<DiscoverPanel />` on `/discover*` when no `?layer=` is active, omit Map `<Search />` on `/discover*`)** with tests.
- [ ] **Task 2.3: Register `/discover`, `/discover/system/$systemId`, `/discover/planet/$planetId` in `src/router/index.ts`, update `RootLayout.tsx`, restrict `<LayerCard />` and `activeLayerCard` strictly to `/discover*` in `GalaxyView` / `SystemView` / `PlanetView` view models, and ensure 3D entity selection (`id !== null`) on `/discover*` exits to `Map` stripping `layer` and `layer:*` while `id === null` stays on `/discover*`; ensure `Search` layer hits navigate to `/discover?select=layer:<slug>&layer=<slug>` without leaking `?q=` or `select=search`.**
- [ ] **Task 2.4: Globally disable `details-button-directions` in `DetailsActionControls.tsx`, update `DetailsActionControls.test.tsx`, and mark button-click tests in `e2e/journey-1-reader-flow.spec.ts` and `e2e/journey-5-transit-planner-flow.spec.ts` with `test.fixme`.**
- [ ] **Task 2.5: Update integration and E2E suites (`tests/journey3ExplorerFlow.test.tsx`, `e2e/journey-3-explorer-flow.spec.ts`, `e2e/url-contracts.spec.ts`) and run Phase 2 Checkpoint** — `standards`, `npm run lint`, `npm run typecheck`, `npm run audit:guards`, `npm run audit:ui`, `npm run audit:r3f`, `npm run test:coverage`, `npm run capture:views` across `/discover`, `/discover?select=layer:project-hail-mary&layer=project-hail-mary`, `/discover/system/tau-ceti?center=tau-ceti-e&focus=tau-ceti-e&select=layer:project-hail-mary&layer=project-hail-mary:tau-ceti-e`, and `/galaxy?focus=tau-ceti`, commit checkpoint, and HALT for review.

## Phase 3: Documentation Sync, Dual Review, `CHANGELOG.md` & PR Delivery

- [ ] **Task 3.1: Update `docs/architecture/routing-and-state.md` and `docs/design/view-requirements.md` to reflect `/discover*` routes and exclusive layer cues.**
- [ ] **Task 3.2: Run `code-review` and `architecture-review` skills; resolve any findings.**
- [ ] **Task 3.3: Update `CHANGELOG.md`, mark track `[x]` in `conductor/tracks.md` and `metadata.json` (`status: "completed"`), archive standalone track or prepare PR per `conductor-review`, push `feat/discover-route`, open PR via `gh pr create`, monitor CI, and run the Gemini `/review` loop until clean.**
