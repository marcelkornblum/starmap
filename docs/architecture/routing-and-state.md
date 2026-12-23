# Routing and State Architecture Specification

This document provides the authoritative architectural specification for Starmap's type-safe routing, URL grammar, search parameter sanitisation, state boundaries, reactive repository subscriptions, and bounded caching.

---

## 1. Single Source of Truth: TanStack Router (`DEC-R041`)

The URL is the definitive, authoritative Single Source of Truth for all navigational, selectional, and analytical state in Starmap (`DEC-R041`). Any user state that represents *what the user is looking at*, *what is selected*, or *how data is filtered* must be fully serialisable into and reproducible from the URL.

```mermaid
flowchart TD
    URL["Authoritative URL (TanStack Router)\nPath + Search Parameters"]
    
    subgraph RoutingEngine["Routing & Navigation Layer"]
        RootRoute["rootRoute (src/router/index.ts)\nvalidateSearch sanitisation"]
        Serializer["stringifyStarmapSearch\nRFC 3986 literal : and , preservation"]
        LocationHook["useSpaLocation() / resolveSpaLocation()"]
        
        RootRoute --> Serializer
        RootRoute --> LocationHook
    end

    subgraph URLState["URL-Governed State"]
        RootRedirect["/ → /discover (replace: true, search: {})"]
        ActiveRoute["Route Path: /galaxy, /neighbourhood, /system/$id, /planet/$id, /discover, /discover/system/$id, /discover/planet/$id, /guide/*"]
        CenterParam["?center=<coords|id>"]
        SelectParam["?select=<id|layer:slug|route,...>"]
        FocusParam["?focus=<id>"]
        RouteParam["?route=<origin[:mode],wp1[:mode],...>"]
        LayerParam["?layer=<slug[:itemSlug]>"]
        PoseParam["?pose=<landing|solar-quadrant>"]
        SearchParam["?q=<text>&searchCategory=<cat>"]
    end

    subgraph EphemeralStores["Ephemeral Zustand Stores (Non-URL State)"]
        UIStore["useUIStore\nDetent states, drawer toggles, workspace memory"]
        CamStore["useCameraStore\nCamera mode, real-time focal pos, recentering triggers"]
        StageStore["useCanvasStageStore\nPersistent Canvas stage slots & callbacks"]
        ApertureStore["useApertureStore\nUnified cross-scale aperture snapshot & focus override"]
        SettingsStore["useSettingsStore\nLocal preferences, units"]
        SpatialStore["SpatialEntityStore\nRaycast hit areas, hover tracking"]
    end

    subgraph DataRepositories["Reactive Repositories & Caches (Bounded LRU)"]
        DetailsRepo["detailsRepository\n(DETAIL_RECORD_CACHE_LIMIT = 500)"]
        SummaryCache["detailsSummaryCache\n(SUMMARY_NODE_CACHE_LIMIT = 2000)"]
        GalaxyRepo["galaxyRepository\n(GALX v3 fields & Z=0 slice cache, pc)"]
        GalaxyTileRepo["galaxyTileRepository\n(GTIL v3 & shards index v2, LRU 64)"]
        LayerRepo["layerRepository\n(LAYER_MANIFEST_CACHE_LIMIT = 200)"]
        SearchRepo["searchRepository\n(SEARCH_SHARD_CACHE_LIMIT = 50)"]
    end

    URL --> RootRoute
    RootRoute --> URLState
    URLState --> DataRepositories
    EphemeralStores -.->|Transient Presentation Only| ActiveRoute
```

### 1.1 Deep-Linking & Reproducibility
Every significant view and inspection configuration produces a shareable, deterministic URL. Navigating directly to a URL—or using browser forward/back buttons—restores the exact camera focus, selected entities, active route waypoints, and analytical layers without relying on in-memory history states or local storage hacks.

