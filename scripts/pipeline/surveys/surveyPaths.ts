export interface EmpiricalGalaxySourcePaths {
  readonly edenhofer1kpcPath: string;
  readonly edenhofer2kpcPath: string;
  readonly vergelyLallementVotPath: string;
  readonly oneillLocalBubblePath: string;
  readonly cahlonTable1Path: string;
  readonly cahlonPositionsPath: string;
  readonly konietzkaModelPath: string;
  readonly konietzkaCoPath: string;
  readonly zuckerHandbookPath: string;
  readonly redfieldClicTarPath: string;
  readonly gaiaStarGridCsvPath: string;
  readonly reidMasersTsvPath: string;
  readonly mivilleCoTsvPath: string;
  readonly andersonHiiTsvPath: string;
  readonly chenCloudsTsvPath: string;
}

export const DEFAULT_EMPIRICAL_GALAXY_SOURCE_PATHS: EmpiricalGalaxySourcePaths = {
  edenhofer1kpcPath: 'data/raw/edenhofer_2024_1kpc_healpix.fits',
  edenhofer2kpcPath: 'data/raw/edenhofer_2024_2kpc_healpix.fits',
  vergelyLallementVotPath: 'data/raw/lallement_2022_hpx7.vot',
  oneillLocalBubblePath: 'data/raw/oneill_2024_local_bubble_shell.fits',
  cahlonTable1Path: 'data/raw/cahlon_2023_table1.fits',
  cahlonPositionsPath: 'data/raw/cahlon_2023_galactic_positions.fits',
  konietzkaModelPath: 'data/raw/konietzka_2024_radcliffe_model.tab',
  konietzkaCoPath: 'data/raw/konietzka_2024_radcliffe_co.tab',
  zuckerHandbookPath: 'data/raw/zucker_2020_handbook_distances.dat',
  redfieldClicTarPath: 'data/raw/redfield_linsky_2008_arxiv.tar.gz',
  gaiaStarGridCsvPath: 'data/raw/gaia_dr3_3d_star_grid.csv',
  reidMasersTsvPath: 'data/raw/reid_2019_masers.tsv',
  mivilleCoTsvPath: 'data/raw/miville_deschenes_2017_co.tsv',
  andersonHiiTsvPath: 'data/raw/anderson_2014_wise_hii.tsv',
  chenCloudsTsvPath: 'data/raw/chen_2020_molecular_clouds.tsv',
};
