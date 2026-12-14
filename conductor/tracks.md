# Tracks Registry

## Active Tracks

### Active Initiative: Galaxy View (`galaxy-view`)
*Overview: [conductor/initiatives/galaxy-view/index.md](./initiatives/galaxy-view/index.md) | [Visual Brief](./initiatives/galaxy-view/visual-brief.md) | [Data Feasibility](./initiatives/galaxy-view/data-feasibility.md) | [Decision Log](./initiatives/galaxy-view/decision-log.md)*

- [ ] **Track 01: Galaxy Binary Data Contract & Baseline Offline Pipeline** *Link: [conductor/tracks/galaxy-view_01_data-contract-and-baseline-pipeline_20261214/index.md](./tracks/galaxy-view_01_data-contract-and-baseline-pipeline_20261214/index.md)* *(Dual-LOD `RGBA8` 3D field codec & binary shards, `regions.json`, calibrated parametric + Layer 3 offline pipeline, CI fixtures, `manifest.json` wiring, `60 MiB` budget update, and client binary repository)*
- [ ] **Track 02: `/galaxy` Route, 3D Scene & `/galaxy` ↔ `/neighbourhood` Transitions** *Link: [conductor/tracks/galaxy-view_02_route-scene-and-scale-transitions_20261214/index.md](./tracks/galaxy-view_02_route-scene-and-scale-transitions_20261214/index.md)* *(4-scale `SpatialScale`/`SpatialUnit` (`kpc`), `MACRO_GALAXY_FRAME`, `SpatialFrameProvider` clamp, shared cartographic hull materials, validated `slot 09` rendering at `Z=1×` with adaptive density `2.0 → 1.5`, `/galaxy` Map route, chrome & explicit 3-beat transitions)*
- [ ] **Track 03: Interactive Galactic Regions, Panels & Search** *Link: [conductor/tracks/galaxy-view_03_regions-panels-and-search_20261214/index.md](./tracks/galaxy-view_03_regions-panels-and-search_20261214/index.md)* *(Sphere–ellipsoid `<BodiesPanel scope="galaxy" />`, `<DetailsPanel />` macro dossiers with `confirmed`/`candidate`/`projected` badges & CSS alignment, and Search `structures` `targetView: 'galaxy'` routing)*
- [ ] **Track 04: Empirical 3D Tomography Data Upgrade** *Link: [conductor/tracks/galaxy-view_04_empirical-3d-tomography_20261214/index.md](./tracks/galaxy-view_04_empirical-3d-tomography_20261214/index.md)* *(Two-regime offline fusion of `Vergely`, `Edenhofer`, `Reid`, `Miville-Deschênes`, `Zucker/O'Neill`, and WISE H II catalogues into the Track 01 binary contract)*
- [ ] **Track 05: Neighbourhood-Scale Volumetric ISM & Local Bubble (`FS-016`)** *Link: [conductor/tracks/galaxy-view_05_neighbourhood-ism-and-local-bubble_20261214/index.md](./tracks/galaxy-view_05_neighbourhood-ism-and-local-bubble_20261214/index.md)* *(Graduated `FS-016`: shared hatched/hachured cartographic hulls for CLIC clouds, Local Bubble, and rim molecular clouds in `/neighbourhood` plus sphere–sphere `<BodiesPanel />` intersection)*

### Product & Spatial Feature Tracks
- [x] **Track: Mobile UX, Fluid Details & Console Dock** *Link: [conductor/tracks/mobile-ux-and-console-dock_20261127/index.md](./tracks/mobile-ux-and-console-dock_20261127/index.md)* *(Theme-color meta, coarse-pointer UI & 3D hit targets, fluid variable-detent DetailsPanel, predictable Bodies drawer, Console Dock `Map · Discover · Guide` & bilateral visor)*
- [x] **Track: Prodigy Bio-Glass Visual Richness & Cartographic Instrument Alignment** *Link: [conductor/tracks/prodigy-visual-richness_20261128/index.md](./tracks/prodigy-visual-richness_20261128/index.md)* *(Directional slab/button gradients, specular bevels, Bio-Jade nominal & selected accents, and Bio-Jade 3D cartographic instrument)*
- [ ] **Track: Interaction Controls** *Link: [conductor/tracks/interaction-controls_20261010/index.md](./tracks/interaction-controls_20261010/index.md)* *(Input-capability detection, shortcut registry + keyboard help modal, navigation modes)*
- [x] **Track: Dedicated Discover Route & Spatial Tour Workspace** *Link: [conductor/tracks/discover-route_20261130/index.md](./tracks/discover-route_20261130/index.md)* *(Scale-mirrored `/discover`, `/discover/system/$systemId`, `/discover/planet/$planetId` routes, `LayerCard` exclusive to Discover, independent `Map`/`Discover` workspace memory, active-tab no-ops, and global `Directions` button disablement)*
- [x] **Track: Rename `/galaxy` to `/neighbourhood` Across Site & Codebase** *Link: [conductor/tracks/neighbourhood-route_20261201/index.md](./tracks/neighbourhood-route_20261201/index.md)* *(Full cutover of `/galaxy` routes, `Galaxy` navigation labels, and internal `galaxy`/`Galaxy` modules, scopes, stores, and `data-testid`s to British English `/neighbourhood`)*

