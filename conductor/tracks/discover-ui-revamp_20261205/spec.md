# Specification: Discover Front-Door Intro, Overview Framing & Coplanar Tour Bar

## Overview

Starmap's front door shifts from dropping directly into an unguided canvas with a rail-mounted tour card to a structured, guided `/discover` entry experience. Selecting Starmap opens on an introductory full-stage focal layer browser (`Intro`), advances into a zoomed-and-framed spatial constellation view (`Overview`) with a coplanar bottom tour bar, and guides readers step by step through celestial stops with thumb-optimised mobile controls while preserving unobstructed 3D space across tablet and desktop viewports.

## Scope

### 1. Root Redirect & Route Surface Continuity
- Redirect bare `/` cleanly with `replace: true` to `/discover` in `indexRoute` (`src/router/index.ts`).
- Keep zero backwards-compatible query-parameter shims or fallback redirects on `/`.
- Preserve `/neighbourhood` as the free-roam `Map` workspace and keep `RootLayout.tsx` (`/neighbourhood` | `/discover`) and `isSpatialMapPath` (`src/components/domain/SpatialShell/consoleDockHelpers.ts`) aligned with the updated entry route.
- Preserve `ConsoleDock` workspace tab switching between `Discover` (`lastDiscoverHref`) and `Map` (`/neighbourhood`).

### 2. Full-Stage Focal Introductory Browser (`/discover` without `?layer=`)
- Present `/discover` (when no active `layer` search param is set) as full-stage focal content (`showDiscoverBrowser` / `data-discover-browser` in `SpatialShell.tsx`) layered over a softly blurred, heavily veiled `<RootCanvasHost />` backdrop across all viewports.
- Replace compact left-rail browser framing inside `DiscoverPanel` (`src/components/domain/DiscoverPanel/DiscoverPanel.tsx`) with composition built from Tier 1 interface primitives (`<Center>`, `<Stack>`, `<Heading>`, `<Cluster>`, `<Input type="search" data-testid="discover-filter-input">`, `<Button variant="primary" data-testid="discover-random-layer-button">`, `<Grid as="ul">`, `<Block as="li" interactive>`, `<Badge>`, `<Quantity>`):
  - Introductory hero welcome header and concise editorial context.
  - Filterable search `<Input>` and primary `Random Tour` `<Button>`.
  - Responsive multi-column `<Grid>` of interactive layer cards showing curated layer title, concise summary, stop count, and semantic category badges.
- Omit any `"Open Free-Roam Map"` action from the `/discover` intro browser; workspace navigation to `Map` happens via `ConsoleDock`.

### 3. Tour `Overview` First & 3D Camera Framing
- Selecting any layer opens `Overview` first (`/discover?layer=<id>`, without `?item=`), keeping the `LayerCard` overview state active before stepping into stop `1`.
- Drive 3D camera framing automatically upon entering or re-entering `Overview` via `useLayerOverviewFraming` (`src/views/useLayerOverviewFraming.ts`) delegating to `resolveSearchFramingAction` (`src/services/search/searchFramingPolicy.ts`) and `useCameraStore.getState().requestSearchFrame(target, distance)`:
  - Compute the bounding target and framing distance across all valid stops in the active tour so the constellation fits comfortably inside the unobstructed viewport safe rectangle.
  - Highlight tour stops strictly with existing Bio-Jade selected reticles; do not add 3D connecting polylines or numbered 3D pin meshes.
  - Trigger scale transitions to `/discover/system/$systemId` or `/discover/planet/$planetId` when a single-container `enter-scale` policy applies.
- Feed the bottom tour bar region (`controlsRegionRef` passed into `useViewportSafeRectObserver` -> `computeViewportSafeRect` in `src/utils/viewportSafeRect.ts`) into safe-rect calculations so Overview and stop camera framing never puts framed targets behind the coplanar bottom bar or top telemetry chrome.

### 4. Coplanar Bottom `<LayerCard />` & Mobile Thumb CTA
- Relocate `<LayerCard />` from the left column to a bottom-anchored surface inside `SpatialShell` (differentiating `< 768px` via `useIsMobileViewport` from `useIsWideViewport` in `src/components/domain/SpatialShell/spatialShellHelpers.ts`):
  - **Desktop & Tablet (`>= 768px`):** Render a coplanar full-width bottom shelf spanning `.stage` with left/right bookend navigation paddles, central tour context and clickable step indicators, while `DetailsPanel` remains top-left in stop mode and `Minimap` / docked `BodiesPanel` clear the shelf cleanly above it.
  - **Mobile (`< 768px`):** Render a coplanar top-rounded surface flush onto `ConsoleDock` without a drag handle, using a fixed-height prose body slot, clickable step progress links, and an asymmetric Thumb CTA row sized to `--space-fib-7` (`55px`, exceeding `--size-touch-target-min`): a compact square back/previous action paired with a full-remaining-width primary Bio-Jade CTA (`Begin Tour` in overview mode; `Next` stop navigation in stop mode).
