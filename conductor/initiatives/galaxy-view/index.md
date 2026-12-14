# Initiative: Galaxy View (`galaxy-view`)

> [!NOTE]
> **Status: Active — Specification Ratified (`GV-001` – `GV-011`).**  
> All blocking decisions and technical audit resolutions from the `poc/galaxy-view` exploration (`5cf15317`) are ratified in [`decision-log.md`](./decision-log.md) and organised into a six-track contract-first delivery plan below.

## Overview

Align `/neighbourhood` onto true Heliocentric Galactic J2000 XYZ coordinates, introduce a continuous kiloparsec-scale **Milky Way Galaxy View** (`/galaxy`, `~0.55–95 kpc`) above Neighbourhood View (`/neighbourhood`, `≤ 100 pc`) to complete Starmap's four-scale hierarchy (`Galaxy` → `Neighbourhood` → `System` → `Planet`), and extend the shared cartographic hull language across the `/galaxy` ↔ `/neighbourhood` boundary to Neighbourhood-scale interstellar media (`FS-016`).

Rather than rendering raw individual stars at kiloparsec scales, Galaxy View represents macro stellar density, dense molecular/gas clouds, and evacuated superbubble cavities using **Ordnance Survey-inspired, perspective-invariant screen-space cartographic shading** driven by precalculated dual-LOD `RGBA8` 3D density shards and scoped dynamically to the live 3D spherical bounds of the `CartographicInstrument`.

---

## Initiative Artefacts

- [Visual & Shader Brief](./visual-brief.md) — Verified cartographic symbology (halftone stippled stellar disc, horizontal cloud hachures, `45°` hatched cavities), anti-Moiré invariants, and dynamic 3D spherical instrument scoping (`poc/galaxy-view` `5cf15317`, slot `09`).
- [Data Feasibility & Pipeline Architecture Report](./data-feasibility.md) — Two-regime astronomical data fusion plan (`≤ 5 kpc` empirical 3D dust/cavity tomography + `5–25 kpc` VLBI maser/CO/WISE/Besançon synthesis) and offline client payload budgets.
- [Decision Log](./decision-log.md) — Complete ratified decision register (`GV-001` – `GV-011`).
- [Product Backlog](../../backlog.md) — Authoritative backlog (from which *Zoomed-Out Macro Density View* and *Volumetric ISM & Galactic Structures (`FS-016`)* graduated).

---

## Track Breakdown

1. **Track 01:** [Neighbourhood Galactic Coordinate Alignment (`galaxy-view_01_galactic-coordinate-alignment_20261214`)](../../tracks/galaxy-view_01_galactic-coordinate-alignment_20261214/index.md) — Rotates `/neighbourhood` pipeline outputs (stars, velocities, Layer 3 structures) from Equatorial J2000 to true Heliocentric Galactic J2000 XYZ, reconciles `galactic-structures.json` (`local-bubble`, `sagittarius-a-star`), updates `computeEarthSkyFraming` (`NCP_GALACTIC_UNIT`) and astrometry labels, and regenerates `public/data/`.
2. **Track 02:** [Galaxy Binary Data Contract & Baseline Offline Pipeline (`galaxy-view_02_data-contract-and-baseline-pipeline_20261214`)](../../tracks/galaxy-view_02_data-contract-and-baseline-pipeline_20261214/index.md) *(depends on Track 01)* — Locks the dual-LOD unattenuated `RGBA8` 3D binary shard format (`256×256×24` `x:[-10,26.5]`, `y:[-19,19]` + `128×128×32` `±2.0 kpc`), 1:N-hull `regions.json`, deterministic offline pipeline, CI fixtures, `manifest.json` + `audit:guards` `G-literals` registration, `60 MiB` budget / `<= 1.2 MiB` gzip transfer cap, and client binary repository.
3. **Track 03:** [`/galaxy` Route, 3D Scene & `/galaxy` ↔ `/neighbourhood` Transitions (`galaxy-view_03_route-scene-and-scale-transitions_20261214`)](../../tracks/galaxy-view_03_route-scene-and-scale-transitions_20261214/index.md) *(depends on Track 02)* — Extends `SpatialScale`/`SpatialUnit` (`'galaxy'`, `'kpc'`), adds `MACRO_GALAXY_FRAME` (`id: 'galaxy'`, `minApertureClampDistance: 0.55`), places scale-agnostic hull shaders in `src/components/canvas/materials/`, ports validated `slot 09` rendering at true `1×` Z scale with deterministic adaptive density (`2.0 → 1.5`), and wires `/galaxy` routing, Map breadcrumbs, `Minimap`, `VisorScalePill`, and explicit 3-beat choreography.
4. **Track 04:** [Interactive Galactic Regions, Panels & Search (`galaxy-view_04_regions-panels-and-search_20261214`)](../../tracks/galaxy-view_04_regions-panels-and-search_20261214/index.md) *(depends on Track 03)* — Sphere–ellipsoid aperture overlap feeding `<BodiesPanel scope="galaxy" />` and `SpatialEntityStore`, `<DetailsPanel />` `'galaxy-region'` dossiers, full `'theoretical'` → `'projected'` confidence cutover across types/tokens/UI, and scale-aware Search `structures` routing (`targetView: 'galaxy'`).
5. **Track 05:** [Empirical 3D Tomography Data Upgrade (`galaxy-view_05_empirical-3d-tomography_20261214`)](../../tracks/galaxy-view_05_empirical-3d-tomography_20261214/index.md) *(depends on Tracks 02, 03)* — Locks source formats/streaming downloads in `fetch-sources.ts` and upgrades `scripts/pipeline/galaxyField.ts` to fuse `Vergely`, `Edenhofer`, `Reid`, `Miville-Deschênes`, `Zucker/O'Neill`, and WISE H II surveys into the exact Track 02 binary contract with zero client shader or loader rewrites.
6. **Track 06:** [Neighbourhood-Scale Volumetric ISM & Local Bubble (`FS-016`) (`galaxy-view_06_neighbourhood-ism-and-local-bubble_20261214`)](../../tracks/galaxy-view_06_neighbourhood-ism-and-local-bubble_20261214/index.md) *(depends on Tracks 01, 03)* — Emits `overlays/ism-structures.json`, reuses Track 03's shared hull materials with `pc`-scale fade uniforms in `NeighbourhoodScene.tsx`, decouples ISM overlap from star-count cutoffs, and adds dedicated ISM rows in `<BodiesPanel scope="neighbourhood" />`.
