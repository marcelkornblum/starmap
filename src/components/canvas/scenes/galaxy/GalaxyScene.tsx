import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { MACRO_GALAXY_FRAME } from '../../../../config/referenceFrames';
import {
  getCachedGalaxyDiscField,
  getCachedGalaxyLocalCavityField,
  getCachedGalaxyRegionsCatalog,
  loadGalaxyDiscField,
  loadGalaxyLocalCavityField,
  loadGalaxyRegionsCatalog,
} from '../../../../data/galaxyRepository';
import type {
  DecodedGalaxyField,
  GalaxyRegionKind,
  GalaxyRegionRecord,
  GalaxyRegionsCatalog,
} from '../../../../types/galaxyField';
import type { CelestialClassification } from '../../../../types/spatial';
import type { SpatialEntityDefinition } from '../../entity';
import { SpatialViewport } from '../../viewport/SpatialViewport';
import { OuterGalaxyContourLayer } from './OuterGalaxyContourLayer';
import { RelativeVolumetricLayer } from './RelativeVolumetricLayer';
import { SoftFeatureHullsLayer } from './SoftFeatureHullsLayer';

export interface GalaxySceneProps {
  readonly initialSelectedId?: string | null;
  readonly onInspectRegion?: (regionId: string) => void;
  readonly onSelectRegion?: (regionId: string | null) => void;
  readonly onFocusChange?: (regionId: string | null) => void;
  readonly onDiveToRoute?: (route: string) => void;
  readonly onRegionsCatalogLoaded?: (catalog: GalaxyRegionsCatalog) => void;
  readonly minCameraDistance?: number;
  readonly maxCameraDistance?: number;
}

interface GalaxySceneDataState {
  readonly discField: DecodedGalaxyField | null;
  readonly localField: DecodedGalaxyField | null;
  readonly regionsCatalog: GalaxyRegionsCatalog | null;
}

const LANDMARK_REGION_KINDS = new Set<GalaxyRegionKind>([
  'origin',
  'landmark',
  'bar',
  'arm',
]);

function mapRegionKindToClassification(kind: GalaxyRegionKind): CelestialClassification {
  switch (kind) {
    case 'origin':
      return 'star';
    case 'landmark':
      return 'barycentre';
    case 'bar':
    case 'arm':
      return 'stellar-cluster';
    default:
      return 'stellar-system';
  }
}

function isAbortError(err: unknown): boolean {
  return err instanceof DOMException
    ? err.name === 'AbortError'
    : typeof err === 'object' &&
        err !== null &&
        'name' in err &&
        (err as { name?: unknown }).name === 'AbortError';
}

function mapRegionsToEntities(
  regions: readonly GalaxyRegionRecord[],
): SpatialEntityDefinition[] {
  const entities: SpatialEntityDefinition[] = [];
  for (const region of regions) {
    if (!LANDMARK_REGION_KINDS.has(region.kind) && !region.diveTargetRoute) {
      continue;
    }
    entities.push({
      id: region.id,
      name: region.name,
      position: [
        region.positionKpc[0],
        region.positionKpc[1],
        region.positionKpc[2],
      ],
      classification: mapRegionKindToClassification(region.kind),
      data: {
        regionKind: region.kind,
        slug: region.slug,
        confidence: region.confidence,
        regime: region.regime,
        ...(region.diveTargetRoute ? { diveTargetRoute: region.diveTargetRoute } : {}),
      },
    });
  }
  return entities;
}

/**
 * Canonical production scene for kiloparsec-scale Milky Way cartography.
 * Renders dual 3D volumetric density fields, Z=0 contour isolines, analytical
 * cloud/cavity hulls, and 1x-scaled landmark reticles inside `MACRO_GALAXY_FRAME`.
 */
export const GalaxyScene: React.FC<GalaxySceneProps> = React.memo(({
  initialSelectedId,
  onInspectRegion,
  onSelectRegion,
  onFocusChange,
  onDiveToRoute,
  onRegionsCatalogLoaded,
  minCameraDistance,
  maxCameraDistance,
}) => {
  const [dataState, setDataState] = useState<GalaxySceneDataState>(() => ({
    discField: getCachedGalaxyDiscField(),
    localField: getCachedGalaxyLocalCavityField(),
    regionsCatalog: getCachedGalaxyRegionsCatalog(),
  }));

  const { discField, localField, regionsCatalog } = dataState;

  useEffect(() => {
    if (discField && localField && regionsCatalog) {
      return;
    }

    const controller = new AbortController();
    Promise.all([
      discField ? Promise.resolve(discField) : loadGalaxyDiscField(controller.signal),
      localField ? Promise.resolve(localField) : loadGalaxyLocalCavityField(controller.signal),
      regionsCatalog ? Promise.resolve(regionsCatalog) : loadGalaxyRegionsCatalog(controller.signal),
    ])
      .then(([loadedDisc, loadedLocal, loadedCatalog]) => {
        if (controller.signal.aborted) return;
        setDataState({
          discField: loadedDisc,
          localField: loadedLocal,
          regionsCatalog: loadedCatalog,
        });
      })
      .catch((err: unknown) => {
        if (controller.signal.aborted || isAbortError(err)) return;
        console.error('[GalaxyScene] Failed to load galaxy volumetric shards:', err);
      });

    return () => {
      controller.abort();
    };
  }, [discField, localField, regionsCatalog]);

  useEffect(() => {
    if (regionsCatalog) {
      onRegionsCatalogLoaded?.(regionsCatalog);
    }
  }, [regionsCatalog, onRegionsCatalogLoaded]);

  const regionById = useMemo(() => {
    const map = new Map<string, GalaxyRegionRecord>();
    if (!regionsCatalog) return map;
    for (const region of regionsCatalog.regions) {
      map.set(region.id, region);
    }
    return map;
  }, [regionsCatalog]);

  const entities = useMemo<SpatialEntityDefinition[]>(
    () => (regionsCatalog ? mapRegionsToEntities(regionsCatalog.regions) : []),
    [regionsCatalog],
  );

  const handleInspect = useCallback(
    (id: string) => {
      const region = regionById.get(id);
      if (region?.diveTargetRoute) {
        onDiveToRoute?.(region.diveTargetRoute);
        return;
      }
      onInspectRegion?.(id);
    },
    [regionById, onDiveToRoute, onInspectRegion],
  );

  const isLoaded = Boolean(discField && localField && regionsCatalog);

  return (
    <SpatialViewport
      frame={MACRO_GALAXY_FRAME}
      entities={entities}
      minCameraDistance={minCameraDistance}
      maxCameraDistance={maxCameraDistance}
      initialSelectedId={initialSelectedId}
      enableFocusTransition={false}
      onInspect={handleInspect}
      onSelect={onSelectRegion}
      onFocusChange={onFocusChange}
    >
      {isLoaded && discField && localField && regionsCatalog ? (
        <>
          <RelativeVolumetricLayer
            discField={discField}
            localField={localField}
            discOuterCutoffKpc={regionsCatalog.frameMeta.discOuterCutoffKpc}
            galacticCenterKpc={regionsCatalog.frameMeta.galacticCenterKpc}
          />
          <OuterGalaxyContourLayer
            discField={discField}
            localField={localField}
            discOuterCutoffKpc={regionsCatalog.frameMeta.discOuterCutoffKpc}
            galacticCenterKpc={regionsCatalog.frameMeta.galacticCenterKpc}
          />
          <SoftFeatureHullsLayer regions={regionsCatalog.regions} />
        </>
      ) : null}
    </SpatialViewport>
  );
});

GalaxyScene.displayName = 'GalaxyScene';
