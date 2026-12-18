import { describe, it, expect, beforeEach, vi } from 'vitest';
import {
  getPendingSpatialNavigationPoseMode,
  getPendingSpatialNavigationTarget,
  isDiscoverPathname,
  isSpatialRoutePathname,
  normalizeRoutePathname,
  parseGalaxyPoseModeFromSearch,
  parseSpatialNavigationTarget,
  parseSpatialRouteTarget,
  parseSpatialWorkspace,
  setPendingSpatialNavigationHref,
  subscribePendingSpatialRoute,
} from './spatialRoute';

describe('normalizeRoutePathname', () => {
  it('strips trailing slashes while preserving root slash', () => {
    expect(normalizeRoutePathname('/')).toBe('/');
    expect(normalizeRoutePathname('/neighbourhood/')).toBe('/neighbourhood');
    expect(normalizeRoutePathname('/discover///')).toBe('/discover');
    expect(normalizeRoutePathname('/system/sol/')).toBe('/system/sol');
  });
});

describe('isDiscoverPathname', () => {
  it('returns true for discover routes, ignoring trailing slashes, queries, and hashes', () => {
    expect(isDiscoverPathname('/discover')).toBe(true);
    expect(isDiscoverPathname('/discover/')).toBe(true);
    expect(isDiscoverPathname('/discover?layer=project-hail-mary')).toBe(true);
    expect(isDiscoverPathname('/discover#overlay')).toBe(true);
    expect(isDiscoverPathname('/discover/system/tau-ceti')).toBe(true);
    expect(isDiscoverPathname('/discover/planet/earth?focus=moon')).toBe(true);
    expect(isDiscoverPathname('/discover/system/')).toBe(true);
  });

  it('returns false for non-discover routes and empty paths', () => {
    expect(isDiscoverPathname('/')).toBe(false);
    expect(isDiscoverPathname('/neighbourhood')).toBe(false);
    expect(isDiscoverPathname('/system/sol')).toBe(false);
    expect(isDiscoverPathname('/planet/earth')).toBe(false);
    expect(isDiscoverPathname('/guide/star-types')).toBe(false);
    expect(isDiscoverPathname('/search')).toBe(false);
    expect(isDiscoverPathname('/discover-foo')).toBe(false);
    expect(isDiscoverPathname('')).toBe(false);
  });
});

describe('isSpatialRoutePathname', () => {
  it('returns true for galaxy, root, and neighbourhood routes, ignoring trailing slashes and query strings', () => {
    expect(isSpatialRoutePathname('/galaxy')).toBe(true);
    expect(isSpatialRoutePathname('/galaxy/')).toBe(true);
    expect(isSpatialRoutePathname('/galaxy?pose=solar-quadrant')).toBe(true);
    expect(isSpatialRoutePathname('/')).toBe(true);
    expect(isSpatialRoutePathname('/?focus=sol')).toBe(true);
    expect(isSpatialRoutePathname('/neighbourhood')).toBe(true);
    expect(isSpatialRoutePathname('/neighbourhood/')).toBe(true);
    expect(isSpatialRoutePathname('/neighbourhood?center=0,0,0')).toBe(true);
    expect(isSpatialRoutePathname('/neighbourhood/?focus=sirius')).toBe(true);
    expect(isSpatialRoutePathname('/neighbourhood/sector-alpha')).toBe(true);
    expect(isSpatialRoutePathname('/neighbourhood/sector-alpha/')).toBe(true);
  });

  it('returns true for system and planet routes, ignoring trailing slashes and query strings', () => {
    expect(isSpatialRoutePathname('/system/sol')).toBe(true);
    expect(isSpatialRoutePathname('/system/sol/')).toBe(true);
    expect(isSpatialRoutePathname('/system/alpha-centauri?focus=proxima')).toBe(true);
    expect(isSpatialRoutePathname('/planet/earth')).toBe(true);
    expect(isSpatialRoutePathname('/planet/earth/')).toBe(true);
    expect(isSpatialRoutePathname('/planet/kepler-186f?center=0,0,0')).toBe(true);
  });

  it('returns true for discover routes with neighbourhood, system, or planet targets', () => {
    expect(isSpatialRoutePathname('/discover')).toBe(true);
    expect(isSpatialRoutePathname('/discover/')).toBe(true);
    expect(isSpatialRoutePathname('/discover?layer=project-hail-mary')).toBe(true);
    expect(isSpatialRoutePathname('/discover/system/tau-ceti')).toBe(true);
    expect(isSpatialRoutePathname('/discover/system/tau%20ceti/')).toBe(true);
    expect(isSpatialRoutePathname('/discover/planet/earth')).toBe(true);
    expect(isSpatialRoutePathname('/discover/planet/earth/?focus=moon')).toBe(true);
  });

  it('returns false for non-spatial routes and malformed paths', () => {
    expect(isSpatialRoutePathname('')).toBe(false);
    expect(isSpatialRoutePathname('/guide')).toBe(false);
    expect(isSpatialRoutePathname('/guide/')).toBe(false);
    expect(isSpatialRoutePathname('/guide/star-types')).toBe(false);
    expect(isSpatialRoutePathname('/guide/metrics/luminosity?q=1')).toBe(false);
    expect(isSpatialRoutePathname('/search')).toBe(false);
    expect(isSpatialRoutePathname('/search/sol')).toBe(false);
    expect(isSpatialRoutePathname('/about')).toBe(false);
    expect(isSpatialRoutePathname('/neighbourhood-guide')).toBe(false);
    expect(isSpatialRoutePathname('/system')).toBe(false);
    expect(isSpatialRoutePathname('/system/')).toBe(false);
    expect(isSpatialRoutePathname('/planet')).toBe(false);
    expect(isSpatialRoutePathname('/planet/')).toBe(false);
    expect(isSpatialRoutePathname('/discover/system')).toBe(false);
    expect(isSpatialRoutePathname('/discover/system/')).toBe(false);
    expect(isSpatialRoutePathname('/discover/planet')).toBe(false);
    expect(isSpatialRoutePathname('/discover/planet/')).toBe(false);
    expect(isSpatialRoutePathname('/discover/foo')).toBe(false);
    expect(isSpatialRoutePathname('/discover/galaxy')).toBe(false);
    expect(isSpatialRoutePathname('/galaxy/extra')).toBe(false);
    expect(isSpatialRoutePathname('/discover-guide')).toBe(false);
  });
});

