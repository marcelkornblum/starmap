# Authoritative Astronomical Data Sources Specification

This document details the scientific authorities, licences, scope, citations, checksums, and pipeline roles for all astronomical datasets integrated into Starmap. The canonical, executable registry of active sources is maintained in [`scripts/sources.config.ts`](../../scripts/sources.config.ts) (`DATA_SOURCES_REGISTRY`).

For pipeline build architecture, see [data-pipeline.md](../architecture/data-pipeline.md); for binary and compact JSON schemas, see [data-formats.md](./data-formats.md).

---

## 1. Architectural Scope & Serving Strategy

1. **Unified Spatial Frame:** Every coordinate across all four scales is stored in **Heliocentric Galactic J2000 Cartesian** coordinates (`+X` towards `Sgr A*`, `+Y` towards `l = 90°`, `+Z` towards the North Galactic Pole, Sol at `[0, 0, 0]`).
2. **Quality Priority:** **Completeness > Accuracy > Performance**.
3. **Four-Scale Serving & LOD Hierarchy:**
   - **Galaxy View (`/galaxy`, $\le 25\text{ kpc}$):** Dual-LOD `GALX` v3 3D volumetric density fields in pc (`public/data/galaxy/macro-disc-density.<hash>.bin`, `public/data/galaxy/local-tomography-density.<hash>.bin`) paired with `GTIL` v2 `LOD 0 / LOD 1 / LOD 2` spatial hull shards in pc (`public/data/galaxy/shards/index.<hash>.json` v2, `public/data/galaxy/shards/tile_<lod>_*.<hash>.bin`).
   - **Neighbourhood View (`/neighbourhood`, $\le 500\text{ pc}$ horizon / $\le 100\text{ pc}$ stellar sectors):** `25 pc` binary star partitions (`public/data/partitions/sector_*.<hash>.bin`), sector-grouped system summaries (`public/data/summaries/sector_*.<hash>.json`), and near-focus `GTIL` v2 ISM cavity and molecular cloud tiles across every LOD consumed directly in pc data space by the unified [`GalaxyTileStreamer`](../../src/services/galaxy/galaxyTileStreamer.ts) and [`GalaxyTileHullsLayer`](../../src/components/canvas/galaxy/GalaxyTileHullsLayer.tsx).
   - **System & Planet Views (`/system/$systemId`, `/planet/$planetId`):** Hybrid detail shards (`public/data/details/sectors/sector_*.<hash>.json`, `public/data/details/structures/<0..z>.<hash>.json`, `public/data/details/sol-primary.<hash>.json`, `public/data/details/sol-minor/<0..z>.<hash>.json`) indexed by `public/data/details/routing.<hash>.json` and resolved through the content-hashed asset map `public/data/manifest.json`.
   - **Search, Overlays & Baselines:** Tiered startup search (`public/data/search/startup.<hash>.json`, enforced $\le 1.5\text{ MiB}$), category shards (`core`, `stars`, `planets`, `structures`, `minor-bodies`, `layers`), 36 prefix-bucketed galactic catalogue shards (`public/data/search/galactic-catalog.<0..z>.<hash>.json`), dataset layer shards (`public/data/overlays/layers/`), and reference datasets (`reference-baselines.<hash>.json`, `guide-examples.<hash>.json`).
4. **Offline Acquisition & Ingestion:** All raw data acquisition, digest verification, FITS/VOTable/archive parsing, volumetric synthesis, and shard compilation execute offline via Node.js streams (`scripts/fetch-sources.ts` and `scripts/build-data.ts`). The runtime client application never loads raw catalogues.

---

## 2. Canonical Data Sources Registry

All enabled sources correspond 1:1 to `DATA_SOURCES_REGISTRY` in [`scripts/sources.config.ts`](../../scripts/sources.config.ts):

