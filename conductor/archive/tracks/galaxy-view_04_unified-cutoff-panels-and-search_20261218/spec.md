# Specification: Unified `activeCutoff`, Panels, `'projected'` Confidence Cutover & Tiered Galactic Search

## 1. Overview

Track 04 connects kiloparsec-scale Galaxy View (`/galaxy`) spatial structures and regions to Starmap's 3D entity interaction pipeline, HUD panels, universal dossier resolution, `'projected'` observational confidence taxonomy, and tiered search corpus per decisions `GV-006`, `GV-008`, and `GV-013` in [`decision-log.md`](../../initiatives/galaxy-view/decision-log.md).

Active 3D `<CelestialEntity>` reticles and `<BodiesPanel scope="galaxy" />` rows are driven in lockstep by a spatial-hash uniform grid AABB index paired with exact sphere–AABB and sphere–oriented-ellipsoid intersection against the live 3D `CartographicInstrument` sphere, ranked deterministically by angular prominence, and bounded by `getApertureActiveCutoff()` in [`src/services/deviceTierService.ts`](../../../src/services/deviceTierService.ts).

## 2. Scope

- **Spatial-Hash Aperture Engine & Angular-Prominence Ranking (`scope: 'galaxy'`):**
  - Uniform 3D spatial-hash grid AABB index over active `LOD 0/1/2` galactic structures and volumetric regions.
  - Exact sphere–AABB and sphere–oriented-ellipsoid intersection against the live 3D `CartographicInstrument` sphere (`focusPoint`, `apertureRadius`).
  - Deterministic angular-prominence ranking gated by `getApertureActiveCutoff()` (`40` Mobile / `60` Tablet / `96` Desktop, scaled by `runtimeCutoffMultiplier`).
- **Lockstep `SpatialEntityStore` & `<BodiesPanel scope="galaxy" />`:**
  - `100 ms` trailing-edge throttled and ordered-ID-equality-checked `SpatialEntityStore` updates (`scope: 'galaxy'`) capped at `<= 10 Hz` React notifications during continuous camera motion.
  - `<BodiesPanel scope="galaxy" />` (`BodiesGalaxyView`, `BodiesGalaxyRegionRow`, `galaxyBodiesExtractor.ts`) synchronised with 3D `<CelestialEntity>` reticles and bidirectional hover/focus/selection states.
- **Universal `<DetailsPanel />` Resolution & `/galaxy?focus=<slug>` Hydration:**
  - Lazy resolution for every `LOD 0/1/2` structure via `public/data/details/<0..z>.<hash>.json` (mapped by `manifest.json` and `details/routing.json`).
  - Structured `{ value, unit }` telemetry displaying survey citations, physical dimensions and distances, parallax/kinematic uncertainty, `VLSR`, mass/age/member counts, `Confirmed` / `Candidate` / `Projected` confidence badge, `Centre on map`, and `Zoom to Neighbourhood` on Sol.
  - Cold-load `/galaxy?focus=<slug>` deep-link hydration and focused-system preservation when climbing to `/galaxy` from `/neighbourhood`, `/system`, or `/planet` (`/galaxy?pose=solar-quadrant&focus=<slug>`), suppressing the overlapping `SOL` anchor whenever another nearby sub-kiloparsec star system is the active focus (`GV-007`).
- **PoC-Calibrated Spiral-Arm Contrast, Outer Contour Legibility & Galactic Landmarks (`GV-013`):**
  - Run `Reid (2019)` Table 2 VLBI-maser-fitted spiral-arm ridges continuously across both the Solar Quadrant and outer disc at PoC-calibrated arm-over-disc contrast (tagging VLBI/Gaia-constrained near-disc segments `confirmed`/`candidate` and far-side extrapolations `projected`), pair with legible `Z=0` outer contour isolines (`outerGalaxyContourShaders.ts`), add published Reid (2019) / Wegg (2015) spiral-arm & bar landmarks to `data/seed/galactic-structures.json`, and keep top prominent active landmarks labelled in `CelestialEntity`.
- **Atomic `'theoretical'` → `'projected'` Confidence Cutover & `<MapLegend />`:**
  - Complete cutover across `DataConfidence`, `src/utils/compactDataConstants.ts` (`PROJECTED_SYSTEM_FLAGS`, `PROJECTED_BODY_FLAGS`, `CONFIDENCE_TO_CODE`, `CODE_TO_CONFIDENCE`), `isProjectedOrbit`, `confidencePipUtils.ts`, `--color-status-projected`, `<ConfidencePip />`, `<DetailsPanel />`, and `<MapLegend />` (`src/content/guide/legendData.ts`, including cartographic confidence symbology key), with zero `'theoretical'` shims or identifiers in `src/` or `scripts/`.
