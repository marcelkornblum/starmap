import React, { useMemo, useState } from 'react';
import { OrbitControls } from '@react-three/drei';
import { MACRO_GALAXY_FRAME } from '../../../config/referenceFrames';
import { getCachedGalaxyRegionsCatalog } from '../../../data/galaxyRepository';
import type {
  GalaxyCameraPresetKey,
  GalaxyRegionsCatalog,
} from '../../../types/galaxyField';
import { DEFAULT_GALACTIC_UP } from './galacticCameraHelpers';
import { StandaloneSceneShell } from './StandaloneSceneShell';
import { GalaxyCameraController } from './galaxy/GalaxyCameraController';
import { GalaxyScene } from './galaxy/GalaxyScene';

export interface GalaxySceneContentProps {
  readonly initialSelectedId?: string | null;
  readonly centerCoordinates?: readonly [number, number, number];
  readonly focusEntityId?: string | null;
  readonly onInspectRegion?: (regionId: string) => void;
  readonly onSelectRegion?: (regionId: string | null) => void;
  readonly onFocusChange?: (regionId: string | null) => void;
  readonly onDiveToRoute?: (route: string) => void;
  readonly initialPresetKey?: GalaxyCameraPresetKey;
}

export interface GalaxyViewSceneProps extends GalaxySceneContentProps {
  readonly className?: string;
  readonly variant?: 'card' | 'fullscreen';
}

const GALAXY_ORBIT_DAMPING_FACTOR = 0.08;

export const GalaxySceneContent: React.FC<GalaxySceneContentProps> = React.memo(({
  initialSelectedId = null,
  centerCoordinates,
  focusEntityId = null,
  onInspectRegion,
  onSelectRegion,
  onFocusChange,
  onDiveToRoute,
  initialPresetKey = 'landing',
}) => {
  const [regionsCatalog, setRegionsCatalog] = useState<GalaxyRegionsCatalog | null>(
    () => getCachedGalaxyRegionsCatalog(),
  );

  const resolvedCenterCoordinates = useMemo(() => {
    if (centerCoordinates) return centerCoordinates;
    if (!focusEntityId || !regionsCatalog) return undefined;
    const match = regionsCatalog.regions.find(
      (region) => region.id === focusEntityId || region.slug === focusEntityId,
    );
    return match?.positionKpc;
  }, [centerCoordinates, focusEntityId, regionsCatalog]);

  const initialPreset = regionsCatalog ? regionsCatalog.presets[initialPresetKey] : undefined;
  const arrivalPreset = regionsCatalog ? regionsCatalog.presets.solarQuadrant : undefined;

  return (
    <>
      <ambientLight intensity={0.45} />

      <OrbitControls
        makeDefault
        enableDamping
        dampingFactor={GALAXY_ORBIT_DAMPING_FACTOR}
        minDistance={MACRO_GALAXY_FRAME.camera.minDistance}
        maxDistance={MACRO_GALAXY_FRAME.camera.maxDistance}
      />

      <GalaxyCameraController
        initialPreset={initialPreset}
        arrivalPreset={arrivalPreset}
        centerCoordinates={resolvedCenterCoordinates}
        focusEntityId={focusEntityId}
      />

      <GalaxyScene
        initialSelectedId={focusEntityId ?? initialSelectedId}
        onInspectRegion={onInspectRegion}
        onSelectRegion={onSelectRegion}
        onFocusChange={onFocusChange}
        onDiveToRoute={onDiveToRoute}
        onRegionsCatalogLoaded={setRegionsCatalog}
        minCameraDistance={MACRO_GALAXY_FRAME.camera.minDistance}
        maxCameraDistance={MACRO_GALAXY_FRAME.camera.maxDistance}
      />
    </>
  );
});

GalaxySceneContent.displayName = 'GalaxySceneContent';

export const GalaxyViewScene: React.FC<GalaxyViewSceneProps> = (props) => (
  <StandaloneSceneShell
    className={props.className}
    variant={props.variant}
    camera={{
      position: MACRO_GALAXY_FRAME.camera.defaultPosition,
      up: DEFAULT_GALACTIC_UP,
      fov: MACRO_GALAXY_FRAME.camera.baseFov,
      far: MACRO_GALAXY_FRAME.camera.far,
    }}
  >
    <GalaxySceneContent {...props} />
  </StandaloneSceneShell>
);

export default GalaxySceneContent;
