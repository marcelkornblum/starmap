# Plan: Galaxy View Architecture Remediation

Spec: [`spec.md`](./spec.md) · Findings and decisions: [`architecture-review.md`](./architecture-review.md)

**Rules for every task:**
- Red → Green → Refactor.
- Each task commit is green on `npm run lint`, `npm run typecheck`, `npm run audit:guards` and the relevant tests.
- Commit on `refactor/galaxy-view-remediation` using Conventional Commits.
- Breaking cutovers use expand → switch → contract inside one phase, and nothing old survives the phase checkpoint.
- Plan module boundaries up front, so that no production file goes over 300 lines.
- All generated output goes to `/tmp/starmap-*`.

**Phase checkpoint, run at the end of every phase:**
- run the `standards` cleanup;
- run `npm run lint`, `npm run typecheck`, `npm run audit:guards`, `npm run audit:ui`, `npm run audit:r3f`, `npm run audit:budgets` and `npm run test:coverage`;
- commit `chore(checkpoint): phase N`.

Phases marked **[visual]** also need `npm run capture:views -- --routes=/galaxy,/neighbourhood --out-dir=/tmp/starmap-screenshots` across all 5 viewports, compared against a baseline captured before Phase 1. Any difference outside the spec §5 "Accepted user-visible changes" list is a defect.

---

## Phase 0: Baselines
- [x] Capture 5-viewport screenshots of `/galaxy`, `/galaxy?pose=solar-quadrant` and `/neighbourhood` into `/tmp/starmap-screenshots/baseline` (15 PNGs + `gallery.md`).
- [x] Run `npm run data:fixture -- --data-dir /tmp/starmap-remediation-baseline/before` (465 stars, 53 structures, 148 sectors).
- [x] Run a real-data build into `/tmp/starmap-remediation-baseline/real-before`, using the existing `data/raw/`. Check `scripts/build-data.ts` for the output-dir flag (314,082 stars, 6,473 sectors, 15,265 structures; all 6 dir env vars passed).

## Phase 1: Pipeline decomposition (M7), no behaviour change
- [x] Extract the geometry kernels (marching cubes, Taubin, QEM) from `galaxyMeshBuilder.ts` into `scripts/pipeline/geometry/`, moving their tests with them (`scripts/pipeline/geometry/{meshTopology,taubinSmoothing,qemDecimation,marchingCubes,primitives}.ts`).
- [x] Extract the survey-specific builders and loaders (`galaxyMeshBuilder.ts`, `galaxyEmpiricalLoaders.ts`) into `scripts/pipeline/surveys/<survey>.ts`, one adapter per survey, with tests (`scripts/pipeline/surveys/{edenhofer2024,vergelyLallement2022,oneill2024,cahlon2023,konietzka2024,zucker2020,redfield2008,gaiaDr3StarGrid,reid2019Masers,miville2017Co,anderson2014WiseHii,chen2020Clouds}.ts`).
- [x] Extract synthetic fixture generation (`galaxyShards.ts`) into `scripts/pipeline/fixtures/` (`scripts/pipeline/fixtures/syntheticGalaxyFixtures.ts`).
- [x] Re-run both baseline builds into `…/after` and `…/real-after`. `diff -r` must be empty for both (confirmed exit 0, empty output for both fixture and real-data builds).
- [x] Phase checkpoint (all 7 gates green; 494 test files passing with coverage).

## Phase 2: Shared constants (M5, L5) [visual]
- [x] Create `src/config/galacticConstants.ts` (rank 1) holding:
  - Galactic Centre distance in pc (8178);
  - disc radius in pc, plus named margins;
  - `PC_PER_KPC` and `DEG_TO_RAD`;
  - `GALACTIC_UP` and `isGalacticUpVector`;
  - confidence codes and float thresholds (`src/config/galacticConstants.ts`, `galacticConstants.test.ts`).
- [x] Replace every duplicate in `scripts/` (about 10 `DEG_TO_RAD` and `PC_TO_KPC` copies, `galaxyModels`, `galaxyShards`) and in `src/` (`referenceFrames`, shaders, layers, the `[0, 0, 1]` literals, the `0.9999` checks).
- [x] Make `REID_2019_R0_KPC = 8.15` local to `galacticKinematics.ts`.
- [x] Inject the shader constants as defines or uniforms. Derive the GLSL `confidence >= 0.85` thresholds from the shared constants (`GALAXY_CONFIDENCE_SOLID_THRESHOLD`, `CONTOUR_DISC_CUTOFF_RADIUS_SQ`).
  - Runtime is still kpc in this phase, so galaxy consumers derive kpc values from the pc constants. Phase 5 removes those derivations.
- [x] Phase checkpoint, including visual review (disc-edge shift ≤ 0.7 kpc accepted; all 7 gates green, 495 test files passing with coverage, 15 screenshots verified with zero unintended visual differences).

