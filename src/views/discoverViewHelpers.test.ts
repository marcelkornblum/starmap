import { describe, expect, it } from 'vitest';
import {
  buildDiscoverClearFocusSearch,
  buildMapExitSearch,
} from './discoverViewHelpers';

describe('discoverViewHelpers', () => {
  describe('buildMapExitSearch', () => {
    it('sets focus and handles undefined previous search params', () => {
      expect(buildMapExitSearch(undefined, 'sol')).toEqual({ focus: 'sol' });
    });

    it('deletes layer and strips layer:* tokens from select while preserving non-layer tokens and other params', () => {
      expect(
        buildMapExitSearch(
          {
            layer: 'project-hail-mary:tau-ceti',
            select: 'layer:project-hail-mary,sol,earth',
            center: 'tau-ceti',
            route: 'sol,tau-ceti',
            q: 'tau',
          },
          'tau-ceti-e',
        ),
      ).toEqual({
        focus: 'tau-ceti-e',
        select: 'sol,earth',
        center: 'tau-ceti',
        route: 'sol,tau-ceti',
        q: 'tau',
      });
    });

    it('deletes select when only layer:* tokens remain', () => {
      const next = buildMapExitSearch(
        {
          layer: 'project-hail-mary',
          select: 'layer:project-hail-mary',
          focus: 'tau-ceti',
        },
        'keid',
      );

      expect(next).toEqual({ focus: 'keid' });
      expect('layer' in next).toBe(false);
      expect('select' in next).toBe(false);
    });
  });

  describe('buildDiscoverClearFocusSearch', () => {
    it('returns an empty object when previous search params are undefined', () => {
      expect(buildDiscoverClearFocusSearch(undefined)).toEqual({});
    });

    it('deletes focus while preserving layer, select, center, and route', () => {
      const next = buildDiscoverClearFocusSearch({
        focus: 'tau-ceti-e',
        layer: 'project-hail-mary:tau-ceti',
        select: 'layer:project-hail-mary',
        center: 'tau-ceti',
        route: 'sol,tau-ceti',
      });

      expect(next).toEqual({
        layer: 'project-hail-mary:tau-ceti',
        select: 'layer:project-hail-mary',
        center: 'tau-ceti',
        route: 'sol,tau-ceti',
      });
      expect('focus' in next).toBe(false);
    });
  });
});
