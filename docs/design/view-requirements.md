# View Requirements Specification

This document records the canonical inventory of screens, URL paths, information requirements, data contracts, and on-screen user actions across Starmap.

> [!NOTE]
> Entries in this document specify **screen boundaries, URL paths, information requirements, data contracts, user triggers, and state transitions**—focusing strictly on what appears on-screen rather than ephemeral styling details.

---

## 1. Feature & Journey Matrix

| Journey | Core User Goal | Route Scope |
| :--- | :--- | :--- |
| **Target Acquisition & Travel Planning** | Locate target star, inspect intrinsic system summary, benchmark travel times, enter system, inspect planet | `/neighbourhood`, `/system/$systemId`, `/planet/$planetId` |
| **Candidate Hunting & Territory Mapping** | Set spatial anchor, filter by radius & habitability intent, sync 2D candidate list ↔ 3D starfield, plot multi-leg route | `/neighbourhood?select=...&route=...` |
| **Serendipitous Discovery** | Browse curated layers, view overview and stop narrative hooks, step through tour waypoints, and inspect or enter target worlds | `/discover`, `/discover/system/$systemId`, `/discover/planet/$planetId` (`?layer=...`) |
| **Classification Deep-Dive** | Deep-link to classifications, inspect parameter ranges & Relative Parameter Comparator against anchors, browse Category Index | `/guide/star-types/*`, `/guide/planet-types/*`, `/guide/metrics/*`, `/guide/hazards/*` |
| **Intra-System Logistics & Orbital Timing** | Select departure/arrival bodies in system, compare Hohmann vs Torchship transfers, inspect synodic windows | `/system/$systemId?route=...` |

---

## 2. Discovered Views & On-Screen Data/Action Inventory

### 2.0 Global Navigation & URL Grammar (All Views)

#### Top-of-View Breadcrumbs (`<Breadcrumbs />`, `src/components/domain/Breadcrumbs/`)
- Rendered at the top of the viewport to represent the **spatial View and Route Hierarchy** (hidden while the full-stage Discover Intro browser is active):
  - Root Entry (`/`): Redirects (`replace: true`, empty search) to `/discover`
  - Neighbourhood View (`/neighbourhood`): `Neighbourhood`
  - Search View (`/search`): `Neighbourhood > Search`
  - System View (`/system/$systemId`): `Neighbourhood > <System Name>`
  - Planet View (`/planet/$planetId`): `Neighbourhood > <System Name> > <Planet Name>`
  - Discover Browser (`/discover` without `?layer=`): `Discover`
  - Discover Layer Overview (`/discover*` with `?layer=<layerSlug>`): `Discover > <Layer Title>` (links back to `/discover`)
  - Discover Layer Stop (`/discover*` with `?layer=<layerSlug>:<itemSlug>`): `Discover > <Layer Title> > <Stop Title>` (links back to `/discover` and layer overview)
  - Guide Views (`/guide/*`): `Guide > <Category>` (or `Guide > <Category> > <Item>`)

#### Primary Workspace Navigation (`<ConsoleDock />`, `src/components/domain/ConsoleDock/`)
- Persistent three-tab dock (`Map · Discover · Guide`; `console-dock-map`, `console-dock-discover`, `console-dock-guide`) rendered in `<SpatialShell />` across spatial and document views.
- **Workspace Memory (`lastMapHref` / `lastDiscoverHref`):** `useUIStore` records sanitised return URLs per workspace (`lastMapHref` defaults to `/neighbourhood` with `?layer=` and `select=layer:*` stripped; `lastDiscoverHref` defaults to `/discover` with `?q=`, `?searchCategory=`, and `select=search` stripped). Activating `Map` from `Discover` or `Guide` restores `lastMapHref`; activating `Discover` from `Map` or `Guide` restores `lastDiscoverHref`; activating `Guide` opens `/guide/star-types`.
- **Idempotent Active-Tab Behaviour:** Clicking an active tab inside its native route family (`Discover` on `/discover*`, spatial `Map` on `/neighbourhood`, `/system/*`, `/planet/*`, or `Guide` on `/guide/*`) preserves the current sanitised URL on the anchor `href` (for modified or context-menu tab opening) and suppresses SPA navigation on unmodified primary clicks (whilst closing an open mobile `Bodies` drawer). On `/search`, `Map` targets `lastMapHref` without suppression so clicking `Map` exits `/search`.

