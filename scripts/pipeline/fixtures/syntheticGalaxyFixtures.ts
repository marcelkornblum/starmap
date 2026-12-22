import {
  GALACTIC_CENTRE_DISTANCE_PC,
  GALAXY_CONFIDENCE_CONFIRMED,
  GALAXY_CONFIDENCE_PROJECTED,
  KPC_PER_PC,
  PC_PER_KPC,
} from '../../../src/config/galacticConstants';
import type { GalacticStructureRecord } from '../../../src/types/astroStructures';
import type { GalaxyShardsIndexManifest } from '../../../src/types/galaxyShards';
import {
  GALAXY_FIELD_FLAG_EMPIRICAL_INNER,
  GALAXY_FIELD_FLAG_SYMMETRIC_MIDPLANE,
  GALAXY_SOURCE_BIT_ONEILL_LOCAL_BUBBLE,
  encodeGalaxyField,
} from '../../../src/utils/galaxyFieldCodec';
import {
  GALAXY_TILE_MIN_SEMI_AXIS_KPC,
  GalaxyHullKindCode,
} from '../../../src/utils/galaxyTileCodec';
import { LOCAL_FIELD_BOUNDS_KPC, MACRO_FIELD_BOUNDS_KPC } from '../galaxyField';
import {
  buildGalaxySpatialShards,
  resolveStructureHullKindCode,
  type ConsolidatedGalacticHullEntry,
} from '../galaxyShards';
import { nsideToNpix } from '../healpix';
import { buildLocalBubbleMeshFromHealpixShell } from '../surveys/oneill2024';

