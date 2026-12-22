import {
  GALAXY_CONFIDENCE_CANDIDATE,
  GALAXY_CONFIDENCE_CONFIRMED,
  GALAXY_CONFIDENCE_EMPTY,
  GALAXY_CONFIDENCE_PROJECTED,
  RAD_TO_DEG,
} from '../../src/config/galacticConstants';
import {
  ALL_EMPIRICAL_GALAXY_SOURCES_MASK,
  GALAXY_FIELD_FLAG_EMPIRICAL_INNER,
  GALAXY_FIELD_FLAG_SYMMETRIC_MIDPLANE,
  GALAXY_SOURCE_BIT_ANDERSON_2014_HII,
  GALAXY_SOURCE_BIT_CAHLON_3D_CLOUDS,
  GALAXY_SOURCE_BIT_CHEN_2020_CLOUDS,
  GALAXY_SOURCE_BIT_EDENHOFER_1KPC,
  GALAXY_SOURCE_BIT_EDENHOFER_2KPC,
  GALAXY_SOURCE_BIT_GAIA_DR3_STAR_GRID,
  GALAXY_SOURCE_BIT_KONIETZKA_RADCLIFFE,
  GALAXY_SOURCE_BIT_MIVILLE_2017_CO,
  GALAXY_SOURCE_BIT_ONEILL_LOCAL_BUBBLE,
  GALAXY_SOURCE_BIT_REDFIELD_CLIC,
  GALAXY_SOURCE_BIT_REID_2019_MASERS,
  GALAXY_SOURCE_BIT_VERGELY_LALLEMENT,
  GALAXY_SOURCE_BIT_ZUCKER_HANDBOOK,
  decodeGalaxyField,
  encodeGalaxyField,
  type GalaxyFieldBoundsKpc,
  type GalaxyFieldDims,
  type GalaxyFieldPayload,
} from '../../src/utils/galaxyFieldCodec';
import {
  loadAnderson2014WiseHii,
  type AndersonHiiRecord,
} from './surveys/anderson2014WiseHii';
import {
  loadCahlon2023Clouds,
  type Cahlon2023Dataset,
} from './surveys/cahlon2023';
import {
  loadChen2020Clouds,
  type ChenCloudRecord,
} from './surveys/chen2020Clouds';
import {
  withEdenhoferHealpixSampler,
  type EdenhoferHealpixSampler,
} from './surveys/edenhofer2024';
import {
  loadGaiaDr3StarGrid,
  sampleGaiaStarGridDensity,
  type GaiaDr3StarGrid,
} from './surveys/gaiaDr3StarGrid';
import {
  loadKonietzka2024RadcliffeWave,
  type Konietzka2024Dataset,
} from './surveys/konietzka2024';
import {
  loadMiville2017CoClouds,
  type MivilleCoCloudRecord,
} from './surveys/miville2017Co';
import {
  isInsideONeillLocalBubble,
  loadONeill2024LocalBubble,
  type ONeillLocalBubbleShell,
} from './surveys/oneill2024';
import {
  loadRedfield2008Clic,
  type RedfieldClicCloud,
} from './surveys/redfield2008';
import {
  loadReid2019Masers,
  type ReidMaserRecord,
} from './surveys/reid2019Masers';
import {
  DEFAULT_EMPIRICAL_GALAXY_SOURCE_PATHS,
  type EmpiricalGalaxySourcePaths,
} from './surveys/surveyPaths';
import {
  loadVergelyLallement2022,
  sampleVergelyLallementAtPc,
  type VergelyLallementHorizonMap,
} from './surveys/vergelyLallement2022';
import {
  loadZucker2020Handbook,
  type Zucker2020Dataset,
} from './surveys/zucker2020';
import {
  evaluateFarDiscAtZ,
  evaluateFarDiscColumnXY,
  smoothstep,
} from './galaxyModels';

/** Macro Milky Way disc grid dimensions (256 x 256 x 24 RGBA8 = 6,291,456 payload bytes). */
export const MACRO_FIELD_DIMS: GalaxyFieldDims = { nx: 256, ny: 256, nz: 24 };

/** Macro Milky Way disc spatial bounds in Heliocentric Galactic J2000 kpc. */
export const MACRO_FIELD_BOUNDS_KPC: GalaxyFieldBoundsKpc = {
  xMin: -10.0,
  xMax: 26.5,
  yMin: -19.0,
  yMax: 19.0,
  zMin: -1.5,
  zMax: 1.5,
};

/** Local solar-neighbourhood tomography grid dimensions (160 x 160 x 40 RGBA8 = 4,096,000 bytes). */
export const LOCAL_FIELD_DIMS: GalaxyFieldDims = { nx: 160, ny: 160, nz: 40 };

/** Local solar-neighbourhood tomography spatial bounds in Heliocentric Galactic J2000 kpc. */
export const LOCAL_FIELD_BOUNDS_KPC: GalaxyFieldBoundsKpc = {
  xMin: -3.0,
  xMax: 3.0,
  yMin: -3.0,
  yMax: 3.0,
  zMin: -0.75,
  zMax: 0.75,
};

