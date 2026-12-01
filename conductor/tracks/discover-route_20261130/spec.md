# Specification: Dedicated Discover Route & Spatial Tour Workspace

## Overview
Promotes `Discover` from an ephemeral `useUIStore.isDiscoverOpen` overlay into a dedicated, scale-mirrored spatial route family (`/discover`, `/discover/system/$systemId`, `/discover/planet/$planetId`) over the persistent 3D WebGL canvas so browsing curated layers and stepping through every `<LayerCard />` tour cue happens exclusively inside the `Discover` workspace.

Graduates *Dedicated `/discover` Spatial Tour Workspace* from [`conductor/backlog.md`](../../backlog.md), and globally disables the `Directions` button across `DetailsPanel` pending the future routing initiative.

## Scope

1. **Scale-Mirrored `/discover` Routes & Persistent Canvas**
   - Register `/discover`, `/discover/system/$systemId`, and `/discover/planet/$planetId` in [`src/router/index.ts`](../../../src/router/index.ts).
   - Extend `parseSpatialRouteTarget` and add `isDiscoverPathname` in [`src/utils/spatialRoute.ts`](../../../src/utils/spatialRoute.ts) so frame-0 scene selection (`galaxy` / `system` / `planet`) and `preloadTargetScaleEntry` work synchronously on cold deep-links.
   - Keep `LazyGalaxyView` persistent across `/`, `/galaxy`, and `/discover` in [`src/router/RootLayout.tsx`](../../../src/router/RootLayout.tsx).

2. **Exclusive Layer Viewing in `Discover`**
   - Cut over all layer URL builders (`buildLayerDiscoverHref` replacing `buildLayerGalaxyHref` in [`src/services/search/searchUrls.ts`](../../../src/services/search/searchUrls.ts) with zero backwards-compatible aliases, `pickRandomLayerOverviewHref` and `overviewHref` in [`src/services/layerCardService.ts`](../../../src/services/layerCardService.ts), `resolveLayerItemTargetHref` and `buildLayerCloseHref` in [`src/services/layerCardNavigation.ts`](../../../src/services/layerCardNavigation.ts), `buildDiscoverLayerHref` and [`DiscoverPanel.tsx`](../../../src/components/domain/DiscoverPanel/DiscoverPanel.tsx), and canon/overlay links in [`src/services/details/detailsCanonAnnotations.ts`](../../../src/services/details/detailsCanonAnnotations.ts)) to target `/discover`, `/discover/system/$systemId`, and `/discover/planet/$planetId`.
   - Map routes (`/`, `/galaxy`, `/system/$systemId`, `/planet/$planetId`) never mount `<LayerCard />` or `<DiscoverPanel />`.
   - Clicking close (`×`, `data-testid="layer-card-close"`) on `<LayerCard />` navigates to `/discover` (neighbourhood scale, clearing `?layer=` and `layer:<slug>`), reopening `<DiscoverPanel />`.

3. **`ConsoleDock` & Independent Workspace Memory**
   - Remove ephemeral `isDiscoverOpen` / `setDiscoverOpen` (and unused `isLayerCardOpen` / `setLayerCardOpen`) from [`src/stores/useUIStore.ts`](../../../src/stores/useUIStore.ts); add `lastDiscoverHref` (default `'/discover'`) alongside `lastMapHref` (default `'/galaxy'`).
   - Convert `ConsoleDock` `Discover` (`console-dock-discover`) to an `<a href={discoverHref}>` link (`aria-current="page"` when active).
   - Tapping `Discover` from `Map` or `Guide` navigates to `lastDiscoverHref`. Tapping any active `ConsoleDock` tab inside its native route family (`Discover` on `/discover*`, spatial `Map` on `/`, `/galaxy`, `/system/*`, `/planet/*`, `Guide` on `/guide/*`) is an idempotent no-op: it preserves the current sanitised URL as its `href` for modified/context-menu open-in-tab, prevents SPA navigation on unmodified plain clicks while still closing an open mobile `Bodies` drawer, and **never** exits or resets the active workspace; `/search` continues targeting `lastMapHref` so tapping `Map` exits `/search`. Tapping `Map` from `Discover` or `Guide` navigates to `lastMapHref`.
   - Map search state (`?q=`, `?searchCategory=`, `select=search`) and Discover layer/filter state never leak across `Map` ↔ `Discover` transitions.

4. **Discover HUD Chrome & Exit-to-Map Entity Interactions**
   - Omit global celestial `<Search />` inside `/discover*`.
   - Render `Discover` breadcrumbs on `/discover*`: `Discover` (browser), `Discover > <Layer Title>` (overview), and `Discover > <Layer Title> > <Stop Title>` (tour stop, linking back to `/discover` and layer overview).
   - On `/discover` without `?layer=`, mount `<DiscoverPanel />` (without a modal `×` close button); when `?layer=` is active, hide `<DiscoverPanel />` and render `<LayerCard />` (plus `<DetailsPanel />` when `?focus=` is set, `<BodiesPanel />`, and `<Minimap />`).
   - Clicking a 3D celestial body (`id !== null`), `<BodiesPanel />` row, `Zoom to` (`details-button-system-details`), or `Centre on map` (`details-button-center`) while on `/discover*` switches to the corresponding `Map` route (`/galaxy`, `/system/$id`, `/planet/$id`) at that target with `?layer=` and `layer:*` stripped; empty-canvas taps (`id === null`) stay on the current `/discover*` route.