| # | Layer | Source ID | Source Name | Scientific Authority | Scope / Volume | Purpose in Starmap |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **01** | Layer 1 | `stellar-hyg-database` | **HYG Star Database (v3)** | Astronexus (Hipparcos / Yale / Gliese) | All sky (`31.9 MB`) | Historical cross-identifications (HIP, HD, HR, Gliese), Bayer/Flamsteed designations, and spectral types. |
| **02** | Layer 1 | `stellar-gaia-dr3-gcns` | **Gaia Catalogue of Nearby Stars (GCNS / Gaia DR3)** | ESA / Gaia DPAC / CDS VizieR (`J/A+A/649/A6`) | `331,312` stars ($\le 100\text{ pc}$) | Foundational 100 pc stellar spine: 5-parameter astrometry, 3D space velocities, and $G/BP/RP$ photometry. |
| **03** | Layer 1 | `stellar-recons-10pc` | **RECONS 10-Parsec Census** | Research Consortium On Nearby Stars (RECONS) | Verified census ($\le 10\text{ pc}$) | Ground-truth census for ultra-cool red dwarfs, white dwarfs, and brown dwarfs within 10 pc. |
| **04** | Layer 1 | `stellar-iau-wgsn` | **IAU Catalog of Star Names** | International Astronomical Union (IAU) WGSN | Approved proper names (`228 KB`) | Official common stellar proper names replacing raw numeric catalogue identifiers. |
| **05** | Layer 1 | `stellar-simbad-identifiers` | **SIMBAD Cross-Identifications** | Centre de Données astronomiques de Strasbourg (CDS) | Multi-catalogue identifiers | Deterministic aliasing across 40+ astronomical designation schemes. |
| **06** | Layer 1 | `stellar-aavso-vsx` | **General Catalogue of Variable Stars (GCVS) / AAVSO** | Sternberg Astronomical Inst. / AAVSO | Confirmed variable stars (`2.5 MB`) | Luminosity oscillation periods and stellar variability classifications. |
| **07** | Layer 2 | `exoplanet-oec` | **Open Exoplanet Catalogue** | Open Exoplanet Catalogue Community | `5,400+` confirmed planets | Multi-body hierarchical representations (A/B/C stellar components and circumbinary orbits). |
| **08** | Layer 2 | `exoplanet-nasa-archive` | **NASA Exoplanet Archive (PSCompPars)** | NASA / Caltech IPAC | Composite planet parameters | Authoritative planetary masses, radii, equilibrium temperatures, and stellar insolation. |
| **09** | Layer 2 | `exoplanet-eu-encyclopaedia` | **Extrasolar Planets Encyclopaedia (Exoplanet.eu)** | Observatoire de Paris | Confirmed and candidate planets | Independent European survey verification, orbital drift, and direct-imaging photometry. |
| **10** | Layer 2 | `exoplanet-phl-habitable` | **Habitable Worlds Catalog (PHL)** | Planetary Habitability Laboratory (UPR Arecibo) | Confirmed HZ candidates | Earth Similarity Index (ESI), Habitable Zone margins, and surface temperature models. |
| **11** | Layer 2 | `exoplanet-iau-name-exoworlds` | **IAU NameExoWorlds Common Names** | International Astronomical Union (IAU) | Public-named systems | Officially sanctioned colloquial names for host stars and exoplanets. |
| **11b**| Layer 2 | *(Seed)* `CIRCUMSTELLAR_DISKS_CATALOG` | **Resolved Circumstellar Disks & Belts** | ALMA / Herschel / JWST / Spitzer surveys | Resolved disks ($\le 100\text{ pc}$) | Debris disks, asteroid belts, and Kuiper belts in `data/seed/circumstellar-disks.json`. |
| **12** | Layer 3 | `galactic-structures-curated` | **Local Galactic Structures & Clusters Catalog** | Cantat-Gaudin / Harris / ATNF / CDS | Curated local structures | Deep-sky associations, open clusters, supernova remnants, Local Bubble, Radcliffe Wave, and Galactic landmarks. |
| **13** | Layer 3 | `galactic-cantat-gaudin-clusters` | **Gaia DR2/DR3 Open Clusters Catalog** | T. Cantat-Gaudin et al. / CDS VizieR (`J/A+A/640/A1`) | `2,017` open clusters | 3D Cartesian positions, proper motions, ages, radii, and cluster member counts. |
| **14** | Layer 3 | `galactic-harris-globulars` | **Harris Milky Way Globular Clusters Catalog (2010 Edition)** | W. E. Harris (McMaster Univ.) / CDS VizieR (`VII/195`) | `157` globular clusters | Milky Way halo coordinates, core radii, integrated magnitudes, and metallicities. |
| **15** | Layer 3 | `galactic-greens-snr` | **Green's Catalogue of Galactic Supernova Remnants** | D. A. Green (Cavendish Lab) / CDS VizieR (`VII/284`) | `294` remnants | Supernova remnant Galactic coordinates, angular sizes, radio fluxes, and morphologies. |
| **16** | Layer 3 | `galactic-atnf-pulsars` | **ATNF Pulsar Database** | ATNF (CSIRO) / CDS VizieR (`VII/189`) | `706+` pulsars | Spin periods, period derivatives, dispersion measures, and kinematic distances. |
| **17** | Layer 3 | `galactic-hash-planetary-nebulae` | **Strasbourg-ESO Catalogue of Galactic Planetary Nebulae** | Strasbourg Astronomical Obs. / ESO / CDS (`V/84`) | Galactic planetary nebulae | Planetary nebulae central positions and angular dimensions. |
| **18** | Layer 3 | `galactic-messier-caldwell` | **OpenNGC Master Deep-Sky Catalog (NGC, IC, Messier, Caldwell)** | M. Verga / SEDS / Open NGC Project | `13,971` deep-sky objects | Messier, Caldwell, NGC, and IC landmarks with coordinates, magnitudes, and popular names. |
| **19** | Layer 3 | `ism-edenhofer-2024-1kpc` | **Edenhofer et al. (2024) 3D Galactic Dust Map (1.25 kpc HEALPix)** | MPA / Zenodo (`10658339`) | $\le 1.25\text{ kpc}$ (`3.25 GB` FITS) | Parsec-scale volumetric 3D dust extinction density and uncertainty across the local ISM. |
| **20** | Layer 3 | `ism-edenhofer-2024-2kpc` | **Edenhofer et al. (2024) 3D Galactic Dust Map (2 kpc Validation HEALPix)** | MPA / Zenodo (`10658339`) | $\le 2.0\text{ kpc}$ (`4.12 GB` FITS) | Extended 2 kpc volumetric 3D dust extinction shells bridging local dust into adjacent arms. |
| **21** | Layer 3 | `ism-vergely-2022-3d-dust` | **Vergely, Lallement & Cox (2022) 3D Dust Extinction Cube (HPX7)** | GEPI Obs. de Paris / ACRI-ST / Zenodo (`22129167`) | Wide-field (`28+ MB` VOTable) | NSIDE=128 HEALPix Gaia EDR3/2MASS extinction horizons bridging the local ISM to spiral arms. |
| **22** | Layer 3 | `ism-oneill-2024-local-bubble` | **O'Neill et al. (2024) Local Bubble 3D Shell & Magnetic Field Model** | CfA Harvard & Smithsonian / Harvard Dataverse | Full-sky (`138 MB` FITS) | 3D Local Bubble cavity inner/outer wall distances and Taubin-smoothed shell mesh. |
| **23** | Layer 3 | `ism-cahlon-2023-table1` | **Cahlon et al. (2023) Local Chimneys & Molecular Cloud Catalog (Table 1)** | CfA / Harvard Dataverse | Local plane (`17 KB` FITS) | Distances, masses, and physical radii for local 3D molecular clouds. |
| **24** | Layer 3 | `ism-cahlon-2023-positions` | **Cahlon et al. (2023) 3D Galactic Cloud Positions** | CfA / Harvard Dataverse | Local plane (`3.14 MB` FITS) | Voxel-level 3D Galactic Cartesian envelopes for local molecular cloud complexes. |
| **25** | Layer 3 | `ism-konietzka-2024-radcliffe-model` | **Konietzka et al. (2024) Radcliffe Wave 3D Oscillation Model** | CfA / Harvard Dataverse | `2.7 kpc` spine (`40+ KB` TSV) | Best-fit damped sinusoidal 3D spatial trajectory and vertical velocity model of the Radcliffe Wave. |
| **26** | Layer 3 | `ism-konietzka-2024-radcliffe-co` | **Konietzka et al. (2024) Radcliffe Wave CO Cloud Kinematics** | CfA / Harvard Dataverse | Radcliffe CO anchors (`4.5+ KB` TSV) | 3D positions and CO radial velocities for star-forming clouds tracing the Radcliffe Wave. |
| **27** | Layer 3 | `ism-zucker-2020-handbook` | **Zucker et al. (2020) Local Molecular Cloud Distances Handbook** | CfA / Harvard Dataverse / CDS (`J/A+A/633/A51`) | $\le 2.5\text{ kpc}$ (`50+ KB` TSV) | Uniform Gaia DR2 extinction-based distances for named nearby molecular clouds. |
| **28** | Layer 3 | `ism-redfield-2008-clic` | **Redfield & Linsky (2008) Complex of Local Interstellar Clouds (CLIC)** | arXiv (`0709.4480`) / Wesleyan Univ. | $\le 15\text{ pc}$ (`600+ KB` tar.gz) | Kinematics and boundary envelopes of the 15 clouds in the Local Fluff (LIC, G Cloud, etc.). |
| **29** | Layer 3 | `galaxy-gaia-dr3-star-grid` | **ESA Gaia DR3 3D Galactic Star Density Grid (HEALPix NSIDE=32)** | ESA / Gaia Archive TAP (ARI fallback) | $\le 5\text{ kpc}$ ($\ge 5\sigma$ parallaxes) | Aggregated 3D Galactic stellar density cells sampling local arm and disc populations. |
| **30** | Layer 3 | `galaxy-reid-2019-masers` | **Reid et al. (2019) VLBI Trigonometric Maser Parallaxes** | CfA VizieR (`J/ApJ/885/131`) / BeSSeL Survey | `~200` HMSFRs (`27 KB` TSV) | Direct VLBI trigonometric parallax anchors tracing Galactic spiral arms. |
| **31** | Layer 3 | `galaxy-miville-2017-co` | **Miville-Deschênes et al. (2017) Galactic Molecular Clouds (CO)** | CfA VizieR (`J/ApJ/834/57`) / IAS | `8,107` GMCs (`1.8 MB` TSV) | Milky Way giant molecular cloud complexes extracted from Dame et al. $^{12}\text{CO}$ survey data. |
| **32** | Layer 3 | `galaxy-anderson-2014-hii` | **Anderson et al. (2014) WISE Catalog of Galactic H II Regions** | CfA VizieR (`J/ApJS/212/1`) / WVU | `~8,400` H II regions (`1.0 MB` TSV) | All-sky mid-infrared census of massive star-forming H II regions across the Galactic disc. |
| **33** | Layer 3 | `galaxy-chen-2020-clouds` | **Chen et al. (2020) Gaia DR2 Large Molecular Cloud Distance Catalog** | CfA VizieR (`J/MNRAS/493/351`) / Yunnan Univ. | `567` clouds ($\le 4\text{ kpc}$) | Homogeneous Gaia DR2 extinction-anchored molecular clouds and masses within 4 kpc. |
| **34** | Layer 4 | `solar-system-horizons-primary` | **NASA JPL Horizons Ephemeris & Solar System Catalog** | NASA JPL SSD / IAU MPC | Sun, 8 planets, $>30$ moons | Osculating Keplerian orbital elements and physical parameters for primary Solar System bodies. |
| **35** | Layer 4 | `solar-system-jpl-sbdb-asteroids` | **IAU Minor Planet Center Distant Objects (Centaurs, Trojans & TNOs)** | IAU MPC / JPL SBDB | `8,270` distant bodies | Keplerian orbital elements for Centaurs, Jupiter Trojans, KBOs, and Scattered Disc Objects. |
| **36** | Layer 4 | `solar-system-iau-mpc-mpcorb` | **IAU Minor Planet Center Potentially Hazardous Asteroids (PHA)** | IAU Minor Planet Center | `2,544` PHAs | Standardised Keplerian orbits for confirmed Potentially Hazardous Asteroids (MOID $\le 0.05\text{ AU}$). |
| **37** | Layer 4 | `solar-system-iau-wgsbn-names` | **IAU Minor Planet Center Cometary Orbital Elements** | IAU MPC / WGSBN | `4,653` comets | Orbital elements for periodic, parabolic, and hyperbolic comets. |
| **38** | Layer 4 | `solar-system-jpl-sentry-cad` | **NASA JPL Sentry & Close Approach Data (CAD)** | NASA JPL CNEOS | Near-Earth Objects | Impact monitoring and Earth close-approach encounter dates, distances, and relative velocities. |

