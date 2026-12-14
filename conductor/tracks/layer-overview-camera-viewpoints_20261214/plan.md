# Plan: Curated Tour Starting Camera Viewpoints & Earth-Sky Constellation Framing

## Phase 1: Manifest Schema, Codec & Constellation Data
- [x] **Task 1.1 (TDD):** Add `DatasetLayerOverviewCamera` (`{ mode: 'earth-sky' }`) to `src/types/datasetLayers.ts`, compact wire representation to `src/utils/datasetLayerTypes.ts`, encoding in `scripts/pipeline/datasetLayerEncoder.ts`, and decoding in `src/utils/datasetLayerCodec.ts`, with round-trip unit tests. *(Shipped: `DatasetLayerOverviewCamera`, compact wire `c: { m: 1 }`, encode/decode + round-trip tests.)*
- [x] **Task 1.2:** Add `overviewCamera: { mode: 'earth-sky' }` to all 25 constellation manifests in `content/layers/overlay-constellations.ts` and rebuild compiled data shards (`npm run data:build`). *(Shipped: all 25 manifests updated + test assertion; `public/data/` rebuilt with `"c":{"m":1}`.)*
- [x] **Phase 1 Checkpoint:** Run `standards` cleanup, `npm run lint`, `npm run typecheck`, `npm run audit:guards`, `npm run test:coverage`. *(All 4 gates passed; 2980/2980 tests green.)*

## Phase 2: Earth-Sky Framing Solver & Camera Controller Wiring
- [x] **Task 2.1 (TDD):** Implement `computeEarthSkyFraming` (angular mean direction from Sol, Celestial North up with polar fallback, `safeRect` pull-back behind Sol, and `maxDistance`-safe `target` depth) with unit tests covering narrow, wide, nearby-star (Centaurus/Canis Major), deep (Orion/Cygnus), near-polar, and degenerate inputs. *(Shipped: `src/utils/earthSkyFraming.ts` + 8 unit tests.)*
- [x] **Task 2.2 (TDD):** Extend `SearchFramingAction`, `resolveLayerOverviewFramingAction`, `useLayerOverviewFraming`, and `useCameraStore` (`SearchFrameRequest`) to carry optional `direction`, `up`, and `unlockOrthographic`. *(Shipped: `searchFramingPolicy.ts`, `layerOverviewFraming.ts`, `useLayerOverviewFraming.ts`, `useCameraStore.ts` + 55 tests.)*
- [x] **Task 2.3 (TDD):** Wire `dispatchPendingSearchFrame`, `GalacticCameraController`, and `resolveGalacticLandingPose` to unlock Orthographic mode (`setProjection('3d')` + `setLocked(false)`) and transition via `transitionToPose` using `direction` and `up`. *(Shipped: `galacticCameraHelpers.ts`, `GalacticCameraController.tsx`, `galacticLandingHelpers.ts` + 36 tests.)*
- [x] **Phase 2 Checkpoint:** Run `standards` cleanup, `npm run lint`, `npm run typecheck`, `npm run audit:guards`, `npm run audit:r3f`, `npm run test:coverage`. *(All 5 gates passed; 418 test files green.)*

## Phase 3: Visual Verification, Dual Review & Changelog
- [~] **Task 3.1 (Visual Review):** Start/verify dev server and run `npm run capture:views` across all 5 viewports on representative constellation Discover overviews (`overlay-constellation-orion`, `overlay-constellation-ursa-major`, `overlay-constellation-crux`) to confirm recognisable Earth-sky framing and `safeRect` fit.
- [ ] **Task 3.2 (Dual Review):** Run `code-review` and `architecture-review` across the track diff; resolve any findings.
- [ ] **Task 3.3 (Changelog & Track Closure):** Update `CHANGELOG.md`, mark track `[x]` and archive standalone track per Conductor workflow.
