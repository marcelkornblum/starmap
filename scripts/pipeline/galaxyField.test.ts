import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import type { GalacticStructureRecord } from '../../src/types/astroStructures';
import type {
  GalaxyFieldSample,
  GalaxyRegionsCatalog,
} from '../../src/types/galaxyField';
import {
  GALAXY_FIELD_MAGIC,
  GALAXY_FIELD_VERSION,
  decodeGalaxyField,
  extractMidplaneSlice,
  sampleGalaxyFieldTrilinear,
} from '../../src/utils/galaxyFieldCodec';
import { buildFixtureData } from '../build-fixture-data';
import { computeContentHash8, type DataManifestFile } from './dataManifestWriter';
import { createSyntheticFitsCube3D, parseFitsCube3D } from './fitsCubeReader';
import {
  GALAXY_DISC_GRID_SPEC,
  GALAXY_FIXTURE_DISC_GRID_SPEC,
  GALAXY_FIXTURE_LOCAL_CAVITY_GRID_SPEC,
  GALAXY_LOCAL_CAVITY_GRID_SPEC,
  buildGalaxyRegionsCatalog,
  computeCatalogKernelSigmas,
  cubeEdgeWeight,
  evaluateGalacticWarpZ,
  evaluateGalaxyFieldPoint,
  generateGalaxyField,
  loadEmpiricalGalaxyInputs,
  loadGalaxyRegionsSeed,
  normaliseDustExtinctionSignal,
  prepareGalaxyFieldEvaluator,
  splatEmpiricalCatalogsToGrid,
  writeGalaxyFieldArtifacts,
  type EmpiricalGalaxyInputs,
  type GalaxyRegionsSeed,
} from './galaxyField';

const tempDirs: string[] = [];

function makeTempDir(prefix: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir && fs.existsSync(dir)) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }
});

function makeSyntheticSeed(overrides: Partial<GalaxyRegionsSeed> = {}): GalaxyRegionsSeed {
  const base = loadGalaxyRegionsSeed();
  return {
    ...base,
    ...overrides,
  };
}

describe('galaxyField grid specifications', () => {
  it('defines canonical production and fixture dual-LOD grid specs with matching physical kpc bounds', () => {
    expect(GALAXY_DISC_GRID_SPEC).toEqual({
      nx: 256,
      ny: 256,
      nz: 24,
      boundsMin: [-10, -19, -1.5],
      boundsMax: [26.5, 19, 1.5],
    });
    expect(GALAXY_LOCAL_CAVITY_GRID_SPEC).toEqual({
      nx: 128,
      ny: 128,
      nz: 32,
      boundsMin: [-2.0, -2.0, -0.8],
      boundsMax: [2.0, 2.0, 0.8],
    });
    expect(GALAXY_FIXTURE_DISC_GRID_SPEC).toEqual({
      nx: 32,
      ny: 32,
      nz: 8,
      boundsMin: [-10, -19, -1.5],
      boundsMax: [26.5, 19, 1.5],
    });
    expect(GALAXY_FIXTURE_LOCAL_CAVITY_GRID_SPEC).toEqual({
      nx: 16,
      ny: 16,
      nz: 8,
      boundsMin: [-2.0, -2.0, -0.8],
      boundsMax: [2.0, 2.0, 0.8],
    });
  });
});

