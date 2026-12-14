# Galaxy View — Cartographic Visual & Shader Brief

**Reference Prototype**: Branch `poc/galaxy-view` (commit `5cf15317`), variant **`09 · OS Carto: Stipple + Hatched Hulls`** (`carto-stipple-hulls`).

---

## 1. Visual Direction & Core Principles

The Galaxy View extends Starmap's `CartographicInstrument` to kiloparsec scales (`0.55–95 kpc`) using an **Ordnance Survey-inspired 3D cartographic language**:

1. **Perspective-invariant screen-space ink**: Region shading patterns are evaluated in normalised CSS pixels (`screenPx = gl_FragCoord.xy / max(1.0, uPixelRatio)`), keeping uniform pitch and stroke crispness at every camera distance and tilt—matching Starmap's screen-constant reticles and preventing fake 3D star-field artefacts.
2. **Distinct symbology per region class**: Stellar density, dense gas/molecular clouds, and evacuated superbubble cavities each use a different geometric ink texture rather than repeating one fill.
3. **Zero glowing rim outlines**: Discrete 3D feature hulls fade smoothly to `0%` alpha at grazing silhouettes (`edgeFeather = smoothstep(0.10, 0.64, |N·V|)`) with no Fresnel rim lines inside or outside the instrument.
4. **Live 3D instrument lens**: Full-fidelity stippled volume and hatched feature hulls are scoped dynamically to the **3D spherical bounds** of the `CartographicInstrument` (`focusPoint` + `apertureRadius`), while everything outside drops sharply to a quiet cartographic reference backdrop.

---

## 2. Region Symbology Specification

All colours bind strictly to Starmap's semantic Three.js token store (`useThreeTokenStore`):

| Region Class | Underlying 3D Source | Screen-Space Pattern | Pitch / Geometry | Silhouette Behaviour | Semantic Tokens |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **Stellar Disc, Spiral Arms & Galactic Bar** | 3D relative-density raymarch (`26` steps) | **Staggered halftone stipple dots** (`• • •`) | `8 × 6px` integer cell, `+4px` alternate-row stagger; dot radius `0.45–2.35px` scaled by integrated 3D density | Soft continuous volumetric falloff + `16%` base tonal wash | `gridPrimaryColor`, `gridSecondaryColor`, `bearingCoreColor`, `stateFocus` |
| **Dense Gas & Molecular Clouds** | Smooth analytical 3D ellipsoids (`0.92×` semi-axes, `yawDeg`) | **Staggered horizontal broken-stroke hachures** (`—  —  —`) | `6px` row pitch, `12px` horizontal dash cycle (`+6px` row stagger), dash active across `xPhase ∈ [0.12..0.60]`, half-width `0.35–0.90px` | Edge-feathered to `0%` alpha (`smoothstep(0.10, 0.64, |N·V|)`), `5%` interior wash, `0.54` hachure alpha | `categoryPlanet`, `stateFocus` |
| **Superbubbles / Evacuated Cavities** | Smooth analytical 3D ellipsoids (`0.92×` XY, `0.55×` Z) | **`45°` diagonal hairline hatching** (`////`) | `u45 = (x + y) · 0.7071`, `7px` pitch, half-width `0.32–0.85px` | Edge-feathered to `0%` alpha, `4%` interior wash, `0.46` hatch alpha, zero rim outline | `categoryOrbit`, `gridSecondaryColor` |

### Key Shader Equations

- **Relative Volumetric Stipple** (reference PoC: `volumetricPatternGlsl.ts` + `relativeVolumetricShaders.ts`):
  - `intensity = clamp(max(outAlpha * 1.15, luma * 0.92), 0.0, 1.0)`
  - `inkCol = luma > 0.01 ? clamp(accumCol / max(0.32, luma) * 1.05, 0.0, 1.25) : accumCol`
  - `dotR = mix(0.45, 2.35, smoothstep(0.05, 0.92, intensity))`
  - `dotMask = (1.0 - smoothstep(dotR - 0.48, dotR + 0.48, distPx)) * smoothstep(0.04, 0.14, intensity)`
  - `finalAlpha = clamp(outAlpha * 0.16 + dotMask * mix(0.26, 0.88, intensity), 0.0, 0.92)`
  - Zoom attenuation: `RelativeVolumetricLayer` dynamically tightens its focal slab (`halfSpan = mix(2.4, 28.0, zoomT)`), attenuates luminance/max alpha (`lumScale = mix(0.62, 1.0, zoomT^0.45)`), and subtracts local focal baseline density (`uBaselineDensity`) as the camera zooms in so close-in views never wash out.
- **Discrete Feature Hulls** (reference PoC: `softFeatureHullShaders.ts` + `SoftFeatureHullsLayer.tsx`):
  - `edgeFeather = smoothstep(0.10, 0.64, abs(dot(normalize(vViewNormal), normalize(-vViewPos))))`
  - Near-camera clipping protection: `nearFade = smoothstep(0.22, 0.90, length(vViewPos))`
  - Macro-to-close opacity ramp: `scaleFactor = mix(uCloseOpacityScale, uOpacityScale, smoothstep(9.0, 36.0, uCamDist))` (`1.12` close-in, `0.62` macro).

---

## 3. Anti-Moiré & Banding Prevention Rules

Four specific failure modes were diagnosed and eliminated during prototyping; all four are mandatory invariants in production:

