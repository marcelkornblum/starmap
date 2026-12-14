# Specification: Neighbourhood-Scale Volumetric ISM & Local Bubble (`FS-016`)

## 1. Overview

Deliver graduated backlog item **`FS-016`** (*Volumetric Interstellar Media (ISM), CLIC Clouds & Galactic Structures*) per ratified decision `GV-010` in [`decision-log.md`](../../initiatives/galaxy-view/decision-log.md). Reuse Track 02's scale-agnostic hatched and hachured cartographic hull materials (`src/components/canvas/materials/`) inside `/neighbourhood` (`GalacticScene`) so the `Local Bubble` cavity, Complex of Local Interstellar Clouds (`CLIC`), and surrounding rim molecular/dark cloud complexes share seamless visual continuity across `/galaxy` ↔ `/neighbourhood` and surface dynamically inside `<BodiesPanel scope="neighbourhood" />`.

## 2. Scope

- Neighbourhood-scale volumetric ISM hull layer in `GalacticScene` (`/neighbourhood`) reusing `src/components/canvas/materials/`:
  - Render Neighbourhood structures sourced from `data/seed/galactic-structures.json` (precalculated in Neighbourhood data shards with zero hardcoded entity literals in `src/`):
    - CLIC clouds (`LIC`, `G-Cloud`, `Blue Cloud`, `Aquilae`, `Mic`, `Leo`, `Dor`, `Eri`, `Vela`).
    - `Local Bubble` evacuated cavity.
    - Nearby rim molecular and dark cloud complexes (`Rho Ophiuchi`, `Taurus`, `Coalsack`, `Lupus`, `Chamaeleon`, `Pipe`, `Corona Australis`).
  - Horizontal broken-stroke hachures (`6 × 12px`) for gas/molecular/CLIC clouds and `45°` diagonal hairline hatching (`7px`) for the `Local Bubble` cavity, edge-feathered (`smoothstep(0.10, 0.64, |N·V|)`) with zero rim outlines and 3D spherical `CartographicInstrument` scoping (`16%` outer whisper ghosts).
- Volumetric 3D sphere–sphere intersection in `neighbourhoodBodiesExtractor.ts`:
  - Evaluate `distance(instrumentCentre, cloudCentre) <= R_aperture + R_cloud` against the live 3D `CartographicInstrument` sphere (`focusPoint`, `apertureRadius` in parsecs) so intersecting clouds and cavities become `'active'` and surface in `<BodiesPanel scope="neighbourhood" />`.
- Cross-scale visual continuity verification across `/galaxy` ↔ `/neighbourhood` for the `Local Bubble` cavity (`~300 pc` / `~0.3 kpc` around Sol at `[0, 0, 0]`).

## 3. Out of Scope

- Rewriting or duplicating Track 02's shader code outside `src/components/canvas/materials/`.
- Hardcoding any CLIC, Local Bubble, or molecular cloud names, positions, or radii in `src/`.
- Empirical kiloparsec 3D tomography pipeline changes (Track 04).

## 4. Functional Requirements

### 4.1 Shared Material Reuse & Neighbourhood ISM Layer
- `GalacticScene` renders analytical ellipsoid/sphere meshes for Neighbourhood ISM structures from decoded shard records using Track 02's `src/components/canvas/materials/` shaders and `useThreeTokenStore` tokens.
- Gas/molecular/CLIC clouds render with staggered horizontal broken-stroke hachures (`6 × 12px`); the `Local Bubble` cavity renders with `45°` diagonal hairline hatching (`7px`).
- All non-interactive volume hull meshes pass `raycast={NOOP_RAYCAST}`, allocate zero objects in `useFrame`, and dispose geometries/materials cleanly on unmount.

### 4.2 Volumetric Sphere–Sphere Intersection (`neighbourhoodBodiesExtractor.ts`)
- Replace or extend structure extraction in `neighbourhoodBodiesExtractor.ts` with 3D Euclidean sphere–sphere intersection: `distance(instrumentCentre, cloudCentre) <= R_aperture + R_cloud`.
- Overlapping ISM clouds and cavities become `'active'` inside `<BodiesPanel scope="neighbourhood" />` as the user pans, orbits, or zooms the `CartographicInstrument` in `/neighbourhood`.

### 4.3 Continuous `/galaxy` ↔ `/neighbourhood` Local Bubble Handoff
- Anchor the `Local Bubble` geometry consistently around Sol (`[0, 0, 0]`) in both `kpc` (`/galaxy`) and `pc` (`/neighbourhood`) coordinates so diving from `/galaxy` into `/neighbourhood` maintains visual continuity of the cavity symbology.

## 5. Non-Functional Requirements

- **Zero shader duplication (`GV-010`)**: All hatched/hachured hull shaders live exclusively in `src/components/canvas/materials/` and are shared across `/galaxy` and `/neighbourhood`.
- **Zero hardcoded entity literals (`audit:guards`)**: Every CLIC cloud, Local Bubble, and rim molecular cloud attribute comes from `data/seed/galactic-structures.json` via the build-time data pipeline.
- **R3F & UI guardrails (`audit:r3f`, `audit:ui`)**: Zero per-frame allocations in `useFrame`, complete GPU disposal, CSS Modules only, and 1:1 colocated tests.

## 6. Acceptance Criteria

1. `/neighbourhood` (`GalacticScene`) renders the `Local Bubble` cavity (`45°` hatching) and CLIC / rim molecular clouds (horizontal hachures) using `src/components/canvas/materials/` with zero rim outlines and dynamic 3D `CartographicInstrument` scoping.
2. `neighbourhoodBodiesExtractor.ts` activates intersecting clouds/cavities via `distance(instrumentCentre, cloudCentre) <= R_aperture + R_cloud` and surfaces them in `<BodiesPanel scope="neighbourhood" />`.
3. Visual continuity of the `Local Bubble` cavity holds across `/galaxy` ↔ `/neighbourhood` transitions, with zero hardcoded literals in `src/`.
4. `npm run check` (`lint`, `typecheck`, `audit:guards`, `audit:ui`, `audit:r3f`, `audit:budgets`), `npm run build`, `npm run audit:bundle`, `npm run test:coverage`, and 5-viewport `npm run capture:views` visual review on `/neighbourhood` (plus `/galaxy` handoff comparison) all pass.