const EDENHOFER_EXTINCTION_GAIN = 200.0;
const EDENHOFER_PLANE_DUST_MAG_PER_PC = 0.00045;
const EDENHOFER_PLANE_SCALE_HEIGHT_PC = 120.0;
const MAX_EMPIRICAL_CAVITY_RADIUS_KPC = 3.5;

export interface EmpiricalGalaxyCounts {
  readonly vergelyValidSightlines: number;
  readonly vergelyNullSightlines: number;
  readonly oneillPixels: number;
  readonly cahlonClouds: number;
  readonly cahlonVoxels: number;
  readonly konietzkaModelPoints: number;
  readonly konietzkaCoClouds: number;
  readonly zuckerComplexes: number;
  readonly redfieldClicClouds: number;
  readonly gaiaGridCells: number;
  readonly reidMasers: number;
  readonly mivilleCoClouds: number;
  readonly andersonHiiRegions: number;
  readonly chenClouds: number;
}

export interface EmpiricalGalaxyFieldsResult {
  readonly macroBuffer: Uint8Array;
  readonly localBuffer: Uint8Array;
  readonly macroField: GalaxyFieldPayload;
  readonly localField: GalaxyFieldPayload;
  readonly sourceDigestBitmask: number;
  readonly empiricalCounts: EmpiricalGalaxyCounts;
}

interface EmpiricalDatasetsBundle {
  readonly vergely: VergelyLallementHorizonMap;
  readonly oneill: ONeillLocalBubbleShell;
  readonly cahlon: Cahlon2023Dataset;
  readonly konietzka: Konietzka2024Dataset;
  readonly zucker: Zucker2020Dataset;
  readonly redfield: readonly RedfieldClicCloud[];
  readonly gaiaGrid: GaiaDr3StarGrid;
  readonly reidMasers: readonly ReidMaserRecord[];
  readonly mivilleClouds: readonly MivilleCoCloudRecord[];
  readonly andersonHii: readonly AndersonHiiRecord[];
  readonly chenClouds: readonly ChenCloudRecord[];
}

interface GridBuffers {
  readonly dims: GalaxyFieldDims;
  readonly boundsKpc: GalaxyFieldBoundsKpc;
  readonly totalVoxels: number;
  readonly dxKpc: number;
  readonly dyKpc: number;
  readonly dzKpc: number;
  readonly eden1Density: Float32Array;
  readonly eden2Density: Float32Array;
  readonly splatStars: Float32Array;
  readonly splatStarsConf: Uint8Array;
  readonly splatClouds: Float32Array;
  readonly splatCloudsConf: Uint8Array;
}

function createGridBuffers(dims: GalaxyFieldDims, boundsKpc: GalaxyFieldBoundsKpc): GridBuffers {
  const totalVoxels = dims.nx * dims.ny * dims.nz;
  const dxKpc = dims.nx > 1 ? (boundsKpc.xMax - boundsKpc.xMin) / (dims.nx - 1) : 1;
  const dyKpc = dims.ny > 1 ? (boundsKpc.yMax - boundsKpc.yMin) / (dims.ny - 1) : 1;
  const dzKpc = dims.nz > 1 ? (boundsKpc.zMax - boundsKpc.zMin) / (dims.nz - 1) : 1;

  const eden1Density = new Float32Array(totalVoxels);
  eden1Density.fill(Number.NaN);
  const eden2Density = new Float32Array(totalVoxels);
  eden2Density.fill(Number.NaN);

  return {
    dims,
    boundsKpc,
    totalVoxels,
    dxKpc,
    dyKpc,
    dzKpc,
    eden1Density,
    eden2Density,
    splatStars: new Float32Array(totalVoxels),
    splatStarsConf: new Uint8Array(totalVoxels),
    splatClouds: new Float32Array(totalVoxels),
    splatCloudsConf: new Uint8Array(totalVoxels),
  };
}

function voxelCoord(minVal: number, step: number, index: number): number {
  return minVal + index * step;
}

function clampUint8(unitValue: number): number {
  if (!Number.isFinite(unitValue) || unitValue <= 0) return 0;
  if (unitValue >= 1) return 255;
  return Math.round(unitValue * 255);
}

function populateEdenhoferForGrid(
  grid: GridBuffers,
  sampler: EdenhoferHealpixSampler,
  target: Float32Array,
  maxDistPc: number,
): void {
  const { dims, boundsKpc, dxKpc, dyKpc, dzKpc } = grid;
  const indices: number[] = [];
  const coordsList: number[] = [];

  for (let iz = 0; iz < dims.nz; iz++) {
    const zPc = voxelCoord(boundsKpc.zMin, dzKpc, iz) * 1000;
    for (let iy = 0; iy < dims.ny; iy++) {
      const yPc = voxelCoord(boundsKpc.yMin, dyKpc, iy) * 1000;
      for (let ix = 0; ix < dims.nx; ix++) {
        const xPc = voxelCoord(boundsKpc.xMin, dxKpc, ix) * 1000;
        const rPc = Math.hypot(xPc, yPc, zPc);
        if (rPc >= sampler.minRadiusPc && rPc <= Math.min(maxDistPc, sampler.maxRadiusPc)) {
          indices.push(ix + dims.nx * (iy + dims.ny * iz));
          coordsList.push(xPc, yPc, zPc);
        }
      }
    }
  }

  if (indices.length === 0) return;
  const sampled = sampler.sampleBatchPc(new Float64Array(coordsList));
  for (let i = 0; i < indices.length; i++) {
    const idx = indices[i];
    const val = sampled[i];
    if (idx !== undefined && val !== undefined && Number.isFinite(val)) {
      target[idx] = val;
    }
  }
}

