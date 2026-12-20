import { describe, it, expect } from 'vitest';
import { renderHook } from '@testing-library/react';
import { useNeighbourhoodFocusAndSelection } from './useNeighbourhoodFocusAndSelection';
import type { SpatialEntityDefinition } from '../types/spatial';
import type { CompactSearchEntry } from '../utils/compactDataTypes';
import {
  LAYER_INDEX_ENTRIES,
  RESOLVED_LAYER_MANIFESTS,
} from '../../tests/fixtures/layerFixtures';

describe('useNeighbourhoodFocusAndSelection', () => {
  const corpus: CompactSearchEntry[] = [
    {
      i: 'sol',
      n: 'Sol',
      p: [0, 0, 0],
      m: [0, 'G2V', 8, 1],
    },
    {
      i: 'earth',
      n: 'Earth',
      s: 'sol',
      p: [0, 0, 0],
    },
    {
      i: 'tau-ceti',
      n: 'Tau Ceti',
      p: [3.15, 1.54, -1.0],
      m: [3.5, 'G8V', 4, 1],
    },
  ];

  it('uses storeFocusedEntity directly when urlFocusSlug is null', () => {
    const storeEntity: SpatialEntityDefinition = {
      id: 'custom-star',
      name: 'Custom Star',
      classification: 'star',
      position: [1, 2, 3],
    };

    const { result } = renderHook(() =>
      useNeighbourhoodFocusAndSelection({
        urlFocusSlug: null,
        storeFocusedEntity: storeEntity,
        apertureCorpus: corpus,
        storeSelected: [],
        layerIndex: [],
        loadedLayers: [],
        selectQuery: '',
      }),
    );

    expect(result.current.focusedEntity).toBe(storeEntity);
    expect(result.current.targetSystemId).toBe('custom-star');
    expect(result.current.canvasEntities).toEqual([storeEntity]);
  });

  it('resolves focused entity from apertureCorpus when urlFocusSlug is provided and store is empty', () => {
    const { result } = renderHook(() =>
      useNeighbourhoodFocusAndSelection({
        urlFocusSlug: 'tau-ceti',
        storeFocusedEntity: null,
        apertureCorpus: corpus,
        storeSelected: [],
        layerIndex: [],
        loadedLayers: [],
        selectQuery: '',
      }),
    );

    expect(result.current.focusedEntity?.id).toBe('tau-ceti');
    expect(result.current.targetSystemId).toBe('tau-ceti');
  });

  it('resolves targetSystemId to host system "s" when focused on a child planet', () => {
    const { result } = renderHook(() =>
      useNeighbourhoodFocusAndSelection({
        urlFocusSlug: 'earth',
        storeFocusedEntity: null,
        apertureCorpus: corpus,
        storeSelected: [],
        layerIndex: [],
        loadedLayers: [],
        selectQuery: '',
      }),
    );

    expect(result.current.focusedEntity?.id).toBe('earth');
    expect(result.current.targetSystemId).toBe('sol');
  });

  it('prefers storeSelected over url selection when storeSelected is non-empty', () => {
    const storeSelected: SpatialEntityDefinition[] = [
      { id: 'sel-1', name: 'Selected 1', classification: 'star', position: [5, 5, 5] },
    ];

    const { result } = renderHook(() =>
      useNeighbourhoodFocusAndSelection({
        urlFocusSlug: null,
        storeFocusedEntity: null,
        apertureCorpus: corpus,
        storeSelected,
        layerIndex: [],
        loadedLayers: [],
        selectQuery: '',
      }),
    );

    expect(result.current.selectedEntities).toBe(storeSelected);
    expect(result.current.canvasEntities).toEqual(storeSelected);
  });

  it('deduplicates canvasEntities when focused entity is already present in selectedEntities', () => {
    const entity: SpatialEntityDefinition = {
      id: 'sol',
      name: 'Sol',
      classification: 'star',
      position: [0, 0, 0],
    };

    const { result } = renderHook(() =>
      useNeighbourhoodFocusAndSelection({
        urlFocusSlug: 'sol',
        storeFocusedEntity: entity,
        apertureCorpus: corpus,
        storeSelected: [entity],
        layerIndex: [],
        loadedLayers: [],
        selectQuery: '',
      }),
    );

    expect(result.current.canvasEntities.length).toBe(1);
    expect(result.current.canvasEntities[0]?.id).toBe('sol');
  });

  it('maintains reference stability for canvasEntities returning empty array when focusedEntity is null and selectedEntities is empty', () => {
    const { result, rerender } = renderHook(
      ({ selectQuery }: { selectQuery: string }) =>
        useNeighbourhoodFocusAndSelection({
          urlFocusSlug: null,
          storeFocusedEntity: null,
          apertureCorpus: corpus,
          storeSelected: [],
          layerIndex: [],
          loadedLayers: [],
          selectQuery,
        }),
      { initialProps: { selectQuery: '' } },
    );

    const firstCanvasEntities = result.current.canvasEntities;
    expect(firstCanvasEntities).toEqual([]);

    rerender({ selectQuery: '' });
    expect(result.current.canvasEntities).toBe(firstCanvasEntities);
  });

  it('refreshes placeholder [0, 0, 0] position to realEntry.p once apertureCorpus populates', () => {
    const placeholderEntity: SpatialEntityDefinition = {
      id: 'hip-27989',
      name: 'Betelgeuse',
      classification: 'stellar-system',
      position: [0, 0, 0],
    };

    const { result, rerender } = renderHook(
      ({ activeAperture }: { activeAperture: readonly CompactSearchEntry[] }) =>
        useNeighbourhoodFocusAndSelection({
          urlFocusSlug: 'hip-27989',
          storeFocusedEntity: placeholderEntity,
          apertureCorpus: activeAperture,
          storeSelected: [],
          layerIndex: [],
          loadedLayers: [],
          selectQuery: '',
        }),
      { initialProps: { activeAperture: [] as readonly CompactSearchEntry[] } },
    );

    expect(result.current.focusedEntity?.position).toEqual([0, 0, 0]);

    const populatedCorpus: CompactSearchEntry[] = [
      {
        i: 'hip-27989',
        n: 'Betelgeuse',
        p: [-23.4, 148.2, 20.1],
        m: [0.45, 'M1-2Ia-ab', 0],
      },
    ];

    rerender({ activeAperture: populatedCorpus });
    expect(result.current.focusedEntity?.position).toEqual([-23.4, 148.2, 20.1]);
    expect(result.current.focusedEntity?.spectralType).toBe('M1-2Ia-ab');
  });

  it('keeps [0, 0, 0] position for Sol even when corpus populates', () => {
    const solPlaceholder: SpatialEntityDefinition = {
      id: 'sol',
      name: 'Sol',
      classification: 'stellar-system',
      position: [0, 0, 0],
    };

    const { result } = renderHook(() =>
      useNeighbourhoodFocusAndSelection({
        urlFocusSlug: 'sol',
        storeFocusedEntity: solPlaceholder,
        apertureCorpus: corpus,
        storeSelected: [],
        layerIndex: [],
        loadedLayers: [],
        selectQuery: '',
      }),
    );

    expect(result.current.focusedEntity?.position).toEqual([0, 0, 0]);
  });

  it('retains all 5 urlSelectedEntities and enriches matching entries with storeSelected when storeSelected only has 1 registered entity', () => {
    const habitableManifest = RESOLVED_LAYER_MANIFESTS.find(
      (layer) => layer.layerId === 'overlay-habitable-worlds',
    )!;
    const habitableCorpus: CompactSearchEntry[] = [
      { i: 'gaia-2452378776434477184', n: 'Tau Ceti', p: [3.15, 1.54, -1.0], m: [3.5, 'G8V', 4, 1] },
      { i: 'gaia-5164707970261890560', n: 'Epsilon Eridani', p: [1.9, -2.5, -0.7], m: [3.7, 'K2V', 1, 1] },
      { i: 'gaia-6427464123776727168', n: 'Delta Pavonis', p: [2.1, -3.5, -4.4], m: [3.6, 'G8IV', 0, 1] },
      { i: 'gaia-4847957293278177024', n: '82 G. Eridani', p: [1.2, -4.8, -3.5], m: [4.3, 'G8V', 4, 1] },
      { i: 'gaia-3195919528989223040', n: '40 Eridani', p: [3.85, -2.1, -2.5], m: [4.4, 'K1V', 1] },
    ];
    const partialStoreSelected: SpatialEntityDefinition[] = [
      {
        id: 'gaia-2452378776434477184',
        name: 'Tau Ceti',
        classification: 'star',
        position: [3.15, 1.54, -1.0],
        spectralType: 'G8V',
        multiplicity: 1,
        planets: [{ id: 'tau-ceti-e', name: 'Tau Ceti e', classification: 'super-earth' }],
      },
    ];

    const { result } = renderHook(() =>
      useNeighbourhoodFocusAndSelection({
        urlFocusSlug: null,
        storeFocusedEntity: null,
        apertureCorpus: habitableCorpus,
        storeSelected: partialStoreSelected,
        layerIndex: LAYER_INDEX_ENTRIES,
        loadedLayers: [habitableManifest],
        selectQuery: '?select=layer:habitable-worlds',
      }),
    );

    expect(result.current.urlSelectedEntities).toHaveLength(5);
    expect(result.current.selectedEntities).toHaveLength(5);
    expect(result.current.canvasEntities).toHaveLength(5);
    expect(result.current.selectedEntities.map((e) => e.id)).toEqual([
      'gaia-2452378776434477184',
      'gaia-5164707970261890560',
      'gaia-6427464123776727168',
      'gaia-4847957293278177024',
      'gaia-3195919528989223040',
    ]);
    expect(result.current.selectedEntities[0]).toEqual(partialStoreSelected[0]);
  });

  it('prefers urlSelectedEntities with real coordinates over stale [0, 0, 0] storeSelected placeholder (except sol)', () => {
    const staleStoreSelected: SpatialEntityDefinition[] = [
      {
        id: 'hip-24436',
        name: 'Rigel',
        classification: 'stellar-system',
        position: [0, 0, 0],
      },
      {
        id: 'sol',
        name: 'Sol',
        classification: 'star',
        position: [0, 0, 0],
      },
    ];
    const hydratedCorpus: CompactSearchEntry[] = [
      { i: 'sol', n: 'Sol', p: [0, 0, 0], m: [-26.74, 'G2V', 8, 1] },
      { i: 'hip-24436', n: 'Rigel', p: [220, -110, -80], m: [0.13, 'B8Ia', 0, 1] },
    ];

    const { result } = renderHook(() =>
      useNeighbourhoodFocusAndSelection({
        urlFocusSlug: null,
        storeFocusedEntity: null,
        apertureCorpus: hydratedCorpus,
        storeSelected: staleStoreSelected,
        layerIndex: [],
        loadedLayers: [],
        selectQuery: '?select=hip-24436,sol',
      }),
    );

    expect(result.current.selectedEntities).toHaveLength(2);
    expect(result.current.selectedEntities[0]?.id).toBe('hip-24436');
    expect(result.current.selectedEntities[0]?.position).toEqual([220, -110, -80]);
    expect(result.current.selectedEntities[1]).toBe(staleStoreSelected[1]);
  });

  it('unwraps data.truePosition when returning storeFocusedEntity with null urlFocusSlug or missing realEntry', () => {
    const clampedIsm: SpatialEntityDefinition = {
      id: 'ism-clamped-cloud',
      name: 'Clamped Cloud',
      classification: 'nebula',
      position: [6.8, 0, 0],
      data: {
        isIsmStructure: true,
        isAnchorClamped: true,
        truePosition: [14.5, -2.0, 1.0],
      },
    };

    const { result, rerender } = renderHook(
      ({ slug }: { slug: string | null }) =>
        useNeighbourhoodFocusAndSelection({
          urlFocusSlug: slug,
          storeFocusedEntity: clampedIsm,
          apertureCorpus: corpus,
          storeSelected: [],
          layerIndex: [],
          loadedLayers: [],
          selectQuery: '',
        }),
      { initialProps: { slug: null as string | null } },
    );

    expect(result.current.focusedEntity?.position).toEqual([14.5, -2.0, 1.0]);

    rerender({ slug: 'ism-clamped-cloud' });
    expect(result.current.focusedEntity?.position).toEqual([14.5, -2.0, 1.0]);
  });
});
