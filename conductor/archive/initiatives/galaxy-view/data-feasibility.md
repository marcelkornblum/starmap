# Galaxy View Data Feasibility & Empirical Pipeline Architecture

Kiloparsec-scale (`0.55–95 kpc`) 3D Milky Way cartography in `/galaxy` and parsec-scale ISM hull rendering in `/neighbourhood` fuse open-access empirical surveys across two physical regimes in the offline Node.js pipeline (`GV-005`, `GV-012`, `GV-013`):

1. **Empirical Inner Regime (`<= 5 kpc` from Sol):** Gaia DR3 star-density bins, Bayesian 3D dust maps (`Edenhofer 2024`, `Vergely 2022`), triangulated superbubble shells (`O'Neill 2024` Local Bubble), inverted-extinction cavities, 3D molecular cloud envelopes (`Cahlon 2023`, `Zucker 2020`, `Konietzka 2024`, `Redfield & Linsky 2008`), and full-disc (`0–25 kpc`) radio/CO/MIR tracers (`Reid 2019` masers, `Miville-Deschênes 2017` CO clouds, `Anderson 2014` WISE H II regions, `Chen 2020` clouds) with zero inner suppression.
2. **Model-Completed Far-Disc Regime (`> 5 kpc` smooth blend over `3.5–5.5 kpc`):** Explicit astrophysical priors combining the `Wegg et al. (2015)` triaxial boxy/peanut Galactic Bar (`27°` angle), `Robin et al. (2022)` Besançon thin/thick exponential discs and outer warp/flare, and `Reid et al. (2019)` Table 2 log-periodic spiral-arm loci tagged `A = 85` (`'projected'`).

Starmap already ingests Layer 3 deep-sky catalogues in [`scripts/sources.config.ts`](../../../../scripts/sources.config.ts) (`Cantat-Gaudin 2020`, `Harris 2010`, `Green 2019`, `ATNF VII/189`, `Strasbourg-ESO V/84`, `OpenNGC`) alongside [`data/seed/galactic-structures.json`](../../../../data/seed/galactic-structures.json); those catalogues migrate to CfA VizieR primary endpoints with CDS fallback.

---

## 1. Two-Regime Observational Mapping

Streaming billion-row Gaia tables to the browser exceeds client transfer and memory limits, while optical surveys suffer heavy extinction behind Galactic dust lanes beyond `~5 kpc`. Starmap maps observational regimes directly onto the `GALX` v2 `A` confidence channel (`255` = `confirmed`, `170` = `candidate`, `85` = `projected`, `0` = `empty`):

| Radial Shell (from Sol) | Dominant Physical Constraint | Primary Empirical / Model Inputs | `A` Channel & Tier |
| :--- | :--- | :--- | :--- |
| **`0.00 – 1.25 kpc`** (Local Cavity, CLIC & Gould Belt) | Minimal parallax error (`< 5%`); individual shells and clouds resolved in 3D | `Edenhofer 2024` (`1.25 kpc`), `O'Neill 2024` Local Bubble mesh, `Cahlon 2023`, `Konietzka 2024`, `Zucker 2020`, `Redfield 2008`, `Gaia DR3` star grid | `255` (**`confirmed`**) |
| **`1.25 – 5.00 kpc`** (Local, Sagittarius & Perseus segments) | Growing sightline dust extinction and radial parallax uncertainty | `Edenhofer 2024` (`2.0 kpc`), `Vergely 2022` (`6×6×0.8 kpc` + `lallement_hpx7.vot`), `Reid 2019` VLBI masers, `Chen 2020`, `Cantat-Gaudin 2020`, `Gaia DR3` | `255` (**`confirmed`**) / `170` (**`candidate`**) |
| **`5.00 – 25.00 kpc`** (Galactic Bar, Far Arms & Outer Warp) | Heavy optical midplane extinction; radio/MIR tracers span whole disc while diffuse stellar field requires priors | `Miville-Deschênes 2017` CO clouds, `Anderson 2014` WISE H II (`VLSR` kinematic distances when `Dist` is blank), `Reid 2019` masers/loci, `Wegg 2015` bar, `Robin 2022` Besançon discs | `170` (**`candidate`** for radio/MIR splats) / `85` (**`projected`** for far-disc model completion) |

---

## 2. Verified Upstream Astronomical Inventory

All 13 galaxy/ISM datasets are registered in [`scripts/sources.config.ts`](../../../../scripts/sources.config.ts) and verified live against upstream endpoints:

