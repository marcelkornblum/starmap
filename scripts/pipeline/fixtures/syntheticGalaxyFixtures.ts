import {
  GALACTIC_CENTRE_DISTANCE_PC,
  GALAXY_CONFIDENCE_CONFIRMED,
  GALAXY_CONFIDENCE_PROJECTED,
} from '../../../src/config/galacticConstants';
import type { GalacticStructureRecord } from '../../../src/types/astroStructures';
import {
  MAX_RENDERABLE_ELLIPSOID_SEMI_AXIS_PC,
  isStructureSymbolType,
  type GalaxyShardsIndexManifest,
} from '../../../src/types/galaxyShards';
import { resolveStructureReticleType } from '../../../src/utils/astroPrecalculation';
import {
  GALAXY_FIELD_FLAG_EMPIRICAL_INNER,
  GALAXY_FIELD_FLAG_SYMMETRIC_MIDPLANE,
  GALAXY_SOURCE_BIT_ONEILL_LOCAL_BUBBLE,
  encodeGalaxyField,
} from '../../../src/utils/galaxyFieldCodec';
import {
  GALAXY_TILE_MIN_SEMI_AXIS_PC,
  GalaxyHullKindCode,
} from '../../../src/utils/galaxyTileCodec';
import { LOCAL_FIELD_BOUNDS_PC, MACRO_FIELD_BOUNDS_PC } from '../galaxyField';
import {
  buildGalaxySpatialShards,
  resolveStructureHullKindCode,
  type ConsolidatedGalacticHullEntry,
} from '../galaxyShards';
import { nsideToNpix } from '../healpix';
import { buildLocalBubbleMeshFromHealpixShell } from '../surveys/oneill2024';

/**
 * Generates deterministic small synthetic GALX v3 fields and LOD 0/1/2 GTIL v2 shards (pc)
 * strictly for isolated `fixtureMode: true` builds (`npm run data:fixture`) without reading `data/raw/`.
 */