function splatGaussianEllipsoid(
  grid: GridBuffers,
  channel: 'stars' | 'clouds',
  xKpc: number,
  yKpc: number,
  zKpc: number,
  sigmaXYKpc: number,
  sigmaZKpc: number,
  amplitude: number,
  confidenceByte: number,
): void {
  if (amplitude <= 0) return;
  const { dims, boundsKpc, dxKpc, dyKpc, dzKpc } = grid;

  const effSigmaX = Math.max(sigmaXYKpc, dxKpc * 0.6);
  const effSigmaY = Math.max(sigmaXYKpc, dyKpc * 0.6);
  const effSigmaZ = Math.max(sigmaZKpc, dzKpc * 0.6);
  const volumeRatio = Math.min(1, sigmaXYKpc / Math.max(effSigmaX, effSigmaY));
  const effAmp = amplitude * (sigmaXYKpc < effSigmaX ? 0.35 + 0.65 * volumeRatio : 1.0);

  const reachX = effSigmaX * 2.8;
  const reachY = effSigmaY * 2.8;
  const reachZ = effSigmaZ * 2.8;

  if (
    xKpc + reachX < boundsKpc.xMin ||
    xKpc - reachX > boundsKpc.xMax ||
    yKpc + reachY < boundsKpc.yMin ||
    yKpc - reachY > boundsKpc.yMax ||
    zKpc + reachZ < boundsKpc.zMin ||
    zKpc - reachZ > boundsKpc.zMax
  ) {
    return;
  }

  const ixMin = Math.max(0, Math.floor((xKpc - reachX - boundsKpc.xMin) / dxKpc));
  const ixMax = Math.min(dims.nx - 1, Math.ceil((xKpc + reachX - boundsKpc.xMin) / dxKpc));
  const iyMin = Math.max(0, Math.floor((yKpc - reachY - boundsKpc.yMin) / dyKpc));
  const iyMax = Math.min(dims.ny - 1, Math.ceil((yKpc + reachY - boundsKpc.yMin) / dyKpc));
  const izMin = Math.max(0, Math.floor((zKpc - reachZ - boundsKpc.zMin) / dzKpc));
  const izMax = Math.min(dims.nz - 1, Math.ceil((zKpc + reachZ - boundsKpc.zMin) / dzKpc));

  const targetVal = channel === 'stars' ? grid.splatStars : grid.splatClouds;
  const targetConf = channel === 'stars' ? grid.splatStarsConf : grid.splatCloudsConf;

  const invSx2 = 0.5 / (effSigmaX * effSigmaX);
  const invSy2 = 0.5 / (effSigmaY * effSigmaY);
  const invSz2 = 0.5 / (effSigmaZ * effSigmaZ);

  for (let iz = izMin; iz <= izMax; iz++) {
    const dz = voxelCoord(boundsKpc.zMin, dzKpc, iz) - zKpc;
    const zTerm = dz * dz * invSz2;
    if (zTerm > 4.0) continue;

    for (let iy = iyMin; iy <= iyMax; iy++) {
      const dy = voxelCoord(boundsKpc.yMin, dyKpc, iy) - yKpc;
      const yzTerm = dy * dy * invSy2 + zTerm;
      if (yzTerm > 4.0) continue;

      const rowBase = dims.nx * (iy + dims.ny * iz);
      for (let ix = ixMin; ix <= ixMax; ix++) {
        const dx = voxelCoord(boundsKpc.xMin, dxKpc, ix) - xKpc;
        const exponent = dx * dx * invSx2 + yzTerm;
        if (exponent > 4.0) continue;

        const contrib = effAmp * Math.exp(-exponent);
        if (contrib < 0.01) continue;

        const idx = rowBase + ix;
        const prev = targetVal[idx] ?? 0;
        // Soft saturation accumulation preserves overlapping cloud peaks cleanly in [0, 1]
        targetVal[idx] = Math.min(1, prev + contrib * (1 - prev * 0.65));
        if (contrib >= 0.04 && confidenceByte > (targetConf[idx] ?? 0)) {
          targetConf[idx] = confidenceByte;
        }
      }
    }
  }
}

