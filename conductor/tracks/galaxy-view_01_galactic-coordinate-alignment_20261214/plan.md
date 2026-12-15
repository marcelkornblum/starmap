# Implementation Plan: Neighbourhood Galactic Coordinate Alignment

## Phase 1: IAU J2000 Equatorial → Galactic Coordinate Core
- [x] **Red/Green/Refactor**: Add exact IAU J2000 Equatorial ↔ Galactic rotation matrix constants (`NCP_GALACTIC_UNIT`) and pure rotation helpers (`equatorialCartesianToGalactic`, `equatorialToGalacticCartesian`) in `src/utils/astroCoordinates.ts` with colocated unit tests (`src/utils/astroCoordinates.test.ts`) asserting `Sgr A*` → `+X`, NGP → `+Z`, Polaris → `NCP_GALACTIC_UNIT`, orthogonality (`det = +1`), and distance invariance. (`src/utils/astroCoordinates.ts`, `src/types/astro.ts`, `src/types/astroStructures.ts`)
- [x] **Red/Green/Refactor**: Update `computeGaiaKinematics` / kinematic vector rotation tests so 3D space velocities transform through the identical Galactic rotation matrix. (`scripts/pipeline/hygCrossMatch.ts`)
- [x] **Phase 1 Checkpoint**: Run `standards` cleanup over touched files; verify `npm run lint`, `npm run typecheck`, `npm run audit:guards`, and `npm run test:coverage`; commit checkpoint.

## Phase 2: Pipeline, Seed Unification & Shard Regeneration
- [~] **Red/Green/Refactor**: Audit and reconcile all 45 entries in `data/seed/galactic-structures.json` into unified Heliocentric Galactic J2000 pc (converting Equatorial-frame ISM/cloud entries, verifying `sagittarius-a-star` at `[8178, 0, 0]`, and reconciling `local-bubble` centre/radius to Zucker et al. 2022), updating colocated seed validation tests.
- [~] **Red/Green/Refactor**: Wire Equatorial → Galactic coordinate and velocity rotation into `scripts/pipeline/gaiaPipeline.ts`, `scripts/pipeline/galacticStructures.ts`, `scripts/pipeline/gaiaSeedIngest.ts`, `scripts/pipeline/standaloneExoHostIngest.ts`, and `scripts/pipeline/exoplanetHosts.ts`, updating pipeline unit tests.
- [~] **Red/Green/Refactor**: Regenerate full production shards (`npm run data:build`) and deterministic CI fixtures (`npm run data:fixture` + `tests/fixtures/*`), and verify `npm run audit:budgets`.
- [ ] **Phase 2 Checkpoint**: Run `standards` cleanup over touched files; verify `npm run lint`, `npm run typecheck`, `npm run audit:guards`, `npm run audit:budgets`, and `npm run test:coverage`; commit checkpoint.

## Phase 3: Earth-Sky Framing, UI Label & Full Verification
- [ ] **Red/Green/Refactor**: Update `computeEarthSkyFraming` (`src/utils/earthSkyFraming.ts` + `earthSkyFraming.test.ts`) to orient constellation views around `NCP_GALACTIC_UNIT` with polar fallback so constellations stay upright in Galactic XYZ.
- [ ] **Red/Green/Refactor**: Update `DetailsAstrometrySection.tsx` + `DetailsAstrometrySection.test.tsx` (`Coordinates (Galactic pc)`) and update coordinate-asserting unit/E2E tests (`e2e/`, `tests/fixtures/`).
- [ ] **Phase 3 Checkpoint & Final Verification**: Run `standards` cleanup, full `npm run check`, `npm run build`, `npm run audit:bundle`, `npm run test:coverage`, `npm run test:e2e`, dual `code-review` + `architecture-review`, live 5-viewport `npm run capture:views` verifying upright constellations and `CORE 000°` alignment toward `Sgr A*`, and append Track 01 entry to `CHANGELOG.md`.
