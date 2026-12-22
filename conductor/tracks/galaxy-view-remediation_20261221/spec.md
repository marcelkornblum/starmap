# Spec: Galaxy View Architecture Remediation

**Track:** `galaxy-view-remediation_20261221` · **Type:** refactor · **Initiative:** `null` (standalone) · **Depends on:** `galaxy-view_06_e2e-frame-baselines-and-docs_20261218`
**Branch:** `refactor/galaxy-view-remediation`, created from `feat/galaxy-view-06-e2e-frame-baselines-and-docs`. The PR uses #186's branch as its base, because the `galaxy-view` stack merges as a single unit (this overrides the usual base of `main`, and was ratified with the user).
**Source:** [`architecture-review.md`](./architecture-review.md) has the findings and the ratified decisions table. Decision IDs below (C1, H1–H3, M1–M9, L1–L5) refer to it. A further independent review of an earlier draft of this spec has been folded in.

---

## 1. Overview

This track fixes the structural problems found in the `galaxy-view` stack (#174–#186):
- there is no owner for the kpc↔pc unit boundary;
- tile streaming, aperture and camera pipelines have been copied per scale;
- pipeline naming conventions and classification policy have leaked into runtime;
- canvas code fetches data and writes to the router;
- constants are duplicated;
- a production GPU probe keeps a WebGL context alive.

User-facing behaviour is preserved except for the deliberate changes listed in §5 (Accepted user-visible changes).

---

## 2. Scope

| ID | Area | Summary |
| :--- | :--- | :--- |
| C1 | Unit model | All data contracts use pc. Each `ReferenceFrame` declares `worldUnitsPerPc`: 1 for neighbourhood, system and planet; 0.001 for galaxy. Every data→world placement goes through it. Galaxy shaders raymarch in data space (pc). The camera, clamps, URL poses and screen-space pitches stay in world units (kpc on `/galaxy`). Display formatting goes through one units formatter. |
| H1, M9 | Tile streaming | One streamer, one selection function and one snapshot builder for both scenes, each configured by the scene. The pipeline's LOD 2 ISM override is deleted. |
| H2 | Aperture | One aperture engine for every frame (galaxy, neighbourhood, system, planet). It uses volume overlap and is the only writer of `apertureIds`. Body panels read its snapshot. GV-008's wording is amended. |
| H3 | GPU probe | One probe that runs once and releases its context. The `sessionStorage` cache is removed. |
| M1 | Entity attributes | Precalculated landmark flag, render eligibility and kind. Dossier lookup by `{ id, kind }`. No ID-prefix inference at runtime (structures and minor bodies). |
| M2 | Fetch ownership | The three canvas files that fetch data move it into view-model hooks. A new guard, `no-fetch-in-canvas`, enforces this. |
| M3 | Classification | The pipeline's `reticleType` is the only source, with a complete mapping. Runtime copies are deleted. |
| M4 | GPU budget | The tier budget caps merged-bucket rebuilds per frame, and the ×64 multiplier is removed. The baseline is extended to `/neighbourhood`. |
| M5, L5 | Constants | One shared `galacticConstants` module, values injected into GLSL, GALX bounds read from the header. |
| M6 | Camera | One map camera controller for galaxy and neighbourhood. A new guard, `no-router-in-canvas`, keeps routing out of canvas code. |
| M7 | Pipeline modules | Split into `pipeline/geometry/`, `pipeline/surveys/` and `pipeline/fixtures/`. No change in behaviour. |
| M8 | Fetch core | One fetch core with deduplication and reference-counted abort, shared by both binary repositories and the JSON `shardFetchHelper`. |
| L1, L2, L4 | Cleanup | Remove the re-export barrel and the dead APIs, and correct the docs that have drifted. |

---

## 3. Out of Scope

- **Failure UX and error handling** for all 64 silent catches. FR-10 creates a backlog entry for this.
- **Signalling degraded GPU rendering to users** (L3, won't fix).
- **`SystemCameraController`** consolidation.
- **Incremental or pre-allocated hull buckets** (only if the M4 baseline shows rebuild spikes).
- **Changes to the 300-line `max-lines` rule.**
- **New user-facing features.**

---

## 4. Functional Requirements

### FR-1 Unit model (C1)
1. **Data contracts in pc.** GTIL mesh positions, ellipsoid centres and semi-axes, entity metadata, tile bounds, the shards index manifest (`GalaxyShardsIndexManifest`, currently `boundsKpc`) and GALX bounds are all pc.
   - GTIL, GALX and the shards index each bump their version, and decoders reject the previous versions. There is no compatibility path.
2. **Unit-neutral names.** Renamed fields carry no unit suffix that differs from the stored unit; they are documented as pc in `docs/reference/data-formats.md`. The exact rename list is recorded in the plan (Phase 5) and checked by AC-2.
3. **Frame scale.** `ReferenceFrame` gains `worldUnitsPerPc` (galaxy `0.001`; all other frames `1`).
   - `SpatialViewport` converts entity positions from data (pc) to world space when entities register, using the frame value. This covers reticles, picking, labels, focus transitions and search framing targets.
   - Galaxy hull and volumetric/contour content renders inside one data-space group whose scale is `worldUnitsPerPc`.
   - CPU spatial queries (tile selection, aperture ranking, spatial hash) run in data space. The camera focus and aperture radius are converted world→data through a single frame helper.
4. **Data-space shaders.**
   - `relativeVolumetricShaders`, `outerGalaxyContourShaders` and `cartographicHullShaders` raymarch or evaluate in data space. Camera position, focus target and ray direction are transformed with the inverse model matrix.
   - Every length constant (for example `200.0`, `halfSpan mix(2.4, 28.0)`, `computeZoomT` 0.55/50.0, `smoothstep(10, 16, camDist)`, aperture margins, optical-depth-per-length factors) is re-expressed in pc. Physical lengths come from `galacticConstants`.
   - Constants that are not lengths (gains, alphas, CSS-pixel pitches, step counts) are unchanged.
   - Instanced-ellipsoid size culling (`cartographicHullShaders.ts` ~L84–96) accounts for the model-matrix scale.
5. **Runtime constants calibrated in kpc** are re-expressed in pc or renamed. At minimum:
   - `GALAXY_TILE_MIN_SEMI_AXIS_KPC`
   - `MIN_LOD0/1_ELLIPSOID_*`
   - `MAX_RENDERABLE_ELLIPSOID_SEMI_AXIS_KPC`
   - `SELECTION_EPSILON_KPC`
   - the LOD band constants in `galaxyTileSelection`
   - `SUB_KPC_ORIGIN_OVERLAP_RADIUS_KPC`
   - `MAX_BULK_CLUSTER_RADIUS_KPC`
   - `DISTANCE_KPC_THRESHOLD`
   - The placeholder defaults `DEFAULT_MACRO/LOCAL_BOUNDS_KPC` and `DEFAULT_CONTOUR_BOUNDS_XY` are deleted, because bounds come from the GALX header.
6. **Display formatting.** pc/kpc display (details panel, bodies panel, minimap and HUD labels) goes through one `formatDistance`/units formatter in `src/utils/`.
7. **Minimap.** `MinimapOrientationSummary` and every other `*Pc`-named field carry pc.
8. **Unchanged:** `/galaxy` URL poses, camera clamps (`0.55–95 kpc` world) and shader CSS-pixel pitches.

### FR-2 Tile streaming (H1, M9, M4)
1. One `TileStreamer`, one selection function and one snapshot builder (including the spatial hash build) serve `/galaxy` and `/neighbourhood`, in data space.
2. Per-scene config:
   - draw-call cap;
   - fade ranges;
   - an optional horizon clamp on the selection radius (neighbourhood: `NEIGHBOURHOOD_HORIZON_CEILING_PC`);
   - a resident-tile cap.
   
   Selection algorithm and constants are shared. Batching respects the scene's draw-call cap across all LODs. The `/neighbourhood` `maxDrawCalls` baseline is recalibrated.
3. Deleted:
   - `NeighbourhoodIsmStreamer`
   - `NeighbourhoodIsmController`
   - `neighbourhoodIsmPacker`
   - `neighbourhoodIsmCommitOutputs`
   - `neighbourhoodIsmControllerHelpers`
   - `neighbourhoodIsmMaterials` (folded into the shared controller config)
   
   `NeighbourhoodIsmHullsLayer` becomes a thin config wrapper around the shared hulls layer, or is deleted.
4. `isLocalNeighbourhoodIsmHull` is deleted. LOD assignment is purely size-based (GV-005), and `/neighbourhood` loads near-focus tiles at every LOD.
5. The device-tier budget caps LOD-bucket rebuilds per frame, and every ready tile joins the next rebuild. `TILES_PER_GPU_BUCKET_UPLOAD` is deleted.

### FR-3 Aperture (H2)
1. **One engine.** A single engine (pure ranking plus one controller) serves every frame: galaxy, neighbourhood, system and planet. Each scene supplies candidates:
   - stars and system/planet bodies as points;
   - hulls and landmarks as volumes.
   
   The engine applies the all-or-nothing cutoff with a required `widthPx`, pins focused, selected and hovered entities, throttles, handles anchor drift and commits in a microtask. It owns `setApertureFrame`.
2. **In-aperture test:** the candidate's closest point lies within the aperture sphere, which for points means the centre is inside it. Label anchors stay clamped.
3. **Only writer.** The engine is the only production writer of `apertureIds`, including the initial seed (today `SpatialViewport` seeds it through `createSpatialEntityStore`). Removed:
   - the gate logic in `ApertureEvaluator`, `CelestialEntity`, `SpatialViewport`, `SpatialViewportContent` and `useNeighbourhoodStoreSync`;
   - `galaxyApertureSyncController` and the ISM aperture tick.
4. **One snapshot store.** `useGalaxyApertureStore` and `useNeighbourhoodIsmStore` are replaced by one aperture snapshot store. `neighbourhoodBodiesExtractor` and `galaxyBodiesExtractor` read the engine's committed snapshot and do not recompute the aperture or cutoff.
5. Shared canvas primitives contain no `frame.id` checks and no imports of scene-specific stores.
6. `getApertureActiveCutoff(widthPx)` requires its argument.
7. A new `audit:guards` rule, `single-aperture-writer`, flags any production `setApertureIds(` call or `apertureIds:` store initialisation outside the engine.
8. The GV-008 wording is amended in `conductor/archive/initiatives/galaxy-view/decision-log.md` and in `docs/`.

### FR-4 GPU probe (H3)
1. One services-layer probe runs once, registers telemetry and calls `loseContext()`. Its callers are `canMountWebGLCanvas()`, `getRegisteredWebGLGpuTelemetry()` and `probeBrowserDeviceCapabilities()`.
2. Deleted: `webglTelemetryProbe.ts`, its module globals that keep the context alive, the `sessionStorage` key, and `hasRetainedBrowserWebGLProbeContext`. `resetDeviceTierRuntimeState` resets the new probe.

### FR-5 Entity attributes and classification (M1, M3)
1. **GTIL entity metadata** uses the reserved per-entity `Uint16` (`galaxyTileCodec.ts` ~L130), so the byte size is unchanged:
   - flag bits: landmark, render-eligible;
   - a `reticleType` code.
   
   One shared code table lives in `src/types/`, and both are documented in `data-formats.md`.
2. **Bulk ellipsoids.** Render eligibility for bulk ellipsoids, today `isBulkGalacticStructureId` in `galaxyTileBatching`, is precalculated by the pipeline as the render-eligible flag or by not emitting them.
3. **Landmark status for entities that aren't in GTIL** (Sol, the Galactic Centre, seed landmarks) is a precalculated `isLandmark` field on structure and details records.
4. **One mapping.** `resolveStructureReticleType` (pipeline) is the only mapping and covers every `StructureSymbolType`: `pulsar`, `black-hole`, `supernova-remnant`, `nebula`, `ism`, `barycentre` (landmarks) and `stellar-cluster`.
5. **Dossier lookup** takes `{ id, kind }`. Slug-only cold deep links resolve the kind lazily:
   - structures through `search/galactic-catalog.<bucket>`;
   - minor bodies (`pha-`, `distant-`, `comet-`) through `search/minor-bodies`.
6. **Removed from `src/`:**
   - `BULK_GALACTIC_STRUCTURE_PREFIXES`, `isBulkGalacticStructureId`, `isBulkMinorBodyId`;
   - the `detailsRepository` re-export;
   - `resolveStructureSymbolType`;
   - the `galaxyBodiesExtractor` classification logic;
   - the duplicated `SYMBOL_TYPES` sets.
   
   Prefix knowledge lives only in `scripts/`.

### FR-6 Fetch ownership and fetch core (M2, M8)
1. `RelativeVolumetricLayer`, `OuterGalaxyContourLayer` and `galaxyLandmarkResolver` receive data from view-model hooks and never call `fetch*`. Error behaviour is unchanged.
2. A new `audit:guards` rule, `no-fetch-in-canvas`, fails on any import of a `fetch*` symbol from `src/data/**` inside `src/components/canvas/**`. `getCached*` reads and static assets are allowed.
   - Documented limitation: the rule is import-based, so fetches canvas triggers indirectly through services (such as the tile streamer) are out of its reach.
3. One fetch core owns deduplication, manifest resolution and reference-counted abort. `galaxyRepository`, `galaxyTileRepository` and `shardFetchHelper` use it, each supplying only a parse or decode step.

### FR-7 Constants (M5, L5)
1. `galacticConstants` is rank 1 and imported by `scripts/` and `src/`. It holds:
   - Galactic Centre distance: 8.178 kpc, expressed in pc;
   - one disc radius plus named per-layer margins, replacing 17.8, 17.85 and 18.5;
   - unit factors and `DEG_TO_RAD`;
   - the galactic up vector, with `isGalacticUpVector` living next to it;
   - confidence codes and thresholds.
2. GLSL receives these as defines or uniforms. The `confidence >= 0.85` thresholds derive from the same constants as the TS float mapping.
3. `REID_2019_R0_KPC = 8.15` exists only in `galacticKinematics.ts`.
4. Runtime field bounds come from the decoded GALX header.

### FR-8 Camera (M6)
1. One map camera controller with per-scale config replaces `GalaxyCameraController`, `GalacticCameraController` and their helpers.
2. Controllers emit a pan-commit callback, and the view writes `center` to the URL. Echo suppression (`pendingPanTargetRef` and the `search.center` echo check, today in `galacticCameraHelpers.ts` ~L181–193) moves to the view.
3. A new `audit:guards` rule, `no-router-in-canvas`, forbids router hooks, adapters and `navigate` imports (`useOptionalRouter`, `useNavigate`, router adapters) in `src/components/canvas/**`. `StandaloneSceneShell`'s router use moves to its host.
4. `OrbitControlsLike.enableDamping` is deleted.

### FR-9 Pipeline modules (M7)
1. `galaxyMeshBuilder.ts`, `galaxyEmpiricalLoaders.ts` and `galaxyShards.ts` are split into `scripts/pipeline/geometry/`, `scripts/pipeline/surveys/` (one adapter per survey) and `scripts/pipeline/fixtures/`.
2. **Behaviour preservation**, proved three ways:
   - `npm run data:fixture -- --data-dir /tmp/starmap-remediation-baseline/{before,after}` produces identical output (`diff -r`);
   - a local real-data `npm run data:build` diff, using the existing `data/raw/` and output to `/tmp`;
   - the existing loader unit tests, because fixture mode passes empty survey paths.

### FR-10 Cleanup and docs (L1, L2, L4)
1. Removed:
   - the re-export barrel in `galaxyTileStreamer`;
   - `trackGpuResource` and `DisposableGpuResource`.
2. Docs:
   - `layering-and-guardrails.md` states the 90 MiB `maxTotalBytes` and documents the new guards;
   - the Track 06 plan's Phase 5 values match the code;
   - `data-formats.md`, `data-pipeline.md`, `3d-canvas-management.md` and `routing-and-state.md` describe the new contracts.
3. A `conductor/backlog.md` entry is added: "Data-failure UX & silent-catch remediation (all 64 sites)".

---

## 5. Non-Functional Requirements

- **URL contracts:** no change to any URL contract (`e2e/url-contracts.spec.ts` passes unmodified).
- **Frame time:** `/galaxy` frame-time and draw-call baselines do not regress. `/neighbourhood` gets a `maxGeometryDeltaPerFrame` entry in `frame-time-baseline.json` and a recalibrated `maxDrawCalls`.
- **Data budgets:** `audit:budgets` passes. `public/data/` is untracked and built locally (`data/raw/` is present); CI uses fixtures.
- **Checks:** zero lint, typecheck, guard, UI and R3F violations. The suppression ratchet does not increase, the coverage floor holds, and every production file stays within the 300-line limit. Module boundaries for merged files are planned up front.
- **Green commits:** every task commit is green. Breaking cutovers use expand→switch→contract inside one phase, and nothing old survives the phase checkpoint.
- **Accepted user-visible changes** (checked at the 5-viewport visual review):
  1. ISM structures in `/neighbourhood` now come from their natural LOD tiles.
  2. The disc-edge cut-off has moved by at most 0.7 kpc.
  3. The details panel shows the `pulsar` symbol instead of `neutron-star` for pulsars.
  4. Gas clouds and landmarks on the 3D map show `ism` and `barycentre` reticles instead of the `stellar-cluster` fallback.
  5. JSON shard fetches abort only when every subscriber has aborted.
  6. Aperture behaviour is consistent across panels and reticles at every breakpoint.
  7. Volumetric stipple dots inside the `/galaxy` aperture are boosted (~1.2× face-on visibility, max radius `2.50 px` with `3.00 px` stipple cell cutoff) at user request.
- **No compatibility code:** no shims, aliases or compatibility decoders.

---

## 6. Acceptance Criteria

1. `rg -n "PC_PER_KPC|\* ?1000\b|/ ?1000\b" src --glob '!**/*.test.*'` matches only `galacticConstants`, the units formatter and the frame scale helper.
2. Each GTIL, GALX and shards-index field in the plan's Phase 5 rename list no longer exists under its old name (`rg -w`), and codec tests assert pc values.
3. `rg -n -i "neighbourhoodIsm(Streamer|Controller|Packer|CommitOutputs|ControllerHelpers|Materials)|useNeighbourhoodIsmStore|useGalaxyApertureStore|galaxyApertureSyncController|isLocalNeighbourhoodIsmHull|TILES_PER_GPU_BUCKET_UPLOAD|webglTelemetryProbe|isBulk(GalacticStructure|MinorBody)Id|BULK_GALACTIC_STRUCTURE_PREFIXES|resolveStructureSymbolType|trackGpuResource" src` returns no matches. For `scripts`, only the prefix lists may match.
4. `audit:guards` includes `single-aperture-writer`, `no-fetch-in-canvas` and `no-router-in-canvas`, each with violation and allowance fixture tests, and passes.
5. `rg -n -w "8\.178|17\.8|17\.85|18\.5|8\.15" src scripts --glob '!**/*.test.*' --glob '!**/fixtures/**'` matches only `galacticConstants` and, for 8.15, `galacticKinematics.ts`.
6. The GTIL, GALX and shards-index decoders reject the previous version (tests).
7. The fixture `diff -r` across the M7 split is empty, and the local real-data build diff is empty.
8. `frame-time-baseline.json` contains `/neighbourhood` `maxGeometryDeltaPerFrame` and a recalibrated `maxDrawCalls`, and the E2E baseline passes.
9. Tests show that panel and reticle aperture sets are identical at the 390, 768 and 1440 px widths.
10. GV-008 is amended, and the docs listed in FR-10.2 are updated.
11. The backlog entry and the `CHANGELOG.md` entry exist, and the track is archived on completion.
