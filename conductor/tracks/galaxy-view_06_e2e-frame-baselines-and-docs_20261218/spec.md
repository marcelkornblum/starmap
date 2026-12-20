# Specification: Full-Scale E2E, Frame-Time Baselines, Multi-Viewport Review & Canonical Documentation

## 1. Overview

Track 06 locks full-stack performance, end-to-end functional coverage, multi-viewport visual verification, and canonical project documentation across the four-scale Starmap hierarchy (`/galaxy` ↔ `/neighbourhood` ↔ `/system` ↔ `/planet`) per decisions `GV-004`, `GV-006`, `GV-007`, `GV-008`, and `GV-012` in [`decision-log.md`](../../initiatives/galaxy-view/decision-log.md).

Per `GV-006`, `Discover` stays rooted at Neighbourhood (`/discover`); `/discover/galaxy` does not exist.

## 2. Scope

- **Frame-Time, GPU Upload & Main-Thread Jank Baselines (`e2e/frame-time-baseline.spec.ts`):**
  - Extend `SPATIAL_VIEWS` with `{ route: '/galaxy', rootTestId: 'galaxy-view-root' }` alongside `/neighbourhood`, `/system/sol`, and `/planet/earth`.
  - Enforce frame-time, draw-call, GPU upload, and main-thread jank budgets across all four spatial views, recording the `/galaxy` baseline entry in [`scripts/guards/frame-time-baseline.json`](../../../scripts/guards/frame-time-baseline.json).
- **Galaxy View E2E Integration Suite (`e2e/galaxy-view.spec.ts`):**
  - Cold load on `/galaxy`, URL camera query sync (`cx`, `cy`, `cz`, `dist`), `/galaxy?focus=<slug>` hydration into `<DetailsPanel />`, `<SearchPanel />` cross-scale navigation (`targetView: 'galaxy'` vs `'neighbourhood'`), `<BodiesPanel scope="galaxy" />` selection, 3-beat `Galaxy` breadcrumb ↔ `Zoom to Neighbourhood` (`/neighbourhood?center=sol`) transitions, and `/discover` boundary checks.
- **5-Viewport Visual Verification (`npm run capture:views`):**
  - Capture live Playwright renders into `/tmp/starmap-screenshots` across all five standard viewports (`390×844`, `768×1024`, `1024×768`, `1440×900`, `2560×1440`).
- **Canonical Reference & Architecture Documentation:**
  - Holistic updates to [`docs/reference/data-sources.md`](../../../docs/reference/data-sources.md), [`docs/reference/data-formats.md`](../../../docs/reference/data-formats.md), and [`docs/architecture/data-pipeline.md`](../../../docs/architecture/data-pipeline.md).
- **Quality Gates & Initiative Closure:**
  - Full pass across all 7 automated quality gates plus dual `code-review` and `architecture-review`, `CHANGELOG.md` update, and initiative archival readiness.

## 3. Out of Scope

- Adding a `/discover/galaxy` route or kiloparsec-scale Discover tours (`GV-006`).
- Scroll-zoom cross-scale ceiling/floor auto-transitions (`GV-007`, tracked in [`conductor/backlog.md`](../../backlog.md)).
- New runtime features beyond defect fixes identified during E2E, visual review, or dual review.

## 4. Functional Requirements

### 4.1 `/galaxy` Frame-Time, GPU Upload & Jank Baselines (`e2e/frame-time-baseline.spec.ts`)
- Add `{ route: '/galaxy', rootTestId: 'galaxy-view-root' }` to `SPATIAL_VIEWS` in `e2e/frame-time-baseline.spec.ts`.
- Measure 30-frame pointer drag telemetry (`fps`, `meanFrameTimeMs`, `p95FrameTimeMs`, `maxDrawCalls`) plus per-frame GPU upload cadence (bounded by `deviceTierService` `maxGpuUploadsPerFrame`) and main-thread long-task / frame-jitter spikes during continuous camera motion and tile streaming.
- Assert `/galaxy` meets `meanFrameTimeMs <= 40`, `p95FrameTimeMs <= min(baseline * 1.25, 65)`, `maxDrawCalls <= baseline.maxDrawCalls`, and bounded main-thread jank alongside `/neighbourhood`, `/system/sol`, and `/planet/earth`.
- Lock the verified `/galaxy` baseline row in `scripts/guards/frame-time-baseline.json`.

