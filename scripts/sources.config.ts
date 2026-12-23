import type {
  AstronomicalDataLayer,
  DataSourceDefinition,
  DataSourceRegistry,
} from '../src/types/dataSources';

/**
 * Declarative Single Source of Truth for all authoritative astronomical datasets
 * defined in the Starmap data pipeline architecture.
 */
export const DATA_SOURCES_REGISTRY: DataSourceRegistry = {
  version: '3.0.0',
  updatedAt: '2026-09-30T19:55:00Z',
  sources: [
    // =========================================================================
    // LAYER 1: STARS & STELLAR NEIGHBOURHOOD (<= 100 PC)
    // =========================================================================
    {
      id: 'stellar-hyg-database',
      name: 'HYG Star Database (v3)',
      layer: 'stellar-neighborhood',
      authority: 'Astronexus (Hipparcos, Yale Bright Star, Gliese catalogs)',
      description:
        'Cross-identification bridge catalog providing Bayer/Flamsteed designations, Henry Draper (HD) numbers, Gliese (Gl) numbers, and Morgan-Keenan spectral classifications.',
      citation: 'Nash, D. (2019). The HYG Database. https://github.com/astronexus/HYG-Database',
      license: 'CC BY-SA 2.5 / Public Domain',
      format: 'csv',
      remoteUrl: 'https://codeberg.org/astronexus/hyg/media/branch/main/data/athyg_v3/hyglike_from_athyg_v32.csv.gz',
      localCachePath: 'data/hygdata_v3.csv',
      status: 'integrated',
      enabled: true,
      sizeEstimate: '31.9 MB',
      updateFrequency: 'Periodic revisions',
      contributions: [
        {
          domain: 'nomenclature',
          fields: ['proper', 'bayer', 'flam', 'con', 'hip', 'hd', 'hr', 'gl'],
          description: 'Cross-catalog identifiers, historical proper names, and IAU constellation abbreviations.',
        },
        {
          domain: 'photometry-spectroscopy',
          fields: ['mag', 'absmag', 'spect', 'ci', 'lum'],
          description: 'Johnson BV visual magnitudes, B-V color index, spectral classification, and solar luminosity.',
        },
      ],
      targetArtifacts: [
        'public/data/catalogs/reference-bright-stars.json',
        'public/data/systems/sector_*.json',
      ],
    },
    {
      id: 'stellar-gaia-dr3-gcns',
      name: 'Gaia Catalogue of Nearby Stars (GCNS / Gaia DR3)',
      layer: 'stellar-neighborhood',
      authority: 'European Space Agency (ESA) / Gaia DPAC / CDS VizieR (J/A+A/649/A6)',
      description:
        'The foundational 100-parsec stellar volume census containing 331,312 stars with microarcsecond 5-parameter astrometry, G/BP/RP photometry, and radial velocities.',
      citation: 'Gaia Collaboration, Smart, R.L., et al. (2021). A&A 649, A6.',
      license: 'ESA Gaia Open Access',
      format: 'tsv',
      remoteUrl: 'https://cdsarc.cds.unistra.fr/ftp/J/A+A/649/A6/table1c.dat.gz',
      localCachePath: 'data/raw/gaia_dr3_gcns.dat.gz',
      status: 'integrated',
      enabled: true,
      sizeEstimate: '72 MB',
      updateFrequency: 'Multi-year major data releases',
      contributions: [
        {
          domain: 'high-precision-astrometry',
          fields: ['source_id', 'ra', 'dec', 'parallax', 'pmra', 'pmdec'],
          description: 'Sub-milliarcsecond parallax distances and proper motions within 100 pc.',
        },
        {
          domain: 'spectroscopic-kinematics',
          fields: ['radial_velocity', 'radial_velocity_error'],
          description: 'Gaia RVS Doppler radial velocities in km/s.',
        },
      ],
      targetArtifacts: [
        'data/stars.json',
        'public/data/catalogs/solar-neighborhood-10pc.json',
        'public/data/catalogs/reference-bright-stars.json',
        'public/data/partitions/sector_*.bin',
      ],
    },
    {
      id: 'stellar-recons-10pc',
      name: 'RECONS 10-Parsec Census',
      layer: 'stellar-neighborhood',
      authority: 'Research Consortium On Nearby Stars (RECONS)',
      description:
        'Definitive ground-truth census of all verified star systems within 10 parsecs, specifically resolving faint red dwarfs, white dwarfs, and brown dwarfs.',
      citation: 'Henry, T.J. et al. (2018). AJ 155, 265.',
      license: 'Public Scientific Domain',
      format: 'tsv',
      remoteUrl: 'https://cdsarc.cds.unistra.fr/ftp/J/AJ/155/265/table1.dat',
      localCachePath: 'data/raw/recons_10pc.dat',
      status: 'integrated',
      enabled: true,
      sizeEstimate: '13 KB',
      updateFrequency: 'Annual bulletins',
      contributions: [
        {
          domain: 'low-mass-completeness',
          fields: ['recons_id', 'system_type', 'multiplicity', 'mass_estimate'],
          description: 'Ground-truth validation for ultra-cool dwarfs and companion architectures within 10 pc.',
        },
      ],
      targetArtifacts: ['public/data/catalogs/solar-neighborhood-10pc.json'],
    },
    {
      id: 'stellar-iau-wgsn',
      name: 'IAU Catalog of Star Names',
      layer: 'stellar-neighborhood',
      authority: 'International Astronomical Union (IAU) Working Group on Star Names',
      description:
        'Official international gazetteer of standard proper and cultural star names formally recognized by the IAU.',
      citation: 'Mamajek, E. et al. (2016-2026). IAU Working Group on Star Names (WGSN) Bulletins.',
      license: 'IAU Open Access',
      format: 'csv',
      remoteUrl: 'https://raw.githubusercontent.com/cyschneck/iau-star-names/main/iau_proper_stars.csv',
      localCachePath: 'data/raw/iau_proper_stars.csv',
      status: 'integrated',
      enabled: true,
      sizeEstimate: '228 KB',
      updateFrequency: 'Periodic bulletins',
      contributions: [
        {
          domain: 'official-nomenclature',
          fields: ['proper_name', 'hip_id', 'designation', 'etymology', 'constellation'],
          description: 'Standardized proper common names replacing raw numeric identifiers.',
        },
      ],
      targetArtifacts: ['public/data/catalogs/reference-bright-stars.json'],
    },
    {
      id: 'stellar-simbad-identifiers',
      name: 'SIMBAD Cross-Identifications',
      layer: 'stellar-neighborhood',
      authority: 'Centre de Données astronomiques de Strasbourg (CDS)',
      description:
        'Astronomical identity registry linking Hipparcos, HD, Gliese, 2MASS, and Bayer/Flamsteed designations.',
      citation: 'Wenger, M. et al. (2000). A&AS 143, 9.',
      license: 'CDS Open Service Terms',
      format: 'declarative-seed',
      localCachePath: 'data/seed/system-aliases.json',
      status: 'integrated',
      enabled: true,
      sizeEstimate: '~15 MB',
      updateFrequency: 'Continuous literature sync',
      contributions: [
        {
          domain: 'cross-matching',
          fields: ['canonical_id', 'aliases', 'bibcode_count'],
          description: 'Deterministic aliasing across 40+ catalog designation schemes.',
        },
      ],
      targetArtifacts: ['public/data/systems/sector_*.json'],
    },
    {
      id: 'stellar-aavso-vsx',
      name: 'General Catalogue of Variable Stars (GCVS) / AAVSO',
      layer: 'stellar-neighborhood',
      authority: 'Sternberg Astronomical Institute / AAVSO',
      description:
        'Global repository of variable star periods, classifications (Cepheids, eclipsing binaries, flare stars), and min/max magnitudes.',
      citation: 'Samus, N.N. et al. (2017). Astronomy Reports 61, 80.',
      license: 'Open Scientific Access',
      format: 'tsv',
      remoteUrl: 'https://cdsarc.cds.unistra.fr/ftp/B/gcvs/gcvs_cat.dat.gz',
      localCachePath: 'data/raw/gcvs_variables.dat.gz',
      status: 'integrated',
      enabled: true,
      sizeEstimate: '2.5 MB',
      updateFrequency: 'Periodic updates',
      contributions: [
        {
          domain: 'variability-tracking',
          fields: ['var_type', 'period_days', 'epoch', 'mag_max', 'mag_min'],
          description: 'Luminosity oscillation periods and stellar variability classifications.',
        },
      ],
      targetArtifacts: ['public/data/overlays/variable-stars.json'],
    },

    // =========================================================================
    // LAYER 2: EXTRASOLAR PLANETS (EXOPLANETS) & HABITABILITY
    // =========================================================================
    {
      id: 'exoplanet-oec',
      name: 'Open Exoplanet Catalogue',
      layer: 'exoplanetary-systems',
      authority: 'Open Exoplanet Catalogue Community / GitHub',
      description:
        'Comprehensive database tracking over 5,400 confirmed exoplanets, Keplerian orbital elements, physical dimensions, and multi-component stellar hierarchies.',
      citation: 'Open Exoplanet Catalogue. (2026). https://github.com/OpenExoplanetCatalogue/oec_tables',
      license: 'MIT License',
      format: 'csv',
      remoteUrl:
        'https://raw.githubusercontent.com/OpenExoplanetCatalogue/oec_tables/master/comma_separated/open_exoplanet_catalogue.txt',
      localCachePath: 'data/raw/open_exoplanet_catalogue.csv',
      status: 'integrated',
      enabled: true,
      sizeEstimate: '0.77 MB',
      updateFrequency: 'Continuous commits',
      contributions: [
        {
          domain: 'orbital-elements',
          fields: ['semimajoraxis', 'eccentricity', 'period', 'inclination', 'ascendingnode', 'periastron'],
          description: 'Keplerian orbital parameters for planetary companions.',
        },
      ],
      targetArtifacts: [
        'public/data/overlays/exoplanetary-systems.json',
        'public/data/systems/sector_*.json',
      ],
    },
    {
      id: 'exoplanet-nasa-archive',
      name: 'NASA Exoplanet Archive (PSCompPars)',
      layer: 'exoplanetary-systems',
      authority: 'NASA / Caltech Infrared Processing and Analysis Center (IPAC)',
      description:
        'Official NASA clearinghouse of confirmed exoplanets with composite planetary parameters and transit/RV solution sets.',
      citation: 'Akeson, R.L. et al. (2013). PASP 125, 989.',
      license: 'NASA Open Data / Public Domain',
      format: 'csv',
      remoteUrl:
        'https://exoplanetarchive.ipac.caltech.edu/TAP/sync?query=select+pl_name,hostname,sy_snum,sy_pnum,discoverymethod,disc_year,pl_orbper,pl_orbsmax,pl_bmasse,pl_rade,pl_eqt,pl_insol,sy_dist,ra,dec,st_spectype,st_teff,st_rad,st_mass,st_lum,sy_vmag+from+pscomppars&format=csv',
      localCachePath: 'data/raw/nasa_exoplanet_archive.csv',
      status: 'integrated',
      enabled: true,
      sizeEstimate: '192 KB',
      updateFrequency: 'Weekly curation',
      contributions: [
        {
          domain: 'vetted-parameters',
          fields: ['pl_name', 'pl_orbper', 'pl_orbsmax', 'pl_bmasse', 'pl_rade', 'pl_eqt', 'pl_insol'],
          description: 'Standardized planetary masses and radii normalized to Earth-units, plus stellar insolation.',
        },
      ],
      targetArtifacts: [
        'public/data/overlays/exoplanetary-systems.json',
        'public/data/systems/sector_*.json',
      ],
    },
    {
      id: 'exoplanet-eu-encyclopaedia',
      name: 'Extrasolar Planets Encyclopaedia (Exoplanet.eu)',
      layer: 'exoplanetary-systems',
      authority: 'Observatoire de Paris / exoplanet.eu',
      description:
        'Independent European exoplanet database tracking direct-imaging, astrometry, and microlensing discoveries.',
      citation: 'Schneider, J. et al. (2011). A&A 532, A79.',
      license: 'Open Scientific Access',
      format: 'csv',
      remoteUrl: 'https://exoplanet.eu/catalog/csv/',
      localCachePath: 'data/raw/exoplanet_eu.csv',
      status: 'integrated',
      enabled: true,
      sizeEstimate: '3.5 MB',
      updateFrequency: 'Bi-weekly updates',
      contributions: [
        {
          domain: 'alternative-detections',
          fields: ['detection_type', 'star_age', 'star_teff', 'orbital_drift'],
          description: 'European survey confirmations and direct imaging photometry.',
        },
      ],
      targetArtifacts: ['public/data/systems/sector_*.json'],
    },
    {
      id: 'exoplanet-phl-habitable',
      name: 'Habitable Worlds Catalog (PHL)',
      layer: 'exoplanetary-systems',
      authority: 'Planetary Habitability Laboratory (PHL) / University of Puerto Rico at Arecibo',
      description:
        'Specialized catalogue calculating Earth Similarity Index (ESI), Habitable Zone margins, and surface temperature models.',
      citation: 'Méndez, A. et al. (2021). Habitability of Exoplanets. Springer.',
      license: 'PHL Open Access',
      format: 'csv',
      remoteUrl: 'https://www.hpcf.upr.edu/~abel/phl/hec2/database/phl_exoplanet_catalog.csv',
      localCachePath: 'data/raw/phl_habitable_catalog.csv',
      status: 'integrated',
      enabled: true,
      sizeEstimate: '< 500 KB',
      updateFrequency: 'Monthly updates',
      contributions: [
        {
          domain: 'habitability-metrics',
          fields: ['esi', 'hz_zone', 'hz_composition', 'surface_temp_c'],
          description: 'Earth Similarity Index metrics and atmospheric greenhouse equilibrium estimates.',
        },
      ],
      targetArtifacts: ['public/data/overlays/exoplanetary-systems.json'],
    },
    {
      id: 'exoplanet-iau-name-exoworlds',
      name: 'IAU NameExoWorlds Common Names',
      layer: 'exoplanetary-systems',
      authority: 'International Astronomical Union (IAU) NameExoWorlds Campaign',
      description:
        'Officially sanctioned colloquial names for exoplanetary systems voted on by the global scientific and public community.',
      citation: 'IAU Executive Committee Working Group on Public Naming of Planets. (2015-2026).',
      license: 'IAU Open Access',
      format: 'declarative-seed',
      localCachePath: 'data/seed/name-exoworlds.json',
      status: 'integrated',
      enabled: true,
      sizeEstimate: '2.7 KB',
      updateFrequency: 'Campaign iterations',
      contributions: [
        {
          domain: 'colloquial-nomenclature',
          fields: ['official_planet_name', 'official_host_name', 'cultural_origin', 'naming_citation'],
          description: 'Popular names (e.g. 51 Pegasi b named "Dimidium", 55 Cancri e named "Janssen").',
        },
      ],
      targetArtifacts: ['public/data/systems/sector_*.json'],
    },

    // =========================================================================
    // LAYER 3: GALACTIC OBJECTS & DEEP SKY (MILKY WAY / 100 PC)
    // =========================================================================
    {
      id: 'galactic-structures-curated',
      name: 'Local Galactic Structures & Clusters Catalog',
      layer: 'galactic-structures',
      authority: 'Cantat-Gaudin et al. / Harris / ATNF / CDS Strasbourg',
      description:
        'Deep-sky stellar associations, open clusters, supernova remnants, and pulsars situated within or along the perimeter of the 100-parsec local neighborhood.',
      citation: 'Cantat-Gaudin et al. (2020) A&A 640, A1; Harris, W.E. (2010); Manchester et al. (2005) AJ 129.',
      license: 'Public Scientific Domain',
      format: 'declarative-seed',
      localCachePath: 'data/seed/galactic-structures.json',
      status: 'integrated',
      enabled: true,
      sizeEstimate: '< 50 KB',
      updateFrequency: 'Curated revisions',
      contributions: [
        {
          domain: 'cluster-kinematics-morphology',
          fields: ['id', 'name', 'type', 'x', 'y', 'z', 'dist', 'radiusPc', 'ageMyr', 'memberCount', 'designations', 'description'],
          description: '3D spatial coordinates, boundaries, member populations, and ages for prominent local clusters and moving groups.',
        },
      ],
      targetArtifacts: ['public/data/overlays/galactic-structures.json'],
    },
    {
      id: 'galactic-cantat-gaudin-clusters',
      name: 'Gaia DR2/DR3 Open Clusters Catalog',
      layer: 'galactic-structures',
      authority: 'Cantat-Gaudin, T. et al. / CDS VizieR (J/A+A/640/A1)',
      description:
        'Comprehensive 3D cluster parameters for 2,017 Galactic open clusters derived from Gaia astrometric clustering algorithms.',
      citation: 'Cantat-Gaudin, T. et al. (2020). A&A 640, A1.',
      license: 'CDS Open Data',
      format: 'tsv',
      remoteUrl: 'https://vizier.cfa.harvard.edu/viz-bin/asu-tsv?-source=J/A%2BA/640/A1/table1&-out.all=1&-out.max=unlimited',
      fallbackUrl: 'https://cdsarc.cds.unistra.fr/ftp/J/A+A/640/A1/table1.dat',
      localCachePath: 'data/raw/cantat_gaudin_clusters.dat',
      status: 'integrated',
      enabled: true,
      sizeEstimate: '341 KB',
      updateFrequency: 'Static major catalog',
      contributions: [
        {
          domain: 'cluster-astrometry',
          fields: ['cluster_name', 'glon', 'glat', 'dist_pc', 'pmra', 'pmdec', 'radius_50', 'logAge', 'nb_stars'],
          description: '3D spatial positioning, cluster ages, member counts, and proper motions.',
        },
      ],
      targetArtifacts: ['public/data/overlays/galactic-structures.json'],
    },
    {
      id: 'galactic-harris-globulars',
      name: 'Harris Milky Way Globular Clusters Catalog (2010 Edition)',
      layer: 'galactic-structures',
      authority: 'McMaster University (Harris, W.E.) / CDS VizieR (VII/195)',
      description:
        'Complete structural, kinematic, and distance parameter catalog for all 157 known Galactic globular clusters in the Milky Way halo.',
      citation: 'Harris, W.E. (1996, 2010 edition). AJ 112, 1487.',
      license: 'Public Scientific Domain',
      format: 'tsv',
      remoteUrl: 'https://vizier.cfa.harvard.edu/viz-bin/asu-tsv?-source=VII/195/catalog&-out.all=1&-out.max=unlimited',
      fallbackUrl: 'https://cdsarc.cds.unistra.fr/ftp/VII/195/catalog.gz',
      localCachePath: 'data/raw/harris_globulars.dat.gz',
      status: 'integrated',
      enabled: true,
      sizeEstimate: '12 KB',
      updateFrequency: 'Decennial editions',
      contributions: [
        {
          domain: 'globular-astrometry',
          fields: ['id', 'name', 'ra', 'dec', 'dist_kpc', 'metallicity', 'core_radius', 'v_mag'],
          description: 'Galactic halo coordinates, integrated magnitudes, and metallicity.',
        },
      ],
      targetArtifacts: ['public/data/overlays/galactic-structures.json'],
    },
    {
      id: 'galactic-greens-snr',
      name: "Green's Catalogue of Galactic Supernova Remnants",
      layer: 'galactic-structures',
      authority: 'Cavendish Laboratory, Cambridge (Green, D.A.) / CDS VizieR (VII/284)',
      description:
        'Authoritative catalogue of 294 verified Galactic supernova remnants with coordinates, angular sizes, and remnant morphologies.',
      citation: 'Green, D.A. (2019). J. Astrophys. Astron. 40, 36.',
      license: 'Public Scientific Domain',
      format: 'tsv',
      remoteUrl: 'https://vizier.cfa.harvard.edu/viz-bin/asu-tsv?-source=VII/284/snrs&-out.all=1&-out.max=unlimited',
      fallbackUrl: 'https://cdsarc.cds.unistra.fr/ftp/VII/284/snrs.dat',
      localCachePath: 'data/raw/greens_snr.dat',
      status: 'integrated',
      enabled: true,
      sizeEstimate: '19 KB',
      updateFrequency: 'Triennial updates',
      contributions: [
        {
          domain: 'remnant-morphology',
          fields: ['snr_id', 'glon', 'glat', 'angular_size', 'remnant_type', 'flux_1ghz'],
          description: 'Shell, plerion, and composite remnant outlines across the galactic plane.',
        },
      ],
      targetArtifacts: ['public/data/overlays/galactic-structures.json'],
    },
    {
      id: 'galactic-atnf-pulsars',
      name: 'ATNF Pulsar Database',
      layer: 'galactic-structures',
      authority: 'Australia Telescope National Facility (ATNF / CSIRO) / CDS VizieR (VII/189)',
      description:
        'Global catalog of 706 rotational pulsars, millisecond pulsars, and magnetars with dispersion distances and spin periods.',
      citation: 'Taylor, J.H., Manchester, R.N., Lyne, A.G. (1993, 1995). ApJS 88, 529.',
      license: 'CSIRO Open Science Access',
      format: 'tsv',
      remoteUrl: 'https://vizier.cfa.harvard.edu/viz-bin/asu-tsv?-source=VII/189/table1&-out.all=1&-out.max=unlimited',
      fallbackUrl: 'https://cdsarc.cds.unistra.fr/ftp/VII/189/table1.dat',
      localCachePath: 'data/raw/atnf_pulsars.dat',
      status: 'integrated',
      enabled: true,
      sizeEstimate: '353 KB',
      updateFrequency: 'Monthly releases',
      contributions: [
        {
          domain: 'pulsar-kinematics',
          fields: ['jname', 'p0', 'p1', 'dm', 'dist_dm'],
          description: 'Spin periods, dispersion measures, and kinematic distances.',
        },
      ],
      targetArtifacts: ['public/data/overlays/galactic-structures.json'],
    },
    {
      id: 'galactic-hash-planetary-nebulae',
      name: 'Strasbourg-ESO Catalogue of Galactic Planetary Nebulae',
      layer: 'galactic-structures',
      authority: 'Strasbourg Astronomical Observatory / ESO / CDS (V/84)',
      description:
        'The definitive catalogue of Galactic planetary nebulae verified across multi-wavelength surveys.',
      citation: 'Acker, A. et al. (1992). Strasbourg-ESO Catalogue of Galactic Planetary Nebulae.',
      license: 'CDS Research Access',
      format: 'tsv',
      remoteUrl: 'https://vizier.cfa.harvard.edu/viz-bin/asu-tsv?-source=V/84/main&-out.all=1&-out.max=unlimited',
      fallbackUrl: 'https://cdsarc.cds.unistra.fr/ftp/V/84/main.dat.gz',
      localCachePath: 'data/raw/planetary_nebulae.dat.gz',
      status: 'integrated',
      enabled: true,
      sizeEstimate: '44 KB',
      updateFrequency: 'Major catalog editions',
      contributions: [
        {
          domain: 'nebular-morphology',
          fields: ['png', 'common_name', 'ra', 'dec', 'diam'],
          description: 'Planetary nebulae central positions and angular dimensions.',
        },
      ],
      targetArtifacts: ['public/data/overlays/galactic-structures.json'],
    },
    {
      id: 'galactic-messier-caldwell',
      name: 'OpenNGC Master Deep-Sky Catalog (NGC, IC, Messier, Caldwell)',
      layer: 'galactic-structures',
      authority: 'Mattia Verga / SEDS / Open NGC Project',
      description:
        'Complete database of 13,971 deep-sky objects including all Messier, Caldwell, NGC, and IC objects with coordinates, visual magnitudes, and popular names.',
      citation: 'Verga, M. (2026). OpenNGC Database. https://github.com/mattiaverga/OpenNGC',
      license: 'CC BY-SA 4.0',
      format: 'csv',
      remoteUrl: 'https://raw.githubusercontent.com/mattiaverga/OpenNGC/master/database_files/NGC.csv',
      localCachePath: 'data/raw/open_ngc.csv',
      status: 'integrated',
      enabled: true,
      sizeEstimate: '3.7 MB',
      updateFrequency: 'Continuous revisions',
      contributions: [
        {
          domain: 'popular-deep-sky',
          fields: ['name', 'type', 'ra', 'dec', 'v_mag', 'common_names'],
          description: 'Navigational deep-sky landmarks (e.g. "Orion Nebula", "Crab Nebula", "Pleiades").',
        },
      ],
      targetArtifacts: ['public/data/overlays/galactic-structures.json'],
    },
    {
      id: 'ism-edenhofer-2024-1kpc',
      name: 'Edenhofer et al. (2024) 3D Galactic Dust Map (1.25 kpc HEALPix)',
      layer: 'galactic-structures',
      authority: 'Max Planck Institute for Astrophysics / Zenodo (Record 10658339)',
      description:
        'High-resolution 3D parsec-scale dust extinction density field out to 1.25 kpc in Galactic spherical HEALPix coordinates.',
      citation: 'Edenhofer, G. et al. (2024). A&A 685, A82.',
      license: 'CC BY 4.0',
      format: 'fits',
      remoteUrl: 'https://zenodo.org/api/records/10658339/files/mean_and_std_healpix.fits/content',
      localCachePath: 'data/raw/edenhofer_2024_1kpc_healpix.fits',
      status: 'integrated',
      enabled: true,
      sizeEstimate: '3.25 GB',
      expectedMd5: '10c823a5fcf81b47b6e15530bcdf54dc',
      minBytes: 3_252_715_200,
      timeoutMs: 1_800_000,
      updateFrequency: 'Static major release',
      contributions: [
        {
          domain: 'ism-3d-dust',
          fields: ['healpix_index', 'distance_pc', 'extinction_mean', 'extinction_std'],
          description: 'Volumetric 3D dust extinction density across the local 1.25 kpc neighborhood.',
        },
      ],
      targetArtifacts: ['public/data/overlays/galactic-structures.json'],
    },
    {
      id: 'ism-edenhofer-2024-2kpc',
      name: 'Edenhofer et al. (2024) 3D Galactic Dust Map (2 kpc Validation HEALPix)',
      layer: 'galactic-structures',
      authority: 'Max Planck Institute for Astrophysics / Zenodo (Record 10658339)',
      description:
        'Extended 3D dust extinction density cube reaching 2 kpc in Galactic HEALPix spherical shells.',
      citation: 'Edenhofer, G. et al. (2024). A&A 685, A82.',
      license: 'CC BY 4.0',
      format: 'fits',
      remoteUrl:
        'https://zenodo.org/api/records/10658339/files/validation_with_less_data_but_2kpc_mean_and_std_healpix.fits/content',
      localCachePath: 'data/raw/edenhofer_2024_2kpc_healpix.fits',
      status: 'integrated',
      enabled: true,
      sizeEstimate: '4.12 GB',
      expectedMd5: '0826b2f4cdfccad69bdc5e2d85bb4c54',
      minBytes: 4_120_937_280,
      timeoutMs: 1_800_000,
      updateFrequency: 'Static major release',
      contributions: [
        {
          domain: 'ism-3d-dust-extended',
          fields: ['healpix_index', 'distance_pc', 'extinction_mean', 'extinction_std'],
          description: 'Extended 2 kpc volumetric 3D dust extinction shells.',
        },
      ],
      targetArtifacts: ['public/data/overlays/galactic-structures.json'],
    },
    {
      id: 'ism-vergely-2022-3d-dust',
      name: 'Vergely, Lallement & Cox (2022) 3D Dust Extinction Cube (HPX7)',
      layer: 'galactic-structures',
      authority: 'GEPI Observatoire de Paris / ACRI-ST / Zenodo (Record 22129167)',
      description:
        'Galactic 3D dust extinction map derived from Gaia EDR3 and 2MASS photometry on a NSIDE=128 HEALPix grid.',
      citation: 'Vergely, J.-L., Lallement, R., Cox, N.L.J. (2022). A&A 664, A174.',
      license: 'CC BY 4.0',
      format: 'votable',
      remoteUrl: 'https://zenodo.org/api/records/22129167/files/lallement_hpx7.vot/content',
      localCachePath: 'data/raw/lallement_2022_hpx7.vot',
      status: 'integrated',
      enabled: true,
      sizeEstimate: '28+ MB',
      expectedMd5: 'd03a4fbf22d778f3fb4e5437c032bc37',
      minBytes: 28_000_000,
      updateFrequency: 'Static major release',
      contributions: [
        {
          domain: 'ism-3d-dust-wide',
          fields: ['hpx7', 'distance_pc', 'a0_extinction'],
          description: 'Wide-field Galactic dust extinction shells bridging local ISM to spiral arms.',
        },
      ],
      targetArtifacts: ['public/data/overlays/galactic-structures.json'],
    },
    {
      id: 'ism-oneill-2024-local-bubble',
      name: "O'Neill et al. (2024) Local Bubble 3D Shell & Magnetic Field Model",
      layer: 'galactic-structures',
      authority: 'Center for Astrophysics | Harvard & Smithsonian / Harvard Dataverse',
      description:
        '3D geometric shell and magnetic dust polarization model of the Local Bubble cavity surrounding the Solar System.',
      citation: "O'Neill, T.J. et al. (2024). ApJ 973, 136.",
      license: 'CC0 1.0',
      format: 'fits',
      remoteUrl: 'https://dataverse.harvard.edu/api/access/datafile/8943783',
      localCachePath: 'data/raw/oneill_2024_local_bubble_shell.fits',
      status: 'integrated',
      enabled: true,
      sizeEstimate: '138 MB',
      expectedMd5: '713c24265b5dc0f679b81399501e7ce4',
      minBytes: 138_421_440,
      timeoutMs: 1_800_000,
      updateFrequency: 'Static major release',
      contributions: [
        {
          domain: 'local-bubble-shell',
          fields: ['glon', 'glat', 'shell_distance_pc', 'thickness_pc'],
          description: 'Full-sky Local Bubble inner and outer cavity wall distances.',
        },
      ],
      targetArtifacts: ['public/data/overlays/galactic-structures.json'],
    },
    {
      id: 'ism-cahlon-2023-table1',
      name: 'Cahlon et al. (2023) Local Chimneys & Molecular Cloud Catalog (Table 1)',
      layer: 'galactic-structures',
      authority: 'Harvard Dataverse / CfA',
      description:
        'Catalog of 3D dust cloud structures, distances, and physical properties across the local Galactic plane.',
      citation: 'Cahlon, S. et al. (2024). ApJ 961, 88.',
      license: 'CC0 1.0',
      format: 'fits',
      remoteUrl: 'https://dataverse.harvard.edu/api/access/datafile/7339962',
      localCachePath: 'data/raw/cahlon_2023_table1.fits',
      status: 'integrated',
      enabled: true,
      sizeEstimate: '17 KB',
      expectedMd5: 'b8223b4a3cec8fcda600c2cdaf19fc50',
      minBytes: 17_280,
      updateFrequency: 'Static major release',
      contributions: [
        {
          domain: 'molecular-cloud-catalog',
          fields: ['cloud_id', 'distance_pc', 'mass_msun', 'radius_pc'],
          description: 'Physical dimensions and masses for local 3D molecular clouds.',
        },
      ],
      targetArtifacts: ['public/data/overlays/galactic-structures.json'],
    },
    {
      id: 'ism-cahlon-2023-positions',
      name: 'Cahlon et al. (2023) 3D Galactic Cloud Positions',
      layer: 'galactic-structures',
      authority: 'Harvard Dataverse / CfA',
      description:
        'Voxel-level 3D Galactic Cartesian positions for local molecular cloud complexes.',
      citation: 'Cahlon, S. et al. (2024). ApJ 961, 88.',
      license: 'CC0 1.0',
      format: 'fits',
      remoteUrl: 'https://dataverse.harvard.edu/api/access/datafile/7280031',
      localCachePath: 'data/raw/cahlon_2023_galactic_positions.fits',
      status: 'integrated',
      enabled: true,
      sizeEstimate: '3.14 MB',
      expectedMd5: '3f5dc216edfba66983b84fb9e925335a',
      minBytes: 3_139_200,
      updateFrequency: 'Static major release',
      contributions: [
        {
          domain: 'molecular-cloud-3d-geometry',
          fields: ['cloud_id', 'x_pc', 'y_pc', 'z_pc'],
          description: '3D Galactic Cartesian envelopes of local molecular clouds.',
        },
      ],
      targetArtifacts: ['public/data/overlays/galactic-structures.json'],
    },
    {
      id: 'ism-konietzka-2024-radcliffe-model',
      name: 'Konietzka et al. (2024) Radcliffe Wave 3D Oscillation Model',
      layer: 'galactic-structures',
      authority: 'Harvard Dataverse / CfA',
      description:
        'Best-fit damped sinusoidal 3D spatial and vertical velocity model of the 2.7 kpc Radcliffe Wave.',
      citation: 'Konietzka, R. et al. (2024). Nature 628, 62.',
      license: 'CC0 1.0',
      format: 'tsv',
      remoteUrl: 'https://dataverse.harvard.edu/api/access/datafile/8954305',
      localCachePath: 'data/raw/konietzka_2024_radcliffe_model.tab',
      status: 'integrated',
      enabled: true,
      sizeEstimate: '40+ KB',
      expectedMd5: '316fa30839497d7213eba0335b384238',
      minBytes: 40_000,
      updateFrequency: 'Static major release',
      contributions: [
        {
          domain: 'radcliffe-wave-model',
          fields: ['x_pc', 'y_pc', 'z_pc', 'vz_kms'],
          description: '3D oscillatory spine trajectory of the Radcliffe Wave.',
        },
      ],
      targetArtifacts: ['public/data/overlays/galactic-structures.json'],
    },
    {
      id: 'ism-konietzka-2024-radcliffe-co',
      name: 'Konietzka et al. (2024) Radcliffe Wave CO Cloud Kinematics',
      layer: 'galactic-structures',
      authority: 'Harvard Dataverse / CfA',
      description:
        '3D positions and CO radial velocities for star-forming clouds tracing the Radcliffe Wave.',
      citation: 'Konietzka, R. et al. (2024). Nature 628, 62.',
      license: 'CC0 1.0',
      format: 'tsv',
      remoteUrl: 'https://dataverse.harvard.edu/api/access/datafile/7211929',
      localCachePath: 'data/raw/konietzka_2024_radcliffe_co.tab',
      status: 'integrated',
      enabled: true,
      sizeEstimate: '4.5+ KB',
      expectedMd5: '96461db226537d00295fa36dfc41b70f',
      minBytes: 4_500,
      updateFrequency: 'Static major release',
      contributions: [
        {
          domain: 'radcliffe-wave-clouds',
          fields: ['cloud_name', 'x_pc', 'y_pc', 'z_pc', 'v_lsr'],
          description: 'Empirical CO cloud anchors along the Radcliffe Wave.',
        },
      ],
      targetArtifacts: ['public/data/overlays/galactic-structures.json'],
    },
    {
      id: 'ism-zucker-2020-handbook',
      name: 'Zucker et al. (2020) Local Molecular Cloud Distances Handbook',
      layer: 'galactic-structures',
      authority: 'Harvard Dataverse / CDS VizieR (J/A+A/633/A51)',
      description:
        'Uniform Gaia DR2 extinction-based distances to dozens of nearby molecular clouds within 2.5 kpc.',
      citation: 'Zucker, C. et al. (2020). A&A 633, A51.',
      license: 'CC0 1.0',
      format: 'tsv',
      remoteUrl: 'https://dataverse.harvard.edu/api/access/datafile/4361456',
      fallbackUrl:
        'https://vizier.cfa.harvard.edu/viz-bin/asu-tsv?-source=J/A%2BA/633/A51/handbook&-out.all=1&-out.max=unlimited',
      localCachePath: 'data/raw/zucker_2020_handbook_distances.dat',
      status: 'integrated',
      enabled: true,
      sizeEstimate: '50+ KB',
      expectedMd5: 'ef08c5035db746e8b2589773651b8eff',
      minBytes: 50_000,
      updateFrequency: 'Static major release',
      contributions: [
        {
          domain: 'molecular-cloud-distances',
          fields: ['cloud', 'glon', 'glat', 'dist_pc', 'dist_err'],
          description: 'High-precision Gaia distances for named local star-forming regions.',
        },
      ],
      targetArtifacts: ['public/data/overlays/galactic-structures.json'],
    },
    {
      id: 'ism-redfield-2008-clic',
      name: 'Redfield & Linsky (2008) Complex of Local Interstellar Clouds (CLIC)',
      layer: 'galactic-structures',
      authority: 'arXiv / Wesleyan University (0709.4480)',
      description:
        '15 warm partially ionized interstellar cloud vectors within 15 pc including the Local Interstellar Cloud and G Cloud.',
      citation: 'Redfield, S. & Linsky, J.L. (2008). ApJ 673, 283.',
      license: 'arXiv Non-Exclusive Distribution',
      format: 'tar.gz',
      remoteUrl: 'https://export.arxiv.org/src/0709.4480',
      localCachePath: 'data/raw/redfield_linsky_2008_arxiv.tar.gz',
      status: 'integrated',
      enabled: true,
      sizeEstimate: '600+ KB',
      minBytes: 600_000,
      updateFrequency: 'Static major release',
      contributions: [
        {
          domain: 'local-ism-clouds',
          fields: ['cloud_name', 'velocity_vector', 'glon', 'glat', 'temperature_k'],
          description: 'Kinematics and boundary envelopes of the 15 clouds in the Local Fluff.',
        },
      ],
      targetArtifacts: ['public/data/overlays/galactic-structures.json'],
    },
    {
      id: 'galaxy-gaia-dr3-star-grid',
      name: 'ESA Gaia DR3 3D Galactic Star Density Grid (HEALPix NSIDE=32)',
      layer: 'galactic-structures',
      authority: 'European Space Agency (ESA) / Gaia Archive TAP',
      description:
        'Aggregated 3D Galactic stellar density grid sampled from Gaia DR3 stars with >= 5-sigma parallaxes within 5 kpc.',
      citation: 'Gaia Collaboration, Vallenari, A. et al. (2023). A&A 674, A1.',
      license: 'ESA Gaia Open Access',
      format: 'csv',
      remoteUrl:
        'https://gea.esac.esa.int/tap-server/tap/sync?REQUEST=doQuery&LANG=ADQL&FORMAT=csv&QUERY=SELECT+hpx5,dist_bin,AVG(l)+AS+glon,AVG(b)+AS+glat,COUNT(*)+AS+star_count+FROM+(SELECT+gaia_healpix_index(5,source_id)+AS+hpx5,l,b,CAST(FLOOR(1.0/parallax*10.0)+AS+INTEGER)+AS+dist_bin+FROM+gaiadr3.gaia_source+WHERE+parallax>=0.2+AND+parallax_over_error>=5+AND+random_index<5000000)+AS+sub+GROUP+BY+hpx5,dist_bin',
      fallbackUrl:
        'https://gaia.ari.uni-heidelberg.de/tap/sync?REQUEST=doQuery&LANG=ADQL&FORMAT=csv&QUERY=SELECT+hpx5,dist_bin,AVG(l)+AS+glon,AVG(b)+AS+glat,COUNT(*)+AS+star_count+FROM+(SELECT+gaia_healpix_index(5,source_id)+AS+hpx5,l,b,CAST(FLOOR(1.0/parallax*10.0)+AS+INTEGER)+AS+dist_bin+FROM+gaiadr3.gaia_source+WHERE+parallax>=0.2+AND+parallax_over_error>=5+AND+random_index<5000000)+AS+sub+GROUP+BY+hpx5,dist_bin',
      localCachePath: 'data/raw/gaia_dr3_3d_star_grid.csv',
      status: 'integrated',
      enabled: true,
      sizeEstimate: '100+ KB',
      minBytes: 100_000,
      timeoutMs: 300_000,
      updateFrequency: 'Gaia data releases',
      contributions: [
        {
          domain: 'galactic-stellar-density',
          fields: ['hpx5', 'dist_bin', 'glon', 'glat', 'star_count'],
          description: '3D Milky Way disk and local arm stellar density cells.',
        },
      ],
      targetArtifacts: ['public/data/overlays/galactic-structures.json'],
    },
    {
      id: 'galaxy-reid-2019-masers',
      name: 'Reid et al. (2019) VLBI Trigonometric Maser Parallaxes',
      layer: 'galactic-structures',
      authority: 'CfA VizieR (J/ApJ/885/131) / BeSSeL Survey',
      description:
        'High-precision VLBI trigonometric parallaxes and proper motions for ~200 high-mass star-forming regions tracing Galactic spiral arms.',
      citation: 'Reid, M.J. et al. (2019). ApJ 885, 131.',
      license: 'CDS Open Data',
      format: 'tsv',
      remoteUrl:
        'https://vizier.cfa.harvard.edu/viz-bin/asu-tsv?-source=J/ApJ/885/131/table1&-out.all=1&-out.max=unlimited',
      localCachePath: 'data/raw/reid_2019_masers.tsv',
      status: 'integrated',
      enabled: true,
      sizeEstimate: '27 KB',
      minBytes: 15_000,
      updateFrequency: 'Static major release',
      contributions: [
        {
          domain: 'spiral-arm-masers',
          fields: ['name', 'raj2000', 'dej2000', 'plx', 'arm'],
          description: 'Direct VLBI trigonometric anchors for Milky Way spiral arms.',
        },
      ],
      targetArtifacts: ['public/data/overlays/galactic-structures.json'],
    },
    {
      id: 'galaxy-miville-2017-co',
      name: 'Miville-Deschênes et al. (2017) Galactic Molecular Clouds (CO)',
      layer: 'galactic-structures',
      authority: 'CfA VizieR (J/ApJ/834/57) / Institut d’Astrophysique Spatiale',
      description:
        'Milky Way catalog of 8,107 giant molecular clouds extracted from Dame et al. 12CO survey data.',
      citation: 'Miville-Deschênes, M.-A. et al. (2017). ApJ 834, 57.',
      license: 'CDS Open Data',
      format: 'tsv',
      remoteUrl:
        'https://vizier.cfa.harvard.edu/viz-bin/asu-tsv?-source=J/ApJ/834/57/table1&-out.all=1&-out.max=unlimited',
      localCachePath: 'data/raw/miville_deschenes_2017_co.tsv',
      status: 'integrated',
      enabled: true,
      sizeEstimate: '1.8 MB',
      minBytes: 500_000,
      updateFrequency: 'Static major release',
      contributions: [
        {
          domain: 'galactic-molecular-clouds',
          fields: ['cloud_id', 'glon', 'glat', 'rgal_kpc', 'dist_kpc', 'mass_msun'],
          description: 'Galaxy-wide molecular cloud complexes tracing spiral structure.',
        },
      ],
      targetArtifacts: ['public/data/overlays/galactic-structures.json'],
    },
    {
      id: 'galaxy-anderson-2014-hii',
      name: 'Anderson et al. (2014) WISE Catalog of Galactic H II Regions',
      layer: 'galactic-structures',
      authority: 'CfA VizieR (J/ApJS/212/1) / West Virginia University',
      description:
        'All-sky WISE mid-infrared census of ~8,400 Galactic H II regions with kinematic distances and angular radii.',
      citation: 'Anderson, L.D. et al. (2014). ApJS 212, 1.',
      license: 'CDS Open Data',
      format: 'tsv',
      remoteUrl:
        'https://vizier.cfa.harvard.edu/viz-bin/asu-tsv?-source=J/ApJS/212/1/wisecat&-out.all=1&-out.max=unlimited',
      localCachePath: 'data/raw/anderson_2014_wise_hii.tsv',
      status: 'integrated',
      enabled: true,
      sizeEstimate: '1.0 MB',
      minBytes: 500_000,
      updateFrequency: 'Periodic catalog updates',
      contributions: [
        {
          domain: 'galactic-hii-regions',
          fields: ['wise_name', 'glon', 'glat', 'radius_arcsec', 'dist_kpc'],
          description: 'Massive star-forming H II regions across the Milky Way disk.',
        },
      ],
      targetArtifacts: ['public/data/overlays/galactic-structures.json'],
    },
    {
      id: 'galaxy-chen-2020-clouds',
      name: 'Chen et al. (2020) Gaia DR2 Large Molecular Cloud Distance Catalog',
      layer: 'galactic-structures',
      authority: 'CfA VizieR (J/MNRAS/493/351) / Yunnan University',
      description:
        'Catalog of 567 molecular clouds within 4 kpc with homogeneous Gaia DR2 extinction distances and cloud masses.',
      citation: 'Chen, B.-Q. et al. (2020). MNRAS 493, 351.',
      license: 'CDS Open Data',
      format: 'tsv',
      remoteUrl:
        'https://vizier.cfa.harvard.edu/viz-bin/asu-tsv?-source=J/MNRAS/493/351/table1&-out.all=1&-out.max=unlimited',
      localCachePath: 'data/raw/chen_2020_molecular_clouds.tsv',
      status: 'integrated',
      enabled: true,
      sizeEstimate: '59 KB',
      minBytes: 40_000,
      updateFrequency: 'Static major release',
      contributions: [
        {
          domain: 'gaia-molecular-clouds',
          fields: ['id', 'glon', 'glat', 'd0_pc', 'radius_pc', 'mass_msun'],
          description: '3D Gaia extinction-anchored molecular clouds within 4 kpc.',
        },
      ],
      targetArtifacts: ['public/data/overlays/galactic-structures.json'],
    },

    // =========================================================================
    // LAYER 4: NATURAL SOLAR SYSTEM BODIES & ORBITS
    // =========================================================================
    {
      id: 'solar-system-horizons-primary',
      name: 'NASA JPL Horizons Ephemeris & Solar System Catalog',
      layer: 'solar-system-bodies',
      authority: 'NASA Jet Propulsion Laboratory (JPL) Solar System Dynamics (SSD) / IAU MPC',
      description:
        'Authoritative physical parameters and osculating Keplerian orbital elements for the Sun, 8 major planets, dwarf planets, and over 30 major natural satellites.',
      citation: 'Giorgini, J.D. et al. (1996). NASA JPL Horizons On-Line Ephemeris System.',
      license: 'NASA Open Data / Public Domain',
      format: 'declarative-seed',
      localCachePath: 'data/seed/solar-system-bodies.json',
      status: 'integrated',
      enabled: true,
      sizeEstimate: '7.5 KB',
      updateFrequency: 'Ephemeris solutions',
      contributions: [
        {
          domain: 'ephemerides-orbits',
          fields: ['id', 'name', 'classification', 'parentBodyId', 'meanRadiusKm', 'massKg', 'gm', 'albedo', 'rotationalPeriodHours', 'orbit', 'tags'],
          description: 'Keplerian orbital elements, physical dimensions, gravitational parameters, and albedos for natural bodies in the home system.',
        },
      ],
      targetArtifacts: [
        'public/data/sol/ephemeris-primary-bodies.json',
      ],
    },
    {
      id: 'solar-system-jpl-sbdb-asteroids',
      name: 'IAU Minor Planet Center Distant Objects (Centaurs, Trojans & TNOs)',
      layer: 'solar-system-bodies',
      authority: 'International Astronomical Union (IAU) Minor Planet Center (MPC) / JPL SBDB',
      description:
        'Complete Keplerian orbital elements for 8,270 Centaurs, Jupiter Trojans, Kuiper Belt Objects, and Scattered Disk Objects.',
      citation: 'Minor Planet Center. (2026). Distant.txt Database.',
      license: 'IAU Open Access',
      format: 'tsv',
      remoteUrl: 'https://www.minorplanetcenter.net/iau/MPCORB/Distant.txt',
      localCachePath: 'data/raw/mpc_distant.txt',
      status: 'integrated',
      enabled: true,
      sizeEstimate: '1.7 MB',
      updateFrequency: 'Daily updates',
      contributions: [
        {
          domain: 'outer-solar-system',
          fields: ['desig', 'name', 'h', 'epoch', 'm', 'peri', 'node', 'inc', 'e', 'a'],
          description: 'Orbital elements for outer solar system bodies and resonant minor planets.',
        },
      ],
      targetArtifacts: ['public/data/sol/orbital-elements-asteroids.json'],
    },
    {
      id: 'solar-system-iau-mpc-mpcorb',
      name: 'IAU Minor Planet Center Potentially Hazardous Asteroids (PHA)',
      layer: 'solar-system-bodies',
      authority: 'International Astronomical Union (IAU) Minor Planet Center (MPC)',
      description:
        'Comprehensive 6-parameter Keplerian orbital elements for 2,544 Potentially Hazardous Asteroids (PHAs) with Earth MOID <= 0.05 AU.',
      citation: 'Minor Planet Center. (2026). PHA.txt Database.',
      license: 'IAU Open Access',
      format: 'tsv',
      remoteUrl: 'https://www.minorplanetcenter.net/iau/MPCORB/PHA.txt',
      localCachePath: 'data/raw/mpc_pha.txt',
      status: 'integrated',
      enabled: true,
      sizeEstimate: '505 KB',
      updateFrequency: 'Daily updates',
      contributions: [
        {
          domain: 'pha-orbits',
          fields: ['desig', 'name', 'h', 'g', 'epoch', 'm', 'peri', 'node', 'inc', 'e', 'a'],
          description: 'Standardized Keplerian orbits for all confirmed Potentially Hazardous Asteroids.',
        },
      ],
      targetArtifacts: ['public/data/sol/orbital-elements-neo.json'],
    },
    {
      id: 'solar-system-iau-wgsbn-names',
      name: 'IAU Minor Planet Center Cometary Orbital Elements',
      layer: 'solar-system-bodies',
      authority: 'International Astronomical Union (IAU) Minor Planet Center (MPC) / WGSBN',
      description:
        'Standardized orbital elements for 4,653 periodic, parabolic, and hyperbolic comets in the Solar System.',
      citation: 'Minor Planet Center. (2026). AllCometEls.txt Database.',
      license: 'IAU Open Access',
      format: 'tsv',
      remoteUrl: 'https://www.minorplanetcenter.net/iau/MPCORB/AllCometEls.txt',
      localCachePath: 'data/raw/mpc_comets.txt',
      status: 'integrated',
      enabled: true,
      sizeEstimate: '769 KB',
      updateFrequency: 'Daily updates',
      contributions: [
        {
          domain: 'comet-orbits',
          fields: ['desig', 'epoch_year', 'perihelion_dist', 'eccentricity', 'peri', 'node', 'inc'],
          description: 'Orbital elements for periodic and hyperbolic comets.',
        },
      ],
      targetArtifacts: ['public/data/sol/orbital-elements-comets.json'],
    },
    {
      id: 'solar-system-jpl-sentry-cad',
      name: 'NASA JPL Sentry & Close Approach Data (CAD)',
      layer: 'solar-system-bodies',
      authority: 'NASA JPL Center for Near Earth Object Studies (CNEOS)',
      description:
        'Automated impact hazard monitoring system and Earth close-approach trajectory database tracking upcoming planetary encounters.',
      citation: 'Farnocchia, D. et al. (2015). Icarus 258, 18.',
      license: 'NASA Open Data / Public Domain',
      format: 'json',
      remoteUrl: 'https://ssd-api.jpl.nasa.gov/cad.api?dist-max=0.05&date-min=2026-01-01',
      localCachePath: 'data/raw/jpl_cad_neo.json',
      status: 'integrated',
      enabled: true,
      sizeEstimate: '223 KB',
      updateFrequency: 'Daily continuous updates',
      contributions: [
        {
          domain: 'close-approaches-hazards',
          fields: ['des', 'cd', 'dist', 'dist_min', 'v_rel', 'h'],
          description: 'Upcoming planetary flyby dates, approach distances, and relative encounter speeds.',
        },
      ],
      targetArtifacts: ['public/data/sol/orbital-elements-neo.json'],
    },
  ],
};

/**
 * Retrieves a declarative data source by unique identifier.
 */
export function getDataSource(id: string): DataSourceDefinition | undefined {
  return DATA_SOURCES_REGISTRY.sources.find((s) => s.id === id);
}

/**
 * Filters data sources by architectural layer.
 */
export function getDataSourcesByLayer(layer: AstronomicalDataLayer): DataSourceDefinition[] {
  return DATA_SOURCES_REGISTRY.sources.filter((s) => s.layer === layer);
}

/**
 * Returns all active sources enabled for the pipeline build.
 */
export function getEnabledDataSources(): DataSourceDefinition[] {
  return DATA_SOURCES_REGISTRY.sources.filter((s) => s.enabled);
}

/**
 * Filters data sources by operational integration status.
 */
export function getDataSourcesByStatus(
  status: 'integrated' | 'staged' | 'planned',
): DataSourceDefinition[] {
  return DATA_SOURCES_REGISTRY.sources.filter((s) => s.status === status);
}
