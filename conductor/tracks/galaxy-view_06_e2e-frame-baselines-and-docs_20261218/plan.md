# Implementation Plan: Full-Scale E2E, Frame-Time Baselines, Multi-Viewport Review & Canonical Documentation

## Phase 1: `/galaxy` Frame-Time, GPU Upload & Main-Thread Jank Baselines
- [ ] **Red/Green/Refactor**: Add `/galaxy` (`rootTestId: 'galaxy-view-root'`) to `SPATIAL_VIEWS` in `e2e/frame-time-baseline.spec.ts` alongside `/neighbourhood`, `/system/sol`, and `/planet/earth`, adding GPU upload cadence and main-thread jank/long-task assertions during 30-frame pointer drag and streaming.
- [ ] **Red/Green/Refactor**: Run `e2e/frame-time-baseline.spec.ts`, record empirical `/galaxy` baseline metrics (`fps`, `meanFrameTimeMs`, `p95FrameTimeMs`, `maxDrawCalls`) in `scripts/guards/frame-time-baseline.json`, and verify regression thresholds pass deterministically.
- [ ] **Phase 1 Checkpoint**: Run `standards` cleanup across touched files; verify `npm run lint`, `npm run typecheck`, `npm run audit:guards`, and `npx playwright test e2e/frame-time-baseline.spec.ts`; commit checkpoint.

## Phase 2: Full-Scale `/galaxy` E2E Test Suite (`e2e/galaxy-view.spec.ts`)
- [ ] **Red/Green/Refactor**: Author `e2e/galaxy-view.spec.ts` covering cold `/galaxy` load, URL camera query sync (`cx`, `cy`, `cz`, `dist`), and `/galaxy?focus=<slug>` dossier hydration into `<DetailsPanel />` (`details/<0..z>.<hash>.json`).
- [ ] **Red/Green/Refactor**: Add `<SearchPanel />` cross-scale routing (`targetView: 'galaxy'` vs `'neighbourhood'` and prefix shard fetch), `<BodiesPanel scope="galaxy" />` hover/focus selection, 3-beat `Galaxy` breadcrumb ↔ `Zoom to Neighbourhood` (`/neighbourhood?center=sol`) transitions, and `/discover` boundary checks to `e2e/galaxy-view.spec.ts`.
- [ ] **Phase 2 Checkpoint**: Run `standards` cleanup across touched files; run `npm run test:e2e` across the full E2E suite (`galaxy-view.spec.ts`, `cross-scale-choreography.spec.ts`, `neighbourhood-ui-sync.spec.ts`, `url-contracts.spec.ts`); commit checkpoint.

## Phase 3: Canonical Documentation Updates & 5-Viewport Visual Review
- [ ] **Docs**: Update `docs/reference/data-sources.md` to document all 13 new empirical astronomical sources, authorities, citations, licences, scopes, and output artefacts matching `scripts/sources.config.ts`.
- [ ] **Docs**: Update `docs/reference/data-formats.md` to specify `GALX` v2 3D field shards (`macro-disc-density.<hash>.bin`, `local-tomography-density.<hash>.bin`), `LOD 0/1/2` spatial hull shards (`index.<hash>.json`, `tile_<lod>_<ix>_<iy>[_<iz>].<hash>.bin`), lazy `details/<0..z>.<hash>.json` structure shards, lazy prefix search shards (`search/galactic-catalog.<bucket>.<hash>.json`), `DataConfidence`, and `PROJECTED_SYSTEM_FLAGS` / `PROJECTED_BODY_FLAGS`.
- [ ] **Docs**: Update `docs/architecture/data-pipeline.md` to document the multi-regime Galaxy and Neighbourhood ISM pipeline architecture, content-hashed `manifest.json` emission, hard-fail build semantics on missing/corrupt sources or invalid schemas, and `audit:budgets` enforcement.
- [ ] **Visual Review**: Execute 5-viewport Playwright visual capture (`npm run capture:views` across `390×844`, `768×1024`, `1024×768`, `1440×900`, `2560×1440` into `/tmp/starmap-screenshots`) for `/galaxy`, `/galaxy?focus=<slug>`, and `/neighbourhood?center=sol`, verifying legibility and zero layout defects.
- [ ] **Phase 3 Checkpoint**: Run `standards` cleanup over touched docs and tests; verify `npm run lint`, `npm run typecheck`, `npm run audit:guards`; commit checkpoint.

## Phase 4: All 7 Quality Gates, Dual Review, `CHANGELOG.md` & Initiative Closure
- [ ] **Gate Verification**: Execute all 7 quality gates (`npm run lint`, `npm run typecheck`, `npm run audit:guards`, `npm run audit:ui`, `npm run audit:r3f`, `npm run audit:budgets`, `npm run build` + `npm run audit:bundle`, `npm run test:coverage`, and `npm run test:e2e`).
- [ ] **Dual Review & Fixes**: Run `code-review` and `architecture-review` across the completed `galaxy-view` changeset and resolve all raised findings.
- [ ] **Closure & Checkpoint**: Append Track 06 and initiative summary to `CHANGELOG.md`, verify `conductor/tracks.md` and initiative decision/architecture promotion readiness, and commit final checkpoint.