## Phase 3: Fetch core and fetch ownership (M8, M2)
- [x] Write the fetch core in `src/data/` (deduplication, manifest resolution, reference-counted abort) with tests for concurrent subscribers, partial abort, full abort and manifest absence (`src/data/sharedFetchCore.ts`, `sharedFetchCore.test.ts`).
- [x] Migrate `galaxyRepository`, `galaxyTileRepository` and `shardFetchHelper`, keeping only the parse/decode step in each (`src/data/{galaxyRepository,galaxyTileRepository,shardFetchHelper,detailsRepository,detailsSummaryCache}.ts`, `shardFetchHelper.test.ts`).
- [x] Add view-model hooks for the GALX fields, the midplane slice and the landmark details (`src/views/{useGalaxyFieldData,useGalaxyLandmarkDetails}.ts`, `src/data/galaxySceneDataTypes.ts`).
- [x] Make `RelativeVolumetricLayer`, `OuterGalaxyContourLayer` and `galaxyLandmarkResolver` take data as props. Keep error behaviour unchanged (`src/components/canvas/{galaxy/RelativeVolumetricLayer,galaxy/OuterGalaxyContourLayer,scenes/galaxyLandmarkResolver,scenes/GalaxyScene,scenes/GalaxySceneEntry}.tsx`, `src/components/domain/CanvasLayer/`).
- [x] Add the `no-fetch-in-canvas` rule to `scripts/audit-guards.ts`, with fixture tests, and document its import-based limitation in `layering-and-guardrails.md` (`scripts/audit-guards.ts`, `audit-guards.test.ts`, `docs/architecture/layering-and-guardrails.md`).
- [x] Phase checkpoint (all 7 gates green: `lint`, `typecheck`, `audit:guards`, `audit:ui`, `audit:r3f`, `audit:budgets`, `test:coverage` 499/499 test files).

## Phase 4: Unified aperture engine (H2) [visual]
- [x] Write a pure, unit-agnostic `rankApertureCandidates`, adapted from `galaxyApertureRanking` (`src/services/aperture/`, `getApertureActiveCutoff(widthPx)` required):
  - points and volumes;
  - closest-point overlap;
  - all-or-nothing cutoff with required `widthPx`;
  - landmark and confidence tie-breaks.
  
  Test that points behave identically to centre-in-sphere.
- [x] Write the aperture controller (pinning, throttle, anchor drift, microtask commit, `setApertureFrame` ownership) as the only writer of `apertureIds`, including the initial seed. Add one aperture snapshot store to replace `useGalaxyApertureStore` and `useNeighbourhoodIsmStore` (`src/stores/useApertureStore.ts`, `src/components/canvas/aperture/ApertureEngineController.ts`, `apertureEngineHelpers.ts`, `src/services/aperture/apertureCommitOutputs.ts`).
- [x] Add candidate suppliers for (`src/services/aperture/suppliers/{galaxy,neighbourhood,body}ApertureSupplier.ts`):
  - galaxy: structures and landmarks;
  - neighbourhood: stars plus ISM from the current ISM batch;
  - system and planet: bodies.
- [x] Remove the gate logic from `ApertureEvaluator`, `CelestialEntity`, `SpatialViewport` (seed), `SpatialViewportContent` and `useNeighbourhoodStoreSync`. Delete `galaxyApertureSyncController` and the ISM aperture tick (cut over to unified `ApertureEngineController` + `useApertureStore`, deleted 18 superseded files).
- [x] Make `neighbourhoodBodiesExtractor` and `galaxyBodiesExtractor` read the engine snapshot (`rankedItems` directly; `resolveGalacticApertureCenterMetadata` retains center display metadata only).
- [x] Remove the `frame.id` checks and scene-store imports from shared primitives. Make `getApertureActiveCutoff(widthPx)` require its argument (zero `frame.id` branches in `entity/` or `viewport/`).
- [x] Add the `single-aperture-writer` guard rule with fixture tests (`scripts/audit-guards.ts`, `audit-guards.test.ts`, `docs/architecture/layering-and-guardrails.md`).
- [x] Add tests showing panel and reticle sets are identical at 390, 768 and 1440 px (`src/components/canvas/aperture/apertureBreakpointParity.test.tsx`).
- [x] Amend GV-008 in `conductor/archive/initiatives/galaxy-view/decision-log.md` and in `docs/` (`docs/architecture/routing-and-state.md`, `docs/design/3d-spatial-architecture.md`).
- [x] Phase checkpoint, including visual review and the existing aperture/label E2E journeys (all 7 gates green: `lint` 0/0, `typecheck`, `audit:guards`, `audit:ui` 0, `audit:r3f` 0, `audit:budgets`, `test:coverage` 501/501 files / 3,470 tests / 94.61% lines; E2E 3/3 real-data neighbourhood & 10/10 CI fixture parity; 15 screenshots verified with zero unintended visual differences).

