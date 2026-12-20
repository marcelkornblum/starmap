# Initiative: Galaxy View (`galaxy-view`)

> [!NOTE]
> **Status: Archived (Complete — `GV-001` – `GV-013`, closed 2026-12-20).**  
> All architectural, visual, data-pipeline, coordinate-frame, routing, and UX decisions are recorded in [`decision-log.md`](./decision-log.md) and organised into a six-track delivery plan below.

## Overview

Align `/neighbourhood` onto true Heliocentric Galactic J2000 XYZ coordinates, introduce a kiloparsec-scale **Milky Way Galaxy View** (`/galaxy`, `0.55–95 kpc`) above Neighbourhood View (`/neighbourhood`, `<= 100 pc`) across Starmap's four-scale hierarchy (`Galaxy` → `Neighbourhood` → `System` → `Planet`), and extend the shared cartographic hull language across the `/galaxy` ↔ `/neighbourhood` boundary to Neighbourhood-scale interstellar media (`FS-016`).

Galaxy View renders macro stellar density, dense molecular/gas clouds, and evacuated superbubble cavities using **Ordnance Survey-inspired, perspective-invariant screen-space cartographic shading** driven by dual-LOD `GALX` v2 `RGBA8` 3D density fields, Taubin-smoothed 3D mesh and analytical ellipsoid spatial tiles (`LOD 0/1/2`), and dynamic 3D spherical scoping on `CartographicInstrument`.

---

## Initiative Artefacts

- [Visual & Shader Brief](./visual-brief.md) — Screen-space cartographic symbology (`8×6px` stipple, `6×12px` horizontal cloud hachures, `45°` `7px` cavity hatching), confidence-modulated cadence, anti-Moiré invariants, dual smooth hull geometry, and 3D spherical instrument scoping.
- [Data Feasibility & Empirical Pipeline Architecture](./data-feasibility.md) — Verified 13-source empirical survey inventory, two-regime data fusion (`<= 5 kpc` empirical 3D tomography + full-disc splats; `> 5 kpc` bar/disc/arm model completion), unconditional fetch/checksum policy, and client shard budgets.
- [Decision Log](./decision-log.md) — Complete ratified decision register (`GV-001` – `GV-013`).
- [Product Backlog](../../../backlog.md) — Authoritative backlog (from which *Zoomed-Out Macro Density View* and *Volumetric ISM & Galactic Structures (`FS-016`)* graduated).

---

## Track Breakdown

1. **Track 01:** [Neighbourhood Galactic Coordinate Alignment (`galaxy-view_01_galactic-coordinate-alignment_20261214`)](../../tracks/galaxy-view_01_galactic-coordinate-alignment_20261214/index.md) — Rotates `/neighbourhood` pipeline outputs (stars, velocities, Layer 3 structures) from Equatorial J2000 to true Heliocentric Galactic J2000 XYZ, reconciles `galactic-structures.json` (`local-bubble`, `sagittarius-a-star`), updates `computeEarthSkyFraming` (`NCP_GALACTIC_UNIT`) and astrometry labels, and regenerates `public/data/` + fixtures.
2. **Track 02:** [Empirical Pipeline, `GALX` v2 Fields & Multi-LOD Spatial Shards (`galaxy-view_02_empirical-pipeline-and-spatial-shards_20261218`)](../../tracks/galaxy-view_02_empirical-pipeline-and-spatial-shards_20261218/index.md) *(depends on Track 01)* — Implements unconditional streamed empirical acquisition with MD5 verification across all 13 surveys + CfA VizieR Layer 3 migration, pure TypeScript FITS/VOTable/tar.gz/HEALPix readers, two-regime `GALX` v2 dual-LOD synthesis (`macro-disc-density` & `local-tomography-density`), Taubin-smoothed meshes + analytical ellipsoids packed into `LOD 0/1/2` spatial tiles, universal `details/<0..z>.json` dossiers, tiered search (`startup.json <= 1.5 MiB` + `galactic-catalog.<bucket>`), CI fixtures, and client binary repositories.
3. **Track 03:** [`/galaxy` Route, 3D Scene, Shared Hull Materials & Tile Streamer (`galaxy-view_03_route-scene-and-tile-streamer_20261218`)](../../tracks/galaxy-view_03_route-scene-and-tile-streamer_20261218/index.md) *(depends on Track 02)* — Extends `SpatialScale`/`SpatialUnit` (`'galaxy'`, `'kpc'`), adds `MACRO_GALAXY_FRAME` (`minApertureClampDistance: 0.55`), implements scale-agnostic cartographic hull and `1×`-Z adaptive volumetric stipple materials (`2.0 → 1.5`), builds the `useFrame`-driven multi-LOD tile streamer (`<= 24` hull draw calls), and wires `/galaxy` routing, Map workspace persistence, breadcrumbs, `Minimap`, `VisorScalePill`, and 3-beat `CrossScaleStageHost` transitions.
4. **Track 04:** [Unified Cutoff, Panels, Search & Confidence Cutover (`galaxy-view_04_unified-cutoff-panels-and-search_20261218`)](../../tracks/galaxy-view_04_unified-cutoff-panels-and-search_20261218/index.md) *(depends on Track 03)* — Applies unified `deviceTierService` `activeCutoff` (`40/60/96`), wires `<BodiesPanel scope="galaxy" />`, `<DetailsPanel />` `'galaxy-region'` dossiers via universal `details/<0..z>.json`, lazy `search/galactic-catalog.<bucket>` search with `searchCorpusHelpers.ts` non-star `extras` fix and `targetView: 'galaxy'`, and completes the atomic `'theoretical'` → `'projected'` cutover.
5. **Track 05:** [Neighbourhood-Scale Volumetric ISM & Scale Continuity (`FS-016`) (`galaxy-view_05_neighbourhood-ism-and-scale-continuity_20261218`)](../../tracks/galaxy-view_05_neighbourhood-ism-and-scale-continuity_20261218/index.md) *(depends on Track 03)* — Streams Track 02 `LOD 2` (`<= 500 pc`) ISM spatial shards into `NeighbourhoodScene.tsx`, applies Track 03's shared `CartographicHullMaterial` with `pc`-calibrated fade uniforms, decouples ISM overlap from star-count cutoffs, and adds dedicated ISM rows in `<BodiesPanel scope="neighbourhood" />`.
6. **Track 06:** [E2E Verification, Frame-Time Baselines & Documentation (`galaxy-view_06_e2e-frame-baselines-and-docs_20261218`)](../../tracks/galaxy-view_06_e2e-frame-baselines-and-docs_20261218/index.md) *(depends on Tracks 04, 05)* — Locks multi-viewport Playwright E2E journeys across `/galaxy` ↔ `/neighbourhood`, records production frame-time baselines in `scripts/guards/frame-time-baseline.json`, promotes target architecture and data-format specifications into `docs/`, and closes the `galaxy-view` initiative.