1. **Integer CSS-pixel lattice pitches**: Always use exact integer pixel pitches (`8 × 6px` with `4px` stagger for stipple, `6 × 12px` for horizontal hachures, `7px` for `45°` hatching) rather than fractional spacings (e.g. `6.062px`), which cause sub-pixel row shimmer across `1×` and fractional-DPI displays.
2. **Orthogonal pattern topologies (never stack mismatched dot grids)**: Overlapping two dot lattices of different pitches (e.g. `7px` disc dots + `4.8px` cloud dots) inevitably creates macro beat-frequency Moiré waves. Separating classes into **dots** (disc), **horizontal broken strokes** (clouds), and **`45°` diagonal lines** (cavities) eliminates beat-frequency interference entirely.
3. **Smooth analytical ellipsoid geometry (no voxel Marching Tetrahedra)**: Build discrete bubble and cloud hulls from merged smooth `SphereGeometry(1, 32, 20)` primitives with exact analytical outward normals `(ux/rx, uy/ry, uz/rz)` rotated by `yawDeg`. Coarse voxel isosurfaces (`56×56×22`) produce oscillating finite-difference Z-slice normals that manifest as octagonal facets and zebra-stripe banding on curved shells.
4. **Smooth continuous volumetric density + tight raymarch span**:
   - Disable hard density quantisation (`floor(rawD * 7.0) / 7.0`) whenever screen-space stipple mode is active (`uShadingMode > 0.5`) so dot radii vary smoothly without contour-step rings.
   - Keep all `26` raymarch steps concentrated on the zoom-adaptive focal slab (`halfSpan = mix(2.4, 28.0, zoomT)`) rather than stretching `halfSpan` across empty outer space, avoiding coarse `dt` wood-grain slicing.

---

## 4. Dynamic 3D Instrument Scoping (Inside vs Outside)

```mermaid
flowchart LR
  Frame["SpatialFrameProvider (useFrame)"] -->|"focusPoint (vec3), apertureRadius (float)"| Vol["RelativeVolumetricLayer"]
  Frame -->|"focusPoint (vec3), apertureRadius (float)"| Hulls["SoftFeatureHullsLayer"]
  Frame -->|"focusPoint (vec3), apertureRadius (float)"| Outer["OuterGalaxyContourLayer"]
```

### Spherical Coordinate Contract

- **True 3D sphere, not 2D `Z=0` footprint**: Every layer measures 3D Euclidean distance `r = length(worldPos - uFocusTarget)` against live `uApertureRadius`. Panning in `X/Y/Z`, orbiting, zooming, or focusing a landmark moves the 3D spherical lens dynamically in lockstep with `CartographicInstrument` (`CoordinateFins` and `PlanarGrid`).
- **Strict screen-constant instrument invariant**: In `src/components/canvas/instrument/SpatialFrameProvider.tsx`, minimum aperture distance clamping must use `Math.min(3.5, frame.camera.minDistance)` (`0.55 kpc` for `MACRO_GALAXY_FRAME`) so the instrument never hits a parsec-scale floor and never starts scaling on the viewport at close zoom.

### Behaviour Across the Aperture Boundary

| Layer | Inside 3D Sphere (`r <= ~0.94R`) | Transition Band | Outside 3D Sphere (`r >= ~1.06R`) |
| :--- | :--- | :--- | :--- |
| **Volumetric Stellar Disc** | Full `8 × 6px` halftone stipple (`intensityScale = 0.86`) | `smoothstep(0.94R, 1.04R, r)` | Drops sharply to near-zero (`outsideApertureScale = 0.07`, outer `sigma × 0.28`, cooled `55%` toward `uMinorColor`) |
| **Discrete Clouds & Cavities** | Full feathered horizontal hachures (`0.54`) / `45°` hatching (`0.46`) + `4–5%` wash | `smoothstep(0.92R, 1.06R, r)` | Same hatched/hachured pattern attenuated to a `16%` whisper-light ghost (`outsideAlpha = pattern * 0.16`), zero rim outline |
| **Outer `Z=0` Cartographic Contours** | Discarded (`0%` alpha) so inside stays uncluttered | `smoothstep(0.94R, 1.10R, r)` | Projects `4` hairline `fwidth`-anti-aliased density isolines (`0.16, 0.34, 0.56, 0.82`; `smoothstep(0.35, 1.15, dist)`), cyan cavity contour (`0.42`), and `4.5%` stepped fill (`max alpha 0.26`), fading at disc edge (`rGc ∈ [15.2..17.6 kpc]`) |

---

## 5. Production Implementation & R3F Guardrails

- **Outer Contour Textures**: Pre-bake dual `192 × 192` `RGBAFormat` `DataTexture` slices (`global [-10..22] × [-17..17] kpc` and high-res `local [-3.6..3.6]² kpc`) once from precalculated build-time fields, sampling seamlessly in GLSL with `LinearFilter`.
- **Performance & Memory Invariants (`audit:r3f`)**:
  - Zero allocations in `useFrame` (mutate existing `Vector3` / `Vector2` / scalar uniforms in place via `useRef` + `useIsomorphicLayoutEffect`).
  - Pass `raycast={NOOP_RAYCAST}` on all volumetric, contour, and hull `<mesh>` nodes.
  - Dispose every `BufferGeometry`, `PlaneGeometry`, `BoxGeometry`, `ShaderMaterial`, and `DataTexture` in `useEffect` unmount cleanups.
  - Precalculate entity attributes and region catalogues in the build pipeline / binary data shards—zero hardcoded galactic landmark literals in `src/`.
