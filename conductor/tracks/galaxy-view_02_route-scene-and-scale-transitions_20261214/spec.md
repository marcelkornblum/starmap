# Specification: `/galaxy` Route, 3D Scene & `/galaxy` ↔ `/neighbourhood` Transitions

## 1. Overview

Deliver the navigable `/galaxy` route (`~0.55–95 kpc`), the kiloparsec-scale Ordnance Survey cartographic 3D scene consuming Track 01's precalculated binary shards, scale-agnostic shared hull shader primitives, Map breadcrumbs, `kpc` HUD telemetry, and explicit 3-beat `/galaxy` ↔ `/neighbourhood` transitions per ratified decisions `GV-001`, `GV-002`, `GV-003`, `GV-006`, `GV-007`, `GV-009`, and `GV-010` in [`decision-log.md`](../../initiatives/galaxy-view/decision-log.md).

## 2. Scope

- Spatial type and reference-frame extensions:
  - `SpatialUnit` (`'kpc' | 'pc' | 'AU' | 'km'`) in `src/types/spatial.ts`.
  - `SpatialScale` (`'galaxy' | 'neighbourhood' | 'system' | 'planet'`) in `src/utils/referenceFrameOrientation.ts`.
  - `MACRO_GALAXY_FRAME` in `src/config/referenceFrames.ts` (`0.55–95 kpc` range, heliocentric `GALACTIC_FRAME` axes).
  - `SpatialFrameProvider.tsx` minimum aperture clamp `Math.min(3.5, frame.camera.minDistance)` (`GV-003`).
- Scale-agnostic cartographic hull shader primitives in `src/components/canvas/materials/` (`GV-010`):
  - Staggered horizontal broken-stroke cloud hachures (`6 × 12px` integer CSS-pixel pitch).
  - `45°` diagonal cavity hairline hatching (`7px` integer CSS-pixel pitch).
  - Grazing-silhouette edge feathering (`smoothstep(0.10, 0.64, |N·V|)`) with zero rim outlines.
  - 3D spherical `CartographicInstrument` aperture scoping (`length(worldPos - focusPoint) <= apertureRadius`), attenuating exterior hulls to `16%` whisper ghosts.
- Ported `slot 09` 3D scene layers:
  - `RelativeVolumetricLayer`: dual `Data3DTexture` raymarch (`disc-density.bin` + `local-cavity-density.bin`) at true `1×` vertical metric scale (`uZExag = 1.0`), `8 × 6px` staggered halftone stipple, continuous raymarch density (zero `floor(rawD * 7)` quantisation), adaptive density gain (`2.0` baseline smoothly damping down to `1.5` when the 3D instrument aperture is densely filled), `uBaselineDensity` via zero-allocation `sampleGalaxyFieldTrilinear()`, zero dead `bandContrast` uniform, and zero PoC HUD debug controls (`GV-009`).
  - `OuterGalaxyContourLayer`: dual `Z=0` midplane `DataTexture` slices extracted directly via `extractMidplaneSlice()`, discarded inside the 3D instrument sphere and projecting `4` hairline `fwidth`-anti-aliased density isolines, cavity contour, and stepped fill outside.
  - `SoftFeatureHullsLayer`: merged smooth `SphereGeometry(1, 32, 20)` analytical ellipsoid primitives (`0.92×` clouds, `0.92×` XY / `0.55×` Z bubbles, rotated by `yawDeg`) driven by `regions.json` and `src/components/canvas/materials/`.
  - `GalaxyCameraController` (clamped `0.55–95 kpc` orbit/pan/zoom with `CanvasClampGlow` feedback and preset viewpoint support) and lazy `GalaxySceneEntry`.
- Routing, shell, and explicit cross-scale transitions (`GV-006`, `GV-007`):
  - Wire `/galaxy` across `src/router/index.ts`, `spatialRoute.ts`, `consoleDockHelpers.ts`, `useCanvasStageStore.ts`, `CanvasWebGLHost.tsx`, `CanvasLayerStageContent.tsx`, `scalePreloader.ts`, and lazy `GalaxyView.tsx`.
  - Map breadcrumbs (`Galaxy → Neighbourhood → System → Planet`); cold-load Map default remains `/neighbourhood` while `lastMapHref` persists `/galaxy` once visited (`isSpatialMapPath` recognises `/galaxy`); `Discover` remains rooted at Neighbourhood.
  - `kpc` unit formatting and scale-range support in `Minimap` and `VisorScalePill`.
  - Explicit 3-beat `CrossScaleStageHost` choreography: clicking the `Galaxy` breadcrumb zooms out to `/galaxy` centred on Sol / Solar Quadrant, and double-clicking the Sol landmark (`[0, 0, 0]`) dives into `/neighbourhood`. Scroll-zoom remains strictly clamped at `0.55–95 kpc` / `5–500 pc` with `CanvasClampGlow`.

## 3. Out of Scope

- `<BodiesPanel scope="galaxy" />` sphere–ellipsoid listing, `<DetailsPanel />` macro dossiers, `Badge.module.css` `'theoretical'`/`'projected'` alignment, and Search `structures` indexing (Track 03).
- Empirical 3D dust/maser/CO/H II catalogue fusion in `scripts/pipeline/galaxyField.ts` (Track 04).
- Neighbourhood-scale volumetric ISM rendering (`FS-016`) in `GalacticScene` (Track 05).

