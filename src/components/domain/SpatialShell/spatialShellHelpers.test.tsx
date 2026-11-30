import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import {
  isSpatialMapPath,
  resolveConsoleDockConfig,
  resolvePrimaryPanels,
  sanitizeLastDiscoverHref,
  sanitizeLastMapHref,
} from './spatialShellHelpers';

describe('spatialShellHelpers - resolvePrimaryPanels', () => {
  it('returns detailsPanel when only detailsPanel is provided and open', () => {
    const result = resolvePrimaryPanels({
      detailsPanel: <div data-testid="details">Details</div>,
      isDetailsOpen: true,
    });

    render(<div>{result}</div>);
    expect(screen.getByTestId('details')).toBeInTheDocument();
    expect(screen.queryByTestId('directions')).toBeNull();
  });

  it('returns directionsPanel when only directionsPanel is provided and open', () => {
    const result = resolvePrimaryPanels({
      directionsPanel: <div data-testid="directions">Directions</div>,
      isDirectionsOpen: true,
    });

    render(<div>{result}</div>);
    expect(screen.getByTestId('directions')).toBeInTheDocument();
    expect(screen.queryByTestId('details')).toBeNull();
  });

  it('renders both panels in priority order when dualPanelPolicy is simultaneous', () => {
    const details = <div data-testid="details">Details</div>;
    const directions = <div data-testid="directions">Directions</div>;

    const directionsFirst = resolvePrimaryPanels({
      detailsPanel: details,
      directionsPanel: directions,
      isDetailsOpen: true,
      isDirectionsOpen: true,
      primaryPanelPriority: 'directions',
      dualPanelPolicy: 'simultaneous',
    });

    const { unmount, container: containerDir } = render(<div>{directionsFirst}</div>);
    expect(screen.getByTestId('directions')).toBeInTheDocument();
    expect(screen.getByTestId('details')).toBeInTheDocument();
    const childrenDir = containerDir.firstElementChild?.children;
    expect(childrenDir?.[0]?.getAttribute('data-testid')).toBe('directions');
    expect(childrenDir?.[1]?.getAttribute('data-testid')).toBe('details');
    unmount();

    const detailsFirst = resolvePrimaryPanels({
      detailsPanel: details,
      directionsPanel: directions,
      isDetailsOpen: true,
      isDirectionsOpen: true,
      primaryPanelPriority: 'details',
      dualPanelPolicy: 'simultaneous',
    });

    const { container: containerDet } = render(<div>{detailsFirst}</div>);
    expect(screen.getByTestId('details')).toBeInTheDocument();
    expect(screen.getByTestId('directions')).toBeInTheDocument();
    const childrenDet = containerDet.firstElementChild?.children;
    expect(childrenDet?.[0]?.getAttribute('data-testid')).toBe('details');
    expect(childrenDet?.[1]?.getAttribute('data-testid')).toBe('directions');
  });

  it('behaves responsively under dualPanelPolicy auto based on isWideViewport', () => {
    const details = <div data-testid="details">Details</div>;
    const directions = <div data-testid="directions">Directions</div>;

    // Narrow (< 1920px) -> single panel matching priority
    const narrow = resolvePrimaryPanels({
      detailsPanel: details,
      directionsPanel: directions,
      primaryPanelPriority: 'directions',
      dualPanelPolicy: 'auto',
      isWideViewport: false,
    });

    const { unmount } = render(<div>{narrow}</div>);
    expect(screen.getByTestId('directions')).toBeInTheDocument();
    expect(screen.queryByTestId('details')).toBeNull();
    unmount();

    // Ultrawide (>= 1920px) -> simultaneous dual panels
    const wide = resolvePrimaryPanels({
      detailsPanel: details,
      directionsPanel: directions,
      primaryPanelPriority: 'directions',
      dualPanelPolicy: 'auto',
      isWideViewport: true,
    });

    render(<div>{wide}</div>);
    expect(screen.getByTestId('directions')).toBeInTheDocument();
    expect(screen.getByTestId('details')).toBeInTheDocument();
  });

  it('handles closed panel states cleanly', () => {
    const result = resolvePrimaryPanels({
      detailsPanel: <div data-testid="details">Details</div>,
      directionsPanel: <div data-testid="directions">Directions</div>,
      isDetailsOpen: false,
      isDirectionsOpen: false,
    });

    expect(result).toBeNull();
  });
});

describe('spatialShellHelpers - isSpatialMapPath', () => {
  it('returns true only for root and map scale routes', () => {
    expect(isSpatialMapPath('/')).toBe(true);
    expect(isSpatialMapPath('/galaxy')).toBe(true);
    expect(isSpatialMapPath('/system/sol')).toBe(true);
    expect(isSpatialMapPath('/planet/earth')).toBe(true);
  });

  it('returns false for discover, guide, and search routes', () => {
    expect(isSpatialMapPath('/discover')).toBe(false);
    expect(isSpatialMapPath('/discover/system/tau-ceti')).toBe(false);
    expect(isSpatialMapPath('/discover/planet/earth')).toBe(false);
    expect(isSpatialMapPath('/guide/star-types')).toBe(false);
    expect(isSpatialMapPath('/search')).toBe(false);
  });
});

