# Specification: Macro Galaxy View (Placeholder)

> [!WARNING]
> **DO NOT IMPLEMENT FROM THIS PLACEHOLDER.**  
> This document records the graduated backlog intent and links the validated PoC visual brief and data feasibility report. Before authoring `plan.md` or writing production code, run a formal atomic specification pass with the user to resolve every open decision below.

## 1. Graduated Scope (from `conductor/backlog.md`)

Introduce a macro scale level (`/galaxy`, kiloparsec scale) above Neighbourhood View (`/neighbourhood`, `≤ 100 pc`) that renders precalculated spatial stellar-density fields, dense gas/molecular clouds, and evacuated superbubble cavities rather than discrete per-system dots and reticles.

## 2. Validated Exploratory Inputs

- **Visual & Shader Direction**: [Visual & Shader Brief](../../initiatives/galaxy-view/visual-brief.md) (`poc/galaxy-view`, commit `5cf15317`, slot `09 · OS Carto: Stipple + Hatched Hulls`) — screen-space halftone stipple for the stellar disc, horizontal broken-stroke hachures for gas clouds, `45°` diagonal hatching for bubble cavities, anti-Moiré invariants, and dynamic 3D spherical `CartographicInstrument` scoping.
- **Data & Pipeline Research**: [Data Feasibility & Pipeline Architecture Report](../../initiatives/galaxy-view/data-feasibility.md) — two-regime offline fusion (`≤ 5 kpc` empirical 3D dust/cavity tomography + `5–25 kpc` VLBI maser/CO/WISE/Besançon synthesis) with binary client shards.

## 3. Required Specification Pass Before Implementation

The following areas are **unspecified** and must be ratified in [`decision-log.md`](../../initiatives/galaxy-view/decision-log.md) before moving this track out of `placeholder` status:

1. **Data Pipeline & Binary Shard Contracts**: Final selection of Phase 1 upstream catalogues (`Vergely`, `Edenhofer`, `Reid`, `Miville-Deschênes`, `Zucker/O'Neill`), offline build integration in `scripts/build-data.ts`, and client payload/caching budgets.
2. **Routing, Scale Transitions & Navigation Chrome**: `/galaxy` ↔ `/neighbourhood` handoff mechanics, Breadcrumb & Minimap `kpc` formatting, camera presets, and entry points from Map/Discover/Guide.
3. **Interactive Regions, Panels & Search**: Region selection/focus contracts, `<BodiesPanel />` and `<DetailsPanel />` telemetry layouts, confidence tier surfacing (`confirmed` / `candidate` / `projected`), and Search integration.
4. **HUD Controls & Vertical Scale (`Z Exaggeration`)**: Which visual toggles or vertical-scale controls (if any) are exposed in production vs fixed defaults.
5. **Boundary with `FS-016` (Neighbourhood-Scale ISM)**: Confirm whether Neighbourhood-scale CLIC clouds and Local Bubble rendering share these shader primitives or stay in a separate follow-on track.
