# Galaxy View Initiative — Decision Log

Central register of exploratory decisions carried from the `poc/galaxy-view` prototype (`5cf15317`) and open specification decisions required before implementation begins.

---

## Exploratory Visual Decisions (Validated in PoC)

| ID | Topic | Decision | Rationale |
| :--- | :--- | :--- | :--- |
| **GV-001** | Core Visual Language | Ordnance Survey-style perspective-invariant screen-space cartographic shading: `8 × 6px` halftone stipple dots for the stellar disc, staggered horizontal broken-stroke hachures (`—  —  —`) for gas clouds, and `45°` diagonal hairline hatching (`////`) for evacuated bubble cavities, with zero rim outlines. | Avoids fake 3D star-field points, eliminates smooth airbrush vs crisp reticle clashes, and makes all three region classes instantaneously distinguishable at every zoom level. |
| **GV-002** | Anti-Moiré & Banding Invariants | Exact integer CSS-pixel pitches, orthogonal pattern topologies (no stacked mismatched dot grids), smooth analytical ellipsoid meshes (no voxel Marching Tetrahedra), and continuous raymarch density (no hard `floor(rawD * 7)` quantisation in stipple mode). | Eliminated sub-pixel row shimmer, beat-frequency interference waves, octagonal voxel normal facets, and raymarch wood-grain slicing observed in earlier PoC iterations. |
| **GV-003** | Dynamic 3D Instrument Scoping | Scope full stippled volume and hatched hulls strictly to the live **3D spherical bounds** (`length(worldPos - focusPoint) <= apertureRadius`) of `CartographicInstrument`, dropping outer volumetric density to near-zero (`0.07`), outer hulls to `16%` hatched ghosts, and projecting hairline `Z=0` density contours outside the sphere. Clamp `SpatialFrameProvider` min distance via `Math.min(3.5, frame.camera.minDistance)`. | Keeps the instrument strictly screen-constant across `0.55–95 kpc`, moves the volumetric lens dynamically with pan/orbit/zoom, and preserves quiet surrounding galactic context without visual clutter. |

---

## Open Decisions Required Before Implementation (Blocking)

The following decisions are **unratified** and must be resolved one by one during formal specification of Track 01 (`galaxy-view_01_macro-galaxy-view_20261214`):

1. **Data Pipeline Scope & Source Selection**: Which exact Phase 1 empirical datasets (e.g. Vergely et al. + Reid et al. + Miville-Deschênes + Local Bubble mesh) ship first vs parametric fallbacks, and exact binary shard size/format (`public/data/galaxy/*`).
2. **Scale Hierarchy & Routing**: Exact URL/navigation behaviour between `/galaxy` (`kpc`), `/neighbourhood` (`pc`), `/system/$systemId` (`AU`), and `/planet/$planetId` (`km`), including Breadcrumbs, Minimap unit formatting (`kpc` vs `pc`), and zoom-dive transitions into Sol / Local Cavity.
3. **Interactive Selection & Telemetry Surfaces**: What happens when a user clicks or focuses a galactic region (spiral arm, bar, cloud, bubble, landmark) in `<BodiesPanel />`, `<DetailsPanel />`, and `<SearchPanel />`, including confidence tier badges (`confirmed` / `candidate` / `projected`).
4. **Vertical Scale (`Z Exaggeration`) UX**: Whether `Z Exaggeration` is user-adjustable, preset-driven, or fixed, and how its distortion is communicated in the HUD.
5. **Relationship to `FS-016` (Neighbourhood-Scale ISM)**: Whether Local Bubble / CLIC clouds in Neighbourhood View share the same hatched/hachured shader primitives or remain decoupled in `conductor/backlog.md`.