describe('spatialShellHelpers - resolveConsoleDockConfig', () => {
  it('resolves map paths with default and custom lastDiscoverHref', () => {
    expect(
      resolveConsoleDockConfig({
        mode: 'spatial',
        lastMapHref: '/galaxy',
        pathname: '/galaxy',
      }),
    ).toEqual({
      activeItem: 'map',
      mapHref: '/galaxy',
      discoverHref: '/discover',
      guideHref: '/guide/star-types',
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
      mapHref: '/galaxy',
      discoverHref: '/discover/system/tau-ceti?focus=tau-ceti-e',
      guideHref: '/guide/star-types',
    });

    expect(
      resolveConsoleDockConfig({
        mode: 'spatial',
        lastMapHref: '/planet/earth',
        lastDiscoverHref: '/discover/planet/mars',
        pathname: '/planet/earth',
      }),
    ).toEqual({
      activeItem: 'map',
      mapHref: '/galaxy',
      discoverHref: '/discover/planet/mars',
      guideHref: '/guide/star-types',
    });
  });

  it('resolves discover routes with activeItem discover, root discoverHref, and preserved mapHref', () => {
    expect(
      resolveConsoleDockConfig({
        mode: 'spatial',
        lastMapHref: '/system/sol?focus=earth',
        lastDiscoverHref: '/discover/system/tau-ceti?focus=tau-ceti-e',
        pathname: '/discover',
      }),
    ).toEqual({
      activeItem: 'discover',
      mapHref: '/system/sol?focus=earth',
      discoverHref: '/discover',
      guideHref: '/guide/star-types',
    });

    expect(
      resolveConsoleDockConfig({
        mode: 'spatial',
        lastMapHref: '/planet/earth',
        lastDiscoverHref: '/discover/system/tau-ceti?focus=tau-ceti-e',
        pathname: '/discover/system/tau-ceti?focus=tau-ceti-e',
      }),
    ).toEqual({
      activeItem: 'discover',
      mapHref: '/planet/earth',
      discoverHref: '/discover',
      guideHref: '/guide/star-types',
    });

    expect(
      resolveConsoleDockConfig({
        mode: 'spatial',
        lastMapHref: '/galaxy',
        lastDiscoverHref: '/discover/planet/earth',
        pathname: '/discover/planet/earth',
      }),
    ).toEqual({
      activeItem: 'discover',
      mapHref: '/galaxy',
      discoverHref: '/discover',
      guideHref: '/guide/star-types',
    });
  });

  it('resolves guide paths preferring non-default lastMapHref over companionMapHref', () => {
    expect(
      resolveConsoleDockConfig({
        mode: 'document',
        companionMapHref: '/galaxy?focus=sol',
        lastMapHref: '/galaxy',
        pathname: '/guide/star-types',
      }),
    ).toEqual({
      activeItem: 'guide',
      mapHref: '/galaxy?focus=sol',
      discoverHref: '/discover',
      guideHref: '/guide/star-types',
    });

    expect(
      resolveConsoleDockConfig({
        mode: 'document',
        companionMapHref: '/galaxy?focus=sol',
        lastMapHref: '/system/alpha?focus=alpha-b',
        lastDiscoverHref: '/discover/planet/earth',
        pathname: '/guide/star-types',
      }),
    ).toEqual({
      activeItem: 'guide',
      mapHref: '/system/alpha?focus=alpha-b',
      discoverHref: '/discover/planet/earth',
      guideHref: '/guide/star-types',
    });
  });

  it('resolves /search document mode with activeWorkspace map', () => {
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
    });

    expect(
      resolveConsoleDockConfig({
        mode: 'document',
        activeWorkspace: 'map',
        lastMapHref: '/galaxy',
        pathname: '/search',
      }),
    ).toEqual({
      activeItem: 'map',
      mapHref: '/galaxy',
      discoverHref: '/discover',
      guideHref: '/guide/star-types',
    });
  });
});

describe('spatialShellHelpers - sanitizeLastMapHref & sanitizeLastDiscoverHref', () => {
  it('sanitizeLastMapHref strips layer param and layer:* select tokens while preserving non-layer params and literal separators', () => {
    expect(
      sanitizeLastMapHref('/system/sol', '?focus=earth&layer=project-hail-mary&select=layer:project-hail-mary,tag:habitable,earth'),
    ).toBe('/system/sol?focus=earth&select=tag:habitable,earth');

    expect(
      sanitizeLastMapHref('/galaxy', '?layer=recent-discoveries&select=layer:recent-discoveries'),
    ).toBe('/galaxy');

    expect(sanitizeLastMapHref('/planet/mars', '')).toBe('/planet/mars');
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
  });
});
