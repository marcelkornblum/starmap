# Specification: Interactive Galactic Regions, Panels & Search

## 1. Overview

Connect `/galaxy` macro regions (`regions.json`) to Starmap's spatial discovery, inspection, and search systems per ratified decisions `GV-008` and `GV-009` in [`decision-log.md`](../../initiatives/galaxy-view/decision-log.md): 3D sphere–ellipsoid aperture overlap (supporting 1:N `hulls[]`) synced to `SpatialEntityStore` and `<BodiesPanel scope="galaxy" />`, `?focus=<slug>` region framing via `SpatialViewport` entity anchors and dedicated `'galaxy-region'` `<DetailsPanel />` dossiers, complete `'theoretical'` → `'projected'` cutover across types/tokens/UI, and scale-aware Search `structures` integration (`targetView: 'galaxy'`).

## 2. Scope

- 3D selection & aperture overlap:
  - Keep `NOOP_RAYCAST` on `SoftFeatureHullsLayer` decorative ellipsoid meshes and route all 3D selection cleanly through `SpatialViewport` entity anchors (reticle landmarks).
  - Decouple galactic region aperture evaluation from `useActiveStarsStore` star-count cutoffs.
  - Quantise `/galaxy` aperture radius at `0.02 kpc` and evaluate zero-allocation 3D sphere–ellipsoid overlap across 1:N `hulls[]` per `GalaxyRegionRecord`, syncing active regions into `SpatialEntityStore` to feed `<BodiesPanel scope="galaxy" />`.
- Interactive region clicking, `?focus=<slug>` resolution, and `'galaxy-region'` `<DetailsPanel />` dossiers:
  - Dedicated `'galaxy-region'` variant on `FocusedEntityDetails` using structured `{ value, unit }` quantities per `conductor/code_styleguides/components.md` (zero `System ID`, `Sector`, or `J2000 pc` leakage).
  - Expand `CelestialClassification` (`'ism'`, `'nebula'`, `'supernova-remnant'`, `'black-hole'`) for class-appropriate reticles.
  - Strictly canonical confidence labels (`Confirmed` / `Candidate` / `Projected`) inside `<Badge confidence={...}>` (never category prose).
  - Kiloparsec (`kpc`) telemetry and extent (`galactocentricRadiusKpc`, `heliocentricDistanceKpc`, semi-axes / span), provenance and data regime metadata (`empirical` / `radio-kinematic` / `parametric`), extended `buildCenterEntityHref` (`src/services/details/detailsCamera.ts`) for `Centre on map`, and parameterised dive CTA (`"Zoom to Neighbourhood"` on Sol targeting `/neighbourhood?center=sol`).
- Complete `'theoretical'` → `'projected'` clean cutover (zero backwards-compatible shims or legacy aliases) across:
  - `src/types/astro.ts`
  - `src/utils/compactDataConstants.ts`
  - `ConfidencePip` (`confidencePipUtils.ts`, `ConfidencePip.module.css`)
  - `src/styles/tokens/semantic.css` (dark & light `--confidence-projected*` tokens)
  - `src/types/threeTokens.ts`, `src/utils/extractThreeColorTokens.ts`, `src/utils/threeTokenDefaults.ts`
  - `Badge.module.css`
  - `docs/design/ui-visual-language.md`
  - Seed data, generated shards (`npm run data:build` / `npm run data:fixture`), and tests.
- Search index integration:
  - Add compact scale discriminator to `CompactSearchEntry`.
  - Extend `SearchTargetView`, `OrbitTargetView` (`src/services/details/detailsNavigation.ts`), `searchFramingPolicy.ts`, `searchSelection.ts`, and `SearchResultItem.tsx` for `'galaxy'` with `kpc` distance formatting and camera framing.
  - Index macro galactic regions into Search's `structures` category (`k: 5`) with `targetView: 'galaxy'` routing to `/galaxy?focus=<slug>`, while Neighbourhood structures continue routing to `/neighbourhood?focus=<slug>`, and deduplicate/disambiguate `sagittarius-a-star` and `local-bubble` cleanly across scales.
- Strictly zero extra HUD display toggles or sliders on `/galaxy` (`GV-009`).

## 3. Out of Scope

- Empirical 3D dust/maser/CO/H II survey ingestion in `scripts/pipeline/galaxyField.ts` (Track 05).
- Neighbourhood-scale volumetric ISM rendering (`FS-016`) and sphere–sphere CLIC overlap in `neighbourhoodBodiesExtractor.ts` (Track 06).

## 4. Functional Requirements

### 4.1 3D Selection, Sphere–Ellipsoid Aperture Overlap & `SpatialEntityStore`
- `SoftFeatureHullsLayer` decorative meshes retain `NOOP_RAYCAST`; all 3D region picking flows through `SpatialViewport` entity anchors (reticle landmarks).
- Aperture overlap evaluation is completely decoupled from `useActiveStarsStore` star-count cutoffs, quantises `/galaxy` aperture radius at `0.02 kpc`, and tests intersection between the live 3D `CartographicInstrument` sphere (`focusPoint`, `apertureRadius` in kpc) and each `GalaxyRegionRecord` (including 1:N `hulls[]` oriented ellipsoids or point anchor when `hulls` / `semiAxesKpc` are omitted).
- Zero per-frame allocations when recomputing active regions as the user pans, orbits, or zooms `/galaxy`; overlapping regions sync to `SpatialEntityStore` and populate `<BodiesPanel scope="galaxy" />` with structured `{ value, unit: 'kpc' }` distance/extent formatting.