describe('evaluateGalacticWarpZ and evaluateGalaxyFieldPoint', () => {
  it('keeps warp zero inside rGc <= 9.0 kpc and warps smoothly beyond 9.0 kpc', () => {
    expect(evaluateGalacticWarpZ(0, 0, 0)).toBe(0);
    expect(evaluateGalacticWarpZ(9, 0, 9)).toBe(0);
    expect(evaluateGalacticWarpZ(0, 14, 14)).not.toBe(0);
  });

  it('locks zExaggeration = 1.0, drops 0.55x bubble Z-squash, and outputs unattenuated RGBA channels', () => {
    const baseSeed = loadGalaxyRegionsSeed();
    const isolatedSeed = makeSyntheticSeed({
      regions: [
        {
          id: 'test-bubble',
          slug: 'test-bubble',
          name: 'Test Spherical Bubble',
          kind: 'bubble',
          positionKpc: [0, 0, 0],
          hulls: [
            {
              id: 'test-bubble-hull',
              positionKpc: [0, 0, 0],
              semiAxesKpc: [0.25, 0.25, 0.25],
              yawDeg: 0,
              renderHull: true,
              voidStrength: 0.9,
            },
          ],
          confidence: 'confirmed',
          regime: 'empirical',
          provenance: 'Test',
          summary: 'Test',
        },
        {
          id: 'test-cloud',
          slug: 'test-cloud',
          name: 'Test Cloud',
          kind: 'cloud',
          positionKpc: [0.05, 0, 0],
          hulls: [
            {
              id: 'test-cloud-hull',
              positionKpc: [0.05, 0, 0],
              semiAxesKpc: [0.2, 0.2, 0.2],
              yawDeg: 0,
              renderHull: true,
              density: 1.0,
            },
          ],
          confidence: 'confirmed',
          regime: 'empirical',
          provenance: 'Test',
          summary: 'Test',
        },
      ],
    });

    const evalWithBubble = prepareGalaxyFieldEvaluator(isolatedSeed);
    const evalWithoutBubble = prepareGalaxyFieldEvaluator({
      ...isolatedSeed,
      regions: isolatedSeed.regions.filter((r) => r.kind !== 'bubble'),
    });

    // Spherical bubble at [0,0,0] must have identical void along +X and +Z (no 0.55x Z-squash)
    const sampleX = evaluateGalaxyFieldPoint(0.18, 0, 0, evalWithBubble);
    const sampleZ = evaluateGalaxyFieldPoint(0, 0, 0.18, evalWithBubble);
    expect(sampleX.bubbleVoid).toBeGreaterThan(0.1);
    expect(sampleZ.bubbleVoid).toBeCloseTo(sampleX.bubbleVoid, 6);

    // Unattenuated armDisc and gasDensity inside a bubble cavity (GV-005)
    const atOriginWithBubble = evaluateGalaxyFieldPoint(0.05, 0, 0, evalWithBubble);
    const atOriginNoBubble = evaluateGalaxyFieldPoint(0.05, 0, 0, evalWithoutBubble);
    expect(atOriginWithBubble.bubbleVoid).toBeCloseTo(0.9, 5);
    expect(atOriginWithBubble.armDisc).toBeCloseTo(atOriginNoBubble.armDisc, 6);
    expect(atOriginWithBubble.gasDensity).toBeCloseTo(atOriginNoBubble.gasDensity, 6);
    expect('bubbleRim' in atOriginWithBubble).toBe(false);

    // Galactic centre bar peak has zero bleed into R (armDisc)
    const realEval = prepareGalaxyFieldEvaluator(baseSeed);
    const atGc = evaluateGalaxyFieldPoint(
      baseSeed.frameMeta.galacticCenterKpc[0],
      baseSeed.frameMeta.galacticCenterKpc[1],
      baseSeed.frameMeta.galacticCenterKpc[2],
      realEval,
    );
    expect(atGc.barDensity).toBeGreaterThan(1.0);
    expect(atGc.barDensity).toBeLessThanOrEqual(1.6);
    // Inside rGc <= 1.2 kpc armDensity is 0, so armDisc equals baseDisc (~0.28)
    expect(atGc.armDisc).toBeCloseTo(0.28, 5);
  });

  it('applies non-zero yawDeg ellipsoid rotation to both clouds and bubbles', () => {
    const base = loadGalaxyRegionsSeed();
    const rotatedSeed = makeSyntheticSeed({
      parametricModel: {
        ...base.parametricModel,
        arms: [],
      },
      regions: [
        {
          id: 'yaw-bubble',
          slug: 'yaw-bubble',
          name: 'Rotated Ellipsoidal Bubble',
          kind: 'bubble',
          positionKpc: [0, 0, 0],
          hulls: [
            {
              id: 'yaw-bubble-hull',
              positionKpc: [0, 0, 0],
              semiAxesKpc: [0.4, 0.1, 0.2],
              yawDeg: 45,
              renderHull: true,
              voidStrength: 0.9,
            },
          ],
          confidence: 'confirmed',
          regime: 'empirical',
          provenance: 'Test',
          summary: 'Test',
        },
        {
          id: 'yaw-cloud',
          slug: 'yaw-cloud',
          name: 'Rotated Ellipsoidal Cloud',
          kind: 'cloud',
          positionKpc: [2.0, 0, 0],
          hulls: [
            {
              id: 'yaw-cloud-hull',
              positionKpc: [2.0, 0, 0],
              semiAxesKpc: [0.4, 0.1, 0.2],
              yawDeg: 45,
              renderHull: true,
              density: 1.0,
            },
          ],
          confidence: 'confirmed',
          regime: 'empirical',
          provenance: 'Test',
          summary: 'Test',
        },
      ],
    });

    const ev = prepareGalaxyFieldEvaluator(rotatedSeed);
    const invSqrt2 = Math.SQRT1_2;
    const dBubble = 0.2;
    const alongBubbleMajor = evaluateGalaxyFieldPoint(
      dBubble * invSqrt2,
      dBubble * invSqrt2,
      0,
      ev,
    );
    const alongBubbleMinor = evaluateGalaxyFieldPoint(
      -dBubble * invSqrt2,
      dBubble * invSqrt2,
      0,
      ev,
    );
    // Along rotated major axis (q = 0.5 < 0.68), bubbleVoid stays at peak 0.9; along minor axis (q = 2.0), it vanishes.
    expect(alongBubbleMajor.bubbleVoid).toBeCloseTo(0.9, 5);
    expect(alongBubbleMinor.bubbleVoid).toBe(0);

    const dCloud = 0.25;
    const alongCloudMajor = evaluateGalaxyFieldPoint(
      2.0 + dCloud * invSqrt2,
      dCloud * invSqrt2,
      0,
      ev,
    );
    const alongCloudMinor = evaluateGalaxyFieldPoint(
      2.0 - dCloud * invSqrt2,
      dCloud * invSqrt2,
      0,
      ev,
    );
    expect(alongCloudMajor.gasDensity).toBeGreaterThan(0.6);
    expect(alongCloudMajor.gasDensity).toBeGreaterThan(alongCloudMinor.gasDensity * 3);
  });

  it('consumes Layer 3 nebula/ISM structures at 1 kpc = 1,000 pc while deduplicating seed regions', () => {
    const seed = loadGalaxyRegionsSeed();
    const structures: GalacticStructureRecord[] = [
      {
        id: 'synthetic-nebula',
        name: 'Synthetic Emission Nebula',
        type: 'EmissionNebula',
        x: -2500,
        y: 3500,
        z: 100,
        dist: 4302,
        radiusPc: 150,
        designations: [],
        description: 'Synthetic test nebula',
      },
      {
        id: 'local-bubble',
        name: 'Local Bubble Duplicate',
        type: 'InterstellarMedium',
        x: 20,
        y: 10,
        z: 20,
        dist: 30,
        radiusPc: 165,
        designations: [],
        description: 'Should be deduplicated against galaxy-regions.json',
      },
      {
        id: 'ignored-cluster',
        name: 'Ignored Open Cluster',
        type: 'OpenCluster',
        x: -3000,
        y: -3000,
        z: 0,
        dist: 4242,
        radiusPc: 200,
        designations: [],
        description: 'Stellar clusters should not emit gas',
      },
      {
        id: 'subvoxel-clic-cloud',
        name: 'Sub-voxel Local Cloud',
        type: 'InterstellarMedium',
        x: -3500,
        y: 2500,
        z: 100,
        dist: 4302,
        radiusPc: 14,
        designations: [],
        description: 'Sub-15 pc cloud deferred to Track 06 analytical hulls',
      },
    ];

    const baselineEval = prepareGalaxyFieldEvaluator(seed);
    const withStructuresEval = prepareGalaxyFieldEvaluator(seed, structures);

    // At (-2.5, 3.5, 0.1) kpc, synthetic-nebula adds a gentle <= 0.35 gas peak
    const baseAtNebula = evaluateGalaxyFieldPoint(-2.5, 3.5, 0.1, baselineEval);
    const structAtNebula = evaluateGalaxyFieldPoint(-2.5, 3.5, 0.1, withStructuresEval);
    expect(structAtNebula.gasDensity).toBeGreaterThan(baseAtNebula.gasDensity);
    expect(structAtNebula.gasDensity).toBeLessThanOrEqual(0.35);

    // Far away at (-2.5, 3.5 + 0.6, 0.1) kpc (> 2.5 * 0.15 kpc), contribution decays to zero
    const baseFar = evaluateGalaxyFieldPoint(-2.5, 4.1, 0.1, baselineEval);
    const structFar = evaluateGalaxyFieldPoint(-2.5, 4.1, 0.1, withStructuresEval);
    expect(structFar.gasDensity).toBeCloseTo(baseFar.gasDensity, 6);

    // Deduplicated local-bubble must not inject spurious gas inside the bubble
    const baseAtBubble = evaluateGalaxyFieldPoint(0.02, 0.01, 0.02, baselineEval);
    const structAtBubble = evaluateGalaxyFieldPoint(0.02, 0.01, 0.02, withStructuresEval);
    expect(structAtBubble.gasDensity).toBeCloseTo(baseAtBubble.gasDensity, 6);

    // OpenCluster must not add gas
    const baseAtCluster = evaluateGalaxyFieldPoint(-3.0, -3.0, 0, baselineEval);
    const structAtCluster = evaluateGalaxyFieldPoint(-3.0, -3.0, 0, withStructuresEval);
    expect(structAtCluster.gasDensity).toBeCloseTo(baseAtCluster.gasDensity, 6);

    // Sub-voxel cloud (< 15 pc / 0.015 kpc) must be skipped rather than aliased onto voxel grids
    const baseAtSubvoxel = evaluateGalaxyFieldPoint(-3.5, 2.5, 0.1, baselineEval);
    const structAtSubvoxel = evaluateGalaxyFieldPoint(-3.5, 2.5, 0.1, withStructuresEval);
    expect(baseAtSubvoxel.gasDensity).toBeLessThan(0.25);
    expect(structAtSubvoxel.gasDensity).toBeCloseTo(baseAtSubvoxel.gasDensity, 6);
  });

  it('rejects zero, negative, or non-finite seed geometry and parametric divisors loudly', () => {
    const base = loadGalaxyRegionsSeed();

    expect(() =>
      prepareGalaxyFieldEvaluator({
        ...base,
        parametricModel: { ...base.parametricModel, discScaleLengthKpc: 0 },
      }),
    ).toThrow(/discScaleLengthKpc/);

    expect(() =>
      prepareGalaxyFieldEvaluator({
        ...base,
        parametricModel: { ...base.parametricModel, discScaleHeightKpc: -0.1 },
      }),
    ).toThrow(/discScaleHeightKpc/);

    expect(() =>
      prepareGalaxyFieldEvaluator({
        ...base,
        parametricModel: {
          ...base.parametricModel,
          bar: { ...base.parametricModel.bar, coreRadiusKpc: Number.NaN },
        },
      }),
    ).toThrow(/bar\.coreRadiusKpc/);

    expect(() =>
      prepareGalaxyFieldEvaluator({
        ...base,
        parametricModel: {
          ...base.parametricModel,
          bar: { ...base.parametricModel.bar, semiAxesKpc: [4.1, 0, 0.55] },
        },
      }),
    ).toThrow(/bar\.semiAxesKpc/);

    const firstArm = base.parametricModel.arms[0]!;
    expect(() =>
      prepareGalaxyFieldEvaluator({
        ...base,
        parametricModel: {
          ...base.parametricModel,
          arms: [{ ...firstArm, halfWidthKpc: 0 }],
        },
      }),
    ).toThrow(/halfWidthKpc/);

    expect(() =>
      prepareGalaxyFieldEvaluator({
        ...base,
        parametricModel: {
          ...base.parametricModel,
          arms: [{ ...firstArm, refRadiusKpc: -1 }],
        },
      }),
    ).toThrow(/refRadiusKpc/);

    expect(() =>
      prepareGalaxyFieldEvaluator({
        ...base,
        parametricModel: {
          ...base.parametricModel,
          arms: [{ ...firstArm, pitchDeg: 0 }],
        },
      }),
    ).toThrow(/pitchDeg/);

    expect(() =>
      prepareGalaxyFieldEvaluator({
        ...base,
        parametricModel: {
          ...base.parametricModel,
          arms: [{ ...firstArm, pitchDeg: 180 }],
        },
      }),
    ).toThrow(/pitchDeg/);

    expect(() =>
      prepareGalaxyFieldEvaluator({
        ...base,
        regions: [
          {
            id: 'bad-hull-region',
            slug: 'bad-hull-region',
            name: 'Bad Hull',
            kind: 'bubble',
            positionKpc: [0, 0, 0],
            hulls: [
              {
                id: 'bad-hull',
                positionKpc: [0, 0, 0],
                semiAxesKpc: [0.2, 0.2, 0],
                yawDeg: 0,
                renderHull: true,
                voidStrength: 0.8,
              },
            ],
            confidence: 'confirmed',
            regime: 'empirical',
            provenance: 'Test',
            summary: 'Test',
          },
        ],
      }),
    ).toThrow(/semiAxesKpc/);

    const tempDir = makeTempDir('starmap-bad-seed-');
    const badSeedPath = path.join(tempDir, 'bad-seed.json');
    fs.writeFileSync(
      badSeedPath,
      JSON.stringify({
        ...base,
        parametricModel: { ...base.parametricModel, discScaleLengthKpc: -2 },
      }),
      'utf8',
    );
    expect(() => loadGalaxyRegionsSeed(badSeedPath)).toThrow(/discScaleLengthKpc/);
  });
});