- Use a single DOM `<LayerCard />` structure rearranged exclusively via CSS Grid (`grid-template-areas: "prev body next"` on `>= 768px`, `"body body" / "prev next"` on `< 768px`), decomposed into `isSubComponentHelper`-compliant sub-modules (`LayerCardHeader.tsx`, `LayerCardFooter.tsx`, etc.) so existing unique hooks remain intact (`data-testid="layer-card-prev"`, `data-testid="layer-card-start"`, `data-testid="layer-card-next"`, plus `data-testid="layer-card-inspect-map"`).
- Extend `src/services/layerCardNavigation.ts` and `src/services/layerCardService.ts` (`ActiveLayerOverviewCardModel` and `ActiveLayerItemCardModel`) with `prevHref`, `prevLabel`, `prevSubtitle`, `nextHref`, `nextLabel`, `nextSubtitle`, `steps`, and `inspectMapHref`. Preserve `DEC-039` stop-`N` wrap behaviour (`nextHref` on stop `N` wrapping to stop `1`).

### 5. Mobile `DetailsPanel` Exclusion & Stop-Level `Inspect on Map` Action
- Omit `DetailsPanel` inside `/discover*` on `< 768px`; never merge telemetry tables into `LayerCard`.
- Omit any `"Return to Tour"` CTA inside `/neighbourhood` (`Map`); users return via the persistent `ConsoleDock` `Discover` tab (`lastDiscoverHref`).
- Provide an explicit `"Inspect on Map"` `<Button href={inspectMapHref}>` (`data-testid="layer-card-inspect-map"`) strictly on mobile tour stops (`< 768px` `item` mode) so users can inspect stop telemetry directly in `Map` (`/neighbourhood`, `/system/$systemId`, or `/planet/$planetId`).

### 6. Documentation, Clean Cutover & Verification
- Update affected router, unit, and Playwright E2E specs for the `/` -> `/discover` front door, focal intro browser, overview framing, coplanar shelf geometry, and mobile `"Inspect on Map"` flow (`src/router/router.test.tsx`, `src/App.test.tsx`, `src/bootstrap.test.tsx`, `src/utils/spatialRoute.test.ts`, `src/components/domain/SpatialShell/consoleDockHelpers.test.ts`, `e2e/neighbourhood-ui-sync.spec.ts`, `e2e/journey-1-reader-flow.spec.ts`, `e2e/journey-3-explorer-flow.spec.ts`).
- Update `docs/architecture/routing-and-state.md` and `docs/design/view-requirements.md` to match the ratified behaviour.

## Out of Scope
- Refactoring `/neighbourhood` free-roam panel hierarchy or introducing return-to-tour banners on `Map`.
- Adding 3D tour route lines, numbered 3D pin overlays, or synthetic camera splines.
- Rewriting curated layer JSON datasets or modifying build-time scientific calculation schemas.
- Restoring legacy `?layer=` forwarding shims on `/`.

## Non-Functional Requirements
- **CUBE CSS & Design System Compliance:** Strictly use CSS Modules, semantic colour tokens (zero hex literals), `--space-fib-*` spacing tokens, and `<Center>` / flex / grid alignment with zero non-zero `margin*` declarations (`MARGIN_DECL_REGEX` clean). Compose exclusively via Tier 1 primitives with zero `DEC-R050` wrapper prop leaks.
- **Audit & Bundle Budgets:** Pass `npm run lint`, `npm run typecheck`, `npm run audit:guards`, `npm run audit:ui`, `npm run audit:r3f`, and `npm run test:coverage` without raising suppression ratchets (`uiAuditDisable: 4`, `guardDisable: 0`, `oxlintDisable: 0`) or exceeding gzip entry budgets (`maxEntryJsGzipBytes: 30720`, `maxEntryCssGzipBytes: 20480`).
- **Accessibility & Touch Ergonomics:** Maintain visible keyboard focus indicators, semantic headings/landmarks, unique interactive `data-testid` handles, and minimum `55px` (`--space-fib-7`) touch-target height on primary mobile Thumb CTA controls.
- **Visual Verification:** Capture and inspect Playwright screenshots across all five standard viewports (`390x844`, `768x1024`, `1024x768`, `1440x900`, `2560x1440`) for `Intro`, `Overview`, `Stop`, and mobile `Map` hand-off states.

## Acceptance Criteria
1. Navigating to `/` redirects (`replace: true`) cleanly to `/discover`, showing the full-stage focal `Intro` browser over the veiled 3D backdrop with working search filtering, `Random Tour` selection, and multi-column responsive layer cards, with no `"Open Free-Roam Map"` CTA inside the list.
2. Selecting a layer opens `/discover?layer=<id>` in `Overview` state first, automatically zooming and framing all stops of that tour using Bio-Jade reticles inside the camera safe rect above the bottom tour shelf.
3. On viewports `>= 768px`, `<LayerCard />` renders as a coplanar bottom shelf across `.stage` with bookend `prev` / `next` paddles while keeping `DetailsPanel` (stop mode), `Minimap`, and docked `BodiesPanel` clear and legible.
4. On viewports `< 768px`, `<LayerCard />` renders flush atop `ConsoleDock` with no drag handle, a fixed-height prose body, step progress links, the `55px` asymmetric Thumb CTA row, no `DetailsPanel` in `/discover*`, and an `"Inspect on Map"` button in `item` mode leading to the stop's `/neighbourhood`, `/system/$systemId`, or `/planet/$planetId` target without adding any `"Return to Tour"` CTA inside `Map`.
5. Returning to `Discover` via `ConsoleDock` restores `lastDiscoverHref` directly to the prior tour stop.
6. All unit, router, integration, Playwright E2E tests, style/guard audits, bundle budgets, and 5-viewport visual checks pass with zero regressions.
