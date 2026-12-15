import { beforeEach, describe, expect, it, vi } from 'vitest';
import { preloadSceneEntry } from '../../../services/navigation/scalePreloader';

const mockGalaxyScene = () => null;
const mockGalacticScene = () => null;
const mockSystemScene = () => null;
const mockPlanetaryScene = () => null;

vi.mock('../../canvas/scenes/GalaxySceneEntry', () => ({
  default: mockGalaxyScene,
  GalaxySceneContent: mockGalaxyScene,
}));

vi.mock('../../canvas/scenes/GalacticSceneEntry', () => ({
  default: mockGalacticScene,
  GalacticSceneContent: mockGalacticScene,
}));

vi.mock('../../canvas/scenes/SystemSceneEntry', () => ({
  default: mockSystemScene,
  SystemSceneContent: mockSystemScene,
}));

vi.mock('../../canvas/scenes/PlanetarySceneEntry', () => ({
  default: mockPlanetaryScene,
  PlanetarySceneContent: mockPlanetaryScene,
}));

import {
  getLoadedGalaxyScene,
  getLoadedGalacticScene,
  getLoadedPlanetaryScene,
  getLoadedSystemScene,
  LazyGalaxySceneContent,
} from './sceneEntryLoader';

describe('sceneEntryLoader', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('registers loadSceneEntry for all four spatial scales including galaxy', async () => {
    expect(LazyGalaxySceneContent).toBeDefined();

    await expect(preloadSceneEntry('galaxy')).resolves.toBe(mockGalaxyScene);
    expect(getLoadedGalaxyScene()).toBe(mockGalaxyScene);
    await expect(preloadSceneEntry('galaxy')).resolves.toBe(mockGalaxyScene);

    await expect(preloadSceneEntry('neighbourhood')).resolves.toBe(mockGalacticScene);
    expect(getLoadedGalacticScene()).toBe(mockGalacticScene);

    await expect(preloadSceneEntry('system')).resolves.toBe(mockSystemScene);
    expect(getLoadedSystemScene()).toBe(mockSystemScene);

    await expect(preloadSceneEntry('planet')).resolves.toBe(mockPlanetaryScene);
    expect(getLoadedPlanetaryScene()).toBe(mockPlanetaryScene);
  });
});
