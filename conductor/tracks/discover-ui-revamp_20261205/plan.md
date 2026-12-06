# Implementation Plan: Discover Front-Door Intro, Overview Framing & Coplanar Tour Bar

Review mode: **Phase-by-Phase Review**. Complete each phase, commit its checkpoint on the active feature branch, and halt for review before starting the next phase.

## Phase 1: Route Cutover, Layer Card Models & Pure Overview Framing Helpers

- [x] **Task 1.1: Redirect `/` cleanly to `/discover` (`replace: true`) and update spatial dock helpers** — Redirected `indexRoute` to `/discover` (`replace: true`, empty search) with zero shims, removed `/` branches from `RootLayout.tsx`, `consoleDockHelpers.ts`, and `useNeighbourhoodFocusNavigation.ts`, updated `parseSpatialWorkspace('/')` to `'discover'`, and verified 6/6 workspace test files (`50/50` tests), `typecheck`, and `lint`.
  - **Red:** Update expectations in `src/router/router.test.tsx`, `src/App.test.tsx`, `src/bootstrap.test.tsx`, `src/utils/spatialRoute.test.ts`, and `src/components/domain/SpatialShell/consoleDockHelpers.test.ts` so bare `/` redirects to `/discover` with `replace: true`, zero query-parameter shims remain on `/`, and `isSpatialMapPath` / `sanitizeLastMapHref` classify `/neighbourhood*`, `/system/*`, and `/planet/*` cleanly.
  - **Green:** Update `indexRoute` in `src/router/index.ts` to redirect (`replace: true`) to `/discover`, align persistent canvas path checks in `src/router/RootLayout.tsx`, and update `src/components/domain/SpatialShell/consoleDockHelpers.ts`.
  - **Refactor:** Verify zero fallback query aliases or unused `/` `NeighbourhoodView` bindings remain.

- [x] **Task 1.2: Extend pure `LayerCard` card models & service builders (`src/services/layerCardNavigation.ts`, `src/services/layerCardService.ts`)** — Extended `ActiveLayerOverviewCardModel` and `ActiveLayerItemCardModel` with `steps` (`LayerCardStepLink[]`), `prevSubtitle`/`nextSubtitle`, and `inspectMapHref`, extracted shared `resolveLayerItemTargetContext` + `resolveLayerItemMapHref` and `buildLayerStepLinks`, updated test/story fixtures, and passed 4/4 suites (`30/30` workspace tests), `typecheck`, and `lint`.
  - **Red:** Add failing tests in `src/services/layerCardService.test.ts` (and `layerCardNavigation` tests) for `steps` (`LayerCardStepLink[]` ordered step destinations), `prevTargetTitle` / `nextTargetTitle` subtitles, and mobile `item`-mode `inspectMapHref` pointing cleanly to `/neighbourhood`, `/system/$id`, or `/planet/$id` (without carrying `layer` or `select=layer:...`), while keeping `DEC-039` stop-`N` → stop-`1` wrap.
  - **Green:** Extend `ActiveLayerOverviewCardModel` and `ActiveLayerItemCardModel` in `src/services/layerCardNavigation.ts` and populate the new fields in `buildLayerOverviewCard` / `buildLayerItemCard` (`src/services/layerCardService.ts`).
  - **Refactor:** Share clean URL/slug resolution helpers between tour step links and `inspectMapHref` without duplicating formatting logic.

- [x] **Task 1.3: Build pure tour overview framing helper (`src/services/layerOverviewFraming.ts`)** — Added `buildLayerOverviewFramingItems`, `toDiscoverOverviewScaleHref`, and `resolveLayerOverviewFramingAction` (`src/services/layerOverviewFraming.ts`, 139 lines) delegating to `resolveSearchFramingAction` with zero entity literals; verified `8/8` tests in `src/services/layerOverviewFraming.test.ts`, `typecheck`, `lint`, and `audit:guards`.
  - **Red:** Write unit tests covering multi-stop bounding-sphere framing projection into `SearchFramingItem[]` for `resolveSearchFramingAction` (`src/services/search/searchFramingPolicy.ts`) and translating `enter-scale` `/system/...` or `/planet/...` targets to `/discover/system/...` or `/discover/planet/...` with `select=layer:<slug>&layer=<slug>` preserved.
  - **Green:** Implement `buildLayerOverviewFramingItems` and `/discover`-scoped `enter-scale` href resolution helper using existing `resolveSearchFramingAction`.
  - **Refactor:** Keep functions cohesive, pure, and strictly Node-testable (`.test.ts`).