---

## 3. Detailed Data Source Breakdown

### Layer 1: Stars & Kinematics (Solar Neighbourhood $\le 100\text{ pc}$)

#### 1. HYG Star Database (v3) (`stellar-hyg-database`)
- **Scientific Authority:** Astronexus (Hipparcos, Yale Bright Star, Gliese catalogues).
- **Upstream Resource:** `https://codeberg.org/astronexus/hyg/media/branch/main/data/athyg_v3/hyglike_from_athyg_v32.csv.gz` (`data/hygdata_v3.csv`).
- **Citation:** Nash, D. (2019). The HYG Database. https://github.com/astronexus/HYG-Database.
- **Licence:** CC BY-SA 2.5 / Public Domain.
- **Scope:** All-sky bright star cross-identification (`31.9 MB`).
- **Fields Provided:** `proper`, `bayer`, `flam`, `con`, `hip`, `hd`, `hr`, `gl`, `mag`, `absmag`, `spect`, `ci`, `lum`.
- **Target Artefacts:** `public/data/summaries/sector_*.<hash>.json`, `public/data/details/sectors/sector_*.<hash>.json`, `public/data/search/{startup,core,stars}.<hash>.json`.

#### 2. Gaia Catalogue of Nearby Stars (GCNS / Gaia DR3) (`stellar-gaia-dr3-gcns`)
- **Scientific Authority:** European Space Agency (ESA) / Gaia DPAC / CDS VizieR (`J/A+A/649/A6`).
- **Upstream Resource:** `https://cdsarc.cds.unistra.fr/ftp/J/A+A/649/A6/table1c.dat.gz` (`data/raw/gaia_dr3_gcns.dat.gz`).
- **Citation:** Gaia Collaboration, Smart, R.L., et al. (2021). A&A 649, A6.
- **Licence:** ESA Gaia Open Access.
- **Scope:** `331,312` verified stars within 100 parsecs of Sol (`72 MB`).
- **Fields Provided:** `source_id`, `ra`, `dec`, `parallax`, `pmra`, `pmdec`, `radial_velocity`, `radial_velocity_error`, $G/BP/RP$ photometry.
- **Target Artefacts:** `public/data/partitions/sector_*.<hash>.bin`, `public/data/summaries/sector_*.<hash>.json`, `public/data/details/sectors/sector_*.<hash>.json`, `public/data/search/{startup,core,stars}.<hash>.json`.

#### 3. RECONS 10-Parsec Census (`stellar-recons-10pc`)
- **Scientific Authority:** Research Consortium On Nearby Stars (RECONS).
- **Upstream Resource:** `https://cdsarc.cds.unistra.fr/ftp/J/AJ/155/265/table1.dat` (`data/raw/recons_10pc.dat`) paired with `data/seed/recons-10pc.json`.
- **Citation:** Henry, T.J. et al. (2018). AJ 155, 265.
- **Licence:** Public Scientific Domain.
- **Scope:** Verified stellar and substellar systems within 10.0 parsecs (`13 KB`).
- **Fields Provided:** `recons_id`, `system_type`, `multiplicity`, `mass_estimate`.
- **Target Artefacts:** `public/data/partitions/sector_*.<hash>.bin`, `public/data/summaries/sector_*.<hash>.json`, `public/data/details/sectors/sector_*.<hash>.json`.

#### 4. IAU Catalog of Star Names (`stellar-iau-wgsn`)
- **Scientific Authority:** International Astronomical Union (IAU) Working Group on Star Names (WGSN).
- **Upstream Resource:** `https://raw.githubusercontent.com/cyschneck/iau-star-names/main/iau_proper_stars.csv` (`data/raw/iau_proper_stars.csv`) paired with `data/seed/iau-star-names.json`.
- **Citation:** Mamajek, E. et al. (2016–2026). IAU Working Group on Star Names (WGSN) Bulletins.
- **Licence:** IAU Open Access.
- **Scope:** Official IAU proper star names (`228 KB`).
- **Fields Provided:** `proper_name`, `hip_id`, `designation`, `etymology`, `constellation`.
- **Target Artefacts:** `public/data/summaries/sector_*.<hash>.json`, `public/data/details/sectors/sector_*.<hash>.json`, `public/data/search/{startup,core,stars}.<hash>.json`.

