# Specification: `/galaxy` Route, 3D Scene, Shared Hull Materials & Tile Streamer

## 1. Overview

Implement the kiloparsec-scale **Galaxy View** (`/galaxy`, `0.55–95 kpc`), extending Starmap's spatial hierarchy (`Galaxy → Neighbourhood → System → Planet`) with `MACRO_GALAXY_FRAME`, scale-agnostic screen-space cartographic hull and volumetric stipple shaders, the multi-LOD spatial tile streamer (`GalaxyTileStreamer`), Map workspace persistence, breadcrumbs, `Minimap`, `VisorScalePill`, and symmetrical 3-beat `CrossScaleStageHost` transitions between `/galaxy` and `/neighbourhood` per ratified decisions `GV-001`–`GV-003`, `GV-006`, `GV-007`, `GV-009`, and `GV-010` in [`decision-log.md`](../../initiatives/galaxy-view/decision-log.md).

---

## 2. Scope

- **Four-Scale Spatial Contract & Per-Frame Aperture Clamp**:
  - Extend `SpatialScale` (`'galaxy' | 'neighbourhood' | 'system' | 'planet'`) in [`src/utils/referenceFrameOrientation.ts`](../../../src/utils/referenceFrameOrientation.ts) and `SpatialUnit` (`'kpc' | 'pc' | 'AU' | 'km'`) in [`src/types/spatial.ts`](../../../src/types/spatial.ts).
  - Add `minApertureClampDistance?: number` to `ReferenceFrame` (`0.55` on `MACRO_GALAXY_FRAME`, `3.5` on existing frames); wire [`src/components/canvas/instrument/SpatialFrameProvider.tsx`](../../../src/components/canvas/instrument/SpatialFrameProvider.tsx) and [`src/services/details/galacticAperture.ts`](../../../src/services/details/galacticAperture.ts) to consume `frame.minApertureClampDistance ?? 3.5`.
  - Define `MACRO_GALAXY_FRAME` in [`src/config/referenceFrames.ts`](../../../src/config/referenceFrames.ts) and canonical `landing` and `solarQuadrant` poses in `src/components/canvas/scenes/galaxyLandingHelpers.ts`.
- **Scale-Agnostic Shared Cartographic Materials (`src/components/canvas/materials/`)**:
  - Author `cartographicHullShaders.ts` and `CartographicHullMaterial.ts` (`6×12px` horizontal broken-stroke cloud hachures, `45°` `7px` diagonal cavity hatching, confidence-modulated cadence driven by `A` channel, `uNearFadeRange`, `uZoomFadeRange`, `edgeFeather`, `uOutsideAlphaScale`, `uPixelRatio`, and `useThreeTokenStore` colour bindings) supporting indexed meshes and `THREE.InstancedMesh` oriented ellipsoids.
  - Author `volumetricPatternGlsl.ts`, `relativeVolumetricShaders.ts`, `RelativeVolumetricLayer.tsx`, and `OuterGalaxyContourLayer.tsx` consuming Track 02 dual `GALX` v2 `Data3DTexture` fields and `extractMidplaneSlice()` `DataTexture` contours at true `1×` Z scale (`uZExag = 1.0`) with deterministic adaptive density gain (`2.0 → 1.5`).
- **Multi-LOD Spatial Tile Streamer & `/galaxy` Scene**:
  - Author `src/services/galaxy/galaxyTileStreamer.ts` and `GalaxyTileHullsLayer.tsx` reading `frameRef.current` in `useFrame` with hysteresis, streaming `LOD 0/1/2` tiles via `galaxyTileRepository.ts` within `deviceTierService` GPU upload limits, batching meshes and `THREE.InstancedMesh` ellipsoids to keep total hull draw calls `<= 24`, and explicitly calling `.dispose()` on evicted tile resources.
  - Author `GalaxyScene.tsx`, `GalaxySceneEntry.tsx`, and `GalaxyCameraController.tsx` with `0.55–95 kpc` clamps, `CanvasClampGlow` signalling, zero extra HUD controls, and Sol (`[0, 0, 0]`) double-click navigation to `/neighbourhood?center=sol` (explicitly bypassing stale `savedNeighbourhoodCamera`).
