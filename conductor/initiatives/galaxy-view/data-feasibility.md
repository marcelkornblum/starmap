# Galaxy View Data Feasibility & Pipeline Architecture Report

**Executive verdict:** Building a scientifically credible, continuous **3D Milky Way Galaxy View** (`~0.2 kpc` bubble/cloud resolution up to `~32 kpc` full-disc framing) is **entirely feasible today using open-access astronomical datasets**, provided the offline pipeline adopts a **two-regime data fusion model**:

1. **Empirical 3D Tomography (`≤ 1.25–5 kpc` from Sol):** True 3D voxelised dust extinction, triangulated superbubble shells, 3D molecular clouds, and Gaia DR3 OB/open-cluster overdensities.
2. **Whole-Disc Observational + Parametric Synthesis (`5–25 kpc` Galactocentric):** VLBI maser spiral-arm spines, whole-disc ${}^{12}\text{CO}$ molecular cloud catalogues, WISE H II complexes, and Gaia-calibrated triaxial bar/disc density laws where optical parallax precision drops off behind Galactic dust lanes.

Crucially, **Starmap already ingests several Layer 3 deep-sky catalogues** in [`scripts/sources.config.ts`](../../../scripts/sources.config.ts) (`Cantat-Gaudin` 2,017 open clusters, `Harris` 157 globular clusters, `Green` 294 SNRs, `ATNF` pulsars, `OpenNGC` 13,900+ landmarks) alongside [`data/seed/galactic-structures.json`](../../../data/seed/galactic-structures.json).

---

## 1. The Observational Reality: Why a Single Raw Catalogue Cannot Supply Galaxy View

Streaming raw Gaia DR3 positions (`~1.5B–1.8B` stars) to the browser is neither viable nor useful at kiloparsec scales, and optical surveys suffer severe dust extinction across the inner Galactic Plane and far side of the Galactic Centre (`> 5 kpc`).

| Radial Shell (from Sol) | Dominant Physical Constraint | Best Available 3D Empirical Data | Confidence Tier Mapping |
| :--- | :--- | :--- | :--- |
| **`0.07 – 1.25 kpc`** (Local Cavity & Gould Belt) | Minimal parallax error (`< 5%`); individual clouds and bubbles fully resolved | Parsec-scale 3D Bayesian dust cubes, triangulated Local Bubble mesh, Gaia GCNS/DR3 star counts | **`confirmed`** |
| **`1.25 – 5.0 kpc`** (Local, Sagittarius, Perseus segments) | Moderate extinction; parallax uncertainties grow radially along sightlines | Multi-scale 3D extinction inversion (`10–50 pc` voxels), Gaia DR3 OB/Cepheid density maps, Cantat-Gaudin open clusters | **`confirmed`** / **`candidate`** |
| **`5.0 – 25 kpc`** (Galactic Bar, Far Arms, Outer Warp) | Heavy optical dust obscuration in the midplane; sparse Gaia parallaxes | Radio VLBI maser parallaxes (dust-immune), whole-disc ${}^{12}\text{CO}$ molecular clouds, WISE H II regions, Gaia-calibrated Besançon disc/bar density profile | **`candidate`** (VLBI/WISE) / **`projected`** (extrapolated density) |

> [!IMPORTANT]
> **Starmap's existing `confirmed` / `candidate` / `projected` semantic confidence tokens map cleanly onto this observational boundary:** empirical 3D tomography (`≤ 5 kpc`), VLBI maser anchor ridges, and triangulated bubbles render as **`confirmed`**, radio-kinematic far-side complexes as **`candidate`**, and model-completed far-disc spiral/bar density fields as **`projected`**.

---

## 2. Authoritative Datasets by Galactic Feature

