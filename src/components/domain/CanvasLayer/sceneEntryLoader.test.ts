import { describe, expect, it, vi } from 'vitest';
import { preloadSceneEntry } from '../../../services/navigation/scalePreloader';

const MockGalaxySceneContent = () => null;
const MockGalacticSceneContent = () => null;
const MockSystemSceneContent = () => null;
const MockPlanetarySceneContent = () => null;

vi.mock('../../canvas/scenes/GalaxySceneEntry', () => ({
  default: MockGalaxySceneContent,
  GalaxySceneContent: MockGalaxySceneContent,
}));

vi.mock('../../canvas/scenes/GalacticSceneEntry', () => ({
  default: MockGalacticSceneContent,
  GalacticSceneContent: MockGalacticSceneContent,
}));

vi.mock('../../canvas/scenes/SystemSceneEntry', () => ({
  default: MockSystemSceneContent,
  SystemSceneContent: MockSystemSceneContent,
}));

vi.mock('../../canvas/scenes/PlanetarySceneEntry', () => ({
  default: MockPlanetarySceneContent,
  PlanetarySceneContent: MockPlanetarySceneContent,
}));

import {
  LazyGalacticSceneContent,
  LazyMacroGalaxySceneContent,
  LazyPlanetarySceneContent,
  LazySystemSceneContent,
  getLoadedGalacticScene,
  getLoadedMacroGalaxyScene,
  getLoadedPlanetaryScene,
  getLoadedSystemScene,
} from './sceneEntryLoader';

describe('sceneEntryLoader', () => {
  it('exposes React.lazy scene components for all four spatial scales', () => {
    const REACT_LAZY_TYPE = Symbol.for('react.lazy');
    expect((LazyMacroGalaxySceneContent as unknown as { $$typeof?: symbol }).$$typeof).toBe(
      REACT_LAZY_TYPE,
    );
    expect((LazyGalacticSceneContent as unknown as { $$typeof?: symbol }).$$typeof).toBe(
      REACT_LAZY_TYPE,
    );
    expect((LazySystemSceneContent as unknown as { $$typeof?: symbol }).$$typeof).toBe(
      REACT_LAZY_TYPE,
    );
    expect((LazyPlanetarySceneContent as unknown as { $$typeof?: symbol }).$$typeof).toBe(
      REACT_LAZY_TYPE,
    );
  });

  it('preloads galaxy scene entry lazily and populates getLoadedMacroGalaxyScene()', async () => {
    expect(getLoadedMacroGalaxyScene()).toBeUndefined();

    const loaded = await preloadSceneEntry('galaxy');
    expect(loaded).toBe(MockGalaxySceneContent);
    expect(getLoadedMacroGalaxyScene()).toBe(MockGalaxySceneContent);

    const cached = await preloadSceneEntry('galaxy');
    expect(cached).toBe(MockGalaxySceneContent);
  });

  it('preloads neighbourhood, system, and planet scene entries and populates getters', async () => {
    await expect(preloadSceneEntry('neighbourhood')).resolves.toBe(MockGalacticSceneContent);
    expect(getLoadedGalacticScene()).toBe(MockGalacticSceneContent);

    await expect(preloadSceneEntry('system')).resolves.toBe(MockSystemSceneContent);
    expect(getLoadedSystemScene()).toBe(MockSystemSceneContent);

    await expect(preloadSceneEntry('planet')).resolves.toBe(MockPlanetarySceneContent);
    expect(getLoadedPlanetaryScene()).toBe(MockPlanetarySceneContent);
  });
});