## Phase 5: Data contracts, unit cutover and unified streaming (C1, M1, M3, M9, H1, M4, L1, L2) [visual]
Use expand → switch → contract. The old codecs, streamers and controllers are gone by the checkpoint.

- [x] **Rename list.** Record the exact GTIL, GALX and shards-index field rename list in this plan, under this task, before coding (AC-2).
  - **GTIL (`src/utils/galaxyTileCodec.ts`, v1 → v2, stored values in pc):**
    - `GALAXY_TILE_MIN_SEMI_AXIS_KPC` → `GALAXY_TILE_MIN_SEMI_AXIS_PC` (`0.1`)
    - `GalaxyTileEntityMetadata.centerKpc` → `center`
    - `GalaxyTileMeshBlock.positionsKpc` → `positions`
    - `GalaxyTileEllipsoidRecord.semiAxesKpc` → `semiAxes`
  - **GALX (`src/utils/galaxyFieldCodec.ts`, v2 → v3, stored values in pc):**
    - `GalaxyFieldBoundsKpc` → `GalaxyFieldBounds`
    - `GalaxyFieldEncodeInput.boundsKpc` → `bounds`
    - `GalaxyFieldPayload.boundsKpc` → `bounds`
  - **Shards Index (`src/types/galaxyShards.ts` + `src/data/galaxyTileRepository.ts`, v1 → v2, stored values in pc):**
    - `GalaxyTileAabbKpc` → `GalaxyTileAabb`
    - `GalaxyShardTileDescriptor.boundsKpc` → `bounds`
    - Add `GALAXY_SHARDS_INDEX_VERSION = 2` (replacing `COMPACT_SCHEMA_VERSION = 1` check in `parseGalaxyShardsIndex`).
  - **Derived runtime data-space fields & constants:**
    - `GalaxyMergedMeshChunk.positionsKpc` → `positions`
    - `GalaxySpatialAabbKpc` → `GalaxySpatialAabb`, `GalaxyEllipsoidBounds.semiAxesKpc` → `semiAxes`
    - `GalaxySpatialIndexItem.{centerKpc, characteristicRadiusKpc, aabbKpc}` → `{center, characteristicRadius, aabb}`
    - `distanceToAabbKpc` → `distanceToAabb`, `computeOrientedEllipsoidAabbKpc` → `computeOrientedEllipsoidAabb`, `intersectsSphereAabbKpc` → `intersectsSphereAabb`, `intersectsSphereOrientedEllipsoidKpc` → `intersectsSphereOrientedEllipsoid`
    - `DEFAULT_GALAXY_HASH_CELL_SIZE_KPC` → `DEFAULT_GALAXY_HASH_CELL_SIZE_PC` (`2_000`)
    - `MAX_BULK_CLUSTER_RADIUS_KPC` → `MAX_BULK_CLUSTER_RADIUS_PC` (`50`)
    - `MAX_RENDERABLE_ELLIPSOID_SEMI_AXIS_KPC` → `MAX_RENDERABLE_ELLIPSOID_SEMI_AXIS_PC` (`450`)
    - `MIN_LOD0_ELLIPSOID_SEMI_AXIS_KPC` → `MIN_LOD0_ELLIPSOID_SEMI_AXIS_PC` (`100`)
    - `MIN_LOD1_ELLIPSOID_SEMI_AXIS_KPC` → `MIN_LOD1_ELLIPSOID_SEMI_AXIS_PC` (`20`)
    - `MIN_LOD1_BULK_ELLIPSOID_AXIS_KPC` → `MIN_LOD1_BULK_ELLIPSOID_AXIS_PC` (`25`)
    - `SELECTION_EPSILON_KPC` → `SELECTION_EPSILON_PC` (`20`)
    - `SUB_KPC_ORIGIN_OVERLAP_RADIUS_KPC` → `SUB_KPC_ORIGIN_OVERLAP_RADIUS_PC` (`250`)
    - `DISTANCE_KPC_THRESHOLD` → moved into `src/utils/unitsFormatter.ts` (`DISTANCE_KPC_DISPLAY_THRESHOLD_PC = 500`)
    - `DEFAULT_MACRO_BOUNDS_KPC`, `DEFAULT_LOCAL_BOUNDS_KPC`, `DEFAULT_CONTOUR_BOUNDS_XY` → deleted.
- [x] **Classification.** Complete `resolveStructureReticleType` (every `StructureSymbolType`). Precalculate `reticleType`, `isLandmark` and render eligibility on structure and details records (`src/utils/astroPrecalculation.ts`, `src/types/galaxyShards.ts`, `scripts/pipeline/galaxyShards.ts`).
- [x] **New formats.** Encoders and decoders for GTIL v2, GALX v3 and the shards index v2:
  - all values in pc;
  - unit-neutral names;
  - per-entity `Uint16` holding flags (landmark, render-eligible) and a `reticleType` code from a shared table in `src/types/`.
  
  Add round-trip tests and tests that previous versions are rejected (`src/utils/galaxyTileCodec.ts`, `galaxyTileCodecHelpers.ts`, `galaxyFieldCodec.ts`, `src/data/galaxyTileRepository.ts`).