### 2.1 Spiral Arms & Whole-Disc Stellar Density
| Dataset / Model | Authority & Access | Coverage & Resolution | Role in Galaxy View |
| :--- | :--- | :--- | :--- |
| **Reid et al. (2019) VLBI Maser Spine** | BeSSeL Survey & VERA (`VizieR J/ApJ/885/131`) | Whole-disc trigonometric maser parallaxes (`~200` HMSFRs) + fitted log-periodic arm parameters | Rigid, dust-immune geometric backbone for **Scutum-Centaurus**, **Sagittarius-Carina**, **Perseus**, **Norma-Outer**, and **Local** arms. |
| **Gaia DR3 Asymmetric Disc & OB Overdensities** | ESA Gaia Collaboration, Drimmel, Poggio et al. (2021/2023) via ESA Gaia Archive (`gea.esac.esa.int`) | `~5 kpc` around Sol; Upper Main Sequence, OB stars, Classical Cepheids, RGB kinematics | Empirical density overdensities confirming the `≥ 8 kpc` **Local (Orion-Cygnus) Arm**, disc **warp/corrugations**, and bar-driven streaming motions. |
| **Gaia-Adjusted Besançon Model** | Robin, Bienaymé et al. (2022) & Bland-Hawthorn & Gerhard (2016) synthesis | Full Milky Way (`0–25 kpc` Galactocentric) | Smooth radial/vertical stellar density priors: exponential thin/thick discs, outer disc flare, and the **$27^\circ$ boxy/peanut Galactic Bar**. |
| **Gaia DR3 Aggregated Star-Count Grid** | ESA Gaia DR3 (`Open Access`, server-side ADQL aggregation) | All-sky binned offline via TAP ADQL (`<= 2 MB` pre-aggregated 3D histogram, zero raw star download) | Empirical local stellar density normalisation within `~3 kpc` without downloading raw billion-row tables. |

### 2.2 Interstellar Dust, Molecular Gas Clouds & Filaments
| Dataset | Authority & Access | Coverage & Resolution | Role in Galaxy View |
| :--- | :--- | :--- | :--- |
| **Edenhofer et al. (2024) 3D Dust Map** | Zenodo / `dustmaps` (`A&A`, 2024; `69 pc – 1.25 kpc`) | `516` log-spaced distance bins (`~1–2 pc` radial res.), HEALPix $N_{\text{side}}=256$ (`14′` angular res.) | Ultra-crisp 3D dust/gas structures around Sol: Orion, Taurus, Perseus, Cepheus, and Local Cavity boundary walls. |
| **Vergely, Lallement & Cox (2022) 3D Extinction Cubes** | CDS VizieR `J/A+A/664/A174` | Nested cubes: `10 pc` local up to `50 pc` voxels across **$10 \times 10 \times 0.8\text{ kpc}^3$** | Continuous empirical dust-and-gas 3D scalar field spanning the entire Solar Quadrant, Local Arm, Perseus ridge, and Sagittarius-Carina gap. |
| **Cahlon et al. (2024) 3D Molecular Cloud Catalogue** | CDS VizieR / arXiv (derived from 3D dust maps) | True 3D spatial cloud envelopes within `1.25–2 kpc` | Solves kinematic distance ambiguity for nearby GMCs, giving exact 3D bounding volumes, masses, and densities. |
| **Miville-Deschênes, Murray & Lee (2017) Molecular Clouds** | CDS VizieR `J/ApJ/834/57` / NASA HEASARC (`MWMC`) | **8,107** ${}^{12}\text{CO}$ molecular clouds across the full Galactic plane ($b = \pm 5^\circ$, `~98%` of CO emission) | Populates dense star-forming gas regions (`W43`, `W49A`, `Cygnus X`, `Carina`, far-arm GMC belts) across the entire Milky Way disc. |
| **Anderson et al. WISE Galactic H II Regions** | CDS VizieR / WISE MIR survey | Thousands of massive ionised H II complexes disc-wide | Highlights active OB star-formation knots along spiral arms and the bar tips. |

### 2.3 Superbubbles, Cavities & Shells
| Dataset | Authority & Access | Coverage & Resolution | Role in Galaxy View |
| :--- | :--- | :--- | :--- |
| **Zucker et al. (2022) & O'Neill et al. Local Bubble 3D Mesh** | *Nature* (2022) / Harvard Dataverse (`10.7910/DVN/E8PQOD` & `10.7910/DVN/INB1RB`) | `~300 pc` cavity + chimney extensions around Sol | Exact triangulated 3D shell surface and rim star-forming associations for the Local Cavity when zoomed into `0.2–1 kpc`. |
| **3D Dust Cavity Extraction (via Vergely/Edenhofer)** | Derived offline in `scripts/build-data.ts` via inverted differential extinction thresholds | Continuous across `5–10 kpc` local cube | Automatically delineates **Loop I**, **Orion-Eridanus**, **Gum**, **Cygnus X**, and interarm voids directly from low-extinction pockets in the 3D dust grid. |
| **Existing Starmap Layer 3 Seed & Catalogues** | Already declared in [`scripts/sources.config.ts`](../../../scripts/sources.config.ts) (`Cantat-Gaudin`, `Harris`, `Green SNRs`, `OpenNGC`) | Full Milky Way | Supplies open clusters (`2,017`), globular clusters (`157` tracing the halo/bulge), and supernova remnants (`294`) without adding new upstream dependencies. |

