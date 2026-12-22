import React, { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { SpatialViewport } from '../viewport/SpatialViewport';
import { GALACTIC_FRAME } from '../../../config/referenceFrames';
import { STANDARD_CAMERA_DISTANCES } from '../cartography/cartographyCamera';
import { buildNeighbourhoodApertureSource } from '../../../services/aperture/suppliers/neighbourhoodApertureSupplier';
import type { GalaxyHullBatchSnapshot } from '../../../services/galaxy/galaxyTileBatching';
import { SectorPointCloud, type SpatialEntityDefinition } from '../entity';
import { GalaxyTileHullsLayer } from '../galaxy/GalaxyTileHullsLayer';
import { NEIGHBOURHOOD_TILE_HULLS_CONFIG } from '../galaxy/tileHullsConfig';
import { useActiveStarsStore } from '../../../stores/useActiveStarsStore';
import { useApertureStore } from '../../../stores/useApertureStore';
import { getDeviceTierBudget, subscribeDeviceTier } from '../../../services/deviceTierService';
import type { SystemSummaryNode } from '../../../types/astro';
import {
  NEIGHBOURHOOD_SCENE_MAX_STREAMED_ENTITIES,
  mergeNeighbourhoodSceneEntities,
} from './neighbourhoodEntityMerge';

export { NEIGHBOURHOOD_SCENE_MAX_STREAMED_ENTITIES };

export interface NeighbourhoodSceneProps {
  additionalEntities?: readonly SpatialEntityDefinition[];
  initialSelectedId?: string | null;
  onInspectSystem?: (systemId: string) => void;
  onSelectSystem?: (systemId: string | null) => void;
  onFocusChange?: (systemId: string | null) => void;
  debugHitarea?: boolean;
  onCeilingApertureRadiusChange?: (radiusPc: number | null) => void;
  minCameraDistance?: number;
  maxCameraDistance?: number;
}

interface NeighbourhoodHydrationSnapshot {
  readonly streamedSummaries: readonly SystemSummaryNode[];
  readonly hasHydrated: boolean;
  readonly focusPointPc: readonly [number, number, number];
}

const getDeviceTierSnapshot = (): string => getDeviceTierBudget().tier;

/**
 * NeighbourhoodScene: Canonical production scene for Milky Way top-level galactic cartography.
 * Renders streamed 3D sector point cloud, ISM hulls, and unified aperture reticles mapped into GALACTIC_FRAME.
 */
export const NeighbourhoodScene: React.FC<NeighbourhoodSceneProps> = React.memo(({
  additionalEntities,
  initialSelectedId,
  onInspectSystem,
  onSelectSystem,
  onFocusChange,
  debugHitarea = false,
  onCeilingApertureRadiusChange,
  minCameraDistance,
  maxCameraDistance,
}) => {
  const [hydrationState, setHydrationState] = useState<NeighbourhoodHydrationSnapshot>(() => ({
    streamedSummaries: [],
    hasHydrated: useActiveStarsStore.getState().summaries.length > 0,
    focusPointPc: [0, 0, 0],
  }));
  const { streamedSummaries, hasHydrated, focusPointPc } = hydrationState;
  const [ismBatch, setIsmBatch] = useState<GalaxyHullBatchSnapshot | null>(null);
  const [committedSceneEntities, setCommittedSceneEntities] =
    useState<SpatialEntityDefinition[] | null>(null);

  const tierSnapshot = useSyncExternalStore(
    subscribeDeviceTier,
    getDeviceTierSnapshot,
    getDeviceTierSnapshot,
  );
  const budget = useMemo(() => {
    void tierSnapshot;
    return getDeviceTierBudget();
  }, [tierSnapshot]);

  const lastCeilingRadiusRef = useRef<number | null>(null);
  const hasReceivedFirstSummariesRef = useRef(false);

  const handleHydratedSummariesChange = useCallback(
    (summaries: readonly SystemSummaryNode[], nextFocusPointPc?: readonly [number, number, number]) => {
      const applyUpdates = () => {
        useActiveStarsStore.getState().setSummaries(summaries);
        setHydrationState((prev) => {
          const summariesUnchanged =
            prev.streamedSummaries.length === summaries.length &&
            prev.streamedSummaries.every((s, idx) => s.id === summaries[idx]?.id);
          const focusUnchanged = !nextFocusPointPc || (
            prev.focusPointPc[0] === nextFocusPointPc[0] &&
            prev.focusPointPc[1] === nextFocusPointPc[1] &&
            prev.focusPointPc[2] === nextFocusPointPc[2]
          );

          if (prev.hasHydrated && summariesUnchanged && focusUnchanged) return prev;

          return {
            hasHydrated: true,
            streamedSummaries: summariesUnchanged ? prev.streamedSummaries : summaries,
            focusPointPc: focusUnchanged ? prev.focusPointPc : [nextFocusPointPc[0], nextFocusPointPc[1], nextFocusPointPc[2]],
          };
        });
      };
      if (!hasReceivedFirstSummariesRef.current || import.meta.env.MODE === 'test') {
        hasReceivedFirstSummariesRef.current = true;
        applyUpdates();
      } else {
        React.startTransition(applyUpdates);
      }
    },
    [],
  );

  useEffect(() => () => {
    useActiveStarsStore.getState().clear();
    useApertureStore.getState().resetApertureStore('galactic');
  }, []);

  useEffect(() => {
    let nextRadius: number | null = null;
    if (streamedSummaries.length >= budget.maxActiveEntities) {
      const boundary = streamedSummaries[budget.maxActiveEntities - 1];
      if (boundary) {
        nextRadius = Math.round(
          Math.hypot(
            boundary.x - focusPointPc[0],
            boundary.y - focusPointPc[1],
            boundary.z - focusPointPc[2],
          ),
        );
      }
    }
    if (lastCeilingRadiusRef.current !== nextRadius) {
      lastCeilingRadiusRef.current = nextRadius;
      onCeilingApertureRadiusChange?.(nextRadius);
    }
  }, [streamedSummaries, focusPointPc, budget.maxActiveEntities, onCeilingApertureRadiusChange]);

  const apertureSource = useMemo(
    () =>
      buildNeighbourhoodApertureSource({
        streamedSummaries,
        additionalEntities,
        ismItems: ismBatch?.spatialGrid.items,
      }),
    [streamedSummaries, additionalEntities, ismBatch],
  );

  const entities = useMemo<SpatialEntityDefinition[]>(
    () => mergeNeighbourhoodSceneEntities(committedSceneEntities, additionalEntities),
    [committedSceneEntities, additionalEntities],
  );

  const sectorPointCloudElement = useMemo(
    () => <SectorPointCloud onHydratedSummariesChange={handleHydratedSummariesChange} />,
    [handleHydratedSummariesChange],
  );

  return (
    <SpatialViewport
      frame={GALACTIC_FRAME}
      entities={entities}
      apertureSource={apertureSource}
      isApertureHydrated={hasHydrated}
      onCommittedActiveEntities={setCommittedSceneEntities}
      cameraDistance={STANDARD_CAMERA_DISTANCES.galactic}
      minCameraDistance={minCameraDistance}
      maxCameraDistance={maxCameraDistance}
      initialSelectedId={initialSelectedId}
      onInspect={onInspectSystem}
      onSelect={onSelectSystem}
      onFocusChange={onFocusChange}
      debugHitarea={debugHitarea}
    >
      {sectorPointCloudElement}
      <GalaxyTileHullsLayer
        config={NEIGHBOURHOOD_TILE_HULLS_CONFIG}
        onBatchSnapshotChange={setIsmBatch}
      />
    </SpatialViewport>
  );
});

NeighbourhoodScene.displayName = 'NeighbourhoodScene';