- [x] **Task 1.4: Phase 1 Checkpoint** — Applied `standards` DRY cleanups (`systemEntry` reuse in `layerOverviewFraming.ts`, `steps` href reuse in `layerCardService.ts`) and updated `src/router/RootLayout.test.tsx` (`9/9` passing). Verified `npm run lint` (`0 warnings, 0 errors`), `npm run typecheck`, `npm run audit:guards`, and `npm run audit:ui` (`0` violations); `npm run test:coverage` passed `834/835` files (`5862/5863` tests) with zero workspace failures (`1` pre-existing failure solely in `.worktrees/galaxy-poc/src/router/router.test.tsx` because `vite.config.ts` does not exclude `**/.worktrees/**`, so Vitest did not print the coverage summary).
  - Run `standards` cleanup across touched Phase 1 files; verify `npm run lint`, `npm run typecheck`, `npm run audit:guards`, and `npm run test:coverage` pass with zero errors.

## Phase 2: Full-Stage `DiscoverPanel` Intro & Coplanar Bottom `<LayerCard />` Quad

- [x] **Task 2.1: Upgrade `DiscoverPanel` to full-stage focal `Intro` composition** — Refactored `DiscoverPanel` onto Tier 1/2 primitives (`Center`, `Stack`, `Heading` `h1`/`hero`, `Input`, `Button` `variant="primary"` `'Random Tour'`, `CollapsibleSection`, `Grid as="ul"`, `Block as="li"`, `Badge`, `Quantity`, `Icon`) with CUBE CSS zero-margin/token styling and zero Map CTA; updated `DiscoverPanel.test.tsx` & `DiscoverPanel.stories.tsx` and passed `DiscoverPanel.test.tsx` (`12/12`), `SpatialShell.test.tsx` (`36/36`), `tests/journey3ExplorerFlow.test.tsx` (`13/13`), `audit:ui`, `audit:guards`, `typecheck`, and `lint`.
  - **Red:** Update `src/components/domain/DiscoverPanel/DiscoverPanel.test.tsx` to assert hero welcome heading (`<Heading as="h1" size="hero">`), introductory lead copy, search `<Input type="search" data-testid="discover-filter-input">`, primary `Random Tour` `<Button variant="primary" data-testid="discover-random-layer-button">`, multi-column responsive `<Grid as="ul">` of `<Block as="li" interactive>` cards showing `<Badge>` kind labels + `<Quantity>` stop counts, and absence of any `"Open Free-Roam Map"` button.
  - **Green:** Refactor `src/components/domain/DiscoverPanel/DiscoverPanel.tsx`, `DiscoverPanel.module.css`, `DiscoverPanel.stories.tsx`, and helper functions using Tier 1 primitives (`<Center>`, `<Stack>`, `<Heading>`, `<Cluster>`, `<Input>`, `<Button>`, `<Grid>`, `<Block>`, `<Badge>`, `<Quantity>`), `@layer blocks`/`@layer exceptions`, Fibonacci tokens (`--space-fib-*`), and zero non-zero `margin*`.
  - **Refactor:** Confirm component line budget (`<= 300` lines), zero raw `<button>`/`<input>`/`<ul>` elements, and Storybook fixture coverage.

