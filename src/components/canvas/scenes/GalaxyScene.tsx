import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { MACRO_GALAXY_FRAME } from '../../../config/referenceFrames';
import { SOL_REFERENCE_TARGET } from '../../../config/referenceTargets';
import type { GalaxySceneData } from '../../../data/galaxySceneDataTypes';
import { buildGalaxyApertureSource } from '../../../services/aperture/suppliers/galaxyApertureSupplier';
import { useApertureStore } from '../../../stores/useApertureStore';
import type { GalaxyTileEntityMetadata } from '../../../utils/galaxyTileCodec';
import type { SpatialEntityDefinition } from '../entity';
import { GalaxyTileHullsLayer } from '../galaxy/GalaxyTileHullsLayer';
import { OuterGalaxyContourLayer } from '../galaxy/OuterGalaxyContourLayer';
import { RelativeVolumetricLayer } from '../galaxy/RelativeVolumetricLayer';
import { SpatialViewport } from '../viewport/SpatialViewport';
import {
  shouldSuppressSolOriginLandmark,
  useResolvedGalaxyLandmarks,
} from './galaxyLandmarkResolver';

const EMPTY_TILE_ENTITIES: readonly GalaxyTileEntityMetadata[] = [];

export interface GalaxySceneProps {
  readonly additionalEntities?: readonly SpatialEntityDefinition[];
  readonly initialSelectedId?: string | null;
  readonly onInspectEntity?: (entityId: string) => void;
  readonly onSelectEntity?: (entityId: string | null) => void;
  readonly onFocusChange?: (entityId: string | null) => void;
  readonly debugHitarea?: boolean;
  readonly minCameraDistance?: number;
  readonly maxCameraDistance?: number;
  readonly onActiveTileEntitiesChange?: (entities: readonly GalaxyTileEntityMetadata[]) => void;
  readonly galaxySceneData?: GalaxySceneData;
}

/**
 * GalaxyScene: Canonical production scene for kiloparsec-scale Milky Way cartography (`MACRO_GALAXY_FRAME`).
 * Renders dual-LOD volumetric stippling, multi-LOD tile hulls, Z=0 outer contours, and unified aperture reticles.
 */
export const GalaxyScene: React.FC<GalaxySceneProps> = React.memo(({
  additionalEntities,
  initialSelectedId,
  onInspectEntity,
  onSelectEntity,
  onFocusChange,
  debugHitarea = false,
  minCameraDistance = MACRO_GALAXY_FRAME.camera.minDistance,
  maxCameraDistance = MACRO_GALAXY_FRAME.camera.maxDistance,
  onActiveTileEntitiesChange,
  galaxySceneData,
}) => {
  const landmarkEntities = useResolvedGalaxyLandmarks(
    additionalEntities,
    galaxySceneData?.landmarkDetails,
  );
  const focusedOverrideEntity = useApertureStore((s) => s.focusedOverrideEntity);
  const [tileEntities, setTileEntities] =
    useState<readonly GalaxyTileEntityMetadata[]>(EMPTY_TILE_ENTITIES);
  const [committedApertureEntities, setCommittedApertureEntities] =
    useState<SpatialEntityDefinition[] | null>(null);

  useEffect(
    () => () => {
      useApertureStore.getState().resetApertureStore('galaxy');
    },
    [],
  );

  const handleActiveTileEntitiesChange = useCallback(
    (nextTileEntities: readonly GalaxyTileEntityMetadata[]) => {
      setTileEntities(nextTileEntities);
      onActiveTileEntitiesChange?.(nextTileEntities);
    },
    [onActiveTileEntitiesChange],
  );

  const apertureSource = useMemo(
    () => buildGalaxyApertureSource(tileEntities, landmarkEntities),
    [tileEntities, landmarkEntities],
  );

  const entities = useMemo(() => {
    if (committedApertureEntities === null) {
      return landmarkEntities;
    }
    const suppressSol = shouldSuppressSolOriginLandmark(focusedOverrideEntity);
    const needsSolFilter =
      suppressSol && committedApertureEntities.some((e) => e.id === SOL_REFERENCE_TARGET.id);
    const needsOverrideInsert =
      Boolean(focusedOverrideEntity) &&
      !committedApertureEntities.some((e) => e.id === focusedOverrideEntity?.id);
    if (!needsSolFilter && !needsOverrideInsert) {
      return committedApertureEntities;
    }
    const next = needsSolFilter
      ? committedApertureEntities.filter((e) => e.id !== SOL_REFERENCE_TARGET.id)
      : [...committedApertureEntities];
    if (needsOverrideInsert && focusedOverrideEntity) {
      next.push(focusedOverrideEntity);
    }
    return next;
  }, [committedApertureEntities, landmarkEntities, focusedOverrideEntity]);

  return (
    <SpatialViewport
      frame={MACRO_GALAXY_FRAME}
      entities={entities}
      apertureSource={apertureSource}
      isApertureHydrated={true}
      onCommittedActiveEntities={setCommittedApertureEntities}
      minCameraDistance={minCameraDistance}
      maxCameraDistance={maxCameraDistance}
      initialSelectedId={initialSelectedId}
      onInspect={onInspectEntity}
      onSelect={onSelectEntity}
      onFocusChange={onFocusChange}
      debugHitarea={debugHitarea}
    >
      <group name="galaxy-data-space-group" scale={MACRO_GALAXY_FRAME.worldUnitsPerPc}>
        <RelativeVolumetricLayer
          macroField={galaxySceneData?.macroField}
          localField={galaxySceneData?.localField}
        />
        <GalaxyTileHullsLayer onActiveEntitiesChange={handleActiveTileEntitiesChange} />
        <OuterGalaxyContourLayer
          macroField={galaxySceneData?.macroField}
          midplaneSlice={galaxySceneData?.midplaneSlice}
        />
      </group>
    </SpatialViewport>
  );
});

GalaxyScene.displayName = 'GalaxyScene';