function accumulateEmpiricalSplats(grid: GridBuffers, data: EmpiricalDatasetsBundle): void {
  // 1. Reid et al. (2019) VLBI masers -> localised star-formation + stellar cluster enhancements
  for (const maser of data.reidMasers) {
    const confByte =
      maser.confidence === 'confirmed' ? GALAXY_CONFIDENCE_CONFIRMED : GALAXY_CONFIDENCE_CANDIDATE;
    splatGaussianEllipsoid(grid, 'stars', maser.xKpc, maser.yKpc, maser.zKpc, 0.055, 0.04, 0.45, confByte);
    splatGaussianEllipsoid(grid, 'clouds', maser.xKpc, maser.yKpc, maser.zKpc, 0.065, 0.045, 0.72, confByte);
  }

  // 2. Miville-Deschenes et al. (2017) 12CO clouds across full 0-25 kpc disc (zero inner suppression)
  for (const cloud of data.mivilleClouds) {
    const massWeight = Math.min(0.92, Math.max(0.28, (Math.log10(Math.max(100, cloud.massSolar)) - 2.0) / 4.2));
    const sigmaXY = Math.min(0.22, Math.max(0.025, (cloud.radiusPc / 1000) * 1.1));
    const sigmaZ = Math.min(0.11, Math.max(0.02, sigmaXY * 0.65));
    splatGaussianEllipsoid(
      grid,
      'clouds',
      cloud.xKpc,
      cloud.yKpc,
      cloud.zKpc,
      sigmaXY,
      sigmaZ,
      massWeight,
      GALAXY_CONFIDENCE_CANDIDATE,
    );
  }

  // 3. Anderson et al. (2014) WISE H II regions across full 0-25 kpc disc
  for (const hii of data.andersonHii) {
    const confByte =
      hii.confidence === 'confirmed' ? GALAXY_CONFIDENCE_CONFIRMED : GALAXY_CONFIDENCE_CANDIDATE;
    const sigmaXY = Math.min(0.16, Math.max(0.022, (hii.radiusPc / 1000) * 1.25));
    const sigmaZ = Math.min(0.09, Math.max(0.018, sigmaXY * 0.7));
    splatGaussianEllipsoid(
      grid,
      'clouds',
      hii.xKpc,
      hii.yKpc,
      hii.zKpc,
      sigmaXY,
      sigmaZ,
      0.68,
      confByte,
    );
  }

  // 4. Chen et al. (2020) Gaia DR2 dust molecular clouds
  for (const cloud of data.chenClouds) {
    const massWeight = Math.min(0.9, Math.max(0.35, (Math.log10(Math.max(100, cloud.massSolar)) - 2.0) / 3.8));
    const sigmaXY = Math.min(0.14, Math.max(0.02, cloud.radiusPc / 1000));
    splatGaussianEllipsoid(
      grid,
      'clouds',
      cloud.xKpc,
      cloud.yKpc,
      cloud.zKpc,
      sigmaXY,
      Math.max(0.018, sigmaXY * 0.75),
      massWeight,
      GALAXY_CONFIDENCE_CONFIRMED,
    );
  }

  // 5. Cahlon et al. (2023) local 3D clouds + raw cloud voxels
  for (const cloud of data.cahlon.clouds) {
    const sigma = Math.min(0.09, Math.max(0.015, cloud.radiusPc / 1000));
    splatGaussianEllipsoid(
      grid,
      'clouds',
      cloud.xPc / 1000,
      cloud.yPc / 1000,
      cloud.zPc / 1000,
      sigma,
      sigma,
      0.6,
      GALAXY_CONFIDENCE_CONFIRMED,
    );
  }

  // Subsample stride keeps dense local voxel grids crisp without saturating macro voxels
  const voxelStride = data.cahlon.voxels.length > 10_000 ? 4 : 1;
  for (let i = 0; i < data.cahlon.voxels.length; i += voxelStride) {
    const v = data.cahlon.voxels[i];
    if (!v) continue;
    splatGaussianEllipsoid(
      grid,
      'clouds',
      v.xPc / 1000,
      v.yPc / 1000,
      v.zPc / 1000,
      0.018,
      0.018,
      0.32,
      GALAXY_CONFIDENCE_CONFIRMED,
    );
  }

  // 6. Zucker et al. (2020) Handbook star-forming complexes
  for (const complex of data.zucker.complexes) {
    const sigma = Math.min(0.11, Math.max(0.02, complex.radiusPc / 1000));
    splatGaussianEllipsoid(
      grid,
      'clouds',
      complex.xPc / 1000,
      complex.yPc / 1000,
      complex.zPc / 1000,
      sigma,
      sigma * 0.75,
      0.64,
      GALAXY_CONFIDENCE_CONFIRMED,
    );
  }

  // 7. Konietzka et al. (2024) Radcliffe Wave CO clouds & oscillatory spine
  for (const cloud of data.konietzka.coClouds) {
    const sigmaXY = Math.min(0.1, Math.max(0.02, Math.max(cloud.xSpreadPc, cloud.ySpreadPc) / 1000));
    const sigmaZ = Math.min(0.07, Math.max(0.015, cloud.zSpreadPc / 1000));
    splatGaussianEllipsoid(
      grid,
      'clouds',
      cloud.xPc / 1000,
      cloud.yPc / 1000,
      cloud.zPc / 1000,
      sigmaXY,
      sigmaZ,
      0.7,
      GALAXY_CONFIDENCE_CONFIRMED,
    );
  }
  const radStep = data.konietzka.modelPoints.length > 200 ? 4 : 1;
  for (let i = 0; i < data.konietzka.modelPoints.length; i += radStep) {
    const pt = data.konietzka.modelPoints[i];
    if (!pt) continue;
    splatGaussianEllipsoid(
      grid,
      'clouds',
      pt.xPc / 1000,
      pt.yPc / 1000,
      pt.zPc / 1000,
      0.032,
      0.024,
      0.22,
      GALAXY_CONFIDENCE_CANDIDATE,
    );
  }

  // 8. Redfield & Linsky (2008) 15 CLIC clouds (<= 15 pc)
  for (const clic of data.redfield) {
    const [xPc, yPc, zPc] = clic.positionGalacticPc;
    const radiusPc = Math.max(1.5, clic.semiAxesPc[0]);
    splatGaussianEllipsoid(
      grid,
      'clouds',
      xPc / 1000,
      yPc / 1000,
      zPc / 1000,
      radiusPc / 1000,
      radiusPc / 1000,
      0.42,
      GALAXY_CONFIDENCE_CONFIRMED,
    );
  }
}

