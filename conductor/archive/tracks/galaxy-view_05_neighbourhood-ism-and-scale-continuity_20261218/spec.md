# Specification: `/neighbourhood` Volumetric ISM, Local Bubble Mesh & Scale Continuity (`FS-016`)

## 1. Overview

Track 05 graduates **Volumetric Interstellar Media (ISM), CLIC Clouds & Galactic Structures (`FS-016`)** into `/neighbourhood` (`NeighbourhoodScene.tsx`) per decisions `GV-001`, `GV-002`, `GV-003`, `GV-008`, `GV-010`, and `GV-011` in [`decision-log.md`](../../initiatives/galaxy-view/decision-log.md).

`NeighbourhoodScene.tsx` streams the `LOD 2` (`250×250×250 pc` tiles covering `<= 500 pc`) spatial binary tiles (`public/data/galaxy/shards/tile_2_<ix>_<iy>_<iz>.<hash>.bin`) indexed by `public/data/galaxy/shards/index.<hash>.json` generated in Track 02 directly, converts `kpc` coordinates and extents to `pc` (`× 1000`) at tile buffer upload, renders cavity shells and gas clouds through Track 03's shared `CartographicHullMaterial` (`cartographicHullMaterial`) with parsec-calibrated fade ramps, and integrates active ISM entities into `/neighbourhood` aperture evaluation under the shared `deviceTierService` `activeCutoff` (`40 / 60 / 96`). Zero separate `overlays/ism-structures.json` dataset or duplicate hull shader exists.

## 2. Scope

- **Zero Duplicate Schema (`LOD 2` Binary Tile Consumption):**
  - Stream `public/data/galaxy/shards/tile_2_<ix>_<iy>_<iz>.<hash>.bin` (`tile_2_*.bin`, `250×250×250 pc` cells spanning the `<= 500 pc` horizon) into `NeighbourhoodScene.tsx` using Track 03's spatial tile loader and cache (`index.<hash>.json`).
  - Datasets represented inside `LOD 2` tiles:
    - O'Neill et al. (2024) 3D triangulated Local Bubble and Local Chimney shell mesh.
    - Redfield & Linsky (2008) 15 Local Interstellar Cloud (CLIC) envelopes within `15 pc`.
    - Cahlon et al. (2023) parsec-scale 3D segmented molecular clouds.
    - Zucker et al. (2020) local molecular cloud complexes (`Taurus`, `Perseus`, `Orion`, `Chamaeleon`, `Lupus`, `Ophiuchus`).
    - Konietzka et al. (2024) local Radcliffe Wave spine and cloud segments.
    - Vergely et al. (2022) and Edenhofer et al. (2024) local 3D dust and cavity isosurfaces.
  - Convert `kpc` tile origins, vertex coordinates, bounding extents, and ellipsoid semi-axes to `pc` (`× 1000`) at tile decode / GPU buffer upload time.
- **Shared `cartographicHullMaterial` & Parsec Fade Calibration:**
  - Coalesce resident `LOD 2` tiles into merged indexed cavity shell mesh(es) (`45°` diagonal cavity hatching) and `THREE.InstancedMesh` cloud hachures (staggered horizontal broken-stroke hachures) within a `<= 4` total scene hull draw-call budget across resident `LOD 2` tiles, with `raycast={NOOP_RAYCAST}` and deterministic `.dispose()` on tile eviction and unmount.
  - Calibrate `uNearFadeRange` and `uZoomFadeRange` in parsecs so the `~100–300 pc` Local Bubble shell remains legible at `/neighbourhood`'s `28 pc` landing pose (`STANDARD_CAMERA_DISTANCES.galactic`) and aligns twist-free across `100 pc -> 500 pc -> 0.55 kpc` `/galaxy` handoffs.
- **Aperture Integration, `<BodiesPanel scope="neighbourhood" />` & `<DetailsPanel />`:**
  - Integrate active `LOD 2` ISM entities into `/neighbourhood` aperture evaluation (`ApertureEvaluator.tsx`, `galacticAperture.ts`, `neighbourhoodEntityMerge.ts`) gated by the shared `deviceTierService` `activeCutoff` (`40` Mobile / `60` Tablet / `96` Desktop, scaled by `runtimeCutoffMultiplier`).
  - Expose interactive 3D `<CelestialEntity>` anchors, `<BodiesPanel scope="neighbourhood" />` ISM rows (`neighbourhoodBodiesExtractor.ts`), and `<DetailsPanel />` dossiers resolved via `details/structures/<0..z>.json` (via `details/routing.json` and `manifest.json`-mapped hashed buckets).

