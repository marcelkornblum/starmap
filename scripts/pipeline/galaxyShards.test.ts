import {
  DEG_TO_RAD,
  GALAXY_CONFIDENCE_CONFIRMED,
} from '../../src/config/galacticConstants';
import { describe, expect, it } from 'vitest';
import type { GalacticStructureRecord } from '../../src/types/astroStructures';
import { isBulkGalacticStructureId } from './bulkIdPrefixes';
import {
  ALL_EMPIRICAL_GALAXY_SOURCES_MASK,
} from '../../src/utils/galaxyFieldCodec';
import {
  GalaxyHullKindCode,
  decodeGalaxyTile,
} from '../../src/utils/galaxyTileCodec';
import type { AndersonHiiRecord } from './surveys/anderson2014WiseHii';
import type { Cahlon2023Dataset } from './surveys/cahlon2023';
import type { ChenCloudRecord } from './surveys/chen2020Clouds';
import type { Konietzka2024Dataset } from './surveys/konietzka2024';
import type { MivilleCoCloudRecord } from './surveys/miville2017Co';
import type { ONeillLocalBubbleShell } from './surveys/oneill2024';
import type { RedfieldClicCloud } from './surveys/redfield2008';
import type { ReidMaserRecord } from './surveys/reid2019Masers';
import type { Zucker2020Dataset } from './surveys/zucker2020';
import {
  buildGalaxySpatialShards,
  consolidateGalacticAndIsmCatalog,
  deduplicateGalacticAndIsmCatalog,
  type EmpiricalStructureDatasets,
} from './galaxyShards';
import { healpixNestToGalacticLb, nsideToNpix } from './healpix';

function makeSyntheticONeillShell(nside = 32): ONeillLocalBubbleShell {
  const npix = nsideToNpix(nside);
  const dInnerPc = new Float32Array(npix);
  const dCenterPc = new Float32Array(npix);
  const dOuterPc = new Float32Array(npix);
  const thicknessPc = new Float32Array(npix);
  const nPeak = new Float32Array(npix);
  const aG = new Float32Array(npix);
  const xPc = new Float32Array(npix);
  const yPc = new Float32Array(npix);
  const zPc = new Float32Array(npix);
  const xInnerPc = new Float32Array(npix);
  const yInnerPc = new Float32Array(npix);
  const zInnerPc = new Float32Array(npix);
  const xOuterPc = new Float32Array(npix);
  const yOuterPc = new Float32Array(npix);
  const zOuterPc = new Float32Array(npix);
  const nx = new Float32Array(npix);
  const ny = new Float32Array(npix);
  const nz = new Float32Array(npix);

  let validPixelCount = 0;
  for (let p = 0; p < npix; p++) {
    const { lDeg, bDeg } = healpixNestToGalacticLb(nside, p);
    const bRad = bDeg * DEG_TO_RAD;
    const lRad = lDeg * DEG_TO_RAD;
    const ux = Math.cos(bRad) * Math.cos(lRad);
    const uy = Math.cos(bRad) * Math.sin(lRad);
    const uz = Math.sin(bRad);

    if (Math.abs(bDeg) >= 70) {
      dInnerPc[p] = Number.NaN;
      dCenterPc[p] = Number.NaN;
      dOuterPc[p] = Number.NaN;
      continue;
    }

    const rMid = 155 + 25 * Math.cos(2 * lRad) + 40 * Math.sin(bRad) * Math.sin(bRad);
    dInnerPc[p] = rMid - 20;
    dCenterPc[p] = rMid;
    dOuterPc[p] = rMid + 20;
    thicknessPc[p] = 40;
    nPeak[p] = 2.0;
    aG[p] = 0.05;
    xPc[p] = rMid * ux;
    yPc[p] = rMid * uy;
    zPc[p] = rMid * uz;
    xInnerPc[p] = (rMid - 20) * ux;
    yInnerPc[p] = (rMid - 20) * uy;
    zInnerPc[p] = (rMid - 20) * uz;
    xOuterPc[p] = (rMid + 20) * ux;
    yOuterPc[p] = (rMid + 20) * uy;
    zOuterPc[p] = (rMid + 20) * uz;
    nx[p] = ux;
    ny[p] = uy;
    nz[p] = uz;
    validPixelCount++;
  }

  return {
    nside,
    npix,
    dInnerPc,
    dCenterPc,
    dOuterPc,
    thicknessPc,
    nPeak,
    aG,
    xPc,
    yPc,
    zPc,
    xInnerPc,
    yInnerPc,
    zInnerPc,
    xOuterPc,
    yOuterPc,
    zOuterPc,
    nx,
    ny,
    nz,
    validPixelCount,
  };
}

function makeSyntheticCahlonDataset(cloudCount = 42): Cahlon2023Dataset {
  const clouds: Cahlon2023Dataset['clouds'][number][] = [];
  const voxels: Cahlon2023Dataset['voxels'][number][] = [];

  for (let i = 0; i < cloudCount; i++) {
    const cx = -300 + (i % 7) * 110;
    const cy = -280 + Math.floor(i / 7) * 110;
    const cz = ((i % 3) - 1) * 35;
    const dist = Math.hypot(cx, cy, cz);
    const lDeg = ((Math.atan2(cy, cx) / DEG_TO_RAD) + 360) % 360;
    const bDeg = dist > 0 ? Math.asin(cz / dist) / DEG_TO_RAD : 0;

    clouds.push({
      componentId: i + 1,
      cloud: String(i + 1),
      complex: i === 0 ? 'Taurus' : `CloudComplex${i}`,
      xPc: cx,
      yPc: cy,
      zPc: cz,
      lDeg,
      bDeg,
      distancePc: dist,
      density: 20,
      peakDensity: 80,
      massSolar: 5000,
      radiusPc: 18,
      surfaceAreaPc2: 3000,
      volumeExactPc3: 15000,
    });

    for (let dx = -1; dx <= 1; dx++) {
      for (let dy = -1; dy <= 1; dy++) {
        for (let dz = -1; dz <= 1; dz++) {
          if (dx * dx + dy * dy + dz * dz <= 2) {
            voxels.push({
              componentId: i + 1,
              xPc: cx + dx * 4.5,
              yPc: cy + dy * 4.5,
              zPc: cz + dz * 4.5,
              lDeg,
              bDeg,
              distancePc: dist,
            });
          }
        }
      }
    }
  }

  return { clouds, voxels };
}

