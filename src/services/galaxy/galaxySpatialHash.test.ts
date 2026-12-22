import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GALAXY_CONFIDENCE_CONFIRMED } from '../../config/galacticConstants';
import {
  GalaxyHullKindCode,
  type GalaxyTileEllipsoidRecord,
  type GalaxyTileEntityMetadata,
  type GalaxyTileMeshBlock,
} from '../../utils/galaxyTileCodec';
import {
  resetDeviceTierRuntimeState,
  setRuntimeCutoffMultiplier,
} from '../deviceTierService';
import {
  GalaxySpatialHashGrid,
  MAX_BULK_CLUSTER_RADIUS_KPC,
  buildSpatialIndexItemsFromTileEntities,
  computeOrientedEllipsoidAabbKpc,
  intersectsSphereAabbKpc,
  intersectsSphereOrientedEllipsoidKpc,
  type GalaxySpatialIndexItem,
} from './galaxySpatialHash';
import { MAX_RENDERABLE_ELLIPSOID_SEMI_AXIS_KPC } from './galaxyTileMeshPacker';
import {
  GalaxyApertureThrottleController,
  LANDMARK_PROMINENCE_WEIGHT,
  MIN_PROMINENCE_RADIUS_KPC,
  THROTTLE_INTERVAL_MS,
  areOrderedIdsEqual,
  computeAngularProminenceScore,
  rankGalaxyApertureCandidates,
} from './galaxyApertureRanking';

function makePointItem(
  entityId: string,
  centerKpc: readonly [number, number, number],
  characteristicRadiusKpc: number,
  isLandmark?: boolean,
): GalaxySpatialIndexItem {
  const [cx, cy, cz] = centerKpc;
  const r = Math.max(0, characteristicRadiusKpc);
  return {
    entityId,
    name: entityId.toUpperCase(),
    kindCode: GalaxyHullKindCode.StellarCluster,
    confidenceCode: GALAXY_CONFIDENCE_CONFIRMED,
    centerKpc,
    characteristicRadiusKpc: r,
    aabbKpc: [cx - r, cy - r, cz - r, cx + r, cy + r, cz + r],
    isLandmark: isLandmark ?? !entityId.startsWith('cluster-'),
  };
}