#### 5. SIMBAD Cross-Identifications (`stellar-simbad-identifiers`)
- **Scientific Authority:** Centre de Données astronomiques de Strasbourg (CDS).
- **Upstream Resource:** Declarative seed `data/seed/system-aliases.json` (`~15 MB` literature coverage).
- **Citation:** Wenger, M. et al. (2000). A&AS 143, 9.
- **Licence:** CDS Open Service Terms.
- **Scope:** Deterministic aliasing across 40+ catalogue designation schemes.
- **Fields Provided:** `canonical_id`, `aliases`, `bibcode_count`.
- **Target Artefacts:** `public/data/details/sectors/sector_*.<hash>.json`, `public/data/search/{core,stars}.<hash>.json`.

#### 6. General Catalogue of Variable Stars (GCVS) / AAVSO (`stellar-aavso-vsx`)
- **Scientific Authority:** Sternberg Astronomical Institute / AAVSO.
- **Upstream Resource:** `https://cdsarc.cds.unistra.fr/ftp/B/gcvs/gcvs_cat.dat.gz` (`data/raw/gcvs_variables.dat.gz`).
- **Citation:** Samus, N.N. et al. (2017). Astronomy Reports 61, 80.
- **Licence:** Open Scientific Access.
- **Scope:** Confirmed variable stars (`2.5 MB`).
- **Fields Provided:** `var_type`, `period_days`, `epoch`, `mag_max`, `mag_min`.
- **Target Artefacts:** `public/data/summaries/sector_*.<hash>.json`, `public/data/details/sectors/sector_*.<hash>.json`.

---

### Layer 2: Extrasolar Planets & Habitability

#### 7. Open Exoplanet Catalogue (`exoplanet-oec`)
- **Scientific Authority:** Open Exoplanet Catalogue Community / GitHub.
- **Upstream Resource:** `https://raw.githubusercontent.com/OpenExoplanetCatalogue/oec_tables/master/comma_separated/open_exoplanet_catalogue.txt` (`data/raw/open_exoplanet_catalogue.csv`).
- **Citation:** Open Exoplanet Catalogue (2026). https://github.com/OpenExoplanetCatalogue/oec_tables.
- **Licence:** MIT License.
- **Scope:** `5,400+` confirmed planets (`0.77 MB`).
- **Fields Provided:** `semimajoraxis`, `eccentricity`, `period`, `inclination`, `ascendingnode`, `periastron`.
- **Target Artefacts:** `public/data/details/sectors/sector_*.<hash>.json`, `public/data/search/{startup,core,planets}.<hash>.json`.

#### 8. NASA Exoplanet Archive (PSCompPars) (`exoplanet-nasa-archive`)
- **Scientific Authority:** NASA / Caltech Infrared Processing and Analysis Center (IPAC).
- **Upstream Resource:** TAP query against `pscomppars` (`https://exoplanetarchive.ipac.caltech.edu/TAP/sync?...`, `data/raw/nasa_exoplanet_archive.csv`).
- **Citation:** Akeson, R.L. et al. (2013). PASP 125, 989.
- **Licence:** NASA Open Data / Public Domain.
- **Scope:** Official NASA composite exoplanet clearinghouse (`192 KB`).
- **Fields Provided:** `pl_name`, `pl_orbper`, `pl_orbsmax`, `pl_bmasse`, `pl_rade`, `pl_eqt`, `pl_insol`.
- **Target Artefacts:** `public/data/details/sectors/sector_*.<hash>.json`, `public/data/search/{startup,core,planets}.<hash>.json`.

#### 9. Extrasolar Planets Encyclopaedia (`exoplanet-eu-encyclopaedia`)
- **Scientific Authority:** Observatoire de Paris / exoplanet.eu.
- **Upstream Resource:** `https://exoplanet.eu/catalog/csv/` (`data/raw/exoplanet_eu.csv`).
- **Citation:** Schneider, J. et al. (2011). A&A 532, A79.
- **Licence:** Open Scientific Access.
- **Scope:** Direct-imaging, astrometry, and microlensing detections (`3.5 MB`).
- **Fields Provided:** `detection_type`, `star_age`, `star_teff`, `orbital_drift`.
- **Target Artefacts:** `public/data/details/sectors/sector_*.<hash>.json`.

#### 10. Habitable Worlds Catalog (PHL) (`exoplanet-phl-habitable`)
- **Scientific Authority:** Planetary Habitability Laboratory (PHL) / University of Puerto Rico at Arecibo.
- **Upstream Resource:** `https://www.hpcf.upr.edu/~abel/phl/hec2/database/phl_exoplanet_catalog.csv` (`data/raw/phl_habitable_catalog.csv`).
- **Citation:** Méndez, A. et al. (2021). Habitability of Exoplanets. Springer.
- **Licence:** PHL Open Access.
- **Scope:** Habitable Zone candidates (`< 500 KB`).
- **Fields Provided:** `esi`, `hz_zone`, `hz_composition`, `surface_temp_c`.
- **Target Artefacts:** `public/data/summaries/sector_*.<hash>.json`, `public/data/details/sectors/sector_*.<hash>.json`.

#### 11. IAU NameExoWorlds Common Names (`exoplanet-iau-name-exoworlds`)
- **Scientific Authority:** International Astronomical Union (IAU) NameExoWorlds Campaign.
- **Upstream Resource:** Declarative seed `data/seed/name-exoworlds.json` (`2.7 KB`).
- **Citation:** IAU Executive Committee Working Group on Public Naming of Planets (2015–2026).
- **Licence:** IAU Open Access.
- **Scope:** Officially voted colloquial exoplanet and host-star names.
- **Fields Provided:** `official_planet_name`, `official_host_name`, `cultural_origin`, `naming_citation`.
- **Target Artefacts:** `public/data/details/sectors/sector_*.<hash>.json`, `public/data/search/{startup,core,planets}.<hash>.json`.

#### 11b. Resolved Circumstellar Disks & Belts (`CIRCUMSTELLAR_DISKS_CATALOG`)
- **Scientific Authority:** ALMA / Herschel / JWST / Spitzer resolved debris-disc surveys.
- **Upstream Resource:** Seed catalogue `data/seed/circumstellar-disks.json`.
- **Licence:** Public Scientific Domain.
- **Scope:** Resolved debris discs, asteroid belts, and Kuiper belts within 100 parsecs.
- **Fields Provided:** `id`, `name`, `kind`, `innerRadiusAu`, `outerRadiusAu`, `semiMajorAxisAu`, `tempK`, `composition`, `confidence`.
- **Target Artefacts:** `public/data/details/sectors/sector_*.<hash>.json`.

---

### Layer 3: Galactic Structures, Interstellar Medium & Milky Way ($\le 25\text{ kpc}$)