## Backlog
Single backlog list: see [conductor/backlog.md](./backlog.md).

---

## Archived Initiatives & Tracks (`conductor/archive/`)

### Archived Initiative: Journey-Driven View Data Models & UI Scaffolding (`journey-ui-scaffolding`)
*Overview: [conductor/archive/initiatives/journey-ui-scaffolding/index.md](./archive/initiatives/journey-ui-scaffolding/index.md) | [Decision Log](./archive/initiatives/journey-ui-scaffolding/decision-log.md) | [View Requirements](./archive/initiatives/journey-ui-scaffolding/view-requirements.md)* — closed 2026-11-17; Stage 2 tracks detached and archived as standalone tracks below.

- [x] **Track 01: Journey 1 — Target Acquisition, System Summary, 2-Point Route & Scale Transitions (Data Model & Logic)** *Link: [conductor/archive/tracks/journey-ui-scaffolding_01_journey-1-reader-flow_20261016/index.md](./archive/tracks/journey-ui-scaffolding_01_journey-1-reader-flow_20261016/index.md)*
- [x] **Track 02: Journey 2 — Spatial Anchor, Intent Filters, Candidate Sync & Multi-Leg Network (Data Model & Logic)** *Link: [conductor/archive/tracks/journey-ui-scaffolding_02_journey-2-author-flow_20261016/index.md](./archive/tracks/journey-ui-scaffolding_02_journey-2-author-flow_20261016/index.md)*
- [x] **Track 03: Journey 3 — Curated On-Ramps, Narrative Waypoints & Step-Through (Data Model & Logic)** *Link: [conductor/archive/tracks/journey-ui-scaffolding_03_journey-3-explorer-flow_20261016/index.md](./archive/tracks/journey-ui-scaffolding_03_journey-3-explorer-flow_20261016/index.md)*
- [x] **Track 04: Journey 4 — Classification Deep-Links, Encyclopedia Articles, Parameter Comparator & Category Index (Data Model & Logic)** *Link: [conductor/archive/tracks/journey-ui-scaffolding_04_journey-4-encyclopedia-flow_20261016/index.md](./archive/tracks/journey-ui-scaffolding_04_journey-4-encyclopedia-flow_20261016/index.md)*
- [x] **Track 05: Journey 5 — Intra-System Transfer Logistics, Temporal Scrubbing & Conjunction Geometry (Data Model & Logic)** *Link: [conductor/archive/tracks/journey-ui-scaffolding_05_journey-5-transit-planner-flow_20261016/index.md](./archive/tracks/journey-ui-scaffolding_05_journey-5-transit-planner-flow_20261016/index.md)*

### Archived Initiative: Architecture Remediation (`architecture-remediation`)
*Overview: [conductor/archive/initiatives/architecture-remediation/index.md](./archive/initiatives/architecture-remediation/index.md) | [Findings Ledger](./archive/initiatives/architecture-remediation/findings-ledger.md) | [Decision Log](./archive/initiatives/architecture-remediation/decision-log.md) | [Verification Protocol](./archive/initiatives/architecture-remediation/verification-protocol.md)*