- **Tiered Galactic Search & Corpus Index Alignment:**
  - `getOrBuildCorpusIndex` (`src/services/search/searchCorpusHelpers.ts`) indexes all categories in `parts.extras` so focused non-star structures resolve across `/neighbourhood` and `/galaxy`.
  - Scale-aware `targetView: 'galaxy' | 'neighbourhood'` routing on `structures` search entries (`searchSelection.ts`, `detailsNavigation.ts`, `<SearchResultItem>`).
  - On-demand loading of `public/data/search/galactic-catalog.<bucket>.<hash>.json` prefix shards in `<SearchPanel />` (`searchRepository.ts`, `asyncSearchExecutor.ts`, `useSearchExecution.ts`).

## 3. Out of Scope

- Binary `GALX` field shards, `LOD 0/1/2` tile authoring, and `/galaxy` scene/tile-streamer foundations (Tracks 02 and 03).
- `/neighbourhood` `LOD 2` volumetric ISM rendering and `pc`-calibrated hull fade ramps (Track 05).
- `e2e/frame-time-baseline.spec.ts`, `e2e/galaxy-view.spec.ts`, 5-viewport capture runs, and `docs/reference/` or `docs/architecture/` updates (Track 06).
- Any `/discover/galaxy` route; `Discover` remains rooted at `/discover` (`GV-006`).

## 4. Functional Requirements