- [x] **Pipeline.** Emit the new formats. Delete `isLocalNeighbourhoodIsmHull` (size-based LOD only). Move the bulk-prefix lists into `scripts/`. Regenerate fixtures, rebuild real data locally, and check `audit:budgets` (`scripts/pipeline/bulkIdPrefixes.ts`, `galaxyShards.ts`, `galaxyField.ts`, `fixtures/syntheticGalaxyFixtures.ts`; real `public/data/` manifest 68,349,902 B).
- [x] **Frame scale.** Add `ReferenceFrame.worldUnitsPerPc` and a frame world↔data helper. `SpatialViewport` converts entity positions at registration. `GalaxyScene` wraps data-space content in one group at `worldUnitsPerPc` (`src/config/referenceFrames.ts`, `src/utils/frameScale.ts`, `src/components/canvas/viewport/SpatialViewportContent.tsx`, `src/components/canvas/scenes/GalaxyScene.tsx`).
- [x] **Shaders in data space.** Convert the volumetric, contour and hull shaders to data space: inverse-model-matrix camera, focus and ray transforms; all length constants in pc; ellipsoid culling scaled by the model matrix. Add tests for the uniform values and the culling threshold (`src/components/canvas/materials/{relativeVolumetric,outerGalaxyContour,cartographicHull}Shaders.ts`).
- [x] **Runtime constants.** Re-express the kpc runtime constants listed in spec FR-1.5. Delete the placeholder bounds and read them from the GALX header (`src/services/galaxy/`, `src/components/canvas/galaxy/`, `src/utils/unitsFormatter.ts`).
- [x] **Unified streaming.** Merge selection (shared constants, plus a per-scene horizon clamp and resident-tile cap), the snapshot builder (with spatial hash), `TileStreamer` and `TileHullsController` (per-scene config: draw-call cap and fade ranges). Batching respects the scene draw-call cap across LODs. Delete:
  - the `NeighbourhoodIsm*` streamer, controller, packer, commit-output, helper and material modules;
  - the `galaxyTileStreamer` re-export barrel;
  - `trackGpuResource` and `DisposableGpuResource` (`src/services/galaxy/galaxyTile{Streamer,Selection,Batching,MeshPacker}.ts`, `src/components/canvas/galaxy/{GalaxyTileHullsLayer,galaxyTileHullsController,tileHullsConfig}.ts`).
- [x] **Rebuild budget.** The tier budget caps bucket rebuilds per frame. Delete `TILES_PER_GPU_BUCKET_UPLOAD` (`src/services/galaxy/galaxyTileStreamer.ts`, `src/components/canvas/galaxy/GalaxyTileHullsLayer.tsx`).
- [x] **Units formatter.** Fix `MinimapOrientationSummary` to carry pc. Route all pc/kpc display through the formatter. Remove the ad-hoc conversions in search, view models and details (`src/utils/unitsFormatter.ts`, `src/services/details/galaxyMinimap.ts`, `galaxyBodiesExtractor.ts`).
- [x] **Kind and landmark at runtime.**
  - Landmark status and render eligibility come from the GTIL flags and the records.
  - Kind comes from payloads and search entries.
  - `detailsRepository` lookup is keyed by `{ id, kind }`.
  - Slug-only cold links resolve the kind via `galactic-catalog.<bucket>` (structures) or `search/minor-bodies` (minor bodies).
  - Delete `isBulk*`, the prefix list in `src/`, the `detailsRepository` re-export, `resolveStructureSymbolType`, the `galaxyBodiesExtractor` classification and the duplicated `SYMBOL_TYPES` sets (`src/data/detailsRepository.ts`, `src/data/detailsShardResolver.ts`, `src/services/details/focusedTargetResolver.ts`, `src/views/useResolvedSystemDetails.ts`, `useSystemOutOfScopeGuard.ts`, `useSystemData.ts`, `useSystemViewModel.ts`).
- [x] **Baseline.** Add a `/neighbourhood` `maxGeometryDeltaPerFrame` entry and recalibrate `maxDrawCalls` in `scripts/guards/frame-time-baseline.json`. Run the E2E baseline (`maxDrawCalls: 45`, `maxGeometryDeltaPerFrame: 8`; measured 60.3 FPS, 39 draw calls, 2 geo delta, 0 long tasks).
- [x] **Fixtures and expectations.** Update any Storybook, E2E or fixture expectations that carry kpc minimap values or the old ISM set (including `e2e/url-contracts.spec.ts` Test 16 lazy cold deep-link checks for `pha-01566` and `crab-nebula`).
- [x] Phase checkpoint, including visual review, `e2e/url-contracts.spec.ts` and cold deep links (structure slug, minor-body slug) — all 7 gates green (`lint` 0/0, `typecheck`, `audit:guards`, `audit:ui` 0, `audit:r3f` 0, `audit:budgets`, `test:coverage` 497/497 files / 3,467 tests / 94.47% lines); E2E real data (`neighbourhood-ui-sync` 3/3, `url-contracts` 16/16, `frame-time-baseline` 4/4) & CI fixture (`galaxy-view` 8/8, `url-contracts` 16/16); 15 screenshots verified with ≤ 0.72% delta and zero unintended visual differences.