- **Routing, Workspace Ownership, Chrome & Cross-Scale Choreography**:
  - Register `/galaxy` (`mainGalaxyRoute`) in [`src/router/index.ts`](../../../src/router/index.ts), create `src/views/GalaxyView.tsx` + `useGalaxyViewModel.ts`, and update [`src/utils/spatialRoute.ts`](../../../src/utils/spatialRoute.ts), [`src/services/navigation/scalePreloader.ts`](../../../src/services/navigation/scalePreloader.ts), and [`src/components/domain/CanvasLayer/sceneEntryLoader.ts`](../../../src/components/domain/CanvasLayer/sceneEntryLoader.ts).
  - Update [`src/components/domain/SpatialShell/consoleDockHelpers.ts`](../../../src/components/domain/SpatialShell/consoleDockHelpers.ts), [`src/services/details/detailsBreadcrumbs.ts`](../../../src/services/details/detailsBreadcrumbs.ts), [`src/components/domain/Minimap/minimapHudHelpers.ts`](../../../src/components/domain/Minimap/minimapHudHelpers.ts), [`src/utils/orientationProjectionMath.ts`](../../../src/utils/orientationProjectionMath.ts), [`src/components/domain/VisorScalePill/VisorScalePill.tsx`](../../../src/components/domain/VisorScalePill/VisorScalePill.tsx), [`src/components/domain/CanvasLayer/CanvasLayer.tsx`](../../../src/components/domain/CanvasLayer/CanvasLayer.tsx), [`src/components/domain/CanvasLayer/CanvasLayerStageContent.tsx`](../../../src/components/domain/CanvasLayer/CanvasLayerStageContent.tsx), [`src/components/domain/CanvasLayer/crossScaleStageHelpers.ts`](../../../src/components/domain/CanvasLayer/crossScaleStageHelpers.ts), and [`src/components/domain/CanvasLayer/crossScaleChoreography.ts`](../../../src/components/domain/CanvasLayer/crossScaleChoreography.ts).

---

## 3. Out of Scope

- `<BodiesPanel scope="galaxy" />`, `<DetailsPanel />` `'galaxy-region'` dossiers, `searchCorpusHelpers.ts` non-star `extras` fix, Search `targetView: 'galaxy'` routing, unified `activeCutoff` UI wiring, and atomic `'theoretical'` → `'projected'` cutover (Track 04).
- Streaming `LOD 2` (`<= 500 pc`) ISM shards inside `NeighbourhoodScene.tsx` (`FS-016`) (Track 05).
- Playwright E2E regression packs, frame-time baselines, and `docs/` promotion (Track 06).

---

## 4. Functional Requirements

### 4.1 Four-Scale `ReferenceFrame` & Per-Frame Aperture Clamp (`GV-003`)

- Extend `SpatialScale` to `'galaxy' | 'neighbourhood' | 'system' | 'planet'` (`SCALE_RANK`: `galaxy: 0`, `neighbourhood: 1`, `system: 2`, `planet: 3`) and `SpatialUnit` to `'kpc' | 'pc' | 'AU' | 'km'`.
- Add `readonly minApertureClampDistance?: number` to `ReferenceFrame`:
  - `MACRO_GALAXY_FRAME`: `id: 'galaxy'`, `name: 'Milky Way Frame'`, `unit: 'kpc'`, `radius: 3.0`, `screenConstant: true`, `referenceDistanceMultiplier: 3.49`, `minApertureClampDistance: 0.55`, `camera: { baseFov: 45, minDistance: 0.55, maxDistance: 95, far: 400, defaultTarget: [4.2, 0.0, 0.0], defaultPosition: ... }`, `bearings`: `CORE 000°` (`+X` toward `Sgr A*` `[8.178, 0, 0]`) and `ORB 090°` (`+Y`), `rangeRings`: `1-2-5` progression (`0.1–100 kpc`), `planeInclinationDeg: 0`, `planeAscendingNodeDeg: 0`.
  - Existing frames (`GALACTIC_FRAME`, `SYSTEM_FRAME`, `PLANETARY_FRAME`) keep `minApertureClampDistance: 3.5`.
