import { describe, expect, it } from 'vitest';
import {
  resolveSelectedSystemsFromLayer,
  resolveSelectedSystemsFromTag,
  resolveSelectedSystemsFromUrlSelect,
} from './searchUrlSelectionResolvers';
import type { CompactSearchEntry } from '../../utils/compactDataTypes';
import type { DatasetLayerManifest } from '../../types/datasetLayers';
import { SYSTEM_TAG_BITS } from '../../utils/compactDataConstants';
import { LAYER_MANIFESTS } from '../../../content/layers';
import { LAYER_INDEX_ENTRIES } from '../../../tests/fixtures/layerFixtures';

describe('searchUrlSelectionResolvers', () => {
  const corpus: readonly CompactSearchEntry[] = [
    {
      i: 'sol',
      n: 'Sol',
      k: 1,
      m: [-26.74, 'G2V', 8, 1],
      b: [4, 0, 2, 2],
      p: [0, 0, 0],
      h: 1,
      g: SYSTEM_TAG_BITS.HomeSystem | SYSTEM_TAG_BITS.SolarNeighborhood10pc,
    },
    {
      i: 'tau-ceti',
      n: 'Tau Ceti',
      k: 1,
      m: [3.5, 'G8V', 4, 1],
      b: [2, 1, 0, 0],
      p: [-3.1, -0.4, -2.0],
      g: SYSTEM_TAG_BITS.HabitableCandidate | SYSTEM_TAG_BITS.ExoplanetHost,
    },
  ];

  it('resolves selected systems from tags', () => {
    const home = resolveSelectedSystemsFromTag('home-system', corpus);
    expect(home.map((s) => s.id)).toEqual(['sol']);

    const habitable = resolveSelectedSystemsFromTag('habitable-candidate', corpus);
    expect(habitable.map((s) => s.id)).toEqual(['tau-ceti']);

    expect(resolveSelectedSystemsFromTag('', corpus)).toEqual([]);
  });

  it('resolves selected systems from layers', () => {
    const extreme = resolveSelectedSystemsFromLayer('overlay-extreme-worlds', corpus, LAYER_MANIFESTS);
    expect(extreme.length).toBeGreaterThan(0);
    expect(extreme.some((s) => s.id === 'sol')).toBe(true);

    expect(resolveSelectedSystemsFromLayer('non-existent-layer', corpus, LAYER_MANIFESTS)).toEqual([]);
  });

  it('resolves consolidated multi-star companion IDs via resolvedName fallback in resolveSelectedSystemsFromLayer', () => {
    const consolidatedCorpus: readonly CompactSearchEntry[] = [
      {
        i: 'hip-71683',
        n: 'Alpha Centauri',
        k: 1,
        p: [-0.495, -0.414, -1.157],
      },
    ];
    const manifests: readonly DatasetLayerManifest[] = [
      {
        layerId: 'overlay-seti-landmarks',
        title: 'SETI Landmarks',
        kind: 'scientific-overlay',
        description: 'Landmark systems',
        version: 1,
        entries: {
          'alpha-centauri': {
            targetId: 'gaia-5853498713190525696',
            targetType: 'system',
            systemId: 'gaia-5853498713190525696',
            resolvedName: 'Alpha Centauri',
            text: 'Nearest stellar system',
            order: 1,
          },
        },
      },
    ];

    const resolved = resolveSelectedSystemsFromLayer(
      'overlay-seti-landmarks',
      consolidatedCorpus,
      manifests,
    );
    expect(resolved).toEqual([
      {
        id: 'hip-71683',
        name: 'Alpha Centauri',
        position: [-0.495, -0.414, -1.157],
        classification: 'stellar-system',
      },
    ]);
  });

  it('resolves selected systems from compound url select parameters', () => {
    const combined = resolveSelectedSystemsFromUrlSelect(
      '?select=tag:habitable-candidate,star-type:g2v',
      corpus,
      LAYER_INDEX_ENTRIES,
      LAYER_MANIFESTS,
    );
    expect(combined.map((s) => s.id)).toContain('sol');
    expect(combined.map((s) => s.id)).toContain('tau-ceti');

    expect(resolveSelectedSystemsFromUrlSelect('', corpus, LAYER_INDEX_ENTRIES, LAYER_MANIFESTS)).toEqual([]);
  });

  it('uses inUniverseName then resolvedName then slug fallback title for unresolved layer placeholders before corpus loads', () => {
    const manifests: readonly DatasetLayerManifest[] = [
      {
        layerId: 'overlay-constellation-orion',
        title: 'Orion',
        kind: 'scientific-overlay',
        description: 'Constellation tour',
        version: 1,
        entries: {
          saiph: {
            targetId: 'hip-27366',
            targetType: 'system',
            systemId: 'hip-27366',
            inUniverseName: 'Outpost Saiph',
            resolvedName: 'Saiph',
            text: 'Southeast corner star',
            order: 1,
          },
          rigel: {
            targetId: 'hip-24436',
            targetType: 'system',
            systemId: 'hip-24436',
            resolvedName: 'Rigel',
            text: 'Blue supergiant',
            order: 2,
          },
          'tau-ceti': {
            targetId: 'tau-ceti',
            targetType: 'system',
            systemId: 'tau-ceti',
            text: 'Nearby G-type star',
            order: 3,
          },
        },
      },
    ];

    const resolved = resolveSelectedSystemsFromLayer('overlay-constellation-orion', [], manifests);
    expect(resolved).toEqual([
      {
        id: 'hip-27366',
        name: 'Outpost Saiph',
        position: [0, 0, 0],
        classification: 'stellar-system',
      },
      {
        id: 'hip-24436',
        name: 'Rigel',
        position: [0, 0, 0],
        classification: 'stellar-system',
      },
      {
        id: 'tau-ceti',
        name: 'Tau Ceti',
        position: [0, 0, 0],
        classification: 'stellar-system',
      },
    ]);
  });
});