5. **Global `Directions` Button Disablement**
   - Set `disabled` on `details-button-directions` in [`src/components/domain/DetailsPanel/DetailsActionControls.tsx`](../../../src/components/domain/DetailsPanel/DetailsActionControls.tsx) across all views.
   - Mark button-click E2E flows in [`e2e/journey-1-reader-flow.spec.ts`](../../../e2e/journey-1-reader-flow.spec.ts) and [`e2e/journey-5-transit-planner-flow.spec.ts`](../../../e2e/journey-5-transit-planner-flow.spec.ts) with `test.fixme(...)` noting temporary disablement until the routing initiative lands (direct `?route=` URL contracts remain active).

## Out of Scope
- Renaming `/galaxy` to `/neighbourhood` (Track 2).
- Guided tour layout or card customisations beyond moving layer cues into `/discover*` (Track 3).
- Re-enabling or extending multi-leg `Directions` routing (`FS-014`).

## Non-Functional Requirements
- Zero backwards-compatible shims or aliases (`buildLayerGalaxyHref` removed cleanly).
- Zero WebGL `<Canvas>` context teardown across `Map` ↔ `Discover` ↔ `Guide` transitions.
- All modified files `<= 300` lines; zero `audit:guards`, `audit:ui`, `audit:r3f`, `lint`, or `typecheck` violations.

## Acceptance Criteria
- [x] `/discover`, `/discover/system/$systemId`, and `/discover/planet/$planetId` are registered in `src/router/index.ts`, parsed synchronously by `parseSpatialRouteTarget` and `isDiscoverPathname` on cold deep-links, and share the persistent `LazyGalaxyView` canvas across `/`, `/galaxy`, and `/discover`.
- [x] All layer URL builders (`buildLayerDiscoverHref`, `pickRandomLayerOverviewHref`, `overviewHref`, `resolveLayerItemTargetHref`, `buildLayerCloseHref`, `buildDiscoverLayerHref`, and canon/overlay links) target `/discover*`; `buildLayerGalaxyHref` is removed with zero aliases.
- [x] Map routes never mount `<LayerCard />` or `<DiscoverPanel />`; closing `<LayerCard />` via `data-testid="layer-card-close"` navigates to `/discover` with `?layer=` and `layer:<slug>` cleared, reopening `<DiscoverPanel />`.
- [x] `useUIStore` replaces `isDiscoverOpen`/`isLayerCardOpen` with `lastDiscoverHref` (default `'/discover'`) alongside `lastMapHref`; `ConsoleDock` `Discover` (`console-dock-discover`) is an `<a href={discoverHref}>` link that restores `lastDiscoverHref` from `Map`/`Guide`; tapping any active `ConsoleDock` tab inside its native route family (`Discover` on `/discover*`, spatial `Map` on `/`, `/galaxy`, `/system/*`, `/planet/*`, `Guide` on `/guide/*`) preserves the current sanitised `href` for modified/context-menu open-in-tab and prevents SPA navigation on unmodified plain clicks (while closing the mobile `Bodies` drawer), whereas `/search` targets `lastMapHref` so `Map` exits `/search`; Map search state and Discover layer/filter state never leak across workspaces.
- [x] `/discover*` omits global `<Search />`, renders `Discover` / `Discover > <Layer Title>` / `Discover > <Layer Title> > <Stop Title>` breadcrumbs, mounts `<DiscoverPanel />` (without modal `×`) when `?layer=` is absent, and mounts `<LayerCard />` (plus `<DetailsPanel />` when `?focus=` is set, `<BodiesPanel />`, and `<Minimap />`) when `?layer=` is active.
- [x] Selecting a 3D celestial body (`id !== null`), `<BodiesPanel />` row, `Zoom to` (`details-button-system-details`), or `Centre on map` (`details-button-center`) from `/discover*` navigates to the matching `Map` route with `?layer=` and `layer:*` stripped, whereas empty-canvas taps (`id === null`) remain on `/discover*`.
- [x] `details-button-directions` is globally `disabled` in `DetailsActionControls.tsx`, and the affected button-click E2E tests in `e2e/journey-1-reader-flow.spec.ts` and `e2e/journey-5-transit-planner-flow.spec.ts` are marked `test.fixme(...)` while direct `?route=` URL contracts remain active.
- [x] Zero WebGL `<Canvas>` context teardowns occur across `Map` ↔ `Discover` ↔ `Guide` transitions, and all modified files remain `<= 300` lines.
- [x] `npm run lint`, `npm run typecheck`, `npm run audit:guards`, `npm run audit:ui`, `npm run audit:r3f`, `npm run test:coverage`, `npm run build`, and 5-viewport Playwright visual verification (`npm run capture:views`) pass cleanly.
