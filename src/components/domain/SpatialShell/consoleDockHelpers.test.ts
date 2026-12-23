import { describe, expect, it } from 'vitest';
import {
  isSpatialMapPath,
  resolveConsoleDockConfig,
  sanitizeLastDiscoverHref,
  sanitizeLastMapHref,
} from './consoleDockHelpers';

describe('consoleDockHelpers - isSpatialMapPath', () => {
  it('returns true only for map scale routes', () => {
    expect(isSpatialMapPath('/galaxy')).toBe(true);
    expect(isSpatialMapPath('/galaxy/')).toBe(true);
    expect(isSpatialMapPath('/neighbourhood')).toBe(true);
    expect(isSpatialMapPath('/neighbourhood/')).toBe(true);
    expect(isSpatialMapPath('/system/sol')).toBe(true);
    expect(isSpatialMapPath('/system/sol/')).toBe(true);
    expect(isSpatialMapPath('/planet/earth')).toBe(true);
  });

  it('returns false for root, discover, guide, and search routes', () => {
    expect(isSpatialMapPath('/')).toBe(false);
    expect(isSpatialMapPath('/discover')).toBe(false);
    expect(isSpatialMapPath('/discover/galaxy')).toBe(false);
    expect(isSpatialMapPath('/discover/system/tau-ceti')).toBe(false);
    expect(isSpatialMapPath('/discover/planet/earth')).toBe(false);
    expect(isSpatialMapPath('/guide/star-types')).toBe(false);
    expect(isSpatialMapPath('/search')).toBe(false);
  });
});

