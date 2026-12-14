import { describe, expect, it } from 'vitest';
import {
  buildLayerCloseHref,
  resolveLayerItemMapHref,
  resolveLayerItemTargetHref,
  resolveLayerKindLabel,
} from './layerCardNavigation';
import { SAMPLE_CORPUS } from '../../tests/fixtures/searchFixtures';
import type { CompactSearchEntry } from '../utils/compactDataTypes';
import type { DatasetLayerEntry, DatasetLayerManifest } from '../types/datasetLayers';

describe('layerCardNavigation', () => {
  const mockLayer: DatasetLayerManifest = {
    layerId: 'overlay-recent-discoveries',
    title: 'Recent Exoplanet Discoveries',
    kind: 'scientific-overlay',
    description: 'Recent discoveries',
    version: 1,
    entries: {},
  };

  describe('resolveLayerItemTargetHref', () => {
    it('resolves system/structure targets to Discover root with layer and item query params when not on that system view', () => {
      const entry: DatasetLayerEntry = {
        targetId: 'gaia-2452378776434477184',
        targetType: 'system',
        systemId: 'gaia-2452378776434477184',
        inUniverseName: 'Tau Ceti',
        text: 'Host star system',
      };
      const res = resolveLayerItemTargetHref(mockLayer, entry, SAMPLE_CORPUS);
      expect(res.targetView).toBe('neighbourhood');
      expect(res.href).toBe(
        '/discover?center=tau-ceti&focus=gaia-2452378776434477184&select=layer:recent-discoveries&layer=recent-discoveries:gaia-2452378776434477184',
      );
    });

    it('resolves system targets in-place to /discover/system/<sysSlug> when currentPathname starts with /system/ or /discover/system/', () => {
      const entry: DatasetLayerEntry = {
        targetId: 'gaia-2452378776434477184',
        targetType: 'system',
        systemId: 'gaia-2452378776434477184',
        inUniverseName: 'Tau Ceti',
        text: 'Host star system',
      };
      const resSystem = resolveLayerItemTargetHref(
        mockLayer,
        entry,
        SAMPLE_CORPUS,
        '/system/tau-ceti',
      );
      expect(resSystem.targetView).toBe('system');
      expect(resSystem.href).toBe(
        '/discover/system/tau-ceti?center=gaia-2452378776434477184&focus=gaia-2452378776434477184&select=layer:recent-discoveries&layer=recent-discoveries:gaia-2452378776434477184',
      );

      const resDiscoverSystem = resolveLayerItemTargetHref(
        mockLayer,
        entry,
        SAMPLE_CORPUS,
        '/discover/system/tau-ceti',
      );
      expect(resDiscoverSystem.targetView).toBe('system');
      expect(resDiscoverSystem.href).toBe(
        '/discover/system/tau-ceti?center=gaia-2452378776434477184&focus=gaia-2452378776434477184&select=layer:recent-discoveries&layer=recent-discoveries:gaia-2452378776434477184',
      );
    });

    it('routes moon targets to /discover/planet/<parentPlanetSlug> regardless of current view scale', () => {
      const entry: DatasetLayerEntry = {
        targetId: 'europa',
        targetType: 'moon',
        systemId: 'sol',
        parentBodyId: 'jupiter',
        inUniverseName: 'Europa',
        text: 'Subsurface ocean world',
      };
      const resNeighbourhood = resolveLayerItemTargetHref(mockLayer, entry, SAMPLE_CORPUS, '/discover');
      expect(resNeighbourhood.targetView).toBe('planet');
      expect(resNeighbourhood.href).toBe(
        '/discover/planet/jupiter?center=europa&focus=europa&select=layer:recent-discoveries&layer=recent-discoveries:europa',
      );

      const resPlanet = resolveLayerItemTargetHref(
        mockLayer,
        entry,
        SAMPLE_CORPUS,
        '/discover/planet/jupiter',
      );
      expect(resPlanet.targetView).toBe('planet');
      expect(resPlanet.href).toBe(
        '/discover/planet/jupiter?center=europa&focus=europa&select=layer:recent-discoveries&layer=recent-discoveries:europa',
      );
    });

    it('routes planet targets to /discover/system/<sysSlug> even when stepping from /discover or /discover/planet/earth', () => {
      const entry: DatasetLayerEntry = {
        targetId: 'lhs-1140-b',
        targetType: 'planet',
        systemId: 'lhs-1140',
        inUniverseName: 'LHS 1140 b',
        text: 'Temperate rocky super-Earth',
      };
      const resNeighbourhood = resolveLayerItemTargetHref(mockLayer, entry, SAMPLE_CORPUS, '/discover');
      expect(resNeighbourhood.targetView).toBe('system');
      expect(resNeighbourhood.href).toBe(
        '/discover/system/lhs-1140?center=lhs-1140-b&focus=lhs-1140-b&select=layer:recent-discoveries&layer=recent-discoveries:lhs-1140-b',
      );

      const resPlanet = resolveLayerItemTargetHref(mockLayer, entry, SAMPLE_CORPUS, '/discover/planet/earth');
      expect(resPlanet.targetView).toBe('system');
      expect(resPlanet.href).toBe(
        '/discover/system/lhs-1140?center=lhs-1140-b&focus=lhs-1140-b&select=layer:recent-discoveries&layer=recent-discoveries:lhs-1140-b',
      );

      const resSystem = resolveLayerItemTargetHref(
        mockLayer,
        entry,
        SAMPLE_CORPUS,
        '/discover/system/lhs-1140',
      );
      expect(resSystem.targetView).toBe('system');
      expect(resSystem.href).toBe(
        '/discover/system/lhs-1140?center=lhs-1140-b&focus=lhs-1140-b&select=layer:recent-discoveries&layer=recent-discoveries:lhs-1140-b',
      );
    });

    it('routes star system targets to /discover when stepping from /discover/planet/earth instead of pinning to /discover/planet/earth', () => {
      const entry: DatasetLayerEntry = {
        targetId: 'gaia-2452378776434477184',
        targetType: 'system',
        systemId: 'gaia-2452378776434477184',
        inUniverseName: 'Tau Ceti',
        text: 'Host star system',
      };
      const res = resolveLayerItemTargetHref(mockLayer, entry, SAMPLE_CORPUS, '/discover/planet/earth');
      expect(res.targetView).toBe('neighbourhood');
      expect(res.href).toBe(
        '/discover?center=tau-ceti&focus=gaia-2452378776434477184&select=layer:recent-discoveries&layer=recent-discoveries:gaia-2452378776434477184',
      );
    });

    it('routes entries with parentBodyId distinct from systemId to /discover/planet/<parentPlanetSlug>', () => {
      const entry: DatasetLayerEntry = {
        targetId: 'gateway-station',
        targetType: 'structure',
        systemId: 'sol',
        parentBodyId: 'earth',
        inUniverseName: 'Gateway Station',
        text: 'Orbital station',
      };
      const res = resolveLayerItemTargetHref(mockLayer, entry, SAMPLE_CORPUS, '/discover');
      expect(res.targetView).toBe('planet');
      expect(res.href).toBe(
        '/discover/planet/earth?center=gateway-station&focus=gateway-station&select=layer:recent-discoveries&layer=recent-discoveries:gateway-station',
      );
    });

    it('resolves consolidated multi-star companion IDs via resolvedName fallback while preserving manifest itemSlug in layer param', () => {
      const consolidatedCorpus: readonly CompactSearchEntry[] = [
        {
          i: 'hip-71683',
          k: 1,
          n: 'Alpha Centauri',
          p: [-0.495, -0.414, -1.157],
        },
      ];
      const entry: DatasetLayerEntry = {
        targetId: 'gaia-5853498713190525696',
        targetType: 'system',
        systemId: 'gaia-5853498713190525696',
        resolvedName: 'Alpha Centauri',
        text: 'Nearest stellar system',
      };
      const res = resolveLayerItemTargetHref(
        mockLayer,
        entry,
        consolidatedCorpus,
        '/discover',
      );
      expect(res.targetView).toBe('neighbourhood');
      expect(res.itemSlug).toBe('gaia-5853498713190525696');
      expect(res.href).toBe(
        '/discover?center=alpha-centauri&focus=hip-71683&select=layer:recent-discoveries&layer=recent-discoveries:gaia-5853498713190525696',
      );
    });
  });

  describe('resolveLayerItemMapHref', () => {
    const expectOnlyCenterAndFocus = (href: string) => {
      const qs = href.split('?')[1] ?? '';
      const params = new URLSearchParams(qs);
      expect(params.has('center')).toBe(true);
      expect(params.has('focus')).toBe(true);
      expect(params.has('layer')).toBe(false);
      expect(params.has('select')).toBe(false);
      expect([...params.keys()].sort()).toEqual(['center', 'focus']);
    };

    it('resolves system/structure targets to /neighbourhood with only center and focus params when outside system view', () => {
      const entry: DatasetLayerEntry = {
        targetId: 'gaia-2452378776434477184',
        targetType: 'system',
        systemId: 'gaia-2452378776434477184',
        inUniverseName: 'Tau Ceti',
        text: 'Host star system',
      };
      const href = resolveLayerItemMapHref(entry, SAMPLE_CORPUS, '/discover');
      expect(href).toBe('/neighbourhood?center=tau-ceti&focus=gaia-2452378776434477184');
      expectOnlyCenterAndFocus(href);
    });

    it('resolves system targets in-place to /system/<sysSlug> when currentPathname is a system route', () => {
      const entry: DatasetLayerEntry = {
        targetId: 'gaia-2452378776434477184',
        targetType: 'system',
        systemId: 'gaia-2452378776434477184',
        inUniverseName: 'Tau Ceti',
        text: 'Host star system',
      };
      const hrefFromSystem = resolveLayerItemMapHref(entry, SAMPLE_CORPUS, '/system/tau-ceti');
      expect(hrefFromSystem).toBe(
        '/system/tau-ceti?center=gaia-2452378776434477184&focus=gaia-2452378776434477184',
      );
      expectOnlyCenterAndFocus(hrefFromSystem);

      const hrefFromDiscoverSystem = resolveLayerItemMapHref(
        entry,
        SAMPLE_CORPUS,
        '/discover/system/tau-ceti',
      );
      expect(hrefFromDiscoverSystem).toBe(
        '/system/tau-ceti?center=gaia-2452378776434477184&focus=gaia-2452378776434477184',
      );
      expectOnlyCenterAndFocus(hrefFromDiscoverSystem);
    });

    it('resolves planet targets to /system/<sysSlug> with zero layer or select params', () => {
      const planetEntry: DatasetLayerEntry = {
        targetId: 'lhs-1140-b',
        targetType: 'planet',
        systemId: 'lhs-1140',
        inUniverseName: 'LHS 1140 b',
        text: 'Temperate rocky super-Earth',
      };
      const planetHref = resolveLayerItemMapHref(planetEntry, SAMPLE_CORPUS, '/discover');
      expect(planetHref).toBe('/system/lhs-1140?center=lhs-1140-b&focus=lhs-1140-b');
      expectOnlyCenterAndFocus(planetHref);
    });

    it('resolves moon targets and parentBodyId-scoped entries to /planet/<parentPlanetSlug>', () => {
      const moonEntry: DatasetLayerEntry = {
        targetId: 'europa',
        targetType: 'moon',
        systemId: 'sol',
        parentBodyId: 'jupiter',
        inUniverseName: 'Europa',
        text: 'Subsurface ocean world',
      };
      const moonHref = resolveLayerItemMapHref(moonEntry, SAMPLE_CORPUS, '/discover');
      expect(moonHref).toBe('/planet/jupiter?center=europa&focus=europa');
      expectOnlyCenterAndFocus(moonHref);

      const stationEntry: DatasetLayerEntry = {
        targetId: 'gateway-station',
        targetType: 'structure',
        systemId: 'sol',
        parentBodyId: 'earth',
        inUniverseName: 'Gateway Station',
        text: 'Orbital station',
      };
      const stationHref = resolveLayerItemMapHref(stationEntry, SAMPLE_CORPUS, '/discover');
      expect(stationHref).toBe('/planet/earth?center=gateway-station&focus=gateway-station');
      expectOnlyCenterAndFocus(stationHref);
    });

    it('resolves consolidated multi-star companion IDs via resolvedName fallback to canonical center and focus', () => {
      const consolidatedCorpus: readonly CompactSearchEntry[] = [
        {
          i: 'hip-71683',
          k: 1,
          n: 'Alpha Centauri',
          p: [-0.495, -0.414, -1.157],
        },
      ];
      const entry: DatasetLayerEntry = {
        targetId: 'gaia-5853498713190525696',
        targetType: 'system',
        systemId: 'gaia-5853498713190525696',
        resolvedName: 'Alpha Centauri',
        text: 'Nearest stellar system',
      };
      const href = resolveLayerItemMapHref(entry, consolidatedCorpus, '/discover');
      expect(href).toBe('/neighbourhood?center=alpha-centauri&focus=hip-71683');
      expectOnlyCenterAndFocus(href);
    });
  });

  describe('buildLayerCloseHref', () => {
    it('returns /discover cleanly with zero parameters', () => {
      expect(buildLayerCloseHref()).toBe('/discover');
    });
  });

  describe('resolveLayerKindLabel', () => {
    it('returns canonical display labels for every DatasetLayerKind', () => {
      expect(resolveLayerKindLabel('scientific-overlay')).toBe('Scientific Layer');
      expect(resolveLayerKindLabel('fictional-canon')).toBe('Fictional Canon');
      expect(resolveLayerKindLabel('custom-user')).toBe('Custom Layer');
    });
  });
});
