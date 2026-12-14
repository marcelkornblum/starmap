# Specification: `/galaxy` Route, 3D Scene & `/galaxy` ↔ `/neighbourhood` Transitions

## 1. Overview

Deliver the navigable `/galaxy` route (`~0.55–95 kpc`), the kiloparsec-scale Ordnance Survey cartographic 3D scene consuming Track 02's precalculated binary shards, scale-agnostic shared hull shader primitives, Map breadcrumbs, `kpc` HUD telemetry, and explicit 3-beat `/galaxy` ↔ `/neighbourhood` transitions per ratified decisions `GV-001`, `GV-002`, `GV-003`, `GV-006`, `GV-007`, `GV-009`, `GV-010`, and `GV-011` in [`decision-log.md`](../../initiatives/galaxy-view/decision-log.md).

## 2. Scope

- Spatial type and reference-frame extensions:
  - `SpatialUnit` (`'kpc' | 'pc' | 'AU' | 'km'`) in `src/types/spatial.ts`.
  - `SpatialScale` (`'galaxy' | 'neighbourhood' | 'system' | 'planet'`) in `src/utils/referenceFrameOrientation.ts` and `src/utils/orientationProjectionMath.ts`.
  - `MACRO_GALAXY_FRAME` in `src/config/referenceFrames.ts` (`id: 'galaxy'`, `0.55–95 kpc` range, heliocentric `GALACTIC_FRAME` axes matching Track 01).
  - Per-frame `minApertureClampDistance` property on `ReferenceFrame` (`0.55` on `MACRO_GALAXY_FRAME`, `3.5` on `GALACTIC_FRAME`, `SYSTEM_FRAME`, and `PLANETARY_FRAME`) shared by both `SpatialFrameProvider.tsx` and `src/services/details/galacticAperture.ts` (`GV-003`).
  - Per-scale `camera.near` (`0.02` on `/galaxy`) and `camera.far` (`600`) synchronised via `<CameraRig />` / `CanvasWebGLHost.tsx` and `useCameraRigStoreSync.ts` (mandating Starmap's shared `<CameraRig />`, never PoC standalone `<OrbitControls>`).
- Scale-agnostic cartographic hull shader primitives in `src/components/canvas/materials/` (`GV-010`):
  - Hook-free material factories exposing `uNearFadeRange` (`vec2`) and `uZoomFadeRange` (`vec2`) uniforms, with colocated `useEffect` disposal in consumers (`audit:r3f`) and verified `R3F_FILES_GLOB` coverage in `scripts/audit-r3f.ts`.
  - Staggered horizontal broken-stroke cloud hachures (`6 × 12px` integer CSS-pixel pitch).
  - `45°` diagonal cavity hairline hatching (`7px` integer CSS-pixel pitch).
  - Grazing-silhouette edge feathering (`smoothstep(0.10, 0.64, |N·V|)`) with zero rim outlines.
  - World-space 3D spherical `CartographicInstrument` aperture scoping (`vWorldPos = (modelMatrix * vec4(scaledPos, 1.0)).xyz`; `length(vWorldPos - focusPoint) <= apertureRadius`), attenuating exterior hulls to `16%` whisper ghosts.
- Ported `slot 09` 3D scene layers at true `1×` vertical metric scale (`uZExag = 1.0`, unscaled `1×` `positionKpc[2]` on landmarks):
  - `RelativeVolumetricLayer`: dual `Data3DTexture` raymarch (`disc-density.bin` + `local-cavity-density.bin`) with local/model-space ray-box intersection, tight raymarch interval clipping against `|z| <= zHalfClip` before dividing by `STEPS`, single-pass shader cavity carving reading `uChannelScales` from the Track 02 binary header and `discOuterCutoffKpc` from `regions.json` `frameMeta`, `8 × 6px` staggered halftone stipple, continuous raymarch density (zero `floor(rawD * 7)` quantisation), closed-form adaptive gain `mix(2.0, 1.5, smoothstep(0.35, 0.90, clamp(uBaselineDensity / 0.55, 0.0, 1.0)))`, dirty-checked `focusPoint` before CPU `sampleGalaxyFieldTrilinear()` baseline sampling, zero dead `bandContrast` uniform, `sceneScale` / `instrumentFade` integration, `deviceTierService`-driven step count and DPR caps on `tier1` GPUs, and zero PoC HUD debug controls (`GV-009`).
  - `OuterGalaxyContourLayer`: dual `Z=0` midplane `DataTexture` slices extracted via Z-interpolated `extractMidplaneSlice()`, smooth bicubic / Catmull-Rom GLSL sampling, discarded inside the 3D instrument sphere and projecting `4` hairline `fwidth`-anti-aliased density isolines, cavity contour, and stepped fill outside, with `sceneScale` / `instrumentFade` integration.
  - `SoftFeatureHullsLayer`: merged smooth `SphereGeometry(1, 32, 20)` analytical ellipsoid primitives driven by 1:N `hulls[]` in `regions.json` and `src/components/canvas/materials/` at true `1×` vertical scale (removing PoC's `0.55×` bubble Z squash at `uZExag = 1.0`), with `sceneScale` / `instrumentFade` integration and `NOOP_RAYCAST`.
  - `<CameraRig />`-backed galaxy orbit/pan/zoom (`0.55–95 kpc` clamp, departure clamps scaled to frame `minDistance` / `maxDistance`, `CanvasClampGlow` aligned strictly to existing `zoom-out` / `pan` behaviour, canonical `landing` and `solarQuadrant` preset support) and lazy `GalaxySceneEntry`.
- Routing, 4-scale shell unhardcoding, HUD, and explicit 3-beat cross-scale transitions (`GV-006`, `GV-007`):
  - Wire `/galaxy` across all 3-scale-hardcoded modules: `src/router/index.ts`, `src/router/RootLayout.tsx`, `spatialRoute.ts`, `consoleDockHelpers.ts`, `src/components/domain/ConsoleDock/ConsoleDock.tsx`, `useCanvasStageStore.ts`, `CanvasWebGLHost.tsx`, `CanvasLayerStageContent.tsx`, `src/components/domain/CanvasLayer/CanvasLayer.tsx`, `src/components/domain/CanvasLayer/crossScaleStageHelpers.ts`, `src/components/domain/CanvasLayer/crossScaleChoreography.ts`, `src/components/domain/CanvasLayer/RootCanvasHost.tsx`, `src/components/domain/CanvasLayer/sceneEntryLoader.ts`, `src/components/canvas/instrument/useCameraRigStoreSync.ts`, `scalePreloader.ts`, `src/views/NeighbourhoodView.tsx`, `src/services/details/detailsBreadcrumbs.ts`, `src/views/SearchView.tsx`, and lazy `GalaxyView.tsx`.
  - Map breadcrumbs (`Galaxy → Neighbourhood → System → Planet`) with mobile (`<= 767px`) 4-segment wrapping/truncation in `Breadcrumbs.module.css`; cold-load Map default remains `/neighbourhood` while `lastMapHref` persists `/galaxy` once visited (`isSpatialMapPath` recognises `/galaxy`); `Discover` remains rooted at Neighbourhood.
  - Unify `MinimapScope` with `SpatialScale`, add `STANDARD_CAMERA_DISTANCES.galaxy`, generalise `MinimapOrientationSummary` units (`kpc`), add disc-centric minimap projection for `scope === 'galaxy'`, and update `VisorScalePill` for `kpc`.
  - Explicit 3-beat `CrossScaleStageHost` choreography: clicking the `Galaxy` breadcrumb zooms out to `/galaxy` arriving at the canonical Solar Quadrant landing pose (`target: [0.4, 0.2, 0]`, `distance: 10.5 kpc`, `azimuth: 24°`, `elevation: 34°`), and double-clicking the Sol landmark (`[0, 0, 0]`) dives into `/neighbourhood?center=sol` (explicitly bypassing stale `savedNeighbourhoodCamera` on `/galaxy` dives).
  - Add `/galaxy` to `scripts/guards/frame-time-baseline.json`.

## 3. Out of Scope

- `<BodiesPanel scope="galaxy" />` sphere–ellipsoid listing, `<DetailsPanel />` `'galaxy-region'` dossiers, `'theoretical'` → `'projected'` confidence cutover, and Search `structures` indexing (Track 04).
- Empirical 3D dust/maser/CO/H II catalogue fusion in `scripts/pipeline/galaxyField.ts` (Track 05).
- Neighbourhood-scale volumetric ISM rendering (`FS-016`) in `NeighbourhoodScene.tsx` (Track 06).

## 4. Functional Requirements

### 4.1 Spatial Types, `MACRO_GALAXY_FRAME`, Instrument Clamp & Camera Sync
- `SpatialUnit` accepts `'kpc'` and `SpatialScale` accepts `'galaxy'` cleanly across all union checks, orientation maths (`orientationProjectionMath.ts`), and exhaustiveness guards.
- `MACRO_GALAXY_FRAME` sets `id: 'galaxy'`, heliocentric `GALACTIC_FRAME` kpc orientation (`+X` toward `Sgr A*`, `+Y` along $l = 90^\circ$, `+Z` North Galactic Pole, Sol at `[0, 0, 0]`), `minDistance = 0.55`, `maxDistance = 95.0`, and `minApertureClampDistance = 0.55`.
- Existing frames (`GALACTIC_FRAME`, `SYSTEM_FRAME`, `PLANETARY_FRAME`) carry `minApertureClampDistance = 3.5`, shared identically by both `SpatialFrameProvider.tsx` and `src/services/details/galacticAperture.ts` so System/Planetary radii remain untouched while `/galaxy` stays screen-constant across `0.55–95 kpc`.
- `<CameraRig />` / `CanvasWebGLHost.tsx` synchronise per-scale `camera.near` (`0.02` on `/galaxy`) and `camera.far` (`600`) cleanly without standalone `<OrbitControls>`.

### 4.2 Shared Cartographic Hull Materials (`src/components/canvas/materials/`)
- Export hook-free GLSL shader chunks and material factory helpers supporting `uNearFadeRange` (`vec2`), `uZoomFadeRange` (`vec2`), horizontal cloud hachures (`6 × 12px`, `+6px` row stagger), `45°` cavity hatching (`7px` pitch), `smoothstep(0.10, 0.64, |N·V|)` edge feathering, zero rim outlines, and world-space 3D spherical aperture attenuation (`vWorldPos = (modelMatrix * vec4(scaledPos, 1.0)).xyz`; `16%` outer whisper ghosts).
- Consumers dispose created materials via colocated `useEffect` cleanup (`audit:r3f`), and `scripts/audit-r3f.ts` `R3F_FILES_GLOB` covers all new scene and `materials/` files.
- All pitches use exact integer CSS pixels (`screenPx = gl_FragCoord.xy / max(1.0, uPixelRatio)`) and bind colours strictly to `useThreeTokenStore`.

### 4.3 Galaxy 3D Scene Layers (True `1×` Z & `sceneScale` Integration)
- `RelativeVolumetricLayer` lazily loads `disc-density.bin` and `local-cavity-density.bin` via `galaxyRepository.ts`, binds `Data3DTexture`s at `uZExag = 1.0`, evaluates ray-box intersections in local/model space so cross-scale `sceneScale` / `instrumentFade` transforms behave cleanly, clips the raymarch interval tightly against `|z| <= zHalfClip` before dividing by `STEPS`, performs single-pass shader cavity carving using `uChannelScales` and `discOuterCutoffKpc`, applies closed-form adaptive density `mix(2.0, 1.5, smoothstep(0.35, 0.90, clamp(uBaselineDensity / 0.55, 0.0, 1.0)))` with dirty-checked `focusPoint` before `sampleGalaxyFieldTrilinear()`, omits `bandContrast` and `floor(rawD * 7)` quantisation, and scales step count / DPR cap via `deviceTierService` on `tier1` GPUs.
- `OuterGalaxyContourLayer` extracts `Z=0` midplane slices via Z-interpolated `extractMidplaneSlice()` into `DataTexture`s once on load, evaluates smooth bicubic / Catmull-Rom GLSL sampling to avoid contour stair-stepping, discards fragments inside the 3D instrument sphere, and honours `sceneScale` / `instrumentFade`.
- `SoftFeatureHullsLayer` constructs analytical ellipsoids from 1:N `hulls[]` in `regions.json` at true `1×` vertical scale (zero `0.55×` bubble Z squash) using shared `materials/`, renders landmarks at unscaled `1×` `positionKpc[2]`, honours `sceneScale` / `instrumentFade`, passes `NOOP_RAYCAST` on non-interactive meshes, and disposes all geometries, materials, and textures on unmount.

### 4.4 Routing, 4-Scale Shell, Breadcrumbs, Minimap & 3-Beat Choreography
- `/galaxy` renders lazily via `GalaxyView.tsx` inside `RootLayout.tsx`, `ConsoleDock.tsx`, `CanvasLayer.tsx`, `RootCanvasHost.tsx`, and `CanvasWebGLHost.tsx` with zero extra HUD display toggles, checkboxes, or sliders (`GV-009`).
- `isSpatialMapPath` recognises `/galaxy`; `lastMapHref` persists `/galaxy` once visited while cold-load default remains `/neighbourhood`; `NeighbourhoodView.tsx`, `SearchView.tsx`, and `detailsBreadcrumbs.ts` support the 4-scale hierarchy cleanly.
- `Minimap` unifies `MinimapScope` with `SpatialScale`, adds `STANDARD_CAMERA_DISTANCES.galaxy`, generalises `MinimapOrientationSummary` units (`kpc`), and adds disc-centric minimap projection for `scope === 'galaxy'`. `VisorScalePill` formats `kpc` cleanly, and `Breadcrumbs.module.css` handles mobile (`<= 767px`) 4-segment wrapping/truncation cleanly.
- Explicit 3-beat `CrossScaleStageHost` choreography (`crossScaleStageHelpers.ts`, `crossScaleChoreography.ts`, `sceneEntryLoader.ts`, `useCameraRigStoreSync.ts`):
  - Departure clamps scale strictly to each frame's `minDistance` / `maxDistance`.
  - Clicking the `Galaxy` breadcrumb from `/neighbourhood` zooms out into `/galaxy` arriving at the canonical Solar Quadrant pose (`target: [0.4, 0.2, 0]`, `distance: 10.5 kpc`, `azimuth: 24°`, `elevation: 34°`).
  - Double-clicking Sol (`[0, 0, 0]`) on `/galaxy` dives into `/neighbourhood?center=sol`, explicitly bypassing `savedNeighbourhoodCamera`.
  - Scroll-zoom remains clamped at `0.55–95 kpc` / `5–500 pc` with `CanvasClampGlow` aligned strictly to existing `zoom-out` / `pan` behaviour.

## 5. Non-Functional Requirements

- **R3F & WebGL discipline (`audit:r3f`)**: Zero per-frame allocations inside `useFrame`, `raycast={NOOP_RAYCAST}` on volumetric/contour/hull meshes, complete GPU resource disposal via colocated `useEffect`, and verified `R3F_FILES_GLOB` coverage in `scripts/audit-r3f.ts`.
- **Lint & guard discipline (`audit:guards`, `.oxlintrc.json`)**: All modules stay under `.oxlintrc.json`'s 300-line ceiling, avoid banned non-zero `?? <num>` fallbacks, and contain zero hardcoded entities in `src/`.
- **Bundle & frame-time budgets (`audit:bundle`, `frame-time-baseline.json`)**: `GalaxyView` and `GalaxySceneEntry` stay dynamically imported so initial entry JS remains `< 30 KB` gzipped, `/galaxy` is registered in `scripts/guards/frame-time-baseline.json`, and `tier1` GPUs degrade smoothly via `deviceTierService`.
- **UI & CSS discipline (`audit:ui`)**: CSS Modules, semantic tokens only, zero inline styles, 1:1 colocated tests.

## 6. Acceptance Criteria

1. Navigating to `/galaxy` renders the full stippled disc, hatched clouds/cavities (including 1:N multi-hull filaments), and bicubic-smoothed outer `Z=0` contours scoped dynamically to the 3D `CartographicInstrument` sphere (`minApertureClampDistance: 0.55`) via `<CameraRig />` (`near: 0.02`, `far: 600`) at true `1×` vertical scale with closed-form `2.0 → 1.5` adaptive density and zero PoC HUD sliders/toggles.
2. `Galaxy → Neighbourhood → System → Planet` breadcrumbs (including mobile `<= 767px` 4-segment layout), disc-centric `Minimap`, and `VisorScalePill` (`kpc`) work cleanly; Map cold-load defaults to `/neighbourhood`, `lastMapHref` remembers `/galaxy`, and `Discover` stays Neighbourhood.
3. Explicit Sol double-click dives into `/neighbourhood?center=sol` (bypassing `savedNeighbourhoodCamera`) and `Galaxy` breadcrumb zoom-out lands on the canonical Solar Quadrant pose (`[0.4, 0.2, 0]`, `10.5 kpc`, `24°`, `34°`) via smooth 3-beat `CrossScaleStageHost` transitions with `modelMatrix` world-space hull shaders and local-space raymarching, while scroll-zoom clamps cleanly with `CanvasClampGlow`.
4. `npm run check` (`lint`, `typecheck`, `audit:guards`, `audit:ui`, `audit:r3f`, `audit:budgets`), `npm run build`, `npm run audit:bundle`, `npm run test:coverage`, and 5-viewport `npm run capture:views` visual review all pass under the 300-line ceiling.