| ID | Dataset / Survey | Endpoint / Query | Format & Size | MD5 / Validation | Role |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `ism-edenhofer-2024-1kpc` | Edenhofer et al. (2024) 3D Dust (`1.25 kpc`) | `https://zenodo.org/api/records/10658339/files/mean_and_std_healpix.fits/content` | FITS (`3.25 GB`) | `md5:10c823a5fcf81b47b6e15530bcdf54dc` | Sub-2 pc local dust & inverted-extinction cavities (`<= 1.25 kpc`) |
| `ism-edenhofer-2024-2kpc` | Edenhofer et al. (2024) 3D Dust (`2.0 kpc`) | `https://zenodo.org/api/records/10658339/files/validation_with_less_data_but_2kpc_mean_and_std_healpix.fits/content` | FITS (`4.12 GB`) | `md5:0826b2f4cdfccad69bdc5e2d85bb4c54` | Extended `1.25–2.0 kpc` 3D dust & cavity field |
| `ism-vergely-2022-3d-dust` | Vergely, Lallement & Cox (2022) 3D Extinction | `https://vizier.cfa.harvard.edu/viz-bin/asu-binfits?-source=J/A%2BA/664/A174/cube_ext` & `https://zenodo.org/api/records/22129167/files/lallement_hpx7.vot/content` | FITS + VOTable (`28.3 MB`) | `md5:d03a4fbf22d778f3fb4e5437c032bc37` (`lallement_hpx7.vot`) | `6×6×0.8 kpc` (`±3 kpc` XY, `±0.4 kpc` Z) empirical dust & cavity extraction |
| `ism-oneill-2024-local-bubble` | O'Neill et al. (2024) Local Bubble Shell | `https://dataverse.harvard.edu/api/access/datafile/8943783` (`ONeill2024_LocalBubble_ShellProperties_A0.5.fits`) | FITS (`138.4 MB`) | `md5:713c24265b5dc0f679b81399501e7ce4` | Triangulated Local Bubble shell (`>= 1,000` Taubin-smoothed triangles) |
| `ism-cahlon-2023-3d-clouds` | Cahlon et al. (2023) 3D Molecular Clouds | `https://dataverse.harvard.edu/api/access/datafile/7339962` (`Table1_Cahlon_2023.fits`) & `https://dataverse.harvard.edu/api/access/datafile/7280031` (`Galactic_Positions_For_All_Filtered_Clouds_Table1_Cahlon2023.fits`) | FITS (`17 KB` + `3.14 MB`) | `md5:b8223b4a3cec8fcda600c2cdaf19fc50` & `md5:3f5dc216edfba66983b84fb9e925335a` | 3D molecular cloud envelopes (`>= 40` Taubin-smoothed cloud meshes) |
| `ism-konietzka-2024-radcliffe` | Konietzka et al. (2024) Radcliffe Wave | `https://dataverse.harvard.edu/api/access/datafile/8954305` (`47 KB`) & `https://dataverse.harvard.edu/api/access/datafile/7211929` (`5 KB`) | TSV (`47 KB` + `5 KB`) | `md5:a94482e6b07d90632546b3d7690dc9f5` & `md5:84254142b647e9bbef3af814184a1212` | 3D Radcliffe Wave spine & CO kinematics |
| `ism-zucker-2020-handbook` | Zucker et al. (2020) Local Cloud Handbook | `https://dataverse.harvard.edu/api/access/datafile/4361456` (`56 KB`) + CfA VizieR `J/A%2BA/633/A51/handbook` (`-out.all=1`) | Fixed-width / TSV | `md5:ef08c5035db746e8b2589773651b8eff` (`4361456`) | Nearby star-forming cloud complexes (`Orion`, `Taurus`, `Perseus`, `Cepheus`) |
| `ism-redfield-2008-clic` | Redfield & Linsky (2008) Local ISM Clouds | `https://export.arxiv.org/src/0709.4480` (`arXiv-0709.4480v1.tar.gz`) | `tar.gz` (`660 KB`) | Table 16 (`15` CLIC clouds) | Parsec-scale Local Interstellar Cloud kinematics & boundaries |
| `galaxy-gaia-dr3-star-grid` | ESA Gaia DR3 Aggregated 3D Star Grid | `https://gea.esac.esa.int/tap-server/tap/sync` | TAP ADQL | `parallax_over_error >= 5`, `parallax >= 0.2` | Empirical 3D stellar density normalisation within `5 kpc` |
| `galaxy-reid-2019-masers` | Reid et al. (2019) VLBI Masers | `https://vizier.cfa.harvard.edu/viz-bin/asu-tsv?-source=J/ApJ/885/131/table1&-out.all=1&-out.max=unlimited` | CfA VizieR TSV | Non-empty HMSFR rows (`~200` masers) | Dust-immune spiral-arm anchor parallaxes & Table 2 arm loci |
| `galaxy-miville-2017-co` | Miville-Deschênes et al. (2017) ${}^{12}\text{CO}$ Clouds | `https://vizier.cfa.harvard.edu/viz-bin/asu-tsv?-source=J/ApJ/834/57/table1&-out.all=1&-out.max=unlimited` | CfA VizieR TSV | `8,107` molecular clouds | Whole-disc giant molecular cloud splats & analytical ellipsoid hulls |
| `galaxy-anderson-2014-hii` | Anderson et al. (2014) WISE H II Regions | `https://vizier.cfa.harvard.edu/viz-bin/asu-tsv?-source=J/ApJS/212/1/wisecat&-out.all=1&-out.max=unlimited` | CfA VizieR TSV | Non-empty rows; Reid 2019 (`R0=8.15 kpc`, `Theta0=236 km/s`) `VLSR` fallback when `Dist` is blank | Whole-disc ionised star-forming knots & analytical ellipsoid hulls |
| `galaxy-chen-2020-clouds` | Chen et al. (2020) 3D Molecular Clouds | `https://vizier.cfa.harvard.edu/viz-bin/asu-tsv?-source=J/MNRAS/493/351/table1&-out.all=1&-out.max=unlimited` | CfA VizieR TSV | Non-empty 3D cloud catalogue | Midplane cloud complexes across `0.5–4 kpc` |