---

## 3. Offline Pipeline Integration & Client Payload Budget

Following Starmap's strict rule (**zero raw catalogues in browser; all transforms precalculated offline** in [`docs/architecture/data-pipeline.md`](../../../docs/architecture/data-pipeline.md)):

1. **Build-Time Data Fusion (`scripts/pipeline/galaxyField.ts`):**
   - **Step 1 (Empirical Grid Ingestion):** Sample Vergely et al. (`J/A+A/664/A174`) `10 × 10 × 0.8 kpc` differential extinction grid and Edenhofer et al. (`≤ 1.25 kpc`) inner core into a dual-LOD 3D scalar tensor (coarse whole-disc grid + high-res local Solar patch).
   - **Step 2 (Parametric Smooth Blend):** Outside the `5 kpc` empirical horizon, smoothly blend (`smoothstep` radial transition over `3.5–5.5 kpc` from Sol) into the Reid et al. (2019) log-periodic spiral arm ridges + Gaia-calibrated Besançon thin/thick disc & $27^\circ$ boxy bar profile, modulated by the 8,107 Miville-Deschênes et al. CO molecular clouds and WISE H II complexes.
   - **Step 3 (Precalculated Geometry / Texture Baking):** Export compact binary 3D fields (`public/data/galaxy/disc-density.bin` at `256 × 256 × 24 × 3` channels [stellar, gas/dust, cavity] = `~4.7 MB` raw, **`~550–850 KB` gzipped**; plus `local-cavity-density.bin` at `128 × 128 × 32` spanning `±1.5 kpc` = **`~250 KB` gzipped**) alongside precalculated analytical cloud/cavity catalogues and `Z=0` outer contour slices so client boot takes `< 15 ms` with zero runtime meshing overhead.

2. **Coordinate Alignment:**
   - Every dataset converts cleanly via standard Galactocentric-to-Heliocentric transformations into Starmap's exact `GALACTIC_FRAME` axes (`+X` toward `Sgr A*` at `8.18 kpc`, `+Y` along $l = 90^\circ$, `+Z` North Galactic Pole, Sol at `[0, 0, 0]`), differing only by unit scale (`1 kpc = 1,000 pc`).

---

## 4. Technical Risks & Mitigations

| Risk | Impact | Mitigation |
| :--- | :--- | :--- |
| **Fingers-of-God Radial Smearing in 3D Dust Maps** | Sightlines beyond `~1.5 kpc` stretch clouds radially toward Sol due to parallax uncertainty. | Use Vergely et al. (2022) multi-scale smoothed prior beyond `1.25 kpc` and reserve high-frequency dust contours (`Edenhofer 2024`) to the inner `1.25 kpc` patch. |
| **100:1 Vertical Thin-Disc Aspect Ratio (`32 kpc` wide vs `0.3 kpc` thick)** | Viewed obliquely, unscaled `1:1` vertical structure collapses into a 1-pixel razor edge, hiding bubbles and the Radcliffe Wave. | Expose a cartographic vertical scale multiplier (**`Z Exaggeration`**, default `~2.5×–3×`, toggleable to true `1×` metric) clearly labelled in the HUD/Scale Pill. |
| **Seamless Handoff Between Galaxy View (`kpc`) & Neighbourhood (`pc`)** | Switching scales should feel spatially anchored rather than jarring. | Pin Sol (`[0, 0, 0]`) and the Local Cavity (`300 pc`) as overlapping landmarks in both frames so diving into Sol smoothly transitions from `/galaxy` (`0.2 kpc` aperture) to `/neighbourhood` (`100 pc` dense binary sectors). |