### 4.2 Full-Scale Galaxy E2E Suite (`e2e/galaxy-view.spec.ts`)
- **Cold Load & Landing Pose:** Visit `/galaxy`, assert `galaxy-view-root` and WebGL `<canvas>` draw calls (`data-gl-draw-calls > 0`), verify zero console errors or uncaught `pageerror` events, and verify `/galaxy` cold-loads the macro Milky Way pose (`28.00 kpc`) while `/galaxy?pose=solar-quadrant` loads the Solar Quadrant pose (`target: [0.4, 0.2, 0]`, `distance: 10.50 kpc`).
- **URL Camera Query Sync (`cx, cy, cz, dist`):** Pan and zoom inside `/galaxy` and assert URL query parameters (`cx`, `cy`, `cz`, `dist`) synchronise deterministically; cold-load `/galaxy?cx=...&cy=...&cz=...&dist=...` and assert camera restoration matches the query state.
- **`/galaxy?focus=<slug>` Dossier Hydration:** Navigate directly to `/galaxy?focus=<slug>`, assert `<DetailsPanel />` opens automatically with structured `{ value, unit }` dimensions and distances, survey citations, canonical confidence badge (`Confirmed` / `Candidate` / `Projected`), `Centre on map`, and `Zoom to Neighbourhood` when focused on Sol.
- **`<SearchPanel />` Cross-Scale Navigation:** Query macro galactic structures and local Neighbourhood stars inside `<SearchPanel />`, verify prefix shard hydration (`galactic-catalog.<bucket>.<hash>.json`), verify `targetView="galaxy"` items navigate to `/galaxy?focus=<slug>`, and verify `targetView="neighbourhood"` items navigate to `/neighbourhood?focus=<slug>`.
- **`<BodiesPanel scope="galaxy" />` Selection & Sync:** Assert `<BodiesPanel scope="galaxy" />` lists active aperture structures within the viewport `activeCutoff` (`40 / 60 / 96`), verify row hover elevates 3D `<CelestialEntity>` state, and verify clicking a row updates `?focus=<slug>` and `<DetailsPanel />`.
- **3-Beat `Galaxy` Breadcrumb ↔ `Zoom to Neighbourhood` Transitions:** Trigger `Zoom to Neighbourhood` from Sol in `/galaxy` to transition via 3-beat `CrossScaleStageHost` choreography into `/neighbourhood?center=sol` (verifying `neighbourhood-view-root` and `LOD 2` Local Bubble continuity), then click the `Galaxy` breadcrumb to return to `/galaxy` at the canonical Solar Quadrant pose.
- **`Discover` Route Invariant (`GV-006`):** Verify `Discover` remains rooted at `/discover` and never creates or links to `/discover/galaxy`.

### 4.3 Multi-Viewport Visual Verification (`npm run capture:views`)
- Capture screenshots into `/tmp/starmap-screenshots` across all five viewports (`390×844` Mobile Portrait, `768×1024` Tablet Portrait, `1024×768` Tablet Landscape, `1440×900` Desktop Standard, `2560×1440` Desktop Ultrawide) for:
  - `/galaxy` (Solar Quadrant overview and zoomed `LOD 1/2` views)
  - `/galaxy?focus=<slug>` (open `<DetailsPanel />` across desktop, tablet, and mobile detent sheet)
  - `/neighbourhood?center=sol` (`LOD 2` Local Bubble shell and CLIC cloud continuity)