## 3. Out of Scope

- Separate `overlays/ism-structures.json` pipeline generation or runtime JSON loaders (excluded by `GV-010` single-source contract).
- Global `'theoretical'` → `'projected'` confidence cutover and `/galaxy` search/panel features (Track 04).
- Frame-time Playwright baselines, `e2e/galaxy-view.spec.ts`, and `docs/reference/` / `docs/architecture/` updates (Track 06).

## 4. Functional Requirements

### 4.1 `LOD 2` Binary Tile Streaming & `kpc` → `pc` Upload Transform
- Query Track 03's tile index for `LOD 2` (`<= 500 pc`) tiles intersecting the active `GALACTIC_FRAME` camera aperture in `NeighbourhoodScene.tsx`, respecting `deviceTierService` GPU upload and buffer budgets (`maxGpuUploadsPerFrame`, `lruCacheMaxSectors`).
- Convert decoded `LOD 2` geometry and entity metadata from Heliocentric Galactic `kpc` to `pc` (`× 1000`) at buffer upload time:

```text
// Non-binding exemplar: kpc -> pc tile upload scaling
const PC_PER_KPC = 1000;
positionPc[i] = positionKpc[i] * PC_PER_KPC;
semiAxisPc[j] = semiAxisKpc[j] * PC_PER_KPC;
boundsRadiusPc = boundsRadiusKpc * PC_PER_KPC;
```

- Maintain exact Heliocentric Galactic J2000 XYZ orientation (`+X` → `Sgr A*`, `+Y` → `l = 90°`, `+Z` → NGP) established in Track 01 so Local Bubble walls, CLIC clouds, and Radcliffe Wave filaments align twist-free across `100 pc -> 500 pc -> 0.55 kpc` transitions between `/neighbourhood` and `/galaxy`.

### 4.2 Shared `cartographicHullMaterial` & Parsec-Calibrated Fade Uniforms
- Mount coalesced ISM hulls inside `NeighbourhoodScene.tsx` using Track 03's scale-agnostic `cartographicHullMaterial` (`src/components/canvas/materials/`), staying within a `<= 4` total scene hull draw-call budget across resident `LOD 2` tiles:
  - **Merged indexed triangle mesh(es)** across resident `LOD 2` tiles for triangulated shell surfaces (`O'Neill 2024` Local Bubble / Local Chimney cavities rendered with `45°` diagonal hairline hatching, `edgeFeather = smoothstep(0.10, 0.64, |N·V|)`, `4%` interior wash, zero rim outlines).
  - **`THREE.InstancedMesh` batch(es)** across resident `LOD 2` tiles for analytical 3D ellipsoid gas/molecular clouds (`Redfield & Linsky 2008` CLIC clouds, `Cahlon 2023`, `Zucker 2020`, `Konietzka 2024` rendered with `6 × 12px` staggered horizontal broken-stroke hachures, `5%` interior wash, `0.54` hachure alpha).
- Calibrate uniform ranges specifically for `GALACTIC_FRAME` parsec distances (`5–500 pc`):
  - `uNearFadeRange`: fades geometry smoothly near the camera clipping plane without extinguishing the `~100–300 pc` Local Bubble wall at the `28 pc` landing pose.
  - `uZoomFadeRange`: ramps sub-15 pc CLIC cloud opacity smoothly during close inspection near Sol while keeping macro cavity hulls balanced up to `500 pc` and matching `/galaxy` handoff density at `0.55 kpc`.
  - `uFocusTarget` and `uApertureRadius`: mutated in place inside `useFrame` from `SpatialFrameProvider` (`CartographicInstrument` 3D sphere in `pc`), attenuating outside-aperture hull patterns to `16%` ghost opacity.
- Set `raycast={NOOP_RAYCAST}` on all hull meshes and instanced meshes, update uniforms strictly via pre-allocated refs in `useFrame` (zero heap allocations), and invoke explicit `.dispose()` on every `BufferGeometry` and `ShaderMaterial` instance upon tile eviction or scene unmount.

