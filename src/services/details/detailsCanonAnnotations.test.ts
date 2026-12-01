import { describe, expect, it } from 'vitest';
import {
  resolveCanonLayerKindPriority,
  sortCanonAnnotations,
  toDiscoverPathname,
  buildInPlaceLayerItemHref,
  resolveFocusedCanonAnnotations,
  resolveDirectTargetCanonAnnotations,
} from './detailsCanonAnnotations';
import type { FocusedCanonAnnotation } from './detailsCanonTypes';
import type { DecodedEntityAnnotation } from '../../utils/datasetLayerTypes';

describe('detailsCanonAnnotations', () => {
  it('resolves layer kind priority in default order: scientific -> custom -> fictional', () => {
    expect(resolveCanonLayerKindPriority('scientific-overlay')).toBe(0);
    expect(resolveCanonLayerKindPriority('custom-user')).toBe(1);
    expect(resolveCanonLayerKindPriority('fictional-canon')).toBe(2);
  });

  it('sortCanonAnnotations orders annotations by layer kind then stable index', () => {
    const annotations: FocusedCanonAnnotation[] = [
      {
        layerId: 'fic-1',
        layerTitle: 'Fictional',
        kind: 'fictional-canon',
        targetId: 'tau-ceti',
        targetType: 'system',
        text: 'Text 1',
      },
      {
        layerId: 'sci-1',
        layerTitle: 'Scientific',
        kind: 'scientific-overlay',
        targetId: 'tau-ceti',
        targetType: 'system',
        text: 'Text 2',
      },
    ];

    const sorted = sortCanonAnnotations(annotations);
    expect(sorted[0]?.layerId).toBe('sci-1');
    expect(sorted[1]?.layerId).toBe('fic-1');
  });

  it('toDiscoverPathname maps current routes to canonical /discover* pathnames', () => {
    expect(toDiscoverPathname(undefined)).toBe('/discover');
    expect(toDiscoverPathname('')).toBe('/discover');
    expect(toDiscoverPathname('/')).toBe('/discover');
    expect(toDiscoverPathname('/neighbourhood?center=sol#top')).toBe('/discover');
    expect(toDiscoverPathname('/system/sol?focus=earth')).toBe('/discover/system/sol');
    expect(toDiscoverPathname('/planet/earth?focus=moon#orbit')).toBe('/discover/planet/earth');
    expect(toDiscoverPathname('/discover')).toBe('/discover');
    expect(toDiscoverPathname('/discover/system/sol?layer=expanse')).toBe('/discover/system/sol');
    expect(toDiscoverPathname('/discover/planet/earth')).toBe('/discover/planet/earth');
  });

  it('buildInPlaceLayerItemHref formats /discover* query params preserving search state and dropping q/searchCategory', () => {
    const href = buildInPlaceLayerItemHref('canon-the-expanse', 'sol', 'Sol', '/neighbourhood?center=sol');
    expect(href).toBe('/discover?center=sol&select=layer:the-expanse&layer=the-expanse:sol');

    const systemHref = buildInPlaceLayerItemHref(
      'canon-the-expanse',
      'earth',
      'Earth',
      '/system/sol?q=earth&searchCategory=planets&center=earth',
    );
    expect(systemHref).toBe(
      '/discover/system/sol?center=earth&select=layer:the-expanse&layer=the-expanse:earth',
    );
  });

  it('resolveFocusedCanonAnnotations gathers annotations matching target and system', () => {
    const records: DecodedEntityAnnotation[] = [
      {
        layerId: 'sci-exoplanets',
        layerTitle: 'Exoplanets',
        kind: 'scientific-overlay',
        targetId: 'tau-ceti-e',
        systemId: 'tau-ceti',
        targetType: 'planet',
        text: 'Habitable planet candidate',
      },
      {
        layerId: 'fic-space',
        layerTitle: 'Space Lore',
        kind: 'fictional-canon',
        targetId: 'tau-ceti',
        systemId: 'tau-ceti',
        targetType: 'system',
        text: 'System lore',
      },
    ];

    const result = resolveFocusedCanonAnnotations('tau-ceti-e', 'tau-ceti', records);
    expect(result).toHaveLength(2);
    expect(result[0]?.targetId).toBe('tau-ceti-e');
    expect(result[0]?.layerHref).toBe('/discover?select=layer:sci-exoplanets&layer=sci-exoplanets');
    expect(result[1]?.targetId).toBe('tau-ceti');
    expect(result[1]?.layerHref).toBe('/discover?select=layer:fic-space&layer=fic-space');
  });

  it('resolveFocusedCanonAnnotations maps path to /discover*, drops q/searchCategory, and replaces select and layer', () => {
    const records: DecodedEntityAnnotation[] = [
      {
        layerId: 'canon-expanse',
        layerTitle: 'The Expanse',
        kind: 'fictional-canon',
        targetId: 'earth',
        systemId: 'sol',
        targetType: 'planet',
        text: 'United Nations of Earth',
      },
      {
        layerId: 'canon-mars',
        layerTitle: 'Mars Federation',
        kind: 'fictional-canon',
        targetId: 'mars',
        systemId: 'sol',
        targetType: 'planet',
        text: 'MCRN base',
      },
    ];

    const neighbourhoodResult = resolveFocusedCanonAnnotations(
      'earth',
      'sol',
      records,
      undefined,
      undefined,
      '/neighbourhood?q=earth&searchCategory=planets&center=sol&select=layer:old&layer=old:target',
      '?q=earth&searchCategory=planets&center=sol&select=layer:old&layer=old:target',
    );

    expect(neighbourhoodResult).toHaveLength(2);
    expect(neighbourhoodResult[0]?.href).toBe(
      '/discover?center=sol&select=layer:expanse&layer=expanse:earth',
    );
    expect(neighbourhoodResult[1]?.href).toBe(
      '/discover?center=sol&select=layer:mars&layer=mars:mars',
    );

    const systemResult = resolveFocusedCanonAnnotations(
      'earth',
      'sol',
      records,
      undefined,
      undefined,
      '/system/sol',
      '?center=earth',
    );
    expect(systemResult[0]?.href).toBe(
      '/discover/system/sol?center=earth&select=layer:expanse&layer=expanse:earth',
    );
  });

  it('resolveDirectTargetCanonAnnotations matches direct target ids', () => {
    const recordsById: Record<string, DecodedEntityAnnotation[]> = {
      earth: [
        {
          layerId: 'sci-earth',
          layerTitle: 'Earth Science',
          kind: 'scientific-overlay',
          targetId: 'earth',
          systemId: 'sol',
          targetType: 'planet',
          text: 'Home world',
        },
      ],
    };

    const result = resolveDirectTargetCanonAnnotations(['earth'], recordsById);
    expect(result).toHaveLength(1);
    expect(result[0]?.layerId).toBe('sci-earth');
  });
});