#### Orthogonal URL Parameter Grammar (`src/router/index.ts`)
- **`?focus=<entityId>`:** Single focused entity (populates `<DetailsPanel>` and `<PreviewPanel>`). Visiting `/system/$systemId` or `/planet/$planetId` without `?focus=` enters with `focusedId === null`, which keeps secondary telemetry visible whilst hiding the singular details panel.
- **`?select=<token1>,<token2>,...`:** Comma-separated selection tokens preserved across navigation:
  - Plain entity/system slug: `sol`, `tau-ceti`, `keid`
  - Tag shortcut: `tag:<tagSlug>` (e.g. `?select=tag:habitable-candidate`, `?select=tag:exoplanet-host`)
  - Layer shortcut: `layer:<layerSlug>` (e.g. `?select=layer:project-hail-mary`, `?select=layer:trappist-1-consortium`)
- **`?layer=<layerSlug>` or `?layer=<layerSlug>:<itemSlug>`:** Curated layer overview or active item waypoint walkthrough inside `/discover*` routes (`/discover`, `/discover/system/$systemId`, `/discover/planet/$planetId`).
- **`?route=<stop1>,<stop2>[:<mode>],...`:** Interstellar or intra-system route stops with optional embedded propulsion/transfer profile identifiers (e.g. `?route=sol:torchship-1g,tau-ceti` or `?route=earth:hohmann,mars`).
- **`?center=<entityId>` (or `?x=&y=&z=`):** Spatial camera reference centre.
- **`?az=&el=&dist=` (or `?zoom=`):** Spatial camera orientation and scale.
- **Composability:** Parameters combine orthogonally per workspace (for example, `/discover?select=layer:project-hail-mary&layer=project-hail-mary` or `/discover/system/tau-ceti?center=tau-ceti&focus=tau-ceti&select=layer:project-hail-mary&layer=project-hail-mary:tau-ceti`).

---

### 2.1 Neighbourhood View (`/neighbourhood`, `src/views/NeighbourhoodView`)

- **Component Boundary:** Composed inside `<SpatialShell testId="neighbourhood-view-root">` (Map routes `/neighbourhood`, `/system/$systemId`, and `/planet/$planetId` never mount `<DiscoverPanel />` or `<LayerCard />`):
  - `<CanvasLayer scope="neighbourhood" />`: 3D starfield, coordinate grid, and route chords.
  - `<Breadcrumbs />`: Route hierarchy trail.
  - `<Search.Root limitPerCategory={3}>`:
    - `<Search.Panel scope="neighbourhood" />`:
      - Heading: `Search`
      - Search Input (`<Search.Input />` composing Tier 1 `<Input type="search" />`): Reactively updates search results and synchronises `?q=`.
      - Clear Button (`<Button data-testid="search-clear-button">`): Clears query and resets URL.
      - Submit Button (`<Button type="submit" data-testid="search-submit-button">`): Executes immediate search submission on the single-line input row.
      - Category Filter (`<Search.CategoryFilterSelect />` composing Tier 1 `<Select>`): Filters by `all`, `stars`, `planets`, `structures`, `minor-bodies`, `layers`, and synchronises `?searchCategory=`.
    - `<Search.Results searchViewPath="/search" />`:
      - Truncated to 3 items per category with deep-link `<a href="/search?q=...">View all search results</a>` and category headers that link to `/search?q=...&searchCategory=<cat>`.
      - Domain rows rendered via `<SearchResultItem />`.
  - `<Minimap orientation={minimapOrientation} />`: Galactic plane reference slot, coordinates `[x, y, z] pc`, heliocentric distance `d`, and active marker pips.
  - `<ControlBar scope="neighbourhood" />`:
    - Play/Pause (`<Button>`) and playback rate (`<Slider>`).
    - Timestamp input (`<Input type="datetime-local" />`).
    - Projection toggle (`<Button>` 3D / Top-Down).
    - Layer toggles (`<Toggle>` Orbits, Grid, Labels).
    - Keyboard shortcut chips (`<Kbd>`).
  - `<DetailsPanel details={focusedDetails} />` (rendered when `?focus=` is active):
    - Multi-detent container (`peek`, `partial`, `full`) that renders physical parameters, spectral classification, planet composition census, environmental hazards, and astrometry.
    - CTAs: `<Button data-testid="details-button-system-details">` (`Zoom to`), `<Button data-testid="details-button-center">` (`Centre on map` or `Centred on map`), and globally disabled `<Button data-testid="details-button-directions" disabled>` (`Directions`).
  - `<DirectionsPanel journey={activeJourney} />` (rendered when `?route=` has $\ge 2$ stops):
    - Stage 1: Transfer options list with summary durations.
    - Stage 2: Detailed flight telemetry (`Proper Time`, `Coordinate Time`, `Lorentz Factor γ`, `Δv`, `Comms Delay`).
  - `<PreviewPanel preview={focusedPreview} />`: Auxiliary 3D orbit preview mount slot and child orbit lines list.
  - `<BodiesPanel elements={neighbourhoodBodies} />`: Non-passive systems list ordered by 3D Euclidean distance from the active target, with focus-relative distance captions.