describe('parseSpatialRouteTarget', () => {
  it('parses /galaxy and /galaxy/ paths to galaxy scope without adding /discover/galaxy', () => {
    expect(parseSpatialRouteTarget('/galaxy')).toEqual({ scope: 'galaxy' });
    expect(parseSpatialRouteTarget('/galaxy/')).toEqual({ scope: 'galaxy' });
    expect(parseSpatialRouteTarget('/galaxy?pose=solar-quadrant')).toEqual({ scope: 'galaxy' });
    expect(parseSpatialRouteTarget('/galaxy/extra')).toBeNull();
    expect(parseSpatialRouteTarget('/discover/galaxy')).toBeNull();
  });

  it('parses root and neighbourhood paths to neighbourhood scope', () => {
    expect(parseSpatialRouteTarget('/')).toEqual({ scope: 'neighbourhood' });
    expect(parseSpatialRouteTarget('/neighbourhood')).toEqual({ scope: 'neighbourhood' });
    expect(parseSpatialRouteTarget('/neighbourhood/')).toEqual({ scope: 'neighbourhood' });
    expect(parseSpatialRouteTarget('/neighbourhood/sector-1')).toEqual({ scope: 'neighbourhood' });
  });

  it('parses system paths and decodes targetId slug', () => {
    expect(parseSpatialRouteTarget('/system/sys-alpha')).toEqual({
      scope: 'system',
      targetId: 'sys-alpha',
    });
    expect(parseSpatialRouteTarget('/system/sys%20alpha/')).toEqual({
      scope: 'system',
      targetId: 'sys alpha',
    });
    expect(parseSpatialRouteTarget('/system/')).toBeNull();
    expect(parseSpatialRouteTarget('/system')).toBeNull();
  });

  it('parses planet paths and decodes targetId slug', () => {
    expect(parseSpatialRouteTarget('/planet/world-one')).toEqual({
      scope: 'planet',
      targetId: 'world-one',
    });
    expect(parseSpatialRouteTarget('/planet/world%2Done')).toEqual({
      scope: 'planet',
      targetId: 'world-one',
    });
    expect(parseSpatialRouteTarget('/planet/')).toBeNull();
    expect(parseSpatialRouteTarget('/planet')).toBeNull();
  });

  it('parses discover paths into neighbourhood, system, and planet scopes', () => {
    expect(parseSpatialRouteTarget('/discover')).toEqual({ scope: 'neighbourhood' });
    expect(parseSpatialRouteTarget('/discover/')).toEqual({ scope: 'neighbourhood' });
    expect(parseSpatialRouteTarget('/discover?layer=x')).toEqual({ scope: 'neighbourhood' });

    expect(parseSpatialRouteTarget('/discover/system/tau-ceti')).toEqual({
      scope: 'system',
      targetId: 'tau-ceti',
    });
    expect(parseSpatialRouteTarget('/discover/system/tau%20ceti/')).toEqual({
      scope: 'system',
      targetId: 'tau ceti',
    });

    expect(parseSpatialRouteTarget('/discover/planet/earth')).toEqual({
      scope: 'planet',
      targetId: 'earth',
    });
    expect(parseSpatialRouteTarget('/discover/planet/world%2Done/?focus=moon')).toEqual({
      scope: 'planet',
      targetId: 'world-one',
    });

    expect(parseSpatialRouteTarget('/discover/system')).toBeNull();
    expect(parseSpatialRouteTarget('/discover/system/')).toBeNull();
    expect(parseSpatialRouteTarget('/discover/planet')).toBeNull();
    expect(parseSpatialRouteTarget('/discover/planet/')).toBeNull();
    expect(parseSpatialRouteTarget('/discover/foo')).toBeNull();
    expect(parseSpatialRouteTarget('/discover-guide')).toBeNull();
  });

  it('returns null for non-spatial routes, empty paths, and malformed encodings fall back safely', () => {
    expect(parseSpatialRouteTarget('')).toBeNull();
    expect(parseSpatialRouteTarget('/guide')).toBeNull();
    expect(parseSpatialRouteTarget('/guide/star-types')).toBeNull();
    expect(parseSpatialRouteTarget('/search')).toBeNull();
    expect(parseSpatialRouteTarget('/unknown/path')).toBeNull();
    expect(parseSpatialRouteTarget('/system/%E0%A4%A')).toEqual({
      scope: 'system',
      targetId: '%E0%A4%A',
    });
  });
});

