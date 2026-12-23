import { describe, expect, it } from 'vitest';
import type { GalaxyShardsIndexManifest } from '../../types/galaxyShards';
import { GALAXY_SOURCE_BIT_MIVILLE_2017_CO } from '../../utils/galaxyFieldCodec';
import {
  distanceToAabbKpc,
  selectActiveTileIds,
  type GalaxyLodBandState,
} from './galaxyTileSelection';

function makeIndex(): GalaxyShardsIndexManifest {
  return {
    v: 1,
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
        boundsKpc: [-2, -2, -1, 2, 2, 1],
        meshCount: 1,
        ellipsoidCount: 0,
        byteLength: 100,
      },
      {
        tileId: 'lod1-a',
        lod: 1,
        logicalPath: 'galaxy/shards/lod1-a.bin',
        boundsKpc: [1, 0, -0.5, 2, 1, 0.5],
        meshCount: 1,
        ellipsoidCount: 0,
        byteLength: 100,
      },
      {
        tileId: 'lod2-a',
        lod: 2,
        logicalPath: 'galaxy/shards/lod2-a.bin',
        boundsKpc: [0.5, 0, -0.125, 0.75, 0.25, 0.125],
        meshCount: 1,
        ellipsoidCount: 0,
        byteLength: 100,
      },
    ],
  };
}

describe('galaxyTileSelection', () => {
  it('computes nearest-point distance to AABB in kpc', () => {
    expect(distanceToAabbKpc(0, 0, 0, [-1, -1, -1, 1, 1, 1])).toBe(0);
    expect(distanceToAabbKpc(4, 0, 0, [-1, -1, -1, 1, 1, 1])).toBe(3);
    expect(distanceToAabbKpc(4, 4, 0, [-1, -1, -1, 1, 1, 1])).toBeCloseTo(Math.hypot(3, 3), 6);
  });

  it('tracks LOD 1 and LOD 2 band hysteresis across explicit bandState', () => {
    const manifest = makeIndex();
    const bandState: GalaxyLodBandState = { lod1Active: false, lod2Active: false };
    const active = new Set<string>();

    selectActiveTileIds(manifest, 0, 0, 0, 2.0, 12.0, active, bandState);
    expect(bandState.lod1Active).toBe(true);
    expect(bandState.lod2Active).toBe(false);
    expect(active.has('lod1-a')).toBe(true);

    selectActiveTileIds(manifest, 0, 0, 0, 2.0, 13.7, active, bandState);
    expect(bandState.lod1Active).toBe(true);
    expect(active.has('lod1-a')).toBe(true);

    selectActiveTileIds(manifest, 0, 0, 0, 2.0, 13.9, active, bandState);
    expect(bandState.lod1Active).toBe(false);
    expect(active.has('lod1-a')).toBe(false);

    selectActiveTileIds(manifest, 0, 0, 0, 0.5, 2.4, active, bandState);
    expect(bandState.lod2Active).toBe(true);
    expect(active.has('lod2-a')).toBe(true);

    selectActiveTileIds(manifest, 0, 0, 0, 0.5, 2.84, active, bandState);
    expect(bandState.lod2Active).toBe(true);
    expect(active.has('lod2-a')).toBe(true);

    selectActiveTileIds(manifest, 0, 0, 0, 0.5, 2.86, active, bandState);
    expect(bandState.lod2Active).toBe(false);
    expect(active.has('lod2-a')).toBe(false);
  });
});