---

### 2.2 Search View (`/search`, `src/views/SearchView`)

- **Component Boundary:** Dedicated search overview composed inside `<main data-testid="search-view-root">`:
  - `<Breadcrumbs items={[{ label: 'Neighbourhood', href: '/neighbourhood' }, { label: 'Search' }]} />`
  - `<Search.Root>`:
    - `<Search.Panel scope="search" />`: Full-width query input, category dropdown, and clear button.
    - `<Search.Results />`: Untruncated result categories rendering all matching `<SearchResultItem />` entries, omitting categories with zero hits.

---

### 2.3 System View (`/system/$systemId`, `src/views/SystemView`)

- **Component Boundary:** Composed inside `<SpatialShell testId="system-view-root">`:
  - `<CanvasLayer scope="system" targetId={systemId} />`: AU-scale system view rendering the primary star, Keplerian orbits, habitable zones, and planet discs.
  - `<Breadcrumbs />`: `Neighbourhood > <System Name>`.
  - `<Search.Root limitPerCategory={3}>` with `<Search.Panel scope="system" />` and `<Search.Results />`.
  - `<Minimap scope="system" />`: System coordinates, outer boundary radius (AU), habitable zone span, and orbiting body count.
  - `<ControlBar scope="system" />`: AU-scale time controller and orbital layer switches.
  - `<DetailsPanel details={focusedDetails} />`: Telemetry for focused star, planet, belt, or minor body (`peek`, `partial`, `full`).
  - `<DirectionsPanel journey={activeJourney} />`: Intra-system brachistochrone and Hohmann transfer calculations.
  - `<PreviewPanel preview={focusedPreview} />`: Target orbit geometry and satellite orbits list.
  - `<BodiesPanel elements={systemBodies} schematic={orbitalSchematic} />`: Embeds `<OrbitalSchematicList />` ordered by orbital distance, interleaving circumstellar belts, nesting satellites, and listing minor bodies.

---

### 2.4 Planet View (`/planet/$planetId`, `src/views/PlanetView`)

- **Component Boundary:** Composed inside `<SpatialShell testId="planet-view-root">`:
  - `<CanvasLayer scope="planet" targetId={planetId} />`: Kilometre-scale planetary disc, atmosphere/texture shaders, ring systems, and natural satellites.
  - `<Breadcrumbs />`: `Neighbourhood > <System Name> > <Planet Name>`.
  - `<Search.Root>` and `<Search.Panel scope="planet" />`.
  - `<Minimap scope="planet" />`: Subsystem reference telemetry, parent semi-major axis, and moon count.
  - `<ControlBar scope="planet" />`: Planetary rotation, satellite motion, and coordinate grid switches.
  - `<DetailsPanel details={focusedDetails} />`: In-depth planetary telemetry (mass, surface gravity, ESI, atmospheric composition, tidal locking state).
  - `<BodiesPanel elements={planetaryBodies} schematic={orbitalSchematic} />`: Host planet at rank `0` followed by moon orbits and visiting spacecraft.

---

### 2.5 Guide Views (`/guide/*`)

Dedicated educational and scientific reference views sharing persistent navigation (`<Breadcrumbs />`, `<nav aria-label="Guide sections">` linking all guide modules):

1. **Star Types (`/guide/star-types`, `/guide/star-types/$starType`, `src/views/StarTypesListView`, `src/views/StarTypeDetailView`):**
   - Catalogues Morgan–Keenan / Yerkes stellar classifications (O, B, A, F, G, K, M, White Dwarfs, Brown Dwarfs).
   - Detail view embeds the interactive 3-slice Yerkes Spectral Classification Combinator (`data-testid="star-type-combinator"`) allowing users to adjust class, subdivision, and luminosity class to inspect real-time physical telemetry.
