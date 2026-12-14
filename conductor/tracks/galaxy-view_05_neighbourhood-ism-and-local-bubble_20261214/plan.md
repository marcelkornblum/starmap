# Implementation Plan: Neighbourhood-Scale Volumetric ISM & Local Bubble (`FS-016`)

## Phase 1: Sphere–Sphere Instrument Intersection in `neighbourhoodBodiesExtractor.ts`
- [ ] **Red/Green/Refactor**: Verify `data/seed/galactic-structures.json` and Neighbourhood data shards carry complete volumetric centre/radius/classification attributes for CLIC clouds, the `Local Bubble` cavity, and nearby rim molecular/dark cloud complexes with zero hardcoded entity literals in `src/`.
- [ ] **Red/Green/Refactor**: Implement zero-allocation 3D sphere–sphere `CartographicInstrument` intersection (`distance(instrumentCentre, cloudCentre) <= R_aperture + R_cloud`) in `neighbourhoodBodiesExtractor.ts` so overlapping clouds/cavities become `'active'` and surface in `<BodiesPanel scope="neighbourhood" />`, with colocated unit tests.
- [ ] **Phase 1 Checkpoint**: Run `standards` cleanup over touched files; verify `npm run lint`, `npm run typecheck`, `npm run audit:guards`, and `npm run test:coverage`; commit checkpoint.

## Phase 2: Shared Cartographic Hull Rendering in `GalacticScene` (`/neighbourhood`)
- [ ] **Red/Green/Refactor**: Wire Track 02's scale-agnostic `src/components/canvas/materials/` hatched/hachured hull shaders into a Neighbourhood ISM hull layer inside `GalacticScene` (`/neighbourhood`), rendering the `Local Bubble` (`45°` hatching), CLIC clouds, and rim molecular/dark cloud complexes with 3D `CartographicInstrument` scoping, `NOOP_RAYCAST`, zero `useFrame` allocations, and full GPU disposal.
- [ ] **Red/Green/Refactor**: Verify continuous `Local Bubble` alignment and symbology across `/galaxy` ↔ `/neighbourhood` transitions with colocated component/scene tests.
- [ ] **Phase 2 Checkpoint**: Run `standards` cleanup over touched files; verify `npm run lint`, `npm run typecheck`, `npm run audit:guards`, `npm run audit:r3f`, `npm run audit:ui`, and `npm run test:coverage`; commit checkpoint.

## Phase 3: Cross-Scale Verification & Multi-Viewport Visual Review
- [ ] **Red/Green/Refactor**: Add end-to-end integration tests confirming overlapping Neighbourhood ISM clouds/cavities populate `<BodiesPanel scope="neighbourhood" />` dynamically as the instrument moves and scale seamlessly across `/galaxy` ↔ `/neighbourhood`.
- [ ] **Phase 3 Checkpoint & Final Verification**: Run `standards` cleanup, `npm run check` (`lint`, `typecheck`, `audit:guards`, `audit:ui`, `audit:r3f`, `audit:budgets`), `npm run build`, `npm run audit:bundle`, `npm run test:coverage`, and 5-viewport `npm run capture:views` across `/neighbourhood` and `/galaxy` (390×844, 768×1024, 1024×768, 1440×900, 2560×1440); complete dual `code-review` + `architecture-review` and append Track 05 entry to `CHANGELOG.md`.
