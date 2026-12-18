import { describe, expect, it } from 'vitest';
import type { ActiveLayerCardModel } from '../layerCardNavigation';
import type { PlanetaryBodiesSummary } from './detailsHierarchyTypes';
import {
  GALAXY_SOLAR_QUADRANT_HREF,
  buildGalaxySolarQuadrantHref,
  buildGalaxyViewBreadcrumbs,
  buildNeighbourhoodViewBreadcrumbs,
  buildSystemViewBreadcrumbs,
  buildPlanetViewBreadcrumbs,
  buildDiscoverBreadcrumbs,
} from './detailsBreadcrumbs';

describe('detailsBreadcrumbs', () => {
  it('constructs breadcrumbs for galaxy view', () => {
    expect(GALAXY_SOLAR_QUADRANT_HREF).toBe('/galaxy?pose=solar-quadrant');
    expect(buildGalaxySolarQuadrantHref()).toBe('/galaxy?pose=solar-quadrant');
    expect(buildGalaxySolarQuadrantHref('Tau Ceti')).toBe('/galaxy?pose=solar-quadrant&focus=tau-ceti');
    expect(buildGalaxyViewBreadcrumbs()).toEqual([{ label: 'Galaxy' }]);
  });

  it('constructs breadcrumbs for neighbourhood view in Map workspace with optional preserved focus', () => {
    expect(buildNeighbourhoodViewBreadcrumbs()).toEqual([
      { label: 'Galaxy', href: GALAXY_SOLAR_QUADRANT_HREF },
      { label: 'Neighbourhood' },
    ]);
    expect(buildNeighbourhoodViewBreadcrumbs('tau-ceti')).toEqual([
      { label: 'Galaxy', href: '/galaxy?pose=solar-quadrant&focus=tau-ceti' },
      { label: 'Neighbourhood' },
    ]);
  });

  it('constructs breadcrumbs for system view preserving system focus on Galaxy crumb', () => {
    const breadcrumbs = buildSystemViewBreadcrumbs(null, 'tau-ceti');
    expect(breadcrumbs).toHaveLength(3);
    expect(breadcrumbs[0]?.label).toBe('Galaxy');
    expect(breadcrumbs[0]?.href).toBe('/galaxy?pose=solar-quadrant&focus=tau-ceti');
    expect(breadcrumbs[1]?.label).toBe('Neighbourhood');
    expect(breadcrumbs[1]?.href).toBe('/neighbourhood');
    expect(breadcrumbs[2]?.label).toBe('Tau Ceti');
  });

  it('constructs breadcrumbs for planet view preserving parent system focus on Galaxy crumb', () => {
    const breadcrumbs = buildPlanetViewBreadcrumbs(null, null, 'earth');
    expect(breadcrumbs).toHaveLength(4);
    expect(breadcrumbs[0]?.label).toBe('Galaxy');
    expect(breadcrumbs[0]?.href).toBe(GALAXY_SOLAR_QUADRANT_HREF);
    expect(breadcrumbs[1]?.label).toBe('Neighbourhood');
    expect(breadcrumbs[1]?.href).toBe('/neighbourhood');
    expect(breadcrumbs[2]?.label).toBe('System');
    expect(breadcrumbs[3]?.label).toBe('Earth');

    const solPlanetSummary: PlanetaryBodiesSummary = {
      scope: 'planet',
      planetId: 'earth',
      planetName: 'Earth',
      planetHref: '/planet/earth',
      systemId: 'sol',
      systemName: 'Sol',
      systemHref: '/system/sol',
      moons: [],
      minorBodiesAndSpacecraft: [],
      canonAnnotations: [],
    };
    const withParentSystem = buildPlanetViewBreadcrumbs(null, solPlanetSummary, 'earth');
    expect(withParentSystem[0]?.href).toBe('/galaxy?pose=solar-quadrant&focus=sol');
  });

  describe('buildDiscoverBreadcrumbs', () => {
    it('returns root Discover crumb when activeLayerCard is null', () => {
      expect(buildDiscoverBreadcrumbs(null)).toEqual([{ label: 'Discover' }]);
      expect(buildDiscoverBreadcrumbs(null, false)).toEqual([{ label: 'Discover' }]);
    });

    it('returns linked Discover crumb when activeLayerCard is null and linkRootWhenEmpty is true', () => {
      expect(buildDiscoverBreadcrumbs(null, true)).toEqual([
        { label: 'Discover', href: '/discover' },
      ]);
    });

    it('returns Discover link and layer title when activeLayerCard is in overview mode', () => {
      const overviewCard: ActiveLayerCardModel = {
        mode: 'overview',
        layerId: 'canon-project-hail-mary',
        layerSlug: 'project-hail-mary',
        title: 'Hail Mary',
        kind: 'fictional-canon',
        kindLabel: 'Fictional Canon',
        description: 'Project Hail Mary canon layer.',
        itemCount: 3,
        startHref: '/discover/system/tau-ceti?layer=project-hail-mary:tau-ceti',
        prevHref: '/discover',
        prevLabel: 'All Tours',
        prevSubtitle: 'Discover',
        nextHref: '/discover/system/tau-ceti?layer=project-hail-mary:tau-ceti',
        nextLabel: 'Begin Tour',
        nextSubtitle: 'Tau Ceti',
        steps: [
          {
            index: 1,
            itemSlug: 'tau-ceti',
            title: 'Tau Ceti',
            href: '/discover/system/tau-ceti?layer=project-hail-mary:tau-ceti',
            isActive: false,
          },
        ],
        closeHref: '/discover',
      };

      expect(buildDiscoverBreadcrumbs(overviewCard)).toEqual([
        { label: 'Discover', href: '/discover' },
        { label: 'Hail Mary' },
      ]);
    });

    it('returns Discover link, overview link, and item title when activeLayerCard is in item mode', () => {
      const itemCard: ActiveLayerCardModel = {
        mode: 'item',
        layerId: 'canon-project-hail-mary',
        layerSlug: 'project-hail-mary',
        layerTitle: 'Hail Mary',
        kind: 'fictional-canon',
        kindLabel: 'Fictional Canon',
        overviewHref: '/discover?select=layer:project-hail-mary&layer=project-hail-mary',
        stepIndex: 1,
        totalItems: 3,
        itemSlug: 'tau-ceti',
        itemTitle: 'Tau Ceti',
        text: 'Destination star system.',
        prevHref: '/discover?select=layer:project-hail-mary&layer=project-hail-mary',
        prevLabel: 'Overview',
        prevSubtitle: 'Hail Mary',
        nextHref: '/discover/system/keid?layer=project-hail-mary:keid',
        nextLabel: 'Next',
        nextSubtitle: 'Keid',
        steps: [
          {
            index: 1,
            itemSlug: 'tau-ceti',
            title: 'Tau Ceti',
            href: '/discover/system/tau-ceti?layer=project-hail-mary:tau-ceti',
            isActive: true,
          },
        ],
        inspectMapHref: '/system/tau-ceti?center=tau-ceti&focus=tau-ceti',
        closeHref: '/discover',
      };

      expect(buildDiscoverBreadcrumbs(itemCard)).toEqual([
        { label: 'Discover', href: '/discover' },
        {
          label: 'Hail Mary',
          href: '/discover?select=layer:project-hail-mary&layer=project-hail-mary',
        },
        { label: 'Tau Ceti' },
      ]);
    });
  });
});
