import { describe, expect, it } from 'vitest';
import {
  buildEntityOrbitTargetHref,
  buildNeighbourhoodSystemNavigationHref,
  buildPlanetDetailsHref,
  buildPlanetElementFocusHref,
  buildSystemDetailsHref,
  buildSystemElementFocusHref,
  type OrbitTargetView,
} from './detailsNavigation';
import { DEFAULT_ORIGIN_TARGETS } from '../../config/referenceTargets';

describe('detailsNavigation', () => {
  describe('buildNeighbourhoodSystemNavigationHref', () => {
    it('sets focus parameter while preserving non-layer search parameters and stripping layer and layer:* tokens', () => {
      const search =
        '?focus=sol&q=alpha&searchCategory=stars&layer=project-hail-mary&select=layer:project-hail-mary,tag:habitable-candidate,tau-ceti&center=tau-ceti&x=1&y=2&z=3&az=45&el=30&dist=35&zoom=1.5&route=sol,tau-ceti&journeyOption=torchship-1g';
      const href = buildNeighbourhoodSystemNavigationHref('alpha-centauri', search);
      expect(href).toContain('/neighbourhood?');
      expect(href).toContain('focus=alpha-centauri');
      expect(href).toContain('q=alpha');
      expect(href).toContain('searchCategory=stars');
      expect(href).toContain('select=tag:habitable-candidate,tau-ceti');
      expect(href).not.toContain('layer=project-hail-mary');
      expect(href).not.toContain('layer:project-hail-mary');
      expect(href).toContain('center=tau-ceti');
      expect(href).toContain('x=1');
      expect(href).toContain('y=2');
      expect(href).toContain('z=3');
      expect(href).toContain('dist=35');
      expect(href).toContain('zoom=1.5');
      expect(href).toContain('route=sol,tau-ceti');
      expect(href).not.toContain('journeyOption');
    });

    it('omits select parameter completely when only layer:* tokens are present', () => {
      const href = buildNeighbourhoodSystemNavigationHref(
        'alpha-centauri',
        '?select=layer:halo&layer=halo&center=sol',
      );
      expect(href).toBe('/neighbourhood?focus=alpha-centauri&center=sol');
    });

    it('returns clean neighbourhood href when no search params are present', () => {
      expect(buildNeighbourhoodSystemNavigationHref('tau-ceti')).toBe('/neighbourhood?focus=tau-ceti');
      expect(buildNeighbourhoodSystemNavigationHref('tau-ceti', '')).toBe('/neighbourhood?focus=tau-ceti');
      expect(buildNeighbourhoodSystemNavigationHref('tau-ceti', '?focus=sol')).toBe('/neighbourhood?focus=tau-ceti');
    });
  });

  describe('buildEntityOrbitTargetHref', () => {
    it('routes layer manifests to discover overview card URL', () => {
      const res = buildEntityOrbitTargetHref({
        id: 'overlay-recent-discoveries',
        name: 'Newly Discovered Worlds',
        entityKind: 'layer',
      });
      expect(res).toEqual({
        targetView: 'neighbourhood',
        href: '/discover?select=layer:recent-discoveries&layer=recent-discoveries',
      });
    });

    it('routes layer-scoped entries to /discover* routes across moon, in-place system, system/structure, and planet/star scopes', () => {
      expect(
        buildEntityOrbitTargetHref({
          id: 'europa',
          name: 'Europa',
          entityKind: 'moon',
          systemId: 'sol',
          parentBodyId: 'jupiter',
          layerId: 'overlay-recent-discoveries',
        }),
      ).toEqual({
        targetView: 'planet',
        href: '/discover/planet/jupiter?focus=europa&select=layer:recent-discoveries&layer=recent-discoveries:europa',
      });

      expect(
        buildEntityOrbitTargetHref({
          id: 'tau-ceti',
          name: 'Tau Ceti',
          entityKind: 'star-system',
          systemId: 'tau-ceti',
          layerId: 'canon-project-hail-mary',
          currentPathname: '/discover/system/tau-ceti',
        }),
      ).toEqual({
        targetView: 'system',
        href: '/discover/system/tau-ceti?select=layer:project-hail-mary&layer=project-hail-mary:tau-ceti',
      });

      expect(
        buildEntityOrbitTargetHref({
          id: 'tau-ceti',
          name: 'Tau Ceti',
          entityKind: 'star-system',
          systemId: 'tau-ceti',
          layerId: 'canon-project-hail-mary',
        }),
      ).toEqual({
        targetView: 'neighbourhood',
        href: '/discover?focus=tau-ceti&select=layer:project-hail-mary&layer=project-hail-mary:tau-ceti',
      });

      expect(
        buildEntityOrbitTargetHref({
          id: 'lhs-1140-b',
          name: 'LHS 1140 b',
          entityKind: 'planet',
          systemId: 'lhs-1140',
          systemName: 'LHS 1140',
          layerId: 'overlay-recent-discoveries',
        }),
      ).toEqual({
        targetView: 'system',
        href: '/discover/system/lhs-1140?focus=lhs-1140-b&select=layer:recent-discoveries&layer=recent-discoveries:lhs-1140-b',
      });
    });

    it('routes systems and galactic structures to neighbourhood view', () => {
      const sysRes = buildEntityOrbitTargetHref({
        id: 'gaia-2452378776434477184',
        name: 'Tau Ceti',
        entityKind: 'star-system',
      });
      expect(sysRes).toEqual({
        targetView: 'neighbourhood',
        href: '/neighbourhood?focus=tau-ceti',
      });

      const structRes = buildEntityOrbitTargetHref({
        id: 'm13-hercules',
        name: 'Great Hercules Cluster',
        entityKind: 'galactic-structure',
      });
      expect(structRes).toEqual({
        targetView: 'neighbourhood',
        href: '/neighbourhood?focus=great-hercules-cluster',
      });
    });

    it('routes galaxy-scale structures to /galaxy?focus=<slug> while preserving /neighbourhood for neighbourhood scale', () => {
      const galaxyView: OrbitTargetView = 'galaxy';
      expect(galaxyView).toBe('galaxy');

      const galaxyStructRes = buildEntityOrbitTargetHref({
        id: 'test-galaxy-region-a',
        name: 'Test Galaxy Region A',
        entityKind: 'galactic-structure',
        scale: 'galaxy',
      });
      expect(galaxyStructRes).toEqual({
        targetView: 'galaxy',
        href: '/galaxy?focus=test-galaxy-region-a',
      });

      const genericStructRes = buildEntityOrbitTargetHref({
        id: 'test-galaxy-region-b',
        name: 'Test Galaxy Region B',
        entityKind: 'structure',
        scale: 'galaxy',
      });
      expect(genericStructRes).toEqual({
        targetView: 'galaxy',
        href: '/galaxy?focus=test-galaxy-region-b',
      });

      const neighbourhoodStructRes = buildEntityOrbitTargetHref({
        id: 'test-neighbourhood-cluster',
        name: 'Test Neighbourhood Cluster',
        entityKind: 'galactic-structure',
        scale: 'neighbourhood',
      });
      expect(neighbourhoodStructRes).toEqual({
        targetView: 'neighbourhood',
        href: '/neighbourhood?focus=test-neighbourhood-cluster',
      });

      const canonicalSlugRes = buildEntityOrbitTargetHref({
        id: 'test-core-slug',
        name: 'Test Core (Full Display Name)',
        entityKind: 'galactic-structure',
        scale: 'galaxy',
      });
      expect(canonicalSlugRes).toEqual({
        targetView: 'galaxy',
        href: '/galaxy?focus=test-core-slug',
      });
    });

    it('routes stars, planets, dwarf-planets, belts, and minor bodies to system view with ?focus=<itemSlug>', () => {
      const planetRes = buildEntityOrbitTargetHref({
        id: 'lhs-1140-b',
        name: 'LHS 1140 b',
        entityKind: 'planet',
        systemId: 'lhs-1140',
        systemName: 'LHS 1140',
      });
      expect(planetRes).toEqual({
        targetView: 'system',
        href: '/system/lhs-1140?focus=lhs-1140-b',
      });

      const beltRes = buildEntityOrbitTargetHref({
        id: 'main-asteroid-belt',
        name: 'Main Asteroid Belt',
        entityKind: 'belt',
        systemId: 'sol',
        systemName: 'Sol',
        isSolarSystem: true,
      });
      expect(beltRes).toEqual({
        targetView: 'system',
        href: '/system/sol?focus=main-asteroid-belt',
      });
    });

    it('routes planetary moons to planetary view with /planet/<parentPlanetSlug>?focus=<moonSlug>', () => {
      const moonRes = buildEntityOrbitTargetHref({
        id: 'europa',
        name: 'Europa',
        entityKind: 'moon',
        systemId: 'sol',
        parentBodyId: 'jupiter',
      });
      expect(moonRes).toEqual({
        targetView: 'planet',
        href: '/planet/jupiter?focus=europa',
      });
    });
  });

  describe('system and planet element focus href helpers', () => {
    it('buildSystemDetailsHref and buildSystemElementFocusHref generate valid paths', () => {
      expect(buildSystemDetailsHref('Tau Ceti')).toBe('/system/tau-ceti');
      expect(buildSystemElementFocusHref('Tau Ceti', 'Tau Ceti e')).toBe('/system/tau-ceti?focus=tau-ceti-e');
    });

    it('buildPlanetDetailsHref and buildPlanetElementFocusHref generate valid paths', () => {
      expect(buildPlanetDetailsHref('Jupiter')).toBe('/planet/jupiter');
      expect(buildPlanetElementFocusHref('Jupiter', 'Europa')).toBe('/planet/jupiter?focus=europa');
      expect(buildPlanetDetailsHref('')).toBe(`/planet/${DEFAULT_ORIGIN_TARGETS.intraSystemOriginId}`);
    });
  });
});
