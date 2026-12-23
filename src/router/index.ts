import { lazy } from 'react';
import {
  createRouter,
  createRoute,
  createRootRoute,
  defaultStringifySearch,
  lazyRouteComponent,
  redirect,
} from '@tanstack/react-router';
import {
  useSpaLocation,
  resolveSpaLocation,
  type StarmapSearchParams,
} from '../hooks/useSpaLocation';
import { registerGuideViewsPreloader } from '../services/navigation/guidePreloader';
import { registerSpatialViewPreloader } from '../services/navigation/scalePreloader';
import {
  filterSelectParamValue,
  preserveStarmapSearchDelimiters,
} from '../utils/url';
import { RootLayout } from './RootLayout';

registerSpatialViewPreloader((scope) => {
  if (scope === 'galaxy') return import('../views/GalaxyView');
  if (scope === 'neighbourhood') return import('../views/NeighbourhoodView');
  if (scope === 'system') return import('../views/SystemView');
  return import('../views/PlanetView');
});

const LazyGalaxyView = lazy(() =>
  import('../views/GalaxyView').then((m) => ({ default: m.GalaxyView })),
);
const NeighbourhoodView = lazy(() =>
  import('../views/NeighbourhoodView').then((m) => ({ default: m.NeighbourhoodView })),
);
const HazardDetailView = lazyRouteComponent(
  () => import('../views/HazardDetailView'),
  'HazardDetailView',
);
const HazardsListView = lazyRouteComponent(
  () => import('../views/HazardsListView'),
  'HazardsListView',
);
const LegendGuideView = lazyRouteComponent(
  () => import('../views/LegendGuideView'),
  'LegendGuideView',
);
const MetricDetailView = lazyRouteComponent(
  () => import('../views/MetricDetailView'),
  'MetricDetailView',
);
const MetricsListView = lazyRouteComponent(
  () => import('../views/MetricsListView'),
  'MetricsListView',
);
const PlanetTypeDetailView = lazyRouteComponent(
  () => import('../views/PlanetTypeDetailView'),
  'PlanetTypeDetailView',
);
const PlanetTypesListView = lazyRouteComponent(
  () => import('../views/PlanetTypesListView'),
  'PlanetTypesListView',
);
const PlanetView = lazy(() =>
  import('../views/PlanetView').then((m) => ({ default: m.PlanetView })),
);
const SearchView = lazyRouteComponent(
  () => import('../views/SearchView'),
  'SearchView',
);
const StarTypeDetailView = lazyRouteComponent(
  () => import('../views/StarTypeDetailView'),
  'StarTypeDetailView',
);
const StarTypesListView = lazyRouteComponent(
  () => import('../views/StarTypesListView'),
  'StarTypesListView',
);
const SystemView = lazy(() =>
  import('../views/SystemView').then((m) => ({ default: m.SystemView })),
);

registerGuideViewsPreloader(() =>
  Promise.all([
    StarTypesListView.preload?.(),
    PlanetTypesListView.preload?.(),
    MetricsListView.preload?.(),
    HazardsListView.preload?.(),
    LegendGuideView.preload?.(),
  ]),
);

export {
  useSpaLocation,
  resolveSpaLocation,
  type StarmapSearchParams,
  RootLayout,
};

/**
 * RFC 3986 §3.4 search string serializer preserving literal `:` and `,` characters
 * for clean `?select=tag:habitable-candidate,layer:project-hail-mary,sol` URLs.
 */
export function stringifyStarmapSearch(search: Record<string, unknown>): string {
  return preserveStarmapSearchDelimiters(defaultStringifySearch(search));
}

// Root route definition with global search params validation
export const rootRoute = createRootRoute({
  component: RootLayout,
  validateSearch: (search: Record<string, unknown>): StarmapSearchParams => {
    const result: StarmapSearchParams = {};

    if (typeof search.q === 'string' && search.q.length > 0) {
      result.q = search.q;
    }
    if (typeof search.searchCategory === 'string' && search.searchCategory.length > 0) {
      result.searchCategory = search.searchCategory;
    }
    if (typeof search.focus === 'string' && search.focus.length > 0) {
      result.focus = search.focus;
    }
    if (typeof search.select === 'string' && search.select.length > 0) {
      const cleaned = filterSelectParamValue(
        search.select,
        (token) =>
          !token.startsWith('tag:') &&
          !token.startsWith('star-type:') &&
          !token.startsWith('planet-type:') &&
          !token.startsWith('collection:') &&
          !token.startsWith('canon:'),
      );
      if (cleaned !== null) {
        result.select = cleaned;
      }
    }
    if (typeof search.layer === 'string' && search.layer.trim().length > 0) {
      result.layer = search.layer.trim();
    }
    if (typeof search.route === 'string' && search.route.length > 0) {
      result.route = search.route;
    }
    if (typeof search.center === 'string' && search.center.trim().length > 0) {
      result.center = search.center.trim();
    }
    if (search.pose === 'solar-quadrant' || search.pose === 'landing') {
      result.pose = search.pose;
    }

    return result;
  },
});

/** Root index route redirecting cleanly to `/discover` without forwarding query params. */
export const indexRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/',
  beforeLoad: () => {
    throw redirect({ to: '/discover', search: {}, replace: true });
  },
});

export const mainSearchRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/search',
  component: SearchView,
});

export const mainGalaxyRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/galaxy',
  component: LazyGalaxyView,
});

export const mainNeighbourhoodRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/neighbourhood',
  component: NeighbourhoodView,
});

export const mainSystemRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/system/$systemId',
  component: SystemView,
});

export const mainPlanetRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/planet/$planetId',
  component: PlanetView,
});

export const mainDiscoverRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/discover',
  component: NeighbourhoodView,
});

export const discoverSystemRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/discover/system/$systemId',
  component: SystemView,
});

export const discoverPlanetRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/discover/planet/$planetId',
  component: PlanetView,
});

export const starTypesListRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/guide/star-types',
  component: StarTypesListView,
});

export const starTypeDetailRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/guide/star-types/$starType',
  component: StarTypeDetailView,
});

export const planetTypesListRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/guide/planet-types',
  component: PlanetTypesListView,
});

export const planetTypeDetailRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/guide/planet-types/$planetType',
  component: PlanetTypeDetailView,
});

export const metricsListRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/guide/metrics',
  component: MetricsListView,
});

export const metricDetailRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/guide/metrics/$metricId',
  component: MetricDetailView,
});

export const hazardsListRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/guide/hazards',
  component: HazardsListView,
});

export const hazardDetailRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/guide/hazards/$hazardId',
  component: HazardDetailView,
});

export const legendGuideRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/guide/legend',
  component: LegendGuideView,
});

export const routeTree = rootRoute.addChildren([
  indexRoute,
  mainSearchRoute,
  mainGalaxyRoute,
  mainNeighbourhoodRoute,
  mainSystemRoute,
  mainPlanetRoute,
  mainDiscoverRoute,
  discoverSystemRoute,
  discoverPlanetRoute,
  starTypesListRoute,
  starTypeDetailRoute,
  planetTypesListRoute,
  planetTypeDetailRoute,
  metricsListRoute,
  metricDetailRoute,
  hazardsListRoute,
  hazardDetailRoute,
  legendGuideRoute,
]);

export const router = createRouter({
  routeTree,
  basepath: import.meta.env?.BASE_URL ?? '/',
  defaultPreload: 'intent',
  stringifySearch: stringifyStarmapSearch,
});

declare module '@tanstack/react-router' {
  interface Register {
    router: typeof router;
  }
}
