# Initiative: Galaxy View (`galaxy-view`)

> [!IMPORTANT]
> **Status: Scaffolded / Pre-Specification — Do Not Implement Yet.**  
> This initiative captures the validated visual prototype brief and astronomical data feasibility research from the `poc/galaxy-view` exploration branch (`commit 5cf15317`). All implementation tracks under this initiative are placeholders and **require a dedicated specification and atomic decision-alignment pass before any production code is written**.

## Overview

Introduce a continuous kiloparsec-scale **Milky Way Galaxy View** (`/galaxy`, `~0.55–95 kpc`) above Neighbourhood View (`/neighbourhood`, `≤ 100 pc`), completing Starmap's four-scale hierarchy (`Galaxy` → `Neighbourhood` → `System` → `Planet`).

Rather than rendering raw individual stars at kiloparsec scales, Galaxy View represents macro stellar density, dense molecular/gas clouds, and evacuated superbubble cavities using distinct **Ordnance Survey-inspired, perspective-invariant screen-space cartographic shading** scoped dynamically to the live 3D spherical bounds of the `CartographicInstrument`.

---

## Initiative Artefacts

- [Visual & Shader Brief](./visual-brief.md) — Verified cartographic symbology (halftone stippled stellar disc, horizontal cloud hachures, `45°` hatched cavities), anti-Moiré invariants, and dynamic 3D spherical instrument scoping (`poc/galaxy-view` `5cf15317`, slot `09`).
- [Data Feasibility & Pipeline Architecture Report](./data-feasibility.md) — Two-regime astronomical data fusion plan (`≤ 5 kpc` empirical 3D dust/cavity tomography + `5–25 kpc` VLBI maser/CO/WISE/Besançon synthesis) and offline client payload budgets.
- [Decision Log](./decision-log.md) — Exploratory visual decisions carried from the PoC and the open specification decisions that must be ratified before implementation.
- [Product Backlog](../../backlog.md) — Authoritative backlog (from which **Zoomed-Out Macro Density View** graduated).

---

## Track Breakdown

1. **Track 01 (Placeholder — Needs Specification):** [Macro Galaxy View (`galaxy-view_01_macro-galaxy-view_20261214`)](../../tracks/galaxy-view_01_macro-galaxy-view_20261214/index.md) — Graduated from `conductor/backlog.md` (*Zoomed-Out Macro Density View*). Requires full specification of data pipeline contracts, `/galaxy` ↔ `/neighbourhood` transitions, UI panels/dossiers, and confidence tiers before planning or coding.