describe('pending spatial navigation intent', () => {
  beforeEach(() => {
    setPendingSpatialNavigationHref(null);
  });

  it('tracks pending target from href, notifies subscribers, and clears on null or non-spatial href', () => {
    const listener = vi.fn();
    const unsubscribe = subscribePendingSpatialRoute(listener);

    expect(getPendingSpatialNavigationTarget()).toBeNull();

    setPendingSpatialNavigationHref('/system/alpha-centauri?focus=proxima');
    expect(getPendingSpatialNavigationTarget()).toEqual({
      scope: 'system',
      targetId: 'alpha-centauri',
      workspace: 'map',
    });
    expect(listener).toHaveBeenCalledTimes(1);

    setPendingSpatialNavigationHref('/planet/earth');
    expect(getPendingSpatialNavigationTarget()).toEqual({
      scope: 'planet',
      targetId: 'earth',
      workspace: 'map',
    });
    expect(listener).toHaveBeenCalledTimes(2);

    // Non-spatial route clears pending spatial target
    setPendingSpatialNavigationHref('/guide');
    expect(getPendingSpatialNavigationTarget()).toBeNull();
    expect(listener).toHaveBeenCalledTimes(3);

    setPendingSpatialNavigationHref('/neighbourhood');
    expect(getPendingSpatialNavigationTarget()).toEqual({
      scope: 'neighbourhood',
      workspace: 'map',
    });
    expect(listener).toHaveBeenCalledTimes(4);

    setPendingSpatialNavigationHref('/discover/system/tau-ceti?layer=project-hail-mary');
    expect(getPendingSpatialNavigationTarget()).toEqual({
      scope: 'system',
      targetId: 'tau-ceti',
      workspace: 'discover',
    });
    expect(listener).toHaveBeenCalledTimes(5);

    setPendingSpatialNavigationHref(null);
    expect(getPendingSpatialNavigationTarget()).toBeNull();
    expect(listener).toHaveBeenCalledTimes(6);

    unsubscribe();
    setPendingSpatialNavigationHref('/system/sol');
    expect(listener).toHaveBeenCalledTimes(6);
  });

  it('tracks workspace on pending navigation targets and notifies when workspace changes on identical scope', () => {
    const listener = vi.fn();
    const unsubscribe = subscribePendingSpatialRoute(listener);

    setPendingSpatialNavigationHref('/neighbourhood');
    expect(getPendingSpatialNavigationTarget()).toEqual({
      scope: 'neighbourhood',
      workspace: 'map',
    });
    expect(listener).toHaveBeenCalledTimes(1);

    // Same scope & targetId, different workspace -> must update & notify
    setPendingSpatialNavigationHref('/discover');
    expect(getPendingSpatialNavigationTarget()).toEqual({
      scope: 'neighbourhood',
      workspace: 'discover',
    });
    expect(listener).toHaveBeenCalledTimes(2);

    setPendingSpatialNavigationHref('/discover/system/tau-ceti');
    expect(getPendingSpatialNavigationTarget()).toEqual({
      scope: 'system',
      targetId: 'tau-ceti',
      workspace: 'discover',
    });
    expect(listener).toHaveBeenCalledTimes(3);

    unsubscribe();
  });
});