function makeSyntheticKonietzkaDataset(): Konietzka2024Dataset {
  const modelPoints: Konietzka2024Dataset['modelPoints'][number][] = [];
  for (let i = 0; i <= 20; i++) {
    const t = i / 20;
    modelPoints.push({
      xPc: -350 + t * 900,
      yPc: -600 + t * 1200,
      zPc: 80 * Math.sin(t * Math.PI * 2),
      vzKms: 2.0 * Math.cos(t * Math.PI * 2),
    });
  }

  const coClouds: Konietzka2024Dataset['coClouds'][number][] = [
    {
      name: 'Orion A',
      xPc: -340,
      yPc: -190,
      zPc: -135,
      xSpreadPc: 24,
      ySpreadPc: 20,
      zSpreadPc: 14,
      lDeg: 209,
      bDeg: -19,
      distancePc: 412,
      vrKms: 8.5,
      vr16Kms: 6.5,
      vr84Kms: 10.5,
    },
    {
      name: 'Cepheus Far',
      xPc: -250,
      yPc: 820,
      zPc: 165,
      xSpreadPc: 42,
      ySpreadPc: 36,
      zSpreadPc: 22,
      lDeg: 107,
      bDeg: 11,
      distancePc: 873,
      vrKms: -3.2,
      vr16Kms: -5.0,
      vr84Kms: -1.4,
    },
  ];

  return { modelPoints, coClouds };
}

