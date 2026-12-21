import { describe, expect, it } from 'vitest';
import type { GalacticStructureRecord } from '../../../src/types/astroStructures';
import {
  decodeGalaxyField,
  extractMidplaneSlice,
} from '../../../src/utils/galaxyFieldCodec';
import { decodeGalaxyTile } from '../../../src/utils/galaxyTileCodec';
import { buildSyntheticFixtureGalaxyArtifacts } from './syntheticGalaxyFixtures';

const BASE_FIXTURE_STRUCTURES: GalacticStructureRecord[] = [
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

describe('syntheticGalaxyFixtures', () => {
  it('builds synthetic fixture GALX v2 fields and LOD 0/1/2 GTIL tiles cleanly without data/raw', () => {
    const fixture = buildSyntheticFixtureGalaxyArtifacts({
      structures: BASE_FIXTURE_STRUCTURES,
      generatedAt: '2026-01-01T00:00:00.000Z',
    });

    const macro = decodeGalaxyField(fixture.macroBuffer);
    const local = decodeGalaxyField(fixture.localBuffer);
    expect(macro.dims).toEqual({ nx: 32, ny: 32, nz: 8 });
    expect(local.dims).toEqual({ nx: 16, ny: 16, nz: 8 });
    expect(extractMidplaneSlice(macro).rgba.byteLength).toBe(32 * 32 * 4);
    expect(fixture.manifest.tiles.some((t) => t.lod === 0)).toBe(true);
    expect(fixture.manifest.tiles.some((t) => t.lod === 1)).toBe(true);
    expect(fixture.manifest.tiles.some((t) => t.lod === 2)).toBe(true);

    const lod0FixtureIds = new Set<string>();
    const nonLod0FixtureIds = new Set<string>();
    for (const tile of fixture.manifest.tiles) {
      const buf = fixture.tileBuffers.get(tile.logicalPath);
      expect(buf).toBeDefined();
      const decoded = decodeGalaxyTile(buf!);
      expect(decoded.lod).toBe(tile.lod);
      const localBubbleMesh = decoded.meshes.find((m) => m.entityId === 'local-bubble');
      if (localBubbleMesh) {
        expect(localBubbleMesh.centerKpc[0]).toBeCloseTo(0.02, 3);
        expect(localBubbleMesh.centerKpc[1]).toBeCloseTo(0.01, 3);
        expect(localBubbleMesh.centerKpc[2]).toBeCloseTo(0.02, 3);
      }
      for (const ell of decoded.ellipsoids) {
        if (!ell.entityId.startsWith('fixture-arm-region-')) continue;
        if (tile.lod === 0) {
          lod0FixtureIds.add(ell.entityId);
          expect(ell.characteristicRadiusPc).toBe(100);
          expect(ell.semiAxesKpc).toEqual([Math.fround(0.1), Math.fround(0.1), Math.fround(0.1)]);
          const distQuadrant = Math.hypot(
            ell.centerKpc[0] - 0.4,
            ell.centerKpc[1] - 0.2,
            ell.centerKpc[2],
          );
          const distLanding = Math.hypot(
            ell.centerKpc[0] - 4.2,
            ell.centerKpc[1],
            ell.centerKpc[2],
          );
          const distSol = Math.hypot(ell.centerKpc[0], ell.centerKpc[1], ell.centerKpc[2]);
          expect(distQuadrant).toBeGreaterThan(0.86);
          expect(distQuadrant).toBeLessThanOrEqual(3.009);
          expect(distLanding).toBeLessThanOrEqual(8.023);
          expect(distSol).toBeGreaterThan(0.55);
        } else {
          nonLod0FixtureIds.add(ell.entityId);
        }
      }
    }
    expect(lod0FixtureIds.size).toBe(96);
    expect(nonLod0FixtureIds.size).toBe(0);

    const lod1QuadrantRegions: Array<{ id: string; distQuadrant: number }> = [];
    for (const tile of fixture.manifest.tiles) {
      if (tile.lod !== 1) continue;
      const decoded = decodeGalaxyTile(fixture.tileBuffers.get(tile.logicalPath)!);
      for (const ell of decoded.ellipsoids) {
        if (!ell.entityId.startsWith('fixture-lod1-region-')) continue;
        const distQuadrant = Math.hypot(
          ell.centerKpc[0] - 0.4,
          ell.centerKpc[1] - 0.2,
          ell.centerKpc[2],
        );
        lod1QuadrantRegions.push({ id: ell.entityId, distQuadrant });
      }
    }
    expect(lod1QuadrantRegions.length).toBeGreaterThanOrEqual(14);
    const inTier1 = lod1QuadrantRegions.filter((r) => r.distQuadrant <= 0.6304 + 0.03);
    const inTier2 = lod1QuadrantRegions.filter((r) => r.distQuadrant <= 0.4011 + 0.03);
    expect(inTier1.length).toBeGreaterThanOrEqual(14);
    expect(inTier2.length).toBeLessThanOrEqual(6);
  }, 20_000);
});