describe('generateGalaxyField and buildGalaxyRegionsCatalog', () => {
  it('encodes 56-byte GALX binary with channelScales and round-trips via decodeGalaxyField, slice, and trilinear sampler', () => {
    const seed = loadGalaxyRegionsSeed();
    const spec = GALAXY_FIXTURE_DISC_GRID_SPEC;
    const bufferA = generateGalaxyField(seed, spec);
    const bufferB = generateGalaxyField(seed, spec);

    expect(Buffer.from(bufferA).equals(Buffer.from(bufferB))).toBe(true);

    const decoded = decodeGalaxyField(bufferA);
    expect(decoded.header.nx).toBe(spec.nx);
    expect(decoded.header.ny).toBe(spec.ny);
    expect(decoded.header.nz).toBe(spec.nz);
    expect(decoded.header.boundsMin).toEqual(spec.boundsMin);
    expect(decoded.header.boundsMax).toEqual(spec.boundsMax);
    for (const scale of decoded.header.channelScales) {
      expect(scale).toBeGreaterThanOrEqual(1e-4);
    }

    const slice = extractMidplaneSlice(decoded, 0);
    expect(slice.nx).toBe(spec.nx);
    expect(slice.ny).toBe(spec.ny);
    expect(slice.zKpc).toBe(0);

    const sample: GalaxyFieldSample = { armDisc: 0, barDensity: 0, gasDensity: 0, bubbleVoid: 0 };
    sampleGalaxyFieldTrilinear(decoded, 8.178, 0, 0, sample);
    expect(sample.barDensity).toBeGreaterThan(0.5);
    expect(sample.armDisc).toBeGreaterThan(0);

    sampleGalaxyFieldTrilinear(decoded, 0.02, 0.01, 0.02, sample);
    expect(sample.bubbleVoid).toBeGreaterThanOrEqual(0);
  });

  it('builds GalaxyRegionsCatalog stripping parametricModel/hull weights and precalculating radial distances', () => {
    const seed = loadGalaxyRegionsSeed();
    const catalog: GalaxyRegionsCatalog = buildGalaxyRegionsCatalog(seed);

    expect(catalog.v).toBe(1);
    expect(catalog.frameMeta).toEqual(seed.frameMeta);
    expect(Object.keys(catalog.presets).sort()).toEqual(['landing', 'solarQuadrant']);
    expect('parametricModel' in catalog).toBe(false);

    const sol = catalog.regions.find((r) => r.id === 'sol');
    expect(sol?.heliocentricDistanceKpc).toBe(0);
    expect(sol?.galactocentricRadiusKpc).toBe(8.178);
    expect(sol?.diveTargetRoute).toBe('/neighbourhood?center=sol');

    const sgrA = catalog.regions.find((r) => r.id === 'sagittarius-a-star');
    expect(sgrA?.galactocentricRadiusKpc).toBe(0);
    expect(sgrA?.heliocentricDistanceKpc).toBe(8.178);

    const radcliffe = catalog.regions.find((r) => r.id === 'radcliffe-wave');
    expect(radcliffe?.hulls).toHaveLength(2);
    for (const region of catalog.regions) {
      expect(region.galactocentricRadiusKpc).toBeGreaterThanOrEqual(0);
      expect(region.heliocentricDistanceKpc).toBeGreaterThanOrEqual(0);
      for (const hull of region.hulls ?? []) {
        expect('density' in hull).toBe(false);
        expect('voidStrength' in hull).toBe(false);
      }
    }
  });

  it('writes deterministic fixture artifacts under 45 KB combined and registers them cleanly in buildFixtureData', async () => {
    const galaxyDir = makeTempDir('starmap-galaxy-artifacts-');
    const result = writeGalaxyFieldArtifacts(galaxyDir, { gridProfile: 'fixture' });

    const discPath = path.join(galaxyDir, 'disc-density.bin');
    const localPath = path.join(galaxyDir, 'local-cavity-density.bin');
    const regionsPath = path.join(galaxyDir, 'regions.json');

    expect(fs.existsSync(discPath)).toBe(true);
    expect(fs.existsSync(localPath)).toBe(true);
    expect(fs.existsSync(regionsPath)).toBe(true);
    expect(result.discBytes + result.localCavityBytes).toBeLessThan(45 * 1024);

    const fixtureDataDir = makeTempDir('starmap-fixture-build-');
    await buildFixtureData({ dataDir: fixtureDataDir });

    const manifestPath = path.join(fixtureDataDir, 'manifest.json');
    expect(fs.existsSync(manifestPath)).toBe(true);
    const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8')) as DataManifestFile;

    for (const logicalPath of [
      'galaxy/disc-density.bin',
      'galaxy/local-cavity-density.bin',
      'galaxy/regions.json',
    ]) {
      const hashedRel = manifest.files[logicalPath];
      expect(hashedRel, `Expected manifest entry for ${logicalPath}`).toBeDefined();
      const absPath = path.join(fixtureDataDir, hashedRel!);
      expect(fs.existsSync(absPath)).toBe(true);
      const actualHash = computeContentHash8(fs.readFileSync(absPath));
      expect(hashedRel).toContain(`.${actualHash}.`);
    }

    const decodedDisc = decodeGalaxyField(
      fs.readFileSync(path.join(fixtureDataDir, manifest.files['galaxy/disc-density.bin']!)),
    );
    expect(decodedDisc.header.nx).toBe(32);
    expect(decodedDisc.header.ny).toBe(32);
    expect(decodedDisc.header.nz).toBe(8);

    const decodedLocal = decodeGalaxyField(
      fs.readFileSync(path.join(fixtureDataDir, manifest.files['galaxy/local-cavity-density.bin']!)),
    );
    expect(decodedLocal.header.nx).toBe(16);
    expect(decodedLocal.header.ny).toBe(16);
    expect(decodedLocal.header.nz).toBe(8);

    const regionsCatalog = JSON.parse(
      fs.readFileSync(path.join(fixtureDataDir, manifest.files['galaxy/regions.json']!), 'utf8'),
    ) as GalaxyRegionsCatalog;
    expect(regionsCatalog.v).toBe(1);
    expect(regionsCatalog.regions.length).toBeGreaterThanOrEqual(27);
  });
});

