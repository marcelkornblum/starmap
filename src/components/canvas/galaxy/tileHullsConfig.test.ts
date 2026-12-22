import { describe, expect, it } from 'vitest';
import { GALAXY_CONFIDENCE_CONFIRMED } from '../../../config/galacticConstants';
import { GalaxySpatialHashGrid } from '../../../services/galaxy/galaxySpatialHash';
import { GalaxyHullKindCode, type GalaxyTileEntityMetadata } from '../../../utils/galaxyTileCodec';
import {
  GALAXY_TILE_HULLS_CONFIG,
  NEIGHBOURHOOD_TILE_HULLS_CONFIG,
} from './tileHullsConfig';

function makeGridWithCloud(entityId: string): GalaxySpatialHashGrid {
  return new GalaxySpatialHashGrid(
    [
      {
        entityId,
        name: 'Orion Nebula',
        kindCode: GalaxyHullKindCode.MolecularCloud,
        confidenceCode: GALAXY_CONFIDENCE_CONFIRMED,
        reticleType: 'ism',
        isLandmark: true,
        characteristicRadius: 20,
        center: [0, 0, 0],
        aabb: [-20, -20, -20, 20, 20, 20],
      },
    ],
    80,
  );
}

function makeEntity(isLandmark: boolean, isRenderEligible: boolean): GalaxyTileEntityMetadata {
  return {
    entityId: 'sample-entity',
    name: 'Sample Entity',
    kindCode: GalaxyHullKindCode.MolecularCloud,
    confidenceCode: GALAXY_CONFIDENCE_CONFIRMED,
    reticleType: 'ism',
    isLandmark,
    isRenderEligible,
    characteristicRadiusPc: 20,
    center: [0, 0, 0],
  };
}

describe('tileHullsConfig', () => {
  it('hides galaxy instanced ellipsoids only when camDistPc >= 22000', () => {
    const grid = makeGridWithCloud('orion-nebula');
    const emptyPinned = { focusedId: null, selectedId: null, hoveredId: null };
    expect(GALAXY_TILE_HULLS_CONFIG.shouldHideInstancedEllipsoids(21_999, grid, emptyPinned)).toBe(false);
    expect(GALAXY_TILE_HULLS_CONFIG.shouldHideInstancedEllipsoids(22_000, grid, emptyPinned)).toBe(true);
  });

  it('keeps neighbourhood instanced ellipsoids visible when pinned by ID or normalised slug', () => {
    const grid = makeGridWithCloud('Orion Nebula Cloud');
    expect(
      NEIGHBOURHOOD_TILE_HULLS_CONFIG.shouldHideInstancedEllipsoids(8, grid, {
        focusedId: null,
        selectedId: null,
        hoveredId: null,
      }),
    ).toBe(true);
    expect(
      NEIGHBOURHOOD_TILE_HULLS_CONFIG.shouldHideInstancedEllipsoids(20, grid, {
        focusedId: 'some-star',
        selectedId: null,
        hoveredId: null,
      }),
    ).toBe(true);
    expect(
      NEIGHBOURHOOD_TILE_HULLS_CONFIG.shouldHideInstancedEllipsoids(8, grid, {
        focusedId: 'orion-nebula-cloud',
        selectedId: null,
        hoveredId: null,
      }),
    ).toBe(false);
    expect(
      NEIGHBOURHOOD_TILE_HULLS_CONFIG.shouldHideInstancedEllipsoids(8, grid, {
        focusedId: null,
        selectedId: null,
        hoveredId: 'orion-nebula-cloud',
      }),
    ).toBe(false);
    expect(
      NEIGHBOURHOOD_TILE_HULLS_CONFIG.shouldHideInstancedEllipsoids(8, grid, {
        focusedId: null,
        selectedId: null,
        hoveredId: null,
        selectedIds: new Set(['orion-nebula-cloud']),
      }),
    ).toBe(false);
  });

  it('applies scene-specific includeActiveEntity predicates', () => {
    expect(
      GALAXY_TILE_HULLS_CONFIG.includeActiveEntity({
        lod: 0,
        geometryKind: 'ellipsoid',
        entity: makeEntity(false, true),
        isRenderEligible: true,
        maxAxisPc: 20,
        hasLod1Tiles: false,
        hasLod2Tiles: false,
      }),
    ).toBe(false);
    expect(
      GALAXY_TILE_HULLS_CONFIG.includeActiveEntity({
        lod: 0,
        geometryKind: 'ellipsoid',
        entity: makeEntity(true, false),
        isRenderEligible: false,
        maxAxisPc: 20,
        hasLod1Tiles: false,
        hasLod2Tiles: false,
      }),
    ).toBe(true);
    expect(
      NEIGHBOURHOOD_TILE_HULLS_CONFIG.includeActiveEntity({
        lod: 2,
        geometryKind: 'ellipsoid',
        entity: makeEntity(false, true),
        isRenderEligible: true,
        maxAxisPc: 20,
        hasLod1Tiles: false,
        hasLod2Tiles: false,
      }),
    ).toBe(true);
    expect(
      NEIGHBOURHOOD_TILE_HULLS_CONFIG.includeActiveEntity({
        lod: 2,
        geometryKind: 'ellipsoid',
        entity: makeEntity(true, false),
        isRenderEligible: false,
        maxAxisPc: 20,
        hasLod1Tiles: false,
        hasLod2Tiles: false,
      }),
    ).toBe(false);
  });
});
