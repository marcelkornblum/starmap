# Specification: Interactive Galactic Regions, Panels & Search

## 1. Overview

Connect `/galaxy` macro regions (`regions.json`) to Starmap's spatial discovery, inspection, and search systems per ratified decisions `GV-008` and `GV-009` in [`decision-log.md`](../../initiatives/galaxy-view/decision-log.md): 3D sphere–ellipsoid aperture overlap feeding `<BodiesPanel scope="galaxy" />`, `?focus=<slug>` region framing and `<DetailsPanel />` macro-region dossiers, clean `'projected'` / `'theoretical'` badge token alignment, and Search `structures` integration (`targetView: 'galaxy'`).

## 2. Scope

- 3D sphere–ellipsoid aperture intersection helper and `<BodiesPanel scope="galaxy" />` integration listing active galactic regions intersecting the live `CartographicInstrument` sphere.
- Interactive region clicking and URL `?focus=<slug>` resolution framing the target region inside the `CartographicInstrument` and opening `<DetailsPanel />`.
- Macro-region dossiers inside `<DetailsPanel />`:
  - Class-appropriate reticle.
  - Regulated `ObservationalConfidence` badge (`confirmed` / `candidate` / `projected`).
  - Kiloparsec (`kpc`) telemetry and extent (`galactocentricRadiusKpc`, `heliocentricDistanceKpc`, semi-axes / span as structured `{ value, unit }` quantities).
  - Provenance and data regime metadata (`empirical` / `radio-kinematic` / `parametric`).
  - `Centre on map` action and `Zoom to Neighbourhood` action on Sol (`diveTargetRoute: '/neighbourhood'`).
- Clean cutover aligning the existing `'theoretical'` vs `'projected'` naming discrepancy in `Badge.module.css` and `ObservationalConfidence` (zero backwards-compatible shims or legacy aliases).
- Search index integration: index macro galactic regions into Search's `structures` category (`k: 5`) with `targetView: 'galaxy'` routing to `/galaxy?focus=<slug>`, while existing Neighbourhood structures continue routing to `/neighbourhood?focus=<slug>`.
- Strictly zero extra HUD display toggles or sliders on `/galaxy` (`GV-009`).

## 3. Out of Scope

- Empirical 3D dust/maser/CO/H II survey ingestion in `scripts/pipeline/galaxyField.ts` (Track 04).
- Neighbourhood-scale volumetric ISM rendering (`FS-016`) and sphere–sphere CLIC overlap in `neighbourhoodBodiesExtractor.ts` (Track 05).

## 4. Functional Requirements

### 4.1 3D Sphere–Ellipsoid Aperture Overlap & `<BodiesPanel scope="galaxy" />`
- Test intersection between the live 3D `CartographicInstrument` sphere (`focusPoint`, `apertureRadius` in kpc) and each `GalaxyRegionRecord` oriented ellipsoid (`positionKpc`, `semiAxesKpc`, `yawDeg`) or point anchor (when `semiAxesKpc` is omitted).
- Zero per-frame allocations when recomputing active regions as the user pans, orbits, or zooms `/galaxy`.
- `<BodiesPanel scope="galaxy" />` displays active overlapping regions ordered cleanly with structured `{ value, unit: 'kpc' }` distance/extent formatting.

### 4.2 Region Focus (`?focus=<slug>`) & `<DetailsPanel />` Dossiers
- Clicking a region in the 3D scene or `<BodiesPanel scope="galaxy" />` updates `?focus=<slug>`, smoothly frames the region inside `CartographicInstrument`, and opens `<DetailsPanel />`.
- Direct navigation to `/galaxy?focus=<slug>` resolves the matching region once `regions.json` loads, frames it, and opens `<DetailsPanel />`.
- `<DetailsPanel />` displays reticle classification, `ObservationalConfidence` badge (`confirmed` / `candidate` / `projected`), structured `kpc` telemetry and extent, provenance/regime, `Centre on map`, and `Zoom to Neighbourhood` on Sol (executing the 3-beat `CrossScaleStageHost` dive).

### 4.3 Confidence Badge Alignment (`Badge.module.css` & `ObservationalConfidence`)
- Perform a clean cutover unifying `'theoretical'` and `'projected'` onto `'projected'` across `ObservationalConfidence`, `Badge.module.css` `data-*` selectors, data/seed records, and tests, leaving zero fallback aliases or shims.

### 4.4 Search `structures` Indexing
- Index macro regions into Search's `structures` category (`k: 5`) carrying `targetView: 'galaxy'` and canonical `slug`.
- Selecting a `targetView: 'galaxy'` structure result routes to `/galaxy?focus=<slug>`; selecting a Neighbourhood structure continues routing to `/neighbourhood?focus=<slug>`.

## 5. Non-Functional Requirements

- **Design system & component guardrails (`audit:ui`)**: Use Tier 1 Interface Primitives and regulated badges, CSS Modules only, zero inline styles, zero dynamic `className` concatenation, and mandatory file quads for any new UI components.
- **Zero hardcoded entities (`audit:guards`)**: All region names, slugs, confidence tiers, and provenance strings flow strictly from `regions.json` via `galaxyRepository.ts`.
- **No extra HUD chrome (`GV-009`)**: No layer toggles, Z-exaggeration sliders, or shader debug controls added to `/galaxy`.

## 6. Acceptance Criteria

1. Panning/zooming `/galaxy` dynamically updates `<BodiesPanel scope="galaxy" />` using 3D sphere–ellipsoid overlap with the `CartographicInstrument`.
2. Clicking or focusing a region updates `?focus=<slug>`, frames it inside the instrument, opens `<DetailsPanel />` with reticle, aligned `confirmed` / `candidate` / `projected` badge, `kpc` telemetry, provenance, `Centre on map`, and `Zoom to Neighbourhood` on Sol.
3. Searching for a galactic region returns it under `structures` (`k: 5`) and routes to `/galaxy?focus=<slug>`, while Neighbourhood structures still route to `/neighbourhood?focus=<slug>`.
4. `npm run check` (`lint`, `typecheck`, `audit:guards`, `audit:ui`, `audit:r3f`, `audit:budgets`), `npm run build`, `npm run audit:bundle`, `npm run test:coverage`, and 5-viewport `npm run capture:views` visual review on `/galaxy` and `/galaxy?focus=<slug>` all pass.
