import { toUrlSlug } from '../../utils/datasetLayerSlugs';
import { formatSlugFallbackTitle } from '../../utils/starNaming';
import type { ActiveLayerCardModel } from '../layerCardNavigation';
import { buildSystemDetailsHref } from './detailsNavigation';
import type { FocusedEntityDetails } from './detailsEntityTypes';
import type { PlanetaryBodiesSummary } from './detailsHierarchyTypes';
import type { BreadcrumbRouteLink } from './detailsNavigationTypes';

export const GALAXY_SOLAR_QUADRANT_HREF = '/galaxy?pose=solar-quadrant';

/**
 * Builds the `/galaxy?pose=solar-quadrant` href, preserving an optional focused system or structure slug.
 */
export const buildGalaxySolarQuadrantHref = (focusSlug?: string | null): string => {
  const slug = focusSlug ? toUrlSlug(focusSlug) : '';
  return slug
    ? `${GALAXY_SOLAR_QUADRANT_HREF}&focus=${encodeURIComponent(slug)}`
    : GALAXY_SOLAR_QUADRANT_HREF;
};

/**
 * Builds the root breadcrumb for `/galaxy`.
 */
export const buildGalaxyViewBreadcrumbs = (): readonly BreadcrumbRouteLink[] => [
  { label: 'Galaxy' },
];

/**
 * Builds the Map-workspace breadcrumbs for `/neighbourhood`.
 */
export const buildNeighbourhoodViewBreadcrumbs = (
  focusedSlug?: string | null,
): readonly BreadcrumbRouteLink[] => [
  { label: 'Galaxy', href: buildGalaxySolarQuadrantHref(focusedSlug) },
  { label: 'Neighbourhood' },
];

/**
 * Builds the workspace breadcrumbs for `/discover*` routes based on the active layer card.
 */
export const buildDiscoverBreadcrumbs = (
  activeLayerCard: ActiveLayerCardModel | null,
  linkRootWhenEmpty = false,
): readonly BreadcrumbRouteLink[] => {
  if (activeLayerCard === null) {
    return linkRootWhenEmpty
      ? [{ label: 'Discover', href: '/discover' }]
      : [{ label: 'Discover' }];
  }
  if (activeLayerCard.mode === 'overview') {
    return [
      { label: 'Discover', href: '/discover' },
      { label: activeLayerCard.title },
    ];
  }
  return [
    { label: 'Discover', href: '/discover' },
    { label: activeLayerCard.layerTitle, href: activeLayerCard.overviewHref },
    { label: activeLayerCard.itemTitle },
  ];
};

export const buildSystemViewBreadcrumbs = (
  details: FocusedEntityDetails | null,
  urlSystemSlug: string | null,
  _hasExplicitFocus?: boolean,
): readonly BreadcrumbRouteLink[] => {
  const sysName =
    details?.systemName ??
    (urlSystemSlug ? formatSlugFallbackTitle(urlSystemSlug) : 'System');
  const preservedSlug = urlSystemSlug ?? details?.systemName ?? details?.systemId;

  return [
    { label: 'Galaxy', href: buildGalaxySolarQuadrantHref(preservedSlug) },
    { label: 'Neighbourhood', href: '/neighbourhood' },
    { label: sysName, reticleType: details?.reticleType ?? 'stellar-system' },
  ];
};

export const buildPlanetViewBreadcrumbs = (
  details: FocusedEntityDetails | null,
  planetaryElements: PlanetaryBodiesSummary | null,
  urlPlanetSlug: string | null,
  _hasExplicitFocus?: boolean,
): readonly BreadcrumbRouteLink[] => {
  const sysName =
    planetaryElements?.systemName ?? details?.systemName ?? 'System';
  const sysHref =
    planetaryElements?.systemHref ?? buildSystemDetailsHref(sysName);
  const preservedSlug =
    planetaryElements?.systemName ??
    details?.systemName ??
    planetaryElements?.systemId ??
    details?.systemId;

  const planetName =
    planetaryElements?.planetName ??
    (details?.focusedKind === 'planet' ? details.name : undefined) ??
    (urlPlanetSlug ? formatSlugFallbackTitle(urlPlanetSlug) : 'Planet');

  return [
    { label: 'Galaxy', href: buildGalaxySolarQuadrantHref(preservedSlug) },
    { label: 'Neighbourhood', href: '/neighbourhood' },
    { label: sysName, href: sysHref, reticleType: 'stellar-system' },
    {
      label: planetName,
      reticleType: details?.reticleType ?? 'terrestrial',
    },
  ];
};