### 1.2 Root Entry Redirect & Workspace Routes
- **Root Index (`/`):** `indexRoute` in [`src/router/index.ts`](../../src/router/index.ts) immediately redirects (`replace: true`, empty search `{}`) to `/discover` with zero legacy query-parameter shims or parameter forwarding.
- **Interactive Free-Roam Map (Four Spatial Scales):** Lives on `/galaxy`, `/neighbourhood`, `/system/$systemId`, and `/planet/$planetId` (`Galaxy → Neighbourhood → System → Planet`). Cold-load Map default remains `/neighbourhood` (`INITIAL_UI_STATE.lastMapHref`), while `lastMapHref` persists `/galaxy` once visited (`isSpatialRoutePathname` in [`src/utils/spatialRoute.ts`](../../src/utils/spatialRoute.ts)).
- **Curated Discover Workspace (`GV-006`):** Remains strictly rooted at `/discover` (Neighbourhood scale, alongside `/discover/system/$systemId` and `/discover/planet/$planetId`), sharing the persistent `<Canvas>` whilst isolating `?layer=` state from free-roam Map routes. `/discover/galaxy` does not exist.

---

## 2. Orthogonal URL Search Query Grammar

Starmap enforces a strictly orthogonal URL search query grammar governed by `DEC-R014a`–`l`. Each search parameter controls an independent dimension of state:

| Parameter | Type / Format | Purpose | Example |
| :--- | :--- | :--- | :--- |
| `?center=` | String (`slug` or `x,y,z`) | Defines the 3D focal centre or anchor entity around which space is oriented | `?center=sol` or `?center=0,0,0` |
| `?select=` | Comma-separated tokens (`<id>`, `layer:<slug>`, `route`) | Controls 3D reticle highlighting and selection membership (`DEC-R014f/g/i`) | `?select=sol,layer:project-hail-mary,route` |
| `?focus=` | String (`id`) | Pinned celestial focal target commanding primary reticle annotations and DetailsPanel | `?focus=tau-ceti` |
| `?route=` | Comma-separated waypoints (`<stop>[:<mode>]`) | Ordered sequence of waypoints and optional per-leg transit mode (`DEC-R014h`) | `?route=sol:torchship-1g,tau-ceti` |
| `?layer=` | String (`slug[:itemSlug]`) | Mounts `<LayerCard />` in overview or item mode exclusively inside `/discover*` routes without implicitly selecting 3D entities (`DEC-R014f`) | `?layer=project-hail-mary` or `?layer=project-hail-mary:tau-ceti` |
| `?pose=` | `'landing' \| 'solar-quadrant'` | Selects the canonical `/galaxy` arrival camera framing (`GALAXY_LANDING_POSE` vs `GALAXY_SOLAR_QUADRANT_POSE`) | `/galaxy?pose=solar-quadrant` |
| `?q=` | String | Free-text search query string | `?q=trappist` |
| `?searchCategory=` | String | Category filter for search queries (`all`, `stars`, `planets`, `structures`, `moons`, etc.) | `?searchCategory=planets` |

### 2.1 RFC 3986 Search String Serialiser (`stringifyStarmapSearch`)
Standard URI parameter encoders (such as `encodeURIComponent`) unnecessarily encode colons (`:`) to `%3A` and commas (`,`) to `%2C`. In Starmap, search queries frequently represent coordinate tuples, layer identifiers, and lists.

To maintain readable, idiomatic URLs, [`stringifyStarmapSearch`](../../src/router/index.ts) post-processes the router's query string output to preserve literal `:` and `,` characters per RFC 3986 §3.4. This ensures parameters such as `?select=sol,sirius-a` or `?route=sol:torchship-1g,tau-ceti` remain unescaped.

### 2.2 Out-of-Scope Guards & Legacy Prefix Stripping
To maintain clean orthogonality and eliminate backward-compatibility shims, `rootRoute.validateSearch` automatically strips legacy, deprecated, or out-of-scope prefixes from `select=`:
- Tokens beginning with `tag:`, `star-type:`, `planet-type:`, `collection:`, or `canon:` are pruned immediately during URL validation.
- Valid selections consist purely of clean entity slugs.