2. **Planet Types (`/guide/planet-types`, `/guide/planet-types/$planetType`, `src/views/PlanetTypesListView`, `src/views/PlanetTypeDetailView`):**
   - Catalogues terrestrial, super-Earth, sub-Neptune, gas giant, and ice giant planetary classes.
3. **Telemetry Metrics (`/guide/metrics`, `/guide/metrics/$metricId`, `src/views/MetricsListView`, `src/views/MetricDetailView`):**
   - Physical parameter definitions, scientific units, and familiar real-world comparisons (`pc` $\rightarrow$ `ly`, `AU` $\rightarrow$ `million km / light-minutes`, `K` $\rightarrow$ `°C / °F`).
   - Supports `?focus=<entityId>` to render side-by-side comparative 3D measures against Earth or Sol.
4. **Environmental Hazards (`/guide/hazards`, `/guide/hazards/$hazardId`, `src/views/HazardsListView`, `src/views/HazardDetailView`):**
   - Explains all 8 stellar and planetary environmental hazards (`flare-star`, `ionising-radiation`, `variable-flux`, `extreme-heat`, `cryogenic-cold`, `high-gravity`, `tidal-locking`, `high-eccentricity`).

---

### 2.6 Route Finding & Transfer Benchmarks (`?route=`)

- **Shared `<DetentSheet>` Primitive (`src/components/interface/surfaces/DetentSheet/`):**
  - Manages vertical sheet detents (`peek`, `partial`, `full`) shared across `<DetailsPanel>` and `<DirectionsPanel>`.
- **Directions Control State (`details-button-directions`):**
  - `<DetailsPanel>` renders `Directions` (`<Button data-testid="details-button-directions" disabled>`) globally disabled across all views pending the future routing initiative; direct `?route=` URL contracts and `<DirectionsPanel>` remain active.
- **Embedded Route Modes:**
  - Selected propulsion or transfer mode IDs are embedded on route stops (e.g. `?route=sol:torchship-1g,tau-ceti`).
- **3D Trajectory Visualisation (`<JourneyChord />`):**
  - Rendered in `<CanvasLayer />` when route legs are active to show 3D transit lines, elevation drop projections, and waypoint callouts.

---

### 2.7 Discover Workspace & Curated Layer Exploration (`/discover`, `/discover/system/$systemId`, `/discover/planet/$planetId`)

- **Scale-Mirrored Routes & Persistent 3D Canvas (`src/router/RootLayout.tsx`, `src/utils/spatialRoute.ts`):**
  - `/discover`, `/discover/system/$systemId`, and `/discover/planet/$planetId` share the persistent 3D WebGL `<Canvas>` with `Map` routes (`/neighbourhood`, `/system/$systemId`, `/planet/$planetId`), whilst `/` redirects cleanly (`replace: true`, empty search) to `/discover`.
  - `/discover*` omits Map `<Search />` and renders workspace breadcrumbs (`Discover`, `Discover > <Layer Title>`, or `Discover > <Layer Title> > <Stop Title>`) whenever `<LayerCard />` is active.
- **Discover Intro Browser (`<DiscoverPanel />`, `src/components/domain/DiscoverPanel/`):**
  - Mounted inside `SpatialShell`'s `.discoverRegion` (`data-spatial-region="discover"`) as a full-stage focal `Intro` browser over the veiled `<RootCanvasHost />` (`--surface-scrim-bg`) when `/discover*` has no active `?layer=` (or when `?layer=` references an unknown layer after `layerIndex` loads).
  - Sets `data-discover-browser="true"` to hide `.topBar`, `.minimapRegion`, `.bodiesRegion`, `<DetailsPanel />`, and `<PreviewPanel />`, with zero modal `×` close button and zero `"Open Free-Roam Map"` CTA.
  - Renders the hero heading (`Starmap Atlas` eyebrow, `Explore the Real Solar Neighbourhood` `<h1>`, and subtitle), search filter (`discover-filter-input`), primary `Random Tour` CTA (`<Button data-testid="discover-random-layer-button">`), and responsive multi-column layer card grid grouped into *Scientific Highlights* (`discover-scientific-group`), *Fictional Universes* (`discover-canon-group`), and *Saved Collections* (`discover-custom-group`).