export function buildSyntheticFixtureGalaxyArtifacts(options: {
  readonly structures: readonly GalacticStructureRecord[];
  readonly generatedAt: string;
}): {
  readonly macroBuffer: Uint8Array;
  readonly localBuffer: Uint8Array;
  readonly manifest: GalaxyShardsIndexManifest;
  readonly tileBuffers: Map<string, Uint8Array>;
} {
  const flags = GALAXY_FIELD_FLAG_SYMMETRIC_MIDPLANE | GALAXY_FIELD_FLAG_EMPIRICAL_INNER;
  const sourceDigestBitmask = GALAXY_SOURCE_BIT_ONEILL_LOCAL_BUBBLE;

  const macroDims = { nx: 32, ny: 32, nz: 8 };
  const macroVoxels = new Uint8Array(macroDims.nx * macroDims.ny * macroDims.nz * 4);
  for (let iz = 0; iz < macroDims.nz; iz++) {
    const zPc =
      MACRO_FIELD_BOUNDS_PC.zMin +
      (iz / (macroDims.nz - 1)) * (MACRO_FIELD_BOUNDS_PC.zMax - MACRO_FIELD_BOUNDS_PC.zMin);
    for (let iy = 0; iy < macroDims.ny; iy++) {
      const yPc =
        MACRO_FIELD_BOUNDS_PC.yMin +
        (iy / (macroDims.ny - 1)) * (MACRO_FIELD_BOUNDS_PC.yMax - MACRO_FIELD_BOUNDS_PC.yMin);
      for (let ix = 0; ix < macroDims.nx; ix++) {
        const xPc =
          MACRO_FIELD_BOUNDS_PC.xMin +
          (ix / (macroDims.nx - 1)) * (MACRO_FIELD_BOUNDS_PC.xMax - MACRO_FIELD_BOUNDS_PC.xMin);
        const rGal = Math.hypot(xPc - GALACTIC_CENTRE_DISTANCE_PC, yPc);
        const rSol = Math.hypot(xPc, yPc, zPc);
        const disc = Math.exp(-rGal / 3_000) * Math.exp(-Math.abs(zPc) / 350);
        const starVal = Math.min(255, Math.round(disc * 220));
        const gasVal = Math.min(255, Math.round(disc * 140));
        const cavVal = rSol <= 200 ? 200 : 0;
        const confVal = rSol <= 3_500 ? GALAXY_CONFIDENCE_CONFIRMED : GALAXY_CONFIDENCE_PROJECTED;
        const outIdx = (ix + macroDims.nx * (iy + macroDims.ny * iz)) * 4;
        macroVoxels[outIdx] = starVal;
        macroVoxels[outIdx + 1] = gasVal;
        macroVoxels[outIdx + 2] = cavVal;
        macroVoxels[outIdx + 3] = starVal > 2 || gasVal > 2 || cavVal > 0 ? confVal : 0;
      }
    }
  }

  const localDims = { nx: 16, ny: 16, nz: 8 };
  const localVoxels = new Uint8Array(localDims.nx * localDims.ny * localDims.nz * 4);
  for (let iz = 0; iz < localDims.nz; iz++) {
    const zPc =
      LOCAL_FIELD_BOUNDS_PC.zMin +
      (iz / (localDims.nz - 1)) * (LOCAL_FIELD_BOUNDS_PC.zMax - LOCAL_FIELD_BOUNDS_PC.zMin);
    for (let iy = 0; iy < localDims.ny; iy++) {
      const yPc =
        LOCAL_FIELD_BOUNDS_PC.yMin +
        (iy / (localDims.ny - 1)) * (LOCAL_FIELD_BOUNDS_PC.yMax - LOCAL_FIELD_BOUNDS_PC.yMin);
      for (let ix = 0; ix < localDims.nx; ix++) {
        const xPc =
          LOCAL_FIELD_BOUNDS_PC.xMin +
          (ix / (localDims.nx - 1)) * (LOCAL_FIELD_BOUNDS_PC.xMax - LOCAL_FIELD_BOUNDS_PC.xMin);
        const rSol = Math.hypot(xPc, yPc, zPc);
        const starVal = Math.min(255, Math.round(Math.exp(-rSol / 2_000) * 180));
        const gasVal = Math.min(255, Math.round(Math.exp(-Math.abs(zPc) / 250) * 110));
        const cavVal = rSol <= 165 ? 210 : 0;
        const outIdx = (ix + localDims.nx * (iy + localDims.ny * iz)) * 4;
        localVoxels[outIdx] = starVal;
        localVoxels[outIdx + 1] = gasVal;
        localVoxels[outIdx + 2] = cavVal;
        localVoxels[outIdx + 3] = GALAXY_CONFIDENCE_CONFIRMED;
      }
    }
  }

  const macroBuffer = encodeGalaxyField({
    flags,
    dims: macroDims,
    bounds: MACRO_FIELD_BOUNDS_PC,
    sourceDigestBitmask,
    voxels: macroVoxels,
  });
  const localBuffer = encodeGalaxyField({
    flags,
    dims: localDims,
    bounds: LOCAL_FIELD_BOUNDS_PC,
    sourceDigestBitmask,
    voxels: localVoxels,
  });

  // Synthetic Local Bubble mesh (320 triangles) for fast fixture generation
  const fixtureNside = 16;
  const shellDistancesPc = new Float32Array(nsideToNpix(fixtureNside)).fill(165);
  const seedBubble = options.structures.find((s) => s.id === 'local-bubble');
  const localBubbleMesh = buildLocalBubbleMeshFromHealpixShell({
    shellDistancesPc,
    nside: fixtureNside,
    subdivisions: 2,
    smoothingIterations: 3,
    entityId: 'local-bubble',
    name: seedBubble?.name ?? 'Local Bubble (Local Hot Bubble / LHB)',
    confidenceCode: GALAXY_CONFIDENCE_CONFIRMED,
  });

  const bubbleOffsetX = seedBubble?.x ?? 20;
  const bubbleOffsetY = seedBubble?.y ?? 10;
  const bubbleOffsetZ = seedBubble?.z ?? 20;
  for (let i = 0; i + 2 < localBubbleMesh.positions.length; i += 3) {
    localBubbleMesh.positions[i] = (localBubbleMesh.positions[i] ?? 0) + bubbleOffsetX;
    localBubbleMesh.positions[i + 1] = (localBubbleMesh.positions[i + 1] ?? 0) + bubbleOffsetY;
    localBubbleMesh.positions[i + 2] = (localBubbleMesh.positions[i + 2] ?? 0) + bubbleOffsetZ;
  }
  const shiftedCenter: readonly [number, number, number] = [
    localBubbleMesh.center[0] + bubbleOffsetX,
    localBubbleMesh.center[1] + bubbleOffsetY,
    localBubbleMesh.center[2] + bubbleOffsetZ,
  ];
  const shiftedLocalBubbleMesh = {
    ...localBubbleMesh,
    center: shiftedCenter,
  };

  const hulls: ConsolidatedGalacticHullEntry[] = [
    {
      entityId: 'local-bubble',
      characteristicRadiusPc: shiftedLocalBubbleMesh.characteristicRadiusPc,
      center: shiftedCenter,
      isCanonicalSeed: true,
      mesh: shiftedLocalBubbleMesh,
    },
  ];

  for (const struct of options.structures) {
    if (struct.id === 'local-bubble') continue;
    const radiusPc = struct.radiusPc ?? 0;
    if (radiusPc <= 0) continue;
    const clampedRadiusPc = Math.max(radiusPc, GALAXY_TILE_MIN_SEMI_AXIS_PC);
    const center = [struct.x, struct.y, struct.z] as const;
    const kindCode = resolveStructureHullKindCode(struct.type);

    const treatAsCanonicalLod0 =
      radiusPc >= 150 ||
      (struct.memberCount ?? 0) >= 10_000 ||
      ((struct.memberCount ?? 0) >= 400 && radiusPc >= 25);

    hulls.push({
      entityId: struct.id,
      characteristicRadiusPc: radiusPc,
      center,
      isCanonicalSeed: treatAsCanonicalLod0,
      memberCount: struct.memberCount,
      ellipsoid: {
        entityId: struct.id,
        name: struct.name,
        kindCode,
        confidenceCode: GALAXY_CONFIDENCE_CONFIRMED,
        reticleType:
          struct.reticleType && isStructureSymbolType(struct.reticleType)
            ? struct.reticleType
            : resolveStructureReticleType(struct.type),
        isLandmark: struct.isLandmark ?? treatAsCanonicalLod0,
        isRenderEligible:
          kindCode !== GalaxyHullKindCode.StellarCluster &&
          clampedRadiusPc <= MAX_RENDERABLE_ELLIPSOID_SEMI_AXIS_PC,
        characteristicRadiusPc: radiusPc,
        center,
        semiAxes: [clampedRadiusPc, clampedRadiusPc, clampedRadiusPc],
        quaternion: [0, 0, 0, 1],
      },
    });
  }

  const syntheticArmRegionCount = 96;
  const syntheticArmRadiusPc = 100;
  const quadrantCenterX = 400;
  const quadrantCenterY = 200;
  for (let i = 0; i < syntheticArmRegionCount; i++) {
    const seq = String(i + 1).padStart(3, '0');
    const entityId = `fixture-arm-region-${seq}`;
    const angle = (i / syntheticArmRegionCount) * Math.PI * 2;
    const radialPc = 1_250 + ((i % 16) / 15) * 1_500;
    const zPc = (((i % 7) - 3) / 3) * 80;
    const center: readonly [number, number, number] = [
      quadrantCenterX + radialPc * Math.cos(angle),
      quadrantCenterY + radialPc * Math.sin(angle),
      zPc,
    ];
    const kindCode = i % 2 === 0 ? GalaxyHullKindCode.HiiRegion : GalaxyHullKindCode.MolecularCloud;
    hulls.push({
      entityId,
      characteristicRadiusPc: syntheticArmRadiusPc,
      center,
      isCanonicalSeed: true,
      ellipsoid: {
        entityId,
        name: `Fixture Arm Region ${seq}`,
        kindCode,
        confidenceCode: GALAXY_CONFIDENCE_CONFIRMED,
        reticleType: kindCode === GalaxyHullKindCode.HiiRegion ? 'nebula' : 'ism',
        isLandmark: false,
        isRenderEligible: true,
        characteristicRadiusPc: syntheticArmRadiusPc,
        center,
        semiAxes: [syntheticArmRadiusPc, syntheticArmRadiusPc, syntheticArmRadiusPc],
        quaternion: [0, 0, 0, 1],
      },
    });
  }

  const lod1FixtureCount = 16;
  const lod1FixtureRadiusPc = 30;
  for (let i = 0; i < lod1FixtureCount; i++) {
    const seq = String(i + 1).padStart(3, '0');
    const entityId = `fixture-lod1-region-${seq}`;
    const angle = (i / lod1FixtureCount) * Math.PI * 2;
    const radialPc = i < 2 ? 200 + i * 100 : 480 + ((i - 2) / 13) * 100;
    const center: readonly [number, number, number] = [
      quadrantCenterX + radialPc * Math.cos(angle),
      quadrantCenterY + radialPc * Math.sin(angle),
      (((i % 5) - 2) / 2) * 40,
    ];
    hulls.push({
      entityId,
      characteristicRadiusPc: lod1FixtureRadiusPc,
      center,
      isCanonicalSeed: false,
      ellipsoid: {
        entityId,
        name: `Fixture Quadrant Cloud ${seq}`,
        kindCode: GalaxyHullKindCode.HiiRegion,
        confidenceCode: GALAXY_CONFIDENCE_CONFIRMED,
        reticleType: 'nebula',
        isLandmark: false,
        isRenderEligible: true,
        characteristicRadiusPc: lod1FixtureRadiusPc,
        center,
        semiAxes: [lod1FixtureRadiusPc, lod1FixtureRadiusPc, lod1FixtureRadiusPc],
        quaternion: [0, 0, 0, 1],
      },
    });
  }

  const { manifest, tileBuffers } = buildGalaxySpatialShards({
    hulls,
    totalEntities: options.structures.length + syntheticArmRegionCount + lod1FixtureCount,
    sourceDigestBitmask,
    generatedAt: options.generatedAt,
  });

  return {
    macroBuffer,
    localBuffer,
    manifest,
    tileBuffers,
  };
}