### 2.3 Multi-Value Guide Slugs (`DEC-R014a`–`l`)
Reference guide routes (`/guide/star-types/$starType`, `/guide/planet-types/$planetType`, `/guide/metrics/$metricId`, `/guide/hazards/$hazardId`) accept multi-value comma or plus-separated slugs (e.g. `/guide/star-types/o-type,b-type` or `/guide/hazards/radiation+flare`), allowing side-by-side comparative inspection in documentation views.

---

## 3. Strict `validateSearch` Sanitisation

All search parameters pass through strict type checking, trimming, and sanitisation at the root route before any view component mounts. The authoritative implementation is defined in [`rootRoute.validateSearch`](../../src/router/index.ts).

Key validation rules include:
1. **Free-text Query (`?q=`):** Stripped if empty or not a string.
2. **Search Category (`?searchCategory=`):** Preserved only when a non-empty string.
3. **Focal Target (`?focus=`):** Preserved only when a non-empty string identifier.
4. **Selection Set (`?select=`):** Comma-separated tokens are trimmed and filtered. Any token beginning with out-of-scope prefixes (`tag:`, `star-type:`, `planet-type:`, `collection:`, or `canon:`) is discarded immediately.
5. **Active Analytical Layer (`?layer=`):** Trimmed string; discarded if empty.
6. **Transit Route Waypoints (`?route=`):** Validated comma-delimited waypoints.
7. **Focal Centre Anchor (`?center=`):** Trimmed string coordinate or identifier; discarded if empty.
8. **Galaxy Landing Pose (`?pose=`):** Preserved only when equal to `'solar-quadrant'` or `'landing'`.

Malformed parameters, empty strings, and null characters are discarded, guaranteeing that downstream hooks receive pure, validated domain state.

---

## 4. State Boundaries & Ephemeral Stores

State in Starmap is strictly partitioned into two categories: **URL-Governed State** and **Ephemeral In-Memory State**. Global stores must never duplicate or conflict with URL parameters.

### 4.1 URL-Governed State
- Navigational routes (`/galaxy`, `/neighbourhood`, `/system/$systemId`, `/planet/$planetId`, `/discover`, `/discover/system/$systemId`, `/discover/planet/$planetId`, `/guide/...`).
- Active focal entity (`?focus=`), focal barycentre (`?center=`), and `/galaxy` arrival pose (`?pose=`).
- Selected entity set (`?select=`).
- Route planning waypoints and compound departure modes (`?route=`, e.g. `?route=sol:torchship-1g,tau-ceti`).
- Analytical layer filters (`?layer=`).
- Search input text (`?q=`) and category (`?searchCategory=`).

### 4.2 Ephemeral Zustand Stores
Ephemeral stores hold high-frequency, transient, or hardware-specific state that is either non-serialisable or inappropriate for browser history:

1. **`useCameraStore` (`src/stores/useCameraStore.ts`):**
   - Real-time 60fps camera vectors (world position, look-at target, camera mode, azimuth, elevation, distance).
   - Recenter animation triggers, `requestSearchFrame` framing targets, `markSearchFocusForViewTransition()` flags, and glide interpolations.
   - Panning and orbit velocities.
2. **`useUIStore` (`src/stores/useUIStore.ts`):**
   - Mobile `DetentSheet` active levels (`collapsed`, `peek`, `partial`, `full`) and primary panel priority.
   - Drawer open/closed state (`activeDrawer`), active camera-flight status (`isCameraTransitioning`), and measured viewport safe rectangle (`viewportSafeRect`).
   - Workspace return memory (`lastMapHref` and `lastDiscoverHref`), sanitised on workspace switches so Map search parameters (`?q=`, `?searchCategory=`, `select=search`) and Discover layer parameters (`?layer=`, `select=layer:*`) stay separated.
