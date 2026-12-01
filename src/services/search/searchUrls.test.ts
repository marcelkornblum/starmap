import { describe, expect, it } from 'vitest';
import {
  buildLayerDiscoverHref,
  buildSearchViewHref,
  buildTagNeighbourhoodHref,
  buildUpdatedSearchUrl,
  parseSearchUrlParams,
} from './searchUrls';

describe('searchUrls', () => {
  it('builds canonical neighbourhood and discover view URLs with select shortcuts', () => {
    expect(buildTagNeighbourhoodHref('HabitableCandidate')).toBe('/neighbourhood?select=tag:habitable-candidate');
    expect(buildTagNeighbourhoodHref('')).toBe('/neighbourhood');

    expect(buildLayerDiscoverHref('canon-project-hail-mary')).toBe(
      '/discover?select=layer:project-hail-mary&layer=project-hail-mary',
    );
    expect(buildLayerDiscoverHref('overlay-recent-discoveries')).toBe(
      '/discover?select=layer:recent-discoveries&layer=recent-discoveries',
    );
    expect(buildLayerDiscoverHref('layer:project-hail-mary')).toBe(
      '/discover?select=layer:project-hail-mary&layer=project-hail-mary',
    );
    expect(buildLayerDiscoverHref('   ')).toBe('/discover');
    expect(buildLayerDiscoverHref('---')).toBe('/discover');
    expect(buildLayerDiscoverHref('')).toBe('/discover');
  });

  it('builds and parses search view href and parameters', () => {
    expect(buildSearchViewHref('   ', 'all')).toBe('/search');
    expect(buildSearchViewHref('Tau Ceti', 'stars')).toBe('/search?q=Tau+Ceti&searchCategory=stars');

    expect(parseSearchUrlParams('?q=Voyager&searchCategory=minor-bodies')).toEqual({
      query: 'Voyager',
      filter: 'minor-bodies',
    });
    expect(parseSearchUrlParams('?searchCategory=unknown', 'Sol', 'stars')).toEqual({
      query: 'Sol',
      filter: 'stars',
    });
    expect(parseSearchUrlParams('')).toEqual({
      query: '',
      filter: 'all',
    });
  });

  it('builds updated search URLs maintaining current query state', () => {
    expect(
      buildUpdatedSearchUrl('/search', '?foo=bar', '#top', 'Tau Ceti', 'planets'),
    ).toBe('/search?foo=bar&q=Tau+Ceti&searchCategory=planets#top');

    expect(
      buildUpdatedSearchUrl('/search', '?q=Old&searchCategory=stars', '', '   ', 'all'),
    ).toBe('/search');
  });
});
