import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { CONSTELLATION_LAYER_MANIFESTS } from './overlay-constellations';
import { LAYER_MANIFESTS } from './index';
import { collectUnresolvedLayerTargets } from '../../scripts/pipeline/datasetLayerSearchBuilder';
import { resolveSelectedSystemsFromLayer } from '../../src/services/search/searchUrlSelectionResolvers';
import { resolveActiveLayerCard } from '../../src/services/layerCardService';

describe('Scientific Overlay Constellation Layers', () => {
  it('exports at least 20-25 constellation layer manifests with kind: scientific-overlay', () => {
    expect(CONSTELLATION_LAYER_MANIFESTS.length).toBeGreaterThanOrEqual(20);
    expect(CONSTELLATION_LAYER_MANIFESTS.length).toBe(25);

    for (const manifest of CONSTELLATION_LAYER_MANIFESTS) {
      expect(manifest.layerId).toMatch(/^overlay-constellation-[a-z0-9-]+$/);
      expect(manifest.kind).toBe('scientific-overlay');
      expect(manifest.version).toBe(1);
      expect(manifest.title).toBeTruthy();
      expect(manifest.subtitle).toBeTruthy();
      expect(manifest.description).toBeTruthy();
      expect(manifest.aliases).toBeTruthy();
      expect(manifest.source).toBeDefined();
      expect(manifest.overviewCamera).toEqual({ mode: 'earth-sky' });
      expect(Object.keys(manifest.entries).length).toBeGreaterThanOrEqual(3);

      const entries = Object.entries(manifest.entries);
      const orders = entries
        .map(([, entry]) => {
          if (typeof entry.order !== 'number') {
            throw new Error(`Expected numeric order on ${manifest.layerId}:${entry.targetId}`);
          }
          return entry.order;
        })
        .sort((a, b) => a - b);
      expect(orders).toEqual(entries.map((_, index) => index + 1));

      for (const [key, entry] of entries) {
        expect(entry.targetId).toBe(key);
        expect(entry.targetType).toBeDefined();
        expect(entry.systemId).toBeDefined();
        expect(typeof entry.text).toBe('string');
        expect(entry.text.trim().length).toBeGreaterThan(0);
        expect(entry.confidence).toBe('confirmed');
      }
    }
  });

  it('spreads all constellation layers into root LAYER_MANIFESTS', () => {
    for (const conLayer of CONSTELLATION_LAYER_MANIFESTS) {
      expect(LAYER_MANIFESTS.some((l) => l.layerId === conLayer.layerId)).toBe(true);
    }
  });

  it('guarantees zero unresolved targets for all constellation layers against core/stars search indices', () => {
    const dataDir = path.resolve('public/data');
    const manifestPath = path.join(dataDir, 'manifest.json');
    const manifest = fs.existsSync(manifestPath)
      ? (JSON.parse(fs.readFileSync(manifestPath, 'utf-8')) as { files?: Record<string, string> })
      : undefined;
    const readSearch = (logical: string) =>
      fs.readFileSync(path.join(dataDir, manifest?.files?.[logical] ?? logical), 'utf-8');

    const rawCore = readSearch('search/core.json');
    const rawStars = readSearch('search/stars.json');
    const rawStructures = readSearch('search/structures.json');
    const core = JSON.parse(rawCore).d as Array<{ i: string; n: string }>;
    const stars = JSON.parse(rawStars).d as Array<{ i: string; n: string }>;
    const structures = JSON.parse(rawStructures).d as Array<{ i: string; n: string }>;

    const realNames = new Map<string, string>();
    for (const e of core) realNames.set(e.i, e.n);
    for (const e of stars) realNames.set(e.i, e.n);
    for (const e of structures) realNames.set(e.i, e.n);

    const unresolved = collectUnresolvedLayerTargets(CONSTELLATION_LAYER_MANIFESTS, realNames);
    expect(unresolved).toEqual([]);
  });

  it('resolves member systems via resolveSelectedSystemsFromLayer for Orion, Ursa Major, and Centaurus', () => {
    const orionSystems = resolveSelectedSystemsFromLayer('overlay-constellation-orion', [], LAYER_MANIFESTS);
    expect(orionSystems.length).toBeGreaterThanOrEqual(9);
    expect(orionSystems.some((s) => s.id === 'hip-27989')).toBe(true);
    expect(orionSystems.some((s) => s.id === 'hip-24436')).toBe(true);

    const umaSystems = resolveSelectedSystemsFromLayer('overlay-constellation-ursa-major', [], LAYER_MANIFESTS);
    expect(umaSystems.length).toBeGreaterThanOrEqual(10);
    expect(umaSystems.some((s) => s.id === 'hip-54061')).toBe(true);
    expect(umaSystems.some((s) => s.id === 'hip-67301')).toBe(true);

    const cenSystems = resolveSelectedSystemsFromLayer('overlay-constellation-centaurus', [], LAYER_MANIFESTS);
    expect(cenSystems.length).toBeGreaterThanOrEqual(5);
    expect(cenSystems.some((s) => s.id === 'hip-71683')).toBe(true);
    expect(cenSystems.some((s) => s.id === 'gaia-5853498713190525696')).toBe(true);
  });

  it('resolves active layer card overview and items for constellation layers', () => {
    const orionCard = resolveActiveLayerCard({
      layerParam: 'overlay-constellation-orion',
      currentPathname: '/discover',
      currentSearch: '?layer=overlay-constellation-orion',
      layers: LAYER_MANIFESTS,
    });
    expect(orionCard).not.toBeNull();
    expect(orionCard?.mode).toBe('overview');
    if (orionCard?.mode === 'overview') {
      expect(orionCard.layerId).toBe('overlay-constellation-orion');
      expect(orionCard.title).toBe('Orion (The Hunter)');
      expect(orionCard.kind).toBe('scientific-overlay');
      expect(orionCard.itemCount).toBe(9);
      expect(orionCard.closeHref).toBe('/discover');
    }

    const betelgeuseCard = resolveActiveLayerCard({
      layerParam: 'overlay-constellation-orion:hip-27989',
      currentPathname: '/discover',
      currentSearch: '?layer=overlay-constellation-orion:hip-27989',
      layers: LAYER_MANIFESTS,
    });
    expect(betelgeuseCard).not.toBeNull();
    expect(betelgeuseCard?.mode).toBe('item');
    if (betelgeuseCard?.mode === 'item') {
      expect(betelgeuseCard.layerId).toBe('overlay-constellation-orion');
      expect(betelgeuseCard.itemSlug).toBe('hip-27989');
      expect(betelgeuseCard.subtitle).toContain('Alpha Orionis');
      expect(betelgeuseCard.closeHref).toBe('/discover');
    }
  });
});
