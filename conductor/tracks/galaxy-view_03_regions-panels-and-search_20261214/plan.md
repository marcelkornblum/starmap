# Implementation Plan: Interactive Galactic Regions, Panels & Search

## Phase 1: Confidence Badge Alignment & Sphere–Ellipsoid Aperture Overlap
- [ ] **Red/Green/Refactor**: Unify `'theoretical'` / `'projected'` onto `'projected'` across `ObservationalConfidence`, `Badge.module.css`, and affected seed/runtime consumers with zero shims or aliases; update colocated badge and confidence tests.
- [ ] **Red/Green/Refactor**: Implement zero-allocation 3D sphere–ellipsoid intersection (`CartographicInstrument` sphere vs `GalaxyRegionRecord` oriented ellipsoid / point anchor) and `<BodiesPanel scope="galaxy" />` selector/extractor with comprehensive unit tests.
- [ ] **Phase 1 Checkpoint**: Run `standards` cleanup over touched files; verify `npm run lint`, `npm run typecheck`, `npm run audit:guards`, `npm run audit:ui`, and `npm run test:coverage`; commit checkpoint.

## Phase 2: Region Focusing (`?focus=<slug>`), 3D Picking & `<DetailsPanel />` Dossiers
- [ ] **Red/Green/Refactor**: Wire 3D region picking, `<BodiesPanel scope="galaxy" />` selection, and `?focus=<slug>` deep-link resolution to frame the target region inside `CartographicInstrument` and open `<DetailsPanel />`, with colocated interaction and URL-sync tests.
- [ ] **Red/Green/Refactor**: Implement `<DetailsPanel />` macro-region dossier view (reticle, aligned `confirmed` / `candidate` / `projected` badge, structured `kpc` telemetry and extent, provenance/regime, `Centre on map`, and `Zoom to Neighbourhood` on Sol triggering the 3-beat dive) with `@testing-library/react` component tests.
- [ ] **Phase 2 Checkpoint**: Run `standards` cleanup over touched files; verify `npm run lint`, `npm run typecheck`, `npm run audit:guards`, `npm run audit:ui`, `npm run audit:r3f`, and `npm run test:coverage`; commit checkpoint.

## Phase 3: Search `structures` Integration & Multi-Viewport Verification
- [ ] **Red/Green/Refactor**: Index `regions.json` macro regions into Search's `structures` category (`k: 5`) with `targetView: 'galaxy'` routing to `/galaxy?focus=<slug>` while preserving `/neighbourhood?focus=<slug>` for Neighbourhood structures; verify with search indexing and navigation tests.
- [ ] **Phase 3 Checkpoint & Final Verification**: Run `standards` cleanup, `npm run check` (`lint`, `typecheck`, `audit:guards`, `audit:ui`, `audit:r3f`, `audit:budgets`), `npm run build`, `npm run audit:bundle`, `npm run test:coverage`, and multi-viewport `npm run capture:views` across `/galaxy` and `/galaxy?focus=<slug>` (390×844, 768×1024, 1024×768, 1440×900, 2560×1440); complete dual `code-review` + `architecture-review` and append Track 03 entry to `CHANGELOG.md`.