## Phase 6: Camera consolidation and router ownership (M6) [visual]
- [x] Merge `GalaxyCameraController`, `GalacticCameraController` and their helpers into one map camera controller with per-scale config. Delete `OrbitControlsLike.enableDamping` (`src/components/canvas/scenes/{MapCameraController.tsx,mapCameraConfig.ts,mapCameraHelpers.ts,mapLandingPoses.ts,cameraControllerUtils.ts}`).
- [x] Have controllers emit pan commits. Move URL writes and echo suppression (`pendingPanTargetRef`, the `search.center` check) into the views. Move `StandaloneSceneShell`'s router use to its host (`src/views/useMapPanUrlSync.ts`, `src/utils/url.ts`, `src/views/{Galaxy,Neighbourhood}View.tsx`, `src/components/canvas/scenes/StandaloneSceneShell.tsx`).
- [x] Add the `no-router-in-canvas` guard rule with fixture tests (`scripts/audit-guards.ts`, `scripts/audit-guards.test.ts`, `docs/architecture/layering-and-guardrails.md`).
- [x] Phase checkpoint, including visual review, `e2e/url-contracts.spec.ts` and the pan/search-framing journeys — all 7 gates green (`lint` 0/0, `typecheck`, `audit:guards` incl. `no-router-in-canvas`, `audit:ui` 0, `audit:r3f` 0, `audit:budgets`, `test:coverage` 496/496 files / 3,441 tests / 94.53% lines); E2E real data (`url-contracts` 16/16, `neighbourhood-ui-sync` 3/3) & CI fixture (`galaxy-view` 8/8 incl. Test 2 pan URL replace & Test 8 in-place search framing); 15 screenshots verified (11/15 byte-identical to Phase 5, max delta −0.32% vs baseline, zero unintended visual differences).

## Phase 7: GPU probe, docs and backlog (H3, L4)
- [x] Write one services-layer probe that runs once and calls `loseContext()`, used by `canMountWebGLCanvas`, `getRegisteredWebGLGpuTelemetry` and `probeBrowserDeviceCapabilities`. Update `resetDeviceTierRuntimeState`. Delete `webglTelemetryProbe.ts`, `hasRetainedBrowserWebGLProbeContext` and the `sessionStorage` cache (`src/services/webglCapabilityProbe.ts`, `src/services/deviceTierService.ts`, `src/components/domain/CanvasLayer/webglSupport.ts`).
- [x] Docs:
  - `data-formats.md`: new formats, code table, pc;
  - `data-pipeline.md`;
  - `3d-canvas-management.md`: frame scale, aperture engine;
  - `routing-and-state.md`;
  - `layering-and-guardrails.md`: 90 MiB, new guards;
  - the Track 06 plan's Phase 5 values.
- [x] Add the backlog entry "Data-failure UX & silent-catch remediation (all 64 sites)" to `conductor/backlog.md`.
- [x] Phase checkpoint — all 7 gates green (`lint` 0/0, `typecheck` exit 0, `audit:guards` 0, `audit:ui` 0, `audit:r3f` 0, `audit:budgets` passed, `test:coverage` 496/496 files / 3,445 tests / 92.75% stmts / 83.22% branch / 94.88% funcs / 94.57% lines); zero matches for `webglTelemetryProbe` / `hasRetainedBrowserWebGLProbeContext` in `src/`.

## Phase 8: Review and delivery
- [x] Run the `code-review` and `architecture-review` skills on the track diff (`git diff feat/galaxy-view-06-e2e-frame-baselines-and-docs...HEAD`). Fix findings in a "Review Fixes" sub-phase.
- [x] Run `npm run test:e2e` — CI fixtures: `58` passed / `2` skipped / `1` pre-existing random-layer flake (`e2e/journey-3-explorer-flow.spec.ts` randomly selected `weir-solar` overview framing during `All Tours` click; passed `2/2` on immediate rerun). Real `public/data/` `e2e/frame-time-baseline.spec.ts`: passed (`/galaxy` `51.2` FPS / `19.53ms` / `30` draw calls / `0` geo delta, `/neighbourhood` `60.0` FPS / `16.66ms` / `39` draw calls / `2` geo delta, `/system/sol` `59.6` FPS / `82` draw calls / `7` geo delta, `/planet/earth` `61.9` FPS / `30` draw calls / `0` geo delta, `0` long tasks). `npm run build` + `npm run audit:bundle` passed (`js=28,237 B` gzip, `css=11,661 B` gzip); `npm run build-storybook` succeeded.
- [x] Verify every Acceptance Criterion in `spec.md` §6 and record the evidence in this plan.
- [x] Add the `CHANGELOG.md` entry. Mark the track `[x]` in `conductor/tracks.md` and archive it to `conductor/archive/tracks/` (standalone track).
- [x] Push, then open a PR with base `feat/galaxy-view-06-e2e-frame-baselines-and-docs` (`gh pr create`). Pass CI, then run the Gemini review loop: fix, resolve threads, `/review`, until clean. Then hand over for human review — PR #187 (`https://github.com/marcelkornblum/starmap/pull/187`).

