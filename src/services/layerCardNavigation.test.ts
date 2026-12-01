import { describe, expect, it } from 'vitest';
import {
  buildLayerCloseHref,
  resolveLayerItemTargetHref,
} from './layerCardNavigation';
import { SAMPLE_CORPUS } from '../../tests/fixtures/searchFixtures';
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
  });

  describe('buildLayerCloseHref', () => {
    it('returns /discover cleanly with zero parameters', () => {
      expect(buildLayerCloseHref()).toBe('/discover');
    });
  });
});