### 4.1 Spatial-Hash Grid, Exact Intersection & Angular-Prominence Ranking
- Build a uniform 3D spatial-hash grid AABB index in `kpc` over active `LOD 0/1/2` structures and regions when tile sets hydrate or update.
- Query only grid cells overlapping `[focusPoint - apertureRadius, focusPoint + apertureRadius]` (`O(1)` cell lookup per frame; zero `O(N)` full-catalogue scans inside `useFrame`).
- Deduplicate multi-cell structure references via a pre-allocated timestamp/generation scratch array so each candidate is tested at most once per frame with zero heap allocations.
- Evaluate exact 3D sphere–AABB distance (`closestPointOnBox <= apertureRadius`) and exact sphere–oriented-ellipsoid intersection (transforming `focusPoint` into the ellipsoid's inverse-yaw local frame and evaluating closest surface/interior distance against `apertureRadius`).
- Score intersecting candidates deterministically using angular prominence weighted by the precalculated landmark bit:

```text
// Non-binding exemplar: angular-prominence ranking formula
angularProminence = characteristicRadiusKpc / max(distToFocusKpc, characteristicRadiusKpc)
score = angularProminence * (isLandmark ? LANDMARK_WEIGHT : 1.0)
// Tie-break deterministically by ascending lexicographical entity ID.
```

- Truncate ranked candidates to `getApertureActiveCutoff(viewportWidthPx)` from `src/services/deviceTierService.ts`:
  - `40` on Mobile (`<= 767px`), `60` on Tablet (`768–1023px`), `96` on Desktop (`>= 1024px`), scaled by `runtimeCutoffMultiplier` (minimum `20`).
  - `getApertureActiveCutoff` is the single canonical cutoff accessor shared across `/galaxy` and `/neighbourhood`.

### 4.2 Throttled `SpatialEntityStore` Sync & `<BodiesPanel scope="galaxy" />`
- Inside `/galaxy`'s frame evaluator, compare the newly ranked ordered ID list against the last committed ID sequence using ordered element-by-element equality before scheduling a store commit.
- Gate commits to `SpatialEntityStore` (`scope: 'galaxy'`) through a `100 ms` trailing-edge throttle, guaranteeing at most `10 Hz` React store notifications during continuous camera panning or zooming while flushing the final resting pose.
- Drive both 3D `<CelestialEntity>` interactive reticles in `GalaxyScene` and `<BodiesPanel scope="galaxy" />` from the identical active aperture entity list.
- Implement `GalaxyBodiesSummary` (`scope: 'galaxy'`) in `src/services/details/detailsHierarchyTypes.ts`, `src/services/details/galaxyBodiesExtractor.ts`, `src/components/domain/BodiesPanel/BodiesPanel.tsx`, `BodiesGalaxyRegionRow` (full mandatory component quad), and `src/components/domain/BodiesPanel/hasActiveBodies.ts`:
  - Render intersecting regions ordered by angular prominence / distance from focus (`kpc` and `pc` structured `{ value, unit }` quantities via `<Quantity>` and `<Unit>`), canonical `<CelestialBadge>`, survey classification, confidence pip, and `/galaxy?focus=<slug>` links.
  - Synchronise row hover, selection, and focus states bidirectionally with `SpatialEntityStore`.

### 4.3 Universal `<DetailsPanel />` Resolution & `/galaxy?focus=<slug>` Hydration
- Resolve detail dossiers for every `LOD 0/1/2` structure lazily through `src/data/detailsRepository.ts` against `public/data/details/<0..z>.<hash>.json` (resolved via `manifest.json` and `details/routing.json`).
- Extend `FocusedEntityDetails` (`FocusedStructureEntityDetails` / `'galaxy-region'` dossier variant) in `src/services/details/focusedStructureDetails.ts` and `src/components/domain/DetailsPanel/` so every telemetry figure uses structured `{ value, unit }` (`StructuredQuantity`) objects:
  - Survey citations and source catalogue provenance.
  - Physical dimensions (`semiAxes` / `radius`) and heliocentric distance as `{ value, unit }` in `kpc` (or `pc` for compact sub-kiloparsec clouds).
  - Parallax or kinematic distance uncertainty (`± sigma`) when supplied in the detail record.
  - Local Standard of Rest radial velocity (`VLSR` in `km/s`) when supplied.
  - Mass (`M☉`), estimated age (`Myr` / `Gyr`), and member count when supplied.
  - Canonical `Confirmed`, `Candidate`, or `Projected` confidence badge and `<ConfidencePip />`.
  - Action CTAs (`DetailsActionControls.tsx`): `Centre on map` (`/galaxy?center=<slug>&focus=<slug>`) and `Zoom to Neighbourhood` on Sol (`/neighbourhood?center=sol` via the 3-beat `CrossScaleStageHost` transition per `GV-007`).
  - Omit Neighbourhood-only `System ID` and `Sector` rows when rendering galactic structures (`DetailsAstrometrySection.tsx`), displaying Galactic coordinates in `kpc` (or `pc` in `/neighbourhood`).
- Hydrate `/galaxy?focus=<slug>` on cold load by resolving `<slug>` via `details/routing.json`, `details/<0..z>.<hash>.json`, and search/tile indices, registering and focusing the target in `SpatialEntityStore`, and opening `<DetailsPanel />`.

### 4.4 Atomic `'theoretical'` → `'projected'` Confidence Cutover & `<MapLegend />`
- Perform a complete atomic cutover across `src/` and `scripts/` leaving zero `'theoretical'` shims, aliases, or identifiers:
  - **`DataConfidence`:** Define `export type DataConfidence = 'confirmed' | 'candidate' | 'projected' | 'unverified'` in `src/types/astro.ts` and update all references in `src/types/`, `src/services/`, `src/utils/`, and `src/components/`.
  - **`compactDataConstants.ts` & Codecs:** Map `'projected'` to code `3` in `CONFIDENCE_TO_CODE` / `CODE_TO_CONFIDENCE`; export `PROJECTED_SYSTEM_FLAGS` and `PROJECTED_BODY_FLAGS` replacing all `THEORETICAL_*_FLAGS`; rename `theoreticalFlags` to `projectedFlags` across types, `compactDataCodec.ts`, `compactEntityDecoder.ts`, and `scripts/pipeline/`.
  - **`isProjectedOrbit`:** Replace `isTheoreticalOrbit` across `detailsEntityTypes.ts`, `detailsTelemetryTypes.ts`, `focusedManifestMapper.ts`, `focusedPlanetDetails.ts`, `orbitalSchematicCollectors.ts`, and `DetailsPlanetTelemetrySection.tsx`.
  - **`confidencePipUtils.ts` & `<ConfidencePip />`:** Cut over `ConfidenceLevel` and `normalizeConfidence` so `'projected'` and `'low'` resolve to `{ canonical: 'projected', defaultLabel: 'Projected' }`.
  - **Tokens (`--color-status-projected`):** Replace `--confidence-theoretical*` tokens in `src/styles/tokens/semantic.css` (dark, light, and amoled themes) with `--color-status-projected` (`--color-status-projected-bg`, `--color-status-projected-glow`), updating `Badge.module.css` (`[data-confidence="projected"]`), `ConfidencePip.module.css`, `LegendGuideView.module.css`, `extractThreeColorTokens.ts`, `threeTokenDefaults.ts`, `src/types/threeTokens.ts`, and `paletteTheme.test.ts`.
  - **`<DetailsPanel />`, `<MapLegend />` (`src/content/guide/legendData.ts`) & `ui-visual-language.md`:** Update all confidence indicators, legend entries (`LEGEND_LINE_ENTRIES` `'projected-orbit'`, `LEGEND_CHROMATIC_ENTRIES` `'confidence-projected'`, `LEGEND_CONFIDENCE_LEVELS` `['confirmed', 'candidate', 'projected']`), and [`docs/design/ui-visual-language.md`](../../../docs/design/ui-visual-language.md), and include a dedicated **cartographic confidence symbology key** inside `<MapLegend />` / `legendData.ts` documenting stellar disc stipple, gas cloud hachures, cavity diagonal hatching, and `Confirmed` / `Candidate` / `Projected` tiers (including `A`-channel confidence-modulated dash and contour cadence per `GV-001`).

### 4.5 Corpus Indexing Fix, Scale-Aware Search Routing & Prefix Shards
- Update `getOrBuildCorpusIndex` in `src/services/search/searchCorpusHelpers.ts` so the `parts.extras` indexing loop processes entries across all categories (`stars`, `planets`, `structures`, `minor-bodies`, `layers`) uniformly, preserving star-preferred tie-breaking on shared slugs.
- Extend `SearchTargetView` (`src/services/search/searchTypes.ts`) and `OrbitTargetView` (`src/services/details/detailsNavigation.ts`) to `'galaxy' | 'neighbourhood' | 'system' | 'planet'`.
- Route `structures` search entries (`searchSelection.ts`, `buildEntityOrbitTargetHref`, `<SearchResultItem>`) using the precalculated scale discriminator emitted by the data pipeline so macro galactic regions target `targetView: 'galaxy'` (`/galaxy?focus=<slug>`) and local Neighbourhood structures target `targetView: 'neighbourhood'` (`/neighbourhood?focus=<slug>`).
- Load `public/data/search/galactic-catalog.<bucket>.<hash>.json` prefix shards (`0..z`) on demand in `<SearchPanel />` (`src/data/searchRepository.ts`, `asyncSearchExecutor.ts`, `useSearchExecution.ts`) via `resolveManifestDataUrl`, preserving `search/startup.<hash>.json <= 1.5 MiB` (`GV-008`).

## 5. Non-Functional Requirements

- **Hot-Path Allocation & Lookup Budget:** Spatial-hash grid queries inside `useFrame` execute in `O(1)` cell visits with zero heap allocations and zero `O(N)` catalogue scans.
- **Notification Rate Cap:** `SpatialEntityStore` aperture updates fire at `<= 10 Hz` (`100 ms` trailing-edge throttle) and emit zero notifications when ordered active IDs are unchanged.
- **Zero Legacy Shims & Guard Compliance:** Zero `'theoretical'` identifiers or aliases exist in `src/` or `scripts/`; zero hardcoded structure attributes exist in `src/`; `npm run check` (`lint`, `typecheck`, `audit:guards`, `audit:ui`, `audit:r3f`, `audit:budgets`) passes with zero warnings.
- **Design System & Testing Compliance:** New/modified components follow the mandatory 4-file quad, Tier 1 primitives, structured `{ value, unit }` quantities, CUBE `data-*` CSS Modules, and `@testing-library/react` `jsdom` tests.

## 6. Acceptance Criteria

1. Unit tests verify the spatial-hash uniform grid AABB index, exact sphere–AABB intersection, exact sphere–oriented-ellipsoid intersection, deterministic angular-prominence ranking, `getApertureActiveCutoff()` clamping (`40 / 60 / 96` scaled by `runtimeCutoffMultiplier`), ordered-ID equality, and `100 ms` trailing-edge throttle (`<= 10 Hz`).
2. `<BodiesPanel scope="galaxy" />` and 3D `<CelestialEntity>` reticles reflect identical active aperture entities in lockstep with bidirectional hover, selection, and focus sync.
3. Cold-loading `/galaxy?focus=<slug>` resolves any `LOD 0/1/2` structure from `public/data/details/<0..z>.<hash>.json` into `<DetailsPanel />`, displaying survey citations, `{ value, unit }` dimensions/distances, uncertainty, `VLSR`, mass/age/members, confidence badge, `Centre on map`, and `Zoom to Neighbourhood` on Sol.
4. Zero `'theoretical'` identifiers, CSS tokens, or shims exist in `src/` or `scripts/`; `DataConfidence`, `PROJECTED_SYSTEM_FLAGS`, `PROJECTED_BODY_FLAGS`, `isProjectedOrbit`, `confidencePipUtils.ts`, `--color-status-projected`, `<ConfidencePip />`, `<DetailsPanel />`, and `<MapLegend />` (`legendData.ts` with cartographic confidence symbology key) pass unit and Storybook tests across dark, light, and amoled themes.
5. `getOrBuildCorpusIndex` resolves non-star entries in `parts.extras`, `structures` search hits route deterministically to `targetView: 'galaxy'` or `'neighbourhood'`, and `<SearchPanel />` loads `public/data/search/galactic-catalog.<bucket>.<hash>.json` prefix shards on demand.
6. `npm run check`, `npm run build`, `npm run audit:bundle`, and `npm run test:coverage` pass with zero errors.