#### 12. Local Galactic Structures & Clusters Catalog (`galactic-structures-curated`)
- **Scientific Authority:** Cantat-Gaudin et al. / Harris / ATNF / CDS Strasbourg.
- **Upstream Resource:** Seed catalogue `data/seed/galactic-structures.json` (`< 50 KB`).
- **Citation:** Cantat-Gaudin et al. (2020) A&A 640, A1; Harris, W.E. (2010); Manchester et al. (2005) AJ 129.
- **Licence:** Public Scientific Domain.
- **Scope:** Curated associations, open clusters, Local Bubble, Radcliffe Wave, Galactic Bar, and spiral-arm landmarks.
- **Fields Provided:** `id`, `name`, `type`, `x`, `y`, `z`, `dist`, `radiusPc`, `ageMyr`, `memberCount`, `designations`, `description`.
- **Target Artefacts:** `public/data/galaxy/shards/*`, `public/data/details/structures/<0..z>.<hash>.json`, `public/data/search/{startup,structures,galactic-catalog.<bucket>}.<hash>.json`.

#### 13. Gaia DR2/DR3 Open Clusters Catalog (`galactic-cantat-gaudin-clusters`)
- **Scientific Authority:** Cantat-Gaudin, T. et al. / CDS VizieR (`J/A+A/640/A1`).
- **Upstream Resource:** CfA VizieR `J/A+A/640/A1/table1` (CDS FTP fallback, `data/raw/cantat_gaudin_clusters.dat`).
- **Citation:** Cantat-Gaudin, T. et al. (2020). A&A 640, A1.
- **Licence:** CDS Open Data.
- **Scope:** `2,017` Galactic open clusters (`341 KB`).
- **Fields Provided:** `cluster_name`, `glon`, `glat`, `dist_pc`, `pmra`, `pmdec`, `radius_50`, `logAge`, `nb_stars`.
- **Target Artefacts:** `public/data/galaxy/shards/*`, `public/data/details/structures/<0..z>.<hash>.json`, `public/data/search/galactic-catalog.<bucket>.<hash>.json`.

#### 14. Harris Milky Way Globular Clusters Catalog (`galactic-harris-globulars`)
- **Scientific Authority:** McMaster University (Harris, W.E.) / CDS VizieR (`VII/195`).
- **Upstream Resource:** CfA VizieR `VII/195/catalog` (CDS FTP fallback, `data/raw/harris_globulars.dat.gz`).
- **Citation:** Harris, W.E. (1996, 2010 edition). AJ 112, 1487.
- **Licence:** Public Scientific Domain.
- **Scope:** `157` Galactic globular clusters (`12 KB`).
- **Fields Provided:** `id`, `name`, `ra`, `dec`, `dist_kpc`, `metallicity`, `core_radius`, `v_mag`.
- **Target Artefacts:** `public/data/galaxy/shards/*`, `public/data/details/structures/<0..z>.<hash>.json`, `public/data/search/galactic-catalog.<bucket>.<hash>.json`.

#### 15. Green's Catalogue of Galactic Supernova Remnants (`galactic-greens-snr`)
- **Scientific Authority:** Cavendish Laboratory, Cambridge (Green, D.A.) / CDS VizieR (`VII/284`).
- **Upstream Resource:** CfA VizieR `VII/284/snrs` (CDS FTP fallback, `data/raw/greens_snr.dat`).
- **Citation:** Green, D.A. (2019). J. Astrophys. Astron. 40, 36.
- **Licence:** Public Scientific Domain.
- **Scope:** `294` verified Galactic supernova remnants (`19 KB`).
- **Fields Provided:** `snr_id`, `glon`, `glat`, `angular_size`, `remnant_type`, `flux_1ghz`.
- **Target Artefacts:** `public/data/galaxy/shards/*`, `public/data/details/structures/<0..z>.<hash>.json`, `public/data/search/galactic-catalog.<bucket>.<hash>.json`.

#### 16. ATNF Pulsar Database (`galactic-atnf-pulsars`)
- **Scientific Authority:** Australia Telescope National Facility (ATNF / CSIRO) / CDS VizieR (`VII/189`).
- **Upstream Resource:** CfA VizieR `VII/189/table1` (CDS FTP fallback, `data/raw/atnf_pulsars.dat`).
- **Citation:** Taylor, J.H., Manchester, R.N., Lyne, A.G. (1993, 1995). ApJS 88, 529.
- **Licence:** CSIRO Open Science Access.
- **Scope:** `706+` pulsars and magnetars (`353 KB`).
- **Fields Provided:** `jname`, `p0`, `p1`, `dm`, `dist_dm`.
- **Target Artefacts:** `public/data/galaxy/shards/*`, `public/data/details/structures/<0..z>.<hash>.json`, `public/data/search/galactic-catalog.<bucket>.<hash>.json`.

#### 17. Strasbourg-ESO Catalogue of Galactic Planetary Nebulae (`galactic-hash-planetary-nebulae`)
- **Scientific Authority:** Strasbourg Astronomical Observatory / ESO / CDS (`V/84`).
- **Upstream Resource:** CfA VizieR `V/84/main` (CDS FTP fallback, `data/raw/planetary_nebulae.dat.gz`).
- **Citation:** Acker, A. et al. (1992). Strasbourg-ESO Catalogue of Galactic Planetary Nebulae.
- **Licence:** CDS Research Access.
- **Scope:** Galactic planetary nebulae (`44 KB`).
- **Fields Provided:** `png`, `common_name`, `ra`, `dec`, `diam`.
- **Target Artefacts:** `public/data/galaxy/shards/*`, `public/data/details/structures/<0..z>.<hash>.json`, `public/data/search/galactic-catalog.<bucket>.<hash>.json`.

#### 18. OpenNGC Master Deep-Sky Catalog (`galactic-messier-caldwell`)
- **Scientific Authority:** Mattia Verga / SEDS / Open NGC Project.
- **Upstream Resource:** `https://raw.githubusercontent.com/mattiaverga/OpenNGC/master/database_files/NGC.csv` (`data/raw/open_ngc.csv`).
- **Citation:** Verga, M. (2026). OpenNGC Database. https://github.com/mattiaverga/OpenNGC.
- **Licence:** CC BY-SA 4.0.
- **Scope:** `13,971` Messier, Caldwell, NGC, and IC deep-sky objects (`3.7 MB`).
- **Fields Provided:** `name`, `type`, `ra`, `dec`, `v_mag`, `common_names`.
- **Target Artefacts:** `public/data/galaxy/shards/*`, `public/data/details/structures/<0..z>.<hash>.json`, `public/data/search/galactic-catalog.<bucket>.<hash>.json`.

