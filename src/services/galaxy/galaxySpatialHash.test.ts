import { afterEach, describe, expect, it, vi } from 'vitest';
import { GALAXY_CONFIDENCE_CONFIRMED } from '../../config/galacticConstants';
import {
  GalaxyHullKindCode,
  type GalaxyTileEllipsoidRecord,
  type GalaxyTileEntityMetadata,
  type GalaxyTileMeshBlock,
} from '../../utils/galaxyTileCodec';
import { resetDeviceTierRuntimeState } from '../deviceTierService';
import {
  GalaxySpatialHashGrid,
  MAX_BULK_CLUSTER_RADIUS_PC,
  buildSpatialIndexItemsFromTileEntities,
  type GalaxySpatialIndexItem,
} from './galaxySpatialHash';
import { MAX_RENDERABLE_ELLIPSOID_SEMI_AXIS_PC } from '../../types/galaxyShards';

function makePointItem(
  entityId: string,
  center: readonly [number, number, number],
  characteristicRadius: number,
  isLandmark: boolean,
): GalaxySpatialIndexItem {
  const [cx, cy, cz] = center;
  const r = Math.max(0, characteristicRadius);
  return {
    entityId,
    name: entityId.toUpperCase(),
    kindCode: GalaxyHullKindCode.StellarCluster,
    reticleType: isLandmark ? 'barycentre' : 'stellar-cluster',
    confidenceCode: GALAXY_CONFIDENCE_CONFIRMED,
    center,
    characteristicRadius: r,
    aabb: [cx - r, cy - r, cz - r, cx + r, cy + r, cz + r],
    isLandmark,
  };
}