describe('consoleDockHelpers - resolveConsoleDockConfig', () => {
  it('resolves spatial map paths preserving current sanitised mapHref and suppressing active navigation', () => {
    expect(
      resolveConsoleDockConfig({
        mode: 'spatial',
        lastMapHref: '/neighbourhood',
        pathname: '/neighbourhood',
      }),
    ).toEqual({
      activeItem: 'map',
      mapHref: '/neighbourhood',
      discoverHref: '/discover',
      guideHref: '/guide/star-types',
      suppressActiveNavigation: true,
    });

    expect(
      resolveConsoleDockConfig({
        mode: 'spatial',
        lastMapHref: '/neighbourhood',
        pathname: '/neighbourhood/',
        locationSearch: '?focus=sol&layer=foo',
      }),
    ).toEqual({
      activeItem: 'map',
      mapHref: '/neighbourhood?focus=sol',
      discoverHref: '/discover',
      guideHref: '/guide/star-types',
      suppressActiveNavigation: true,
    });

    expect(
      resolveConsoleDockConfig({
        mode: 'spatial',
        lastMapHref: '/neighbourhood',
        pathname: '/neighbourhood/',
      }),
    ).toEqual({
      activeItem: 'map',
      mapHref: '/neighbourhood',
      discoverHref: '/discover',
      guideHref: '/guide/star-types',
      suppressActiveNavigation: true,
    });

    expect(
      resolveConsoleDockConfig({
        mode: 'spatial',
        lastMapHref: '/neighbourhood',
        pathname: '/neighbourhood',
        locationSearch: '?focus=sol&layer=foo&select=layer:foo,sol',
      }),
    ).toEqual({
      activeItem: 'map',
      mapHref: '/neighbourhood?focus=sol&select=sol',
      discoverHref: '/discover',
      guideHref: '/guide/star-types',
      suppressActiveNavigation: true,
    });

    expect(
      resolveConsoleDockConfig({
        mode: 'spatial',
        lastMapHref: '/system/sol?focus=earth',
        lastDiscoverHref: '/discover/system/tau-ceti?focus=tau-ceti-e',
        pathname: '/system/sol',
      }),
    ).toEqual({
      activeItem: 'map',
      mapHref: '/system/sol?focus=earth',
      discoverHref: '/discover/system/tau-ceti?focus=tau-ceti-e',
      guideHref: '/guide/star-types',
      suppressActiveNavigation: true,
    });

    expect(
      resolveConsoleDockConfig({
        mode: 'spatial',
        lastMapHref: '/neighbourhood',
        pathname: '/system/sol',
      }),
    ).toEqual({
      activeItem: 'map',
      mapHref: '/system/sol',
      discoverHref: '/discover',
      guideHref: '/guide/star-types',
      suppressActiveNavigation: true,
    });

    expect(
      resolveConsoleDockConfig({
        mode: 'spatial',
        lastMapHref: '/planet/earth',
        lastDiscoverHref: '/discover/planet/mars',
        pathname: '/planet/earth',
        locationSearch: '?focus=moon&layer=apollo',
      }),
    ).toEqual({
      activeItem: 'map',
      mapHref: '/planet/earth?focus=moon',
      discoverHref: '/discover/planet/mars',
      guideHref: '/guide/star-types',
      suppressActiveNavigation: true,
    });
    expect(
      resolveConsoleDockConfig({
        mode: 'spatial',
        lastMapHref: '/neighbourhood',
        pathname: '/galaxy',
        locationSearch: '?pose=solar-quadrant',
      }),
    ).toEqual({
      activeItem: 'map',
      mapHref: '/galaxy?pose=solar-quadrant',
      discoverHref: '/discover',
      guideHref: '/guide/star-types',
      suppressActiveNavigation: true,
    });

    expect(
      resolveConsoleDockConfig({
        mode: 'spatial',
        lastMapHref: '/galaxy?pose=solar-quadrant',
        pathname: '/discover',
      }),
    ).toEqual({
      activeItem: 'discover',
      mapHref: '/galaxy?pose=solar-quadrant',
      discoverHref: '/discover',
      guideHref: '/guide/star-types',
      suppressActiveNavigation: true,
    });

    expect(
      resolveConsoleDockConfig({
        mode: 'document',
        companionMapHref: '/neighbourhood?focus=sol',
        lastMapHref: '/galaxy?pose=solar-quadrant',
        pathname: '/guide/star-types',
      }),
    ).toEqual({
      activeItem: 'guide',
      mapHref: '/galaxy?pose=solar-quadrant',
      discoverHref: '/discover',
      guideHref: '/guide/star-types',
      suppressActiveNavigation: true,
    });
  });

  it('does not leak prefix-colliding lastMapHref or lastDiscoverHref when locationSearch is undefined', () => {
    expect(
      resolveConsoleDockConfig({
        mode: 'spatial',
        lastMapHref: '/system/sol-2?focus=sol-2-b',
        pathname: '/system/sol',
      }),
    ).toEqual({
      activeItem: 'map',
      mapHref: '/system/sol',
      discoverHref: '/discover',
      guideHref: '/guide/star-types',
      suppressActiveNavigation: true,
    });

    expect(
      resolveConsoleDockConfig({
        mode: 'spatial',
        lastMapHref: '/neighbourhood',
        lastDiscoverHref: '/discover/system/sol?layer=project-hail-mary',
        pathname: '/discover',
      }),
    ).toEqual({
      activeItem: 'discover',
      mapHref: '/neighbourhood',
      discoverHref: '/discover',
      guideHref: '/guide/star-types',
      suppressActiveNavigation: true,
    });
  });

  it('resolves discover routes preserving current sanitised discoverHref and suppressing active navigation', () => {
    expect(
      resolveConsoleDockConfig({
        mode: 'spatial',
        lastMapHref: '/system/sol?focus=earth',
        lastDiscoverHref: '/discover/system/tau-ceti?focus=tau-ceti-e',
        pathname: '/discover',
        locationSearch: '',
      }),
    ).toEqual({
      activeItem: 'discover',
      mapHref: '/system/sol?focus=earth',
      discoverHref: '/discover',
      guideHref: '/guide/star-types',
      suppressActiveNavigation: true,
    });

    expect(
      resolveConsoleDockConfig({
        mode: 'spatial',
        lastMapHref: '/planet/earth',
        lastDiscoverHref: '/discover/system/tau-ceti?focus=tau-ceti-e',
        pathname: '/discover/system/tau-ceti',
        locationSearch: '?q=tau&focus=tau-ceti-e',
      }),
    ).toEqual({
      activeItem: 'discover',
      mapHref: '/planet/earth',
      discoverHref: '/discover/system/tau-ceti?focus=tau-ceti-e',
      guideHref: '/guide/star-types',
      suppressActiveNavigation: true,
    });

    expect(
      resolveConsoleDockConfig({
        mode: 'spatial',
        lastMapHref: '/neighbourhood',
        lastDiscoverHref: '/discover/planet/earth',
        pathname: '/discover/planet/earth',
      }),
    ).toEqual({
      activeItem: 'discover',
      mapHref: '/neighbourhood',
      discoverHref: '/discover/planet/earth',
      guideHref: '/guide/star-types',
      suppressActiveNavigation: true,
    });

    expect(
      resolveConsoleDockConfig({
        mode: 'spatial',
        lastMapHref: '/neighbourhood',
        lastDiscoverHref: '/discover',
        pathname: '/discover/',
        locationSearch: '?layer=project-hail-mary',
      }),
    ).toEqual({
      activeItem: 'discover',
      mapHref: '/neighbourhood',
      discoverHref: '/discover?layer=project-hail-mary',
      guideHref: '/guide/star-types',
      suppressActiveNavigation: true,
    });

    expect(
      resolveConsoleDockConfig({
        mode: 'spatial',
        lastMapHref: '/neighbourhood',
        lastDiscoverHref: '/discover',
        pathname: '/discover/',
      }),
    ).toEqual({
      activeItem: 'discover',
      mapHref: '/neighbourhood',
      discoverHref: '/discover',
      guideHref: '/guide/star-types',
      suppressActiveNavigation: true,
    });
  });

  it('resolves guide paths preserving guideHref with normalised locationSearch and suppressing active navigation', () => {
    expect(
      resolveConsoleDockConfig({
        mode: 'document',
        companionMapHref: '/neighbourhood?focus=sol',
        lastMapHref: '/neighbourhood',
        pathname: '/guide/star-types',
      }),
    ).toEqual({
      activeItem: 'guide',
      mapHref: '/neighbourhood?focus=sol',
      discoverHref: '/discover',
      guideHref: '/guide/star-types',
      suppressActiveNavigation: true,
    });

    expect(
      resolveConsoleDockConfig({
        mode: 'document',
        companionMapHref: '/neighbourhood?focus=sol',
        lastMapHref: '/system/alpha?focus=alpha-b',
        lastDiscoverHref: '/discover/planet/earth',
        pathname: '/guide/star-types',
        locationSearch: '?focus=sol',
      }),
    ).toEqual({
      activeItem: 'guide',
      mapHref: '/system/alpha?focus=alpha-b',
      discoverHref: '/discover/planet/earth',
      guideHref: '/guide/star-types?focus=sol',
      suppressActiveNavigation: true,
    });

    expect(
      resolveConsoleDockConfig({
        mode: 'document',
        companionMapHref: '/neighbourhood?focus=sol',
        lastMapHref: '/neighbourhood',
        pathname: '/guide/star-types/',
      }),
    ).toEqual({
      activeItem: 'guide',
      mapHref: '/neighbourhood?focus=sol',
      discoverHref: '/discover',
      guideHref: '/guide/star-types',
      suppressActiveNavigation: true,
    });
  });

  it('resolves /search document mode with activeWorkspace map without suppressing active navigation', () => {
    expect(
      resolveConsoleDockConfig({
        mode: 'document',
        activeWorkspace: 'map',
        lastMapHref: '/system/sol?focus=mars',
        lastDiscoverHref: '/discover/system/vega',
        pathname: '/search',
      }),
    ).toEqual({
      activeItem: 'map',
      mapHref: '/system/sol?focus=mars',
      discoverHref: '/discover/system/vega',
      guideHref: '/guide/star-types',
      suppressActiveNavigation: false,
    });

    expect(
      resolveConsoleDockConfig({
        mode: 'document',
        activeWorkspace: 'map',
        lastMapHref: '/neighbourhood',
        pathname: '/search',
      }),
    ).toEqual({
      activeItem: 'map',
      mapHref: '/neighbourhood',
      discoverHref: '/discover',
      guideHref: '/guide/star-types',
      suppressActiveNavigation: false,
    });
  });

  it('classifies bare root / in spatial mode as discover workspace without suppressing active navigation', () => {
    expect(
      resolveConsoleDockConfig({
        mode: 'spatial',
        activeWorkspace: undefined,
        lastMapHref: '/neighbourhood',
        pathname: '/',
      }),
    ).toEqual({
      activeItem: 'discover',
      mapHref: '/neighbourhood',
      discoverHref: '/discover',
      guideHref: '/guide/star-types',
      suppressActiveNavigation: false,
    });
  });

  it('respects explicit activeWorkspace on bare root / in spatial mode', () => {
    expect(
      resolveConsoleDockConfig({
        mode: 'spatial',
        activeWorkspace: 'map',
        lastMapHref: '/neighbourhood',
        pathname: '/',
      }),
    ).toEqual({
      activeItem: 'map',
      mapHref: '/neighbourhood',
      discoverHref: '/discover',
      guideHref: '/guide/star-types',
      suppressActiveNavigation: false,
    });
  });
});