- [x] **Task 2.2: Refactor `<LayerCard />` into a single-DOM coplanar bottom shelf with mobile Thumb CTA** — Decomposed `LayerCard.tsx` (`112` lines) into `isSubComponentHelper`-compliant `LayerCardHeader.tsx` (`144` lines) and `LayerCardFooter.tsx` (`40` lines); authored `LayerCard.module.css` (`'prev body next'` coplanar bottom shelf on `>= 768px`, `'body body' / 'prev next'` top-rounded flush coplanar surface on `< 768px` with `var(--space-fib-7)` fixed prose slot and `55px` asymmetric Thumb CTA row, `<Cluster as="ol">` step links, and mobile `item`-mode `"Inspect on Map"` CTA); verified `LayerCard.test.tsx` (`3/3`), `layerCardService.test.ts` (`10/10`), `tests/journey3ExplorerFlow.test.tsx` (`13/13`), `audit:ui` (`0` violations), `audit:guards`, `typecheck`, and `lint`.
  - **Red:** Update `src/components/domain/LayerCard/LayerCard.test.tsx` (and stories) to assert overview and item modes, clickable progress step links (`steps`), `prev`/`next` bookend labels and subtitles, unique `data-testid="layer-card-prev"`, `data-testid="layer-card-start"`, `data-testid="layer-card-next"`, and `item`-mode `"Inspect on Map"` `<Button href={inspectMapHref} data-testid="layer-card-inspect-map">`.
  - **Green:** Decompose `LayerCard.tsx` cleanly using `isSubComponentHelper`-compliant files (`LayerCardHeader.tsx`, `LayerCardFooter.tsx` under `src/components/domain/LayerCard/`), author `LayerCard.module.css` using a single DOM grid rearranged between `>= 768px` (`"prev body next"` full-width coplanar shelf) and `< 768px` (`"body body" / "prev next"` top-rounded flush coplanar surface with no drag handle, fixed-height prose body, and `--space-fib-7` / `55px` asymmetric Thumb CTA row wired via `--button-min-height`), hiding `"Inspect on Map"` above `767px`.
  - **Refactor:** Verify `DEC-R050` compliance (no `className`/`style` passed to Tier 1 primitives), semantic colour tokens, and `<= 300` lines per component module.

- [x] **Task 2.3: Phase 2 Checkpoint** — Verified `lint` (`0` warnings/errors), `typecheck`, `audit:guards`, `audit:ui` (`0` violations), and `build-storybook` (`exit 0`, output in `/tmp/starmap-storybook-static`); `npm run test:coverage` passed `835/836` files (`5864/5865` tests) with zero workspace failures across `src/`, `tests/`, and `scripts/` (`1` pre-existing failure solely in `.worktrees/galaxy-poc/src/router/router.test.tsx`).
  - Run `standards` cleanup; verify `npm run lint`, `npm run typecheck`, `npm run audit:guards`, `npm run audit:ui`, `npm run test:coverage`, and Storybook build (`npm run build-storybook`).

## Phase 3: `SpatialShell` Choreography, Mobile `DetailsPanel` Exclusion & `Overview` Framing Integration

- [ ] **Task 3.1: Relocate `<LayerCard />` to bottom of `SpatialShell`, add unveiled/veiled full-stage `Intro`, and omit mobile `DetailsPanel`**
  - **Red:** Add tests in `SpatialShell` test specs covering `useIsMobileViewport()` (`max-width: 767px`), omission of `<DetailsPanel />` inside `/discover*` on `< 768px` while keeping `DetailsPanel` on `>= 768px`, bottom `.controlsRegion` ref wiring into `useViewportSafeRectObserver`, and `showDiscoverBrowser` full-stage veiled `<Panel>` expansion across `.stage`.
  - **Green:** Add `useIsMobileViewport` to `src/components/domain/SpatialShell/spatialShellHelpers.ts` (distinct from `useIsWideViewport`); update `SpatialShell.tsx`, `SpatialShell.module.css`, and `viewportSafeRectDomHelpers.ts` so:
    1. When `showDiscoverBrowser` is `true`, `.discoverRegion` fills `.stage` over the softly blurred, veiled `<RootCanvasHost />` across all viewports.
    2. `{layerCard}` mounts inside `.bottomControlsRegion` (`ref={controlsRegionRef}` passed to `useViewportSafeRectObserver` so `computeViewportSafeRect` reserves bottom safe inset), flush above `ConsoleDock` on `< 768px` and spanning `.stage` on `>= 768px` while `.minimapRegion` (`>= 768px`) and docked `.bodiesRegion` (`>= 1280px`) clear the shelf above it.
    3. `isDiscoverWorkspace && isMobileViewport` suppresses `detailsPanel` cleanly without touching `Map` (`/neighbourhood*`).
  - **Refactor:** Keep `SpatialShell.tsx` under `300` lines and avoid any duplicated viewport media-query state.