function makeSyntheticBaseDatasets(): EmpiricalStructureDatasets {
  const baseStructures: GalacticStructureRecord[] = [
    {
      id: 'local-bubble',
      name: 'Local Bubble (Local Hot Bubble / LHB)',
      type: 'InterstellarMedium',
      x: 20,
      y: 10,
      z: 20,
      dist: 30,
      radiusPc: 165,
      designations: ['Local Bubble', 'LHB'],
      description: 'Seed Local Bubble cavity.',
      confidence: 'confirmed',
    },
    {
      id: 'local-interstellar-cloud',
      name: 'Local Interstellar Cloud (LIC / Local Fluff)',
      type: 'InterstellarMedium',
      x: 0,
      y: 0.4,
      z: 0.1,
      dist: 0.41,
      radiusPc: 4.6,
      designations: ['Local Interstellar Cloud', 'LIC', 'Local Fluff'],
      description: 'Seed LIC cloud.',
      confidence: 'confirmed',
    },
    {
      id: 'coalsack-nebula',
      name: 'Coalsack Nebula',
      type: 'InterstellarMedium',
      x: 96.7,
      y: -151.8,
      z: 1.3,
      dist: 180,
      radiusPc: 15,
      designations: ['Coalsack Nebula', 'Caldwell 99'],
      description: 'Layer-referenced dark nebula.',
      confidence: 'confirmed',
    },
    {
      id: 'sagittarius-a-star',
      name: 'Sagittarius A* (Galactic Center)',
      type: 'DeepSkyLandmark',
      x: 8178,
      y: 0,
      z: 0,
      dist: 8178,
      radiusPc: 0.01,
      designations: ['Sgr A*'],
      description: 'Galactic centre SMBH.',
      confidence: 'confirmed',
    },
    {
      id: 'cluster-ngc-2516',
      name: 'NGC 2516',
      type: 'OpenCluster',
      x: -48,
      y: -405,
      z: -112,
      dist: 423,
      memberCount: 750,
      designations: ['NGC 2516'],
      description: 'Rich open cluster.',
      confidence: 'confirmed',
    },
    {
      id: 'carina-nebula',
      name: 'Carina Nebula (NGC 3372)',
      type: 'EmissionNebula',
      x: 760,
      y: -2382,
      z: -34,
      dist: 2500,
      radiusPc: 45,
      designations: ['Carina Nebula', 'NGC 3372'],
      description: 'Large diffuse emission nebula in Carina.',
      confidence: 'confirmed',
    },
  ];

  const cahlon = makeSyntheticCahlonDataset(42);
  // Cahlon cloud #0 is at (-300, -280, -35) with radius 18 pc
  const c0 = cahlon.clouds[0]!;

  const zucker: Zucker2020Dataset = {
    sightlines: [
      {
        name: 'Coalsack',
        lDeg: 302.5,
        bDeg: 0.4,
        d16Pc: 170,
        d50Pc: 180,
        d84Pc: 192,
        xPc: 96.7,
        yPc: -151.8,
        zPc: 1.3,
      },
      {
        name: 'Perseus',
        lDeg: 159.0,
        bDeg: -20.0,
        d16Pc: 270,
        d50Pc: 295,
        d84Pc: 320,
        xPc: -259,
        yPc: 99,
        zPc: -101,
      },
    ],
    complexes: [
      {
        name: 'Coalsack',
        sightlineCount: 1,
        lDeg: 302.5,
        bDeg: 0.4,
        distancePc: 180,
        xPc: 96.7,
        yPc: -151.8,
        zPc: 1.3,
        radiusPc: 15,
      },
      {
        name: 'Perseus',
        sightlineCount: 1,
        lDeg: 159.0,
        bDeg: -20.0,
        distancePc: 295,
        xPc: -259,
        yPc: 99,
        zPc: -101,
        radiusPc: 32,
      },
    ],
  };

  const redfield: RedfieldClicCloud[] = [
    {
      code: 'LIC',
      name: 'Local Interstellar Cloud (LIC)',
      v0Kms: 23.84,
      v0ErrKms: 0.9,
      l0Deg: 187.0,
      b0Deg: -16.4,
      centerLDeg: 187.0,
      centerBDeg: -16.4,
      distancePc: 4.4,
      distanceUpperLimitPc: 8.0,
      projectedAreaDeg2: 2500,
      solidAngleSr: 0.76,
      temperatureK: 7500,
      turbulentVelocityKms: 1.6,
      nSightlines: 79,
      chiSq: 1.2,
      positionGalacticPc: [-4.19, -0.51, -1.24],
      semiAxesPc: [2.8, 2.2, 2.2],
    },
    {
      code: 'G',
      name: 'G Cloud',
      v0Kms: 29.6,
      v0ErrKms: 1.1,
      l0Deg: 184.5,
      b0Deg: -20.5,
      centerLDeg: 184.5,
      centerBDeg: -20.5,
      distancePc: 2.8,
      distanceUpperLimitPc: 5.2,
      projectedAreaDeg2: 1200,
      solidAngleSr: 0.36,
      temperatureK: 5500,
      turbulentVelocityKms: 2.1,
      nSightlines: 21,
      chiSq: 1.0,
      positionGalacticPc: [-2.61, -0.21, -0.98],
      semiAxesPc: [1.8, 1.5, 1.5],
    },
  ];

  const chenClouds: ChenCloudRecord[] = [
    // Duplicate of Cahlon cloud #0 (same position within 0.35 * 18 = 6.3 pc) -> should merge into Cahlon mesh!
    {
      id: '1',
      lDeg: c0.lDeg,
      bDeg: c0.bDeg,
      radiusPc: 14,
      distancePc: c0.distancePc,
      distanceErrPc: 10,
      depthPc: 24,
      massSolar: 4200,
      xKpc: (c0.xPc + 2) / 1000,
      yKpc: c0.yPc / 1000,
      zKpc: c0.zPc / 1000,
      confidence: 'confirmed',
    },
    // Distinct Chen cloud far from any Cahlon/Zucker/Konietzka cloud -> survives!
    {
      id: '2',
      lDeg: 90,
      bDeg: 0,
      radiusPc: 30,
      distancePc: 1450,
      distanceErrPc: 40,
      depthPc: 70,
      massSolar: 25_000,
      xKpc: 0.0,
      yKpc: 1.45,
      zKpc: 0.0,
      confidence: 'confirmed',
    },
  ];

  const mivilleClouds: MivilleCoCloudRecord[] = [
    // Duplicate of Zucker 'Perseus' complex (within 0.35 * 32 = 11.2 pc) -> should merge into Zucker!
    {
      cloudId: '101',
      lDeg: 159.0,
      bDeg: -20.0,
      thetaDeg: 25,
      vCentKms: 4.5,
      rMaxDeg: 3.5,
      rMinDeg: 2.0,
      rAngDeg: 2.6,
      rGalKpc: 8.4,
      infFlag: 0,
      distanceKpc: 0.295,
      radiusPc: 20,
      massSolar: 18_000,
      xKpc: -0.258,
      yKpc: 0.100,
      zKpc: -0.101,
      confidence: 'candidate',
    },
    // Two velocity-distinct Miville clouds at the same XYZ -> MUST stay distinct (same survey!)
    {
      cloudId: '202',
      lDeg: 30.5,
      bDeg: 0.1,
      thetaDeg: 40,
      vCentKms: 45,
      rMaxDeg: 0.8,
      rMinDeg: 0.4,
      rAngDeg: 0.56,
      rGalKpc: 4.6,
      infFlag: 0,
      distanceKpc: 5.2,
      radiusPc: 65,
      massSolar: 650_000, // >= 5e5 -> LOD 0 prominence!
      xKpc: 4.48,
      yKpc: 2.64,
      zKpc: 0.01,
      confidence: 'candidate',
    },
    {
      cloudId: '203',
      lDeg: 30.5,
      bDeg: 0.1,
      thetaDeg: -15,
      vCentKms: 92,
      rMaxDeg: 0.5,
      rMinDeg: 0.3,
      rAngDeg: 0.39,
      rGalKpc: 4.6,
      infFlag: 0,
      distanceKpc: 5.2,
      radiusPc: 45,
      massSolar: 140_000, // < 5e5, 25 <= r < 150 -> LOD 1!
      xKpc: 4.48,
      yKpc: 2.64,
      zKpc: 0.01,
      confidence: 'candidate',
    },
  ];

  const andersonHii: AndersonHiiRecord[] = [
    // H II region coincident with Miville #202 (different physical class!) -> MUST stay distinct!
    {
      wiseName: 'G030.500+00.100',
      catalogClass: 'K',
      hiiName: 'W43 North',
      commonName: 'W43',
      lDeg: 30.5,
      bDeg: 0.1,
      radiusArcsec: 300,
      distanceKpc: 5.2,
      distanceErrKpc: 0.3,
      distanceMethod: 'P',
      vlsrKms: 45,
      radiusPc: 7.56, // < 25 -> LOD 2!
      xKpc: 4.48,
      yKpc: 2.64,
      zKpc: 0.01,
      confidence: 'confirmed',
    },
    // Distant large H II region >= 150 pc radius -> LOD 0!
    {
      wiseName: 'G291.600-00.500',
      catalogClass: 'K',
      hiiName: 'NGC 3603 Superbubble',
      commonName: '',
      lDeg: 291.6,
      bDeg: -0.5,
      radiusArcsec: 4800,
      distanceKpc: 7.0,
      distanceErrKpc: 1.8,
      distanceMethod: 'K',
      vlsrKms: 14,
      radiusPc: 162.9,
      xKpc: 2.57,
      yKpc: -6.51,
      zKpc: -0.06,
      confidence: 'candidate',
    },
  ];

  const reidMasers: ReidMaserRecord[] = [
    {
      name: 'G049.48-00.36',
      otherName: 'W51',
      raHours: 19.394,
      decDeg: 14.518,
      parallaxMas: 0.185,
      parallaxErrMas: 0.012,
      distanceKpc: 5.405,
      xKpc: 3.51,
      yKpc: 4.11,
      zKpc: -0.03,
      vlsrKms: 58,
      arm: 'Sgr',
      confidence: 'confirmed',
    },
  ];

  return {
    baseStructures,
    oneill: makeSyntheticONeillShell(32),
    cahlon,
    konietzka: makeSyntheticKonietzkaDataset(),
    zucker,
    redfield,
    reidMasers,
    chenClouds,
    mivilleClouds,
    andersonHii,
    layerReferencedIds: new Set(['coalsack-nebula', 'sagittarius-a-star']),
  };
}

