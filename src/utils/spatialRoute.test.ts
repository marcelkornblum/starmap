import { describe, it, expect, beforeEach, vi } from 'vitest';
import {
  getPendingSpatialRouteTarget,
  isDiscoverPathname,
  isSpatialRoutePathname,
  normalizeRoutePathname,
  parseSpatialRouteTarget,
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
  it('returns true for root and neighbourhood routes, ignoring trailing slashes and query strings', () => {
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
    expect(isSpatialRoutePathname('/discover-guide')).toBe(false);
  });
});

describe('parseSpatialRouteTarget', () => {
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

    expect(getPendingSpatialRouteTarget()).toBeNull();

    setPendingSpatialNavigationHref('/system/alpha-centauri?focus=proxima');
    expect(getPendingSpatialRouteTarget()).toEqual({
      scope: 'system',
      targetId: 'alpha-centauri',
    });
    expect(listener).toHaveBeenCalledTimes(1);

    setPendingSpatialNavigationHref('/planet/earth');
    expect(getPendingSpatialRouteTarget()).toEqual({
      scope: 'planet',
      targetId: 'earth',
    });
    expect(listener).toHaveBeenCalledTimes(2);

    // Non-spatial route clears pending spatial target
    setPendingSpatialNavigationHref('/guide');
    expect(getPendingSpatialRouteTarget()).toBeNull();
    expect(listener).toHaveBeenCalledTimes(3);

    setPendingSpatialNavigationHref('/neighbourhood');
    expect(getPendingSpatialRouteTarget()).toEqual({ scope: 'neighbourhood' });
    expect(listener).toHaveBeenCalledTimes(4);

    setPendingSpatialNavigationHref('/discover/system/tau-ceti?layer=project-hail-mary');
    expect(getPendingSpatialRouteTarget()).toEqual({
      scope: 'system',
      targetId: 'tau-ceti',
    });
    expect(listener).toHaveBeenCalledTimes(5);

    setPendingSpatialNavigationHref(null);
    expect(getPendingSpatialRouteTarget()).toBeNull();
    expect(listener).toHaveBeenCalledTimes(6);

    unsubscribe();
    setPendingSpatialNavigationHref('/system/sol');
    expect(listener).toHaveBeenCalledTimes(6);
  });
});