function synthesizeGridVoxels(grid: GridBuffers, data: EmpiricalDatasetsBundle): Uint8Array {
  const { dims, boundsKpc, dxKpc, dyKpc, dzKpc } = grid;
  const voxels = new Uint8Array(grid.totalVoxels * 4);
  const localGaiaRef = data.gaiaGrid.referenceLocalDensity;
  const zCoords = new Float64Array(dims.nz);
  for (let iz = 0; iz < dims.nz; iz++) {
    zCoords[iz] = voxelCoord(boundsKpc.zMin, dzKpc, iz);
  }

  for (let iy = 0; iy < dims.ny; iy++) {
    const yKpc = voxelCoord(boundsKpc.yMin, dyKpc, iy);
    const yPc = yKpc * 1000;

    for (let ix = 0; ix < dims.nx; ix++) {
      const xKpc = voxelCoord(boundsKpc.xMin, dxKpc, ix);
      const xPc = xKpc * 1000;
      const rXYKpc = Math.hypot(xKpc, yKpc);
      const rXYPc = rXYKpc * 1000;
      const farModelColumn = evaluateFarDiscColumnXY(xKpc, yKpc);

      for (let iz = 0; iz < dims.nz; iz++) {
        const zKpc = zCoords[iz] ?? 0;
        const zPc = zKpc * 1000;
        const idx = ix + dims.nx * (iy + dims.ny * iz);

        const rSolKpc = Math.hypot(rXYKpc, zKpc);
        const rSolPc = rSolKpc * 1000;
        const farModelWeight = smoothstep(3.5, 5.5, rSolKpc);

        const modelEval = evaluateFarDiscAtZ(farModelColumn, zKpc);
        const modelGas = Math.min(1, modelEval.gas * 0.72);

        const modelDiscNorm = 0.21 * (modelEval.disc / (modelEval.disc + 0.80));
        let discNorm = modelDiscNorm;
        let empStarConf: number = GALAXY_CONFIDENCE_EMPTY;
        if (rSolKpc <= 4.55) {
          const gaiaDensity = sampleGaiaStarGridDensity(data.gaiaGrid, xKpc, yKpc, zKpc);
          if (gaiaDensity > 0) {
            const gaiaRatio = gaiaDensity / localGaiaRef;
            const gaiaDiscMod = Math.min(1.65, Math.max(0.05, Math.pow(gaiaRatio, 0.45)));
            const gaiaBlend = 1 - smoothstep(2.5, 4.55, rSolKpc);
            discNorm = modelDiscNorm * (1 - gaiaBlend) + modelDiscNorm * gaiaDiscMod * gaiaBlend;
            empStarConf =
              rSolKpc <= 3.5 ? GALAXY_CONFIDENCE_CONFIRMED : GALAXY_CONFIDENCE_CANDIDATE;
          }
        }

        const spiralNorm = 0.78 * Math.pow(Math.min(1, modelEval.spiralStars), 1.2);
        const barNorm = 0.86 * (1 - Math.exp(-0.22 * modelEval.bar));
        const baseStar = Math.min(1, discNorm + spiralNorm + barNorm);

        const splatStar = grid.splatStars[idx] ?? 0;
        const splatStarConf = grid.splatStarsConf[idx] ?? 0;
        const uncarvedStar = Math.min(1, baseStar + splatStar * (1 - baseStar * 0.5));

        let edenCloud = 0;
        let edenConf: number = GALAXY_CONFIDENCE_EMPTY;
        let rawEdenMagPerPc: number | null = null;

        const e1 = grid.eden1Density[idx] ?? Number.NaN;
        const e2 = grid.eden2Density[idx] ?? Number.NaN;
        const hasE1 = Number.isFinite(e1);
        const hasE2 = Number.isFinite(e2);
        if (hasE1 || hasE2) {
          const blend12 = smoothstep(1.1, 1.3, rSolKpc);
          if (hasE1 && hasE2) {
            rawEdenMagPerPc = e1 * (1 - blend12) + e2 * blend12;
          } else if (hasE1) {
            rawEdenMagPerPc = e1;
          } else if (hasE2) {
            rawEdenMagPerPc = e2;
          }
          if (rawEdenMagPerPc !== null && rawEdenMagPerPc > 0) {
            edenCloud = 1 - Math.exp(-rawEdenMagPerPc * EDENHOFER_EXTINCTION_GAIN);
            if (edenCloud > 0.03) {
              edenConf = GALAXY_CONFIDENCE_CONFIRMED;
            }
          }
        }

        let vergelyCloud = 0;
        let vergelyConf: number = GALAXY_CONFIDENCE_EMPTY;
        let vergelyHorizonDistPc: number | null = null;
        let vergelyChecked = false;
        const absBDeg =
          rSolKpc <= MAX_EMPIRICAL_CAVITY_RADIUS_KPC
            ? Math.abs(Math.atan2(zPc, rXYPc) * RAD_TO_DEG)
            : 90;
        if (rSolKpc <= MAX_EMPIRICAL_CAVITY_RADIUS_KPC && (rSolKpc >= 1.85 || absBDeg < 18)) {
          vergelyChecked = true;
          vergelyHorizonDistPc = sampleVergelyLallementAtPc(data.vergely, xPc, yPc, zPc).horizonDistPc;
          if (vergelyHorizonDistPc !== null && rSolPc >= vergelyHorizonDistPc && rSolKpc >= 1.85) {
            const rampIn = smoothstep(1.85, 2.15, rSolKpc);
            const rampOut = 1 - smoothstep(3.15, 3.55, rSolKpc);
            const colFactor = Math.min(0.75, Math.max(0.12, 450 / Math.max(120, vergelyHorizonDistPc)));
            const planeFactor = Math.exp(-0.5 * Math.pow(zPc / 130, 2));
            vergelyCloud = rampIn * rampOut * colFactor * planeFactor;
            if (vergelyCloud > 0.04) {
              vergelyConf = GALAXY_CONFIDENCE_CANDIDATE;
            }
          }
        }

        const splatCloud = grid.splatClouds[idx] ?? 0;
        const splatCloudConf = grid.splatCloudsConf[idx] ?? 0;
        const maxLocalCloud = Math.max(edenCloud, vergelyCloud);
        const empCloud = Math.min(1, maxLocalCloud + splatCloud * (1 - maxLocalCloud * 0.5));
        const empCloudConf = Math.max(edenConf, vergelyConf, splatCloudConf);

        const weightedModelGas = farModelWeight * modelGas;
        const totalCloud = Math.min(1, empCloud + weightedModelGas * (1 - empCloud));
        const gByte = clampUint8(totalCloud);

        let cloudConf: number = GALAXY_CONFIDENCE_EMPTY;
        if (gByte > 0) {
          if (empCloud > 0.05 && empCloudConf > 0) {
            cloudConf = empCloudConf;
          } else if (weightedModelGas > 0.002) {
            cloudConf = Math.max(GALAXY_CONFIDENCE_PROJECTED, empCloudConf);
          } else {
            cloudConf = empCloudConf > 0 ? empCloudConf : GALAXY_CONFIDENCE_PROJECTED;
          }
        }

        let cavity = 0;
        let cavityConf: number = GALAXY_CONFIDENCE_EMPTY;

        if (rSolKpc <= MAX_EMPIRICAL_CAVITY_RADIUS_KPC) {
          if (rSolPc <= 450) {
            const lbCheck = isInsideONeillLocalBubble(data.oneill, xPc, yPc, zPc);
            if (lbCheck.inside) {
              const dInner = lbCheck.dInnerPc ?? 150;
              const interiorStrength =
                rSolPc < 1e-3 ? 1.0 : 1 - smoothstep(0.7 * dInner, dInner, rSolPc);
              if (interiorStrength > cavity) {
                cavity = interiorStrength;
                cavityConf = GALAXY_CONFIDENCE_CONFIRMED;
              }
            }
          }

          if (rawEdenMagPerPc !== null && rSolKpc <= 2.05 && Math.abs(zPc) < 350) {
            const expectedDust =
              EDENHOFER_PLANE_DUST_MAG_PER_PC *
              Math.exp(-Math.abs(zPc) / EDENHOFER_PLANE_SCALE_HEIGHT_PC);
            if (rawEdenMagPerPc < 0.25 * expectedDust) {
              const planeMask = Math.exp(-0.5 * Math.pow(zPc / 220, 2));
              const invExt =
                planeMask * Math.min(0.85, 1 - rawEdenMagPerPc / (0.35 * expectedDust));
              if (invExt > cavity) {
                cavity = invExt;
                if (invExt > 0.05) {
                  cavityConf = Math.max(cavityConf, GALAXY_CONFIDENCE_CONFIRMED);
                }
              }
            }
          }

          if (vergelyChecked && absBDeg < 18) {
            const isDeepSightline = vergelyHorizonDistPc === null || vergelyHorizonDistPc > 800;
            const beforeDustWall = vergelyHorizonDistPc === null || rSolPc < vergelyHorizonDistPc;
            if (isDeepSightline && beforeDustWall) {
              const latWeight = 1 - smoothstep(10, 18, absBDeg);
              const outerTaper = 1 - smoothstep(2.6, MAX_EMPIRICAL_CAVITY_RADIUS_KPC, rSolKpc);
              const sightlineCavity = 0.72 * latWeight * outerTaper;
              if (sightlineCavity > cavity) {
                cavity = sightlineCavity;
                if (sightlineCavity > 0.04) {
                  cavityConf = Math.max(cavityConf, GALAXY_CONFIDENCE_CANDIDATE);
                }
              }
            }
          }
        }

        const totalStar = uncarvedStar * (1 - 0.72 * cavity);
        const rByte = clampUint8(totalStar);

        let starConf: number = GALAXY_CONFIDENCE_EMPTY;
        if (rByte > 0) {
          let baseStarConf: number = GALAXY_CONFIDENCE_PROJECTED;
          if (rSolKpc <= 3.5) {
            const hasLocalEmpirical =
              empStarConf === GALAXY_CONFIDENCE_CONFIRMED ||
              edenConf === GALAXY_CONFIDENCE_CONFIRMED ||
              cavityConf === GALAXY_CONFIDENCE_CONFIRMED ||
              splatStarConf === GALAXY_CONFIDENCE_CONFIRMED ||
              splatCloudConf === GALAXY_CONFIDENCE_CONFIRMED ||
              (vergelyChecked && vergelyHorizonDistPc !== null);
            baseStarConf = hasLocalEmpirical
              ? GALAXY_CONFIDENCE_CONFIRMED
              : GALAXY_CONFIDENCE_CANDIDATE;
          } else if (rSolKpc <= 5.5) {
            baseStarConf = Math.max(GALAXY_CONFIDENCE_CANDIDATE, empStarConf);
          }
          starConf = Math.max(baseStarConf, splatStarConf);
        }

        const bByte = clampUint8(cavity);

        let aByte: number = GALAXY_CONFIDENCE_EMPTY;
        if (rByte !== 0 || gByte !== 0 || bByte !== 0) {
          const maxActiveConf = Math.max(
            rByte > 0 ? starConf : 0,
            gByte > 0 ? cloudConf : 0,
            bByte > 0 ? cavityConf : 0,
          );
          aByte =
            maxActiveConf >= GALAXY_CONFIDENCE_CONFIRMED
              ? GALAXY_CONFIDENCE_CONFIRMED
              : maxActiveConf >= GALAXY_CONFIDENCE_CANDIDATE
                ? GALAXY_CONFIDENCE_CANDIDATE
                : GALAXY_CONFIDENCE_PROJECTED;
        }

        const outIdx = idx * 4;
        voxels[outIdx] = rByte;
        voxels[outIdx + 1] = gByte;
        voxels[outIdx + 2] = bByte;
        voxels[outIdx + 3] = aByte;
      }
    }
  }

  return voxels;
}