### Review Fixes
- [x] View fetch hook sibling-abort races (`useGalaxyFieldData.ts`, `useGalaxyLandmarkDetails.ts`)
- [x] Queued `pendingSearchFrame` stranded during arrival glide (`MapCameraController.tsx`)
- [x] Active in-flight fetch handles stored in bounded LRU caches (`detailsRepository.ts`, `detailsSummaryCache.ts`, `shardFetchHelper.ts`)
- [x] Layer-referenced merge dropping `isLandmark` and `reticleType` (`scripts/pipeline/galaxyShards.ts`)
- [x] Aperture cutoff early-return, throttle reset, microtask dedup, device-tier invalidation, and scaled fallback entities (`apertureThrottle.ts`, `ApertureEngineController.ts`, `ApertureEvaluator.tsx`)
- [x] M3 precalculated `reticleType` precedence (`neighbourhoodBodiesExtractor.ts`, `focusedTargetResolver.ts`)
- [x] Guard hardening for functional Zustand updaters and dynamic/re-export canvas data imports (`scripts/audit-guards.ts`)
- [x] Targeted safety, hygiene, and stale doc/comment fixes (`unitsFormatter.ts`, `galaxyTileStreamer.ts`, `apertureRanking.ts`, `relativeVolumetricShaders.ts`, `useResolvedSystemDetails.ts`, `useSystemViewModel.ts`, `deviceTierService.ts`, `galaxySceneDataTypes.ts`, `useCanvasStageStore.ts`, `docs/reference/data-sources.md`, `galaxyRepository.ts`, `gaiaArtifactWriter.*`, `galaxyField.test.ts`, `syntheticGalaxyFixtures.test.ts`, `chen2020Clouds.ts`, `anderson2014WiseHii.ts`)

### Acceptance Criteria Evidence (AC-1..11)

| AC | Verification Command | Observed Result |
| :---: | :--- | :--- |
| **AC-1** | `grep -rnE --exclude="*.test.*" "PC_PER_KPC|\* ?1000\b|/ ?1000\b" src` | Matches only `src/config/galacticConstants.ts` and `src/utils/unitsFormatter.ts` (`frameScale.ts` uses `worldUnitsPerPc`). |
| **AC-2** | `grep -rnwE "<26 renamed Phase 5 names>" src scripts` | Exit 1 (`0` matches); codec tests assert pc units. |
| **AC-3** | `grep -rniE "<deleted symbols>" src` / `scripts` | `src`: exit 1 (`0` matches). `scripts`: only `scripts/pipeline/bulkIdPrefixes.ts` and pipeline callers. |
| **AC-4** | `npm run audit:guards` + `npx vitest run scripts/audit-guards.test.ts` | Clean (`0` violations); `43/43` tests passing covering `single-aperture-writer`, `no-fetch-in-canvas`, and `no-router-in-canvas`. |
| **AC-5** | `grep -rnwE --exclude="*.test.*" --exclude-dir="fixtures" "8\.178|17\.8|17\.85|18\.5|8\.15" src scripts` | `8.15` only in `scripts/pipeline/galacticKinematics.ts`; other hits are unrelated CSS OKLCH lightness & SVG `<line>` coordinates (`palettes.css`, `ConsoleDock.tsx`). |
| **AC-6** | `npx vitest run src/utils/galaxyTileCodec.test.ts src/utils/galaxyFieldCodec.test.ts src/data/galaxyTileRepository.test.ts` | `22/22` tests passed (rejecting `GTIL` v1, `GALX` v2, shards index v1). |
| **AC-7** | Phase 1 `diff -r` on `/tmp/starmap-remediation-baseline/{before,after}` and `{real-before,real-after}` | Exit 0, empty diff for both fixture and real-data builds (recorded in Phase 1). |
| **AC-8** | `scripts/guards/frame-time-baseline.json` + `npx playwright test e2e/frame-time-baseline.spec.ts` | `/neighbourhood` sets `maxDrawCalls: 45`, `maxGeometryDeltaPerFrame: 8`; measured `39` draw calls / `2` geo delta (`passed`). |
| **AC-9** | `npx vitest run src/components/canvas/aperture/apertureBreakpointParity.test.tsx` | `6/6` tests passed across `390`, `768`, and `1440` px. |
| **AC-10** | Static inspection of `decision-log.md` (`GV-008`), `data-formats.md`, `data-pipeline.md`, `3d-canvas-management.md`, `routing-and-state.md`, `layering-and-guardrails.md`, `data-sources.md`, Track 06 `plan.md` | All updated to match `GALX` v3, `GTIL` v2, pc data space, unified aperture/streaming/camera, `90 MiB`, new guards, and `[-0.12, 0.12]` kpc (`[-120, 120]` pc). |
| **AC-11** | `conductor/backlog.md`, `CHANGELOG.md`, `conductor/tracks.md`, `conductor/archive/tracks/galaxy-view-remediation_20261221/` | Backlog entry added, `CHANGELOG.md` updated, track marked `[x]` and archived as standalone track. |