#### 19. Edenhofer et al. (2024) 3D Galactic Dust Map — 1.25 kpc (`ism-edenhofer-2024-1kpc`)
- **Scientific Authority:** Max Planck Institute for Astrophysics / Zenodo (`Record 10658339`).
- **Upstream Resource:** `https://zenodo.org/api/records/10658339/files/mean_and_std_healpix.fits/content` (`data/raw/edenhofer_2024_1kpc_healpix.fits`, FITS).
- **Citation:** Edenhofer, G. et al. (2024). A&A 685, A82.
- **Licence:** CC BY 4.0.
- **Scope & Verification:** Parsec-scale 3D dust extinction density out to `1.25 kpc` (`3.25 GB`, `expectedMd5: 10c823a5fcf81b47b6e15530bcdf54dc`, `minBytes: 3,252,715,200`, `timeoutMs: 1,800,000`).
- **Fields Provided:** `healpix_index`, `distance_pc`, `extinction_mean`, `extinction_std`.
- **Target Artefacts:** `public/data/galaxy/macro-disc-density.<hash>.bin`, `public/data/galaxy/local-tomography-density.<hash>.bin`.

#### 20. Edenhofer et al. (2024) 3D Galactic Dust Map — 2 kpc Validation (`ism-edenhofer-2024-2kpc`)
- **Scientific Authority:** Max Planck Institute for Astrophysics / Zenodo (`Record 10658339`).
- **Upstream Resource:** `https://zenodo.org/api/records/10658339/files/validation_with_less_data_but_2kpc_mean_and_std_healpix.fits/content` (`data/raw/edenhofer_2024_2kpc_healpix.fits`, FITS).
- **Citation:** Edenhofer, G. et al. (2024). A&A 685, A82.
- **Licence:** CC BY 4.0.
- **Scope & Verification:** Extended 3D dust extinction density shells out to `2.0 kpc` (`4.12 GB`, `expectedMd5: 0826b2f4cdfccad69bdc5e2d85bb4c54`, `minBytes: 4,120,937,280`, `timeoutMs: 1,800,000`).
- **Fields Provided:** `healpix_index`, `distance_pc`, `extinction_mean`, `extinction_std`.
- **Target Artefacts:** `public/data/galaxy/macro-disc-density.<hash>.bin`, `public/data/galaxy/local-tomography-density.<hash>.bin`.

#### 21. Vergely, Lallement & Cox (2022) 3D Dust Extinction Cube (`ism-vergely-2022-3d-dust`)
- **Scientific Authority:** GEPI Observatoire de Paris / ACRI-ST / Zenodo (`Record 22129167`).
- **Upstream Resource:** `https://zenodo.org/api/records/22129167/files/lallement_hpx7.vot/content` (`data/raw/lallement_2022_hpx7.vot`, VOTable).
- **Citation:** Vergely, J.-L., Lallement, R., Cox, N.L.J. (2022). A&A 664, A174.
- **Licence:** CC BY 4.0.
- **Scope & Verification:** Gaia EDR3 + 2MASS `NSIDE=128` HEALPix extinction cube (`28+ MB`, `expectedMd5: d03a4fbf22d778f3fb4e5437c032bc37`, `minBytes: 28,000,000`).
- **Fields Provided:** `hpx7`, `distance_pc`, `a0_extinction`.
- **Target Artefacts:** `public/data/galaxy/macro-disc-density.<hash>.bin`, `public/data/galaxy/local-tomography-density.<hash>.bin`.

#### 22. O'Neill et al. (2024) Local Bubble 3D Shell & Magnetic Field Model (`ism-oneill-2024-local-bubble`)
- **Scientific Authority:** Center for Astrophysics | Harvard & Smithsonian / Harvard Dataverse.
- **Upstream Resource:** `https://dataverse.harvard.edu/api/access/datafile/8943783` (`data/raw/oneill_2024_local_bubble_shell.fits`, FITS).
- **Citation:** O'Neill, T.J. et al. (2024). ApJ 973, 136.
- **Licence:** CC0 1.0.
- **Scope & Verification:** Full-sky 3D inner and outer cavity wall distances of the Local Bubble (`138 MB`, `expectedMd5: 713c24265b5dc0f679b81399501e7ce4`, `minBytes: 138,421,440`, `timeoutMs: 1,800,000`).
- **Fields Provided:** `glon`, `glat`, `shell_distance_pc`, `thickness_pc`.
- **Target Artefacts:** `public/data/galaxy/*.bin`, `public/data/galaxy/shards/*` (`LOD 0` & `LOD 2` `local-bubble` hull), `public/data/details/structures/<0..z>.<hash>.json`, `public/data/search/{startup,galactic-catalog.<bucket>}.<hash>.json`.

#### 23. Cahlon et al. (2023) Local Chimneys & Molecular Cloud Catalog (`ism-cahlon-2023-table1`)
- **Scientific Authority:** Harvard Dataverse / CfA.
- **Upstream Resource:** `https://dataverse.harvard.edu/api/access/datafile/7339962` (`data/raw/cahlon_2023_table1.fits`, FITS).
- **Citation:** Cahlon, S. et al. (2024). ApJ 961, 88.
- **Licence:** CC0 1.0.
- **Scope & Verification:** Physical properties for local 3D molecular clouds (`17 KB`, `expectedMd5: b8223b4a3cec8fcda600c2cdaf19fc50`, `minBytes: 17,280`).
- **Fields Provided:** `cloud_id`, `distance_pc`, `mass_msun`, `radius_pc`.
- **Target Artefacts:** `public/data/galaxy/*`, `public/data/details/structures/<0..z>.<hash>.json`, `public/data/search/galactic-catalog.<bucket>.<hash>.json`.

#### 24. Cahlon et al. (2023) 3D Galactic Cloud Positions (`ism-cahlon-2023-positions`)
- **Scientific Authority:** Harvard Dataverse / CfA.
- **Upstream Resource:** `https://dataverse.harvard.edu/api/access/datafile/7280031` (`data/raw/cahlon_2023_galactic_positions.fits`, FITS).
- **Citation:** Cahlon, S. et al. (2024). ApJ 961, 88.
- **Licence:** CC0 1.0.
- **Scope & Verification:** Voxel-level 3D Galactic Cartesian envelopes of local molecular clouds (`3.14 MB`, `expectedMd5: 3f5dc216edfba66983b84fb9e925335a`, `minBytes: 3,139,200`).
- **Fields Provided:** `cloud_id`, `x_pc`, `y_pc`, `z_pc`.
- **Target Artefacts:** `public/data/galaxy/*.bin`, `public/data/galaxy/shards/*` (`cloud-cahlon-*` Taubin-smoothed meshes), `public/data/details/structures/<0..z>.<hash>.json`, `public/data/search/galactic-catalog.<bucket>.<hash>.json`.

#### 25. Konietzka et al. (2024) Radcliffe Wave 3D Oscillation Model (`ism-konietzka-2024-radcliffe-model`)
- **Scientific Authority:** Harvard Dataverse / CfA.
- **Upstream Resource:** `https://dataverse.harvard.edu/api/access/datafile/8954305` (`data/raw/konietzka_2024_radcliffe_model.tab`, TSV).
- **Citation:** Konietzka, R. et al. (2024). Nature 628, 62.
- **Licence:** CC0 1.0.
- **Scope & Verification:** Damped sinusoidal 3D spine trajectory of the `2.7 kpc` Radcliffe Wave (`40+ KB`, `expectedMd5: 316fa30839497d7213eba0335b384238`, `minBytes: 40,000`).
- **Fields Provided:** `x_pc`, `y_pc`, `z_pc`, `vz_kms`.
- **Target Artefacts:** `public/data/galaxy/*.bin`, `public/data/galaxy/shards/*` (`radcliffe-wave` spine mesh), `public/data/details/structures/<0..z>.<hash>.json`, `public/data/search/{startup,galactic-catalog.<bucket>}.<hash>.json`.

