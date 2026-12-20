# Specification: Neighbourhood Galactic Coordinate Alignment

## 1. Overview

Align `/neighbourhood` onto true **Heliocentric Galactic J2000 XYZ** coordinates (`+X` toward the Galactic Centre `Sgr A*` at $(l=0^\circ, b=0^\circ)$, `+Y` along Galactic rotation $l=90^\circ$, `+Z` toward the North Galactic Pole $b=+90^\circ$, Sol at `[0, 0, 0]`) per ratified decision `GV-011` in [`decision-log.md`](../../initiatives/galaxy-view/decision-log.md).

Currently, `GALACTIC_FRAME` (`src/config/referenceFrames.ts`) labels `+X` as `CORE 000°`, `+Y` as `ORB 090°`, and tilts `SYSTEM_FRAME` by `60.19°` (Galactic-to-Ecliptic inclination), yet the offline data pipeline stores Equatorial J2000 Cartesian positions (`+X` → RA 0h, `+Z` → North Celestial Pole) and `data/seed/galactic-structures.json` mixes Equatorial and Galactic entries (`taurus-molecular-cloud` Equatorial vs `sagittarius-a-star` Galactic). Eliminating that frame contradiction upfront ensures zero sky rotation (`~63°–120°`) between `/galaxy` and `/neighbourhood` when zooming across Sol and makes `CORE 000°`, `ORB 090°`, and the `60.19°` System tilt astronomically accurate.

## 2. Scope

- Pure IAU J2000 Equatorial ↔ Heliocentric Galactic rotation helpers in `src/utils/astroCoordinates.ts` (`equatorialCartesianToGalactic`, `equatorialToGalacticCartesian`, `NCP_GALACTIC_UNIT`).
- Pipeline coordinate conversion for both 3D positions and 3D space velocity vectors (`vx, vy, vz`) across:
  - `scripts/pipeline/gaiaPipeline.ts`
  - `scripts/pipeline/galacticStructures.ts`
  - `scripts/pipeline/gaiaSeedIngest.ts`
  - `scripts/pipeline/standaloneExoHostIngest.ts`
  - `scripts/pipeline/exoplanetHosts.ts`
- Clean frame unification and landmark reconciliation in `data/seed/galactic-structures.json`:
  - Convert all 45 seed structures into consistent Heliocentric Galactic J2000 pc.
  - Reconcile `local-bubble` centre and canonical dimensions (Zucker et al. 2022) and establish single authoritative ownership of `sagittarius-a-star` and `local-bubble` across Layer 3 seeds.
- Earth-sky constellation framing update in `src/utils/earthSkyFraming.ts`: replace the hardcoded Equatorial Z-up vector with `NCP_GALACTIC_UNIT` (with polar singularity fallback) so constellation views behind Sol remain upright relative to the celestial equator.
- UI astrometry coordinate label update in `src/components/domain/DetailsPanel/DetailsAstrometrySection.tsx` (`Coordinates (Galactic pc)`).
- Full regeneration of production shards (`npm run data:build`) and CI fixture shards (`npm run data:fixture`) plus updates to coordinate-sensitive unit/E2E test assertions.

## 3. Out of Scope

- Galaxy macro binary fields (`disc-density.bin`, `local-cavity-density.bin`, `regions.json`) and `galaxyRepository.ts` (Track 02).
- `/galaxy` route, `MACRO_GALAXY_FRAME`, volumetric shaders, and 3D scene rendering (Track 03).
- `'galaxy-region'` dossiers, `'theoretical'` → `'projected'` confidence cutover, and Search `targetView: 'galaxy'` (Track 04).
- Empirical 3D dust/maser/CO tomography (`Vergely`, `Edenhofer`, etc.) (Track 05) and Neighbourhood ISM hull rendering (`FS-016`) (Track 06).

## 4. Functional Requirements