describe('galaxySpatialHash', () => {
  afterEach(() => {
    resetDeviceTierRuntimeState();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  describe('buildSpatialIndexItemsFromTileEntities', () => {
    it('derives exact oriented-ellipsoid AABBs, mesh AABBs, reticleType, and landmark flags in pc', () => {
      const halfAngle = Math.PI / 8;
      const ellipsoid: GalaxyTileEllipsoidRecord = {
        entityId: 'co-miville-12',
        name: 'Cloud 12',
        kindCode: GalaxyHullKindCode.MolecularCloud,
        confidenceCode: GALAXY_CONFIDENCE_CONFIRMED,
        reticleType: 'nebula',
        isLandmark: false,
        isRenderEligible: true,
        characteristicRadiusPc: 400,
        center: [2_000, 3_000, -1_000],
        semiAxes: [400, 200, 200],
        quaternion: [0, 0, Math.sin(halfAngle), Math.cos(halfAngle)],
      };

      const mesh: GalaxyTileMeshBlock<Uint16Array> = {
        entityId: 'radcliffe-1',
        name: 'Radcliffe Spine',
        kindCode: GalaxyHullKindCode.RadcliffeSpine,
        confidenceCode: GALAXY_CONFIDENCE_CONFIRMED,
        reticleType: 'ism',
        isLandmark: false,
        isRenderEligible: true,
        characteristicRadiusPc: 350,
        center: [0, -1_000, 0],
        positions: new Float32Array([-1_200, -2_000, -300, 1_400, 200, 500, 100, -1_000, 0]),
        normals: new Float32Array(9),
        indices: new Uint16Array([0, 1, 2]),
      };

      const landmarkMeta: GalaxyTileEntityMetadata = {
        entityId: 'galactic-centre',
        name: 'Galactic Centre',
        kindCode: GalaxyHullKindCode.StellarCluster,
        confidenceCode: GALAXY_CONFIDENCE_CONFIRMED,
        reticleType: 'barycentre',
        isLandmark: true,
        isRenderEligible: false,
        characteristicRadiusPc: 150,
        center: [8_178, 0, 0],
      };

      const items = buildSpatialIndexItemsFromTileEntities([ellipsoid, mesh, landmarkMeta]);
      expect(items).toHaveLength(3);

      const expectedHalfExtent = Math.hypot(400 * Math.SQRT1_2, 200 * Math.SQRT1_2);
      const ellItem = items[0];
      expect(ellItem?.isLandmark).toBe(false);
      expect(ellItem?.reticleType).toBe('nebula');
      expect(ellItem?.ellipsoid).toEqual({
        semiAxes: ellipsoid.semiAxes,
        quaternion: ellipsoid.quaternion,
      });
      expect(ellItem?.aabb[0]).toBeCloseTo(2_000 - expectedHalfExtent, 3);
      expect(ellItem?.aabb[3]).toBeCloseTo(2_000 + expectedHalfExtent, 3);
      expect(ellItem?.aabb[1]).toBeCloseTo(3_000 - expectedHalfExtent, 3);
      expect(ellItem?.aabb[4]).toBeCloseTo(3_000 + expectedHalfExtent, 3);
      expect(ellItem?.aabb[2]).toBeCloseTo(-1_200, 3);
      expect(ellItem?.aabb[5]).toBeCloseTo(-800, 3);

      const meshItem = items[1];
      expect(meshItem?.isLandmark).toBe(false);
      expect(meshItem?.reticleType).toBe('ism');
      expect(meshItem?.meshPositions).toBe(mesh.positions);
      expect(meshItem?.meshIndices).toBe(mesh.indices);
      expect(meshItem?.aabb).toEqual([-1_200, -2_000, -300, 1_400, 200, 500]);

      const landmarkItem = items[2];
      expect(landmarkItem?.isLandmark).toBe(true);
      expect(landmarkItem?.reticleType).toBe('barycentre');
      expect(landmarkItem?.characteristicRadius).toBeCloseTo(150, 4);
      expect(landmarkItem?.aabb[0]).toBeCloseTo(8_028, 4);
      expect(landmarkItem?.aabb[3]).toBeCloseTo(8_328, 4);
    });

    it('clamps non-landmark cluster radii to 50 pc and gas ellipsoids to 450 pc while preserving landmarks', () => {
      const ngcCluster: GalaxyTileEntityMetadata = {
        entityId: 'ngc-2244',
        name: 'NGC 2244',
        kindCode: GalaxyHullKindCode.StellarCluster,
        confidenceCode: GALAXY_CONFIDENCE_CONFIRMED,
        reticleType: 'stellar-cluster',
        isLandmark: false,
        isRenderEligible: false,
        characteristicRadiusPc: 5_500,
        center: [1_500, -500, 100],
      };

      const ngcEllipsoidCluster: GalaxyTileEllipsoidRecord = {
        entityId: 'ngc-outlier-ell',
        name: 'NGC Outlier Ellipsoid',
        kindCode: GalaxyHullKindCode.StellarCluster,
        confidenceCode: GALAXY_CONFIDENCE_CONFIRMED,
        reticleType: 'stellar-cluster',
        isLandmark: false,
        isRenderEligible: false,
        characteristicRadiusPc: 4_200,
        center: [3_000, 1_000, 0],
        semiAxes: [4_200, 1_500, 20],
        quaternion: [0, 0, 0, 1],
      };

      const bulkGasOutlier: GalaxyTileEllipsoidRecord = {
        entityId: 'co-miville-outlier',
        name: 'Outlier Cloud',
        kindCode: GalaxyHullKindCode.MolecularCloud,
        confidenceCode: GALAXY_CONFIDENCE_CONFIRMED,
        reticleType: 'nebula',
        isLandmark: false,
        isRenderEligible: false,
        characteristicRadiusPc: 2_500,
        center: [-2_000, 1_000, 0],
        semiAxes: [2_500, 900, 200],
        quaternion: [0, 0, 0, 1],
      };

      const bulkGasPoint: GalaxyTileEntityMetadata = {
        entityId: 'hii-wise-outlier',
        name: 'Outlier HII',
        kindCode: GalaxyHullKindCode.HiiRegion,
        confidenceCode: GALAXY_CONFIDENCE_CONFIRMED,
        reticleType: 'nebula',
        isLandmark: false,
        isRenderEligible: true,
        characteristicRadiusPc: 1_800,
        center: [500, 2_000, 0],
      };

      const canonicalLandmark: GalaxyTileEntityMetadata = {
        entityId: 'perseus-arm',
        name: 'Perseus Arm',
        kindCode: GalaxyHullKindCode.StellarCluster,
        confidenceCode: GALAXY_CONFIDENCE_CONFIRMED,
        reticleType: 'barycentre',
        isLandmark: true,
        isRenderEligible: false,
        characteristicRadiusPc: 3_200,
        center: [2_200, 0, 0],
      };

      const items = buildSpatialIndexItemsFromTileEntities([
        ngcCluster,
        ngcEllipsoidCluster,
        bulkGasOutlier,
        bulkGasPoint,
        canonicalLandmark,
      ]);

      expect(MAX_BULK_CLUSTER_RADIUS_PC).toBe(50);
      expect(MAX_RENDERABLE_ELLIPSOID_SEMI_AXIS_PC).toBe(450);

      expect(items[0]?.characteristicRadius).toBeCloseTo(50, 4);
      expect(items[0]?.aabb[0]).toBeCloseTo(1_450, 4);
      expect(items[0]?.aabb[3]).toBeCloseTo(1_550, 4);

      expect(items[1]?.characteristicRadius).toBeCloseTo(50, 4);
      expect(items[1]?.ellipsoid?.semiAxes).toEqual([50, 50, 20]);

      expect(items[2]?.characteristicRadius).toBeCloseTo(450, 4);
      expect(items[2]?.ellipsoid?.semiAxes).toEqual([450, 450, 200]);

      expect(items[3]?.characteristicRadius).toBeCloseTo(450, 4);
      expect(items[3]?.aabb[0]).toBeCloseTo(50, 4);
      expect(items[3]?.aabb[3]).toBeCloseTo(950, 4);

      expect(items[4]?.isLandmark).toBe(true);
      expect(items[4]?.characteristicRadius).toBeCloseTo(3_200, 4);
      expect(items[4]?.aabb[0]).toBeCloseTo(-1_000, 4);
      expect(items[4]?.aabb[3]).toBeCloseTo(5_400, 4);
    });
  });

  describe('GalaxySpatialHashGrid ID and slug lookup', () => {
    it('indexes items by exact ID and normalised URL slug in O(1)', () => {
      const a = makePointItem('alpha-cloud', [1_500, 1_500, 1_500], 3_000, false);
      const b = makePointItem('beta-cloud', [40_000, 40_000, 40_000], 1_000, false);
      const grid = new GalaxySpatialHashGrid([a, b], 2_000);

      expect(grid.itemCount).toBe(2);
      expect(grid.cellSize).toBe(2_000);
      expect(grid.cellCount).toBeGreaterThan(1);
      expect(grid.getItemIndexById('alpha-cloud')).toBe(0);
      expect(grid.getItemIndexByIdOrSlug('beta-cloud')).toBe(1);
      expect(grid.getItemIndexByIdOrSlug('BETA-CLOUD')).toBe(1);
      expect(grid.resolveByIdOrSlug('alpha cloud')).toBe(a);
      expect(grid.getItemIndexByIdOrSlug('missing')).toBeUndefined();
      expect(grid.resolveByIdOrSlug('missing')).toBeUndefined();
    });
  });
});