- Update `SpatialFrameProvider.tsx` and `galacticAperture.ts` to pass `frame.minApertureClampDistance ?? 3.5` to `computeApertureRadius`, and update `FRAME_BY_SCOPE` (`orientationProjectionMath.ts`, `referenceFrameOrientation.ts`) to map `'galaxy'` → `MACRO_GALAXY_FRAME`.

### 4.2 Scale-Agnostic Shared Cartographic Hull, Volumetric Stipple & Outer Contour Materials (`GV-001`, `GV-002`, `GV-009`)

- **`CartographicHullMaterial` (`src/components/canvas/materials/CartographicHullMaterial.ts`, `cartographicHullShaders.ts`)**:
  - Evaluate patterns in CSS pixels (`screenPx = gl_FragCoord.xy / max(1.0, uPixelRatio)`):
    - Dense molecular/gas clouds: `6 × 12px` staggered horizontal broken-stroke hachures (`+6px` row stagger, `0.54` hachure alpha, `5%` interior wash).
    - Evacuated superbubble cavities: `45°` `7px` diagonal hairline hatching (`u45 = (x + y) * 0.7071`, `0.46` hatch alpha, `4%` interior wash).
  - Modulate broken-dash duty and stroke cadence from per-mesh `uConfidence` or instanced `aConfidence` (`1.0` confirmed, `0.67` candidate, `0.33` projected).
  - Apply silhouette edge feathering `edgeFeather = smoothstep(0.10, 0.64, abs(dot(normalize(vViewNormal), normalize(-vViewPos))))` with zero rim outlines, 3D spherical scoping (`uFocusTarget`, `uApertureRadius`, `uOutsideAlphaScale = 0.16`), and scale-parameterised fade uniforms (`uNearFadeRange`, `uZoomFadeRange`) supporting both indexed triangle meshes and `THREE.InstancedMesh` ellipsoids.
- **`RelativeVolumetricLayer.tsx` & `OuterGalaxyContourLayer.tsx`**:
  - Upload `macro-disc-density` and `local-tomography-density` `GALX` v2 buffers as `THREE.Data3DTexture` (`RGBAFormat`, `UnsignedByteType`, `LinearFilter`) and `extractMidplaneSlice()` slices as `THREE.DataTexture`.
  - Raymarch `26` steps through the zoom-adaptive focal slab (`halfSpan = mix(2.4, 28.0, zoomT)`) at locked `1×` vertical metric (`uZExag = 1.0`), render `8 × 6px` staggered halftone stipple dots (`+4px` alternate-row stagger), modulate dot cadence by the `A` channel, apply closed-form adaptive gain `mix(2.0, 1.5, smoothstep(0.35, 0.90, clamp(uBaselineDensity / 0.55, 0.0, 1.0)))`, and drop outside `uApertureRadius` to `0.07` cooled `55%` toward `gridSecondaryColor`.
  - Render `4` hairline `fwidth`-anti-aliased `Z=0` density isolines (`0.16, 0.34, 0.56, 0.82`) and cavity contour (`0.42`) strictly outside the `CartographicInstrument` sphere.
- **Colour, Allocation, Disposal & Zero-Axis Rules**:
  - Read all colours from `useThreeTokenStore` via discrete atomic selectors (`SceneTokenBridge` / `useThemeTokenSync`).
  - Mutate pre-allocated `Vector3` / `Vector2` / scalar uniforms in place inside `useFrame` (zero allocations, zero `setState` in `useFrame`); attach `raycast={NOOP_RAYCAST}` to all volumetric, contour, and hull meshes; guard all vector normalisations and cross products with `lengthSq() >= 1e-6` (and `max(1e-4, length(...))` in GLSL); call `.dispose()` on every geometry, shader material, `DataTexture`, and `Data3DTexture` in `useEffect` cleanups.

### 4.3 Multi-LOD Spatial Tile Streamer & Draw-Call Budgeting (`GV-005`)

