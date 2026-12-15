import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Breadcrumbs } from '../components/domain/Breadcrumbs';
import { CanvasLayer } from '../components/domain/CanvasLayer';
import { Minimap } from '../components/domain/Minimap';
import { SpatialShell } from '../components/domain/SpatialShell';
import {
  getCachedGalaxyRegionsCatalog,
  loadGalaxyRegionsCatalog,
} from '../data/galaxyRepository';
import { useOptionalRouter } from '../hooks/useSpaLocation';
import { buildGalaxyMinimapOrientation } from '../services/details/galaxyMinimap';
import { useCameraStore } from '../stores/useCameraStore';
import type { GalaxyRegionsCatalog } from '../types/galaxyField';
import { setPendingSpatialNavigationHref } from '../utils/spatialRoute';
import { resolveAppHref } from '../utils/url';
import { handleSpatialTouchPointerMissed } from './spatialTouchMiss';

const GALAXY_BREADCRUMBS = [{ label: 'Galaxy' }] as const;
const GALAXY_BREADCRUMBS_NODE = <Breadcrumbs items={GALAXY_BREADCRUMBS} />;

function isThenable(value: unknown): value is PromiseLike<unknown> {
  return (
    value !== null &&
    (typeof value === 'object' || typeof value === 'function') &&
    typeof (value as PromiseLike<unknown>).then === 'function'
  );
}

/**
 * Kiloparsec-scale Milky Way overview route (`/galaxy`) hosted inside the persistent SpatialShell.
 */
export const GalaxyView: React.FC = () => {
  const router = useOptionalRouter();
  const [regionsCatalog, setRegionsCatalog] = useState<GalaxyRegionsCatalog | null>(
    () => getCachedGalaxyRegionsCatalog(),
  );

  useEffect(() => {
    if (regionsCatalog !== null) {
      return;
    }

    const controller = new AbortController();
    void loadGalaxyRegionsCatalog(controller.signal)
      .then((catalog) => {
        if (!controller.signal.aborted) {
          setRegionsCatalog(catalog);
        }
      })
      .catch(() => {
        // Non-fatal fallback: buildGalaxyMinimapOrientation uses frame defaults when null.
      });

    return () => {
      controller.abort();
    };
  }, [regionsCatalog]);

  const minimapOrientation = useMemo(
    () => buildGalaxyMinimapOrientation(regionsCatalog),
    [regionsCatalog],
  );
  const minimapNode = useMemo(
    () => <Minimap orientation={minimapOrientation} />,
    [minimapOrientation],
  );

  const handleDiveToRoute = useCallback(
    (route: string) => {
      const resolved = resolveAppHref(route) ?? route;
      // Clear any stale saved neighbourhood pose so cross-scale dives always honour target framing.
      useCameraStore.getState().setSavedNeighbourhoodCamera(null);
      setPendingSpatialNavigationHref(resolved);

      if (router && typeof router.navigate === 'function') {
        let navResult: unknown;
        try {
          navResult = router.navigate({ href: resolved });
        } catch (error) {
          setPendingSpatialNavigationHref(null);
          throw error;
        }
        if (isThenable(navResult)) {
          void Promise.resolve(navResult)
            .finally(() => {
              setPendingSpatialNavigationHref(null);
            })
            .catch(() => {});
        } else {
          queueMicrotask(() => {
            setPendingSpatialNavigationHref(null);
          });
        }
      } else if (router?.history?.push) {
        try {
          router.history.push(resolved);
        } finally {
          queueMicrotask(() => {
            setPendingSpatialNavigationHref(null);
          });
        }
      }
    },
    [router],
  );

  return (
    <SpatialShell
      testId="galaxy-view-root"
      activeWorkspace="map"
      canvas={
        <CanvasLayer
          scope="galaxy"
          onDiveToRoute={handleDiveToRoute}
          onTouchPointerMissed={handleSpatialTouchPointerMissed}
        />
      }
      breadcrumbs={GALAXY_BREADCRUMBS_NODE}
      minimapOrientation={minimapOrientation}
      minimap={minimapNode}
    />
  );
};

export default GalaxyView;
