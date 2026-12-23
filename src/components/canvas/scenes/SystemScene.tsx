import React, { useEffect, useMemo } from 'react';
import { SpatialViewport } from '../viewport/SpatialViewport';
import { SYSTEM_FRAME } from '../../../config/referenceFrames';
import { useApertureStore } from '../../../stores/useApertureStore';
import {
  getStandardInitialCamera,
  STANDARD_CAMERA_DISTANCES,
} from '../cartography/cartographyCamera';
import type { ExoplanetRecord } from '../../../types/astro';
import type { SpatialEntityDefinition } from '../entity';
import { SystemCameraController } from './SystemCameraController';
import { resolveTargetCoordsFromEntities } from './planetaryEntityResolver';
import { useResolvedSystemEntitiesAndTarget } from './sceneTargetHelpers';

export interface StarDossierData {
  id: string;
  name: string;
  properName?: string;
  spectralType?: string;
  luminosityLsun?: number;
  massMsun?: number;
  radiusRsun?: number;
  effectiveTempK?: number;
  distPc?: number;
  con?: string | null;
  planets?: ExoplanetRecord[];
  overviewText?: string;
}

export interface SystemSceneProps {
  systemId?: string;
  system?: StarDossierData;
  centerId?: string;
  centerCoordinates?:
    | readonly [number, number, number]
    | [number, number, number]
    | { x: number; y: number; z: number };
  resolvedEntities?: SpatialEntityDefinition[];
  onInspectPlanet?: (planetId: string) => void;
  onSelectEntity?: (entityId: string | null) => void;
  debugHitarea?: boolean;
}

interface SystemSceneViewportProps {
  readonly entities: SpatialEntityDefinition[];
  readonly targetCoords: [number, number, number];
  readonly hasExplicitCenter: boolean;
  readonly isTargetHydrated?: boolean;
  readonly onInspectPlanet?: (planetId: string) => void;
  readonly onSelectEntity?: (entityId: string | null) => void;
  readonly debugHitarea: boolean;
}

const SystemSceneViewport: React.FC<SystemSceneViewportProps> = ({
  entities,
  targetCoords,
  hasExplicitCenter,
  isTargetHydrated = true,
  onInspectPlanet,
  onSelectEntity,
  debugHitarea,
}) => {
  const standardCam = useMemo(
    () =>
      getStandardInitialCamera(
        STANDARD_CAMERA_DISTANCES.system,
        targetCoords,
        SYSTEM_FRAME.camera.baseFov,
      ),
    [targetCoords],
  );

  if (entities.length === 0) {
    return null;
  }

  return (
    <>
      <SystemCameraController
        scope="system"
        position={standardCam.position}
        target={standardCam.target}
        up={standardCam.up}
        fov={standardCam.fov}
        hasExplicitCenter={hasExplicitCenter}
        isTargetHydrated={isTargetHydrated}
      />
      <SpatialViewport
        frame={SYSTEM_FRAME}
        entities={entities}
        cameraDistance={STANDARD_CAMERA_DISTANCES.system}
        onInspect={onInspectPlanet}
        onSelect={onSelectEntity}
        onFocusChange={onSelectEntity}
        debugHitarea={debugHitarea}
      />
    </>
  );
};

const SystemSceneFromLookup: React.FC<SystemSceneProps> = ({
  systemId,
  system: explicitSystem,
  centerId,
  centerCoordinates,
  onInspectPlanet,
  onSelectEntity,
  debugHitarea = false,
}) => {
  const { entities, targetCoords, isSystemDetailReady } = useResolvedSystemEntitiesAndTarget(
    systemId,
    explicitSystem,
    centerId,
    centerCoordinates,
  );
  const hasExplicitCenter = Boolean(centerCoordinates || centerId);
  const isTargetHydrated =
    !centerId ||
    Boolean(centerCoordinates) ||
    (isSystemDetailReady && entities.length > 1) ||
    (entities[0] !== undefined && entities[0].id === centerId);

  return (
    <SystemSceneViewport
      entities={entities}
      targetCoords={targetCoords}
      hasExplicitCenter={hasExplicitCenter}
      isTargetHydrated={isTargetHydrated}
      onInspectPlanet={onInspectPlanet}
      onSelectEntity={onSelectEntity}
      debugHitarea={debugHitarea}
    />
  );
};

const SystemSceneWithEntities: React.FC<
  SystemSceneProps & { readonly resolvedEntities: SpatialEntityDefinition[] }
> = ({
  resolvedEntities,
  centerId,
  centerCoordinates,
  onInspectPlanet,
  onSelectEntity,
  debugHitarea = false,
}) => {
  const targetCoords = useMemo(
    () => resolveTargetCoordsFromEntities(resolvedEntities, centerId, centerCoordinates),
    [resolvedEntities, centerId, centerCoordinates],
  );
  const hasExplicitCenter = Boolean(centerCoordinates || centerId);

  return (
    <SystemSceneViewport
      entities={resolvedEntities}
      targetCoords={targetCoords}
      hasExplicitCenter={hasExplicitCenter}
      onInspectPlanet={onInspectPlanet}
      onSelectEntity={onSelectEntity}
      debugHitarea={debugHitarea}
    />
  );
};

/**
 * SystemScene: Canonical production scene for stellar system cartography.
 * Renders the central star(s) and Keplerian orbiting planetary bodies mapped into SYSTEM_FRAME.
 */
export const SystemScene: React.FC<SystemSceneProps> = React.memo((props) => {
  useEffect(() => () => {
    useApertureStore.getState().resetApertureStore(SYSTEM_FRAME.id);
  }, []);

  if (props.resolvedEntities) {
    return <SystemSceneWithEntities {...props} resolvedEntities={props.resolvedEntities} />;
  }
  return <SystemSceneFromLookup {...props} />;
});
