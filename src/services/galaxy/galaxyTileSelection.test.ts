import { describe, expect, it } from 'vitest';
import { GALAXY_SHARDS_INDEX_VERSION, type GalaxyShardsIndexManifest } from '../../types/galaxyShards';
import { GALAXY_SOURCE_BIT_MIVILLE_2017_CO } from '../../utils/galaxyFieldCodec';
import {
  distanceToAabb,
  selectActiveTileIds,
  type GalaxyLodBandState,
} from './galaxyTileSelection';

function makeIndex(): GalaxyShardsIndexManifest {
  return {
    v: GALAXY_SHARDS_INDEX_VERSION,
    generatedAt: '2026-01-01T00:00:00.000Z',
    sourceDigestBitmask: GALAXY_SOURCE_BIT_MIVILLE_2017_CO,
    totalEntities: 3,
    totalMeshes: 3,
    totalEllipsoids: 0,
    tiles: [
      {
        tileId: 'lod0-a',
        lod: 0,
        logicalPath: 'galaxy/shards/lod0-a.bin',
        bounds: [-2_000, -2_000, -1_000, 2_000, 2_000, 1_000],
        meshCount: 1,
        ellipsoidCount: 0,
        byteLength: 100,
      },
      {
        tileId: 'lod1-a',
        lod: 1,
        logicalPath: 'galaxy/shards/lod1-a.bin',
        bounds: [1_000, 0, -500, 2_000, 1_000, 500],
        meshCount: 1,
        ellipsoidCount: 0,
        byteLength: 100,
      },
      {
        tileId: 'lod2-a',
        lod: 2,
        logicalPath: 'galaxy/shards/lod2-a.bin',
        bounds: [500, 0, -125, 750, 250, 125],
        meshCount: 1,
        ellipsoidCount: 0,
        byteLength: 100,
      },
    ],
  };
}

describe('galaxyTileSelection', () => {
  it('computes nearest-point distance to AABB in pc', () => {
    expect(distanceToAabb(0, 0, 0, [-1_000, -1_000, -1_000, 1_000, 1_000, 1_000])).toBe(0);
    expect(distanceToAabb(4_000, 0, 0, [-1_000, -1_000, -1_000, 1_000, 1_000, 1_000])).toBe(3_000);
    expect(distanceToAabb(4_000, 4_000, 0, [-1_000, -1_000, -1_000, 1_000, 1_000, 1_000])).toBeCloseTo(
      Math.hypot(3_000, 3_000),
      4,
    );
  });

  it('tracks LOD 1 and LOD 2 band hysteresis across explicit bandState in pc', () => {
    const manifest = makeIndex();
    const bandState: GalaxyLodBandState = { lod1Active: false, lod2Active: false };
    const active = new Set<string>();

    selectActiveTileIds(manifest, 0, 0, 0, 2_000, 3_200, active, bandState);
    expect(bandState.lod1Active).toBe(true);
    expect(bandState.lod2Active).toBe(false);
    expect(active.has('lod1-a')).toBe(true);

    selectActiveTileIds(manifest, 0, 0, 0, 2_000, 3_690, active, bandState);
    expect(bandState.lod1Active).toBe(true);
    expect(active.has('lod1-a')).toBe(true);

    selectActiveTileIds(manifest, 0, 0, 0, 2_000, 3_710, active, bandState);
    expect(bandState.lod1Active).toBe(false);
    expect(active.has('lod1-a')).toBe(false);

    selectActiveTileIds(manifest, 0, 0, 0, 500, 850, active, bandState);
    expect(bandState.lod2Active).toBe(true);
    expect(active.has('lod2-a')).toBe(true);

    selectActiveTileIds(manifest, 0, 0, 0, 500, 990, active, bandState);
    expect(bandState.lod2Active).toBe(true);
    expect(active.has('lod2-a')).toBe(true);

    selectActiveTileIds(manifest, 0, 0, 0, 500, 1_010, active, bandState);
    expect(bandState.lod2Active).toBe(false);
    expect(active.has('lod2-a')).toBe(false);
  });

  it('clamps enter radii across LOD 0, 1, and 2 when maxSelectionRadiusPc is set', () => {
    const manifest = makeIndex();
    const active = new Set<string>();

    selectActiveTileIds(manifest, 0, 0, 0, 1_000, 40, active, undefined, {
      maxSelectionRadiusPc: 400,
    });
    expect(active.has('lod0-a')).toBe(true);
    expect(active.has('lod1-a')).toBe(false);
    expect(active.has('lod2-a')).toBe(false);

    selectActiveTileIds(manifest, 0, 0, 0, 1_000, 40, active, undefined, {
      maxSelectionRadiusPc: 600,
    });
    expect(active.has('lod0-a')).toBe(true);
    expect(active.has('lod1-a')).toBe(false);
    expect(active.has('lod2-a')).toBe(true);
  });
});
