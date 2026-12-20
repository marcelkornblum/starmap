# Galaxy View — Cartographic Visual & Shader Brief

Specification for kiloparsec-scale (`0.55–95 kpc`) 3D Milky Way cartography in `/galaxy` and shared interstellar medium (ISM) hull rendering in `/neighbourhood` (`GV-001`, `GV-002`, `GV-003`, `GV-009`, `GV-010`).

---

## 1. Visual Direction & Core Principles

The Galaxy View extends Starmap's `CartographicInstrument` to kiloparsec scales using an **Ordnance Survey-inspired 3D cartographic language**:

1. **Perspective-invariant screen-space ink**: Region shading patterns are evaluated in normalised CSS pixels (`screenPx = gl_FragCoord.xy / max(1.0, uPixelRatio)`), preserving uniform pitch and stroke weight across camera distances and tilt angles.
2. **Distinct symbology per region class**: Stellar density, dense molecular/gas clouds, and evacuated superbubble cavities use mutually orthogonal ink geometries.
3. **Confidence-modulated cadence**: The `A` channel (`255` = `confirmed`, `170` = `candidate`, `85` = `projected`, `0` = `empty`) modulates stipple cadence, broken-dash gap ratio, and contour cadence across empirical and model-completed regions.
4. **Zero glowing rim outlines**: Discrete 3D feature hulls feather smoothly to `0%` alpha at grazing silhouettes (`edgeFeather = smoothstep(0.10, 0.64, |N·V|)`) with zero Fresnel rim lines inside or outside the instrument.
5. **Live 3D instrument lens**: Full-fidelity stippled volume and hatched feature hulls are scoped dynamically to the **3D spherical bounds** (`focusPoint` + `apertureRadius`) of `CartographicInstrument`, while outer space drops to a quiet cartographic reference backdrop.

---

## 2. Region Symbology Specification

All colours bind strictly to Starmap's semantic Three.js token store (`useThreeTokenStore`):

| Region Class | Underlying 3D Source | Screen-Space Pattern | Pitch / Geometry | Silhouette & Confidence Behaviour | Semantic Tokens |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **Stellar Disc, Spiral Arms & Galactic Bar** | Dual-LOD `GALX` v2 3D raymarch (`26` steps) | **Staggered halftone stipple dots** (`• • •`) | `8 × 6px` integer cell, `+4px` alternate-row stagger; dot radius `0.45–2.35px` scaled by integrated 3D density | Soft continuous volumetric falloff + `16%` base tonal wash; `A` channel modulates dot cadence (`255` solid, `170` intermediate, `85` sparse projected) | `gridPrimaryColor`, `gridSecondaryColor`, `bearingCoreColor`, `stateFocus` |
| **Dense Gas & Molecular Clouds** | Taubin-smoothed `LOD 0/1/2` meshes + `THREE.InstancedMesh` 3D ellipsoids | **Staggered horizontal broken-stroke hachures** (`—  —  —`) | `6px` row pitch, `12px` horizontal dash cycle (`+6px` row stagger), dash duty scaled by confidence, half-width `0.35–0.90px` | Edge-feathered to `0%` alpha (`smoothstep(0.10, 0.64, |N·V|)`), `5%` interior wash, `0.54` hachure alpha | `categoryPlanet`, `stateFocus` |
| **Superbubbles / Evacuated Cavities** | Taubin-smoothed `LOD 0/1/2` meshes (`O'Neill 2024`, inverted-extinction shells) | **`45°` diagonal hairline hatching** (`////`) | `u45 = (x + y) · 0.7071`, `7px` pitch, half-width `0.32–0.85px`, dash cadence modulated by confidence | Edge-feathered to `0%` alpha, `4%` interior wash, `0.46` hatch alpha, zero rim outline | `categoryOrbit`, `gridSecondaryColor` |

### Key Shader Equations

- **Relative Volumetric Stipple** (`volumetricPatternGlsl.ts` + `relativeVolumetricShaders.ts`):
  - `intensity = clamp(max(outAlpha * 1.15, luma * 0.92), 0.0, 1.0)`
  - `inkCol = luma > 0.01 ? clamp(accumCol / max(0.32, luma) * 1.05, 0.0, 1.25) : accumCol`
  - `dotR = mix(0.45, 2.35, smoothstep(0.05, 0.92, intensity))`
  - `dotMask = (1.0 - smoothstep(dotR - 0.48, dotR + 0.48, distPx)) * smoothstep(0.04, 0.14, intensity)`
  - `finalAlpha = clamp(outAlpha * 0.16 + dotMask * mix(0.26, 0.88, intensity), 0.0, 0.92)`
  - **Vertical scale & adaptive gain (`GV-009`)**: Lock vertical scale to true `1×` metric (`uZExag = 1.0`), tighten focal raymarch span (`halfSpan = mix(2.4, 28.0, zoomT)`), attenuate close-in luminance (`lumScale = mix(0.62, 1.0, zoomT^0.45)`), subtract local focal baseline (`uBaselineDensity`), and apply deterministic density gain `mix(2.0, 1.5, smoothstep(0.35, 0.90, clamp(uBaselineDensity / 0.55, 0.0, 1.0)))`.