describe('parseSpatialWorkspace and parseSpatialNavigationTarget', () => {
  it('resolves workspace as discover for / and /discover routes, and map otherwise', () => {
    expect(parseSpatialWorkspace('/')).toBe('discover');
    expect(parseSpatialWorkspace('/discover')).toBe('discover');
    expect(parseSpatialWorkspace('/discover/system/tau-ceti')).toBe('discover');
    expect(parseSpatialWorkspace('/discover/planet/earth?focus=moon')).toBe('discover');
    expect(parseSpatialWorkspace('/galaxy')).toBe('map');
    expect(parseSpatialWorkspace('/neighbourhood')).toBe('map');
    expect(parseSpatialWorkspace('/system/sol')).toBe('map');
    expect(parseSpatialWorkspace('/planet/earth')).toBe('map');
    expect(parseSpatialWorkspace('/guide')).toBe('map');
  });

  it('parses navigation targets with owning workspace and returns null for non-spatial paths', () => {
    expect(parseSpatialNavigationTarget('/galaxy')).toEqual({
      scope: 'galaxy',
      workspace: 'map',
    });
    expect(parseSpatialNavigationTarget('/')).toEqual({
      scope: 'neighbourhood',
      workspace: 'discover',
    });
    expect(parseSpatialNavigationTarget('/system/sol')).toEqual({
      scope: 'system',
      targetId: 'sol',
      workspace: 'map',
    });
    expect(parseSpatialNavigationTarget('/planet/earth')).toEqual({
      scope: 'planet',
      targetId: 'earth',
      workspace: 'map',
    });
    expect(parseSpatialNavigationTarget('/discover')).toEqual({
      scope: 'neighbourhood',
      workspace: 'discover',
    });
    expect(parseSpatialNavigationTarget('/discover/system/tau-ceti')).toEqual({
      scope: 'system',
      targetId: 'tau-ceti',
      workspace: 'discover',
    });
    expect(parseSpatialNavigationTarget('/discover/planet/earth')).toEqual({
      scope: 'planet',
      targetId: 'earth',
      workspace: 'discover',
    });
    expect(parseSpatialNavigationTarget('/guide')).toBeNull();
    expect(parseSpatialNavigationTarget('/discover/foo')).toBeNull();
  });
});

describe('galaxy poseMode route helpers', () => {
  beforeEach(() => {
    setPendingSpatialNavigationHref(null);
  });

  it('parses galaxy poseMode from search strings and tracks pending galaxy poseMode separately', () => {
    expect(parseGalaxyPoseModeFromSearch('?pose=solar-quadrant')).toBe('solar-quadrant');
    expect(parseGalaxyPoseModeFromSearch('?pose=landing')).toBe('landing');
    expect(parseGalaxyPoseModeFromSearch('?pose=other')).toBeUndefined();
    expect(parseGalaxyPoseModeFromSearch('')).toBeUndefined();

    setPendingSpatialNavigationHref('/galaxy?pose=solar-quadrant');
    expect(getPendingSpatialNavigationTarget()).toEqual({
      scope: 'galaxy',
      workspace: 'map',
    });
    expect(getPendingSpatialNavigationPoseMode()).toBe('solar-quadrant');

    setPendingSpatialNavigationHref('/galaxy');
    expect(getPendingSpatialNavigationPoseMode()).toBeUndefined();

    setPendingSpatialNavigationHref('/neighbourhood');
    expect(getPendingSpatialNavigationPoseMode()).toBeUndefined();
  });
});
