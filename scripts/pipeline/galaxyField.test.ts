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
  decodeGalaxyField,
  extractMidplaneSlice,
  sampleGalaxyFieldTrilinear,
} from '../../src/utils/galaxyFieldCodec';
import { buildFixtureData } from '../build-fixture-data';
import { computeContentHash8, type DataManifestFile } from './dataManifestWriter';
import {
  GALAXY_DISC_GRID_SPEC,
  GALAXY_FIXTURE_DISC_GRID_SPEC,
  GALAXY_FIXTURE_LOCAL_CAVITY_GRID_SPEC,
  GALAXY_LOCAL_CAVITY_GRID_SPEC,
  buildGalaxyRegionsCatalog,
  evaluateGalacticWarpZ,
  evaluateGalaxyFieldPoint,
  generateGalaxyField,
  loadGalaxyRegionsSeed,
  prepareGalaxyFieldEvaluator,
  writeGalaxyFieldArtifacts,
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