3. **`useCanvasStageStore` (`src/stores/useCanvasStageStore.ts`):**
   - Active stage slot count and stage properties (including `suppressCenterTransition` for pan echo suppression).
   - Imperative stage event callbacks (`onInspect`, `onSelect`, `onFocusChange`, `onPanCommit`). Map views (`GalaxyView`, `NeighbourhoodView`) handle `onPanCommit` via `useMapPanUrlSync` (`src/views/useMapPanUrlSync.ts`) so URL writes and echo suppression remain view-owned.
4. **`useSettingsStore` (`src/stores/useSettingsStore.ts`):**
   - Client-side preferences persisted to `localStorage` (preferred units, reduced motion overrides, debug overlays).
5. **`SpatialEntityStore` (`src/components/canvas/entity/SpatialEntityStore.ts`):**
   - Scoped per viewport instance via `SpatialEntityProvider` (`src/components/canvas/entity/SpatialEntityProvider.tsx`).
   - Dynamic 3D raycast hitarea bounding boxes, screen coordinates, and hover tracking.
6. **`useApertureStore` (`src/stores/useApertureStore.ts`):**
   - Single cross-scale aperture snapshot store populated exclusively by `ApertureEngineController` (`src/components/canvas/aperture/ApertureEngineController.ts`, hosted by `ApertureEvaluator`) across `/galaxy`, `/neighbourhood`, `/system`, and `/planet`.
   - Holds `scope`, `rankedItems`, `activeOrderedIds`, `activeSpatialEntities`, `pinnedSpatialEntities`, `labelAnchorsById`, `totalInApertureCount`, `effectiveCutoff`, `viewportWidthPx`, `focusPoint`, `apertureRadius`, `revision`, `isHydrated`, and `focusedOverrideEntity`.
   - Both `extractGalaxyBodies` and `extractNeighbourhoodBodies` read the engine's committed snapshot directly without recomputing aperture membership or `activeCutoff` (`40 / 60 / 96`). Overlapping 3D structures and ISM volumes use closest-point-in-sphere containment (`dNearSq <= R_a^2`, reducing to centre-in-sphere for 0D point entities) with $C^0$-continuous in-aperture anchor clamping (`0.68 R_a` / `0.88 R_a`) stored strictly in `labelAnchorsById` (never overwriting `entity.position`, preserving true physical coordinates for focus glides, cross-scale navigation, URL targets, and dossiers).

---

## 5. Reactive Repository Subscriptions & Bounded Caching

Data fetching in Starmap operates through reactive repository hooks that shield the UI from network latency and shard topologies.

### 5.1 Reactive Repository Hooks
Views and domain panels consume data via dedicated hooks:
- **`useEntityDetails(id)`:** Resolves comprehensive astronomical dossiers for stars, planets, and minor bodies, backed by `detailsRepository` (`src/data/detailsRepository.ts`) and `detailsSummaryCache` (`src/data/detailsSummaryCache.ts`).
- **`useSystemData(systemId)`:** Fetches multi-body system manifests, Keplerian orbital parameters, and planetary hierarchies, backed by `detailsRepository` and `detailsSummaryCache`.
- **`useLoadedLayerManifests(search)` / `useLayerData`:** Retrieves analytical dataset layers, fictional canon records, and scientific overlays via `layerRepository` (`src/data/layerRepository.ts`).
- **`useSearchCorpus(category)`:** Loads compact search shards and performs client-side indexing via `searchRepository` (`src/data/searchRepository.ts`) and lazy galactic-catalog prefix shards via `galacticCatalogSearchRepository` (`src/data/galacticCatalogSearchRepository.ts`).
- **Galaxy Volumetric & Tile Repositories:** [`galaxyRepository`](../../src/data/galaxyRepository.ts) fetches, CRC32-verifies, and caches `GALX` v3 volumetric fields (`fetchMacroGalaxyField`, `fetchLocalGalaxyField`) and `Z=0` midplane contour slices (`getMacroGalaxyMidplaneSlice`, bounded by `MIDPLANE_SLICE_CACHE_LIMIT = 8` inside `galaxyRepository.ts`); [`galaxyTileRepository`](../../src/data/galaxyTileRepository.ts) fetches, verifies, and LRU-caches `galaxy/shards/index.json` (`v: 2`, `fetchGalaxyShardsIndex`) and `GTIL` v3 multi-LOD spatial hull tiles (`fetchGalaxyTile`, `prefetchGalaxyTiles`). View-model hooks (`useGalaxyFieldData`, `useGalaxyLandmarkDetails`) fetch fields, slices, and landmark dossiers for canvas layers. All logical paths resolve to content-hashed filenames via [`dataManifestRepository`](../../src/data/dataManifestRepository.ts) and [`detailsRouting`](../../src/data/detailsRouting.ts).
- **Explicit `{ id, kind }` Dossier Dispatch:** `detailsRepository` resolves dossiers directly when given `{ id, kind }`. Unknown slug-only cold deep links resolve their shard lazily via [`detailsShardResolver.ts`](../../src/data/detailsShardResolver.ts) (`details/routing.json` → `search/galactic-catalog.<bucket>.json` for structures → `search/minor-bodies.json` for minor bodies).