### 4.3 `/neighbourhood` Aperture Integration, `<BodiesPanel />` & `<DetailsPanel />`
- Register active `LOD 2` ISM entities (converted to `pc`) into `/neighbourhood`'s spatial aperture evaluator (`ApertureEvaluator.tsx`, `galacticAperture.ts`, `neighbourhoodEntityMerge.ts`):
  - Intersect each `LOD 2` ISM entity's `pc`-scaled bounding sphere / oriented ellipsoid / shell AABB against the live 3D `CartographicInstrument` sphere (`focusPoint`, `apertureRadius` in `pc`).
  - Rank intersecting ISM candidates deterministically (angular prominence / proximity with landmark weighting) and gate interactive `<CelestialEntity>` anchors and active aperture membership under the unified `deviceTierService` `activeCutoff` (`40` Mobile / `60` Tablet / `96` Desktop scaled by `runtimeCutoffMultiplier`).
  - Keep active ISM aperture evaluation decoupled from dense star-count cutoff suppression so the Local Bubble and intersecting ISM clouds remain inspectable across `28–500 pc` camera distances while respecting the `activeCutoff` cap.
- Feed 3D `<CelestialEntity>` anchors (using canonical `ism` / `nebula` / `supernova-remnant` reticle classifications) and `<BodiesPanel scope="neighbourhood" />` (`src/services/details/neighbourhoodBodiesExtractor.ts` + `src/components/domain/BodiesPanel/`) in lockstep with bidirectional hover, selection, and focus state in `SpatialEntityStore`.
- Resolve focused `LOD 2` ISM structures in `<DetailsPanel />` via lazy `public/data/details/structures/<0..z>.json` shards (via `details/routing.json` and `manifest.json`-mapped hashed buckets in `detailsRepository.ts`), displaying structure classification, `pc` dimensions/extent, heliocentric distance, survey citations, confidence indicator, and `Centre on map`.

## 5. Non-Functional Requirements

- **Draw-Call Discipline:** Coalesce resident `LOD 2` tile cavity shell geometry and `THREE.InstancedMesh` cloud hachures into a `<= 4` total scene hull draw-call budget across resident `LOD 2` tiles.
- **Zero-Allocation Render Loop & GPU Disposal:** Zero allocations inside `useFrame`; explicit `.dispose()` on every dynamically created geometry/material on tile eviction and unmount (`npm run audit:r3f` passes with zero errors).
- **Single Data Contract:** Zero `overlays/ism-structures.json` files or duplicate JSON fetches; `LOD 2` binary shards and `details/structures/<0..z>.json` (via `details/routing.json`) remain the sole sources.
- **Guardrails & Accessibility:** Zero hardcoded structure names/IDs in `src/` (`G-literals`), full component quads and semantic tokens (`npm run audit:ui` passes with zero errors), and zero `renderToString` usage in tests.

## 6. Acceptance Criteria

1. `NeighbourhoodScene.tsx` streams `public/data/galaxy/shards/tile_2_*.bin` tiles, scales coordinates and extents `× 1000` (`kpc` → `pc`) at buffer upload, and renders 0 duplicate `overlays/ism-structures.json` assets.
2. Resident `LOD 2` tiles render within the coalesced `<= 4` total scene hull draw-call budget (Local Bubble / Chimney `45°` hatched shells and CLIC / Cahlon / Zucker / Radcliffe Wave hachured `THREE.InstancedMesh` clouds) with `raycast={NOOP_RAYCAST}`, deterministic `.dispose()`, and `pc`-calibrated `uNearFadeRange` and `uZoomFadeRange` verified at `28 pc`, `100 pc`, and `500 pc`.
3. `LOD 2` ISM shells and clouds align twist-free in Heliocentric Galactic J2000 coordinates across the `100 pc -> 500 pc -> 0.55 kpc` boundary between `/neighbourhood` and `/galaxy`.
4. `/neighbourhood` aperture evaluation integrates active `LOD 2` ISM entities under the shared `deviceTierService` `activeCutoff` (`40 / 60 / 96`), driving `<CelestialEntity>` anchors, `<BodiesPanel scope="neighbourhood" />` ISM entries, and `<DetailsPanel />` dossiers resolved via `details/structures/<0..z>.json` (via `details/routing.json`).
5. `npm run check`, `npm run build`, `npm run audit:bundle`, and `npm run test:coverage` pass with zero errors.