describe('galaxyShards', () => {
  it('reconciles O Neill Local Bubble and Redfield CLICs, enforces deduplication precedence, and keeps H II vs GMC and same-survey clouds distinct', () => {
    const datasets = makeSyntheticBaseDatasets();
    const consolidated = deduplicateGalacticAndIsmCatalog(datasets);

    // Strictly ONE 'local-bubble' entity carrying >= 1,000-triangle shell mesh
    const localBubbles = consolidated.structures.filter((s) => s.id === 'local-bubble');
    expect(localBubbles).toHaveLength(1);
    expect(consolidated.counts.localBubbleTriangles).toBeGreaterThanOrEqual(1000);
    const lbHull = consolidated.hulls.find((h) => h.entityId === 'local-bubble');
    expect(lbHull?.mesh).toBeDefined();
    expect(lbHull!.mesh!.indices.length / 3).toBeGreaterThanOrEqual(1000);

    // Seed 'local-interstellar-cloud' reconciles cleanly into 'clic-lic' with seed designations preserved
    expect(consolidated.structures.some((s) => s.id === 'local-interstellar-cloud')).toBe(false);
    const clicLic = consolidated.structures.find((s) => s.id === 'clic-lic');
    expect(clicLic).toBeDefined();
    expect(clicLic!.designations).toContain('Local Fluff');
    expect(clicLic!.designations).toContain('LIC');
    const clicHull = consolidated.hulls.find((h) => h.entityId === 'clic-lic');
    expect(clicHull?.ellipsoid?.kindCode).toBe(GalaxyHullKindCode.LocalIsmCloud);

    // Layer-referenced seed 'coalsack-nebula' preserves canonical ID, name, and description while adopting Zucker ellipsoid
    const coalsack = consolidated.structures.find((s) => s.id === 'coalsack-nebula');
    expect(coalsack).toBeDefined();
    expect(coalsack!.name).toBe('Coalsack Nebula');
    expect(consolidated.structures.some((s) => s.id === 'zucker-coalsack')).toBe(false);
    const coalsackHull = consolidated.hulls.find((h) => h.entityId === 'coalsack-nebula');
    expect(coalsackHull?.ellipsoid).toBeDefined();
    expect(coalsackHull?.ellipsoid?.name).toBe('Coalsack Nebula');

    // Two distinct layer-referenced entities within dedup distance MUST NOT merge
    const dualLayerDatasets = makeSyntheticBaseDatasets();
    const firstCluster = dualLayerDatasets.baseStructures.find((s) => s.id === 'cluster-ngc-2516')!;
    const layerDupDatasets: EmpiricalStructureDatasets = {
      ...dualLayerDatasets,
      baseStructures: [
        ...dualLayerDatasets.baseStructures,
        {
          id: 'layer-cluster-twin',
          name: 'Layer Cluster Twin',
          type: 'OpenCluster',
          x: firstCluster.x + 0.2,
          y: firstCluster.y,
          z: firstCluster.z,
          dist: firstCluster.dist,
          radiusPc: 12,
          designations: ['Layer Twin'],
          description: 'Distinct layer-referenced twin cluster.',
          confidence: 'confirmed',
        },
        {
          id: 'layer-pulsar-seed',
          name: 'Seed Pulsar Alpha',
          type: 'Pulsar',
          x: 500,
          y: 250,
          z: 10,
          dist: Math.hypot(500, 250, 10),
          designations: ['PSR Seed Alpha'],
          description: 'Seed pulsar without radius.',
          confidence: 'confirmed',
        },
        {
          id: 'pulsar-atnf-alpha',
          name: 'PSR J0500+0250',
          type: 'Pulsar',
          x: 500.5,
          y: 250.2,
          z: 10,
          dist: Math.hypot(500.5, 250.2, 10),
          designations: ['J0500+0250'],
          description: 'ATNF duplicate pulsar without radius.',
          confidence: 'confirmed',
        },
      ],
      layerReferencedIds: new Set([
        'coalsack-nebula',
        'sagittarius-a-star',
        'carina-nebula',
        'cluster-ngc-2516',
        'layer-cluster-twin',
      ]),
    };
    // Add a coincident non-seed cluster from baseStructures vs OpenNGC? Both layer-referenced twins have distinct sourceSurveys:
    // Wait: cluster-ngc-2516 is bulk ('layer3'), while layer-cluster-twin is non-bulk ('seed'), so sourceSurveys differ!
    const dualLayerConsolidated = deduplicateGalacticAndIsmCatalog(layerDupDatasets);
    expect(dualLayerConsolidated.structures.some((s) => s.id === 'cluster-ngc-2516')).toBe(true);
    expect(dualLayerConsolidated.structures.some((s) => s.id === 'layer-cluster-twin')).toBe(true);

    // Point pulsars (characteristicRadiusPc = 0) participate in cross-survey dedup without emitting giant spheres
    expect(dualLayerConsolidated.structures.some((s) => s.id === 'layer-pulsar-seed')).toBe(true);
    expect(dualLayerConsolidated.structures.some((s) => s.id === 'pulsar-atnf-alpha')).toBe(false);
    const mergedPulsar = dualLayerConsolidated.structures.find((s) => s.id === 'layer-pulsar-seed');
    expect(mergedPulsar?.designations).toContain('J0500+0250');
    expect(dualLayerConsolidated.hulls.some((h) => h.entityId === 'layer-pulsar-seed')).toBe(false);

    // Cahlon >= 40 3D meshes and duplicate Chen #1 merged into Cahlon mesh #1 (retaining Chen alias)
    expect(consolidated.counts.cahlonMeshes).toBe(42);
    expect(consolidated.structures.some((s) => s.id === 'cloud-chen-1')).toBe(false);
    expect(consolidated.structures.some((s) => s.id === 'cloud-chen-2')).toBe(true);
    const firstCahlon = consolidated.structures.find((s) => s.id === 'cloud-cahlon-taurus-1');
    expect(firstCahlon).toBeDefined();
    expect(firstCahlon!.designations.some((d) => d.includes('Chen'))).toBe(true);

    // Miville #101 merged into Zucker 'zucker-perseus' (keeping Zucker higher-precedence ellipsoid)
    expect(consolidated.structures.some((s) => s.id === 'co-miville-101')).toBe(false);
    const perseus = consolidated.structures.find((s) => s.id === 'zucker-perseus');
    expect(perseus).toBeDefined();
    expect(perseus!.designations.some((d) => d.includes('MD17 #101'))).toBe(true);

    // Same-survey velocity-distinct Miville #202 and #203 remain distinct, and overlapping WISE H II remains distinct
    expect(consolidated.structures.some((s) => s.id === 'co-miville-202')).toBe(true);
    expect(consolidated.structures.some((s) => s.id === 'co-miville-203')).toBe(true);
    expect(consolidated.structures.some((s) => s.id === 'hii-wise-g030-500-00-100')).toBe(true);

    // Radcliffe Wave spine mesh + constituent CO clouds exist
    expect(consolidated.structures.some((s) => s.id === 'radcliffe-wave')).toBe(true);
    expect(consolidated.structures.some((s) => s.id === 'radcliffe-orion-a')).toBe(true);
    expect(consolidated.structures.some((s) => s.id === 'maser-reid-g049-48-00-36')).toBe(true);

    // Every bulk-generated ID carries a recognised BULK_GALACTIC_STRUCTURE_PREFIXES prefix
    const allowedNonBulkSeedIds = new Set(['local-bubble', 'coalsack-nebula', 'sagittarius-a-star', 'radcliffe-wave', 'carina-nebula']);
    for (const s of consolidated.structures) {
      if (!allowedNonBulkSeedIds.has(s.id)) {
        expect(isBulkGalacticStructureId(s.id), `Unexpected non-prefixed ID "${s.id}"`).toBe(true);
      }
    }
  }, 20_000);

  it('partitions hulls purely by size/prominence across LOD 0 (4000 pc), LOD 1 (1000 pc), and LOD 2 (250 pc) with GTIL v2 round-trip and enclosing AABBs', () => {
    const datasets = makeSyntheticBaseDatasets();
    const consolidated = deduplicateGalacticAndIsmCatalog(datasets);

    const { manifest, tileBuffers } = buildGalaxySpatialShards({
      hulls: consolidated.hulls,
      totalEntities: consolidated.structures.length,
      sourceDigestBitmask: ALL_EMPIRICAL_GALAXY_SOURCES_MASK,
      generatedAt: '2026-01-01T00:00:00.000Z',
    });

    expect(manifest.v).toBe(2);
    expect(manifest.generatedAt).toBe('2026-01-01T00:00:00.000Z');
    expect(manifest.sourceDigestBitmask).toBe(ALL_EMPIRICAL_GALAXY_SOURCES_MASK);
    expect(manifest.totalEntities).toBe(consolidated.structures.length);
    expect(manifest.tiles.length).toBeGreaterThan(0);

    const lod0Payloads = [];
    const lod1Payloads = [];
    const lod2Payloads = [];

    for (const descriptor of manifest.tiles) {
      const bytes = tileBuffers.get(descriptor.logicalPath);
      expect(bytes).toBeDefined();
      expect(bytes!.byteLength).toBe(descriptor.byteLength);

      const decoded = decodeGalaxyTile(bytes!);
      expect(decoded.version).toBe(3);
      expect(decoded.lod).toBe(descriptor.lod);
      expect(decoded.sourceDigestBitmask).toBe(ALL_EMPIRICAL_GALAXY_SOURCES_MASK);
      expect(decoded.meshes.length).toBe(descriptor.meshCount);
      expect(decoded.ellipsoids.length).toBe(descriptor.ellipsoidCount);

      const [xMin, yMin, zMin, xMax, yMax, zMax] = descriptor.bounds;
      expect(xMin).toBeLessThan(xMax);
      expect(yMin).toBeLessThan(yMax);
      expect(zMin).toBeLessThan(zMax);

      // Every mesh vertex must lie inside tile bounds (pc)
      for (const mesh of decoded.meshes) {
        for (let i = 0; i < mesh.positions.length; i += 3) {
          expect(mesh.positions[i]!).toBeGreaterThanOrEqual(xMin - 0.1);
          expect(mesh.positions[i]!).toBeLessThanOrEqual(xMax + 0.1);
          expect(mesh.positions[i + 1]!).toBeGreaterThanOrEqual(yMin - 0.1);
          expect(mesh.positions[i + 1]!).toBeLessThanOrEqual(yMax + 0.1);
          expect(mesh.positions[i + 2]!).toBeGreaterThanOrEqual(zMin - 0.1);
          expect(mesh.positions[i + 2]!).toBeLessThanOrEqual(zMax + 0.1);
        }
      }

      if (descriptor.lod === 0) lod0Payloads.push(decoded);
      if (descriptor.lod === 1) lod1Payloads.push(decoded);
      if (descriptor.lod === 2) lod2Payloads.push(decoded);
    }

    const lod0Ids = new Set(lod0Payloads.flatMap((p) => [...p.meshes, ...p.ellipsoids].map((e) => e.entityId)));
    const lod1Ids = new Set(lod1Payloads.flatMap((p) => [...p.meshes, ...p.ellipsoids].map((e) => e.entityId)));
    const lod2Ids = new Set(lod2Payloads.flatMap((p) => [...p.meshes, ...p.ellipsoids].map((e) => e.entityId)));

    // LOD 0: >= 150 pc, massSolar >= 5e5, or memberCount >= 10k / (>= 400 and >= 25 pc)
    expect(lod0Ids.has('local-bubble')).toBe(true);
    expect(lod0Ids.has('radcliffe-wave')).toBe(true);
    expect(lod0Ids.has('co-miville-202')).toBe(true);
    expect(lod0Ids.has('hii-wise-g291-600-00-500')).toBe(true);

    // LOD 1: 25 <= r < 150 pc (and not LOD 0)
    expect(lod1Ids.has('co-miville-203')).toBe(true);
    expect(lod1Ids.has('cloud-chen-2')).toBe(true);
    expect(lod1Ids.has('zucker-perseus')).toBe(true);
    expect(lod1Ids.has('radcliffe-cepheus-far')).toBe(true);

    // LOD 2: strictly r < 25 pc (and not LOD 0); local-bubble stays in LOD 0 only
    expect(lod2Ids.has('local-bubble')).toBe(false);
    expect(lod2Ids.has('clic-lic')).toBe(true);
    expect(lod2Ids.has('cloud-cahlon-taurus-1')).toBe(true);
    expect(lod2Ids.has('radcliffe-orion-a')).toBe(true);
    expect(lod2Ids.has('hii-wise-g030-500-00-100')).toBe(true);

    // Tightened memberCount LOD 0 promotion: < 25 pc bulk open clusters with >= 400 members stay in LOD 2,
    // while >= 10,000 members or >= 400 members with >= 25 pc promote to LOD 0.
    const makeHull = (entityId: string, radiusPc: number, memberCount: number) => ({
      entityId,
      characteristicRadiusPc: radiusPc,
      center: [2500, 0, 0] as const,
      isCanonicalSeed: false,
      memberCount,
      ellipsoid: {
        entityId,
        name: entityId,
        kindCode: GalaxyHullKindCode.StellarCluster,
        confidenceCode: GALAXY_CONFIDENCE_CONFIRMED,
        reticleType: 'stellar-cluster' as const,
        isLandmark: false,
        isRenderEligible: false,
        characteristicRadiusPc: radiusPc,
        center: [2500, 0, 0] as const,
        semiAxes: [radiusPc, radiusPc, radiusPc] as const,
        quaternion: [0, 0, 0, 1] as const,
      },
    });
    const clusterShards = buildGalaxySpatialShards({
      hulls: [
        makeHull('cluster-small-rich', 8, 750),
        makeHull('cluster-mid-rich', 30, 500),
        makeHull('globular-massive-compact', 18, 12_000),
      ],
      totalEntities: 3,
      sourceDigestBitmask: ALL_EMPIRICAL_GALAXY_SOURCES_MASK,
      generatedAt: '2026-01-01T00:00:00.000Z',
    });
    const clusterIdsByLod = new Map<number, Set<string>>([
      [0, new Set()],
      [1, new Set()],
      [2, new Set()],
    ]);
    for (const tile of clusterShards.manifest.tiles) {
      const dec = decodeGalaxyTile(clusterShards.tileBuffers.get(tile.logicalPath)!);
      for (const ell of dec.ellipsoids) clusterIdsByLod.get(tile.lod)?.add(ell.entityId);
    }
    expect(clusterIdsByLod.get(0)?.has('cluster-small-rich')).toBe(false);
    expect(clusterIdsByLod.get(2)?.has('cluster-small-rich')).toBe(true);
    expect(clusterIdsByLod.get(0)?.has('cluster-mid-rich')).toBe(true);
    expect(clusterIdsByLod.get(0)?.has('globular-massive-compact')).toBe(true);

    // Small canonical seeds (< 150 pc) route strictly by size (no LOD 0 override)
    const makeSeedHull = (entityId: string, radiusPc: number) => ({
      entityId,
      characteristicRadiusPc: radiusPc,
      center: [100, -100, 10] as const,
      isCanonicalSeed: true,
      ellipsoid: {
        entityId,
        name: entityId,
        kindCode: GalaxyHullKindCode.MolecularCloud,
        confidenceCode: GALAXY_CONFIDENCE_CONFIRMED,
        reticleType: 'ism' as const,
        isLandmark: true,
        isRenderEligible: true,
        characteristicRadiusPc: radiusPc,
        center: [100, -100, 10] as const,
        semiAxes: [radiusPc, radiusPc, radiusPc] as const,
        quaternion: [0, 0, 0, 1] as const,
      },
    });
    const seedShards = buildGalaxySpatialShards({
      hulls: [
        makeSeedHull('taurus-molecular-cloud', 16),
        makeSeedHull('coalsack-nebula', 15),
        makeSeedHull('orion-nebula', 3.7),
        makeSeedHull('carina-nebula', 45),
      ],
      totalEntities: 4,
      sourceDigestBitmask: ALL_EMPIRICAL_GALAXY_SOURCES_MASK,
      generatedAt: '2026-01-01T00:00:00.000Z',
    });
    const seedIdsByLod = new Map<number, Set<string>>([
      [0, new Set()],
      [1, new Set()],
      [2, new Set()],
    ]);
    for (const tile of seedShards.manifest.tiles) {
      const dec = decodeGalaxyTile(seedShards.tileBuffers.get(tile.logicalPath)!);
      for (const ell of dec.ellipsoids) seedIdsByLod.get(tile.lod)?.add(ell.entityId);
    }
    expect(seedIdsByLod.get(0)?.size).toBe(0);
    expect(seedIdsByLod.get(1)?.has('carina-nebula')).toBe(true);
    expect(seedIdsByLod.get(2)?.has('taurus-molecular-cloud')).toBe(true);
    expect(seedIdsByLod.get(2)?.has('coalsack-nebula')).toBe(true);
    expect(seedIdsByLod.get(2)?.has('orion-nebula')).toBe(true);

    // Local ISM clouds (clic-lic, clic-g) and Rho Ophiuchi (merged into zucker-ophiuchus-l1688) land in LOD 2
    const localIsmDatasets = makeSyntheticBaseDatasets();
    const localConsolidated = deduplicateGalacticAndIsmCatalog({
      ...localIsmDatasets,
      baseStructures: [
        ...localIsmDatasets.baseStructures,
        {
          id: 'g-cloud',
          name: 'G-Cloud (Galactic Center Cloud)',
          type: 'InterstellarMedium',
          x: 1.3,
          y: -1.2,
          z: 0,
          dist: 1.8,
          radiusPc: 3.5,
          designations: ['G-Cloud', 'CLIC G-Cloud'],
          description: 'Seed G-Cloud.',
          confidence: 'confirmed',
        },
        {
          id: 'rho-ophiuchi-cloud',
          name: 'Rho Ophiuchi Cloud Complex',
          type: 'InterstellarMedium',
          x: 131.3,
          y: -15.3,
          z: 38.9,
          dist: 138,
          radiusPc: 14,
          designations: ['Rho Ophiuchi', 'Lynds 1688'],
          description: 'Seed Rho Ophiuchi.',
          confidence: 'confirmed',
        },
      ],
      redfield: [
        ...localIsmDatasets.redfield,
        {
          code: 'G',
          name: 'G Cloud',
          v0Kms: 29.6,
          v0ErrKms: 1.1,
          l0Deg: 184.5,
          b0Deg: -20.6,
          centerLDeg: 315,
          centerBDeg: 0,
          distancePc: 0.72,
          distanceUpperLimitPc: 1.3,
          projectedAreaDeg2: 8230,
          solidAngleSr: 2.5,
          temperatureK: 5500,
          turbulentVelocityKms: 2.2,
          nSightlines: 21,
          chiSq: 1.3,
          positionGalacticPc: [0.51, -0.51, 0],
          semiAxesPc: [0.6, 0.75, 0.75],
        },
      ],
      zucker: {
        ...localIsmDatasets.zucker,
        complexes: [
          ...localIsmDatasets.zucker.complexes,
          {
            name: 'Ophiuchus_L1688',
            lDeg: 353,
            bDeg: 16.5,
            distancePc: 138,
            radiusPc: 12,
            xPc: 132,
            yPc: -15,
            zPc: 39,
            sightlineCount: 6,
          },
        ],
      },
    });
    const localShards = buildGalaxySpatialShards({
      hulls: localConsolidated.hulls,
      totalEntities: localConsolidated.structures.length,
      sourceDigestBitmask: ALL_EMPIRICAL_GALAXY_SOURCES_MASK,
      generatedAt: '2026-01-01T00:00:00.000Z',
    });
    const localLod2Ids = new Set<string>();
    for (const tile of localShards.manifest.tiles) {
      if (tile.lod !== 2) continue;
      const dec = decodeGalaxyTile(localShards.tileBuffers.get(tile.logicalPath)!);
      for (const ell of dec.ellipsoids) localLod2Ids.add(ell.entityId);
    }
    expect(localLod2Ids.has('clic-lic')).toBe(true);
    expect(localLod2Ids.has('clic-g')).toBe(true);
    expect(localLod2Ids.has('zucker-ophiuchus-l1688')).toBe(true);
    const ophRecord = localConsolidated.structures.find((s) => s.id === 'zucker-ophiuchus-l1688');
    expect(ophRecord?.designations).toContain('Rho Ophiuchi');
  }, 20_000);

  it('hard-fails empirical assertions if missing raw files or counts fall below anti-fabrication thresholds', () => {
    expect(() =>
      consolidateGalacticAndIsmCatalog({
        empiricalPaths: { oneillLocalBubblePath: '/nonexistent/oneill.fits' },
        enforceEmpiricalAssertions: true,
      }),
    ).toThrow();
  });

  it('populates sourceCitation, semiAxesPc, distanceSigmaPc, vlsrKms, and massSolar across consolidated survey records', () => {
    const datasets = makeSyntheticBaseDatasets();
    const extraBase: EmpiricalStructureDatasets = {
      ...datasets,
      baseStructures: [
        ...datasets.baseStructures,
        {
          id: 'globular-ngc-5139',
          name: 'NGC 5139 (Omega Centauri)',
          type: 'GlobularCluster',
          x: 3100,
          y: -3800,
          z: 1300,
          dist: 5200,
          radiusPc: 70,
          designations: ['NGC 5139'],
          description: 'Massive globular cluster.',
          confidence: 'confirmed',
        },
        {
          id: 'pulsar-j0437-4715',
          name: 'PSR J0437-4715',
          type: 'Pulsar',
          x: -78,
          y: -115,
          z: -95,
          dist: 156,
          designations: ['J0437-4715'],
          description: 'Millisecond pulsar.',
          confidence: 'confirmed',
        },
        {
          id: 'snr-vela',
          name: 'Vela SNR',
          type: 'SupernovaRemnant',
          x: -40,
          y: -250,
          z: -12,
          dist: 253,
          radiusPc: 18,
          designations: ['Vela SNR'],
          description: 'Supernova remnant.',
          confidence: 'confirmed',
        },
        {
          id: 'pne-ngc-7293',
          name: 'NGC 7293',
          type: 'PlanetaryNebula',
          x: 110,
          y: 35,
          z: -165,
          dist: 201,
          radiusPc: 0.9,
          designations: ['Helix Nebula'],
          description: 'Planetary nebula.',
          confidence: 'confirmed',
        },
        {
          id: 'ngc-2244',
          name: 'NGC 2244',
          type: 'OpenCluster',
          x: -1350,
          y: -520,
          z: -55,
          dist: 1450,
          radiusPc: 10,
          designations: ['NGC 2244'],
          description: 'Open cluster.',
          confidence: 'confirmed',
        },
      ],
    };

    const consolidated = deduplicateGalacticAndIsmCatalog(extraBase);
    const byId = new Map(consolidated.structures.map((s) => [s.id, s]));

    expect(byId.get('local-bubble')?.sourceCitation).toBe("O'Neill et al. (2024, ApJ)");
    expect(byId.get('clic-lic')?.sourceCitation).toBe('Redfield & Linsky (2008, ApJ)');
    expect(byId.get('clic-lic')?.semiAxesPc).toEqual([2.8, 2.2, 2.2]);
    expect(byId.get('clic-lic')?.vlsrKms).toBe(23.84);

    expect(byId.get('cluster-ngc-2516')?.sourceCitation).toBe('Cantat-Gaudin et al. (2020, A&A)');
    expect(byId.get('globular-ngc-5139')?.sourceCitation).toBe('Harris (2010)');
    expect(byId.get('pulsar-j0437-4715')?.sourceCitation).toBe(
      'ATNF Pulsar Catalogue (Manchester et al. 2005)',
    );
    expect(byId.get('snr-vela')?.sourceCitation).toBe('Green (2019) SNR Catalogue');
    expect(byId.get('pne-ngc-7293')?.sourceCitation).toBe('HASH / Strasbourg-ESO Planetary Nebulae');
    expect(byId.get('ngc-2244')?.sourceCitation).toBe('OpenNGC');
    expect(byId.get('sagittarius-a-star')?.sourceCitation).toBe('IAU / SIMBAD Canonical Reference');

    expect(byId.get('cloud-cahlon-taurus-1')?.sourceCitation).toBe('Cahlon et al. (2023, ApJ)');
    expect(byId.get('cloud-cahlon-taurus-1')?.massSolar).toBe(5000);

    expect(byId.get('radcliffe-wave')?.sourceCitation).toBe('Konietzka et al. (2024, Nature)');
    expect(byId.get('radcliffe-orion-a')?.sourceCitation).toBe('Konietzka et al. (2024, Nature)');
    expect(byId.get('radcliffe-orion-a')?.semiAxesPc).toEqual([24, 20, 14]);
    expect(byId.get('radcliffe-orion-a')?.vlsrKms).toBe(8.5);

    expect(byId.get('zucker-perseus')?.sourceCitation).toBe('Zucker et al. (2020, A&A)');
    expect(byId.get('zucker-perseus')?.semiAxesPc).toEqual([25, 32, 24]);
    expect(byId.get('zucker-perseus')?.distanceSigmaPc).toBe(25);

    expect(byId.get('cloud-chen-2')?.sourceCitation).toBe('Chen et al. (2020, MNRAS)');
    expect(byId.get('cloud-chen-2')?.semiAxesPc).toEqual([35, 30, 30]);
    expect(byId.get('cloud-chen-2')?.distanceSigmaPc).toBe(40);
    expect(byId.get('cloud-chen-2')?.massSolar).toBe(25000);

    expect(byId.get('maser-reid-g049-48-00-36')?.sourceCitation).toBe('Reid et al. (2019, ApJ)');
    expect(byId.get('maser-reid-g049-48-00-36')?.vlsrKms).toBe(58);
    expect(byId.get('maser-reid-g049-48-00-36')?.distanceSigmaPc).toBeCloseTo(350.59, 1);

    expect(byId.get('co-miville-202')?.sourceCitation).toBe('Miville-Deschênes et al. (2017, ApJ)');
    expect(byId.get('co-miville-202')?.vlsrKms).toBe(45);
    expect(byId.get('co-miville-202')?.massSolar).toBe(650000);
    expect(byId.get('co-miville-202')?.semiAxesPc?.length).toBe(3);

    expect(byId.get('hii-wise-g030-500-00-100')?.sourceCitation).toBe('Anderson et al. (2014, ApJS)');
    expect(byId.get('hii-wise-g030-500-00-100')?.semiAxesPc).toEqual([7.56, 7.56, 7.56]);
    expect(byId.get('hii-wise-g030-500-00-100')?.distanceSigmaPc).toBe(300);
    expect(byId.get('hii-wise-g030-500-00-100')?.vlsrKms).toBe(45);
  }, 20_000);

  it('propagates isLandmark and reticleType when a layer-referenced seed merges into a higher-precedence survey hull', () => {
    const datasets = makeSyntheticBaseDatasets();
    const firstCloud = datasets.cahlon.clouds[0]!;
    const merged = deduplicateGalacticAndIsmCatalog({
      ...datasets,
      baseStructures: [
        ...datasets.baseStructures,
        {
          id: 'curated-cloud-landmark',
          name: 'Curated Cloud Landmark',
          type: 'InterstellarMedium',
          x: firstCloud.xPc,
          y: firstCloud.yPc,
          z: firstCloud.zPc,
          dist: Math.hypot(firstCloud.xPc, firstCloud.yPc, firstCloud.zPc),
          radiusPc: firstCloud.radiusPc,
          designations: ['CCL'],
          description: 'Curated landmark coincident with a Cahlon cloud mesh.',
          confidence: 'confirmed',
          isLandmark: true,
          reticleType: 'barycentre',
        },
      ],
      layerReferencedIds: new Set(['curated-cloud-landmark']),
    });

    const record = merged.structures.find((s) => s.id === 'curated-cloud-landmark');
    const hull = merged.hulls.find((h) => h.entityId === 'curated-cloud-landmark');
    expect(merged.structures.some((s) => s.id === 'cloud-cahlon-taurus-1')).toBe(false);
    expect(record?.isLandmark).toBe(true);
    expect(record?.reticleType).toBe('barycentre');
    expect(hull?.mesh?.isLandmark).toBe(true);
    expect(hull?.mesh?.reticleType).toBe('barycentre');
  });
});
