import { useCallback } from 'react';
import type { useOptionalRouter, StarmapSearchParams } from '../hooks/useSpaLocation';
import { prefetchEntitySelection } from '../services/details/prefetchEntitySelection';
import { useCameraStore } from '../stores/useCameraStore';
import { useUIStore } from '../stores/useUIStore';
import { toUrlSlug } from '../utils/datasetLayerSlugs';
import { isDiscoverPathname } from '../utils/spatialRoute';
import { buildDiscoverClearFocusSearch, buildMapExitSearch } from './discoverViewHelpers';

type OptionalRouter = ReturnType<typeof useOptionalRouter>;

/**
 * Provides the neighbourhood-scale 3D focus/selection handler, managing optimistic camera state,
 * prefetching, UI detent elevation, and Map/Discover route transitions.
 */
export function useNeighbourhoodFocusNavigation(
  router: OptionalRouter,
  pathname: string,
): (id: string | null) => void {
  return useCallback(
    (id: string | null): void => {
      const slug = id ? toUrlSlug(id) : null;
      const cam = useCameraStore.getState();
      if (id && slug) {
        prefetchEntitySelection(id, id);
        cam.recordCanvasFocus([slug, id]);
        cam.setPendingCenterSlug(null);
        cam.setInFlightFocusSlug(slug);
        if (useUIStore.getState().detailsDetent === 'collapsed') {
          useUIStore.getState().setDetailsDetent('peek');
        }
      } else {
        cam.clearCanvasFocus();
        cam.setPendingCenterSlug(null);
        cam.setInFlightFocusSlug(null);
      }

      if (router && typeof router.navigate === 'function') {
        const currentPathname = router.state?.location?.pathname ?? pathname;
        const isDiscoverPath = isDiscoverPathname(currentPathname);
        const mapRoute = currentPathname === '/' ? '/' : '/neighbourhood';
        const targetTo = !id && isDiscoverPath ? '/discover' : mapRoute;
        const navPromise = router.navigate({
          to: targetTo,
          search: (prev: StarmapSearchParams = {}) =>
            id ? buildMapExitSearch(prev, id) : buildDiscoverClearFocusSearch(prev),
          replace: !(id !== null && isDiscoverPath),
        });
        if (navPromise && typeof navPromise.then === 'function') {
          void navPromise.catch(() => {}).finally(() => {
            if (useCameraStore.getState().inFlightFocusSlug === slug) {
              useCameraStore.getState().setInFlightFocusSlug(undefined);
            }
          });
        } else {
          cam.setInFlightFocusSlug(undefined);
        }
      } else {
        cam.setInFlightFocusSlug(undefined);
      }
    },
    [router, pathname],
  );
}