- [x] **Track T01: Guardrails & Safety Net** *Link: [conductor/archive/tracks/architecture-remediation_01_guardrails-safety-net_20261106/index.md](./archive/tracks/architecture-remediation_01_guardrails-safety-net_20261106/index.md)*
- [x] **Track T02: User-Visible Correctness** *Link: [conductor/archive/tracks/architecture-remediation_02_user-visible-correctness_20261106/index.md](./archive/tracks/architecture-remediation_02_user-visible-correctness_20261106/index.md)*
- [x] **Track T03: Layering Cut** *Link: [conductor/archive/tracks/architecture-remediation_03_layering-cut_20261106/index.md](./archive/tracks/architecture-remediation_03_layering-cut_20261106/index.md)*
- [x] **Track T04: Pipeline Reliability & Precalculation** *Link: [conductor/archive/tracks/architecture-remediation_04_pipeline-reliability_20261106/index.md](./archive/tracks/architecture-remediation_04_pipeline-reliability_20261106/index.md)*
- [x] **Track T05: Runtime Data Purity** *Link: [conductor/archive/tracks/architecture-remediation_05_runtime-data-purity_20261106/index.md](./archive/tracks/architecture-remediation_05_runtime-data-purity_20261106/index.md)*
- [x] **Track T06: Navigation Single Source of Truth** *Link: [conductor/archive/tracks/architecture-remediation_06_navigation-ssot_20261106/index.md](./archive/tracks/architecture-remediation_06_navigation-ssot_20261106/index.md)*
- [x] **Track T07: One Persistent Canvas & R3F Hot Paths** *Link: [conductor/archive/tracks/architecture-remediation_07_persistent-canvas_20261106/index.md](./archive/tracks/architecture-remediation_07_persistent-canvas_20261106/index.md)*
- [x] **Track T08: View & UI Decomposition** *Link: [conductor/archive/tracks/architecture-remediation_08_ui-decomposition_20261106/index.md](./archive/tracks/architecture-remediation_08_ui-decomposition_20261106/index.md)*
- [x] **Track T09: Test Restructure** *Link: [conductor/archive/tracks/architecture-remediation_09_test-restructure_20261106/index.md](./archive/tracks/architecture-remediation_09_test-restructure_20261106/index.md)*
- [x] **Track T10: Closing Audit** *Link: [conductor/archive/tracks/architecture-remediation_10_closing-audit_20261106/index.md](./archive/tracks/architecture-remediation_10_closing-audit_20261106/index.md)*

