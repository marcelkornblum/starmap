import type { GalaxySceneData } from '../../../data/galaxySceneDataTypes';
import type { SpatialEntityDefinition } from '../entity';
import type { StarDossierData } from './SystemScene';
import type { ExoplanetRecord } from '../../../types/astro';

export interface MacroGalaxySceneContentProps {
  initialSelectedId?: string | null;
  poseMode?: 'landing' | 'solar-quadrant';
  onInspectEntity?: (entityId: string) => void;
  onSelectEntity?: (entityId: string | null) => void;
  onFocusChange?: (entityId: string | null) => void;
  onPanCommit?: (coords: readonly [number, number, number]) => void;
  suppressCenterTransition?: boolean;
  centerCoordinates?:
    | readonly [number, number, number]
    | [number, number, number]
    | { x: number; y: number; z: number };
  centerId?: string;
  cameraDistance?: number;
  additionalEntities?: readonly SpatialEntityDefinition[];
  galaxySceneData?: GalaxySceneData;
}

export interface MacroGalaxyViewSceneProps extends MacroGalaxySceneContentProps {
  className?: string;
  variant?: 'card' | 'fullscreen';
}

export interface GalacticSceneContentProps {
  initialSelectedId?: string | null;
  onInspectSystem?: (systemId: string) => void;
  onSelectSystem?: (systemId: string | null) => void;
  onFocusChange?: (systemId: string | null) => void;
  onPanCommit?: (coords: readonly [number, number, number]) => void;
  suppressCenterTransition?: boolean;
  centerCoordinates?:
    | readonly [number, number, number]
    | [number, number, number]
    | { x: number; y: number; z: number };
  centerId?: string;
  cameraDistance?: number;
  additionalEntities?: readonly SpatialEntityDefinition[];
}

export interface GalacticViewSceneProps extends GalacticSceneContentProps {
  className?: string;
  variant?: 'card' | 'fullscreen';
}

export interface SystemSceneContentProps {
  systemId?: string;
  system?: StarDossierData;
  centerId?: string;
  centerCoordinates?:
    | readonly [number, number, number]
    | [number, number, number]
    | { x: number; y: number; z: number };
  onInspectPlanet?: (planetId: string) => void;
  onSelectEntity?: (entityId: string | null) => void;
}

export interface SystemViewSceneProps extends SystemSceneContentProps {
  onNavigateNeighbourhood?: () => void;
  className?: string;
  variant?: 'card' | 'fullscreen';
}

export interface PlanetarySceneContentProps {
  planetId?: string;
  planet?: ExoplanetRecord;
  centerId?: string;
  centerCoordinates?:
    | readonly [number, number, number]
    | [number, number, number]
    | { x: number; y: number; z: number };
  onInspectSatellite?: (satelliteId: string) => void;
  onSelectEntity?: (entityId: string | null) => void;
}

export interface PlanetaryViewSceneProps extends PlanetarySceneContentProps {
  onNavigateSystem?: () => void;
  onNavigateNeighbourhood?: () => void;
  className?: string;
  variant?: 'card' | 'fullscreen';
}
