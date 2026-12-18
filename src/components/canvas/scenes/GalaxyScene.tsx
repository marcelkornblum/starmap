import React from 'react';
import { MACRO_GALAXY_FRAME } from '../../../config/referenceFrames';
import type { GalaxyTileEntityMetadata } from '../../../utils/galaxyTileCodec';
import type { SpatialEntityDefinition } from '../entity';
import { GalaxyTileHullsLayer } from '../galaxy/GalaxyTileHullsLayer';
import { OuterGalaxyContourLayer } from '../galaxy/OuterGalaxyContourLayer';
import { RelativeVolumetricLayer } from '../galaxy/RelativeVolumetricLayer';
import { SpatialViewport } from '../viewport/SpatialViewport';
import { useResolvedGalaxyLandmarks } from './galaxyLandmarkResolver';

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
}

/**
 * GalaxyScene: Canonical production scene for kiloparsec-scale Milky Way cartography (`MACRO_GALAXY_FRAME`).
 * Renders dual-LOD volumetric stippling, multi-LOD tile hulls, Z=0 outer contours, and runtime landmarks.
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
}) => {
  const entities = useResolvedGalaxyLandmarks(additionalEntities);

  return (
    <SpatialViewport
      frame={MACRO_GALAXY_FRAME}
      entities={entities}
      minCameraDistance={minCameraDistance}
      maxCameraDistance={maxCameraDistance}
      initialSelectedId={initialSelectedId}
      onInspect={onInspectEntity}
      onSelect={onSelectEntity}
      onFocusChange={onFocusChange}
      debugHitarea={debugHitarea}
    >
      <RelativeVolumetricLayer />
      <GalaxyTileHullsLayer onActiveEntitiesChange={onActiveTileEntitiesChange} />
      <OuterGalaxyContourLayer />
    </SpatialViewport>
  );
});

GalaxyScene.displayName = 'GalaxyScene';