### Archived Standalone Tracks (`conductor/archive/tracks/`)
- [x] **Track: Astro Math Core** *Link: [conductor/archive/tracks/astro-math-core_20260929/index.md](./archive/tracks/astro-math-core_20260929/index.md)*
- [x] **Track: Data Pipeline** *Link: [conductor/archive/tracks/data-pipeline_20260929/index.md](./archive/tracks/data-pipeline_20260929/index.md)*
- [x] **Track: Core Routing & State** *Link: [conductor/archive/tracks/core-routing-state_20260929/index.md](./archive/tracks/core-routing-state_20260929/index.md)*
- [x] **Track: UI System & Primitives** *Link: [conductor/archive/tracks/ui-system_20260929/index.md](./archive/tracks/ui-system_20260929/index.md)*
- [x] **Track: Visual Design Exploration** *Link: [conductor/archive/tracks/visual-design-exploration_20260929/index.md](./archive/tracks/visual-design-exploration_20260929/index.md)*
- [x] **Track: 3D Component Architecture Refactor** *Link: [conductor/archive/tracks/3d-component-architecture_20261004/index.md](./archive/tracks/3d-component-architecture_20261004/index.md)*
- [x] **Track: Visual Language Token Layer** *Link: [conductor/archive/tracks/visual-language-tokens_20261004/index.md](./archive/tracks/visual-language-tokens_20261004/index.md)*
- [x] **Track: Camera & Orthographic Projection** *Link: [conductor/archive/tracks/camera-orthographic-projection_20261010/index.md](./archive/tracks/camera-orthographic-projection_20261010/index.md)*
- [x] **Track: Spatial Data Runtime & Sector Streaming** *Link: [conductor/archive/tracks/spatial-data-runtime_20261025/index.md](./archive/tracks/spatial-data-runtime_20261025/index.md)*
- [x] **Track: Guard Baseline Zero & Module Decomposition** *Link: [conductor/archive/tracks/guard-baseline-zero-and-module-decomposition_20261114/index.md](./archive/tracks/guard-baseline-zero-and-module-decomposition_20261114/index.md)*
- [x] **Track: Dataset Layers, Search Indexing & Tag Taxonomy Expansion** *Link: [conductor/archive/tracks/dataset-layers-expansion_20261021/index.md](./archive/tracks/dataset-layers-expansion_20261021/index.md)*
- [x] **Track: 3D Engine Implementation** *(archived complete 2026-11-17; compass, tilt indicators and search framing moved to the active tracks above; post-processing dropped)* *Link: [conductor/archive/tracks/3d-engine-implementation_20260929/index.md](./archive/tracks/3d-engine-implementation_20260929/index.md)*
- [x] **Track: Console UI Shell** *(archived complete 2026-11-17; Docked mode and Guide/Search shell wiring → backlog)* *Link: [conductor/archive/tracks/console-ui-shell_20261004/index.md](./archive/tracks/console-ui-shell_20261004/index.md)*
- [x] **Track: Telemetry Container & Dossiers** *(archived complete 2026-11-17; polish items → backlog)* *Link: [conductor/archive/tracks/telemetry-container_20261004/index.md](./archive/tracks/telemetry-container_20261004/index.md)*
- [x] **Track: Search & Discovery UI Surfaces** *(archived complete 2026-11-17; scope switcher and filter drawer → backlog)* *Link: [conductor/archive/tracks/search-discovery_20261004/index.md](./archive/tracks/search-discovery_20261004/index.md)*
- [x] **Track: Route & Measurement UI Surfaces** *(archived complete 2026-11-17; multi-waypoint planner and two-point framing → backlog "Routing")* *Link: [conductor/archive/tracks/route-measurement_20261004/index.md](./archive/tracks/route-measurement_20261004/index.md)*
- [x] **Track: Reference Engine & MDX** *(archived complete 2026-11-17; MDX dropped, `FS-011` stays in backlog)* *Link: [conductor/archive/tracks/reference-engine_20260929/index.md](./archive/tracks/reference-engine_20260929/index.md)*
- [x] **Track: Tooling, Guards, Test Loop & CI** *(archived complete 2026-11-21; PR #120)* *Link: [conductor/archive/tracks/tooling-guards-and-test-loop_20261121/index.md](./archive/tracks/tooling-guards-and-test-loop_20261121/index.md)*
- [x] **Track: Render-Loop Control & R3F Hot Paths** *(archived complete 2026-11-21; PR #121)* *Link: [conductor/archive/tracks/render-loop-and-r3f-hot-paths_20261121/index.md](./archive/tracks/render-loop-and-r3f-hot-paths_20261121/index.md)*
- [x] **Track: Startup, Code Splitting & Fonts** *(archived complete 2026-11-21; PR #122)* *Link: [conductor/archive/tracks/startup-code-splitting-and-fonts_20261121/index.md](./archive/tracks/startup-code-splitting-and-fonts_20261121/index.md)*
- [x] **Track: Data Contract Purity & Precalculation** *(archived complete 2026-11-21; PR #123)* *Link: [conductor/archive/tracks/data-contract-purity_20261121/index.md](./archive/tracks/data-contract-purity_20261121/index.md)*
- [x] **Track: Spatial Data Delivery, Search & Hydration** *(archived complete 2026-11-21; PR #124)* *Link: [conductor/archive/tracks/spatial-data-delivery-and-search_20261121/index.md](./archive/tracks/spatial-data-delivery-and-search_20261121/index.md)*
- [x] **Track: Scene Draw-Call Reduction & Adaptive GPU Tiering** *(archived complete 2026-11-21; PR #125)* *Link: [conductor/archive/tracks/scene-draw-calls-and-gpu-tiering_20261121/index.md](./archive/tracks/scene-draw-calls-and-gpu-tiering_20261121/index.md)*
- [x] **Track: State, Layering & Legacy Surface Cleanup** *(archived complete 2026-11-21)* *Link: [conductor/archive/tracks/state-layering-and-legacy-cleanup_20261121/index.md](./archive/tracks/state-layering-and-legacy-cleanup_20261121/index.md)*
- [x] **Track: Camera Choreography** *(archived complete 2026-11-23)* *Link: [conductor/archive/tracks/camera-choreography_20261117/index.md](./archive/tracks/camera-choreography_20261117/index.md)*
- [x] **Track: Horizon Ceiling, Notable Catalogue Expansion & CI Data Artefacts** *(archived complete 2026-11-24)* *Link: [conductor/archive/tracks/horizon-ceiling-and-notable-catalogue_20261121/index.md](./archive/tracks/horizon-ceiling-and-notable-catalogue_20261121/index.md)*
- [x] **Track: Orientation Instruments** *(archived complete 2026-11-24)* *Link: [conductor/archive/tracks/orientation-instruments_20261117/index.md](./archive/tracks/orientation-instruments_20261117/index.md)*
- [x] **Track: Discover Front-Door Intro, Overview Framing & Coplanar Tour Bar** *(archived complete 2026-12-14; PR #172)* *Link: [conductor/archive/tracks/discover-ui-revamp_20261205/index.md](./archive/tracks/discover-ui-revamp_20261205/index.md)*
- [x] **Track: Curated Tour Starting Camera Viewpoints & Earth-Sky Constellation Framing** *(archived complete 2026-12-14)* *Link: [conductor/archive/tracks/layer-overview-camera-viewpoints_20261214/index.md](./archive/tracks/layer-overview-camera-viewpoints_20261214/index.md)*
