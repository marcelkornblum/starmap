# Galaxy View Stack: Architecture Review

**Scope:** #174 → #176 → #182 → #183 → #184 → #185 → #186 (`chore/galaxy-view-initiative` … `feat/galaxy-view-06-e2e-frame-baselines-and-docs`). The stack is about +54k / −4.7k lines. It sits on current `origin/main` and every PR is green and mergeable.
**Method:** I mapped the diff of each PR, then checked the final state at the tip of #186 against `layering-and-guardrails.md`, the styleguides, `AGENTS.md` and decision log `GV-001`–`GV-013`. I re-checked every finding below against the code at the tip. Line references point to the tip unless a PR is named.

---

## Decisions so far

Remediation is a new standalone Conductor track stacked on #186 and covers every finding, Low included.

| Finding | Decision |
| :--- | :--- |
| H4 | Accepted. The stack merges as one unit, and fixes go on top of #186. |
| C1 | **Option A, revised after the plan review.** All runtime data contracts (GTIL, GALX bounds, the shards index, search, details) use pc. Each `ReferenceFrame` declares `worldUnitsPerPc` (galaxy `0.001`, all others `1`), and every data→world placement goes through it: `SpatialViewport` entity registration and the galaxy data-space group. Galaxy shaders raymarch in data space (pc), with every length constant re-expressed in pc; this is a mechanical ×1000, not re-tuning. The camera, clamps, URL poses and CSS-pixel pitches stay in world units. pc/kpc display goes through one units formatter. The goal is no hand-written ×1000 anywhere, rather than literally one conversion line. |
| H1 | **Revised: one pipeline, configured per scene.** Both scenes use one streamer, one tile selection (one constant set) and one snapshot builder, in pc data space per C1. Each scene supplies only config: draw-call cap and fade ranges. The `NeighbourhoodIsm*` streamer, controller and packer copies are deleted, and so is the pipeline's `isLocalNeighbourhoodIsmHull` LOD 2 override (M9). The ISM set shown in the neighbourhood view gets a visual check at screenshot review. |
| H2 | **Revised: one aperture engine for every scale.** Scenes only supply candidates (stars as points; hulls and landmarks as volumes). One shared controller does ranking, the all-or-nothing cutoff (viewport width required), pinning, throttling and commit, and is the only writer of `apertureIds`. `ApertureEvaluator`'s star path, `galaxyApertureSyncController`, the ISM controller's aperture tick and the four hand-written "stars + ISM" gates all collapse into it. The primitives lose their `frame.id` checks and ISM-store imports. |
| H2 (in-aperture test) | **Volume overlap, the same rule at every scale.** A candidate counts when its closest point lies within the aperture sphere, which for points means the centre is inside it. Labels keep anchor clamping. GV-008's wording ("centre-in-sphere `dSq <= rSq`") is amended to match, in the archived decision log and in `docs/`. Rationale: structures that enclose the focus (for example the Local Bubble around Sol) are the most relevant context. The overlap code was built on purpose, and GV-008 only described the point case. Cost: one to three cutoff slots taken near large enclosing structures. |
| H3 | **One probe that runs once and releases its context.** A single services-layer probe registers GPU telemetry and calls `loseContext()`. Both `canMountWebGLCanvas()` and the lazy `getRegisteredWebGLGpuTelemetry()` fallback call it. `webglTelemetryProbe.ts`, its module globals that keep the context alive, and the `sessionStorage` cache are deleted. The probe before mount stays, because `antialias` is a context-creation attribute. |
| M1 | **Explicit precalculated attributes.** Landmark status becomes a flag in GTIL entity metadata, part of the C1 re-encode and version bump. Entity kind comes from the payload or search entry the caller already holds. Dossier lookup is keyed by `{ id, kind }`. The prefix list moves into `scripts/` as a pipeline-only detail. Cold deep links that carry only a slug resolve the kind from the lazy `galactic-catalog.<bucket>` shard. The `detailsRepository` re-export is deleted. The same treatment applies to the pre-stack `isBulkMinorBodyId`. |
| M2 | **Grouped by kind of problem.** *This track:* move fetching out of the only three canvas files that start downloads (`RelativeVolumetricLayer`, `OuterGalaxyContourLayer`, `galaxyLandmarkResolver`, all from the stack) into view-model hooks, and add an `audit:guards` rule that blocks `components/canvas` from importing `fetch*` from `data/` (`getCached*` reads and static assets stay allowed). Error behaviour is unchanged. *Backlog:* error handling for all 64 silent catches, old and new, together with the failure UX. |
| M3 | **The pipeline's `reticleType` is the only source.** `resolveStructureReticleType` gains the missing cases (ISM → `ism`, landmarks → `barycentre`), pulsars stay `pulsar`, and the value is written into every structure record and GTIL entity. The runtime copies (`focusedStructureDetails.resolveStructureSymbolType`, `galaxyBodiesExtractor` classification, the hand-maintained `SYMBOL_TYPES` sets) are deleted, and screens read the stored value. The search classification is still derived from it in the pipeline. |
| M4 | **Budget the real cost: merged-bucket rebuilds per frame.** The tier budget caps LOD bucket rebuilds per frame, and every ready tile joins the next rebuild. The `TILES_PER_GPU_BUCKET_UPLOAD` ×64 multiplier is deleted. The frame-time and geometry-delta baseline is extended to `/neighbourhood`. Incremental, pre-allocated buckets are deferred unless the baseline shows rebuild spikes. |
| M5 | **One shared `galacticConstants` module** imported by `scripts/` and `src/`, with values injected into GLSL as defines or uniforms. Field bounds are read from the decoded GALX header. Galactic Centre distance is 8.178 kpc (GRAVITY 2019) everywhere; Reid 2019's fitted 8.15 stays only inside the kinematic solver as a named model parameter (`REID_2019_R0_KPC`). There is one disc radius, with named per-layer margins in place of 17.8, 17.85 and 18.5. Unit factors and `DEG_TO_RAD` come from one place. The GLSL confidence thresholds come from the same constants as the TS confidence mapping. |
| M6 | **One map camera controller, configured per scale, and no routing from canvas.** `GalaxyCameraController` and `GalacticCameraController` merge into one controller with per-scale config (clamps, landing pose, units); `SystemCameraController` stays separate. Camera code stops navigating: controllers emit a pan-commit event and the view writes the URL. This applies to all three files with the pattern (`GalacticCameraController` and `galacticCameraHelpers`, the galaxy controller, `StandaloneSceneShell`), including the two that predate the stack. |
| M7 | **Split the three galaxy pipeline modules by job** into `pipeline/geometry/` (generic marching cubes, Taubin, QEM), `pipeline/surveys/` (one adapter per survey) and `pipeline/fixtures/` (synthetic fixture generation, moved out of production modules). No change in behaviour. The pre-stack `audit-*` scripts and `sources.config.ts` are out of scope: each does a single job. |
| M8 | **One shared fetch core, applied wherever the pattern appears.** A single helper owns request deduplication, manifest resolution and reference-counted abort (abort only when every subscriber has aborted). `galaxyRepository`, `galaxyTileRepository` and the pre-stack JSON `shardFetchHelper` all use it, with each repository supplying only a parse/decode step. The JSON path moves from "abort when any subscriber aborts, then retry" to the reference-counted behaviour. |
| L1 | Delete the re-export barrel in `galaxyTileStreamer.ts` and point imports at the real modules. Splits made only for the line limit are removed through H1, H2 and M6. The 300-line rule itself is unchanged. |
| L2 | Delete `trackGpuResource`/`DisposableGpuResource` and `OrbitControlsLike.enableDamping`. |
| L3 | **Won't fix.** Users don't need to be told about detail they are missing because of their GPU. |
| L4 | Correct `layering-and-guardrails.md` (90 MiB `maxTotalBytes`) and the Track 06 plan's Phase 5 values. |
| L5 | Move `DEFAULT_GALACTIC_UP` into the M5 constants module, use the single `isGalacticUpVector` check everywhere, and remove the four hardcoded `[0, 0, 1]` copies. |