- **Active Layer Card (`<LayerCard />`, `src/components/domain/LayerCard/`):**
  - Mounted exclusively inside `/discover*` routes in `SpatialShell`'s bottom `.bottomControlsRegion` (`data-spatial-region="layer-card"`) when `?layer=` is active (hides `<DiscoverPanel />`, whilst `<Minimap />` and `<BodiesPanel />` stay active and `<DetailsPanel />` renders on `>= 768px` when `?focus=` is set).
  - **Coplanar Bottom Shelf Geometry:** Renders as a 3-column coplanar horizontal shelf (`prev | body | next` bookends) on `>= 768px`, and as a top-rounded, full-width edge-to-edge shelf sitting directly atop `ConsoleDock` on `< 768px` (with top drag handle `layer-card-tray-handle`, compact square `Prev` button `layer-card-prev` paired with wide `Next` / `Begin Tour` button `layer-card-next` / `layer-card-start`, and pull-up secondary tray below).
  - **Unified Hairline-Bounded Header (`<LayerCardHeader />`):** Pairs muted back/breadcrumb navigation directly above the focal title (`layer-card-title`) and optional subtitle (`layer-card-subtitle`), with zero kind/count/confidence badges, zero `×` close button, and zero `1 of N` counter text:
    - **Overview Mode (`?layer=<layerSlug>`):** Muted `‹ All Tours` link (`layer-card-back-tours` $\rightarrow$ `/discover`) and desktop-only external `Source` button (`layer-card-source` when `source.url` exists).
    - **Stop Mode (`?layer=<layerSlug>:<itemSlug>`):** `All Tours / <Layer Title>` breadcrumb navigation on `>= 768px` (`layer-card-back-tours` $\rightarrow$ `/discover`, `layer-card-overview-link` $\rightarrow$ `/discover?select=layer:<slug>&layer=<slug>`), collapsing to `‹ <Layer Title>` on `< 768px`.
  - **Prose Viewport & Segmented Step Track (`<LayerCardFooter />`):** Displays the overview description (`layer-card-description`) or stop narrative hook (`layer-card-text`) above a segmented clickable step progress track (`layer-card-step-link-<index>`). On `< 768px`, `.proseViewport` (`layer-card-prose-viewport`) rests at a fixed `--space-fib-8` height with a bottom fade mask and zero independent scrolling; dragging up on the shelf/handle or activating `layer-card-tray-handle` sets `data-tray-open="true"` to reveal full prose (`--space-fib-11`) and open the secondary tray.
  - **Mobile Pull-Up Secondary Tray (`<LayerCardTray />`):** Hidden on `>= 768px`; expands below `Prev`/`Next` on `< 768px` to house leave-the-tour actions: `All Tours` (`layer-card-tray-all-tours` $\rightarrow$ `/discover`), `Inspect on Map` (`layer-card-inspect-map` on Stops), and external `Source` (`layer-card-tray-source` on Overview when `source.url` exists).
- **Mobile `<DetailsPanel />` Omission & Exit-to-Map Transitions (`src/views/discoverViewHelpers.ts`, `src/components/domain/ConsoleDock/`):**
  - On `< 768px`, `/discover*` omits `<DetailsPanel />` so `<LayerCard />` and the 3D scene remain unobstructed.
  - Selecting a 3D celestial body (`id !== null`), clicking a `<BodiesPanel />` row, activating `Zoom to` / `Centre on map` (`>= 768px`), or activating `Inspect on Map` (`layer-card-inspect-map`) transitions cleanly to `/neighbourhood`, `/system/$systemId`, or `/planet/$planetId` with `?layer=` and `layer:*` stripped and without any `"Return to Tour"` CTA; `ConsoleDock`'s `Discover` tab restores `lastDiscoverHref`.
  - Empty-canvas taps (`id === null`) clear `?focus=` and remain on the active `/discover*` route with `?layer=` and `select=layer:*` preserved.
- **Orbit-Context View Targeting (`src/services/details/detailsNavigation.ts`, `src/services/layerCardNavigation.ts`):**
  - Search-triggered celestial bodies route to `Map` views:
    - Systems / Structures $\rightarrow$ `/neighbourhood?focus=<slug>` (or `/system/<slug>` when already in that system)
    - Stars / Planets / Belts / Minor Bodies $\rightarrow$ `/system/<systemSlug>?focus=<slug>`
    - Moons $\rightarrow$ `/planet/<parentSlug>?focus=<moonSlug>`
  - Parent Layer manifests target `/discover?select=layer:<layerSlug>&layer=<layerSlug>`.
  - Layer tour waypoints target `/discover`, `/discover/system/<systemSlug>`, or `/discover/planet/<parentSlug>` with `?center=`, `?focus=`, `?select=layer:<layerSlug>`, and `?layer=<layerSlug>:<itemSlug>`.