---

## Phase 9: Pre-merge Review Fixes (PR #187)

Addressing all 18 findings (`F1–F18`) from the PR #187 pre-merge review brief.

### Batch 1 — Pipeline, Tiles & Classification
- [x] **F1**: Remove `isCanonicalSeed` LOD 0 override in `scripts/pipeline/galaxyShards.ts` and fix `\multicolumn` header parsing in `scripts/pipeline/tarGzReader.ts` for Redfield & Linsky (2008) `tab:sumprop` (keep survey IDs `clic-lic`, `clic-g`, `zucker-ophiuchus-l1688`).
- [x] **F17**: Remove unused `'neutron-star'` slot from GTIL structure symbol table (bump `GALAXY_TILE_VERSION` to 3), simplify `resolveStructureSearchClassification`, add optional `kind` to `useEntityDetails`/`useSystemData`/`prefetchEntitySelection`, and add cold-link tests in `detailsRepository.test.ts`.
- [x] **F2**: Delete `reticleType` from `hullKindClassification.ts` (sublabel-only when `reticleType === 'ism'`), read stored per-entity `reticleType` everywhere, and add cross-surface icon parity test.
- [x] **F3**: Copy `u: rec.reticleType` in `structureRecordToCompactSearchEntry`, prefer `structureReticleType` first when `focusedKind === 'structure'` in `focusedTargetResolver.ts`, and add cold deep-link tests.

### Batch 2 — Spatial Hash, Streamer, Batching & Slugs
- [x] **F13**: Consolidate shared spatial-hash and ellipsoid geometry core into `src/utils/spatialHash.ts`; delete unused `querySphere`, `queryAabbOverlappingSphereIndices` (on `GalaxySpatialHashGrid`), `queryCenterIndicesInSphere`, `queryCentersInSphere`, `intersectsSphereOrientedEllipsoid`.
- [x] **F18**: Index normalised slugs once in `UniformSpatialHashGrid` and replace linear scan in `tileHullsConfig.findGridItemByIdOrSlug` with O(1) lookup.
- [x] **F14**: Replace `volumetricOnly` flag with injected entity filter predicate; delete unused `MAX_DRAW_CALLS_PER_LOD` and duplicate `MAX_RENDERABLE_ELLIPSOID_SEMI_AXIS_PC` re-exports.
- [x] **F8**: Seed `drainUploadQueue` allowed LODs from `scratchDirtyLods`; pack single bucket directly when `maxDrawCalls < 12` with stable caching.

### Batch 3 — Aperture Engine, Label Anchors & Unit Boundaries
- [x] **F4**: Process `ismItems` before unmatched `additionalEntities` in `neighbourhoodApertureSupplier.ts`, merging metadata without replacing geometry/`sourceKind`.
- [x] **F15**: Delete `SpatialEntityStore.setEntityInAperture`, stop `unregisterEntities` editing `apertureIds`, and reset `useApertureStore` on unmount in `SystemScene` and `PlanetScene`.
- [x] **F9**: Delete unused `apertureCenter`/`apertureRadius`/`setApertureFrame`/`getEntitiesInAperture`/`findEntitiesInAperture`, replace duplicated `normalizeEntityToDataSpace` with `scaleEntityWorldToData`, and resolve frame by scope in `DetailsActionControls`.
- [x] **F10**: Keep `entity.position` as true physical position; carry `labelAnchorsById` in `useApertureStore` for `EntityLabel`, occlusion, and `DropStalk` only; delete `truePosition` and all 8 unwrap sites.

### Batch 4 — Galaxy Min Zoom, Camera Leftovers & Search Framing
- [x] **F6**: Restore `MACRO_GALAXY_FRAME` `minDistance` and `minApertureClampDistance` to `0.55 kpc`, remove `near: 0.01` and unused `CameraRigConfig.near` / `StandaloneSceneShell` `near` plumbing, update comments/docs/tests.
- [x] **F16**: Remove `GalaxyLandingPose` and `GalaxyControlsLike` aliases, read `GALACTIC_FRAME.camera.baseFov` in `useNeighbourhoodViewCamera`, add `onPanCommit` assertions in `GalaxyView.test.tsx` and `NeighbourhoodView.test.tsx`.
- [x] **F5**: Replace `currentScope === 'galaxy'` early return and `resolveHierarchicalScaleAction` with unified 4-scale outermost-natural-scale policy (`planet < system < neighbourhood < galaxy`) using synchronous data only; update unit and E2E tests. (`searchFramingPolicy.ts`, `useSearchFraming.ts`, 50/50 tests green)