/**
 * Generates deterministic small synthetic GALX v2 fields and LOD 0/1/2 GTIL shards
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
    const zKpc =
      MACRO_FIELD_BOUNDS_KPC.zMin +
      (iz / (macroDims.nz - 1)) * (MACRO_FIELD_BOUNDS_KPC.zMax - MACRO_FIELD_BOUNDS_KPC.zMin);
    for (let iy = 0; iy < macroDims.ny; iy++) {
      const yKpc =
        MACRO_FIELD_BOUNDS_KPC.yMin +
        (iy / (macroDims.ny - 1)) * (MACRO_FIELD_BOUNDS_KPC.yMax - MACRO_FIELD_BOUNDS_KPC.yMin);
      for (let ix = 0; ix < macroDims.nx; ix++) {
        const xKpc =
          MACRO_FIELD_BOUNDS_KPC.xMin +
          (ix / (macroDims.nx - 1)) * (MACRO_FIELD_BOUNDS_KPC.xMax - MACRO_FIELD_BOUNDS_KPC.xMin);
        const rGal = Math.hypot(xKpc - GALACTIC_CENTRE_DISTANCE_PC / PC_PER_KPC, yKpc);
        const rSol = Math.hypot(xKpc, yKpc, zKpc);
        const disc = Math.exp(-rGal / 3.0) * Math.exp(-Math.abs(zKpc) / 0.35);
        const starVal = Math.min(255, Math.round(disc * 220));
        const gasVal = Math.min(255, Math.round(disc * 140));
        const cavVal = rSol <= 0.2 ? 200 : 0;
        const confVal = rSol <= 3.5 ? GALAXY_CONFIDENCE_CONFIRMED : GALAXY_CONFIDENCE_PROJECTED;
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
    const zKpc =
      LOCAL_FIELD_BOUNDS_KPC.zMin +
      (iz / (localDims.nz - 1)) * (LOCAL_FIELD_BOUNDS_KPC.zMax - LOCAL_FIELD_BOUNDS_KPC.zMin);
    for (let iy = 0; iy < localDims.ny; iy++) {
      const yKpc =
        LOCAL_FIELD_BOUNDS_KPC.yMin +
        (iy / (localDims.ny - 1)) * (LOCAL_FIELD_BOUNDS_KPC.yMax - LOCAL_FIELD_BOUNDS_KPC.yMin);
      for (let ix = 0; ix < localDims.nx; ix++) {
        const xKpc =
          LOCAL_FIELD_BOUNDS_KPC.xMin +
          (ix / (localDims.nx - 1)) * (LOCAL_FIELD_BOUNDS_KPC.xMax - LOCAL_FIELD_BOUNDS_KPC.xMin);
        const rSol = Math.hypot(xKpc, yKpc, zKpc);
        const starVal = Math.min(255, Math.round(Math.exp(-rSol / 2.0) * 180));
        const gasVal = Math.min(255, Math.round(Math.exp(-Math.abs(zKpc) / 0.25) * 110));
        const cavVal = rSol <= 0.165 ? 210 : 0;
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

  const bubbleOffsetX = (seedBubble?.x ?? 20) * KPC_PER_PC;
  const bubbleOffsetY = (seedBubble?.y ?? 10) * KPC_PER_PC;
  const bubbleOffsetZ = (seedBubble?.z ?? 20) * KPC_PER_PC;
  for (let i = 0; i + 2 < localBubbleMesh.positionsKpc.length; i += 3) {
    localBubbleMesh.positionsKpc[i] = (localBubbleMesh.positionsKpc[i] ?? 0) + bubbleOffsetX;
    localBubbleMesh.positionsKpc[i + 1] = (localBubbleMesh.positionsKpc[i + 1] ?? 0) + bubbleOffsetY;
    localBubbleMesh.positionsKpc[i + 2] = (localBubbleMesh.positionsKpc[i + 2] ?? 0) + bubbleOffsetZ;
  }
  const shiftedCenterKpc: readonly [number, number, number] = [
    localBubbleMesh.centerKpc[0] + bubbleOffsetX,
    localBubbleMesh.centerKpc[1] + bubbleOffsetY,
    localBubbleMesh.centerKpc[2] + bubbleOffsetZ,
  ];
  const shiftedLocalBubbleMesh = {
    ...localBubbleMesh,
    centerKpc: shiftedCenterKpc,
  };

  const hulls: ConsolidatedGalacticHullEntry[] = [
    {
      entityId: 'local-bubble',
      characteristicRadiusPc: shiftedLocalBubbleMesh.characteristicRadiusPc,
      centerKpc: shiftedCenterKpc,
      isCanonicalSeed: true,
      mesh: shiftedLocalBubbleMesh,
    },
  ];

  for (const struct of options.structures) {
    if (struct.id === 'local-bubble') continue;
    const radiusPc = struct.radiusPc ?? 0;
    if (radiusPc <= 0) continue;
    const radiusKpc = Math.max(radiusPc * KPC_PER_PC, GALAXY_TILE_MIN_SEMI_AXIS_KPC);
    const centerKpc = [
      struct.x * KPC_PER_PC,
      struct.y * KPC_PER_PC,
      struct.z * KPC_PER_PC,
    ] as const;

    const treatAsCanonicalLod0 =
      radiusPc >= 150 ||
      (struct.memberCount ?? 0) >= 10_000 ||
      ((struct.memberCount ?? 0) >= 400 && radiusPc >= 25);

    hulls.push({
      entityId: struct.id,
      characteristicRadiusPc: radiusPc,
      centerKpc,
      isCanonicalSeed: treatAsCanonicalLod0,
      memberCount: struct.memberCount,
      ellipsoid: {
        entityId: struct.id,
        name: struct.name,
        kindCode: resolveStructureHullKindCode(struct.type),
        confidenceCode: GALAXY_CONFIDENCE_CONFIRMED,
        characteristicRadiusPc: radiusPc,
        centerKpc,
        semiAxesKpc: [radiusKpc, radiusKpc, radiusKpc],
        quaternion: [0, 0, 0, 1],
      },
    });
  }

  const syntheticArmRegionCount = 96;
  const syntheticArmRadiusPc = 100;
  const syntheticArmRadiusKpc = syntheticArmRadiusPc * KPC_PER_PC;
  const quadrantCenterX = 0.4;
  const quadrantCenterY = 0.2;
  for (let i = 0; i < syntheticArmRegionCount; i++) {
    const seq = String(i + 1).padStart(3, '0');
    const entityId = `fixture-arm-region-${seq}`;
    const angle = (i / syntheticArmRegionCount) * Math.PI * 2;
    const radialKpc = 1.25 + ((i % 16) / 15) * 1.5;
    const zKpc = (((i % 7) - 3) / 3) * 0.08;
    const centerKpc: readonly [number, number, number] = [
      quadrantCenterX + radialKpc * Math.cos(angle),
      quadrantCenterY + radialKpc * Math.sin(angle),
      zKpc,
    ];
    hulls.push({
      entityId,
      characteristicRadiusPc: syntheticArmRadiusPc,
      centerKpc,
      isCanonicalSeed: true,
      ellipsoid: {
        entityId,
        name: `Fixture Arm Region ${seq}`,
        kindCode: i % 2 === 0 ? GalaxyHullKindCode.HiiRegion : GalaxyHullKindCode.MolecularCloud,
        confidenceCode: GALAXY_CONFIDENCE_CONFIRMED,
        characteristicRadiusPc: syntheticArmRadiusPc,
        centerKpc,
        semiAxesKpc: [syntheticArmRadiusKpc, syntheticArmRadiusKpc, syntheticArmRadiusKpc],
        quaternion: [0, 0, 0, 1],
      },
    });
  }

  const lod1FixtureCount = 16;
  const lod1FixtureRadiusPc = 30;
  const lod1FixtureRadiusKpc = lod1FixtureRadiusPc * KPC_PER_PC;
  for (let i = 0; i < lod1FixtureCount; i++) {
    const seq = String(i + 1).padStart(3, '0');
    const entityId = `fixture-lod1-region-${seq}`;
    const angle = (i / lod1FixtureCount) * Math.PI * 2;
    const radialKpc = i < 2 ? 0.2 + i * 0.1 : 0.48 + ((i - 2) / 13) * 0.1;
    const centerKpc: readonly [number, number, number] = [
      quadrantCenterX + radialKpc * Math.cos(angle),
      quadrantCenterY + radialKpc * Math.sin(angle),
      (((i % 5) - 2) / 2) * 0.04,
    ];
    hulls.push({
      entityId,
      characteristicRadiusPc: lod1FixtureRadiusPc,
      centerKpc,
      isCanonicalSeed: false,
      ellipsoid: {
        entityId,
        name: `Fixture Quadrant Cloud ${seq}`,
        kindCode: GalaxyHullKindCode.HiiRegion,
        confidenceCode: GALAXY_CONFIDENCE_CONFIRMED,
        characteristicRadiusPc: lod1FixtureRadiusPc,
        centerKpc,
        semiAxesKpc: [lod1FixtureRadiusKpc, lod1FixtureRadiusKpc, lod1FixtureRadiusKpc],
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