describe('Track 05 Phase 2A empirical 3D tomography fusion', () => {
  function makeCleanSeed(): GalaxyRegionsSeed {
    const base = loadGalaxyRegionsSeed();
    return {
      ...base,
      parametricModel: {
        ...base.parametricModel,
        arms: [],
      },
      regions: [],
    };
  }

  it('loads optional FITS cubes and VizieR catalogues gracefully when files are absent or present', () => {
    const emptyDir = makeTempDir('starmap-empirical-empty-');
    const missingResult = loadEmpiricalGalaxyInputs(emptyDir);
    expect(missingResult.edenhoferDustCube).toBeNull();
    expect(missingResult.vergelyDustCube).toBeNull();
    expect(missingResult.localBubbleCube).toBeNull();
    expect(missingResult.masers).toEqual([]);
    expect(missingResult.molecularClouds).toEqual([]);
    expect(missingResult.hiiRegions).toEqual([]);

    const blankDirResult = loadEmpiricalGalaxyInputs('');
    expect(blankDirResult.edenhoferDustCube).toBeNull();
    expect(blankDirResult.vergelyDustCube).toBeNull();
    expect(blankDirResult.localBubbleCube).toBeNull();
    expect(blankDirResult.masers).toEqual([]);
    expect(blankDirResult.molecularClouds).toEqual([]);
    expect(blankDirResult.hiiRegions).toEqual([]);

    const rawDir = makeTempDir('starmap-empirical-present-');
    const edenhoferBytes = createSyntheticFitsCube3D({
      nx: 3,
      ny: 3,
      nz: 3,
      omitWcs: true,
      valueAt: () => 0.001,
    });
    const vergelyBytes = createSyntheticFitsCube3D({
      nx: 3,
      ny: 3,
      nz: 3,
      omitWcs: true,
      valueAt: (ix, iy, iz) => ix + iy * 2 + iz * 4,
    });
    const oneillBytes = createSyntheticFitsCube3D({
      nx: 3,
      ny: 3,
      nz: 3,
      omitWcs: true,
      valueAt: (ix, iy, iz) => (ix === 1 && iy === 1 && iz === 1 ? 0.01 : 0.8),
    });
    fs.writeFileSync(path.join(rawDir, 'edenhofer_2024_dust_cartesian.fits'), edenhoferBytes);
    fs.writeFileSync(path.join(rawDir, 'vergely_2022_dust_50pc.fits'), vergelyBytes);
    fs.writeFileSync(path.join(rawDir, 'oneill_2024_local_bubble_xyz.fits'), oneillBytes);
    fs.writeFileSync(
      path.join(rawDir, 'reid_2019_masers.tsv'),
      [
        'Name\tOName\tRAJ2000\tDEJ2000\tplx\tArm',
        ' \t \th:m:s\td:m:s\tmas\t ',
        '---\t---\t---\t---\t---\t---',
        'G000.00+00.00\tTestMaser\t17 45 40.04\t-29 00 28.1\t0.125\tScN',
      ].join('\n'),
      'utf8',
    );
    fs.writeFileSync(
      path.join(rawDir, 'miville_deschenes_2017_co.tsv'),
      [
        'Cloud\tGLON\tGLAT\tINF\tDnear\tDfar\tRnear\tRfar\tMnear\tMfar\tWCO',
        ' \tdeg\tdeg\t \tkpc\tkpc\tpc\tpc\tsolMass\tsolMass\tK.km/s',
        '---\t---\t---\t---\t---\t---\t---\t---\t---\t---\t---',
        '1\t0.0\t0.0\t0\t9.0\t12.0\t120\t160\t1e6\t2e6\t10.0',
      ].join('\n'),
      'utf8',
    );
    fs.writeFileSync(
      path.join(rawDir, 'anderson_2014_wise_hii.tsv'),
      [
        'WISE\tName\tCl\tGLON\tGLAT\tRad\tDist',
        ' \t \t \tdeg\tdeg\tarcsec\tkpc',
        '---\t---\t---\t---\t---\t---\t---',
        'G090.00+00.00\tTestHII\tK\t90.0\t0.0\t1500\t6.0',
      ].join('\n'),
      'utf8',
    );

    const loaded = loadEmpiricalGalaxyInputs(rawDir);
    expect(loaded.edenhoferDustCube).not.toBeNull();
    expect(loaded.edenhoferDustCube?.boundsMinKpc).toEqual([-1.25, -1.25, -0.4]);
    expect(loaded.edenhoferDustCube?.boundsMaxKpc).toEqual([1.25, 1.25, 0.4]);
    expect(loaded.vergelyDustCube).not.toBeNull();
    expect(loaded.vergelyDustCube?.boundsMinKpc).toEqual([-5, -5, -0.4]);
    expect(loaded.vergelyDustCube?.boundsMaxKpc).toEqual([5, 5, 0.4]);
    expect(loaded.localBubbleCube).not.toBeNull();
    expect(loaded.localBubbleCube?.boundsMinKpc).toEqual([-0.65, -0.65, -0.65]);
    expect(loaded.localBubbleCube?.boundsMaxKpc).toEqual([0.65, 0.65, 0.65]);
    expect(loaded.masers).toHaveLength(1);
    expect(loaded.molecularClouds).toHaveLength(1);
    expect(loaded.hiiRegions).toHaveLength(1);
  });

  it('blends Regime 1 Vergely extinction and cavity signals over 3.5-5.5 kpc with zero effect beyond 5.5 kpc', () => {
    const seed = makeCleanSeed();
    // 15x3x3 cube spanning x in [-7, 7], y in [-2, 2], z in [-0.4, 0.4] (step dx = 1 kpc)
    // High extinction at x=2 (r=2.0), x=4 (r=4.0), x=5 (r=5.0), x=6 (r=6.0);
    // Low extinction (0.0) at x=-2 (r=2.0) to trigger inverted-extinction cavity.
    const vergelyCube = parseFitsCube3D(
      createSyntheticFitsCube3D({
        nx: 15,
        ny: 3,
        nz: 3,
        crpix: [1, 1, 1],
        crval: [-7, -2, -0.4],
        cdelt: [1, 2, 0.4],
        cunit: ['kpc', 'kpc', 'kpc'],
        valueAt: (ix, iy, iz) => {
          const x = -7 + ix;
          if (iy === 1 && iz === 1) {
            if (x === -2) return 0.0;
            if (x >= 2) return 0.9;
          }
          return 0.25;
        },
      }),
    );

    const baseEval = prepareGalaxyFieldEvaluator(seed);
    const empiricalEval = prepareGalaxyFieldEvaluator(seed, [], { vergelyDustCube: vergelyCube });

    // Inside <= 3.5 kpc: high extinction at (2, 0, 0) boosts gasDensity
    const baseHigh = evaluateGalaxyFieldPoint(2, 0, 0, baseEval);
    const empHigh = evaluateGalaxyFieldPoint(2, 0, 0, empiricalEval);
    expect(empHigh.gasDensity).toBeGreaterThan(baseHigh.gasDensity + 0.4);
    expect(empHigh.bubbleVoid).toBeCloseTo(baseHigh.bubbleVoid, 6);

    // Inside <= 3.5 kpc: zero extinction near midplane at (-2, 0, 0) boosts bubbleVoid
    const baseVoid = evaluateGalaxyFieldPoint(-2, 0, 0, baseEval);
    const empVoid = evaluateGalaxyFieldPoint(-2, 0, 0, empiricalEval);
    expect(empVoid.bubbleVoid).toBeGreaterThan(baseVoid.bubbleVoid + 0.5);

    // Inside 3.5-5.5 kpc transition zone at (4.5, 0, 0): partial blend strictly between 0 and full weight
    const baseMid = evaluateGalaxyFieldPoint(4.5, 0, 0, baseEval);
    const empMid = evaluateGalaxyFieldPoint(4.5, 0, 0, empiricalEval);
    const fullDelta = empHigh.gasDensity - baseHigh.gasDensity;
    const midDelta = empMid.gasDensity - baseMid.gasDensity;
    expect(midDelta).toBeGreaterThan(0.05);
    expect(midDelta).toBeLessThan(fullDelta * 0.9);

    // Beyond 5.5 kpc at (6.0, 0, 0): smoothstep yields localWeight = 0 -> zero effect despite cube value 0.9
    const baseFar = evaluateGalaxyFieldPoint(6, 0, 0, baseEval);
    const empFar = evaluateGalaxyFieldPoint(6, 0, 0, empiricalEval);
    expect(empFar.gasDensity).toBeCloseTo(baseFar.gasDensity, 6);
    expect(empFar.bubbleVoid).toBeCloseTo(baseFar.bubbleVoid, 6);
  });

  it("fuses O'Neill Local Bubble interior cavity and swept-up shell rim into Regime 1", () => {
    const seed = makeCleanSeed();
    // Cube spanning [-0.5, 0.5]^3 kpc at 0.25 kpc spacing (5x5x5)
    // Origin (0,0,0) has lb = 0.0 (interior cavity), rim (0.25, 0, 0) has lb = 0.9 (shell wall)
    const localBubbleCube = parseFitsCube3D(
      createSyntheticFitsCube3D({
        nx: 5,
        ny: 5,
        nz: 5,
        crpix: [1, 1, 1],
        crval: [-0.5, -0.5, -0.5],
        cdelt: [0.25, 0.25, 0.25],
        cunit: ['kpc', 'kpc', 'kpc'],
        valueAt: (ix, iy, iz) => {
          const x = -0.5 + ix * 0.25;
          const y = -0.5 + iy * 0.25;
          const z = -0.5 + iz * 0.25;
          const r = Math.hypot(x, y, z);
          if (r < 0.15) return 0.01;
          if (Math.abs(r - 0.25) < 0.08) return 0.9;
          return 0.1;
        },
      }),
    );

    const baseEval = prepareGalaxyFieldEvaluator(seed);
    const empEval = prepareGalaxyFieldEvaluator(seed, [], { localBubbleCube });

    const baseCore = evaluateGalaxyFieldPoint(0, 0, 0, baseEval);
    const empCore = evaluateGalaxyFieldPoint(0, 0, 0, empEval);
    expect(empCore.bubbleVoid).toBeGreaterThanOrEqual(0.9);
    expect(empCore.bubbleVoid).toBeGreaterThan(baseCore.bubbleVoid + 0.5);

    const baseRim = evaluateGalaxyFieldPoint(0.25, 0, 0, baseEval);
    const empRim = evaluateGalaxyFieldPoint(0.25, 0, 0, empEval);
    expect(empRim.gasDensity).toBeGreaterThan(baseRim.gasDensity + 0.6);
  });

  it('splats Reid masers, CO clouds (with voxel-width clamp), and WISE H II regions in generateGalaxyField while preserving Track 02 binary contract', () => {
    const seed = makeCleanSeed();
    const spec = GALAXY_FIXTURE_DISC_GRID_SPEC;
    const empirical: EmpiricalGalaxyInputs = {
      masers: [
        {
          id: 'maser-1',
          name: 'Maser Ridge',
          arm: 'ScN',
          xKpc: 6.0,
          yKpc: 2.0,
          zKpc: 0,
          distKpc: Math.hypot(6.0, 2.0),
          weight: 1.0,
        },
      ],
      molecularClouds: [
        {
          id: 'co-small',
          xKpc: 11.0,
          yKpc: -4.0,
          zKpc: 0,
          distKpc: Math.hypot(11.0, -4.0),
          radiusKpc: 0.015, // smaller than 1 macro voxel width (~1.18 kpc on fixture grid)
          massSolar: 5e5,
          weight: 0.9,
        },
      ],
      hiiRegions: [
        {
          id: 'hii-1',
          name: 'WISE Complex',
          classification: 'K',
          xKpc: 14.0,
          yKpc: 5.0,
          zKpc: 0,
          distKpc: Math.hypot(14.0, 5.0),
          radiusKpc: 0.3,
          weight: 1.0,
        },
      ],
    };

    const grids = splatEmpiricalCatalogsToGrid(spec, empirical);
    expect(grids.maserArmGrid.length).toBe(spec.nx * spec.ny * spec.nz);
    expect(grids.catalogGasGrid.length).toBe(spec.nx * spec.ny * spec.nz);
    let maxGasGrid = 0;
    for (let i = 0; i < grids.catalogGasGrid.length; i++) {
      if (grids.catalogGasGrid[i]! > maxGasGrid) maxGasGrid = grids.catalogGasGrid[i]!;
    }
    expect(maxGasGrid).toBeGreaterThan(0.2);

    const baseBuffer = generateGalaxyField(seed, spec);
    const empBuffer = generateGalaxyField(seed, spec, [], empirical);
    const decodedBase = decodeGalaxyField(baseBuffer);
    const decodedEmp = decodeGalaxyField(empBuffer);

    expect(decodedEmp.header.magic).toBe(GALAXY_FIELD_MAGIC);
    expect(decodedEmp.header.version).toBe(GALAXY_FIELD_VERSION);
    expect(decodedEmp.header.channels).toBe(4);
    expect(decodedEmp.header.nx).toBe(spec.nx);
    expect(decodedEmp.header.ny).toBe(spec.ny);
    expect(decodedEmp.header.nz).toBe(spec.nz);
    expect(decodedEmp.header.boundsMin).toEqual(spec.boundsMin);
    expect(decodedEmp.header.boundsMax).toEqual(spec.boundsMax);
    for (const scale of decodedEmp.header.channelScales) {
      expect(scale).toBeGreaterThanOrEqual(Math.fround(1e-4));
    }

    const baseSample: GalaxyFieldSample = { armDisc: 0, barDensity: 0, gasDensity: 0, bubbleVoid: 0 };
    const empSample: GalaxyFieldSample = { armDisc: 0, barDensity: 0, gasDensity: 0, bubbleVoid: 0 };

    // Maser ridge boosts armDisc (R)
    sampleGalaxyFieldTrilinear(decodedBase, 6.0, 2.0, 0, baseSample);
    sampleGalaxyFieldTrilinear(decodedEmp, 6.0, 2.0, 0, empSample);
    expect(empSample.armDisc).toBeGreaterThan(baseSample.armDisc + 0.12);

    // Small CO cloud clamped to >= 1 voxel width still boosts gasDensity (B)
    sampleGalaxyFieldTrilinear(decodedBase, 11.0, -4.0, 0, baseSample);
    sampleGalaxyFieldTrilinear(decodedEmp, 11.0, -4.0, 0, empSample);
    expect(empSample.gasDensity).toBeGreaterThan(baseSample.gasDensity + 0.15);

    // WISE H II region boosts gasDensity (B)
    sampleGalaxyFieldTrilinear(decodedBase, 14.0, 5.0, 0, baseSample);
    sampleGalaxyFieldTrilinear(decodedEmp, 14.0, 5.0, 0, empSample);
    expect(empSample.gasDensity).toBeGreaterThan(baseSample.gasDensity + 0.15);

    // Point-level evaluator applies masers, CO clouds, and H II regions directly when applyCatalogsPerPoint is active
    const baseEval = prepareGalaxyFieldEvaluator(seed);
    const pointEval = prepareGalaxyFieldEvaluator(seed, [], empirical);
    expect(evaluateGalaxyFieldPoint(6.0, 2.0, 0, pointEval).armDisc).toBeGreaterThan(
      evaluateGalaxyFieldPoint(6.0, 2.0, 0, baseEval).armDisc + 0.3,
    );
    expect(evaluateGalaxyFieldPoint(11.0, -4.0, 0, pointEval).gasDensity).toBeGreaterThan(
      evaluateGalaxyFieldPoint(11.0, -4.0, 0, baseEval).gasDensity + 0.4,
    );
    expect(evaluateGalaxyFieldPoint(14.0, 5.0, 0, pointEval).gasDensity).toBeGreaterThan(
      evaluateGalaxyFieldPoint(14.0, 5.0, 0, baseEval).gasDensity + 0.4,
    );
  });

  it('isolates fixture builds from rawDir and produces byte-identical deterministic outputs', () => {
    const rawDir = makeTempDir('starmap-fixture-isolation-raw-');
    fs.writeFileSync(
      path.join(rawDir, 'vergely_2022_dust_50pc.fits'),
      createSyntheticFitsCube3D({
        nx: 3,
        ny: 3,
        nz: 3,
        omitWcs: true,
        valueAt: () => 0.95,
      }),
    );
    fs.writeFileSync(
      path.join(rawDir, 'reid_2019_masers.tsv'),
      [
        'Name\tOName\tRAJ2000\tDEJ2000\tplx\tArm',
        ' \t \th:m:s\td:m:s\tmas\t ',
        '---\t---\t---\t---\t---\t---',
        'G000.00+00.00\tTestMaser\t17 45 40.04\t-29 00 28.1\t0.125\tScN',
      ].join('\n'),
      'utf8',
    );

    const fixDirA = makeTempDir('starmap-fix-a-');
    const fixDirB = makeTempDir('starmap-fix-b-');
    const fixDirC = makeTempDir('starmap-fix-c-');
    writeGalaxyFieldArtifacts(fixDirA, { gridProfile: 'fixture', rawDir });
    writeGalaxyFieldArtifacts(fixDirB, { gridProfile: 'fixture' });
    writeGalaxyFieldArtifacts(fixDirC, { gridProfile: 'fixture', rawDir });

    const fixDiscA = fs.readFileSync(path.join(fixDirA, 'disc-density.bin'));
    const fixDiscB = fs.readFileSync(path.join(fixDirB, 'disc-density.bin'));
    const fixDiscC = fs.readFileSync(path.join(fixDirC, 'disc-density.bin'));
    expect(fixDiscA.equals(fixDiscB)).toBe(true);
    expect(fixDiscA.equals(fixDiscC)).toBe(true);
    expect(
      fs.readFileSync(path.join(fixDirA, 'local-cavity-density.bin')).equals(
        fs.readFileSync(path.join(fixDirB, 'local-cavity-density.bin')),
      ),
    ).toBe(true);

    // Non-fixture rawDir ingestion loads empirical data and alters field output deterministically
    const seed = loadGalaxyRegionsSeed();
    const loadedEmpirical = loadEmpiricalGalaxyInputs(rawDir);
    const empDiscA = Buffer.from(
      generateGalaxyField(seed, GALAXY_FIXTURE_DISC_GRID_SPEC, [], loadedEmpirical),
    );
    const empDiscB = Buffer.from(
      generateGalaxyField(seed, GALAXY_FIXTURE_DISC_GRID_SPEC, [], loadedEmpirical),
    );
    const baselineDisc = Buffer.from(generateGalaxyField(seed, GALAXY_FIXTURE_DISC_GRID_SPEC));
    expect(empDiscA.equals(empDiscB)).toBe(true);
    expect(empDiscA.equals(baselineDisc)).toBe(false);

    // writeGalaxyFieldArtifacts forwards explicit empiricalInputs into emitted shards
    const explicitEmpDir = makeTempDir('starmap-explicit-emp-');
    writeGalaxyFieldArtifacts(explicitEmpDir, {
      gridProfile: 'fixture',
      empiricalInputs: loadedEmpirical,
    });
    expect(fs.readFileSync(path.join(explicitEmpDir, 'disc-density.bin')).equals(fixDiscB)).toBe(
      false,
    );
  });

  it('normalises physical BUNIT mag/pc and mag/kpc cubes without collapsing ISM extinction to zero', () => {
    const expectedOneMagPerKpc = 1 - Math.exp(-0.65);
    expect(normaliseDustExtinctionSignal(0.001, 'mag/pc')).toBeCloseTo(expectedOneMagPerKpc, 6);
    expect(normaliseDustExtinctionSignal(0.001, 'mag pc-1')).toBeCloseTo(expectedOneMagPerKpc, 6);
    expect(normaliseDustExtinctionSignal(0.001, 'mag / pc')).toBeCloseTo(expectedOneMagPerKpc, 6);
    expect(normaliseDustExtinctionSignal(1.0, 'mag/kpc')).toBeCloseTo(expectedOneMagPerKpc, 6);
    expect(normaliseDustExtinctionSignal(1.0, 'mag kpc-1')).toBeCloseTo(expectedOneMagPerKpc, 6);
    expect(normaliseDustExtinctionSignal(1.0, 'mag / kpc')).toBeCloseTo(expectedOneMagPerKpc, 6);
    expect(normaliseDustExtinctionSignal(0.5)).toBeCloseTo(1 - Math.exp(-1.25), 6);

    const seed = makeCleanSeed();
    const vergelyMagPc = parseFitsCube3D(
      createSyntheticFitsCube3D({
        nx: 5,
        ny: 5,
        nz: 3,
        crpix: [1, 1, 1],
        crval: [-5, -5, -0.4],
        cdelt: [2.5, 2.5, 0.4],
        cunit: ['kpc', 'kpc', 'kpc'],
        extraCards: ["BUNIT   = 'mag/pc  '"],
        valueAt: () => 0.001,
      }),
    );

    const baseEval = prepareGalaxyFieldEvaluator(seed);
    const empEval = prepareGalaxyFieldEvaluator(seed, [], { vergelyDustCube: vergelyMagPc });
    const baseSample = evaluateGalaxyFieldPoint(2.0, 0, 0, baseEval);
    const empSample = evaluateGalaxyFieldPoint(2.0, 0, 0, empEval);

    expect(empSample.gasDensity).toBeGreaterThan(baseSample.gasDensity + 0.3);
    expect(empSample.bubbleVoid).toBeLessThan(0.1);
  });

  it('prioritises Edenhofer Cartesian dust inside <= 1.25 kpc with smooth taper to Vergely outside', () => {
    const seed = makeCleanSeed();
    const edenhoferCube = parseFitsCube3D(
      createSyntheticFitsCube3D({
        nx: 5,
        ny: 5,
        nz: 3,
        crpix: [1, 1, 1],
        crval: [-1.25, -1.25, -0.4],
        cdelt: [0.625, 0.625, 0.4],
        cunit: ['kpc', 'kpc', 'kpc'],
        extraCards: ["BUNIT   = 'mag/pc  '"],
        valueAt: () => 0.002,
      }),
    );
    const vergelyCube = parseFitsCube3D(
      createSyntheticFitsCube3D({
        nx: 5,
        ny: 5,
        nz: 3,
        crpix: [1, 1, 1],
        crval: [-5, -5, -0.4],
        cdelt: [2.5, 2.5, 0.4],
        cunit: ['kpc', 'kpc', 'kpc'],
        extraCards: ["BUNIT   = 'mag/kpc '"],
        valueAt: () => 0.1,
      }),
    );

    const empEval = prepareGalaxyFieldEvaluator(seed, [], {
      edenhoferDustCube: edenhoferCube,
      vergelyDustCube: vergelyCube,
    });
    const inner = evaluateGalaxyFieldPoint(0.5, 0, 0, empEval);
    const transition = evaluateGalaxyFieldPoint(1.125, 0, 0, empEval);
    const outer = evaluateGalaxyFieldPoint(2.5, 0, 0, empEval);

    expect(inner.gasDensity).toBeGreaterThan(0.5);
    expect(outer.gasDensity).toBeLessThan(0.15);
    expect(transition.gasDensity).toBeGreaterThan(outer.gasDensity);
    expect(transition.gasDensity).toBeLessThan(inner.gasDensity);
  });

  it('applies bidirectional dust attenuation in interarm voids and tapers smoothly at cube faces', () => {
    const base = loadGalaxyRegionsSeed();
    const cloudSeed = makeSyntheticSeed({
      parametricModel: { ...base.parametricModel, arms: [] },
      regions: [
        {
          id: 'synthetic-cloud',
          slug: 'synthetic-cloud',
          name: 'Synthetic Cloud',
          kind: 'cloud',
          positionKpc: [2.0, 0, 0],
          hulls: [
            {
              id: 'synthetic-cloud-hull',
              positionKpc: [2.0, 0, 0],
              semiAxesKpc: [0.8, 0.8, 0.3],
              yawDeg: 0,
              renderHull: true,
              density: 0.9,
            },
          ],
          confidence: 'confirmed',
          regime: 'empirical',
          provenance: 'Test',
          summary: 'Test',
        },
      ],
    });

    const lowDustCube = parseFitsCube3D(
      createSyntheticFitsCube3D({
        nx: 5,
        ny: 5,
        nz: 3,
        crpix: [1, 1, 1],
        crval: [-5, -5, -0.4],
        cdelt: [2.5, 2.5, 0.4],
        cunit: ['kpc', 'kpc', 'kpc'],
        extraCards: ["BUNIT   = 'mag/pc  '"],
        valueAt: () => 0.00002,
      }),
    );

    const baseEval = prepareGalaxyFieldEvaluator(cloudSeed);
    const empEval = prepareGalaxyFieldEvaluator(cloudSeed, [], { vergelyDustCube: lowDustCube });

    const baseAtCloud = evaluateGalaxyFieldPoint(2.0, 0, 0, baseEval);
    const empAtCloud = evaluateGalaxyFieldPoint(2.0, 0, 0, empEval);
    expect(baseAtCloud.gasDensity).toBeGreaterThan(0.8);
    expect(empAtCloud.gasDensity).toBeLessThan(baseAtCloud.gasDensity * 0.55);

    // Smooth cube-edge taper reaches 0 at cube boundary so there is zero step across faces
    const highDustCube = parseFitsCube3D(
      createSyntheticFitsCube3D({
        nx: 5,
        ny: 5,
        nz: 3,
        crpix: [1, 1, 1],
        crval: [-5, -5, -0.4],
        cdelt: [2.5, 2.5, 0.4],
        cunit: ['kpc', 'kpc', 'kpc'],
        valueAt: () => 0.9,
      }),
    );
    expect(cubeEdgeWeight(0, 0, 0, highDustCube)).toBeCloseTo(1, 6);
    expect(cubeEdgeWeight(4.8, 0, 0, highDustCube)).toBeGreaterThan(0);
    expect(cubeEdgeWeight(4.8, 0, 0, highDustCube)).toBeLessThan(0.35);
    expect(cubeEdgeWeight(5.0, 0, 0, highDustCube)).toBe(0);
    expect(cubeEdgeWeight(0, 0, 0.36, highDustCube)).toBeGreaterThan(0);
    expect(cubeEdgeWeight(0, 0, 0.36, highDustCube)).toBeLessThan(0.5);
    expect(cubeEdgeWeight(0, 0, 0.4, highDustCube)).toBe(0);

    const cleanBaseEval = prepareGalaxyFieldEvaluator(makeCleanSeed());
    const cleanEmpEval = prepareGalaxyFieldEvaluator(makeCleanSeed(), [], {
      vergelyDustCube: highDustCube,
    });
    const atFace = evaluateGalaxyFieldPoint(5.0, 0, 0, cleanEmpEval);
    const justOutside = evaluateGalaxyFieldPoint(5.01, 0, 0, cleanEmpEval);
    const baseAtFace = evaluateGalaxyFieldPoint(5.0, 0, 0, cleanBaseEval);
    expect(atFace.gasDensity).toBeCloseTo(baseAtFace.gasDensity, 6);
    expect(Math.abs(atFace.gasDensity - justOutside.gasDensity)).toBeLessThan(1e-3);
  });

  it("normalises O'Neill Local Bubble cm^-3 density cubes cleanly", () => {
    const seed = makeCleanSeed();
    const cm3Cube = parseFitsCube3D(
      createSyntheticFitsCube3D({
        nx: 5,
        ny: 5,
        nz: 5,
        crpix: [1, 1, 1],
        crval: [-0.5, -0.5, -0.5],
        cdelt: [0.25, 0.25, 0.25],
        cunit: ['kpc', 'kpc', 'kpc'],
        extraCards: ["BUNIT   = 'cm^-3   '"],
        valueAt: (ix, iy, iz) => {
          const x = -0.5 + ix * 0.25;
          const y = -0.5 + iy * 0.25;
          const z = -0.5 + iz * 0.25;
          const r = Math.hypot(x, y, z);
          if (r < 0.15) return 0.01;
          if (Math.abs(r - 0.25) < 0.08) return 2.0;
          return 0.1;
        },
      }),
    );

    const baseEval = prepareGalaxyFieldEvaluator(seed);
    const empEval = prepareGalaxyFieldEvaluator(seed, [], { localBubbleCube: cm3Cube });
    expect(evaluateGalaxyFieldPoint(0, 0, 0, empEval).bubbleVoid).toBeGreaterThanOrEqual(0.9);
    expect(evaluateGalaxyFieldPoint(0.25, 0, 0, empEval).gasDensity).toBeGreaterThan(
      evaluateGalaxyFieldPoint(0.25, 0, 0, baseEval).gasDensity + 0.6,
    );
  });

  it('gates Regime 2 kinematic catalogues by farBlend so <= 3.5 kpc and local-cavity-density.bin are unpolluted', () => {
    const seed = makeCleanSeed();
    const localCatalogs: EmpiricalGalaxyInputs = {
      masers: [
        {
          id: 'near-maser',
          name: 'Near Maser',
          arm: 'Loc',
          xKpc: 1.0,
          yKpc: 0,
          zKpc: 0,
          distKpc: 1.0,
          weight: 1.0,
        },
        {
          id: 'edge-maser',
          name: 'Edge Maser',
          arm: 'Loc',
          xKpc: 3.6,
          yKpc: 0,
          zKpc: 0,
          distKpc: 3.6,
          weight: 1.0,
        },
        {
          id: 'mid-maser',
          name: 'Mid Maser',
          arm: 'ScN',
          xKpc: 4.5,
          yKpc: 0,
          zKpc: 0,
          distKpc: 4.5,
          weight: 1.0,
        },
      ],
      molecularClouds: [
        {
          id: 'near-co',
          xKpc: -1.0,
          yKpc: 0,
          zKpc: 0,
          distKpc: 1.0,
          radiusKpc: 0.4,
          massSolar: 1e5,
          weight: 1.0,
        },
      ],
      hiiRegions: [
        {
          id: 'near-hii',
          name: 'Near HII',
          classification: 'K',
          xKpc: 0,
          yKpc: 1.2,
          zKpc: 0,
          distKpc: 1.2,
          radiusKpc: 0.3,
          weight: 1.0,
        },
      ],
    };

    const localGrids = splatEmpiricalCatalogsToGrid(
      GALAXY_FIXTURE_LOCAL_CAVITY_GRID_SPEC,
      localCatalogs,
    );
    for (let i = 0; i < localGrids.maserArmGrid.length; i++) {
      expect(localGrids.maserArmGrid[i]).toBe(0);
      expect(localGrids.catalogGasGrid[i]).toBe(0);
    }

    const baseLocalBuf = Buffer.from(
      generateGalaxyField(seed, GALAXY_FIXTURE_LOCAL_CAVITY_GRID_SPEC),
    );
    const empLocalBuf = Buffer.from(
      generateGalaxyField(seed, GALAXY_FIXTURE_LOCAL_CAVITY_GRID_SPEC, [], localCatalogs),
    );
    expect(empLocalBuf.equals(baseLocalBuf)).toBe(true);

    const baseEval = prepareGalaxyFieldEvaluator(seed);
    const pointEval = prepareGalaxyFieldEvaluator(seed, [], localCatalogs);
    expect(evaluateGalaxyFieldPoint(1.0, 0, 0, pointEval)).toEqual(
      evaluateGalaxyFieldPoint(1.0, 0, 0, baseEval),
    );
    expect(evaluateGalaxyFieldPoint(-1.0, 0, 0, pointEval)).toEqual(
      evaluateGalaxyFieldPoint(-1.0, 0, 0, baseEval),
    );
    expect(evaluateGalaxyFieldPoint(0, 1.2, 0, pointEval)).toEqual(
      evaluateGalaxyFieldPoint(0, 1.2, 0, baseEval),
    );
    expect(evaluateGalaxyFieldPoint(3.4, 0, 0, pointEval)).toEqual(
      evaluateGalaxyFieldPoint(3.4, 0, 0, baseEval),
    );

    const baseMid = evaluateGalaxyFieldPoint(4.5, 0, 0, baseEval);
    const pointMid = evaluateGalaxyFieldPoint(4.5, 0, 0, pointEval);
    expect(pointMid.armDisc - baseMid.armDisc).toBeCloseTo(0.19, 4);
  });

  it('caps vertical CO/H II sigmaZ via shared computeCatalogKernelSigmas so large clouds do not smear to |z| = 0.5 kpc', () => {
    expect(computeCatalogKernelSigmas(0.45, 0.015, 0.015)).toEqual([0.45, 0.14]);
    expect(computeCatalogKernelSigmas(0.1, 0.15, 0.13)).toEqual([0.15, 0.13]);

    const seed = makeCleanSeed();
    const largeCloudInputs: EmpiricalGalaxyInputs = {
      molecularClouds: [
        {
          id: 'giant-co',
          xKpc: 11.0,
          yKpc: -4.0,
          zKpc: 0,
          distKpc: Math.hypot(11.0, -4.0),
          radiusKpc: 0.45,
          massSolar: 1e6,
          weight: 1.0,
        },
      ],
    };

    const baseEval = prepareGalaxyFieldEvaluator(seed);
    const empEval = prepareGalaxyFieldEvaluator(seed, [], largeCloudInputs);
    const midplaneBase = evaluateGalaxyFieldPoint(11.0, -4.0, 0, baseEval);
    const midplaneEmp = evaluateGalaxyFieldPoint(11.0, -4.0, 0, empEval);
    expect(midplaneEmp.gasDensity - midplaneBase.gasDensity).toBeGreaterThan(0.5);

    const highZBase = evaluateGalaxyFieldPoint(11.0, -4.0, 0.5, baseEval);
    const highZEmp = evaluateGalaxyFieldPoint(11.0, -4.0, 0.5, empEval);
    expect(highZEmp.gasDensity - highZBase.gasDensity).toBeLessThan(0.01);

    const thinZSpec = {
      nx: 17,
      ny: 17,
      nz: 11,
      boundsMin: [10, -5, -0.5] as const,
      boundsMax: [12, -3, 0.5] as const,
    };
    const grids = splatEmpiricalCatalogsToGrid(thinZSpec, largeCloudInputs);
    const midIdx = 5 * 17 * 17 + 8 * 17 + 8;
    const topIdx = 10 * 17 * 17 + 8 * 17 + 8;
    expect(grids.catalogGasGrid[midIdx]).toBeGreaterThan(0.5);
    expect(grids.catalogGasGrid[topIdx]).toBe(0);
  });

  it('uses compact-support 2.2-sigma windowed Gaussian kernel and 0.03 noise floor to suppress faint outer-disc speckles', () => {
    const seed = makeCleanSeed();
    const faintInputs: EmpiricalGalaxyInputs = {
      masers: [
        {
          id: 'maser-core',
          name: 'Maser Core',
          arm: 'ScN',
          xKpc: 8.0,
          yKpc: 0,
          zKpc: 0,
          distKpc: 8.0,
          weight: 1.0,
        },
        {
          id: 'maser-subvisual',
          name: 'Subvisual Maser',
          arm: 'ScN',
          xKpc: 12.0,
          yKpc: 0,
          zKpc: 0,
          distKpc: 12.0,
          weight: 0.05, // 0.38 * 0.05 = 0.019 < 0.03
        },
      ],
      molecularClouds: [
        {
          id: 'co-core',
          xKpc: 8.0,
          yKpc: 4.0,
          zKpc: 0,
          distKpc: Math.hypot(8.0, 4.0),
          radiusKpc: 0.5,
          massSolar: 1e6,
          weight: 1.0,
        },
        {
          id: 'co-subvisual',
          xKpc: 14.0,
          yKpc: 4.0,
          zKpc: 0,
          distKpc: Math.hypot(14.0, 4.0),
          radiusKpc: 0.5,
          massSolar: 1e4,
          weight: 0.04, // 0.55 * 0.04 = 0.022 < 0.03
        },
      ],
    };

    const baseEval = prepareGalaxyFieldEvaluator(seed);
    const empEval = prepareGalaxyFieldEvaluator(seed, [], faintInputs);

    // At 2.3 sigma from co-core (dx = 1.15 kpc for r = 0.5 kpc): strictly 0 beyond 2.2 sigma
    const baseAt23 = evaluateGalaxyFieldPoint(8.0 + 1.15, 4.0, 0, baseEval);
    const empAt23 = evaluateGalaxyFieldPoint(8.0 + 1.15, 4.0, 0, empEval);
    expect(empAt23.gasDensity).toBe(baseAt23.gasDensity);

    // At 2.0 sigma from co-core (dx = 1.0 kpc, qSq = 4.0): compact kernel yields < 0.03 -> floored to 0
    const baseAt20 = evaluateGalaxyFieldPoint(8.0 + 1.0, 4.0, 0, baseEval);
    const empAt20 = evaluateGalaxyFieldPoint(8.0 + 1.0, 4.0, 0, empEval);
    expect(empAt20.gasDensity).toBe(baseAt20.gasDensity);

    // Sub-visual cores (< 0.03 peak) stay 0 in both point evaluator and grid splatting
    expect(evaluateGalaxyFieldPoint(12.0, 0, 0, empEval).armDisc).toBe(
      evaluateGalaxyFieldPoint(12.0, 0, 0, baseEval).armDisc,
    );
    expect(evaluateGalaxyFieldPoint(14.0, 4.0, 0, empEval).gasDensity).toBe(
      evaluateGalaxyFieldPoint(14.0, 4.0, 0, baseEval).gasDensity,
    );

    const fineSpec = {
      nx: 17,
      ny: 17,
      nz: 1,
      boundsMin: [6.0, -2.0, 0] as const,
      boundsMax: [14.0, 6.0, 0] as const,
    };
    const grids = splatEmpiricalCatalogsToGrid(fineSpec, faintInputs);
    // At (8.0 + 1.0, 4.0, 0) -> ix = 6, iy = 12 -> 0 due to 0.03 floor / 2.2-sigma cutoff
    expect(grids.catalogGasGrid[12 * 17 + 6]).toBe(0);
    // At (12.0, 0, 0) -> ix = 12, iy = 4 -> 0 due to sub-visual maser peak < 0.03
    expect(grids.maserArmGrid[4 * 17 + 12]).toBe(0);
    // Crisp core at (8.0, 4.0, 0) -> ix = 4, iy = 12 -> 0.55
    expect(grids.catalogGasGrid[12 * 17 + 4]).toBeCloseTo(0.55, 5);
    // Crisp core at (8.0, 0, 0) -> ix = 4, iy = 4 -> 0.38
    expect(grids.maserArmGrid[4 * 17 + 4]).toBeCloseTo(0.38, 5);
  });
});