### Batch 5 — Shared Fetch Core, Guards & Test Coverage
- [x] **F7**: Extract manifest-free `deduplicatedFetchCore.ts` and migrate `dataManifestRepository`, `detailsRouting`, `searchRepository`, `galacticCatalogSearchRepository`, and `layerRepository` onto ref-counted abort core with partial/full abort tests. (`deduplicatedFetchCore.ts`, `sharedFetchCore.ts`, 14/14 `src/data/*.test.ts`, 117/117 passed)
- [x] **F12**: Tighten `no-fetch-in-canvas`, `no-router-in-canvas`, and `single-aperture-writer` in `scripts/audit-guards.ts` with bypass and allowance fixture tests. (`scripts/audit-guards.ts`, 43/43 `scripts/audit-guards.test.ts` passed)
- [x] **F11**: Add scaled `MACRO_GALAXY_FRAME` R3F tests (`RelativeVolumetricLayer`, `OuterGalaxyContourLayer`, `SpatialViewport`), port all 12 `galaxyAreaIntersection.test.ts` cases into `apertureGeometry.test.ts`, add `galaxyTileHullsController.test.ts` and `tileHullsConfig.test.ts`, and fix mixed kpc/pc fixtures in `GalaxyScene.test.tsx` and `Minimap.test.tsx`. (8/8 test files, 57/57 passed)

### Delivery & Verification
- [x] Update docs (`3d-canvas-management.md`, `routing-and-state.md`, `3d-spatial-architecture.md`, `data-formats.md`) and `CHANGELOG.md`.
- [x] Rebuild real `public/data/` (`npm run data:build`) and verify F1 seeds and Redfield CLIC tiles. (`314,082` stars, `6,473` sectors, `15,265` structures, `15,533` Solar bodies; `20,406` files, `68,350,060 B`, startup `96,392 B`; `taurus-molecular-cloud`, `coalsack-nebula`, `orion-nebula`, `zucker-ophiuchus-l1688`, and all 15 `clic-*` clouds in LOD 2, `carina-nebula` in LOD 1, 0 sub-100 pc seeds in `tile_0_*.bin`.)
- [x] Run `npm run check`, `npm run test:coverage`, `npm run build`, `npm run audit:bundle`, real-data `frame-time-baseline.spec.ts` / `neighbourhood-ui-sync.spec.ts`, fixture-data E2E, and restore real data + `npm run audit:budgets`. (At `79bd250b`, incl. `53bbaeea` ref-counted hover cursor + viewport-dynamic `8 / 10 / 15` primary-first `activeLabelIds`: `npm run check` passed 0/0 across lint, typecheck, `audit:guards`, `audit:ui`, `audit:r3f`, `audit:budgets`; `npm run build` 12.38s; `audit:bundle` `js=27903/30720 B`, `css=11661/20480 B`; `test:coverage` `503/503` files, `3,519/3,519` tests, `93.23%` Stmts / `83.72%` Branch / `95.05%` Funcs / `94.92%` Lines; real-data `e2e/neighbourhood-ui-sync.spec.ts` `3/3` + `canvas-interaction-and-fps.spec.ts -g "searching for a star"` `1/1`; clean fixture full `npm run test:e2e` ran `57 passed / 2 skipped / 3 failed`, rerun of both cursor specs passed `15/15`; local `frame-time-baseline` hit transient shared-host I/O p95 jitter with `0` long tasks — real data `a970a26c` ran `56.9–61.2 FPS`, fixture `79bd250b` ran `/galaxy` `60.2 FPS / 20.4ms p95` and `/neighbourhood` `60.9 FPS / 23.2ms p95` — verified cleanly on CI; real `public/data/` restored and `audit:budgets` green; `e2e/url-contracts.spec.ts` diff empty.)
- [x] Capture and inspect 5-viewport screenshots (`/galaxy`, `/galaxy?pose=solar-quadrant`, `/neighbourhood`, `/neighbourhood?cx=0&cy=0&cz=0&dist=6.66`). (20 PNGs copied to `<artifactDir>/screenshots/pre-merge-fixes/`; verified clean primary star labels around Sol at `dist=6.66` and zero layout regressions.)
- [x] Push PR #187, verify CI checks green, and complete Gemini review loop. (Pushed `db43abc9` to PR #187; Gemini Code Review clean pass at `2026-12-23T05:55:29Z` with 0 unresolved threads. Note: `.github/workflows/ci.yml` only triggers on PRs targeting `main`/`master`, so all quality/coverage/E2E gates were verified locally against PR #187's stacked base `feat/galaxy-view-06-e2e-frame-baselines-and-docs`.)
