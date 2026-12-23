import React, { useMemo } from 'react';
import { OrbitControls } from '@react-three/drei';
import { GALACTIC_FRAME } from '../../../config/referenceFrames';
import { CONTROLS_DAMPING_FACTOR } from '../engineConfig';
import { DEFAULT_GALACTIC_MIN_DISTANCE_PC } from '../instrument/instrumentDefaults';
import { NeighbourhoodScene } from './NeighbourhoodScene';
import { MapCameraController } from './MapCameraController';
import { StandaloneSceneShell } from './StandaloneSceneShell';
import { resolveCenterCoords } from './cameraControllerUtils';
import { useNeighbourhoodViewCamera } from './useNeighbourhoodViewCamera';
import { useGalacticCeilingDistance } from './useGalacticCeilingDistance';
import type {
  GalacticSceneContentProps,
  GalacticViewSceneProps,
} from './spatialSceneTypes';

export const GalacticSceneContent: React.FC<GalacticSceneContentProps> = React.memo(({
  initialSelectedId = null,
  onInspectSystem,
  onSelectSystem,
  onFocusChange,
  onPanCommit,
  suppressCenterTransition,
  centerCoordinates,
  centerId,
  cameraDistance,
  additionalEntities,
}) => {
  const targetCoords = useMemo(() => resolveCenterCoords(centerCoordinates), [centerCoordinates]);
  const hasExplicitCenter = Boolean(centerCoordinates);
  const [maxSafeDistance, setCeilingApertureRadiusPc] = useGalacticCeilingDistance();

  return (
    <>
      <ambientLight intensity={0.4} />

      <OrbitControls
        makeDefault
        enableDamping
        dampingFactor={CONTROLS_DAMPING_FACTOR}
        minDistance={DEFAULT_GALACTIC_MIN_DISTANCE_PC}
        maxDistance={maxSafeDistance}
      />

      <MapCameraController
        scale="neighbourhood"
        target={targetCoords}
        distance={cameraDistance}
        hasExplicitCenter={hasExplicitCenter}
        suppressCenterTransition={suppressCenterTransition}
        onPanCommit={onPanCommit}
      />

      <NeighbourhoodScene
        initialSelectedId={initialSelectedId ?? centerId}
        onInspectSystem={onInspectSystem}
        onSelectSystem={onSelectSystem}
        onFocusChange={onFocusChange}
        additionalEntities={additionalEntities}
        onCeilingApertureRadiusChange={setCeilingApertureRadiusPc}
        minCameraDistance={DEFAULT_GALACTIC_MIN_DISTANCE_PC}
        maxCameraDistance={maxSafeDistance}
      />
    </>
  );
});

export const GalacticViewScene: React.FC<GalacticViewSceneProps> = (props) => {
  const standardCam = useNeighbourhoodViewCamera(props.centerCoordinates, props.cameraDistance);

  return (
    <StandaloneSceneShell
      className={props.className}
      variant={props.variant}
      camera={{
        position: standardCam.position,
        up: standardCam.up,
        fov: standardCam.fov,
        far: GALACTIC_FRAME.camera.far,
      }}
    >
      <GalacticSceneContent {...props} />
    </StandaloneSceneShell>
  );
};

export default GalacticSceneContent;
