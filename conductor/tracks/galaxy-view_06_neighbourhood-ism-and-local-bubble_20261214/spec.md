# Specification: Neighbourhood-Scale Volumetric ISM & Local Bubble (`FS-016`)

## 1. Overview

Deliver graduated backlog item **`FS-016`** (*Volumetric Interstellar Media (ISM), CLIC Clouds & Galactic Structures*) per ratified decisions `GV-010` and `GV-011` in [`decision-log.md`](../../initiatives/galaxy-view/decision-log.md). Emit a compact `overlays/ism-structures.json` shard in Track 01's Heliocentric Galactic J2000 XYZ frame, reuse Track 03's scale-agnostic hatched and hachured cartographic hull shader factories (`src/components/canvas/materials/`) inside `src/components/canvas/scenes/NeighbourhoodScene.tsx` (hosted by lazy wrapper `src/components/canvas/scenes/GalacticSceneEntry.tsx`) with `pc`-scale fade uniforms, decouple ISM aperture evaluation from stellar `useActiveStarsStore` cutoff clearing (`40/60/96`), and surface active ISM clouds and cavities through a dedicated non-stellar ISM row component inside `<BodiesPanel scope="neighbourhood" />`.

## 2. Scope

- **Compact ISM Overlay Shard (`public/data/overlays/ism-structures.json`)**:
  - Precalculate and emit `overlays/ism-structures.json` in the offline build pipeline (and compact deterministic shards in `scripts/build-fixture-data.ts`) from `data/seed/galactic-structures.json` in Track 01's Heliocentric Galactic J2000 `pc` frame (`GV-011`).
  - Carry `id`, `slug`, `name`, `kind` / `type`, `positionPc`, `radiusPc`, `semiAxesPc`, `yawDeg`, and `confidence` with zero hardcoded entity literals in `src/`.
  - Register `overlays` in `SHARD_SUBDIRS` (`scripts/pipeline/dataManifestWriter.ts`) so `overlays/ism-structures.*.json` is content-hashed in `public/data/manifest.json` and passes `audit:budgets`, while explicitly keeping ISM overlay structures out of `search/startup.json` to protect `maxStartupSearchBytes` (`1,572,864` B).
- **Neighbourhood ISM Hull Layer in `NeighbourhoodScene.tsx` (`GalacticSceneEntry.tsx`)**:
  - Consume Track 03's shared cartographic hull shader factories (`src/components/canvas/materials/`) using `useThreeTokenStore` colour tokens:
    - CLIC clouds (`LIC`, `G-Cloud`, `Blue Cloud`, `Aquilae`, `Mic`, `Leo`, `Dor`, `Eri`, `Vela`) and nearby rim molecular/dark cloud complexes (`Rho Ophiuchi`, `Taurus`, `Coalsack`, `Lupus`, `Chamaeleon`, `Pipe`, `Corona Australis`) rendered with staggered horizontal broken-stroke hachures (`6 × 12px`).
    - `Local Bubble` evacuated cavity rendered with `45°` diagonal hairline hatching (`7px`).
  - Edge-feathered (`smoothstep(0.10, 0.64, |N·V|)`) with zero rim outlines, 3D spherical `CartographicInstrument` scoping (`16%` outer whisper ghosts), and `pc`-scale `uNearFadeRange` (`vec2`) and `uZoomFadeRange` (`vec2`) uniforms calibrated so the `Local Bubble` (`95+ pc`) remains clearly visible inside `/neighbourhood`'s `28 pc` default landing distance.
  - Full `audit:r3f` compliance: `raycast={NOOP_RAYCAST}` on non-interactive volume hull meshes, zero per-frame allocations in `useFrame`, and colocated `useEffect` `.dispose()` cleanup on geometries and materials.