- **`src/services/galaxy/galaxyTileStreamer.ts` & `GalaxyTileHullsLayer.tsx`**:
  - Read live `frameRef.current` (`focusPoint`, `apertureRadius`, `cameraDistance`) inside `useFrame` with distance/radial hysteresis to select active `LOD 0` (`4×4 kpc`, `r >= 150 pc` & landmarks), `LOD 1` (`1×1 kpc`, `25 <= r < 150 pc`), and `LOD 2` (`250×250×250 pc`, `r < 25 pc`) tile keys from `shards/index.json`.
  - Queue tile fetches through `galaxyTileRepository.ts` respecting `deviceTierService` `maxGpuUploadsPerFrame`.
  - Group Taubin-smoothed `BufferGeometry` meshes and `THREE.InstancedMesh` analytical 3D ellipsoids by `(class, material)` so total hull draw calls stay strictly `<= 24` per frame.
  - Explicitly call `.dispose()` on every `BufferGeometry` and instance attribute buffer evicted from the active tile ring or unmounted.

### 4.4 `/galaxy` Scene, Camera Controller & Canonical Landmarks (`GV-007`, `GV-009`)

- **`galaxyLandingHelpers.ts`**:
  - Canonical `landing` pose: `target: [4.2, 0.0, 0.0]`, `distance: 28.0 kpc` (framing the whole Milky Way disc and Galactic Centre).
  - Canonical `solarQuadrant` pose: `target: [0.4, 0.2, 0.0]`, `distance: 10.5 kpc`, `azimuth: 24°`, `elevation: 34°` (used when navigating out via the `Galaxy` breadcrumb).
- **`GalaxyCameraController.tsx`**:
  - Clamp scroll-zoom strictly to `0.55–95 kpc` and trigger `useCameraStore.getState().triggerClampBump(..., 'zoom-out' | 'pan', ...)` for `CanvasClampGlow` boundary feedback.
  - Persist `/galaxy` camera pose separately (`savedGalaxyCamera` in `useCameraStore`) without overwriting `savedNeighbourhoodCamera`.
- **`GalaxyScene.tsx` & `GalaxySceneEntry.tsx`**:
  - Mount `<SpatialViewport frame={MACRO_GALAXY_FRAME} ...>` with `RelativeVolumetricLayer`, `GalaxyTileHullsLayer`, `OuterGalaxyContourLayer`, and interactive landmark `SpatialEntityDefinition` anchors (`Sol` at `[0, 0, 0]`, `Sgr A*` at `[8.178, 0, 0]`).
  - Double-clicking `Sol` navigates directly to `/neighbourhood?center=sol` (`clearSearchFrame` / explicit `center=sol` bypasses stale `savedNeighbourhoodCamera`).
  - Zero extra display toggles, `Z Exaggeration`, `Density Gain`, or `Band Contrast` controls in `/galaxy` HUD.

### 4.5 `/galaxy` Route, Workspace Ownership, Breadcrumbs, Minimap, Visor & 3-Beat Choreography (`GV-006`, `GV-007`)

- **Routing & Preloading**:
  - Register `mainGalaxyRoute` (`/galaxy`) in [`src/router/index.ts`](../../../src/router/index.ts), lazy-load `src/views/GalaxyView.tsx` + `src/views/useGalaxyViewModel.ts`, and update `spatialRoute.ts` (`parseSpatialRouteTarget('/galaxy')` → `{ scope: 'galaxy' }`), `scalePreloader.ts` (`preloadTargetScaleEntry` preloads `GalaxySceneEntry`, `GalaxyView`, and `macro-disc-density` / `shards/index`), and `sceneEntryLoader.ts`.
- **Map Workspace Persistence (`GV-006`)**:
  - Update `isSpatialMapPath` in [`src/components/domain/SpatialShell/consoleDockHelpers.ts`](../../../src/components/domain/SpatialShell/consoleDockHelpers.ts) to include `/galaxy`.
  - Keep Map cold-load default on `/neighbourhood` (`lastMapHref: '/neighbourhood'`), persist `/galaxy` in `lastMapHref` once visited, and keep `Discover` rooted at `/discover`.