describe('consoleDockHelpers - sanitizeLastMapHref & sanitizeLastDiscoverHref', () => {
  it('sanitizeLastMapHref strips layer param and layer:* select tokens', () => {
    expect(
      sanitizeLastMapHref('/neighbourhood', '?focus=sol&layer=foo&select=layer:foo,sol'),
    ).toBe('/neighbourhood?focus=sol&select=sol');

    expect(sanitizeLastMapHref('/neighbourhood', '')).toBe('/neighbourhood');

    expect(
      sanitizeLastMapHref('/system/sol', '?focus=earth&layer=project-hail-mary&select=layer:project-hail-mary,tag:habitable,earth'),
    ).toBe('/system/sol?focus=earth&select=tag:habitable,earth');

    expect(
      sanitizeLastMapHref('/neighbourhood', '?layer=recent-discoveries&select=layer:recent-discoveries'),
    ).toBe('/neighbourhood');

    expect(sanitizeLastMapHref('/planet/mars', '')).toBe('/planet/mars');

    expect(sanitizeLastMapHref('/neighbourhood/', '?focus=sol')).toBe('/neighbourhood?focus=sol');
    expect(sanitizeLastMapHref('/system/sol/', '?focus=earth')).toBe('/system/sol?focus=earth');
  });

  it('sanitizeLastDiscoverHref strips q, searchCategory, and search select tokens while preserving layer and literal separators', () => {
    expect(
      sanitizeLastDiscoverHref(
        '/discover/system/tau-ceti',
        '?q=tau&searchCategory=stars&select=search,layer:project-hail-mary,tau-ceti-e&layer=project-hail-mary&focus=tau-ceti-e',
      ),
    ).toBe('/discover/system/tau-ceti?select=layer:project-hail-mary,tau-ceti-e&layer=project-hail-mary&focus=tau-ceti-e');

    expect(
      sanitizeLastDiscoverHref('/discover', '?q=sol&searchCategory=all&select=search'),
    ).toBe('/discover');

    expect(sanitizeLastDiscoverHref('/discover', '')).toBe('/discover');

    expect(
      sanitizeLastDiscoverHref('/discover/', '?layer=project-hail-mary'),
    ).toBe('/discover?layer=project-hail-mary');
  });
});