#### 26. Konietzka et al. (2024) Radcliffe Wave CO Cloud Kinematics (`ism-konietzka-2024-radcliffe-co`)
- **Scientific Authority:** Harvard Dataverse / CfA.
- **Upstream Resource:** `https://dataverse.harvard.edu/api/access/datafile/7211929` (`data/raw/konietzka_2024_radcliffe_co.tab`, TSV).
- **Citation:** Konietzka, R. et al. (2024). Nature 628, 62.
- **Licence:** CC0 1.0.
- **Scope & Verification:** Empirical CO cloud anchors along the Radcliffe Wave (`4.5+ KB`, `expectedMd5: 96461db226537d00295fa36dfc41b70f`, `minBytes: 4,500`).
- **Fields Provided:** `cloud_name`, `x_pc`, `y_pc`, `z_pc`, `v_lsr`.
- **Target Artefacts:** `public/data/galaxy/*`, `public/data/details/structures/<0..z>.<hash>.json`, `public/data/search/galactic-catalog.<bucket>.<hash>.json`.

#### 27. Zucker et al. (2020) Local Molecular Cloud Distances Handbook (`ism-zucker-2020-handbook`)
- **Scientific Authority:** Harvard Dataverse / CDS VizieR (`J/A+A/633/A51`).
- **Upstream Resource:** `https://dataverse.harvard.edu/api/access/datafile/4361456` (CfA VizieR fallback `J/A+A/633/A51/handbook`, `data/raw/zucker_2020_handbook_distances.dat`, TSV).
- **Citation:** Zucker, C. et al. (2020). A&A 633, A51.
- **Licence:** CC0 1.0.
- **Scope & Verification:** Homogeneous Gaia DR2 extinction distances to named star-forming complexes within `2.5 kpc` (`50+ KB`, `expectedMd5: ef08c5035db746e8b2589773651b8eff`, `minBytes: 50,000`).
- **Fields Provided:** `cloud`, `glon`, `glat`, `dist_pc`, `dist_err`.
- **Target Artefacts:** `public/data/galaxy/*`, `public/data/details/structures/<0..z>.<hash>.json`, `public/data/search/galactic-catalog.<bucket>.<hash>.json`.

#### 28. Redfield & Linsky (2008) Complex of Local Interstellar Clouds (`ism-redfield-2008-clic`)
- **Scientific Authority:** arXiv / Wesleyan University (`0709.4480`).
- **Upstream Resource:** `https://export.arxiv.org/src/0709.4480` (`data/raw/redfield_linsky_2008_arxiv.tar.gz`, tar.gz).
- **Citation:** Redfield, S. & Linsky, J.L. (2008). ApJ 673, 283.
- **Licence:** arXiv Non-Exclusive Distribution.
- **Scope & Verification:** 15 warm partially ionised interstellar clouds within `15 pc` (`600+ KB`, `minBytes: 600,000`).
- **Fields Provided:** `cloud_name`, `velocity_vector`, `glon`, `glat`, `temperature_k`.
- **Target Artefacts:** `public/data/galaxy/*.bin`, `public/data/galaxy/shards/*` (`LOD 2` `clic-*` hulls), `public/data/details/structures/<0..z>.<hash>.json`, `public/data/search/galactic-catalog.<bucket>.<hash>.json`.

#### 29. ESA Gaia DR3 3D Galactic Star Density Grid (`galaxy-gaia-dr3-star-grid`)
- **Scientific Authority:** European Space Agency (ESA) / Gaia Archive TAP.
- **Upstream Resource:** `https://gea.esac.esa.int/tap-server/tap/sync` ADQL `NSIDE=32` (`hpx5`) query (ARI Heidelberg TAP fallback, `data/raw/gaia_dr3_3d_star_grid.csv`, CSV).
- **Citation:** Gaia Collaboration, Vallenari, A. et al. (2023). A&A 674, A1.
- **Licence:** ESA Gaia Open Access.
- **Scope & Verification:** Aggregated 3D Milky Way stellar density cells within `5 kpc` with $\ge 5\sigma$ parallaxes (`100+ KB`, `minBytes: 100,000`, `timeoutMs: 300,000`).
- **Fields Provided:** `hpx5`, `dist_bin`, `glon`, `glat`, `star_count`.
- **Target Artefacts:** `public/data/galaxy/macro-disc-density.<hash>.bin`, `public/data/galaxy/local-tomography-density.<hash>.bin`.

#### 30. Reid et al. (2019) VLBI Trigonometric Maser Parallaxes (`galaxy-reid-2019-masers`)
- **Scientific Authority:** CfA VizieR (`J/ApJ/885/131`) / BeSSeL Survey.
- **Upstream Resource:** CfA VizieR `J/ApJ/885/131/table1` (`data/raw/reid_2019_masers.tsv`, TSV).
- **Citation:** Reid, M.J. et al. (2019). ApJ 885, 131.
- **Licence:** CDS Open Data.
- **Scope & Verification:** `~200` high-mass star-forming regions with VLBI trigonometric parallaxes (`27 KB`, `minBytes: 15,000`).
- **Fields Provided:** `name`, `raj2000`, `dej2000`, `plx`, `arm`.
- **Target Artefacts:** `public/data/galaxy/*`, `public/data/details/structures/<0..z>.<hash>.json`, `public/data/search/galactic-catalog.<bucket>.<hash>.json`.

#### 31. Miville-Deschênes et al. (2017) Galactic Molecular Clouds (`galaxy-miville-2017-co`)
- **Scientific Authority:** CfA VizieR (`J/ApJ/834/57`) / Institut d'Astrophysique Spatiale.
- **Upstream Resource:** CfA VizieR `J/ApJ/834/57/table1` (`data/raw/miville_deschenes_2017_co.tsv`, TSV).
- **Citation:** Miville-Deschênes, M.-A. et al. (2017). ApJ 834, 57.
- **Licence:** CDS Open Data.
- **Scope & Verification:** `8,107` Milky Way giant molecular clouds from Dame et al. $^{12}\text{CO}$ (`1.8 MB`, `minBytes: 500,000`).
- **Fields Provided:** `cloud_id`, `glon`, `glat`, `rgal_kpc`, `dist_kpc`, `mass_msun`.
- **Target Artefacts:** `public/data/galaxy/*`, `public/data/details/structures/<0..z>.<hash>.json`, `public/data/search/galactic-catalog.<bucket>.<hash>.json`.