- [ ] **Task 3.2: Wire `useLayerOverviewFraming` across `NeighbourhoodView`, `SystemView` & `PlanetView`**
  - **Red:** Write hook and view tests verifying that entering or returning to `Overview` (`/discover?layer=<slug>`, `activeLayerCard?.mode === 'overview'`) invokes `resolveSearchFramingAction` with current `viewportSafeRect` and dispatches `useCameraStore.getState().requestSearchFrame(target, distance)` (or navigates to `/discover/system/$id` / `/discover/planet/$id` for `enter-scale`) with existing Bio-Jade reticles and zero 3D polylines/pins.
  - **Green:** Implement `src/views/useLayerOverviewFraming.ts` and invoke it cleanly from `useNeighbourhoodViewModel.ts`, `useSystemViewModel.ts`, and `usePlanetViewModel.ts` (strictly when `isDiscover` and `activeLayerCard?.mode === 'overview'`).
  - **Refactor:** Ensure camera framing only triggers on `layerSlug`/`mode === 'overview'` entry without fighting user pan/zoom gestures or `item`-mode focus flights.

- [ ] **Task 3.3: Phase 3 Checkpoint & 5-Viewport Visual Verification**
  - Run `standards` cleanup; verify `npm run lint`, `npm run typecheck`, `npm run audit:guards`, `npm run audit:ui`, `npm run audit:r3f`, and `npm run test:coverage`; run `npm run capture:views` across `390x844`, `768x1024`, `1024x768`, `1440x900`, and `2560x1440` for `Intro` (`/discover`), `Overview` (`/discover?select=layer:...&layer=...`), `Stop`, and mobile `Inspect on Map` targets.

## Phase 4: E2E Suite Cutover, Docs Sync, Dual Review, Changelog & PR Delivery

- [ ] **Task 4.1: Update Playwright E2E specs for `/discover` entry, overview framing, coplanar shelf & mobile Map inspect**
  - Update `e2e/neighbourhood-ui-sync.spec.ts`, `e2e/journey-1-reader-flow.spec.ts`, `e2e/journey-3-explorer-flow.spec.ts`, and `e2e/url-contracts.spec.ts`; verify full targeted E2E pass.

- [ ] **Task 4.2: Synchronise architectural & view requirement documentation**
  - Update `docs/architecture/routing-and-state.md` and `docs/design/view-requirements.md` with the `/` -> `/discover` redirect, full-stage focal `Intro`, multi-stop `Overview` framing, coplanar bottom `<LayerCard />`, and mobile `DetailsPanel` / `"Inspect on Map"` boundaries.

- [ ] **Task 4.3: Run Dual Review (`code-review` & `architecture-review`) and resolve any findings**
  - Inspect full diff via both review skills and land any fixes cleanly under TDD.

- [ ] **Task 4.4: Final QA Gate, `CHANGELOG.md`, Registry & PR Delivery**
  - Verify `npm run check` (`lint`, `typecheck`, `audit:guards`, `audit:ui`, `audit:r3f`, `audit:budgets`), `npm run build`, `npm run test:coverage`, Playwright E2E specs, and 5-viewport screenshots.
  - Append entry to `CHANGELOG.md`, update `conductor/tracks.md` and `metadata.json` (`status: "completed"`), push `feat/discover-ui-revamp`, open PR against `main` via `gh pr create`, monitor CI checks, and iterate Gemini `/review` until clean.
