import { describe, it, expect } from 'vitest';
import { DATA_SOURCES_REGISTRY, getDataSource, getDataSourcesByLayer } from './sources.config';

describe('Declarative Data Sources Registry', () => {
  it('defines all four agreed astronomical layers with valid metadata across 31 sources', () => {
    expect(DATA_SOURCES_REGISTRY.sources.length).toBe(31);
    const layers = new Set(DATA_SOURCES_REGISTRY.sources.map((s) => s.layer));
    expect(layers).toContain('stellar-neighborhood');
    expect(layers).toContain('exoplanetary-systems');
    expect(layers).toContain('galactic-structures');
    expect(layers).toContain('solar-system-bodies');
  });

  it('supports helper lookups by ID and Layer', () => {
    const hyg = getDataSource('stellar-hyg-database');
    expect(hyg?.status).toBe('integrated');
    const exoSources = getDataSourcesByLayer('exoplanetary-systems');
    expect(exoSources.length).toBeGreaterThanOrEqual(5);
  });

  it('registers all 6 Track 05 empirical galactic tomography sources with verified metadata', () => {
    const expectedIds = [
      'galactic-reid-2019-masers',
      'galactic-miville-deschenes-2017-co',
      'galactic-anderson-2014-wise-hii',
      'galactic-vergely-2022-dust-50pc',
      'galactic-oneill-2024-local-bubble',
      'galactic-edenhofer-2024-dust',
    ];
    const expectedTargets = [
      'public/data/galaxy/disc-density.bin',
      'public/data/galaxy/local-cavity-density.bin',
      'public/data/galaxy/regions.json',
    ];

    for (const id of expectedIds) {
      const source = getDataSource(id);
      expect(source).toBeDefined();
      expect(source?.layer).toBe('galactic-structures');
      expect(source?.status).toBe(id === 'galactic-edenhofer-2024-dust' ? 'planned' : 'integrated');
      expect(source?.enabled).toBe(true);
      expect(source?.targetArtifacts).toEqual(expectedTargets);
      expect(source?.expectedBytes).toBeGreaterThan(0);
      expect(source?.timeoutMs).toBeGreaterThanOrEqual(60_000);
    }

    expect(getDataSource('galactic-reid-2019-masers')?.format).toBe('tsv');
    expect(getDataSource('galactic-miville-deschenes-2017-co')?.format).toBe('tsv');
    expect(getDataSource('galactic-anderson-2014-wise-hii')?.format).toBe('tsv');

    const vergely = getDataSource('galactic-vergely-2022-dust-50pc');
    expect(vergely?.format).toBe('fits');
    expect(vergely?.remoteUrl).toBe(
      'https://zenodo.org/records/10405177/files/explore_cube_density_values_050pc_v2.fits?download=1',
    );
    expect(vergely?.sizeEstimate).toBe('41.2 MB');
    expect(vergely?.expectedBytes).toBe(41_172_992);
    expect(vergely?.checksum).toBe('md5:70c62a6bedb5f13304e095f73d9071df');
    expect(vergely?.optionalLargeVolumetric).toBe(true);
    expect(vergely?.timeoutMs).toBe(300_000);

    const oneill = getDataSource('galactic-oneill-2024-local-bubble');
    expect(oneill?.format).toBe('fits');
    expect(oneill?.optionalLargeVolumetric).toBe(true);
    expect(oneill?.checksum).toBe('md5:95373f4d21ad16e99611dcdcfbc85180');
    expect(oneill?.timeoutMs).toBe(600_000);

    const edenhofer = getDataSource('galactic-edenhofer-2024-dust');
    expect(edenhofer?.status).toBe('planned');
    expect(edenhofer?.format).toBe('fits');
    expect(edenhofer?.optionalLargeVolumetric).toBe(true);
    expect(edenhofer?.checksum).toBe('md5:10c823a5fcf81b47b6e15530bcdf54dc');
    expect(edenhofer?.timeoutMs).toBe(900_000);
  });

  it('registers Chen et al. (2020) and Zucker et al. (2020) nearby molecular cloud VizieR sources', () => {
    const chen = getDataSource('galactic-chen-2020-molecular-clouds');
    expect(chen).toBeDefined();
    expect(chen?.name).toBe('Chen et al. (2020) Gaia DR2 3D Molecular Clouds');
    expect(chen?.layer).toBe('galactic-structures');
    expect(chen?.format).toBe('tsv');
    expect(chen?.remoteUrl).toBe(
      'https://vizier.cfa.harvard.edu/viz-bin/asu-tsv?-source=J/MNRAS/493/351/table1&-out.max=unlimited',
    );
    expect(chen?.localCachePath).toBe('data/raw/chen_2020_molecular_clouds.tsv');
    expect(chen?.targetArtifacts).toEqual(['overlays/ism-structures.json']);
    expect(chen?.status).toBe('integrated');
    expect(chen?.enabled).toBe(true);

    const zucker = getDataSource('galactic-zucker-2020-handbook-clouds');
    expect(zucker).toBeDefined();
    expect(zucker?.name).toBe('Zucker et al. (2020) Star Formation Handbook Molecular Clouds');
    expect(zucker?.layer).toBe('galactic-structures');
    expect(zucker?.format).toBe('tsv');
    expect(zucker?.remoteUrl).toBe(
      'https://vizier.cfa.harvard.edu/viz-bin/asu-tsv?-source=J/A+A/633/A51/handbook&-out.max=unlimited',
    );
    expect(zucker?.localCachePath).toBe('data/raw/zucker_2020_handbook_clouds.tsv');
    expect(zucker?.targetArtifacts).toEqual(['overlays/ism-structures.json']);
    expect(zucker?.status).toBe('integrated');
    expect(zucker?.enabled).toBe(true);
  });
});