#### 32. Anderson et al. (2014) WISE Catalog of Galactic H II Regions (`galaxy-anderson-2014-hii`)
- **Scientific Authority:** CfA VizieR (`J/ApJS/212/1`) / West Virginia University.
- **Upstream Resource:** CfA VizieR `J/ApJS/212/1/wisecat` (`data/raw/anderson_2014_wise_hii.tsv`, TSV).
- **Citation:** Anderson, L.D. et al. (2014). ApJS 212, 1.
- **Licence:** CDS Open Data.
- **Scope & Verification:** `~8,400` Galactic H II regions (`1.0 MB`, `minBytes: 500,000`).
- **Fields Provided:** `wise_name`, `glon`, `glat`, `radius_arcsec`, `dist_kpc`.
- **Target Artefacts:** `public/data/galaxy/*`, `public/data/details/structures/<0..z>.<hash>.json`, `public/data/search/galactic-catalog.<bucket>.<hash>.json`.

#### 33. Chen et al. (2020) Gaia DR2 Large Molecular Cloud Distance Catalog (`galaxy-chen-2020-clouds`)
- **Scientific Authority:** CfA VizieR (`J/MNRAS/493/351`) / Yunnan University.
- **Upstream Resource:** CfA VizieR `J/MNRAS/493/351/table1` (`data/raw/chen_2020_molecular_clouds.tsv`, TSV).
- **Citation:** Chen, B.-Q. et al. (2020). MNRAS 493, 351.
- **Licence:** CDS Open Data.
- **Scope & Verification:** `567` molecular clouds within `4 kpc` (`59 KB`, `minBytes: 40,000`).
- **Fields Provided:** `id`, `glon`, `glat`, `d0_pc`, `radius_pc`, `mass_msun`.
- **Target Artefacts:** `public/data/galaxy/*`, `public/data/details/structures/<0..z>.<hash>.json`, `public/data/search/galactic-catalog.<bucket>.<hash>.json`.

---

### Layer 4: Solar System Natural Bodies & Orbits

#### 34. NASA JPL Horizons Ephemeris & Solar System Catalog (`solar-system-horizons-primary`)
- **Scientific Authority:** NASA Jet Propulsion Laboratory (JPL) Solar System Dynamics (SSD) / IAU MPC.
- **Upstream Resource:** Declarative seed `data/seed/solar-system-bodies.json` (`7.5 KB`).
- **Citation:** Giorgini, J.D. et al. (1996). NASA JPL Horizons On-Line Ephemeris System.
- **Licence:** NASA Open Data / Public Domain.
- **Scope:** Sun, 8 major planets, dwarf planets, and $>30$ major natural satellites.
- **Fields Provided:** `id`, `name`, `classification`, `parentBodyId`, `meanRadiusKm`, `massKg`, `gm`, `albedo`, `rotationalPeriodHours`, `orbit`, `tags`.
- **Target Artefacts:** `public/data/details/sol-primary.<hash>.json`, `public/data/search/{startup,core,planets,minor-bodies}.<hash>.json`.

#### 35. IAU Minor Planet Center Distant Objects (`solar-system-jpl-sbdb-asteroids`)
- **Scientific Authority:** International Astronomical Union (IAU) Minor Planet Center (MPC) / JPL SBDB.
- **Upstream Resource:** `https://www.minorplanetcenter.net/iau/MPCORB/Distant.txt` (`data/raw/mpc_distant.txt`).
- **Citation:** Minor Planet Center (2026). Distant.txt Database.
- **Licence:** IAU Open Access.
- **Scope:** `8,270` Centaurs, Jupiter Trojans, Kuiper Belt Objects, and Scattered Disc Objects (`1.7 MB`).
- **Fields Provided:** `desig`, `name`, `h`, `epoch`, `m`, `peri`, `node`, `inc`, `e`, `a`.
- **Target Artefacts:** `public/data/details/sol-minor/<0..z>.<hash>.json`, `public/data/search/{core,minor-bodies}.<hash>.json`.

#### 36. IAU Minor Planet Center Potentially Hazardous Asteroids (`solar-system-iau-mpc-mpcorb`)
- **Scientific Authority:** International Astronomical Union (IAU) Minor Planet Center (MPC).
- **Upstream Resource:** `https://www.minorplanetcenter.net/iau/MPCORB/PHA.txt` (`data/raw/mpc_pha.txt`).
- **Citation:** Minor Planet Center (2026). PHA.txt Database.
- **Licence:** IAU Open Access.
- **Scope:** `2,544` Potentially Hazardous Asteroids with Earth MOID $\le 0.05\text{ AU}$ (`505 KB`).
- **Fields Provided:** `desig`, `name`, `h`, `g`, `epoch`, `m`, `peri`, `node`, `inc`, `e`, `a`.
- **Target Artefacts:** `public/data/details/sol-minor/<0..z>.<hash>.json`, `public/data/search/{core,minor-bodies}.<hash>.json`.

#### 37. IAU Minor Planet Center Cometary Orbital Elements (`solar-system-iau-wgsbn-names`)
- **Scientific Authority:** International Astronomical Union (IAU) Minor Planet Center (MPC) / WGSBN.
- **Upstream Resource:** `https://www.minorplanetcenter.net/iau/MPCORB/AllCometEls.txt` (`data/raw/mpc_comets.txt`).
- **Citation:** Minor Planet Center (2026). AllCometEls.txt Database.
- **Licence:** IAU Open Access.
- **Scope:** `4,653` periodic, parabolic, and hyperbolic comets (`769 KB`).
- **Fields Provided:** `desig`, `epoch_year`, `perihelion_dist`, `eccentricity`, `peri`, `node`, `inc`.
- **Target Artefacts:** `public/data/details/sol-minor/<0..z>.<hash>.json`, `public/data/search/{core,minor-bodies}.<hash>.json`.

#### 38. NASA JPL Sentry & Close Approach Data (`solar-system-jpl-sentry-cad`)
- **Scientific Authority:** NASA JPL Center for Near Earth Object Studies (CNEOS).
- **Upstream Resource:** `https://ssd-api.jpl.nasa.gov/cad.api?dist-max=0.05&date-min=2026-01-01` (`data/raw/jpl_cad_neo.json`).
- **Citation:** Farnocchia, D. et al. (2015). Icarus 258, 18.
- **Licence:** NASA Open Data / Public Domain.
- **Scope:** Near-Earth Asteroid and PHA planetary encounter trajectories (`223 KB`).
- **Fields Provided:** `des`, `cd`, `dist`, `dist_min`, `v_rel`, `h`.
- **Target Artefacts:** `public/data/details/sol-minor/<0..z>.<hash>.json`.

---

### Layer 5: Manmade Objects & Orbital Paths (Explicitly Deferred)

Manmade spacecraft, orbital debris, planetary landers, and historical probes (Space-Track/CelesTrak, JPL Horizons Spacecraft Roster, Surface Relics, and ESA DISCOS) are **explicitly deferred** to a future development phase. No runtime data assets are generated for Layer 5 in the current release.