- **Decoupled Volumetric 3D Sphere–Sphere Aperture Evaluation**:
  - Decouple ISM aperture evaluation from `useActiveStarsStore` star-count cutoff clearing (`40/60/96` via `getApertureActiveCutoffForViewportWidth`) inside `src/components/canvas/entity/ApertureEvaluator.tsx` and `src/services/details/neighbourhoodBodiesExtractor.ts`.
  - Evaluate volumetric 3D sphere–sphere intersection (`distance(instrumentCentre, cloudCentre) <= R_aperture + R_cloud` in `pc`) against the live 3D `CartographicInstrument` sphere (`focusPoint`, `apertureRadius`) so overlapping clouds and cavities stay `'active'` regardless of stellar density.
- **Dedicated Non-Stellar ISM Row Component in `<BodiesPanel scope="neighbourhood" />`**:
  - Add a dedicated non-stellar ISM row component (e.g. `BodiesNeighbourhoodIsmRow` with mandatory 4-file component quad: `.tsx`, `.module.css`, `.stories.tsx`, `.test.tsx`) inside `src/components/domain/BodiesPanel/BodiesPanel.tsx` (`scope="neighbourhood"`), consuming Tier 1 Interface Primitives, regulated badges, structured `{ value, unit: 'pc' }` quantities, CSS Modules, and semantic tokens.
- **Cross-Scale Continuity Verification**:
  - Verify continuous, twist-free `Local Bubble` alignment across `/galaxy` ↔ `/neighbourhood` transitions enabled by Track 01's Heliocentric Galactic J2000 XYZ alignment (`GV-011`).

## 3. Out of Scope

- Rewriting or duplicating Track 03's shader code outside `src/components/canvas/materials/`.
- Hardcoding any CLIC, Local Bubble, or molecular cloud names, positions, radii, or orientations in `src/`.
- Injecting ISM overlay catalogues into `search/startup.json`.
- Empirical kiloparsec 3D tomography pipeline changes (Track 05).

## 4. Functional Requirements

### 4.1 `overlays/ism-structures.json` Shard & Manifest Registration
- Emit `overlays/ism-structures.json` during `npm run data:build` and `npm run data:fixture` carrying Track 01 Heliocentric Galactic-frame `radiusPc`, `semiAxesPc`, and `yawDeg` for every Neighbourhood ISM cloud and cavity.
- Register `'overlays'` in `SHARD_SUBDIRS` (`scripts/pipeline/dataManifestWriter.ts`) without adding ISM records to `search/startup.json`, keeping `maxStartupSearchBytes` intact.
- Load `overlays/ism-structures.json` lazily via `manifest.json` with promise deduplication for `NeighbourhoodScene.tsx` and `neighbourhoodBodiesExtractor.ts`.

### 4.2 Shared Material Reuse & `pc`-Scale Uniforms in `NeighbourhoodScene.tsx`
- `src/components/canvas/scenes/NeighbourhoodScene.tsx` (wrapped lazily by `src/components/canvas/scenes/GalacticSceneEntry.tsx`) renders analytical ellipsoid/sphere meshes from `overlays/ism-structures.json` using Track 03's `src/components/canvas/materials/` shader factories and `useThreeTokenStore` tokens.
- Supply `pc`-scale `uNearFadeRange` (`vec2`) and `uZoomFadeRange` (`vec2`) uniforms so the `Local Bubble` (`95+ pc`) does not fade out inside `/neighbourhood`'s `28 pc` default landing distance (`STANDARD_CAMERA_DISTANCES.galactic`).
- Pass `raycast={NOOP_RAYCAST}` on non-interactive volume hulls, allocate zero objects inside `useFrame`, and dispose all geometries/materials in colocated `useEffect` cleanup functions (`audit:r3f`).

### 4.3 Decoupled Volumetric Sphere–Sphere Intersection
- Decouple ISM aperture evaluation from `useActiveStarsStore` star-count cutoff clearing (`40/60/96`) in both `src/components/canvas/entity/ApertureEvaluator.tsx` and `src/services/details/neighbourhoodBodiesExtractor.ts`.
- Compute 3D Euclidean sphere–sphere intersection (`distance(instrumentCentre, cloudCentre) <= R_aperture + R_cloud`) with zero per-frame allocations so intersecting ISM clouds and cavities remain `'active'` in `<BodiesPanel scope="neighbourhood" />` even in dense stellar fields.