### 4.2 Region Focus (`?focus=<slug>`), `FocusedEntityDetails` & `<DetailsPanel />` Dossiers
- Clicking a region via `SpatialViewport` entity anchors or `<BodiesPanel scope="galaxy" />` updates `?focus=<slug>`, smoothly frames the region inside `CartographicInstrument`, and opens `<DetailsPanel />`.
- Direct navigation to `/galaxy?focus=<slug>` resolves the matching region once `regions.json` loads, frames it, and opens `<DetailsPanel />`.
- `FocusedEntityDetails` adds a dedicated `'galaxy-region'` variant using structured `{ value, unit }` quantities (`components.md`) with zero `System ID` / `Sector` / `J2000 pc` leakage.
- `CelestialClassification` expands to include `'ism'`, `'nebula'`, `'supernova-remnant'`, and `'black-hole'`.
- `<DetailsPanel />` displays the class-appropriate reticle, strictly canonical `<Badge confidence={...}>` (`Confirmed` / `Candidate` / `Projected` — never category prose), structured `kpc` telemetry and extent, provenance/regime, `Centre on map` via extended `buildCenterEntityHref` (`src/services/details/detailsCamera.ts`), and parameterised dive CTA (`"Zoom to Neighbourhood"` on Sol targeting `/neighbourhood?center=sol` via the 3-beat `CrossScaleStageHost` dive).

### 4.3 Complete `'theoretical'` → `'projected'` Clean Cutover
- Unify `'theoretical'` and `'projected'` onto `'projected'` with zero backwards-compatible shims or legacy aliases across `src/types/astro.ts`, `src/utils/compactDataConstants.ts`, `ConfidencePip` (`confidencePipUtils.ts`, `ConfidencePip.module.css`), `src/styles/tokens/semantic.css` (dark & light `--confidence-projected*` tokens), `src/types/threeTokens.ts`, `src/utils/extractThreeColorTokens.ts`, `src/utils/threeTokenDefaults.ts`, `Badge.module.css`, `docs/design/ui-visual-language.md`, seed data, regenerated data shards, and tests.

### 4.4 Search `structures` Indexing, Scale Discriminator & Disambiguation
- Add a compact scale discriminator to `CompactSearchEntry` and extend `SearchTargetView`, `OrbitTargetView` (`src/services/details/detailsNavigation.ts`), `searchFramingPolicy.ts`, `searchSelection.ts`, and `SearchResultItem.tsx` for `'galaxy'` (`kpc` distance formatting and camera framing).
- Index macro regions into Search's `structures` category (`k: 5`) with `targetView: 'galaxy'` routing to `/galaxy?focus=<slug>`, preserving `/neighbourhood?focus=<slug>` for Neighbourhood structures, and deduplicating/disambiguating `sagittarius-a-star` and `local-bubble` cleanly across both scales.

## 5. Non-Functional Requirements

- **Design system & component guardrails (`audit:ui`)**: Use Tier 1 Interface Primitives, structured `{ value, unit }` quantities (`components.md`), and regulated badges (`Confirmed` / `Candidate` / `Projected`), CSS Modules only, zero inline styles, zero dynamic `className` concatenation, and mandatory file quads for any new UI components.
- **Zero hardcoded entities (`audit:guards`)**: All region names, slugs, confidence tiers, and provenance strings flow strictly from `regions.json` via `galaxyRepository.ts`.
- **No extra HUD chrome (`GV-009`)**: No layer toggles, Z-exaggeration sliders, or shader debug controls added to `/galaxy`.

## 6. Acceptance Criteria

1. Panning/zooming `/galaxy` updates `SpatialEntityStore` and `<BodiesPanel scope="galaxy" />` cleanly via 3D sphere–ellipsoid overlap (across 1:N `hulls[]`, quantised at `0.02 kpc`, decoupled from `useActiveStarsStore`), while `SoftFeatureHullsLayer` keeps `NOOP_RAYCAST` and 3D picking routes through `SpatialViewport` entity anchors.
2. Focusing a region updates `?focus=<slug>`, frames it inside the instrument, and opens the `'galaxy-region'` `<DetailsPanel />` dossier with expanded `CelestialClassification` reticle, strictly canonical `Confirmed` / `Candidate` / `Projected` badge, structured `kpc` telemetry (`components.md`, zero `System ID`/`Sector`/`J2000 pc` leakage), provenance, `Centre on map` (`buildCenterEntityHref`), and `"Zoom to Neighbourhood"` on Sol targeting `/neighbourhood?center=sol`.
3. Zero occurrences of `'theoretical'` confidence shims remain across types, tokens (`semantic.css` dark/light `--confidence-projected*`), Three tokens, `ConfidencePip`, `Badge.module.css`, `ui-visual-language.md`, shards, or tests.
4. Search indexes macro regions (`k: 5`, scale discriminator, `kpc` formatting, `'galaxy'` framing/routing, deduplicated/disambiguated `sagittarius-a-star` and `local-bubble`), while `npm run check`, `npm run build`, `npm run audit:bundle`, `npm run test:coverage`, and 5-viewport `npm run capture:views` pass cleanly.