- Verify zero clipped HUD panels, zero overlapping mobile visor controls, and legible perspective-invariant cartographic stipple, hachure, and hatching patterns across all five viewports.

### 4.4 Canonical Documentation Updates
- **`docs/reference/data-sources.md`:** Document all 13 new empirical astronomical datasets integrated into `scripts/sources.config.ts` and the Galaxy / Neighbourhood ISM pipeline, recording scientific authority, upstream resource, citation, licence, spatial scope, fields provided, and target artefacts.
- **`docs/reference/data-formats.md`:** Specify the `GALX` v2 binary 3D field shard format (`public/data/galaxy/macro-disc-density.<hash>.bin` at `256×256×24×4` and `public/data/galaxy/local-tomography-density.<hash>.bin` at `160×160×40×4`, `48`-byte header and `RGBA8` `[stars, clouds, cavities, confidence]` channels), `LOD 0/1/2` spatial hull shard binary layout (`public/data/galaxy/shards/index.<hash>.json` and `tile_<lod>_<ix>_<iy>[_<iz>].<hash>.bin`), lazy `details/<0..z>.<hash>.json` structure shards, lazy prefix search shards (`search/galactic-catalog.<bucket>.<hash>.json`), `search/startup.<hash>.json <= 1.5 MiB`, and updated `DataConfidence` / `PROJECTED_SYSTEM_FLAGS` / `PROJECTED_BODY_FLAGS` schema pointers.
- **`docs/architecture/data-pipeline.md`:** Document the two-regime offline pipeline modules, `GALX` v2 and `LOD 0/1/2` shard emitters, content-hashed `manifest.json` registration, hard-fail build semantics (`npm run data:build` exits non-zero on missing/corrupt required sources or invalid schemas with zero silent synthetic fallbacks), and `audit:budgets` validation.

## 5. Non-Functional Requirements

- **Deterministic E2E Execution:** `npm run test:e2e` passes deterministically (`workers=1`) with zero flaky retries and zero output files written inside the workspace (`<appDataDir>` / `/tmp/starmap-*` only).
- **Documentation Integrity:** All documentation edits follow British English, positive target-state prose, relative Markdown links, and zero duplicate schema drift relative to TypeScript contracts.
- **Full 7-Gate Verification:** All 7 quality gates pass consecutively after final edits:
  1. `npm run lint`
  2. `npm run typecheck`
  3. `npm run audit:guards`
  4. `npm run audit:ui`
  5. `npm run audit:r3f`
  6. `npm run audit:budgets` (paired with `npm run build` and `npm run audit:bundle`)
  7. `npm run test:coverage` and `npm run test:e2e`

## 6. Acceptance Criteria

1. `e2e/frame-time-baseline.spec.ts` includes `/galaxy` in `SPATIAL_VIEWS`, enforces frame-time, draw-call, GPU upload, and main-thread jank budgets against `scripts/guards/frame-time-baseline.json`, and passes alongside `/neighbourhood`, `/system/sol`, and `/planet/earth`.
2. `e2e/galaxy-view.spec.ts` passes all six integration scenarios plus `Discover` `/discover` scope assertions with zero `pageerror` or console errors.
3. 5-viewport `npm run capture:views` screenshots confirm visual fidelity and layout containment across all standard viewports.
4. `docs/reference/data-sources.md`, `docs/reference/data-formats.md`, and `docs/architecture/data-pipeline.md` accurately document all 13 empirical sources, `GALX` v2 3D field shards, `LOD 0/1/2` spatial hull shards, lazy `details/<0..z>.<hash>.json` and `galactic-catalog.<bucket>.<hash>.json` shards, and hard-fail build semantics.
5. All 7 quality gates, `npm run build`, `npm run audit:bundle`, `npm run test:coverage`, `npm run test:e2e`, and dual `code-review` + `architecture-review` pass with zero unresolved findings, `CHANGELOG.md` is updated, and the `galaxy-view` initiative is ready for archival closure.