Existing Layer 3 surveys (`Cantat-Gaudin 2020` `J/A%2BA/640/A1/table1`, `Harris 2010` `VII/195`, `Green 2019` `VII/284`, `ATNF` `VII/189`, `Strasbourg-ESO` `V/84`, and `OpenNGC`) use CfA VizieR primary URLs (`%2B`-encoded `-out.all=1&-out.max=unlimited`) with CDS Strasbourg fallback.

---

## 3. Unconditional Empirical Fetch & Offline Synthesis (`GV-012`, `GV-013`)

Following Starmap's offline-precalculation rule in [`docs/architecture/data-pipeline.md`](../../../../docs/architecture/data-pipeline.md), the browser loads only binary fields, spatial tiles, and JSON shards under `public/data/`:

1. **Streamed Verified Fetch (`scripts/fetch-sources.ts`)**:
   - Every remote download streams to `<destPath>.part`, verifies MD5/SHA-256 digests and non-empty payloads, then renames atomically to `<destPath>`.
   - Datasets exceeding `100 MiB` use `timeoutMs: 1_800_000` (`30 min`) and `User-Agent: StarmapDataPipeline/2.0 (https://github.com/marcel/starmap)`.
   - All production sources are unconditional: missing, empty, checksum-mismatched, or zero-row empirical inputs exit non-zero (`process.exit(1)`). Synthetic test fixtures exist strictly in `npm run data:fixture` (`scripts/build-fixture-data.ts`).
2. **Pure TypeScript Format Readers (`scripts/pipeline/`)**:
   - Multi-HDU FITS reader (`PRIMARY`, `IMAGE`, `BINTABLE`), VOTable/XML reader, gzipped tar extractor, and nested/ring HEALPix coordinate sampler decode every upstream dataset in TypeScript without external runtime binaries.
3. **Dual-LOD `GALX` v2 Volumetric Fields (`src/utils/galaxyFieldCodec.ts`)**:
   - `public/data/galaxy/macro-disc-density.<hash>.bin`: `256×256×24×4` `RGBA8` (`x: [-10, 26.5]`, `y: [-19, 19]`, `z: [-1.5, 1.5]` kpc; `6,291,504` B raw) with a fixed `48`-byte little-endian header (`"GALX"`, version `2`, channels `4`, flags, `dims`, `float32[6]` bounds, `uint32` payload CRC32, `uint32` `sourceDigestBitmask`).
   - `public/data/galaxy/local-tomography-density.<hash>.bin`: `160×160×40×4` `RGBA8` (`x: [-3, 3]`, `y: [-3, 3]`, `z: [-0.75, 0.75]` kpc; `4,096,048` B raw).
   - Outer `Z=0` contour `DataTexture` slices derive directly from Z-interpolated `extractMidplaneSlice()` with zero redundant contour files.
4. **Multi-LOD Spatial Tile Shards (`shards/index.<hash>.json` + `tile_*.<hash>.bin`)**:
   - Offline marching-cubes/dual-contouring extraction + Taubin surface smoothing + edge-collapse decimation produces binary indexed 3D triangle meshes (`O'Neill 2024` `>= 1,000` triangles, `Cahlon 2023` `>= 40` meshes, `Vergely`/`Edenhofer` isosurfaces), paired with 3D-oriented analytical ellipsoid records (`Miville-Deschênes`, `Anderson`, `Chen`, `Zucker`, `Redfield`).
   - Tiles partition into `LOD 0` (`4×4 kpc`, `r >= 150 pc` & landmarks), `LOD 1` (`1×1 kpc`, `25 <= r < 150 pc`), and `LOD 2` (`250×250×250 pc`, `r < 25 pc`).
5. **Deduplicated Catalogue, Universal Dossiers & Tiered Search**:
   - Cross-survey deduplication emits `>= 15,000` unique galactic entities into universal lazy `details/<0..z>.json` dossiers and lazy `search/galactic-catalog.<bucket>.<hash>.json` prefix shards while holding `search/startup.<hash>.json <= 1.5 MiB`.
6. **Coordinate Alignment & Metric Scale**:
   - Every record projects into Heliocentric Galactic J2000 XYZ (`+X` → `Sgr A*` at `8.178 kpc`, `+Y` → $l = 90^\circ$, `+Z` → NGP, Sol at `[0, 0, 0]`) at true `1×` vertical metric (`uZExag = 1.0`).