---

## Critical

### C1. Nothing owns the kpc ↔ pc unit boundary; type names now say the wrong unit
`GV-011` promises that `/galaxy` and `/neighbourhood` differ "strictly by metric unit". In practice the conversion happens by hand at every seam, and two contracts carry the wrong unit under a unit-specific name:
- **pc values stored in `*Kpc` fields:** [neighbourhoodIsmPacker.ts](file:///home/marcel/projects/starmap/src/services/galaxy/neighbourhoodIsmPacker.ts#L56-L152) writes parsecs into `centerKpc`, `semiAxesKpc`, `positionsKpc` and `characteristicRadiusKpc`. It then passes them to `packLodBatches` and `rankGalaxyApertureCandidates({ focusKpc, apertureRadiusKpc })`. (#185)
- **kpc values stored in `coordinatesPc`:** [galaxyMinimap.ts](file:///home/marcel/projects/starmap/src/services/details/galaxyMinimap.ts#L45-L66) puts kiloparsecs into `MinimapOrientationSummary.coordinatesPc` and `distanceFromOriginPc`. Downstream HUD helpers then have to check `scope === 'galaxy'`. (#183)
- **Ad-hoc `PC_PER_KPC` conversions** in at least 7 places: `searchStoreSync.ts`, `SearchResultItem.tsx`, [galaxyViewModelHelpers.ts](file:///home/marcel/projects/starmap/src/views/galaxyViewModelHelpers.ts#L61), [focusedBaseDetails.ts](file:///home/marcel/projects/starmap/src/services/details/focusedBaseDetails.ts#L87-L89), [focusedStructureDetails.ts](file:///home/marcel/projects/starmap/src/services/details/focusedStructureDetails.ts#L88-L107), [neighbourhoodIsmStreamer.ts](file:///home/marcel/projects/starmap/src/services/galaxy/neighbourhoodIsmStreamer.ts#L40-L62), [galaxySpatialHash.ts](file:///home/marcel/projects/starmap/src/services/galaxy/galaxySpatialHash.ts#L160).
- `PC_PER_KPC` lives in `config/galaxyPoseConstants.ts`, a module about camera poses rather than units.

**Why it matters:** this is the initiative's core invariant. The next shared helper that trusts its field names will produce an error of 1000× with no warning.

**Options:**
- **(a) One canonical unit plus a scene-graph scale.** Keep every runtime contract in pc and render `/galaxy` under `group.scale = 1e-3`.
  - Gain: all the conversion seams disappear.
  - Cost: GLSL pitch uniforms and kpc-calibrated fade and LOD constants need re-expressing.
  - float32 precision is fine at 95,000 pc.
- **(b) Unit-neutral field names plus a payload-level `unit` tag**, or branded `Kpc`/`Pc` number types.
  - Gain: no rendering change, and the compiler catches mixing.
  - Cost: wide renaming across the GTIL codec types.
- **(c) Minimum:** rename the two mislabelled contracts and put the conversion in one `units.ts`.
  - Gain: cheap.
  - Cost: leaves the scattered conversions in place.

---

## High

### H1. Neighbourhood ISM forks the galaxy streaming pipeline instead of reusing it
- `NeighbourhoodIsmStreamer` (293 lines) re-implements manifest fetch, `inFlightFetches` abort tracking, `readyQueue` draining, tracked resources and `dispose()` from [galaxyTileStreamer.ts](file:///home/marcel/projects/starmap/src/services/galaxy/galaxyTileStreamer.ts#L42).
- [neighbourhoodIsmController.ts](file:///home/marcel/projects/starmap/src/components/canvas/galaxy/neighbourhoodIsmController.ts) duplicates material pooling, colour and opacity updates, the entity-notify microtask and `rebuildGroup` from `galaxyTileHullsController.ts`.
- The copies have already drifted. In #185 the ISM fork:
  - threw inside `useFrame` when it went over its draw-call cap;
  - left out `updateLodBucketVisibility`;
  - returned a reused, mutable `scratchTickResult`.

  #186 patched part of this.
- The shaders and `CartographicHullMaterial` are reused, so the letter of `GV-010` is met. The spec and plan for Track 05 said to reuse Track 03's tile consumer.
- The kpc→pc rescale happens on the CPU per vertex (`scalePositionsKpcToPc` allocates a new `Float32Array` per mesh). That duplicates tile memory and is the reason for C1.

**Options:**
- **(a) Generic `TileStreamer` core** with an injected tile-selection policy and an injected unit transform; galaxy and ISM become thin adapters.
  - Gain: one place to fix abort, eviction and upload bugs.
  - Cost: `/neighbourhood` now depends on galaxy LOD-band types.
- **(b) Keep two streamers but extract the shared fetch, queue and dispose engine.**
  - Gain: less churn.
  - Cost: the controllers stay duplicated.

### H2. Aperture and cutoff policy is spread across canvas primitives and gives different answers at breakpoints
- `getApertureActiveCutoff()` is called from about 12 sites.
- Five of them leave out viewport width and so use a different tier from the rest:
  - [SpatialViewport.tsx:123](file:///home/marcel/projects/starmap/src/components/canvas/viewport/SpatialViewport.tsx#L123)
  - [NeighbourhoodScene.tsx:42,76](file:///home/marcel/projects/starmap/src/components/canvas/scenes/NeighbourhoodScene.tsx#L42-L76)
  - [useNeighbourhoodStoreSync.ts:133](file:///home/marcel/projects/starmap/src/views/useNeighbourhoodStoreSync.ts#L133)
  - [neighbourhoodBodiesExtractor.ts:114](file:///home/marcel/projects/starmap/src/services/details/neighbourhoodBodiesExtractor.ts#L114)

  **Result:** on mobile and tablet, the panel's active set and the reticles' active set can disagree.
- The combined "stars + ISM ≤ cutoff" count is repeated in `ApertureEvaluator`, `CelestialEntity`, `SpatialViewport` and `SpatialViewportContent`.
- Those same shared primitives branch on `frame.id !== 'galaxy'` and `frame.id === 'galactic'`, and import `useNeighbourhoodIsmStore` directly. That puts scene-specific policy inside multi-scale primitives.

**Options:**
- **(a) The scene host computes one `ApertureSnapshot`** (active IDs, cutoff, label set) per throttle tick and publishes it. Primitives and panels only read it.
  - Gain: one source of truth that matches `GV-008`.
  - Cost: moderate refactor of four primitives.
- **(b) Stopgap:** make `widthPx` a required parameter and extract `resolveCombinedApertureGate()`.
  - Gain: fixes the breakpoint divergence today.
  - Cost: the policy stays spread out.

### H3. A production WebGL probe keeps a second live WebGL context
[webglTelemetryProbe.ts](file:///home/marcel/projects/starmap/src/services/webglTelemetryProbe.ts#L32-L119):
- It creates a 1×1 `webgl2`/`webgl` context, keeps it in module globals (`retainedProbeCanvas`/`retainedProbeGl`) for the whole session, and never calls `loseContext()`.
- It caches GPU strings in `sessionStorage` with no version on the key.
- Unlike `AdaptiveQualityMonitor`, nothing restricts it to `import.meta.env.DEV`.
- It arrived in #186, which is nominally the E2E/docs track.

**Why it matters:** mobile browsers have tight context budgets, and an extra context makes context loss on the main R3F canvas more likely.

**Options:**
- **(a)** Read `WEBGL_debug_renderer_info` from the R3F renderer's own `gl` after it is created.
  - Gain: no second context.
  - Cost: the tier is known only after the canvas mounts.
- **(b)** Probe once, call `loseContext()`, drop the references and version the cache key.
  - Gain: keeps the synchronous early tier.
  - Cost: still creates a context for a moment.

### H4. PR boundaries don't match the final design, so reviewing the stack in order reviews code that later disappears

> [!NOTE]
> **Resolution: accepted.** The stack will be merged as one unit, and fixes will go on top of #186. The options below are kept for the record only.
- **#185 adds behaviour that `GV-008` forbids, and #186 takes it out.**
  - #185 adds `alwaysShowActiveLabel` (17 added lines) and `onlyLabelLandmarks`, and splits the ISM cutoff out of the star cutoff.
  - #186 deletes all of it: 37 `alwaysShowActiveLabel` lines and every `onlyLabelLandmarks` line removed.
- **#184 bundles five workstreams:** the confidence cutover, Reid spiral contrast, aperture sync with the bodies panel, structure dossiers, and tiered search. It also reworks #182's field synthesis and #183's shaders and camera restore.
- **#186 ("E2E & docs", 133 files) carries runtime features:** the GPU probe, constrained-GPU shader paths in seven modules, ellipsoid culling and pan URL sync.
- **Decision-log entries and specs were changed inside the implementing PRs:** `GV-005`, `GV-007`, `GV-008`, `GV-012` and `GV-013`. The ratified contract therefore moved under the code.
- **Why it matters:** merging bottom-up puts states on `main` that break `GV-008`. Per-PR review effort goes partly on code that is later deleted.
- **Options** (no force-pushing, so any re-cut means new branches):
  - **(a)** Review and merge #185 and #186 together, or fold #186's fixes into new #185 and #184 branches.
  - **(b)** Accept the stack as it is, but review only at the tip of #186 and merge the whole stack in one go.
  - **(c)** Re-cut #184 and #186 into a feature PR and a hardening PR.

---

## Medium

### M1. Pipeline naming conventions hardcoded as runtime constants in `src/types`
- [galaxyShards.ts](file:///home/marcel/projects/starmap/src/types/galaxyShards.ts#L37-L57) defines a runtime array, `BULK_GALACTIC_STRUCTURE_PREFIXES` (`'co-miville-'`, `'pulsar-'`, `'ngc-'`, …), plus a function.
- Two layering problems:
  - Rank 0 is meant to contain types only.
  - It encodes ID conventions produced by the generator.
- `detailsRepository` routing and the ISM packer depend on it. A new survey prefix that isn't added there quietly sends its dossiers to the wrong place.
- **Option:** have the pipeline emit a precalculated routing or "bulk" flag per entity, which `AGENTS.md`'s precalculation rule already requires.
  - Cost: a codec or schema field.

### M2. Canvas layers own data fetching and silently swallow errors
- [RelativeVolumetricLayer.tsx:181,185](file:///home/marcel/projects/starmap/src/components/canvas/galaxy/RelativeVolumetricLayer.tsx#L181-L185) fetches GALX fields with `.then(apply, () => {})`.
- `OuterGalaxyContourLayer` and `galaxyLandmarkResolver` fetch repository and details data directly.
- Prefix search shards use `.catch(() => EMPTY_SEARCH_ENTRIES)`.
- `GV-012` makes the build fail hard, but at runtime a failure renders as an empty galaxy with no signal to anyone.
- **Option:** move the fetches into view-model hooks that expose an explicit `error` state, so canvas components only receive data that is ready.

### M3. Structure classification and symbol policy lives in four places
- The four mappings:
  - `astroPrecalculation.resolveStructureReticleType` (`Pulsar` → `'pulsar'`)
  - `focusedStructureDetails.resolveStructureSymbolType` (`Pulsar` → `'neutron-star'`)
  - `searchEntryIndexers.resolveStructureSearchClassification` (`pulsar` → `'hazard'`)
  - `galaxyBodiesExtractor.HULL_KIND_MAP`
- Hand-maintained `SYMBOL_TYPES` sets are copied in four further files.
- **Result:** the same entity gets a different symbol in search, the bodies panel, the reticles and the details panel.
- **Option:** precalculate a single symbol and category per structure in the pipeline.

### M4. The device-tier GPU upload budget is cancelled out for hulls
- Both [GalaxyTileHullsLayer.tsx:12,71](file:///home/marcel/projects/starmap/src/components/canvas/galaxy/GalaxyTileHullsLayer.tsx#L12-L71) and [NeighbourhoodIsmHullsLayer.tsx:15,82](file:///home/marcel/projects/starmap/src/components/canvas/galaxy/NeighbourhoodIsmHullsLayer.tsx#L15-L82) multiply `maxGpuUploadsPerFrame` by 64. The value grew from 16 to 64 over the stack.
- On top of that, `rebuildGroup` tears down and re-uploads a whole LOD bucket when a single tile changes.
- The frame baseline asserts `maxGeometryDeltaPerFrame` only on `/galaxy`.
- **Option:** express the budget in vertices or bytes per frame and append to buckets incrementally.
  - Cost: more complex bucket bookkeeping.

### M5. Physical and geometry constants are duplicated across pipeline, runtime and GLSL
- **Distance from the Sun to the Galactic Centre:** `8.15` in `galacticKinematics.ts` versus `8.178` elsewhere. `8.178` appears as a literal 6 times in `src` and `scripts`.
- **Disc radius:** `17.8`, `17.85` and `18.5` across the contour and volumetric modules.
- **Default macro bounds:** `[-25, 25]` in shaders, while the GALX header says `[-10, 26.5]`.
- **LOD tile sizes** exist only in the pipeline.
- **`DEG_TO_RAD`** is redefined in about 10 pipeline files.
- GLSL hardcodes `confidence >= 0.85` ([cartographicHullShaders.ts:181](file:///home/marcel/projects/starmap/src/components/canvas/materials/cartographicHullShaders.ts#L181), [volumetricPatternGlsl.ts:153](file:///home/marcel/projects/starmap/src/components/canvas/materials/volumetricPatternGlsl.ts#L153)). That threshold silently depends on the TS mapping `1.0/0.67/0.33` in `galaxyTileMeshPacker.ts`.
- **Option:**
  - Create one `config/galacticConstants.ts` that both `scripts/` and `src/` import, and inject its values into shaders as `#define`s.
  - Read field bounds from the decoded GALX header.

### M6. Galaxy camera controller is a scale-specific fork and drives the router from canvas
- `GalaxyCameraController`/`galaxyCameraHelpers` duplicate the ortho unlock for search framing, the ref-sync guards and the galactic-up check from `GalacticCameraController`.
- It also imports `useOptionalRouter` and navigates from `OrbitControls` `end` events ([galaxyCameraHelpers.ts:135](file:///home/marcel/projects/starmap/src/components/canvas/scenes/galaxyCameraHelpers.ts#L135)). That makes rank 7 own URL state.
- **Option:** emit a pose-commit callback and let the view own URL sync, as the other scales do.

### M7. Pipeline modules have become god modules
- **`galaxyMeshBuilder.ts` (2,485 lines):** Marching Cubes, Taubin smoothing, QEM decimation and the builders for each survey.
- **`galaxyEmpiricalLoaders.ts` (1,991 lines):** 11 survey loaders.
- **`galaxyShards.ts` (1,675 lines):** deduplication, LOD tiling and synthetic fixture generation all in a production module.
- `scripts/` is exempt from the lint ceiling, but generic geometry code, survey adapters and fixtures have very different rates of change.
- **Option:** split into `pipeline/geometry/`, `pipeline/surveys/` and `pipeline/fixtures/`.

### M9. The pipeline forces local ISM into LOD 2 to suit a single consumer
- `isLocalNeighbourhoodIsmHull` ([galaxyShards.ts:1265-1284](file:///home/marcel/projects/starmap/scripts/pipeline/galaxyShards.ts#L1265-L1284)) puts any ISM hull within 0.55 kpc into LOD 2, whatever its size. It does this with hardcoded entity IDs and prefixes (`local-bubble`, `radcliffe-wave`, `cloud-cahlon-`, `clic-`, `zucker-`, `radcliffe-`).
- That breaks LOD's size-based meaning (`GV-005`) so that `/neighbourhood` can stream LOD 2 only.
- The neighbourhood tile selection is otherwise the galaxy LOD 2 band with drifted constants. Near-focus LOD 0 and LOD 1 tiles are small (about 2.6 KB and 0.9 KB on average), so there is no byte cost to justify the override.
- Found while the H1 decision was being discussed; not in the original review.

### M8. Abort and reference-counted fetch machinery is duplicated across binary repositories
- `galaxyRepository.ts` and `galaxyTileRepository.ts` each implement `createAbortError` and subscriber reference counting, independently of `shardFetchHelper.ts`.
- **Option:** extract one binary-fetch helper.

---

## Low

- **L1. Re-export barrel and file splits driven by the line limit.**
  - [galaxyTileStreamer.ts:8-16](file:///home/marcel/projects/starmap/src/services/galaxy/galaxyTileStreamer.ts#L8-L16) re-exports `galaxyTileBatching` and `galaxyTileSelection` to keep old import paths working, which goes against the no-shim rule.
  - Many new files sit at 288–298 lines, alongside `*Helpers.ts` siblings. The 300-line limit is deciding module boundaries instead of cohesion.
- **L2. Dead API.**
  - `GalaxyTileStreamer.trackGpuResource` and `DisposableGpuResource` are a GPU lifecycle concept in the services layer, and nothing uses them; the controllers own disposal.
  - `OrbitControlsLike.enableDamping` is never read.
- **L3. Degraded rendering is invisible.** The `CONSTRAINED_CONTOUR_GPU` path zeroes cavity isolines ([outerGalaxyContourShaders.ts:65-93](file:///home/marcel/projects/starmap/src/components/canvas/materials/outerGalaxyContourShaders.ts#L65-L93)) and clips the Z range to ±0.12 kpc, with no signal to users or telemetry.
- **L4. Docs and plans disagree with the code.**
  - [layering-and-guardrails.md:114](file:///home/marcel/projects/starmap/docs/architecture/layering-and-guardrails.md#L114) says `maxTotalBytes` is 40 MiB; `budgets.json:11` is 90 MiB.
  - Track 06 `plan.md` Phase 5 says the constrained Z range was widened to ±0.35; the code has 0.12.
- **L5. Galactic up-vector constant lives in a Three.js canvas helper.**
  - `DEFAULT_GALACTIC_UP` is defined in `galacticCameraHelpers.ts` (rank 7, imports `three`). `useLayerOverviewFraming.ts` imports it and repeats a raw `0.9999` check.
  - `[0, 0, 1]` is hardcoded in four more modules.
