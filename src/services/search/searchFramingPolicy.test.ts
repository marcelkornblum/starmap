import { describe, it, expect } from 'vitest';
import { SOL_REFERENCE_TARGET } from '../../config/referenceTargets';
import { MACRO_GALAXY_FRAME } from '../../config/referenceFrames';
import {
  DEFAULT_SINGLE_RESULT_DISTANCE_PC,
  MIN_SEARCH_FRAMING_DISTANCE_PC,
} from '../../utils/searchFraming';
import {
  DEFAULT_SINGLE_RESULT_DISTANCE_KPC,
  extractUniqueSpatialPositions,
  resolveSearchFramingAction,
  type SearchFramingItem,
} from './searchFramingPolicy';

describe('searchFramingPolicy', () => {
  describe('resolveSearchFramingAction', () => {
    it('returns none when matches are empty or only non-spatial items exist', () => {
      expect(resolveSearchFramingAction([])).toEqual({ kind: 'none' });

      const nonSpatial: readonly SearchFramingItem[] = [
        {
          id: 'layer:test-layer',
          category: 'layers',
          entityKind: 'layer',
          href: '/neighbourhood?layer=test-layer',
        },
        {
          id: 'unpositioned-planet',
          category: 'planets',
          entityKind: 'planet',
          href: '/system/unknown?focus=unpositioned-planet',
        },
      ];
      expect(resolveSearchFramingAction(nonSpatial)).toEqual({ kind: 'none' });
    });

    it('frames a single non-Solar-System star in neighbourhood view', () => {
      const starMatch: SearchFramingItem = {
        id: 'star-a',
        category: 'stars',
        entityKind: 'star-system',
        href: '/neighbourhood?focus=star-a',
        position: [3, -2, 1],
      };
      expect(resolveSearchFramingAction([starMatch])).toEqual({
        kind: 'frame-neighbourhood',
        target: [3, -2, 1],
        distance: DEFAULT_SINGLE_RESULT_DISTANCE_PC,
        matchCount: 1,
      });
    });

    it('returns enter-scale for a single Solar System planet or moon match', () => {
      const solPlanet: SearchFramingItem = {
        id: 'sol-planet-1',
        category: 'planets',
        entityKind: 'planet',
        href: `${SOL_REFERENCE_TARGET.href}?focus=sol-planet-1`,
        isSolarSystem: true,
        systemId: SOL_REFERENCE_TARGET.id,
        position: [0, 0, 0],
      };
      expect(resolveSearchFramingAction([solPlanet])).toEqual({
        kind: 'enter-scale',
        targetScope: 'system',
        targetId: 'sol-planet-1',
        href: `${SOL_REFERENCE_TARGET.href}?focus=sol-planet-1`,
      });

      const solMoon: SearchFramingItem = {
        id: 'sol-moon-1',
        category: 'planets',
        entityKind: 'moon',
        href: '/planet/sol-planet-1?focus=sol-moon-1',
        isSolarSystem: true,
        systemId: SOL_REFERENCE_TARGET.id,
        parentBodyId: 'sol-planet-1',
      };
      expect(resolveSearchFramingAction([solMoon])).toEqual({
        kind: 'enter-scale',
        targetScope: 'planet',
        targetId: 'sol-moon-1',
        href: '/planet/sol-planet-1?focus=sol-moon-1',
      });
    });

    it('keeps a single Solar System star-system match in neighbourhood framing', () => {
      const solStar: SearchFramingItem = {
        id: SOL_REFERENCE_TARGET.id,
        category: 'stars',
        entityKind: 'star-system',
        href: `/neighbourhood?focus=${SOL_REFERENCE_TARGET.id}`,
        isSolarSystem: true,
        position: [...SOL_REFERENCE_TARGET.coordinatesPc],
      };
      expect(resolveSearchFramingAction([solStar])).toEqual({
        kind: 'frame-neighbourhood',
        target: [0, 0, 0],
        distance: DEFAULT_SINGLE_RESULT_DISTANCE_PC,
        matchCount: 1,
      });
    });

    it('maps Solar System items missing position to [0,0,0] and includes them in multi-result framing', () => {
      const matches: readonly SearchFramingItem[] = [
        {
          id: 'sol-planet-2',
          category: 'planets',
          entityKind: 'planet',
          href: `${SOL_REFERENCE_TARGET.href}?focus=sol-planet-2`,
          isSolarSystem: true,
        },
        {
          id: 'star-b',
          category: 'stars',
          entityKind: 'star-system',
          href: '/neighbourhood?focus=star-b',
          position: [20, 0, 0],
        },
      ];
      const action = resolveSearchFramingAction(matches);
      expect(action.kind).toBe('frame-neighbourhood');
      if (action.kind === 'frame-neighbourhood') {
        expect(action.target).toEqual([10, 0, 0]);
        expect(action.matchCount).toBe(2);
        expect(action.distance).toBeGreaterThan(MIN_SEARCH_FRAMING_DISTANCE_PC);
      }
    });

    it('deduplicates co-located spatial matches within 1e-4 pc and ignores layer items', () => {
      const matches: readonly SearchFramingItem[] = [
        {
          id: 'layer:canon-1',
          category: 'layers',
          entityKind: 'layer',
          href: '/neighbourhood?layer=canon-1',
        },
        {
          id: 'star-c',
          category: 'stars',
          entityKind: 'star-system',
          href: '/neighbourhood?focus=star-c',
          position: [5, 5, 5],
        },
        {
          id: 'planet-c1',
          category: 'planets',
          entityKind: 'planet',
          href: '/system/star-c?focus=planet-c1',
          position: [5 + 5e-5, 5, 5],
        },
      ];

      expect(resolveSearchFramingAction(matches)).toEqual({
        kind: 'frame-neighbourhood',
        target: [5, 5, 5],
        distance: DEFAULT_SINGLE_RESULT_DISTANCE_PC,
        matchCount: 1,
      });
    });

    it('returns enter-scale targeting Sol root without arbitrary body focus when multiple matches are all Solar System non-star bodies', () => {
      const matches: readonly SearchFramingItem[] = [
        {
          id: 'sol-moon-a',
          category: 'planets',
          entityKind: 'moon',
          href: '/planet/sol-planet-a?focus=sol-moon-a',
          isSolarSystem: true,
          systemId: SOL_REFERENCE_TARGET.id,
          parentBodyId: 'sol-planet-a',
        },
        {
          id: 'sol-minor-b',
          category: 'minor-bodies',
          entityKind: 'minor-body',
          href: `${SOL_REFERENCE_TARGET.href}?focus=sol-minor-b`,
          isSolarSystem: true,
          systemId: SOL_REFERENCE_TARGET.id,
        },
      ];

      expect(resolveSearchFramingAction(matches)).toEqual({
        kind: 'enter-scale',
        targetScope: 'system',
        targetId: SOL_REFERENCE_TARGET.id,
        href: SOL_REFERENCE_TARGET.href,
      });
    });

    it('returns enter-scale targeting shared parent planet when multiple moons share parentBodyId', () => {
      const galileanMatches: readonly SearchFramingItem[] = [
        {
          id: 'io',
          category: 'planets',
          entityKind: 'moon',
          href: '/planet/jupiter?focus=io',
          isSolarSystem: true,
          systemId: SOL_REFERENCE_TARGET.id,
          parentBodyId: 'jupiter',
        },
        {
          id: 'europa',
          category: 'planets',
          entityKind: 'moon',
          href: '/planet/jupiter?focus=europa',
          isSolarSystem: true,
          systemId: SOL_REFERENCE_TARGET.id,
          parentBodyId: 'jupiter',
        },
      ];

      expect(resolveSearchFramingAction(galileanMatches, { currentScope: 'neighbourhood' })).toEqual({
        kind: 'enter-scale',
        targetScope: 'planet',
        targetId: 'jupiter',
        href: '/planet/jupiter',
      });
    });

    it('enters shared exoplanet or system based on currentScope for non-Solar-System matches', () => {
      const exoMoons: readonly SearchFramingItem[] = [
        {
          id: 'exo-moon-1',
          category: 'planets',
          entityKind: 'moon',
          href: '/planet/exo-planet-a?focus=exo-moon-1',
          systemId: 'exo-sys-1',
          parentBodyId: 'exo-planet-a',
          position: [15, 0, 0],
        },
        {
          id: 'exo-moon-2',
          category: 'planets',
          entityKind: 'moon',
          href: '/planet/exo-planet-a?focus=exo-moon-2',
          systemId: 'exo-sys-1',
          parentBodyId: 'exo-planet-a',
          position: [15, 0, 0],
        },
      ];

      expect(resolveSearchFramingAction(exoMoons, { currentScope: 'neighbourhood' })).toEqual({
        kind: 'frame-neighbourhood',
        target: [15, 0, 0],
        distance: DEFAULT_SINGLE_RESULT_DISTANCE_PC,
        matchCount: 1,
      });

      expect(resolveSearchFramingAction(exoMoons, { currentScope: 'system' })).toEqual({
        kind: 'enter-scale',
        targetScope: 'planet',
        targetId: 'exo-planet-a',
        href: '/planet/exo-planet-a',
      });

      const exoPlanets: readonly SearchFramingItem[] = [
        {
          id: 'exo-planet-a',
          category: 'planets',
          entityKind: 'planet',
          href: '/system/exo-sys-1?focus=exo-planet-a',
          systemId: 'exo-sys-1',
          position: [15, 0, 0],
        },
        {
          id: 'exo-planet-b',
          category: 'planets',
          entityKind: 'planet',
          href: '/system/exo-sys-1?focus=exo-planet-b',
          systemId: 'exo-sys-1',
          position: [15, 0, 0],
        },
      ];
      expect(resolveSearchFramingAction(exoPlanets, { currentScope: 'planet' })).toEqual({
        kind: 'enter-scale',
        targetScope: 'system',
        targetId: 'exo-sys-1',
        href: '/system/exo-sys-1',
      });
    });

    it('anchors on highest-ranked Sol match when distant outlier exceeds mobile maxDistance', () => {
      const matches: readonly SearchFramingItem[] = [
        {
          id: SOL_REFERENCE_TARGET.id,
          category: 'stars',
          entityKind: 'star-system',
          href: `/neighbourhood?focus=${SOL_REFERENCE_TARGET.id}`,
          isSolarSystem: true,
          position: [...SOL_REFERENCE_TARGET.coordinatesPc],
        },
        {
          id: 'wasp-96',
          category: 'stars',
          entityKind: 'star-system',
          href: '/neighbourhood?focus=wasp-96',
          position: [200, 250, -145],
        },
      ];

      expect(
        resolveSearchFramingAction(matches, {
          viewportWidth: 390,
          viewportHeight: 844,
          maxDistance: 122,
        }),
      ).toEqual({
        kind: 'frame-neighbourhood',
        target: [0, 0, 0],
        distance: DEFAULT_SINGLE_RESULT_DISTANCE_PC,
        matchCount: 2,
      });
    });

    it('returns frame-galaxy for single and multi galaxy-scale results using MACRO_GALAXY_FRAME kpc bounds', () => {
      const singleRegion: SearchFramingItem = {
        id: 'test-galaxy-region-a',
        category: 'structures',
        entityKind: 'galactic-structure',
        scale: 'galaxy',
        targetView: 'galaxy',
        href: '/galaxy?focus=test-galaxy-region-a',
        position: [8.178, 0, 0],
      };

      expect(resolveSearchFramingAction([singleRegion])).toEqual({
        kind: 'frame-galaxy',
        target: [8.178, 0, 0],
        distance: DEFAULT_SINGLE_RESULT_DISTANCE_KPC,
        matchCount: 1,
        targetId: 'test-galaxy-region-a',
        href: '/galaxy?focus=test-galaxy-region-a',
      });

      const multiRegions: readonly SearchFramingItem[] = [
        singleRegion,
        {
          id: 'test-galaxy-region-b',
          category: 'structures',
          entityKind: 'galactic-structure',
          scale: 'galaxy',
          targetView: 'galaxy',
          href: '/galaxy?focus=test-galaxy-region-b',
          position: [-8.178, 0, 0],
        },
      ];

      const multiAction = resolveSearchFramingAction(multiRegions, {
        viewportWidth: 1440,
        viewportHeight: 900,
        maxDistance: 500,
      });
      expect(multiAction.kind).toBe('frame-galaxy');
      if (multiAction.kind === 'frame-galaxy') {
        expect(multiAction.target).toEqual([0, 0, 0]);
        expect(multiAction.matchCount).toBe(2);
        expect(multiAction.href).toBe('/galaxy');
        expect(multiAction.distance).toBeGreaterThanOrEqual(MACRO_GALAXY_FRAME.camera.minDistance);
        expect(multiAction.distance).toBeLessThanOrEqual(MACRO_GALAXY_FRAME.camera.maxDistance);
      }
    });

    it('never mixes kpc and pc coordinates in extractUniqueSpatialPositions or mixed-scale framing', () => {
      const galaxyItem: SearchFramingItem = {
        id: 'test-galaxy-region-a',
        category: 'structures',
        entityKind: 'galactic-structure',
        scale: 'galaxy',
        targetView: 'galaxy',
        href: '/galaxy?focus=test-galaxy-region-a',
        position: [8.178, 0, 0],
      };
      const neighbourhoodItem: SearchFramingItem = {
        id: 'test-star-a',
        category: 'stars',
        entityKind: 'star-system',
        scale: 'neighbourhood',
        targetView: 'neighbourhood',
        href: '/neighbourhood?focus=test-star-a',
        position: [10, 0, 0],
      };

      expect(extractUniqueSpatialPositions([neighbourhoodItem, galaxyItem])).toEqual([[10, 0, 0]]);
      expect(extractUniqueSpatialPositions([galaxyItem, neighbourhoodItem])).toEqual([[8.178, 0, 0]]);
      expect(extractUniqueSpatialPositions([neighbourhoodItem, galaxyItem], 'galaxy')).toEqual([[8.178, 0, 0]]);
      expect(extractUniqueSpatialPositions([galaxyItem, neighbourhoodItem], 'neighbourhood')).toEqual([[10, 0, 0]]);

      const onGalaxyAction = resolveSearchFramingAction([neighbourhoodItem, galaxyItem], {
        currentScope: 'galaxy',
      });
      expect(onGalaxyAction).toEqual({
        kind: 'frame-galaxy',
        target: [8.178, 0, 0],
        distance: DEFAULT_SINGLE_RESULT_DISTANCE_KPC,
        matchCount: 1,
        targetId: 'test-galaxy-region-a',
        href: '/galaxy?focus=test-galaxy-region-a',
      });

      const onNeighbourhoodAction = resolveSearchFramingAction([neighbourhoodItem, galaxyItem], {
        currentScope: 'neighbourhood',
      });
      expect(onNeighbourhoodAction).toEqual({
        kind: 'frame-neighbourhood',
        target: [10, 0, 0],
        distance: DEFAULT_SINGLE_RESULT_DISTANCE_PC,
        matchCount: 1,
      });
    });
  });
});
