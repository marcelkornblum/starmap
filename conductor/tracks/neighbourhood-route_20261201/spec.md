# Specification: Rename `/galaxy` to `/neighbourhood` Across Site & Codebase

## Overview
Replaces the `/galaxy` route, user-facing `Galaxy` navigation labels, and internal `galaxy` / `Galaxy` view, scene, scope, store, service, hook, test, and `data-testid` identifiers with British English `/neighbourhood` / `Neighbourhood` / `neighbourhood` across the site and codebase, with zero backwards-compatible route or symbol aliases.

## Scope

1. **Route & URL Cutover (`/neighbourhood`)**
   - Replace `/galaxy` with `/neighbourhood` in [`src/router/index.ts`](../../../src/router/index.ts) (`mainNeighbourhoodRoute`), [`src/router/RootLayout.tsx`](../../../src/router/RootLayout.tsx), [`src/utils/spatialRoute.ts`](../../../src/utils/spatialRoute.ts), [`src/hooks/useSpaLocation.ts`](../../../src/hooks/useSpaLocation.ts), [`src/stores/useUIStore.ts`](../../../src/stores/useUIStore.ts), [`src/components/domain/SpatialShell/consoleDockHelpers.ts`](../../../src/components/domain/SpatialShell/consoleDockHelpers.ts), [`src/components/domain/ConsoleDock/ConsoleDock.tsx`](../../../src/components/domain/ConsoleDock/ConsoleDock.tsx), all URL builders (`searchUrls.ts`, `detailsNavigation.ts`, `detailsCamera.ts`, `detailsBreadcrumbs.ts`, `neighbourhoodMinimap.ts`, `journeyProfilesAndUrls.ts`), views, Guide detail companion links, `scripts/guards/frame-time-baseline.json`, and `scripts/pipeline/guideAndBaselinesEmitter.ts`.
   - Zero `/galaxy` fallback routes or redirect shims; `/` remains the root alias rendering `NeighbourhoodView`.

2. **User-Facing Navigation & Copy**
   - Update top-of-view breadcrumbs (`Neighbourhood`, `Neighbourhood > Search`, `Neighbourhood > <System Name>`, `Neighbourhood > <System Name> > <Planet Name>`) and macro-scale route-status copy (`journeyBuilder.ts`) from `Galaxy` to `Neighbourhood`.
   - Preserve genuine astronomical and canon terminology (`Galactic Frame`, `Galactic Plane`, `Galactic Structures & Deep Sky`, `Milky Way`, *The Hitchhiker's Guide to the Galaxy*, `GALACTIC_FRAME`, `galactic-structures.json`).

3. **Full Internal Identifier, Filename, Scope & `data-testid` Rename**
   - Rename `scope` / `viewScope` / `targetView` union member `'galaxy'` to `'neighbourhood'` across types, canvas, domain components, services, hooks, stores, and `data/seed/guide-examples.json`.
   - Rename the 15 `src/` `galaxy*` / `Galaxy*` modules (and their colocated tests/stories) plus `e2e/galaxy-ui-sync.spec.ts` to `neighbourhood*` / `Neighbourhood*` (`NeighbourhoodView`, `NeighbourhoodScene`, `BodiesNeighbourhoodSystemRow`, `useNeighbourhoodViewModel`, `useNeighbourhoodAperture`, `useNeighbourhoodFocusAndSelection`, `useNeighbourhoodFocusNavigation`, `useNeighbourhoodPanels`, `useNeighbourhoodStoreSync`, `neighbourhoodCenterResolution`, `neighbourhoodBodiesExtractor`, `neighbourhoodFocusResolver`, `neighbourhoodMinimap`, `neighbourhoodEntityMerge`, `useNeighbourhoodViewCamera`, `e2e/neighbourhood-ui-sync.spec.ts`).
   - Rename `data-testid` and `data-scope` attributes (`neighbourhood-view-root`, `bodies-neighbourhood-systems-list`, `bodies-neighbourhood-systems-empty`, `bodies-neighbourhood-system-*`, `data-scope="neighbourhood"`).
   - Rename store fields (`lastNeighbourhoodSearch`, `savedNeighbourhoodCamera`, etc.) and URL builder symbols (`buildTagNeighbourhoodHref`, `buildNeighbourhoodSystemNavigationHref`, etc.) cleanly with zero legacy aliases.

4. **Data Pipeline, Tests, Stories & Documentation Sync**
   - Regenerate `public/data/` (`guide-examples.<hash>.json` + `manifest.json`) so emitted Guide example links point to `/neighbourhood?focus=...`.
   - Update all unit, integration, Storybook, fixture, and Playwright E2E suites.
   - Synchronise [`docs/architecture/routing-and-state.md`](../../../docs/architecture/routing-and-state.md), [`docs/design/view-requirements.md`](../../../docs/design/view-requirements.md), and any other active docs under `docs/`.

## Out of Scope
- Renaming astronomical coordinate-frame identifiers (`GALACTIC_FRAME`, `GalacticCameraController`, `GalacticSceneEntry`, `galacticAperture`, `galactic-structures.json`).
- Guided tour layout or Discover view customisations (Track 3).
- Archiving completed standalone tracks `discover-route_20261130` and `neighbourhood-route_20261201` (deferred until Track 3 finishes).

## Non-Functional Requirements
- Zero backwards-compatible shims, type aliases, or `/galaxy` route fallbacks.
- Zero WebGL `<Canvas>` context teardown across `/` ↔ `/neighbourhood` ↔ `/discover*` ↔ `/system/*` ↔ `/planet/*` ↔ `/guide/*`.
- All modified/renamed non-test `src/` files remain `<= 300` lines; zero `lint`, `typecheck`, `audit:guards`, `audit:ui`, or `audit:r3f` violations.

## Acceptance Criteria
- [x] `/neighbourhood` is registered in `src/router/index.ts` (`mainNeighbourhoodRoute`) and replaces `/galaxy` across all routes, URL builders, stores, views, scripts, and emitted data with zero `/galaxy` route aliases.
- [x] Top-of-view breadcrumbs and macro-scale route copy display `Neighbourhood` while astronomical and canon terms (`Galactic Frame`, `Galactic Plane`, `Milky Way`, etc.) remain unchanged.
- [x] All 15 `src/` `galaxy*`/`Galaxy*` modules, colocated tests/stories, `e2e/neighbourhood-ui-sync.spec.ts`, `'neighbourhood'` scope literals, store fields, and `neighbourhood-*` `data-testid`/`data-scope` attributes are cleanly renamed with zero legacy aliases.
- [x] `data/seed/guide-examples.json`, `scripts/pipeline/guideAndBaselinesEmitter.ts`, and `scripts/guards/frame-time-baseline.json` use `neighbourhood` / `/neighbourhood`, and regenerated `public/data/` contains zero `/galaxy` URLs.
- [x] Active `docs/` (`routing-and-state.md`, `view-requirements.md`, etc.) and `CHANGELOG.md` are synchronised.
- [x] `npm run lint`, `npm run typecheck`, `npm run audit:guards`, `npm run audit:ui`, `npm run audit:r3f`, `npm run build`, `npm run test:coverage`, Playwright E2E, and 5-viewport `npm run capture:views` pass cleanly.