### 4.4 Dedicated Non-Stellar ISM Row Component (`<BodiesPanel scope="neighbourhood" />`)
- Render overlapping ISM clouds and cavities inside `src/components/domain/BodiesPanel/BodiesPanel.tsx` (`scope="neighbourhood"`) via a dedicated non-stellar ISM row component featuring its mandatory 4-file component quad (`.tsx`, `.module.css`, `.stories.tsx`, `.test.tsx`), Tier 1 Interface Primitives, regulated confidence/classification badges, and structured `{ value, unit: 'pc' }` distance/extent quantities.

### 4.5 Continuous, Twist-Free `/galaxy` ↔ `/neighbourhood` Local Bubble Alignment
- Verify that Track 01's Heliocentric Galactic J2000 XYZ coordinates (`GV-011`) align the `Local Bubble` cavity centre, semi-axes, and yaw identically across `/galaxy` (`kpc`) and `/neighbourhood` (`pc`), yielding a continuous, twist-free zoom handoff across Sol (`[0, 0, 0]`).

## 5. Non-Functional Requirements

- **Zero shader duplication (`GV-010`)**: All hatched/hachured hull shaders live exclusively in `src/components/canvas/materials/` and are shared across `/galaxy` and `/neighbourhood`.
- **Zero hardcoded entity literals (`audit:guards`)**: Every CLIC cloud, Local Bubble, and rim molecular cloud attribute comes from `data/seed/galactic-structures.json` via `overlays/ism-structures.json`.
- **R3F & UI guardrails (`audit:r3f`, `audit:ui`)**: Zero per-frame allocations in `useFrame`, colocated `useEffect` `.dispose()` cleanup, mandatory 4-file component quad, CSS Modules only, semantic tokens only, zero inline styles, zero dynamic `className` concatenation, and `@testing-library/react` in `jsdom`.
- **Budget & startup payload protection (`audit:budgets`)**: `overlays/ism-structures.json` is registered in `SHARD_SUBDIRS` with zero orphan files and `search/startup.json` remains strictly within `maxStartupSearchBytes` (`1,572,864` B).

## 6. Acceptance Criteria

1. `npm run data:build` and `npm run data:fixture` emit `overlays/ism-structures.*.json` registered via `SHARD_SUBDIRS` in `public/data/manifest.json` with Heliocentric Galactic `radiusPc`, `semiAxesPc`, and `yawDeg`, keeping `search/startup.json` within `maxStartupSearchBytes`.
2. `src/components/canvas/scenes/NeighbourhoodScene.tsx` (hosted by `GalacticSceneEntry.tsx`) renders the `Local Bubble` cavity (`45°` hatching) and CLIC / rim molecular clouds (horizontal hachures) via Track 03's `src/components/canvas/materials/` factories with `pc`-scale `uNearFadeRange` (`vec2`) and `uZoomFadeRange` (`vec2`) uniforms so the `95+ pc` Local Bubble stays visible at `/neighbourhood`'s `28 pc` default landing distance, respecting colocated `useEffect` `.dispose()` rules.
3. ISM aperture evaluation is decoupled from `useActiveStarsStore` star-count cutoff clearing (`40/60/96`); `ApertureEvaluator.tsx` and `neighbourhoodBodiesExtractor.ts` activate overlapping ISM structures via `distance(instrumentCentre, cloudCentre) <= R_aperture + R_cloud` and surface them via a dedicated 4-file-quad non-stellar ISM row component inside `<BodiesPanel scope="neighbourhood" />`.
4. Continuous, twist-free `Local Bubble` alignment holds across `/galaxy` ↔ `/neighbourhood` transitions (`GV-011`), with zero hardcoded entity literals in `src/`.
5. `npm run check` (`lint`, `typecheck`, `audit:guards`, `audit:ui`, `audit:r3f`, `audit:budgets`), `npm run build`, `npm run audit:bundle`, `npm run test:coverage`, and 5-viewport `npm run capture:views` visual review on `/neighbourhood` and `/galaxy` all pass.