- **Shared Discrete Feature Hulls** (`src/components/canvas/materials/cartographicHullShaders.ts`):
  - `edgeFeather = smoothstep(0.10, 0.64, abs(dot(normalize(vViewNormal), normalize(-vViewPos))))`
  - Scale-parameterised near-camera and zoom fade uniforms: `nearFade = smoothstep(uNearFadeRange.x, uNearFadeRange.y, length(vViewPos))` and `scaleFactor = mix(uCloseOpacityScale, uOpacityScale, smoothstep(uZoomFadeRange.x, uZoomFadeRange.y, uCamDist))`.
  - Confidence dash modulation driven by per-mesh `uConfidence` / per-instance `aConfidence` (`1.0` confirmed, `0.67` candidate, `0.33` projected).

---

## 3. Anti-Moiré, Geometry & Banding Invariants

1. **Integer CSS-pixel lattice pitches**: Every pattern uses exact integer CSS-pixel pitches (`8 × 6px` with `+4px` stagger for stipple, `6 × 12px` for horizontal hachures, `7px` for `45°` hatching) to avoid fractional-DPI row shimmer.
2. **Orthogonal pattern topologies**: Stellar disc dots, horizontal cloud strokes, and `45°` diagonal cavity lines remain topologically orthogonal so stacked shells never produce beat-frequency Moiré interference.
3. **Dual smooth hull geometry**: 3D-resolved dust, cloud, and superbubble shells (`O'Neill 2024`, `Cahlon 2023`, `Vergely 2022` / `Edenhofer 2024`) use offline Taubin-smoothed and decimated indexed triangle meshes with exact smoothed vertex normals. Catalogue-only clouds without volumetric boundary tables (`Miville-Deschênes 2017`, `Anderson 2014`, `Chen 2020`) render via `THREE.InstancedMesh` analytical 3D-oriented ellipsoids using exact analytical outward normals.
4. **Continuous volumetric density & tight raymarch slab**: Raymarch `RGBA8` textures with hardware `LinearFilter` and zero step quantisation across all `26` steps inside `halfSpan = mix(2.4, 28.0, zoomT)`.

---

## 4. Dynamic 3D Instrument Scoping (Inside vs Outside)

```mermaid
flowchart LR
  Frame["SpatialFrameProvider (frameRef.current)"] -->|"focusPoint (vec3), apertureRadius (float)"| Vol["RelativeVolumetricLayer"]
  Frame -->|"focusPoint (vec3), apertureRadius (float)"| Hulls["GalaxyTileHullsLayer (LOD 0/1/2)"]
  Frame -->|"focusPoint (vec3), apertureRadius (float)"| Outer["OuterGalaxyContourLayer"]
```

### Spherical Coordinate Contract

- **True 3D Euclidean sphere**: Every layer evaluates `r = length(worldPos - uFocusTarget)` against live `uApertureRadius`. Panning in `X/Y/Z`, orbiting, zooming, or focusing a landmark moves the spherical lens in lockstep with `CartographicInstrument`.
- **Per-frame minimum aperture clamp**: `ReferenceFrame.minApertureClampDistance` (`0.55` on `MACRO_GALAXY_FRAME`, `3.5` on `GALACTIC_FRAME` / `SYSTEM_FRAME` / `PLANETARY_FRAME`) is consumed by `SpatialFrameProvider.tsx` and `galacticAperture.ts` so the macro instrument remains screen-constant down to `0.55 kpc`.

### Behaviour Across the Aperture Boundary

| Layer | Inside 3D Sphere (`r <= ~0.94R`) | Transition Band | Outside 3D Sphere (`r >= ~1.06R`) |
| :--- | :--- | :--- | :--- |
| **Volumetric Stellar Disc** | Full `8 × 6px` halftone stipple (`intensityScale = 0.86`) | `smoothstep(0.94R, 1.04R, r)` | Drops to `outsideApertureScale = 0.07`, cooled `55%` toward `gridSecondaryColor` |
| **Discrete Clouds & Cavities** | Full feathered horizontal hachures (`0.54`) / `45°` hatching (`0.46`) + `4–5%` wash | `smoothstep(0.92R, 1.06R, r)` | Same pattern attenuated to `outsideAlpha = pattern * 0.16`, zero rim outline |
| **Outer `Z=0` Cartographic Contours** | Discarded (`0%` alpha) | `smoothstep(0.94R, 1.10R, r)` | Projects `4` hairline `fwidth`-anti-aliased density isolines (`0.16, 0.34, 0.56, 0.82`; `smoothstep(0.35, 1.15, dist)`), cavity contour (`0.42`), and `4.5%` stepped fill (`max alpha 0.26`), fading at disc edge (`rGc ∈ [15.2..17.6 kpc]`) |

---

## 5. Production Rendering & R3F Invariants (`audit:r3f`)

- **Outer Contour `DataTexture` Slices**: Computed once from the `GALX` v2 binary grids via Z-interpolated `extractMidplaneSlice()` and sampled with `LinearFilter`.
- **Draw-Call Budget**: Instanced analytical ellipsoids (`THREE.InstancedMesh`) plus batched LOD tile meshes keep total hull draw calls `<= 24` per frame.
- **Frame-Loop Purity**: Mutate pre-allocated `Vector3` / `Vector2` / scalar uniforms inside `useFrame` from `frameRef.current`; zero object/array allocations and zero `setState` calls in `useFrame`.
- **Pointer & Memory Hygiene**: Attach `raycast={NOOP_RAYCAST}` on all non-interactive volumetric, contour, and hull `<mesh>` nodes; explicitly call `.dispose()` on every `BufferGeometry`, `ShaderMaterial`, `DataTexture`, and `Data3DTexture` on unmount and LRU tile eviction.
- **Zero-Axis Guards**: Guard all vector normalisations and cross products with `lengthSq() >= 1e-6` before calling `.normalize()` or `.crossVectors()`.