describe('galaxySpatialHash', () => {
  afterEach(() => {
    resetDeviceTierRuntimeState();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  describe('buildSpatialIndexItemsFromTileEntities', () => {
    it('derives exact oriented-ellipsoid world AABBs, mesh AABBs, and landmark flags', () => {
      const angleRad = Math.PI / 4;
      const halfAngle = angleRad / 2;
      const ellipsoid: GalaxyTileEllipsoidRecord = {
        entityId: 'co-miville-12',
        name: 'Cloud 12',
        kindCode: GalaxyHullKindCode.MolecularCloud,
        confidenceCode: GALAXY_CONFIDENCE_CONFIRMED,
        characteristicRadiusPc: 400,
        centerKpc: [2, 3, -1],
        semiAxesKpc: [0.4, 0.2, 0.2],
        quaternion: [0, 0, Math.sin(halfAngle), Math.cos(halfAngle)],
      };

      const mesh: GalaxyTileMeshBlock<Uint16Array> = {
        entityId: 'radcliffe-1',
        name: 'Radcliffe Spine',
        kindCode: GalaxyHullKindCode.RadcliffeSpine,
        confidenceCode: GALAXY_CONFIDENCE_CONFIRMED,
        characteristicRadiusPc: 350,
        centerKpc: [0, -1, 0],
        positionsKpc: new Float32Array([-1.2, -2.0, -0.3, 1.4, 0.2, 0.5, 0.1, -1.0, 0.0]),
        normals: new Float32Array(9),
        indices: new Uint16Array([0, 1, 2]),
      };

      const landmarkMeta: GalaxyTileEntityMetadata = {
        entityId: 'galactic-centre',
        name: 'Galactic Centre',
        kindCode: GalaxyHullKindCode.StellarCluster,
        confidenceCode: GALAXY_CONFIDENCE_CONFIRMED,
        characteristicRadiusPc: 150,
        centerKpc: [8.178, 0, 0],
      };

      const items = buildSpatialIndexItemsFromTileEntities([ellipsoid, mesh, landmarkMeta]);
      expect(items).toHaveLength(3);

      const expectedHalfExtent = Math.hypot(0.4 * Math.SQRT1_2, 0.2 * Math.SQRT1_2);
      const ellItem = items[0];
      expect(ellItem?.isLandmark).toBe(false);
      expect(ellItem?.ellipsoid).toEqual({
        semiAxesKpc: ellipsoid.semiAxesKpc,
        quaternion: ellipsoid.quaternion,
      });
      expect(ellItem?.aabbKpc[0]).toBeCloseTo(2 - expectedHalfExtent, 5);
      expect(ellItem?.aabbKpc[3]).toBeCloseTo(2 + expectedHalfExtent, 5);
      expect(ellItem?.aabbKpc[1]).toBeCloseTo(3 - expectedHalfExtent, 5);
      expect(ellItem?.aabbKpc[4]).toBeCloseTo(3 + expectedHalfExtent, 5);
      expect(ellItem?.aabbKpc[2]).toBeCloseTo(-1.2, 5);
      expect(ellItem?.aabbKpc[5]).toBeCloseTo(-0.8, 5);

      const meshItem = items[1];
      expect(meshItem?.isLandmark).toBe(false);
      expect(meshItem?.meshPositions).toBe(mesh.positionsKpc);
      expect(meshItem?.meshIndices).toBe(mesh.indices);
      expect(meshItem?.aabbKpc[0]).toBeCloseTo(-1.2, 5);
      expect(meshItem?.aabbKpc[1]).toBeCloseTo(-2.0, 5);
      expect(meshItem?.aabbKpc[2]).toBeCloseTo(-0.3, 5);
      expect(meshItem?.aabbKpc[3]).toBeCloseTo(1.4, 5);
      expect(meshItem?.aabbKpc[4]).toBeCloseTo(0.2, 5);
      expect(meshItem?.aabbKpc[5]).toBeCloseTo(0.5, 5);

      const landmarkItem = items[2];
      expect(landmarkItem?.isLandmark).toBe(true);
      expect(landmarkItem?.characteristicRadiusKpc).toBeCloseTo(0.15, 6);
      expect(landmarkItem?.aabbKpc[0]).toBeCloseTo(8.028, 6);
      expect(landmarkItem?.aabbKpc[3]).toBeCloseTo(8.328, 6);
    });

    it('clamps bulk ngc-* cluster radii to 0.05 kpc and bulk gas ellipsoids to 0.45 kpc while preserving landmarks', () => {
      const ngcCluster: GalaxyTileEntityMetadata = {
        entityId: 'ngc-2244',
        name: 'NGC 2244',
        kindCode: GalaxyHullKindCode.StellarCluster,
        confidenceCode: GALAXY_CONFIDENCE_CONFIRMED,
        characteristicRadiusPc: 5500,
        centerKpc: [1.5, -0.5, 0.1],
      };

      const ngcEllipsoidCluster: GalaxyTileEllipsoidRecord = {
        entityId: 'ngc-outlier-ell',
        name: 'NGC Outlier Ellipsoid',
        kindCode: GalaxyHullKindCode.StellarCluster,
        confidenceCode: GALAXY_CONFIDENCE_CONFIRMED,
        characteristicRadiusPc: 4200,
        centerKpc: [3.0, 1.0, 0.0],
        semiAxesKpc: [4.2, 1.5, 0.02],
        quaternion: [0, 0, 0, 1],
      };

      const bulkGasOutlier: GalaxyTileEllipsoidRecord = {
        entityId: 'co-miville-outlier',
        name: 'Outlier Cloud',
        kindCode: GalaxyHullKindCode.MolecularCloud,
        confidenceCode: GALAXY_CONFIDENCE_CONFIRMED,
        characteristicRadiusPc: 2500,
        centerKpc: [-2.0, 1.0, 0.0],
        semiAxesKpc: [2.5, 0.9, 0.2],
        quaternion: [0, 0, 0, 1],
      };

      const bulkGasPoint: GalaxyTileEntityMetadata = {
        entityId: 'hii-wise-outlier',
        name: 'Outlier HII',
        kindCode: GalaxyHullKindCode.HiiRegion,
        confidenceCode: GALAXY_CONFIDENCE_CONFIRMED,
        characteristicRadiusPc: 1800,
        centerKpc: [0.5, 2.0, 0.0],
      };

      const canonicalLandmark: GalaxyTileEntityMetadata = {
        entityId: 'perseus-arm',
        name: 'Perseus Arm',
        kindCode: GalaxyHullKindCode.StellarCluster,
        confidenceCode: GALAXY_CONFIDENCE_CONFIRMED,
        characteristicRadiusPc: 3200,
        centerKpc: [2.2, 0.0, 0.0],
      };

      const items = buildSpatialIndexItemsFromTileEntities([
        ngcCluster,
        ngcEllipsoidCluster,
        bulkGasOutlier,
        bulkGasPoint,
        canonicalLandmark,
      ]);

      expect(MAX_BULK_CLUSTER_RADIUS_KPC).toBe(0.05);
      expect(MAX_RENDERABLE_ELLIPSOID_SEMI_AXIS_KPC).toBe(0.45);

      const clusterItem = items[0];
      expect(clusterItem?.isLandmark).toBe(false);
      expect(clusterItem?.characteristicRadiusKpc).toBeCloseTo(0.05, 6);
      expect(clusterItem?.aabbKpc[0]).toBeCloseTo(1.5 - 0.05, 6);
      expect(clusterItem?.aabbKpc[3]).toBeCloseTo(1.5 + 0.05, 6);

      const clusterEllItem = items[1];
      expect(clusterEllItem?.characteristicRadiusKpc).toBeCloseTo(0.05, 6);
      expect(clusterEllItem?.ellipsoid?.semiAxesKpc).toEqual([0.05, 0.05, 0.02]);
      expect(clusterEllItem?.aabbKpc[0]).toBeCloseTo(3.0 - 0.05, 6);
      expect(clusterEllItem?.aabbKpc[3]).toBeCloseTo(3.0 + 0.05, 6);

      const gasEllItem = items[2];
      expect(gasEllItem?.characteristicRadiusKpc).toBeCloseTo(0.45, 6);
      expect(gasEllItem?.ellipsoid?.semiAxesKpc).toEqual([0.45, 0.45, 0.2]);
      expect(gasEllItem?.aabbKpc[0]).toBeCloseTo(-2.0 - 0.45, 6);
      expect(gasEllItem?.aabbKpc[3]).toBeCloseTo(-2.0 + 0.45, 6);

      const gasPointItem = items[3];
      expect(gasPointItem?.characteristicRadiusKpc).toBeCloseTo(0.45, 6);
      expect(gasPointItem?.aabbKpc[0]).toBeCloseTo(0.5 - 0.45, 6);
      expect(gasPointItem?.aabbKpc[3]).toBeCloseTo(0.5 + 0.45, 6);

      const landmark = items[4];
      expect(landmark?.isLandmark).toBe(true);
      expect(landmark?.characteristicRadiusKpc).toBeCloseTo(3.2, 6);
      expect(landmark?.aabbKpc[0]).toBeCloseTo(2.2 - 3.2, 6);
      expect(landmark?.aabbKpc[3]).toBeCloseTo(2.2 + 3.2, 6);
    });
  });

  describe('GalaxySpatialHashGrid spatial lookup & deduplication', () => {
    it('deduplicates multi-cell items without scanning unrelated distant cells', () => {
      const multiCellItem = makePointItem('cluster-wide', [1.5, 1.5, 1.5], 3.0, false);
      const distantItem = makePointItem('cluster-far', [40, 40, 40], 1.0, false);
      const items: GalaxySpatialIndexItem[] = [multiCellItem, distantItem];
      for (let i = 0; i < 200; i++) {
        items.push(makePointItem(`cluster-bg-${i}`, [25 + i, 25, 25], 0.25, false));
      }

      const grid = new GalaxySpatialHashGrid(items, 2.0);
      const outIndices: number[] = [];
      const hitCount = grid.querySphere(0, 0, 0, 2.0, outIndices);

      expect(hitCount).toBe(1);
      expect(outIndices).toEqual([0]);

      const secondCount = grid.querySphere(0, 0, 0, 2.0, outIndices);
      expect(secondCount).toBe(1);
      expect(outIndices).toEqual([0]);
    });

    it('handles exact sphere-AABB interior, face, and corner intersection boundaries', () => {
      const aabb: readonly [number, number, number, number, number, number] = [1, 1, 1, 3, 3, 3];
      expect(intersectsSphereAabbKpc(2, 2, 2, 0.01, aabb)).toBe(true);
      expect(intersectsSphereAabbKpc(0.5, 2, 2, 0.5 * 0.5, aabb)).toBe(true);
      expect(intersectsSphereAabbKpc(0.49, 2, 2, 0.5 * 0.5, aabb)).toBe(false);
      expect(intersectsSphereAabbKpc(0, 0, 0, 3.0, aabb)).toBe(true);
      expect(intersectsSphereAabbKpc(0, 0, 0, 2.99, aabb)).toBe(false);
    });

    it('performs exact rotated sphere-oriented-ellipsoid intersection beyond AABB overlap', () => {
      const halfAngle = Math.PI / 8;
      const ellipsoid = {
        semiAxesKpc: [4, 0.2, 0.2] as const,
        quaternion: [0, 0, Math.sin(halfAngle), Math.cos(halfAngle)] as const,
      };
      const center = [0, 0, 0] as const;
      const aabb = computeOrientedEllipsoidAabbKpc(center, ellipsoid.semiAxesKpc, ellipsoid.quaternion);

      const cornerSphereCenter: readonly [number, number, number] = [-2.5, 2.5, 0];
      const testRadius = 0.5;
      expect(
        intersectsSphereAabbKpc(
          cornerSphereCenter[0],
          cornerSphereCenter[1],
          cornerSphereCenter[2],
          testRadius * testRadius,
          aabb,
        ),
      ).toBe(true);
      expect(
        intersectsSphereOrientedEllipsoidKpc(
          cornerSphereCenter[0],
          cornerSphereCenter[1],
          cornerSphereCenter[2],
          testRadius,
          center,
          ellipsoid,
        ),
      ).toBe(false);

      const item: GalaxySpatialIndexItem = {
        entityId: 'co-miville-rotated',
        name: 'Rotated Filament',
        kindCode: GalaxyHullKindCode.MolecularCloud,
        confidenceCode: GALAXY_CONFIDENCE_CONFIRMED,
        centerKpc: center,
        characteristicRadiusKpc: 4.0,
        aabbKpc: aabb,
        ellipsoid,
        isLandmark: false,
      };

      const grid = new GalaxySpatialHashGrid([item], 1.0);
      const out: number[] = [];

      expect(grid.querySphere(cornerSphereCenter[0], cornerSphereCenter[1], cornerSphereCenter[2], testRadius, out)).toBe(0);
      expect(grid.queryAabbOverlappingSphereIndices(cornerSphereCenter, testRadius, out)).toBe(1);
      expect(out).toEqual([0]);
      expect(grid.querySphere(2.0, 2.0, 0, 0.1, out)).toBe(1);
      expect(grid.querySphere(1.5, 1.5 + 0.35, 0, 0.2, out)).toBe(1);
      expect(grid.querySphere(1.5, 1.5 + 0.6, 0, 0.2, out)).toBe(0);
    });

    it('normalises unnormalised 3D-rotated quaternions accurately without heap allocation and handles degenerate quaternions', () => {
      const ellipsoid = {
        semiAxesKpc: [3.0, 0.2, 0.2] as const,
        quaternion: [0, 0, 2 * Math.SQRT1_2, 2 * Math.SQRT1_2] as const,
      };
      const center = [1, 2, -1] as const;

      expect(intersectsSphereOrientedEllipsoidKpc(1, 4.5, -1, 0.1, center, ellipsoid)).toBe(true);
      expect(intersectsSphereOrientedEllipsoidKpc(3.5, 2, -1, 0.1, center, ellipsoid)).toBe(false);

      const multiAxisEllipsoid = {
        semiAxesKpc: [2.0, 0.25, 0.25] as const,
        quaternion: [1, 1, 1, 1] as const,
      };
      expect(intersectsSphereOrientedEllipsoidKpc(1, 2 + 1.5, -1, 0.15, center, multiAxisEllipsoid)).toBe(true);
      expect(intersectsSphereOrientedEllipsoidKpc(1 + 1.5, 2, -1, 0.15, center, multiAxisEllipsoid)).toBe(false);

      const zeroQuatEllipsoid = {
        semiAxesKpc: [2.0, 0.25, 0.25] as const,
        quaternion: [0, 0, 0, 0] as const,
      };
      expect(intersectsSphereOrientedEllipsoidKpc(2.5, 2, -1, 0.1, center, zeroQuatEllipsoid)).toBe(true);
      expect(intersectsSphereOrientedEllipsoidKpc(1, 3.0, -1, 0.1, center, zeroQuatEllipsoid)).toBe(false);

      const nanEllipsoid = {
        semiAxesKpc: [Number.NaN, 0.25, Number.POSITIVE_INFINITY] as const,
        quaternion: [0, 0, 0, 1] as const,
      };
      const nanAabb = computeOrientedEllipsoidAabbKpc(center, nanEllipsoid.semiAxesKpc, nanEllipsoid.quaternion);
      expect(nanAabb.every(Number.isFinite)).toBe(true);
      expect(intersectsSphereOrientedEllipsoidKpc(1, 2, -1, 0.1, center, nanEllipsoid)).toBe(true);
    });

    it('queryCentersInSphere excludes overlapping ellipsoids and AABBs whose centerKpc lies outside radiusKpc and deduplicates multi-cell hits', () => {
      const overlappingEllipsoid: GalaxySpatialIndexItem = {
        entityId: 'ell-overlapping',
        name: 'Overlapping Ellipsoid',
        kindCode: GalaxyHullKindCode.MolecularCloud,
        confidenceCode: GALAXY_CONFIDENCE_CONFIRMED,
        centerKpc: [3.0, 0, 0],
        characteristicRadiusKpc: 2.5,
        aabbKpc: [0.5, -1, -1, 5.5, 1, 1],
        ellipsoid: { semiAxesKpc: [2.5, 1.0, 1.0], quaternion: [0, 0, 0, 1] },
        isLandmark: false,
      };
      const overlappingAabb: GalaxySpatialIndexItem = {
        entityId: 'aabb-overlapping',
        name: 'Overlapping AABB',
        kindCode: GalaxyHullKindCode.CavityBubble,
        confidenceCode: GALAXY_CONFIDENCE_CONFIRMED,
        centerKpc: [0, 2.5, 0],
        characteristicRadiusKpc: 2.0,
        aabbKpc: [-2, 0.5, -2, 2, 4.5, 2],
        isLandmark: true,
      };
      const boundaryHit = makePointItem('boundary-hit', [0, 0, 2.0], 0.5, false);
      const interiorMultiCell = makePointItem('interior-multi', [1.0, 1.0, 0], 3.0, true);

      const grid = new GalaxySpatialHashGrid(
        [overlappingEllipsoid, overlappingAabb, boundaryHit, interiorMultiCell],
        1.0,
      );

      const outIndices: number[] = [];
      expect(grid.querySphere(0, 0, 0, 2.0, outIndices)).toBe(4);

      const centerHits = grid.queryCentersInSphere([0, 0, 0], 2.0);
      expect(centerHits.map((item) => item.entityId).sort()).toEqual([
        'boundary-hit',
        'interior-multi',
      ]);
      expect(grid.queryCentersInSphere([0, 0, 0], -1)).toEqual([]);

      const centerIndices: number[] = [999, 998, 997];
      expect(grid.queryCenterIndicesInSphere([0, 0, 0], 2.0, centerIndices)).toBe(2);
      expect(centerIndices).toHaveLength(2);
      expect(centerIndices.map((idx) => grid.items[idx]?.entityId).sort()).toEqual([
        'boundary-hit',
        'interior-multi',
      ]);
      expect(grid.queryCenterIndicesInSphere([0, 0, 0], -1, centerIndices)).toBe(0);
      expect(centerIndices).toEqual([]);
    });
  });

  describe('rankGalaxyApertureCandidates', () => {
    it('ranks by dNearSq ascending, tie-breaks deterministically, and exposes anchor clamping', () => {
      const items: GalaxySpatialIndexItem[] = [
        makePointItem('cluster-z-tie', [4, 0, 0], 0.5, false),
        makePointItem('cluster-a-tie', [-4, 0, 0], 0.5, false),
        makePointItem('cluster-big', [4, 0, 0], 1.2, false),
        makePointItem('landmark-alpha', [4, 0, 0], 0.6, true),
        makePointItem('landmark-beta', [2, 0, 0], 0.2, true),
      ];
      for (let i = 0; i < 12; i++) {
        items.push(makePointItem(`cluster-extra-${String(i).padStart(2, '0')}`, [5 + i * 0.1, 0, 0], 0.2, false));
      }

      const grid = new GalaxySpatialHashGrid(items, 2.0);
      const result = rankGalaxyApertureCandidates({
        grid,
        focusKpc: [0, 0, 0],
        apertureRadiusKpc: 10,
        viewportWidthPx: 1440,
      });

      const landmarkAlphaScore = computeAngularProminenceScore(0.6, 4, true);
      expect(landmarkAlphaScore).toBeCloseTo((0.6 / 4) * LANDMARK_PROMINENCE_WEIGHT, 8);
      expect(computeAngularProminenceScore(0, 0, false)).toBeCloseTo(
        MIN_PROMINENCE_RADIUS_KPC / MIN_PROMINENCE_RADIUS_KPC,
        8,
      );

      expect(result.orderedIds).toHaveLength(17);
      expect(result.orderedIds[0]).toBe('landmark-beta');
      expect(result.orderedIds[1]).toBe('cluster-big');
      expect(result.orderedIds[2]).toBe('landmark-alpha');
      expect(result.orderedIds[3]).toBe('cluster-a-tie');
      expect(result.orderedIds[4]).toBe('cluster-z-tie');
      expect(result.rankedItems[0]?.isAnchorClamped).toBe(false);
    });

    it('enforces all-or-nothing active cutoff (40 / 60 / 96) and scales with runtimeCutoffMultiplier', () => {
      const items: GalaxySpatialIndexItem[] = [];
      for (let i = 0; i < 70; i++) {
        items.push(
          makePointItem(
            `cluster-${String(i).padStart(3, '0')}`,
            [1 + i * 0.05, 0, 0],
            0.1,
            false,
          ),
        );
      }
      const grid = new GalaxySpatialHashGrid(items, 2.0);

      const desktop = rankGalaxyApertureCandidates({
        grid,
        focusKpc: [0, 0, 0],
        apertureRadiusKpc: 15,
        viewportWidthPx: 1440,
      });
      expect(desktop.totalInApertureCount).toBe(70);
      expect(desktop.effectiveCutoff).toBe(96);
      expect(desktop.orderedIds).toHaveLength(70);

      const tablet = rankGalaxyApertureCandidates({
        grid,
        focusKpc: [0, 0, 0],
        apertureRadiusKpc: 15,
        viewportWidthPx: 800,
      });
      expect(tablet.totalInApertureCount).toBe(70);
      expect(tablet.effectiveCutoff).toBe(60);
      expect(tablet.orderedIds).toEqual([]);
      expect(tablet.rankedItems).toEqual([]);

      const mobile = rankGalaxyApertureCandidates({
        grid,
        focusKpc: [0, 0, 0],
        apertureRadiusKpc: 15,
        viewportWidthPx: 390,
      });
      expect(mobile.effectiveCutoff).toBe(40);
      expect(mobile.orderedIds).toEqual([]);

      setRuntimeCutoffMultiplier(0.5);
      const scaledDesktop = rankGalaxyApertureCandidates({
        grid,
        focusKpc: [0, 0, 0],
        apertureRadiusKpc: 15,
        viewportWidthPx: 1440,
      });
      expect(scaledDesktop.effectiveCutoff).toBe(48);
      expect(scaledDesktop.orderedIds).toEqual([]);
    });
  });

  describe('areOrderedIdsEqual & GalaxyApertureThrottleController', () => {
    beforeEach(() => {
      vi.useFakeTimers();
      vi.setSystemTime(new Date('2026-01-01T00:00:00.000Z'));
    });

    it('compares ordered entity ID lists strictly by length and element order', () => {
      expect(areOrderedIdsEqual(['a', 'b'], ['a', 'b'])).toBe(true);
      expect(areOrderedIdsEqual(['a', 'b'], ['b', 'a'])).toBe(false);
      expect(areOrderedIdsEqual(['a'], ['a', 'b'])).toBe(false);
      expect(areOrderedIdsEqual([], [])).toBe(true);
    });

    it('commits at <= 10 Hz during continuous motion, skips equal IDs, flushes resting state, and cancels on dispose', () => {
      const commits: Array<readonly string[]> = [];
      const controller = new GalaxyApertureThrottleController<{ readonly orderedIds: readonly string[] }>(
        (snapshot) => {
          commits.push(snapshot.orderedIds);
        },
      );

      expect(THROTTLE_INTERVAL_MS).toBe(100);

      expect(controller.submit({ orderedIds: ['a', 'b'] })).toBe(true);
      expect(commits).toEqual([['a', 'b']]);

      expect(controller.submit({ orderedIds: ['a', 'b'] })).toBe(false);
      expect(commits).toHaveLength(1);

      for (let t = 16; t <= 352; t += 16) {
        vi.advanceTimersByTime(16);
        controller.submit({ orderedIds: [`frame-${t}`] });
      }

      expect(commits.length).toBeLessThanOrEqual(4);
      expect(commits.length).toBeGreaterThanOrEqual(3);

      vi.advanceTimersByTime(100);
      expect(commits[commits.length - 1]).toEqual(['frame-352']);

      const countBeforeEqual = commits.length;
      controller.submit({ orderedIds: ['frame-352'] });
      vi.advanceTimersByTime(200);
      expect(commits).toHaveLength(countBeforeEqual);

      controller.submit({ orderedIds: ['pending-after-idle'] });
      const countAtSubmit = commits.length;
      controller.submit({ orderedIds: ['pending-final'] });
      controller.dispose();
      vi.advanceTimersByTime(500);
      expect(commits).toHaveLength(countAtSubmit);
    });

    it('commits frame-only moves when force=true while respecting the single 100 ms throttle interval', () => {
      const commits: Array<{ readonly orderedIds: readonly string[]; readonly tick: number }> = [];
      const controller = new GalaxyApertureThrottleController<{
        readonly orderedIds: readonly string[];
        readonly tick: number;
      }>((snapshot) => {
        commits.push(snapshot);
      });

      expect(controller.submit({ orderedIds: ['a'], tick: 0 })).toBe(true);
      expect(commits).toHaveLength(1);

      expect(controller.submit({ orderedIds: ['a'], tick: 1 }, false)).toBe(false);
      vi.advanceTimersByTime(100);
      expect(commits).toHaveLength(1);

      vi.advanceTimersByTime(50);
      expect(controller.submit({ orderedIds: ['a'], tick: 2 }, true)).toBe(true);
      expect(commits).toHaveLength(2);
      expect(commits[1]?.tick).toBe(2);

      vi.advanceTimersByTime(20);
      expect(controller.submit({ orderedIds: ['a'], tick: 3 }, true)).toBe(false);
      expect(commits).toHaveLength(2);

      vi.advanceTimersByTime(80);
      expect(commits).toHaveLength(3);
      expect(commits[2]?.tick).toBe(3);
    });
  });
});
