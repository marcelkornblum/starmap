import { describe, it, expect } from 'vitest';
import { SOL_REFERENCE_TARGET } from '../../config/referenceTargets';
import {
  DEFAULT_SINGLE_RESULT_DISTANCE_PC,
  MIN_SEARCH_FRAMING_DISTANCE_PC,
} from '../../utils/searchFraming';
import {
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
          systemId: 'star-c',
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

      for (const scope of ['planet', 'system', 'neighbourhood', 'galaxy'] as const) {
        expect(resolveSearchFramingAction(galileanMatches, { currentScope: scope })).toEqual({
          kind: 'enter-scale',
          targetScope: 'planet',
          targetId: 'jupiter',
          href: '/planet/jupiter',
        });
      }
    });

    it('resolves outermost natural scale consistently across all 4 starting scopes (planet < system < neighbourhood < galaxy)', () => {
      const scopes = ['planet', 'system', 'neighbourhood', 'galaxy'] as const;

      const singlePlanet: readonly SearchFramingItem[] = [
        {
          id: 'mars',
          category: 'planets',
          entityKind: 'planet',
          href: '/system/sol?focus=mars',
          isSolarSystem: true,
          systemId: 'sol',
        },
      ];
      const singleMoon: readonly SearchFramingItem[] = [
        {
          id: 'europa',
          category: 'planets',
          entityKind: 'moon',
          href: '/planet/jupiter?focus=europa',
          isSolarSystem: true,
          systemId: 'sol',
          parentBodyId: 'jupiter',
        },
      ];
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
      const marsPlusSirius: readonly SearchFramingItem[] = [
        singlePlanet[0]!,
        {
          id: 'sirius',
          category: 'stars',
          entityKind: 'star-system',
          href: '/neighbourhood?focus=sirius',
          position: [2.6, 0, 0],
        },
      ];
      const twoSystemsPlanets: readonly SearchFramingItem[] = [
        singlePlanet[0]!,
        {
          id: 'kepler-22-b',
          category: 'planets',
          entityKind: 'planet',
          href: '/system/kepler-22?focus=kepler-22-b',
          systemId: 'kepler-22',
          position: [190, 0, 0],
        },
      ];
      const farStructurePlusStar: readonly SearchFramingItem[] = [
        {
          id: 'sagittarius-a-star',
          category: 'structures',
          entityKind: 'galactic-structure',
          href: '/galaxy?focus=sagittarius-a-star',
          position: [8178, 0, 0],
        },
        {
          id: 'sirius',
          category: 'stars',
          entityKind: 'star-system',
          href: '/neighbourhood?focus=sirius',
          position: [2.6, 0, 0],
        },
      ];
      const nearStructurePlusStar: readonly SearchFramingItem[] = [
        {
          id: 'orion-nebula',
          category: 'structures',
          entityKind: 'galactic-structure',
          href: '/neighbourhood?focus=orion-nebula',
          position: [400, 0, 0],
        },
        {
          id: 'sirius',
          category: 'stars',
          entityKind: 'star-system',
          href: '/neighbourhood?focus=sirius',
          position: [2.6, 0, 0],
        },
      ];

      for (const scope of scopes) {
        expect(resolveSearchFramingAction(singlePlanet, { currentScope: scope })).toEqual({
          kind: 'enter-scale',
          targetScope: 'system',
          targetId: 'mars',
          href: '/system/sol?focus=mars',
        });
        expect(resolveSearchFramingAction(singleMoon, { currentScope: scope })).toEqual({
          kind: 'enter-scale',
          targetScope: 'planet',
          targetId: 'europa',
          href: '/planet/jupiter?focus=europa',
        });
        expect(resolveSearchFramingAction(exoMoons, { currentScope: scope })).toEqual({
          kind: 'enter-scale',
          targetScope: 'planet',
          targetId: 'exo-planet-a',
          href: '/planet/exo-planet-a',
        });
        expect(resolveSearchFramingAction(marsPlusSirius, { currentScope: scope }).kind).toBe(
          'frame-neighbourhood',
        );
        expect(resolveSearchFramingAction(twoSystemsPlanets, { currentScope: scope }).kind).toBe(
          'frame-neighbourhood',
        );
        const gal = resolveSearchFramingAction(farStructurePlusStar, {
          currentScope: scope,
          maxDistance: 250,
        });
        expect(gal.kind).toBe('frame-galaxy');
        if (gal.kind === 'frame-galaxy') {
          expect(gal.distance).toBeLessThanOrEqual(95);
          expect(gal.distance).toBeGreaterThan(4);
        }
        expect(resolveSearchFramingAction(nearStructurePlusStar, { currentScope: scope }).kind).toBe(
          'frame-neighbourhood',
        );
      }
    });

    it('stays at currentScope without navigating when any result is unresolved synchronously', () => {
      const mixedWithUnresolved: readonly SearchFramingItem[] = [
        {
          id: 'sirius',
          category: 'stars',
          entityKind: 'star-system',
          href: '/neighbourhood?focus=sirius',
          position: [2.6, 0, 0],
        },
        {
          id: 'unknown-cloud',
          category: 'structures',
          entityKind: 'galactic-structure',
          href: '/galaxy?focus=unknown-cloud',
        },
      ];
      expect(resolveSearchFramingAction(mixedWithUnresolved, { currentScope: 'galaxy' }).kind).toBe('frame-galaxy');
      expect(resolveSearchFramingAction(mixedWithUnresolved, { currentScope: 'neighbourhood' }).kind).toBe('frame-neighbourhood');
      expect(resolveSearchFramingAction(mixedWithUnresolved, { currentScope: 'system' })).toEqual({ kind: 'none' });
      expect(resolveSearchFramingAction(mixedWithUnresolved, { currentScope: 'planet' })).toEqual({ kind: 'none' });
    });

    it('resolves known-kind stars to neighbourhood without position while returning none if no resolvable positions exist', () => {
      const partialStars: readonly SearchFramingItem[] = [
        {
          id: 'tau-ceti',
          category: 'stars',
          entityKind: 'star-system',
          href: '/neighbourhood?focus=tau-ceti',
          position: [3.65, -0.5, 0.2],
        },
        {
          id: 'epsilon-eridani',
          category: 'stars',
          entityKind: 'star-system',
          href: '/neighbourhood?focus=epsilon-eridani',
        },
      ];
      expect(resolveSearchFramingAction(partialStars, { currentScope: 'system' }).kind).toBe(
        'frame-neighbourhood',
      );

      const loneStarNoPos: readonly SearchFramingItem[] = [
        {
          id: 'epsilon-eridani',
          category: 'stars',
          entityKind: 'star-system',
          href: '/neighbourhood?focus=epsilon-eridani',
        },
      ];
      expect(resolveSearchFramingAction(loneStarNoPos, { currentScope: 'system' })).toEqual({
        kind: 'none',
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

    it('frames far galactic structures (>500 pc) in kpc without navigating from /galaxy', () => {
      const structure: SearchFramingItem = {
        id: 'sagittarius-a-star',
        category: 'structures',
        entityKind: 'galactic-structure',
        href: '/galaxy?focus=sagittarius-a-star',
        position: [8178, 0, 0],
      };
      expect(resolveSearchFramingAction([structure], { currentScope: 'galaxy' })).toEqual({
        kind: 'frame-galaxy',
        target: [8.178, 0, 0],
        distance: 4,
        matchCount: 1,
      });
    });

    it('frames multi-match kpc galactic structures when at least one lies beyond 500 pc', () => {
      const structures: readonly SearchFramingItem[] = [
        {
          id: 'local-bubble',
          category: 'structures',
          entityKind: 'galactic-structure',
          href: '/galaxy?focus=local-bubble',
          position: [0, 0, 0],
        },
        {
          id: 'sagittarius-a-star',
          category: 'structures',
          entityKind: 'galactic-structure',
          href: '/galaxy?focus=sagittarius-a-star',
          position: [8178, 0, 0],
        },
      ];
      const action = resolveSearchFramingAction(structures, { currentScope: 'galaxy' });
      expect(action.kind).toBe('frame-galaxy');
      if (action.kind === 'frame-galaxy') {
        expect(action.target[0]).toBeCloseTo(4.089, 5);
        expect(action.target[1]).toBe(0);
        expect(action.target[2]).toBe(0);
        expect(action.distance).toBeGreaterThan(4);
        expect(action.distance).toBeLessThanOrEqual(95);
        expect(action.matchCount).toBe(2);
      }
    });

    it('returns none on galaxy scope for empty or non-spatial matches', () => {
      expect(resolveSearchFramingAction([], { currentScope: 'galaxy' })).toEqual({ kind: 'none' });
      const nonSpatial: readonly SearchFramingItem[] = [
        {
          id: 'layer:test',
          category: 'layers',
          entityKind: 'layer',
          href: '/neighbourhood?layer=test',
        },
      ];
      expect(resolveSearchFramingAction(nonSpatial, { currentScope: 'galaxy' })).toEqual({
        kind: 'none',
      });
    });
  });
});