### 5.2 Bounded LRU Caches & Eviction Limits
To prevent unbounded memory growth during prolonged exploration across the galactic and local volumes, all repositories enforce strict Least-Recently-Used (LRU) cache boundaries defined in [`src/config/cacheConfig.ts`](../../src/config/cacheConfig.ts) (`AUD-090` & `DEC-R043`), [`src/data/galaxyTileRepository.ts`](../../src/data/galaxyTileRepository.ts), and [`src/data/galaxyRepository.ts`](../../src/data/galaxyRepository.ts):

```typescript
export const DETAIL_RECORD_CACHE_LIMIT = 500;
export const SUMMARY_NODE_CACHE_LIMIT = 2_000;
export const SUMMARY_BUCKET_CACHE_LIMIT = 64;
export const DETAIL_BUCKET_CACHE_LIMIT = 64;
export const LAYER_MANIFEST_CACHE_LIMIT = 200;
export const LAYER_ENTITY_BUCKET_CACHE_LIMIT = 36;
export const SEARCH_SHARD_CACHE_LIMIT = 50;
export const SLUG_CACHE_LIMIT = 100_000;
export const DEFAULT_GALAXY_TILE_CACHE_LIMIT = 64;
export const MIDPLANE_SLICE_CACHE_LIMIT = 8;
```

When cache sizes exceed these limits, oldest unreferenced entries are automatically purged.

### 5.3 Request Deduplication & Reference-Counted `AbortSignal` Cancellation
[`deduplicatedFetchCore.ts`](../../src/data/deduplicatedFetchCore.ts) (manifest-free) and [`sharedFetchCore.ts`](../../src/data/sharedFetchCore.ts) (`fetchDeduplicatedResource`) unify request deduplication, cache-clear abort handling (`abortAndClearPendingStore`), manifest resolution, and reference-counted `AbortSignal` cancellation across `dataManifestRepository`, `detailsRouting`, `searchRepository`, `galacticCatalogSearchRepository`, `layerRepository`, `galaxyRepository`, `galaxyTileRepository`, and JSON `shardFetchHelper`. An underlying network request aborts only when every subscribed consumer has aborted (or when its cache is explicitly cleared/re-seeded).

---

## 6. Spatial Shell Regions & Discover Overview Framing

### 6.1 `SpatialShell` Discover Stage & Safe-Rect Observation
[`SpatialShell`](../../src/components/domain/SpatialShell/SpatialShell.tsx) partitions the spatial viewport into observed HUD regions and publishes the unobstructed `viewportSafeRect` to `useUIStore`:

