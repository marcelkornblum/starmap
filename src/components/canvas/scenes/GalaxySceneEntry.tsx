import React, { useMemo } from 'react';
import { OrbitControls } from '@react-three/drei';
import { MACRO_GALAXY_FRAME } from '../../../config/referenceFrames';
import { useCameraStore } from '../../../stores/useCameraStore';
import { CONTROLS_DAMPING_FACTOR } from '../engineConfig';
import { MapCameraController } from './MapCameraController';
import { GalaxyScene } from './GalaxyScene';
import { StandaloneSceneShell } from './StandaloneSceneShell';
import { resolveCenterCoords } from './cameraControllerUtils';
import { clampGalaxyCameraDistance } from './galaxyCameraClamp';
import {
  GALAXY_LANDING_POSE,
  GALAXY_SOLAR_QUADRANT_POSE,
  type GalaxyLandingPose,
  type GalaxyPoseMode,
} from './mapLandingPoses';
import type {
  MacroGalaxySceneContentProps,
  MacroGalaxyViewSceneProps,
} from './spatialSceneTypes';

function resolveReadonlyGalaxyViewCamera(
  poseMode: GalaxyPoseMode = 'landing',
  centerCoordinates?: MacroGalaxyViewSceneProps['centerCoordinates'],
  cameraDistance?: number,
): GalaxyLandingPose {
  const basePose =
    poseMode === 'solar-quadrant' ? GALAXY_SOLAR_QUADRANT_POSE : GALAXY_LANDING_POSE;
  const saved = useCameraStore.getState().savedGalaxyCamera;
  if (poseMode !== 'solar-quadrant' && saved && !centerCoordinates && cameraDistance === undefined) {
    return {
      position: saved.position,
      target: saved.target,
      up: saved.up,
      zoom: saved.zoom,
      fov: MACRO_GALAXY_FRAME.camera.baseFov,
      distance: saved.focalDistance,
    };
  }
  if (!centerCoordinates && cameraDistance === undefined) {
    return basePose;
  }
  const resolvedTarget = centerCoordinates
    ? resolveCenterCoords(centerCoordinates)
    : basePose.target;
  const resolvedDistance = clampGalaxyCameraDistance(cameraDistance) ?? basePose.distance;
  const dx = basePose.position[0] - basePose.target[0];
  const dy = basePose.position[1] - basePose.target[1];
  const dz = basePose.position[2] - basePose.target[2];
  const baseLen = Math.hypot(dx, dy, dz);
  const scale = baseLen > 1e-6 ? resolvedDistance / baseLen : 1;
  return {
    position: [
      resolvedTarget[0] + dx * scale,
      resolvedTarget[1] + dy * scale,
      resolvedTarget[2] + dz * scale,
    ],
    target: resolvedTarget,
    up: basePose.up,
    zoom: 1,
    fov: MACRO_GALAXY_FRAME.camera.baseFov,
    distance: resolvedDistance,
  };
}

export const GalaxySceneContent: React.FC<MacroGalaxySceneContentProps> = React.memo(({
  initialSelectedId = null,
  poseMode = 'landing',
  onInspectEntity,
  onSelectEntity,
  onFocusChange,
  onPanCommit,
  suppressCenterTransition,
  centerCoordinates,
  centerId,
  cameraDistance,
  additionalEntities,
  galaxySceneData,
}) => {
  const targetCoords = useMemo(
    () => (centerCoordinates ? resolveCenterCoords(centerCoordinates) : undefined),
    [centerCoordinates],
  );
  const hasExplicitCenter = Boolean(centerCoordinates);

  return (
    <>
      <ambientLight intensity={0.4} />

      <OrbitControls
        makeDefault
        enableDamping
        dampingFactor={CONTROLS_DAMPING_FACTOR}
        minDistance={MACRO_GALAXY_FRAME.camera.minDistance}
        maxDistance={MACRO_GALAXY_FRAME.camera.maxDistance}
      />

      <MapCameraController
        scale="galaxy"
        poseMode={poseMode}
        target={targetCoords}
        distance={cameraDistance}
        hasExplicitCenter={hasExplicitCenter}
        suppressCenterTransition={suppressCenterTransition}
        onPanCommit={onPanCommit}
      />

      <GalaxyScene
        initialSelectedId={initialSelectedId ?? centerId}
        onInspectEntity={onInspectEntity}
        onSelectEntity={onSelectEntity}
        onFocusChange={onFocusChange}
        additionalEntities={additionalEntities}
        galaxySceneData={galaxySceneData}
        minCameraDistance={MACRO_GALAXY_FRAME.camera.minDistance}
        maxCameraDistance={MACRO_GALAXY_FRAME.camera.maxDistance}
      />
    </>
  );
});

GalaxySceneContent.displayName = 'GalaxySceneContent';

export const GalaxyViewScene: React.FC<MacroGalaxyViewSceneProps> = (props) => {
  const initialCam = useMemo(
    () =>
      resolveReadonlyGalaxyViewCamera(
        props.poseMode,
        props.centerCoordinates,
        props.cameraDistance,
      ),
    [props.poseMode, props.centerCoordinates, props.cameraDistance],
  );

  return (
    <StandaloneSceneShell
      className={props.className}
      variant={props.variant}
      camera={{
        position: initialCam.position,
        up: initialCam.up,
        fov: initialCam.fov,
        near: MACRO_GALAXY_FRAME.camera.near,
        far: MACRO_GALAXY_FRAME.camera.far,
      }}
    >
      <GalaxySceneContent {...props} />
    </StandaloneSceneShell>
  );
};

export default GalaxySceneContent;
