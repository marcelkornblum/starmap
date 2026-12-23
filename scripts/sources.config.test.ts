import { describe, it, expect } from 'vitest';
import { DATA_SOURCES_REGISTRY, getDataSource, getDataSourcesByLayer } from './sources.config';

describe('Declarative Data Sources Registry', () => {
  it('defines all four agreed astronomical layers with valid metadata across 38 sources', () => {
    expect(DATA_SOURCES_REGISTRY.sources.length).toBe(38);
    const layers = new Set(DATA_SOURCES_REGISTRY.sources.map((s) => s.layer));
    expect(layers).toContain('stellar-neighborhood');
    expect(layers).toContain('exoplanetary-systems');
    expect(layers).toContain('galactic-structures');
    expect(layers).toContain('solar-system-bodies');

    const allowedFormats = new Set([
      'csv',
      'json',
      'tsv',
      'fits',
      'votable',
      'tar.gz',
      'declarative-seed',
    ]);
    for (const source of DATA_SOURCES_REGISTRY.sources) {
      expect(allowedFormats.has(source.format)).toBe(true);
      expect('optionalLargeVolumetric' in source).toBe(false);
    }
  });

  it('supports helper lookups by ID and Layer', () => {
    const hyg = getDataSource('stellar-hyg-database');
    expect(hyg?.status).toBe('integrated');
    const exoSources = getDataSourcesByLayer('exoplanetary-systems');
    expect(exoSources.length).toBeGreaterThanOrEqual(5);
  });

  it('configures CfA VizieR ASU-TSV URLs and CDS fallbacks on Layer 3 surveys while keeping OpenNGC intact', () => {
    const layer3Mirrors: Array<{ id: string; vizierSource: string; cdsHost: string }> = [
      {
        id: 'galactic-cantat-gaudin-clusters',
        vizierSource: 'J/A%2BA/640/A1/table1',
        cdsHost: 'cdsarc.cds.unistra.fr',
      },
      {
        id: 'galactic-harris-globulars',
        vizierSource: 'VII/195/catalog',
        cdsHost: 'cdsarc.cds.unistra.fr',
      },
      {
        id: 'galactic-greens-snr',
        vizierSource: 'VII/284/snrs',
        cdsHost: 'cdsarc.cds.unistra.fr',
      },
      {
        id: 'galactic-atnf-pulsars',
        vizierSource: 'VII/189/table1',
        cdsHost: 'cdsarc.cds.unistra.fr',
      },
      {
        id: 'galactic-hash-planetary-nebulae',
        vizierSource: 'V/84/main',
        cdsHost: 'cdsarc.cds.unistra.fr',
      },
    ];

    for (const spec of layer3Mirrors) {
      const source = getDataSource(spec.id);
      expect(source).toBeDefined();
      expect(source?.remoteUrl).toBe(
        `https://vizier.cfa.harvard.edu/viz-bin/asu-tsv?-source=${spec.vizierSource}&-out.all=1&-out.max=unlimited`,
      );
      expect(source?.fallbackUrl).toContain(spec.cdsHost);
    }

    const openNgc = getDataSource('galactic-messier-caldwell');
    expect(openNgc?.remoteUrl).toBe(
      'https://raw.githubusercontent.com/mattiaverga/OpenNGC/master/database_files/NGC.csv',
    );
  });

  it('defines all 15 galaxy and ISM volumetric/catalog entries with exact checksums and byte floors', () => {
    const expectedEntries = [
      {
        id: 'ism-edenhofer-2024-1kpc',
        format: 'fits',
        localCachePath: 'data/raw/edenhofer_2024_1kpc_healpix.fits',
        expectedMd5: '10c823a5fcf81b47b6e15530bcdf54dc',
        minBytes: 3_252_715_200,
        timeoutMs: 1_800_000,
      },
      {
        id: 'ism-edenhofer-2024-2kpc',
        format: 'fits',
        localCachePath: 'data/raw/edenhofer_2024_2kpc_healpix.fits',
        expectedMd5: '0826b2f4cdfccad69bdc5e2d85bb4c54',
        minBytes: 4_120_937_280,
        timeoutMs: 1_800_000,
      },
      {
        id: 'ism-vergely-2022-3d-dust',
        format: 'votable',
        localCachePath: 'data/raw/lallement_2022_hpx7.vot',
        expectedMd5: 'd03a4fbf22d778f3fb4e5437c032bc37',
        minBytes: 28_000_000,
      },
      {
        id: 'ism-oneill-2024-local-bubble',
        format: 'fits',
        localCachePath: 'data/raw/oneill_2024_local_bubble_shell.fits',
        expectedMd5: '713c24265b5dc0f679b81399501e7ce4',
        minBytes: 138_421_440,
        timeoutMs: 1_800_000,
      },
      {
        id: 'ism-cahlon-2023-table1',
        format: 'fits',
        localCachePath: 'data/raw/cahlon_2023_table1.fits',
        expectedMd5: 'b8223b4a3cec8fcda600c2cdaf19fc50',
        minBytes: 17_280,
      },
      {
        id: 'ism-cahlon-2023-positions',
        format: 'fits',
        localCachePath: 'data/raw/cahlon_2023_galactic_positions.fits',
        expectedMd5: '3f5dc216edfba66983b84fb9e925335a',
        minBytes: 3_139_200,
      },
      {
        id: 'ism-konietzka-2024-radcliffe-model',
        format: 'tsv',
        localCachePath: 'data/raw/konietzka_2024_radcliffe_model.tab',
        expectedMd5: '316fa30839497d7213eba0335b384238',
        minBytes: 40_000,
      },
      {
        id: 'ism-konietzka-2024-radcliffe-co',
        format: 'tsv',
        localCachePath: 'data/raw/konietzka_2024_radcliffe_co.tab',
        expectedMd5: '96461db226537d00295fa36dfc41b70f',
        minBytes: 4_500,
      },
      {
        id: 'ism-zucker-2020-handbook',
        format: 'tsv',
        localCachePath: 'data/raw/zucker_2020_handbook_distances.dat',
        expectedMd5: 'ef08c5035db746e8b2589773651b8eff',
        minBytes: 50_000,
        fallbackUrl:
          'https://vizier.cfa.harvard.edu/viz-bin/asu-tsv?-source=J/A%2BA/633/A51/handbook&-out.all=1&-out.max=unlimited',
      },
      {
        id: 'ism-redfield-2008-clic',
        format: 'tar.gz',
        localCachePath: 'data/raw/redfield_linsky_2008_arxiv.tar.gz',
        minBytes: 600_000,
      },
      {
        id: 'galaxy-gaia-dr3-star-grid',
        format: 'csv',
        localCachePath: 'data/raw/gaia_dr3_3d_star_grid.csv',
        minBytes: 100_000,
        timeoutMs: 300_000,
      },
      {
        id: 'galaxy-reid-2019-masers',
        format: 'tsv',
        localCachePath: 'data/raw/reid_2019_masers.tsv',
        minBytes: 15_000,
      },
      {
        id: 'galaxy-miville-2017-co',
        format: 'tsv',
        localCachePath: 'data/raw/miville_deschenes_2017_co.tsv',
        minBytes: 500_000,
      },
      {
        id: 'galaxy-anderson-2014-hii',
        format: 'tsv',
        localCachePath: 'data/raw/anderson_2014_wise_hii.tsv',
        minBytes: 500_000,
      },
      {
        id: 'galaxy-chen-2020-clouds',
        format: 'tsv',
        localCachePath: 'data/raw/chen_2020_molecular_clouds.tsv',
        minBytes: 40_000,
      },
    ];

    for (const expected of expectedEntries) {
      const source = getDataSource(expected.id);
      expect(source, `missing ${expected.id}`).toBeDefined();
      expect(source?.layer).toBe('galactic-structures');
      expect(source?.status).toBe('integrated');
      expect(source?.enabled).toBe(true);
      expect(source?.format).toBe(expected.format);
      expect(source?.localCachePath).toBe(expected.localCachePath);
      expect(source?.expectedMd5).toBe(expected.expectedMd5);
      expect(source?.minBytes).toBe(expected.minBytes);
      expect(source?.timeoutMs).toBe(expected.timeoutMs);
      if (expected.fallbackUrl) {
        expect(source?.fallbackUrl).toBe(expected.fallbackUrl);
      }
      expect(source?.remoteUrl).toBeTruthy();
    }
  });

  it('configures ESA Gaia DR3 grouped ADQL as primary remoteUrl and ARI Heidelberg Gaia DR3 mirror as fallbackUrl on galaxy-gaia-dr3-star-grid', () => {
    const gaiaGrid = getDataSource('galaxy-gaia-dr3-star-grid');
    expect(gaiaGrid).toBeDefined();
    expect(gaiaGrid?.remoteUrl).toContain('https://gea.esac.esa.int/tap-server/tap/sync');
    expect(gaiaGrid?.remoteUrl).toContain('AVG(l)+AS+glon');
    expect(gaiaGrid?.remoteUrl).toContain('AVG(b)+AS+glat');
    expect(gaiaGrid?.remoteUrl).toContain('COUNT(*)+AS+star_count');
    expect(gaiaGrid?.remoteUrl).toContain('GROUP+BY+hpx5,dist_bin');
    expect(gaiaGrid?.fallbackUrl).toBe(
      'https://gaia.ari.uni-heidelberg.de/tap/sync?REQUEST=doQuery&LANG=ADQL&FORMAT=csv&QUERY=SELECT+hpx5,dist_bin,AVG(l)+AS+glon,AVG(b)+AS+glat,COUNT(*)+AS+star_count+FROM+(SELECT+gaia_healpix_index(5,source_id)+AS+hpx5,l,b,CAST(FLOOR(1.0/parallax*10.0)+AS+INTEGER)+AS+dist_bin+FROM+gaiadr3.gaia_source+WHERE+parallax>=0.2+AND+parallax_over_error>=5+AND+random_index<5000000)+AS+sub+GROUP+BY+hpx5,dist_bin',
    );
  });
});