- **Full-Stage Veiled Intro (`DiscoverPanel`):** On `/discover*` routes without an active `?layer=` (or when `?layer=` names an unknown layer after `layerIndex` has loaded), `SpatialShell` sets `data-discover-browser="true"`, hides `.topBar`, `.minimapRegion`, and `.bodiesRegion`, suppresses `floatingLeft` details/preview panels, and mounts `<DiscoverPanel />` inside the full-stage veiled `.discoverRegion` (`data-spatial-region="discover"`) over the persistent 3D `<Canvas>`.
- **Bottom Shelf Observation (`data-spatial-region="layer-card"`):** Active tour cards mount inside `.bottomControlsRegion` (`data-spatial-region="layer-card"`). [`useViewportSafeRectObserver`](../../src/components/domain/SpatialShell/useViewportSafeRectObserver.ts) and [`measureSpatialShellSafeRect`](../../src/components/domain/SpatialShell/viewportSafeRectDomHelpers.ts) observe `.bottomControlsRegion` alongside `.topBar`, `.discoverRegion` (`>= 768px`), `.floatingLeft`, and `.bodiesRegion` so camera optical-centre offsets compensate for the bottom shelf.
- **Mobile `DetailsPanel` Omission (`< 768px`):** Inside `/discover*` on mobile viewports (`< 768px`), `SpatialShell` sets `effectiveDetailsPanel = undefined` so `<DetailsPanel />` is omitted and never competes with `<LayerCard />` or the 3D scene.

### 6.2 Discover Layer Overview Framing (`layerOverviewFraming` & `useLayerOverviewFraming`)
Entering a layer overview (`activeLayerCard.mode === 'overview'`) automatically frames the layer's stops or hands off to the matching Discover spatial scale:

1. **Framing Resolution ([`src/services/layerOverviewFraming.ts`](../../src/services/layerOverviewFraming.ts)):** `resolveLayerOverviewFramingAction` converts ordered layer entries into `SearchFramingItem` descriptors via `buildLayerOverviewFramingItems` and delegates to [`resolveSearchFramingAction`](../../src/services/search/searchFramingPolicy.ts) using the current `viewportSafeRect`, viewport dimensions, device-tier `maxDistance`, and `currentScope`.
2. **Neighbourhood Framing & Transition Deferral ([`src/views/useLayerOverviewFraming.ts`](../../src/views/useLayerOverviewFraming.ts)):** When `resolveSearchFramingAction` returns `frame-neighbourhood`, `useLayerOverviewFraming` calls `useCameraStore.getState().requestSearchFrame(target, distance)` with `viewportSafeRect` compensation (and navigates to `/discover?select=layer:<slug>&layer=<slug>` if not already in neighbourhood scope). If `currentScope === 'neighbourhood'` and `useUIStore.getState().isCameraTransitioning` is `true`, framing subscribes to `useUIStore` and defers until the active camera transition finishes, then recomputes against the settled `viewportSafeRect`.
3. **Discover Scale Hand-Off:** When `resolveSearchFramingAction` returns `enter-scale`, `toDiscoverOverviewScaleHref` maps the target `/system/$id` or `/planet/$id` path onto `/discover/system/$id` or `/discover/planet/$id` (preserving only `?select=layer:<slug>&layer=<slug>`) and calls `useCameraStore.getState().markSearchFocusForViewTransition()` before navigating when the pathname changes.

### 6.3 Unified 4-Scale Search Framing Policy (`searchFramingPolicy.ts`)
Settled search typing across spatial routes resolves through one outermost-natural-scale policy (`planet < system < neighbourhood < galaxy`) using strictly synchronous fields already in hand:
- **Moons/rings sharing one `parentBodyId`:** target `/planet/<parent>`.
- **Bodies of one host system:** target `/system/<host>`.
- **Stars, multi-system bodies, and structures within `NEIGHBOURHOOD_HORIZON_CEILING_PC` (`500 pc`):** target `/neighbourhood`.
- **Anything beyond `500 pc`:** target `/galaxy` (`maxDistance` derived from `MACRO_GALAXY_FRAME`).
- **Unresolved results (missing kind or position requiring a fetch):** stay at `currentScope` and frame resolvable matches in place without navigating.
