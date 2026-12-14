# Spec: Curated Tour Starting Camera Viewpoints & Earth-Sky Constellation Framing

## Overview
Curated Discover tours currently frame their Overview using generic bounding-sphere framing that preserves whatever arbitrary camera angle the user happened to be at. For constellation layers (`overlay-constellation-*`), this leaves the asterism viewed edge-on or from behind, making it unrecognisable.

This track adds an extensible `overviewCamera` contract to `DatasetLayerManifest` (encoded in the build pipeline and decoded at runtime), starting with `{ mode: 'earth-sky' }`, enables it across all 25 constellation layers, and upgrades Discover Overview camera framing so `earth-sky` layers smoothly orient along the `Sol → constellation` line of sight (pulled back behind Sol far enough to fit all stops inside `viewportSafeRect`, Celestial North up, unlocking Orthographic mode if active) while handing back free camera control immediately after the transition.

## Scope
1. **Layer manifest & codec contract**
   - Add optional `overviewCamera?: DatasetLayerOverviewCamera` to `DatasetLayerManifest` (`src/types/datasetLayers.ts`), starting with the extensible discriminated union `{ mode: 'earth-sky' }`.
   - Encode `overviewCamera` compactly in `scripts/pipeline/datasetLayerEncoder.ts` and decode it in `src/utils/datasetLayerCodec.ts` (compact wire types in `src/utils/datasetLayerTypes.ts`).
   - Enable `overviewCamera: { mode: 'earth-sky' }` on all 25 constellation layers in `content/layers/overlay-constellations.ts`.
   - Rebuild data shards (`npm run build:data`) so compiled layer manifests carry the encoded field.
2. **Earth-sky framing geometry**
   - Add a pure framing solver (`computeEarthSkyFraming`) that:
     - Computes the constellation's angular sky centre `lookDir` as the normalised mean of unit vectors from Sol `(0, 0, 0)` to each valid stop (preventing distant supergiants from skewing the viewing ray).
     - Uses `up = [0, 0, 1]` (Equatorial J2000 Celestial North up, East left — matching the real night sky), with a perpendicular fallback if `|dot(lookDir, +Z)| > 0.999`.
     - Computes the minimum pull-back distance `dBehind` behind Sol along `-lookDir` so every stop lies in front of the camera and projects inside `viewportSafeRect` (at `GALACTIC_FRAME.camera.baseFov = 45°`, `padding = 1.15`).
     - Places the orbit `target` along `lookDir` near the stops' median depth, clamped so `|cameraPos - target|` stays within `[minDistance, maxDistance]` (`OrbitControls` ceiling). This keeps `cameraPos` behind Sol looking cleanly at distant constellations (even 200–800 pc deep) without hitting the `OrbitControls` distance ceiling.
3. **Discover Overview camera transition & Orthographic unlock**
   - Extend `SearchFrameRequest` (`src/stores/useCameraStore.ts`) and `SearchFramingAction` (`frame-neighbourhood`) with optional `direction?: [number, number, number]`, `up?: [number, number, number]`, and `unlockOrthographic?: boolean`.
   - Wire `resolveLayerOverviewFramingAction` (`src/services/layerOverviewFraming.ts`) to use `computeEarthSkyFraming` when `layer.overviewCamera?.mode === 'earth-sky'`, falling back to standard bounding-sphere framing when `overviewCamera` is omitted or when stops cannot produce a valid non-zero direction.
   - Update `dispatchPendingSearchFrame` (`src/components/canvas/scenes/galacticCameraHelpers.ts`), `GalacticCameraController`, and `resolveGalacticLandingPose` (`src/components/canvas/scenes/galacticLandingHelpers.ts`) to:
     - Unlock Orthographic mode back to Perspective (`setProjection('3d')` + `setLocked(false)`) when `unlockOrthographic` is true.
     - Transition smoothly to the requested `target`, `distance`, `direction`, and `up` via `transitionToPose` (and land on that pose on cross-scale arrival from System/Planet views).
   - Free control resumes immediately upon transition completion or user pointer/wheel interruption. Revisiting the Overview re-triggers the transition; moving to individual tour stops or switching Discover → Map leaves the live camera untouched.

## Out of Scope
- Explicit arbitrary `position`/`direction` manifest modes (deferred until a concrete non-Earth layer needs it; the `{ mode: 'earth-sky' }` object union keeps future additions additive).
- Applying `earth-sky` framing to non-constellation layers, individual tour waypoints, `/neighbourhood?layer=`, or System/Planet scales.
- Resetting or restoring camera orientation when leaving Discover for Map.
- Changing `OrbitControls.maxDistance` or horizon ceiling budgets.

## Functional Requirements
- **FR-1:** `DatasetLayerManifest` supports `overviewCamera?: { mode: 'earth-sky' }`, preserved losslessly through build-time encoding and runtime decoding.
- **FR-2:** All 25 `overlay-constellation-*` layers declare `overviewCamera: { mode: 'earth-sky' }`.
- **FR-3:** Opening or revisiting a Discover tour Overview for an `earth-sky` layer transitions the camera smoothly to look from behind Sol along the constellation's angular sky centre with Celestial North up (`+Z`), fitting all stops inside `viewportSafeRect` while respecting `maxDistance`.
- **FR-4:** Switching directly from one constellation Overview to another smoothly transitions between their Earth-sky viewpoints.
- **FR-5:** Entering an `earth-sky` Overview while locked in Orthographic mode unlocks back to Perspective before/during the transition.
- **FR-6:** Once the transition completes (or is interrupted by user input), the user has full free camera control around the constellation `target`.
- **FR-7:** Entering an `earth-sky` Overview from System or Planet scale (`/discover/system/*` or `/discover/planet/*`) lands directly on the Earth-sky viewpoint.
- **FR-8:** Layers without `overviewCamera` retain their exact existing bounding-sphere framing behaviour.

## Non-Functional Requirements
- Zero hardcoded constellation IDs or coordinates in `src/` (driven purely by `layer.overviewCamera` from compiled layer manifests).
- Zero per-frame allocations in `useFrame` (passes `npm run audit:r3f`).
- All quality gates pass cleanly: `npm run lint`, `npm run typecheck`, `npm run audit:guards`, `npm run audit:r3f`, `npm run test:coverage`.

## Acceptance Criteria
- Unit tests verify codec round-trip for `overviewCamera`, `computeEarthSkyFraming` geometry across narrow/wide/near-polar/deep-constellation inputs and `safeRect` insets, `resolveLayerOverviewFramingAction` dispatch, Orthographic unlock, and `dispatchPendingSearchFrame` / `resolveGalacticLandingPose` pose wiring.
- Multi-viewport Playwright verification (`npm run capture:views`) confirms recognisable Earth-sky framing on representative constellation overviews (e.g. Orion, Ursa Major, Crux) with zero HUD overlap.
