import { describe, expect, it } from 'vitest';
import {
  pickRandomLayerOverviewHref,
  resolveActiveLayerCard,
} from './layerCardService';
import { resolveSelectedSystemsFromLayer } from './search/searchUrlSelectionResolvers';
import { LAYER_MANIFESTS } from '../../content/layers';
import type { DatasetLayerManifest } from '../types/datasetLayers';
import type { CompactSearchEntry } from '../utils/compactDataTypes';
import { LAYER_INDEX_ENTRIES } from '../../tests/fixtures/layerFixtures';
import { SAMPLE_CORPUS } from '../../tests/fixtures/searchFixtures';

describe('layerCardService (DEC-039)', () => {
  describe('pickRandomLayerOverviewHref', () => {
    it('picks a random layer overview href excluding the currently active layer', () => {
      const href = pickRandomLayerOverviewHref('recent-discoveries', () => 0, LAYER_INDEX_ENTRIES);
      expect(href).toMatch(/^\/discover\?select=layer:[a-z0-9-]+&layer=[a-z0-9-]+$/);
      expect(href).not.toContain('recent-discoveries');
    });

    it('returns /discover fallback when layers list is empty', () => {
      expect(pickRandomLayerOverviewHref(null, () => 0, [])).toBe('/discover');
    });

    it('is deterministic when custom randomFn is supplied', () => {
      const href1 = pickRandomLayerOverviewHref(null, () => 0.5, LAYER_INDEX_ENTRIES);
      const href2 = pickRandomLayerOverviewHref(null, () => 0.5, LAYER_INDEX_ENTRIES);
      expect(href1).toBe(href2);
    });
  });

  describe('resolveActiveLayerCard', () => {
    it('returns null when layer parameter is missing or unknown', () => {
      const card = resolveActiveLayerCard({
        layerParam: null,
        currentPathname: '/discover',
        currentSearch: '',
        layers: LAYER_MANIFESTS,
      });
      expect(card).toBeNull();

      const unknownCard = resolveActiveLayerCard({
        layerParam: 'unknown-layer-1234',
        currentPathname: '/discover',
        currentSearch: '',
        layers: LAYER_MANIFESTS,
      });
      expect(unknownCard).toBeNull();
    });

    it('returns Overview card model when itemSlug is omitted', () => {
      const card = resolveActiveLayerCard({
        layerParam: 'recent-discoveries',
        currentPathname: '/discover',
        currentSearch: '?select=layer:recent-discoveries&layer=recent-discoveries',
        corpus: SAMPLE_CORPUS,
        layers: LAYER_MANIFESTS,
      });

      expect(card).not.toBeNull();
      if (!card || card.mode !== 'overview') throw new Error('Expected overview card');

      expect(card.mode).toBe('overview');
      expect(card.layerSlug).toBe('recent-discoveries');
      expect(card.title).toBe('Recent Discoveries');
      expect(card.kind).toBe('scientific-overlay');
      expect(card.kindLabel).toBe('Scientific Layer');
      expect(card.itemCount).toBeGreaterThan(0);
      expect(card.startHref).toContain('/discover');
      expect(card.startHref).toContain('layer=recent-discoveries:');
      expect(card.prevHref).toBe('/discover');
      expect(card.prevLabel).toBe('All Tours');
      expect(card.prevSubtitle).toBe('Discover');
      expect(card.nextHref).toBe(card.startHref);
      expect(card.nextLabel).toBe('Begin Tour');
      expect(card.nextSubtitle).toBe(card.firstItemTitle);
      expect(card.steps).toHaveLength(card.itemCount);
      expect(card.steps.every((step) => !step.isActive)).toBe(true);
      expect(card.steps[0]).toEqual({
        index: 1,
        itemSlug: 'lhs-1140-b',
        title: card.firstItemTitle,
        href: card.startHref,
        isActive: false,
      });
      expect(card.closeHref).toBe('/discover');
    });

    it('returns Item card model with step index, prev/next links, subtitles, steps, and inspectMapHref when itemSlug is present', () => {
      const layer = LAYER_MANIFESTS.find(
        (l) => l.layerId === 'overlay-recent-discoveries',
      )!;
      const cardItem1 = resolveActiveLayerCard({
        layerParam: 'recent-discoveries:lhs-1140-b',
        currentPathname: '/discover/system/lhs-1140',
        currentSearch:
          '?focus=lhs-1140-b&select=layer:recent-discoveries&layer=recent-discoveries:lhs-1140-b',
        corpus: SAMPLE_CORPUS,
        layers: LAYER_MANIFESTS,
      });

      expect(cardItem1).not.toBeNull();
      if (!cardItem1 || cardItem1.mode !== 'item') throw new Error('Expected item card');

      expect(cardItem1.mode).toBe('item');
      expect(cardItem1.stepIndex).toBe(1);
      expect(cardItem1.totalItems).toBe(Object.keys(layer.entries).length);
      expect(cardItem1.overviewHref).toBe(
        '/discover?select=layer:recent-discoveries&layer=recent-discoveries',
      );
      expect(cardItem1.prevHref).toBe(
        '/discover?select=layer:recent-discoveries&layer=recent-discoveries',
      );
      expect(cardItem1.prevLabel).toBe('Overview');
      expect(cardItem1.prevSubtitle).toBe(layer.title);
      expect(cardItem1.nextHref).toContain('/discover');
      expect(cardItem1.nextHref).toContain('layer=recent-discoveries:');
      expect(cardItem1.nextSubtitle).toBe(cardItem1.steps[1]?.title);
      expect(cardItem1.steps).toHaveLength(Object.keys(layer.entries).length);
      expect(cardItem1.steps[0]?.isActive).toBe(true);
      expect(cardItem1.steps.slice(1).every((step) => !step.isActive)).toBe(true);
      expect(cardItem1.inspectMapHref).toBe('/system/lhs-1140?center=lhs-1140-b&focus=lhs-1140-b');
      expect(cardItem1.closeHref).toBe('/discover');
    });

    it('populates previous and next entry subtitles and active step on a middle stop', () => {
      const cardItem2 = resolveActiveLayerCard({
        layerParam: 'recent-discoveries:barnard-b',
        currentPathname: '/discover/system/gaia-4472832130942575872',
        currentSearch: '?layer=recent-discoveries:barnard-b',
        corpus: SAMPLE_CORPUS,
        layers: LAYER_MANIFESTS,
      });

      expect(cardItem2).not.toBeNull();
      if (!cardItem2 || cardItem2.mode !== 'item') throw new Error('Expected item card');

      expect(cardItem2.stepIndex).toBe(2);
      expect(cardItem2.prevLabel).toBe('Previous');
      expect(cardItem2.prevSubtitle).toBe(cardItem2.steps[0]?.title);
      expect(cardItem2.nextSubtitle).toBe(cardItem2.steps[2]?.title);
      expect(cardItem2.steps.map((step) => step.isActive)).toEqual([
        false,
        true,
        false,
        false,
        false,
      ]);
    });

    it('wraps nextHref and nextSubtitle back to item 1 on final item (Item N)', () => {
      const layer = LAYER_MANIFESTS.find(
        (l) => l.layerId === 'overlay-recent-discoveries',
      )!;
      const entries = Object.values(layer.entries);
      const lastEntry = entries[entries.length - 1];
      const firstEntry = entries[0];
      expect(lastEntry).toBeDefined();
      expect(firstEntry).toBeDefined();
      if (!lastEntry || !firstEntry) return;

      const cardLast = resolveActiveLayerCard({
        layerParam: `recent-discoveries:${lastEntry.targetId}`,
        currentPathname: '/system/some-star',
        currentSearch: `?layer=recent-discoveries:${lastEntry.targetId}`,
        corpus: SAMPLE_CORPUS,
        layers: LAYER_MANIFESTS,
      });

      expect(cardLast).not.toBeNull();
      if (!cardLast || cardLast.mode !== 'item') throw new Error('Expected item card');

      expect(cardLast.stepIndex).toBe(entries.length);
      expect(cardLast.nextHref).toContain(`layer=recent-discoveries:${firstEntry.targetId}`);
      expect(cardLast.prevSubtitle).toBe(cardLast.steps[entries.length - 2]?.title);
      expect(cardLast.nextSubtitle).toBe(cardLast.steps[0]?.title);
      expect(cardLast.steps[entries.length - 1]?.isActive).toBe(true);
    });

    it('builds inspectMapHref across neighbourhood, system, and planet scales without layer or select params', () => {
      const multiScaleLayer: DatasetLayerManifest = {
        layerId: 'canon-multi-scale',
        title: 'Multi Scale Tour',
        kind: 'fictional-canon',
        description: 'Covers system, planet, and moon scales.',
        version: 1,
        entries: {
          'tau-ceti': {
            order: 1,
            targetId: 'gaia-2452378776434477184',
            targetType: 'system',
            systemId: 'gaia-2452378776434477184',
            inUniverseName: 'Tau Ceti',
            text: 'Host star system',
          },
          'lhs-1140-b': {
            order: 2,
            targetId: 'lhs-1140-b',
            targetType: 'planet',
            systemId: 'lhs-1140',
            inUniverseName: 'LHS 1140 b',
            text: 'Exoplanet stop',
          },
          europa: {
            order: 3,
            targetId: 'europa',
            targetType: 'moon',
            systemId: 'sol',
            parentBodyId: 'jupiter',
            inUniverseName: 'Europa',
            text: 'Moon stop',
          },
        },
      };

      const systemCard = resolveActiveLayerCard({
        layerParam: 'multi-scale:gaia-2452378776434477184',
        currentPathname: '/discover',
        currentSearch: '?layer=multi-scale:gaia-2452378776434477184',
        corpus: SAMPLE_CORPUS,
        layers: [multiScaleLayer],
      });
      expect(systemCard?.mode).toBe('item');
      if (systemCard?.mode === 'item') {
        expect(systemCard.inspectMapHref).toBe(
          '/neighbourhood?center=tau-ceti&focus=gaia-2452378776434477184',
        );
      }

      const planetCard = resolveActiveLayerCard({
        layerParam: 'multi-scale:lhs-1140-b',
        currentPathname: '/discover',
        currentSearch: '?layer=multi-scale:lhs-1140-b',
        corpus: SAMPLE_CORPUS,
        layers: [multiScaleLayer],
      });
      expect(planetCard?.mode).toBe('item');
      if (planetCard?.mode === 'item') {
        expect(planetCard.inspectMapHref).toBe(
          '/system/lhs-1140?center=lhs-1140-b&focus=lhs-1140-b',
        );
      }

      const moonCard = resolveActiveLayerCard({
        layerParam: 'multi-scale:europa',
        currentPathname: '/discover',
        currentSearch: '?layer=multi-scale:europa',
        corpus: SAMPLE_CORPUS,
        layers: [multiScaleLayer],
      });
      expect(moonCard?.mode).toBe('item');
      if (moonCard?.mode === 'item') {
        expect(moonCard.inspectMapHref).toBe('/planet/jupiter?center=europa&focus=europa');
      }
    });

    it('resolves consolidated multi-star companion target hrefs and inspectMapHref via resolvedName fallback', () => {
      const consolidatedCorpus: readonly CompactSearchEntry[] = [
        {
          i: 'hip-71683',
          k: 1,
          n: 'Alpha Centauri',
          p: [-0.495, -0.414, -1.157],
        },
      ];
      const layer: DatasetLayerManifest = {
        layerId: 'overlay-seti-landmarks',
        title: 'SETI Landmarks',
        kind: 'scientific-overlay',
        description: 'Landmark systems',
        version: 1,
        entries: {
          'alpha-centauri': {
            order: 1,
            targetId: 'gaia-5853498713190525696',
            targetType: 'system',
            systemId: 'gaia-5853498713190525696',
            resolvedName: 'Alpha Centauri',
            text: 'Nearest stellar system',
          },
        },
      };

      const itemCard = resolveActiveLayerCard({
        layerParam: 'seti-landmarks:gaia-5853498713190525696',
        currentPathname: '/discover',
        currentSearch:
          '?center=alpha-centauri&focus=hip-71683&select=layer:seti-landmarks&layer=seti-landmarks:gaia-5853498713190525696',
        corpus: consolidatedCorpus,
        layers: [layer],
      });

      expect(itemCard?.mode).toBe('item');
      if (itemCard?.mode === 'item') {
        expect(itemCard.steps[0]?.href).toBe(
          '/discover?center=alpha-centauri&focus=hip-71683&select=layer:seti-landmarks&layer=seti-landmarks:gaia-5853498713190525696',
        );
        expect(itemCard.inspectMapHref).toBe(
          '/neighbourhood?center=alpha-centauri&focus=hip-71683',
        );
      }
    });
  });

  describe('Scientific Overlay Constellation Layers Resolution', () => {
    it('resolves constellation layers (Orion, Ursa Major, Centaurus) via resolveSelectedSystemsFromLayer and resolveActiveLayerCard', () => {
      const orionSystems = resolveSelectedSystemsFromLayer(
        'overlay-constellation-orion',
        SAMPLE_CORPUS,
        LAYER_MANIFESTS,
      );
      expect(orionSystems.length).toBeGreaterThanOrEqual(9);
      expect(orionSystems.some((s) => s.id === 'hip-27989')).toBe(true);

      const orionCard = resolveActiveLayerCard({
        layerParam: 'overlay-constellation-orion',
        currentPathname: '/neighbourhood',
        currentSearch: '?layer=overlay-constellation-orion',
        layers: LAYER_MANIFESTS,
      });
      expect(orionCard).not.toBeNull();
      expect(orionCard?.mode).toBe('overview');
      if (orionCard?.mode === 'overview') {
        expect(orionCard.layerId).toBe('overlay-constellation-orion');
        expect(orionCard.title).toBe('Orion (The Hunter)');
      }
    });
  });
});