## 4. Functional Requirements

### 4.1 Spatial Types, Frame & Instrument Clamp
- `SpatialUnit` accepts `'kpc'` and `SpatialScale` accepts `'galaxy'` cleanly across all union checks and exhaustiveness guards.
- `MACRO_GALAXY_FRAME` defines heliocentric `GALACTIC_FRAME` kpc orientation (`+X` toward `Sgr A*`, `+Y` along $l = 90^\circ$, `+Z` North Galactic Pole, Sol at `[0, 0, 0]`) and camera `minDistance = 0.55`, `maxDistance = 95.0`.
- `SpatialFrameProvider.tsx` clamps minimum aperture distance with `Math.min(3.5, frame.camera.minDistance)` so the `CartographicInstrument` remains strictly screen-constant across `0.55–95 kpc`.

### 4.2 Shared Cartographic Hull Materials (`src/components/canvas/materials/`)
- Export scale-agnostic GLSL shader chunks and factory helpers for horizontal cloud hachures (`6 × 12px`, `+6px` row stagger), `45°` cavity hatching (`7px` pitch), `smoothstep(0.10, 0.64, |N·V|)` edge feathering, near-camera fade, and 3D spherical aperture attenuation (`16%` outer whisper ghosts).
- All pitches use exact integer CSS pixels (`screenPx = gl_FragCoord.xy / max(1.0, uPixelRatio)`) and bind colours strictly to `useThreeTokenStore`.

### 4.3 Galaxy 3D Scene Layers
- `RelativeVolumetricLayer` lazily loads `disc-density.bin` and `local-cavity-density.bin` via `galaxyRepository.ts`, binds `Data3DTexture`s at `uZExag = 1.0`, evaluates adaptive density gain (`2.0` damping smoothly to `1.5` when the 3D aperture is densely filled), omits `bandContrast` in stipple mode, and avoids `floor(rawD * 7)` quantisation.
- `OuterGalaxyContourLayer` extracts `Z=0` midplane slices via `extractMidplaneSlice()` into `DataTexture`s once on load (zero extra binary shards) and renders outer contours strictly outside the 3D instrument sphere.
- `SoftFeatureHullsLayer` constructs analytical ellipsoids from `regions.json` records carrying `semiAxesKpc` / `renderHull`, passing `NOOP_RAYCAST` on non-interactive meshes and disposing all geometries, materials, and textures on unmount.

### 4.4 Routing, Breadcrumbs, HUD & 3-Beat Choreography
- `/galaxy` renders lazily via `GalaxyView.tsx` inside `SpatialShell` and `CanvasWebGLHost` with zero extra HUD display toggles or sliders (`GV-009`).
- `isSpatialMapPath` recognises `/galaxy`; `lastMapHref` persists `/galaxy` once visited while cold-load default remains `/neighbourhood`.
- `Minimap` and `VisorScalePill` render kiloparsec (`kpc`) scale readouts cleanly without overlap or clipping.
- Clicking the `Galaxy` breadcrumb from `/neighbourhood` triggers a 3-beat `CrossScaleStageHost` zoom-out into `/galaxy` centred on Sol / Solar Quadrant; double-clicking Sol (`[0, 0, 0]`) on `/galaxy` triggers the 3-beat dive into `/neighbourhood`.

## 5. Non-Functional Requirements

- **R3F & WebGL discipline (`audit:r3f`)**: Zero per-frame allocations inside `useFrame`, `raycast={NOOP_RAYCAST}` on volumetric/contour/hull meshes, complete GPU resource disposal on unmount.
- **Bundle budget (`audit:bundle`)**: `GalaxyView` and `GalaxySceneEntry` stay dynamically imported so initial entry JS remains `< 30 KB` gzipped.
- **Zero hardcoded entities (`audit:guards`)**: Region geometry, Sol anchor, and camera presets read strictly from `galaxyRepository.ts` (`regions.json`).
- **UI & CSS discipline (`audit:ui`)**: CSS Modules, semantic tokens only, zero inline styles, 1:1 colocated tests.

## 6. Acceptance Criteria

1. Navigating to `/galaxy` renders the full stippled disc, hatched clouds/cavities, and outer `Z=0` contours scoped dynamically to the 3D `CartographicInstrument` sphere at `1×` vertical scale with adaptive `2.0 → 1.5` density and zero PoC HUD sliders/toggles.
2. `Galaxy → Neighbourhood → System → Planet` breadcrumbs, `Minimap`, and `VisorScalePill` (`kpc`) work cleanly, Map cold-load defaults to `/neighbourhood`, `lastMapHref` remembers `/galaxy`, and `Discover` stays Neighbourhood.
3. Explicit Sol double-click dive and `Galaxy` breadcrumb zoom-out execute smooth 3-beat `CrossScaleStageHost` transitions, while scroll-zoom clamps cleanly with `CanvasClampGlow`.
4. `npm run check` (`lint`, `typecheck`, `audit:guards`, `audit:ui`, `audit:r3f`, `audit:budgets`), `npm run build`, `npm run audit:bundle`, `npm run test:coverage`, and 5-viewport `npm run capture:views` visual review all pass.
