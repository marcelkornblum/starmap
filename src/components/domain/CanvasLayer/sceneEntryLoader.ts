import type React from 'react';
import { lazy } from 'react';
import {
  registerSceneEntryPreloader,
  type SpatialCanvasScope,
} from '../../../services/navigation/scalePreloader';
import type { GalaxySceneContent } from '../../canvas/scenes/GalaxySceneEntry';
import type { GalacticSceneContent } from '../../canvas/scenes/GalacticSceneEntry';
import type { SystemSceneContent } from '../../canvas/scenes/SystemSceneEntry';
import type { PlanetarySceneContent } from '../../canvas/scenes/PlanetarySceneEntry';

interface LoadedSceneMap {
  galaxy?: typeof GalaxySceneContent;
  neighbourhood?: typeof GalacticSceneContent;
  system?: typeof SystemSceneContent;
  planet?: typeof PlanetarySceneContent;
}

const loadedScenes: LoadedSceneMap = {};

function loadSceneEntry(scope: SpatialCanvasScope): Promise<unknown> {
  if (scope === 'galaxy') {
    if (loadedScenes.galaxy) return Promise.resolve(loadedScenes.galaxy);
    return import('../../canvas/scenes/GalaxySceneEntry').then((m) => {
      loadedScenes.galaxy = m.default;
      return m.default;
    });
  }
  if (scope === 'neighbourhood') {
    if (loadedScenes.neighbourhood) return Promise.resolve(loadedScenes.neighbourhood);
    return import('../../canvas/scenes/GalacticSceneEntry').then((m) => {
      loadedScenes.neighbourhood = m.default;
      return m.default;
    });
  }
  if (scope === 'system') {
    if (loadedScenes.system) return Promise.resolve(loadedScenes.system);
    return import('../../canvas/scenes/SystemSceneEntry').then((m) => {
      loadedScenes.system = m.default;
      return m.default;
    });
  }
  if (loadedScenes.planet) return Promise.resolve(loadedScenes.planet);
  return import('../../canvas/scenes/PlanetarySceneEntry').then((m) => {
    loadedScenes.planet = m.default;
    return m.default;
  });
}

registerSceneEntryPreloader(loadSceneEntry);

export function getLoadedMacroGalaxyScene(): typeof GalaxySceneContent | undefined {
  return loadedScenes.galaxy;
}

export function getLoadedGalacticScene(): typeof GalacticSceneContent | undefined {
  return loadedScenes.neighbourhood;
}

export function getLoadedSystemScene(): typeof SystemSceneContent | undefined {
  return loadedScenes.system;
}

export function getLoadedPlanetaryScene(): typeof PlanetarySceneContent | undefined {
  return loadedScenes.planet;
}

export const LazyMacroGalaxySceneContent: React.LazyExoticComponent<typeof GalaxySceneContent> = lazy(
  () =>
    import('../../canvas/scenes/GalaxySceneEntry').then((m) => {
      loadedScenes.galaxy = m.default;
      return m;
    }),
);

export const LazyGalacticSceneContent: React.LazyExoticComponent<typeof GalacticSceneContent> = lazy(
  () =>
    import('../../canvas/scenes/GalacticSceneEntry').then((m) => {
      loadedScenes.neighbourhood = m.default;
      return m;
    }),
);

export const LazySystemSceneContent: React.LazyExoticComponent<typeof SystemSceneContent> = lazy(
  () =>
    import('../../canvas/scenes/SystemSceneEntry').then((m) => {
      loadedScenes.system = m.default;
      return m;
    }),
);

export const LazyPlanetarySceneContent: React.LazyExoticComponent<typeof PlanetarySceneContent> = lazy(
  () =>
    import('../../canvas/scenes/PlanetarySceneEntry').then((m) => {
      loadedScenes.planet = m.default;
      return m;
    }),
);