/**
 * Builds both CRC32-verified GALX v2 dual-LOD volumetric fields (`macro-disc-density` and
 * `local-tomography-density`) directly from the 13 empirical surveys and peer-reviewed far-disc models.
 */
export interface BuildEmpiricalGalaxyFieldsOptions {
  readonly macroDims?: GalaxyFieldDims;
  readonly localDims?: GalaxyFieldDims;
}

export function buildEmpiricalGalaxyFields(
  paths: EmpiricalGalaxySourcePaths = DEFAULT_EMPIRICAL_GALAXY_SOURCE_PATHS,
  options?: BuildEmpiricalGalaxyFieldsOptions,
): EmpiricalGalaxyFieldsResult {
  let sourceDigestBitmask = 0;

  const vergely = loadVergelyLallement2022(paths.vergelyLallementVotPath);
  sourceDigestBitmask |= GALAXY_SOURCE_BIT_VERGELY_LALLEMENT;

  const oneill = loadONeill2024LocalBubble(paths.oneillLocalBubblePath);
  sourceDigestBitmask |= GALAXY_SOURCE_BIT_ONEILL_LOCAL_BUBBLE;

  const cahlon = loadCahlon2023Clouds(paths.cahlonTable1Path, paths.cahlonPositionsPath);
  sourceDigestBitmask |= GALAXY_SOURCE_BIT_CAHLON_3D_CLOUDS;

  const konietzka = loadKonietzka2024RadcliffeWave(paths.konietzkaModelPath, paths.konietzkaCoPath);
  sourceDigestBitmask |= GALAXY_SOURCE_BIT_KONIETZKA_RADCLIFFE;

  const zucker = loadZucker2020Handbook(paths.zuckerHandbookPath);
  sourceDigestBitmask |= GALAXY_SOURCE_BIT_ZUCKER_HANDBOOK;

  const redfield = loadRedfield2008Clic(paths.redfieldClicTarPath);
  sourceDigestBitmask |= GALAXY_SOURCE_BIT_REDFIELD_CLIC;

  const gaiaGrid = loadGaiaDr3StarGrid(paths.gaiaStarGridCsvPath);
  sourceDigestBitmask |= GALAXY_SOURCE_BIT_GAIA_DR3_STAR_GRID;

  const reidMasers = loadReid2019Masers(paths.reidMasersTsvPath);
  sourceDigestBitmask |= GALAXY_SOURCE_BIT_REID_2019_MASERS;

  const mivilleClouds = loadMiville2017CoClouds(paths.mivilleCoTsvPath);
  sourceDigestBitmask |= GALAXY_SOURCE_BIT_MIVILLE_2017_CO;

  const andersonHii = loadAnderson2014WiseHii(paths.andersonHiiTsvPath);
  sourceDigestBitmask |= GALAXY_SOURCE_BIT_ANDERSON_2014_HII;

  const chenClouds = loadChen2020Clouds(paths.chenCloudsTsvPath);
  sourceDigestBitmask |= GALAXY_SOURCE_BIT_CHEN_2020_CLOUDS;

  const macroDims = options?.macroDims ?? MACRO_FIELD_DIMS;
  const localDims = options?.localDims ?? LOCAL_FIELD_DIMS;
  const macroGrid = createGridBuffers(macroDims, MACRO_FIELD_BOUNDS_KPC);
  const localGrid = createGridBuffers(localDims, LOCAL_FIELD_BOUNDS_KPC);

  withEdenhoferHealpixSampler(paths.edenhofer1kpcPath, (sampler1kpc) => {
    populateEdenhoferForGrid(macroGrid, sampler1kpc, macroGrid.eden1Density, 1300);
    populateEdenhoferForGrid(localGrid, sampler1kpc, localGrid.eden1Density, 1300);
  });
  sourceDigestBitmask |= GALAXY_SOURCE_BIT_EDENHOFER_1KPC;

  withEdenhoferHealpixSampler(paths.edenhofer2kpcPath, (sampler2kpc) => {
    populateEdenhoferForGrid(macroGrid, sampler2kpc, macroGrid.eden2Density, 2050);
    populateEdenhoferForGrid(localGrid, sampler2kpc, localGrid.eden2Density, 2050);
  });
  sourceDigestBitmask |= GALAXY_SOURCE_BIT_EDENHOFER_2KPC;

  if (sourceDigestBitmask !== ALL_EMPIRICAL_GALAXY_SOURCES_MASK) {
    throw new Error(
      `Incomplete empirical galaxy synthesis: bitmask 0x${sourceDigestBitmask.toString(16)} !== 0x${ALL_EMPIRICAL_GALAXY_SOURCES_MASK.toString(16)}`,
    );
  }

  const datasets: EmpiricalDatasetsBundle = {
    vergely,
    oneill,
    cahlon,
    konietzka,
    zucker,
    redfield,
    gaiaGrid,
    reidMasers,
    mivilleClouds,
    andersonHii,
    chenClouds,
  };

  accumulateEmpiricalSplats(macroGrid, datasets);
  accumulateEmpiricalSplats(localGrid, datasets);

  const macroVoxels = synthesizeGridVoxels(macroGrid, datasets);
  const localVoxels = synthesizeGridVoxels(localGrid, datasets);

  const flags = GALAXY_FIELD_FLAG_SYMMETRIC_MIDPLANE | GALAXY_FIELD_FLAG_EMPIRICAL_INNER;

  const macroBuffer = encodeGalaxyField({
    flags,
    dims: macroDims,
    boundsKpc: MACRO_FIELD_BOUNDS_KPC,
    sourceDigestBitmask,
    voxels: macroVoxels,
  });

  const localBuffer = encodeGalaxyField({
    flags,
    dims: localDims,
    boundsKpc: LOCAL_FIELD_BOUNDS_KPC,
    sourceDigestBitmask,
    voxels: localVoxels,
  });

  return {
    macroBuffer,
    localBuffer,
    macroField: decodeGalaxyField(macroBuffer),
    localField: decodeGalaxyField(localBuffer),
    sourceDigestBitmask,
    empiricalCounts: {
      vergelyValidSightlines: vergely.validSightlineCount,
      vergelyNullSightlines: vergely.nullSightlineCount,
      oneillPixels: oneill.validPixelCount,
      cahlonClouds: cahlon.clouds.length,
      cahlonVoxels: cahlon.voxels.length,
      konietzkaModelPoints: konietzka.modelPoints.length,
      konietzkaCoClouds: konietzka.coClouds.length,
      zuckerComplexes: zucker.complexes.length,
      redfieldClicClouds: redfield.length,
      gaiaGridCells: gaiaGrid.cells.length,
      reidMasers: reidMasers.length,
      mivilleCoClouds: mivilleClouds.length,
      andersonHiiRegions: andersonHii.length,
      chenClouds: chenClouds.length,
    },
  };
}
