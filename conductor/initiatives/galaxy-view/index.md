# Initiative: Galaxy View (`galaxy-view`)

> [!NOTE]
> **Status: Active — Specification Ratified (`GV-001` – `GV-010`).**  
> All blocking decisions from the `poc/galaxy-view` exploration (`5cf15317`) are ratified in [`decision-log.md`](./decision-log.md) and organised into a contract-first five-track delivery plan below.

## Overview

Introduce a continuous kiloparsec-scale **Milky Way Galaxy View** (`/galaxy`, `~0.55–95 kpc`) above Neighbourhood View (`/neighbourhood`, `≤ 100 pc`), completing Starmap's four-scale hierarchy (`Galaxy` → `Neighbourhood` → `System` → `Planet`), and extend the shared cartographic hull language across the `/galaxy` ↔ `/neighbourhood` boundary to Neighbourhood-scale interstellar media (`FS-016`).

Rather than rendering raw individual stars at kiloparsec scales, Galaxy View represents macro stellar density, dense molecular/gas clouds, and evacuated superbubble cavities using **Ordnance Survey-inspired, perspective-invariant screen-space cartographic shading** driven by precalculated dual-LOD `RGBA8` 3D density shards and scoped dynamically to the live 3D spherical bounds of the `CartographicInstrument`.

---

## Initiative Artefacts

- [Visual & Shader Brief](./visual-brief.md) — Verified cartographic symbology (halftone stippled stellar disc, horizontal cloud hachures, `45°` hatched cavities), anti-Moiré invariants, and dynamic 3D spherical instrument scoping (`poc/galaxy-view` `5cf15317`, slot `09`).
- [Data Feasibility & Pipeline Architecture Report](./data-feasibility.md) — Two-regime astronomical data fusion plan (`≤ 5 kpc` empirical 3D dust/cavity tomography + `5–25 kpc` VLBI maser/CO/WISE/Besançon synthesis) and offline client payload budgets.
- [Decision Log](./decision-log.md) — Complete ratified decision register (`GV-001` – `GV-010`).
- [Product Backlog](../../backlog.md) — Authoritative backlog (from which *Zoomed-Out Macro Density View* and *Volumetric ISM & Galactic Structures (`FS-016`)* graduated).

---

## Track Breakdown

1. **Track 01:** [Galaxy Binary Data Contract & Baseline Offline Pipeline (`galaxy-view_01_data-contract-and-baseline-pipeline_20261214`)](../../tracks/galaxy-view_01_data-contract-and-baseline-pipeline_20261214/index.md) — Locks the dual-LOD `RGBA8` 3D binary shard format (`256×256×24` + `128×128×32`), `regions.json`, deterministic offline pipeline (calibrated parametric disc/bar/arms + existing Layer 3 catalogues), CI fixtures, `manifest.json` registration, `60 MiB` budget update, and client binary repository.
2. **Track 02:** [`/galaxy` Route, 3D Scene & `/galaxy` ↔ `/neighbourhood` Transitions (`galaxy-view_02_route-scene-and-scale-transitions_20261214`)](../../tracks/galaxy-view_02_route-scene-and-scale-transitions_20261214/index.md) *(depends on Track 01)* — Extends `SpatialScale`/`SpatialUnit` (`'galaxy'`, `'kpc'`), adds `MACRO_GALAXY_FRAME` and `SpatialFrameProvider` min-distance clamp, places scale-agnostic hull shaders in `src/components/canvas/materials/`, ports validated `slot 09` rendering at true `1×` Z scale with adaptive density (`2.0 → 1.5`), and wires `/galaxy` routing, Map breadcrumbs, `Minimap`, `VisorScalePill`, and explicit 3-beat choreography.
3. **Track 03:** [Interactive Galactic Regions, Panels & Search (`galaxy-view_03_regions-panels-and-search_20261214`)](../../tracks/galaxy-view_03_regions-panels-and-search_20261214/index.md) *(depends on Track 02)* — Sphere–ellipsoid aperture intersection in `<BodiesPanel scope="galaxy" />`, `<DetailsPanel />` macro-region dossiers with `confirmed` / `candidate` / `projected` badges (and `Badge.module.css` alignment), and Search `structures` routing (`targetView: 'galaxy'`).
4. **Track 04:** [Empirical 3D Tomography Data Upgrade (`galaxy-view_04_empirical-3d-tomography_20261214`)](../../tracks/galaxy-view_04_empirical-3d-tomography_20261214/index.md) *(depends on Tracks 01, 02)* — Upgrades `scripts/pipeline/galaxyField.ts` to fuse `Vergely`, `Edenhofer`, `Reid`, `Miville-Deschênes`, `Zucker/O'Neill`, and WISE H II surveys into the exact Track 01 binary contract with zero client shader or loader rewrites.
5. **Track 05:** [Neighbourhood-Scale Volumetric ISM & Local Bubble (`FS-016`) (`galaxy-view_05_neighbourhood-ism-and-local-bubble_20261214`)](../../tracks/galaxy-view_05_neighbourhood-ism-and-local-bubble_20261214/index.md) *(depends on Track 02)* — Reuses Track 02's shared cartographic hull materials to render CLIC clouds, the Local Bubble, and rim molecular clouds in `/neighbourhood` alongside volumetric 3D sphere–sphere aperture intersection in `<BodiesPanel scope="neighbourhood" />`.