### 4.1 IAU J2000 Equatorial → Galactic Rotation (`src/utils/astroCoordinates.ts`)
- Use the standard IAU 1958 / Hipparcos J2000 Equatorial-to-Galactic orthogonal rotation matrix $R_{\text{eq}\to\text{gal}}$ ($\alpha_{\text{NGP}} = 192.85948^\circ$, $\delta_{\text{NGP}} = +27.12825^\circ$, $l_{\text{NCP}} = 122.93192^\circ$).
- Provide pure, zero-allocation helpers:
  - `equatorialCartesianToGalactic(x, y, z)` (and mutable target overload if needed).
  - `equatorialToGalacticCartesian(raHours, decDeg, distPc)` rotating `(x, y, z)` into Heliocentric Galactic J2000 pc.
  - `NCP_GALACTIC_UNIT`: exact unit vector of Earth's North Celestial Pole $(0, 0, 1)_{\text{eq}}$ expressed in Heliocentric Galactic XYZ (`R_eq_to_gal * [0, 0, 1]`).
- Rotate 3D space velocity vectors (`computeGaiaKinematics`) through the identical $R_{\text{eq}\to\text{gal}}$ matrix so proper-motion / radial-velocity tails align with Galactic positions.

### 4.2 Pipeline & Seed Unification
- Apply $R_{\text{eq}\to\text{gal}}$ consistently in all pipeline ingestion paths (`gaiaPipeline.ts`, `galacticStructures.ts`, `gaiaSeedIngest.ts`, `standaloneExoHostIngest.ts`, `exoplanetHosts.ts`).
- Convert all Equatorial entries in `data/seed/galactic-structures.json` into pure Heliocentric Galactic J2000 pc (eliminating mixed frames), preserve exact Galactic landmarks (`sagittarius-a-star` along `+X`, `orion-nebula`), and reconcile `local-bubble` centre/radius to match Zucker et al. (2022) and downstream Track 02/06 expectations.
- Confirm `SYSTEM_FRAME` (`planeInclinationDeg: 60.19`) and `GALACTIC_FRAME` bearings (`CORE 000°` at `+X`, `ORB 090°` at `+Y`) match the rotated star and structure coordinates without adding backwards-compatible coordinate shims.

### 4.3 Earth-Sky Constellation Framing & Astrometry UI
- Update `computeEarthSkyFraming` (`src/utils/earthSkyFraming.ts`) so `worldUp` uses `NCP_GALACTIC_UNIT` when `|dot(lookDir, NCP_GALACTIC_UNIT)| <= POLAR_DOT_THRESHOLD` (falling back orthogonally near the poles), keeping every constellation oriented upright as seen from Earth.
- Restore Galactic `up = [0, 0, 1]` on perspective camera transitions when exiting an `earth-sky` constellation viewpoint (e.g. closing `LayerCard`, switching layers, searching, or `?center=` focus) without disturbing locked orthographic views.
- Update `DetailsAstrometrySection.tsx` label from `Coordinates (J2000 pc)` to `Coordinates (Galactic pc)`.

## 5. Non-Functional Requirements

- **Orthonormality & Precision**: $\det(R_{\text{eq}\to\text{gal}}) = +1$ and Euclidean distances `hypot(x, y, z)` from Sol are preserved to floating-point precision (`< 1e-9` error).
- **Zero shims**: Complete cutover across pipeline builders, seed files, shards, and test fixtures—zero dual-frame conversion hacks at runtime.
- **Deterministic data pipeline**: `npm run data:build` and `npm run data:fixture` execute cleanly and pass `npm run audit:budgets` with zero orphan files.

## 6. Acceptance Criteria

1. Unit tests verify `Sgr A*` (`RA=17h45m40s, Dec=-29°00′28″`) maps onto `+X` (`l ≈ 0°, b ≈ 0°`), the North Galactic Pole (`RA=12h51m26s, Dec=+27°07′42″`) maps onto `+Z`, Polaris maps onto `NCP_GALACTIC_UNIT`, and distances from Sol are invariant.
2. All 45 entities in `data/seed/galactic-structures.json` and all stars/clusters/exoplanet hosts emitted by `npm run data:build` and `npm run data:fixture` sit consistently in Heliocentric Galactic J2000 pc.
3. `computeEarthSkyFraming` produces upright Earth-sky constellation camera frames in Galactic XYZ, verified by unit tests and 5-viewport visual capture (`npm run capture:views`).
4. `npm run check`, `npm run build`, `npm run audit:bundle`, `npm run test:coverage`, and `npm run test:e2e` all pass cleanly.
