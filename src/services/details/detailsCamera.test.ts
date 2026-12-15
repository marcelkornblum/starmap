import { describe, expect, it } from 'vitest';
import {
  buildCenterEntityHref,
  extractUrlSceneCameraState,
  filterNonLayerSelectValue,
} from './detailsCamera';

describe('detailsCamera', () => {
  describe('extractUrlSceneCameraState', () => {
    it('extracts camera state numbers from URL search string', () => {
      const state = extractUrlSceneCameraState('?x=1.5&y=-2.0&z=3.25&az=45&el=-10&dist=12.5&zoom=2');
      expect(state).toEqual({
        x: 1.5,
        y: -2.0,
        z: 3.25,
        az: 45,
        el: -10,
        dist: 12.5,
        zoom: 2,
      });
    });

    it('extracts center slug if present', () => {
      const state = extractUrlSceneCameraState('?center=Tau%20Ceti');
      expect(state.center).toBe('tau-ceti');
    });

    it('preserves coordinate-string center and ignores NaN or Infinity camera numbers', () => {
      const coordState = extractUrlSceneCameraState('?center=%201.5,-2.5,3.25%20&x=NaN&y=Infinity&dist=12');
      expect(coordState).toEqual({ center: '1.5,-2.5,3.25', dist: 12 });

      const allInvalid = extractUrlSceneCameraState('?center=&x=NaN&y=abc&z=Infinity');
      expect(Object.isFrozen(allInvalid)).toBe(true);
      expect(allInvalid).toEqual({});
    });

    it('returns the same frozen empty singleton for empty or non-camera search strings', () => {
      const empty1 = extractUrlSceneCameraState('');
      const empty2 = extractUrlSceneCameraState('?focus=sol');
      const empty3 = extractUrlSceneCameraState('?select=earth');
      expect(empty1).toBe(empty2);
      expect(empty2).toBe(empty3);
      expect(Object.isFrozen(empty1)).toBe(true);
    });
  });

  describe('buildCenterEntityHref', () => {
    it('returns undefined if focusId is not provided or non-neighbourhood/galaxy scope lacks scopeTargetId', () => {
      expect(buildCenterEntityHref('neighbourhood', 'sol', undefined)).toBeUndefined();
      expect(buildCenterEntityHref('galaxy', undefined, undefined)).toBeUndefined();
      expect(buildCenterEntityHref('system', undefined, 'earth')).toBeUndefined();
      expect(buildCenterEntityHref('planet', undefined, 'moon')).toBeUndefined();
    });

    it('builds center href for galaxy scope without requiring scopeTargetId and preserves allowed search params', () => {
      expect(buildCenterEntityHref('galaxy', undefined, 'galactic-bar')).toBe(
        '/galaxy?center=galactic-bar&focus=galactic-bar',
      );
      expect(
        buildCenterEntityHref(
          'galaxy',
          undefined,
          'spiral-arm-alpha',
          '?focus=other&x=1&y=2&z=3&layer=canon&select=layer:canon,tag:arm&route=a,b&q=arm',
        ),
      ).toBe(
        '/galaxy?center=spiral-arm-alpha&focus=spiral-arm-alpha&select=tag:arm&route=a,b&q=arm',
      );
    });

    it('builds center href for neighbourhood scope', () => {
      expect(buildCenterEntityHref('neighbourhood', 'sol', 'alpha-centauri')).toBe(
        '/neighbourhood?center=alpha-centauri&focus=alpha-centauri',
      );
    });

    it('builds center href for system scope', () => {
      expect(buildCenterEntityHref('system', 'sol', 'earth')).toBe(
        '/system/sol?center=earth&focus=earth',
      );
    });

    it('builds center href for planet scope', () => {
      expect(buildCenterEntityHref('planet', 'jupiter', 'europa')).toBe(
        '/planet/jupiter?center=europa&focus=europa',
      );
    });

    it('filters layer and layer:* tokens out of select while preserving route, q, and non-layer select tokens', () => {
      expect(
        buildCenterEntityHref(
          'neighbourhood',
          'sol',
          'alpha-centauri',
          '?focus=vega&x=1&y=2&z=3&layer=project-hail-mary&select=layer:project-hail-mary&route=sol,tau-ceti&q=alpha',
        ),
      ).toBe(
        '/neighbourhood?center=alpha-centauri&focus=alpha-centauri&route=sol,tau-ceti&q=alpha',
      );

      expect(
        buildCenterEntityHref(
          'neighbourhood',
          'sol',
          'alpha-centauri',
          '?select=layer:project-hail-mary,tag:habitable-candidate&layer=project-hail-mary',
        ),
      ).toBe(
        '/neighbourhood?center=alpha-centauri&focus=alpha-centauri&select=tag:habitable-candidate',
      );
    });
  });

  describe('filterNonLayerSelectValue', () => {
    it('discards layer:* tokens and joins remaining tokens or returns null', () => {
      expect(filterNonLayerSelectValue('layer:project-hail-mary')).toBeNull();
      expect(filterNonLayerSelectValue('   ')).toBeNull();
      expect(filterNonLayerSelectValue('layer:project-hail-mary,tag:habitable-candidate')).toBe(
        'tag:habitable-candidate',
      );
      expect(filterNonLayerSelectValue('sol, layer:halo, tag:jwst')).toBe('sol,tag:jwst');
    });
  });
});