- **Breadcrumbs (`GV-006`, `GV-007`)**:
  - Update [`src/services/details/detailsBreadcrumbs.ts`](../../../src/services/details/detailsBreadcrumbs.ts) and [`src/views/NeighbourhoodView.tsx`](../../../src/views/NeighbourhoodView.tsx):
    - `/galaxy`: `Galaxy`
    - `/neighbourhood` (Map workspace): `Galaxy → Neighbourhood` (where `Galaxy` links to `/galaxy` at `solarQuadrant` pose)
    - `/system/$systemId` (Map workspace): `Galaxy → Neighbourhood → <System>`
    - `/planet/$planetId` (Map workspace): `Galaxy → Neighbourhood → <System> → <Planet>`
    - `/discover*`: `Discover` hierarchy remains unchanged.
- **Minimap & VisorScalePill**:
  - Extend `minimapHudHelpers.ts`, `orientationProjectionMath.ts`, and `VisorScalePill` to accept `scope: 'galaxy'` with `'kpc'` distance units and Galactic orientation cues.
- **3-Beat Cross-Scale Transitions (`GV-007`)**:
  - Extend `CanvasLayerProps['scope']` (`'galaxy' | 'neighbourhood' | 'system' | 'planet'`), `CrossScaleStageHost` (`CanvasLayerStageContent.tsx`), `crossScaleStageHelpers.ts`, and `crossScaleChoreography.ts` so `Galaxy ↔ Neighbourhood` executes the 3-beat choreography (`plane preview expand → departure tilt/zoom/fade with parallel preload → atomic swap & arrival glide`).

---

## 5. Non-Functional Requirements

- **Draw-Call Ceiling**: Total hull draw calls across meshes and instanced ellipsoids remain `<= 24` per frame.
- **R3F Frame-Loop & Disposal Hygiene (`audit:r3f`)**: Zero heap allocations and zero React `setState` calls in `useFrame`; live `frameRef.current` reads; `raycast={NOOP_RAYCAST}` on all non-interactive meshes; `.dispose()` verified on all geometries, shader materials, `DataTexture`, and `Data3DTexture` instances; zero-axis normalisation guards (`lengthSq() >= 1e-6`).
- **Entry Chunk Isolation (`audit:bundle`)**: Lazy `/galaxy` route and scene chunks keep entry JS `<= 30 KiB` gzipped with zero `vendor-three` / `vendor-r3f` static entry references.
- **File Size & Guard Compliance**: Every modified/new non-test `src/` file remains `<= 300` lines; zero `lint`, `typecheck`, `audit:guards`, `audit:ui`, `audit:r3f`, or `audit:budgets` errors.

---

## 6. Acceptance Criteria

1. `SpatialScale` (`'galaxy'`), `SpatialUnit` (`'kpc'`), `MACRO_GALAXY_FRAME` (`minApertureClampDistance: 0.55`), `SpatialFrameProvider.tsx`, and `galacticAperture.ts` pass unit tests confirming screen-constant aperture radius down to `0.55 kpc` on `/galaxy` whilst existing frames remain at `3.5`.
2. Shared `CartographicHullMaterial`, `RelativeVolumetricLayer` (`1×` Z scale, adaptive gain `2.0 → 1.5`), and `OuterGalaxyContourLayer` (`extractMidplaneSlice()`) render stippled disc density, horizontal cloud hachures, `45°` cavity hatching, confidence-modulated cadence, and `Z=0` outer contours using `useThreeTokenStore` tokens with zero-axis guards and `.dispose()` cleanup verified by unit tests.
3. `GalaxyTileStreamer` and `GalaxyTileHullsLayer` read `frameRef.current` inside `useFrame`, stream `LOD 0/1/2` binary tiles, cap total hull draw calls at `<= 24` per frame, and call `.dispose()` on evicted tile geometries.
4. Navigating to `/galaxy` renders `GalaxyScene` with canonical `landing` (`[4.2, 0, 0]`, `28 kpc`) and breadcrumb-return `solarQuadrant` (`[0.4, 0.2, 0]`, `10.5 kpc`, `24°`, `34°`) poses, updates `lastMapHref`, keeps Map cold-load default `/neighbourhood`, updates breadcrumbs / `Minimap` / `VisorScalePill`, and completes symmetrical 3-beat `CrossScaleStageHost` transitions to `/neighbourhood?center=sol` (bypassing stale `savedNeighbourhoodCamera`).
5. `npm run check`, `npm run build`, `npm run audit:bundle`, `npm run test:coverage`, and live 5-viewport `npm run capture:views` pass with zero errors.
