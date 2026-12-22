import { describe, expect, it } from 'vitest';
import {
  HAZARDS_GUIDE_PATH,
  METRICS_GUIDE_PATH,
  PLANET_TYPES_GUIDE_PATH,
  STAR_TYPES_GUIDE_PATH,
  buildHazardGuideHref,
  buildMetricGuideHref,
  buildPlanetTypeGuideHref,
  buildStarTypeGuideHref,
  filterSelectParamValue,
  formatCenterCoordString,
  hasExplicitFocusParam,
  parseCenterCoordinatesString,
  parseLayerQueryParam,
  preserveStarmapSearchDelimiters,
  resolveAppHref,
  resolveDataUrl,
  serializeStarmapSearchParams,
} from './url';

describe('url utils', () => {
  describe('resolveDataUrl', () => {
    it('prepends base URL to data assets', () => {
      expect(resolveDataUrl('data/search/core.json')).toBe('/data/search/core.json');
      expect(resolveDataUrl('/data/search/core.json')).toBe('/data/search/core.json');
    });
  });

  describe('resolveAppHref', () => {
    it('returns undefined for undefined or null input', () => {
      expect(resolveAppHref(undefined)).toBeUndefined();
      expect(resolveAppHref(null)).toBeUndefined();
    });

    it('returns empty string unchanged', () => {
      expect(resolveAppHref('')).toBe('');
    });

    it('leaves external or hash URLs unchanged', () => {
      expect(resolveAppHref('#anchor')).toBe('#anchor');
      expect(resolveAppHref('#section')).toBe('#section');
      expect(resolveAppHref('https://example.com')).toBe('https://example.com');
      expect(resolveAppHref('http://example.com')).toBe('http://example.com');
      expect(resolveAppHref('mailto:astronomy@starmap.local')).toBe('mailto:astronomy@starmap.local');
      expect(resolveAppHref('tel:+1234567890')).toBe('tel:+1234567890');
    });

    it('ensures leading slash on internal paths', () => {
      expect(resolveAppHref('neighbourhood?focus=sol')).toBe('/neighbourhood?focus=sol');
      expect(resolveAppHref('/neighbourhood')).toBe('/neighbourhood');
      expect(resolveAppHref('/system/sol?focus=earth')).toBe('/system/sol?focus=earth');
      expect(resolveAppHref('system/sol?focus=earth')).toBe('/system/sol?focus=earth');
    });

    it('handles subpath base prefix in production', () => {
      const originalBase = import.meta.env.BASE_URL;
      try {
        import.meta.env.BASE_URL = '/starmap/';
        expect(resolveAppHref('/neighbourhood')).toBe('/starmap/neighbourhood');
        expect(resolveAppHref('neighbourhood')).toBe('/starmap/neighbourhood');
        expect(resolveAppHref('/starmap/neighbourhood')).toBe('/starmap/neighbourhood');
        expect(resolveAppHref('/starmap?focus=sol')).toBe('/starmap?focus=sol');
        expect(resolveAppHref('/starmap')).toBe('/starmap');
      } finally {
        import.meta.env.BASE_URL = originalBase;
      }
    });
  });

  describe('guide href builders', () => {
    it('builds star type guide href', () => {
      expect(buildStarTypeGuideHref('G2V')).toBe(`${STAR_TYPES_GUIDE_PATH}/G2V`);
      expect(buildStarTypeGuideHref('')).toBe(STAR_TYPES_GUIDE_PATH);
      expect(buildStarTypeGuideHref('Unknown')).toBe(STAR_TYPES_GUIDE_PATH);
    });

    it('builds planet type guide href', () => {
      expect(buildPlanetTypeGuideHref('terrestrial')).toBe(`${PLANET_TYPES_GUIDE_PATH}/terrestrial`);
      expect(buildPlanetTypeGuideHref('')).toBe(PLANET_TYPES_GUIDE_PATH);
      expect(buildPlanetTypeGuideHref('Unknown')).toBe(PLANET_TYPES_GUIDE_PATH);
    });

    it('builds metric guide href', () => {
      expect(buildMetricGuideHref('mass')).toBe(`${METRICS_GUIDE_PATH}/mass`);
      expect(buildMetricGuideHref('mass', 'sol')).toBe(`${METRICS_GUIDE_PATH}/mass?focus=sol`);
      expect(buildMetricGuideHref('')).toBe(METRICS_GUIDE_PATH);
    });

    it('builds hazard guide href', () => {
      expect(buildHazardGuideHref('radiation')).toBe(`${HAZARDS_GUIDE_PATH}/radiation`);
      expect(buildHazardGuideHref('')).toBe(HAZARDS_GUIDE_PATH);
      expect(buildHazardGuideHref('unknown')).toBe(HAZARDS_GUIDE_PATH);
    });
  });

  describe('parseLayerQueryParam', () => {
    it('returns null for empty or invalid params', () => {
      expect(parseLayerQueryParam(null)).toBeNull();
      expect(parseLayerQueryParam('')).toBeNull();
      expect(parseLayerQueryParam('   ')).toBeNull();
    });

    it('parses bare layer slugs', () => {
      expect(parseLayerQueryParam('recent-discoveries')).toEqual({
        layerSlug: 'recent-discoveries',
      });
    });

    it('strips overlay: and layer: prefixes', () => {
      expect(parseLayerQueryParam('overlay:recent-discoveries')).toEqual({
        layerSlug: 'recent-discoveries',
      });
      expect(parseLayerQueryParam('layer:project-hail-mary')).toEqual({
        layerSlug: 'project-hail-mary',
      });
    });

    it('parses layer and item slug pairs', () => {
      expect(parseLayerQueryParam('recent-discoveries:lhs-1140-b')).toEqual({
        layerSlug: 'recent-discoveries',
        itemSlug: 'lhs-1140-b',
      });
      expect(parseLayerQueryParam('layer:project-hail-mary:tau-ceti')).toEqual({
        layerSlug: 'project-hail-mary',
        itemSlug: 'tau-ceti',
      });
    });
  });

  describe('URL focus and slug extraction', () => {
    it('hasExplicitFocusParam checks if focus param exists and is non-empty', () => {
      expect(hasExplicitFocusParam('?focus=sol')).toBe(true);
      expect(hasExplicitFocusParam('?focus=')).toBe(false);
      expect(hasExplicitFocusParam('')).toBe(false);
    });

    it('parseCenterCoordinatesString parses finite 3D tuples and rejects slugs or malformed values', () => {
      expect(parseCenterCoordinatesString('10,20,-30')).toEqual([10, 20, -30]);
      expect(parseCenterCoordinatesString(' 1.5 , -2.25 , 0 ')).toEqual([1.5, -2.25, 0]);
      expect(parseCenterCoordinatesString('sol')).toBeUndefined();
      expect(parseCenterCoordinatesString(null)).toBeUndefined();
      expect(parseCenterCoordinatesString('')).toBeUndefined();
      expect(parseCenterCoordinatesString('1,2')).toBeUndefined();
      expect(parseCenterCoordinatesString('1,2,3,4')).toBeUndefined();
      expect(parseCenterCoordinatesString('1,,3')).toBeUndefined();
      expect(parseCenterCoordinatesString('1,NaN,3')).toBeUndefined();
      expect(parseCenterCoordinatesString('1,Infinity,3')).toBeUndefined();
      expect(parseCenterCoordinatesString('1,abc,3')).toBeUndefined();
    });

    it('formatCenterCoordString formats 3D coordinates to one decimal place', () => {
      expect(formatCenterCoordString(1.24, -3.56, 0.04)).toBe('1.2,-3.6,0.0');
      expect(formatCenterCoordString(0, 0, 0)).toBe('0.0,0.0,0.0');
      expect(formatCenterCoordString(-12.35, 8.178, -0.04)).toBe('-12.3,8.2,-0.0');
    });
  });

  describe('search parameter serialisation and select filtering', () => {
    it('preserveStarmapSearchDelimiters restores literal colons and commas', () => {
      expect(
        preserveStarmapSearchDelimiters('select=layer%3Aproject-hail-mary%2Csol&layer=project-hail-mary%3Atau-ceti'),
      ).toBe('select=layer:project-hail-mary,sol&layer=project-hail-mary:tau-ceti');
      expect(preserveStarmapSearchDelimiters('focus=sol%3a1%2c2')).toBe('focus=sol:1,2');
      expect(preserveStarmapSearchDelimiters('')).toBe('');
    });

    it('serializeStarmapSearchParams serialises URLSearchParams with literal colons and commas', () => {
      const params = new URLSearchParams();
      params.set('select', 'layer:project-hail-mary,sol');
      params.set('layer', 'project-hail-mary:tau-ceti');
      expect(serializeStarmapSearchParams(params)).toBe(
        'select=layer:project-hail-mary,sol&layer=project-hail-mary:tau-ceti',
      );
      expect(serializeStarmapSearchParams(new URLSearchParams())).toBe('');
    });

    it('filterSelectParamValue trims tokens, drops empty tokens, applies predicate, and returns null if empty', () => {
      expect(
        filterSelectParamValue('layer:foo, sol , , tag:habitable', (token) => !token.startsWith('layer:')),
      ).toBe('sol,tag:habitable');
      expect(
        filterSelectParamValue('layer:foo, layer:bar', (token) => !token.startsWith('layer:')),
      ).toBeNull();
      expect(filterSelectParamValue('   ', () => true)).toBeNull();
      expect(
        filterSelectParamValue('search, layer:foo, sol', (token) => token.toLowerCase() !== 'search'),
      ).toBe('layer:foo,sol');
    });
  });
});
