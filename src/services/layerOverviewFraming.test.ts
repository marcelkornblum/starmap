import { describe, expect, it } from 'vitest';
import { SOL_REFERENCE_TARGET } from '../config/referenceTargets';
import type { DatasetLayerManifest } from '../types/datasetLayers';
import type { CompactSearchEntry } from '../utils/compactDataTypes';
import { computeEarthSkyFraming } from '../utils/earthSkyFraming';
import {
  buildLayerOverviewFramingItems,
  resolveLayerOverviewFramingAction,
  toDiscoverOverviewScaleHref,
} from './layerOverviewFraming';

const TEST_CORPUS: readonly CompactSearchEntry[] = [
  {
    i: 'sol',
    k: 1,
    n: 'Sol',
    p: [0, 0, 0],
    z: 1,
  },
  {
    i: 'earth',
    k: 2,
    n: 'Earth',
    s: 'sol',
    z: 1,
  },
  {
    i: 'mars',
    k: 2,
    n: 'Mars',
    s: 'sol',
    z: 1,
  },
  {
    i: 'jupiter',
    k: 2,
    n: 'Jupiter',
    s: 'sol',
    z: 1,
  },
  {
    i: 'io',
    k: 3,
    n: 'Io',
    s: 'sol',
    z: 1,
  },
  {
    i: 'europa',
    k: 3,
    n: 'Europa',
    s: 'sol',
    z: 1,
  },
  {
    i: 'gaia-2452378776434477184',
    k: 1,
    n: 'Tau Ceti',
    p: [-1.03, 0.13, -3.5],
  },
  {
    i: 'gaia-5853498713190525696',
    k: 1,
    n: 'Alpha Centauri',
    p: [0.95, -0.93, -0.02],
  },
  {
    i: 'gaia-5164707970261890560',
    k: 1,
    n: 'Epsilon Eridani',
    p: [-2.07, -0.59, -2.39],
  },
];

describe('layerOverviewFraming', () => {
  describe('toDiscoverOverviewScaleHref', () => {
    it('strips center, focus, and hash fragments and converts /system/<slug> to /discover/system/<slug> with overview layer params', () => {
      const result = toDiscoverOverviewScaleHref(
        '/system/sol?center=mars&focus=mars#fragment',
        'overlay-solar-tour',
      );
      expect(result).toBe(
        '/discover/system/sol?select=layer:solar-tour&layer=solar-tour',
      );
    });

    it('strips center and focus and converts /planet/<slug> to /discover/planet/<slug> with overview layer params', () => {
      const result = toDiscoverOverviewScaleHref(
        '/planet/jupiter?center=europa&focus=europa',
        'canon-galilean-moons',
      );
      expect(result).toBe(
        '/discover/planet/jupiter?select=layer:galilean-moons&layer=galilean-moons',
      );
    });
  });

  describe('resolveLayerOverviewFramingAction', () => {
    it('frames multi-system interstellar layers in neighbourhood view with finite target, positive distance, and safeRect compensation', () => {
      const layer: DatasetLayerManifest = {
        layerId: 'overlay-interstellar-neighbours',
        title: 'Interstellar Neighbours',
        kind: 'scientific-overlay',
        description: 'Nearby star systems',
        version: 1,
        entries: {
          'gaia-2452378776434477184': {
            targetId: 'gaia-2452378776434477184',
            targetType: 'system',
            systemId: 'gaia-2452378776434477184',
            text: 'Tau Ceti system',
            order: 1,
          },
          'gaia-5853498713190525696': {
            targetId: 'gaia-5853498713190525696',
            targetType: 'system',
            systemId: 'gaia-5853498713190525696',
            text: 'Alpha Centauri system',
            order: 2,
          },
          'gaia-5164707970261890560': {
            targetId: 'gaia-5164707970261890560',
            targetType: 'system',
            systemId: 'gaia-5164707970261890560',
            text: 'Epsilon Eridani system',
            order: 3,
          },
        },
      };

      const fullViewportAction = resolveLayerOverviewFramingAction(layer, TEST_CORPUS, {
        viewportWidth: 1440,
        viewportHeight: 900,
      });
      const safeRectAction = resolveLayerOverviewFramingAction(layer, TEST_CORPUS, {
        viewportWidth: 1440,
        viewportHeight: 900,
        minDistance: 1,
        safeRect: {
          top: 72,
          right: 0,
          bottom: 0,
          left: 520,
          width: 920,
          height: 828,
          bypass: false,
        },
      });

      expect(fullViewportAction.kind).toBe('frame-neighbourhood');
      expect(safeRectAction.kind).toBe('frame-neighbourhood');

      if (
        fullViewportAction.kind === 'frame-neighbourhood' &&
        safeRectAction.kind === 'frame-neighbourhood'
      ) {
        expect(fullViewportAction.target.every(Number.isFinite)).toBe(true);
        expect(fullViewportAction.distance).toBeGreaterThan(0);
        expect(safeRectAction.target.every(Number.isFinite)).toBe(true);
        expect(safeRectAction.distance).toBeGreaterThan(0);
        expect(safeRectAction.matchCount).toBe(3);

        const uncompensatedSmallMin = resolveLayerOverviewFramingAction(layer, TEST_CORPUS, {
          viewportWidth: 1440,
          viewportHeight: 900,
          minDistance: 1,
        });
        expect(uncompensatedSmallMin.kind).toBe('frame-neighbourhood');
        if (uncompensatedSmallMin.kind === 'frame-neighbourhood') {
          expect(safeRectAction.distance).toBeGreaterThan(uncompensatedSmallMin.distance);
        }
      }
    });

    it('returns enter-scale system overview href without focus, center, or itemSlug for a single-system Solar System planetary tour', () => {
      const layer: DatasetLayerManifest = {
        layerId: 'overlay-terrestrial-tour',
        title: 'Terrestrial Worlds',
        kind: 'scientific-overlay',
        description: 'Rocky worlds of Sol',
        version: 1,
        entries: {
          earth: {
            targetId: 'earth',
            targetType: 'planet',
            systemId: SOL_REFERENCE_TARGET.id,
            text: 'Home planet',
            order: 1,
          },
          mars: {
            targetId: 'mars',
            targetType: 'planet',
            systemId: SOL_REFERENCE_TARGET.id,
            text: 'Fourth planet',
            order: 2,
          },
        },
      };

      const action = resolveLayerOverviewFramingAction(layer, TEST_CORPUS);
      expect(action).toEqual({
        kind: 'enter-scale',
        targetScope: 'system',
        targetId: 'sol',
        href: '/discover/system/sol?select=layer:terrestrial-tour&layer=terrestrial-tour',
      });
    });

    it('returns enter-scale planet overview href for a single-planet moon tour', () => {
      const layer: DatasetLayerManifest = {
        layerId: 'overlay-galilean-moons',
        title: 'Galilean Moons',
        kind: 'scientific-overlay',
        description: 'Moons orbiting Jupiter',
        version: 1,
        entries: {
          io: {
            targetId: 'io',
            targetType: 'moon',
            systemId: SOL_REFERENCE_TARGET.id,
            parentBodyId: 'jupiter',
            text: 'Volcanic moon',
            order: 1,
          },
          europa: {
            targetId: 'europa',
            targetType: 'moon',
            systemId: SOL_REFERENCE_TARGET.id,
            parentBodyId: 'jupiter',
            text: 'Icy ocean moon',
            order: 2,
          },
        },
      };

      const action = resolveLayerOverviewFramingAction(layer, TEST_CORPUS);
      expect(action).toEqual({
        kind: 'enter-scale',
        targetScope: 'planet',
        targetId: 'jupiter',
        href: '/discover/planet/jupiter?select=layer:galilean-moons&layer=galilean-moons',
      });
    });

    it('strips center and focus from a single Solar System body so enter-scale stays in overview mode', () => {
      const singlePlanetLayer: DatasetLayerManifest = {
        layerId: 'overlay-red-planet',
        title: 'Red Planet',
        kind: 'scientific-overlay',
        description: 'Single planet focus',
        version: 1,
        entries: {
          mars: {
            targetId: 'mars',
            targetType: 'planet',
            systemId: SOL_REFERENCE_TARGET.id,
            text: 'Fourth planet',
          },
        },
      };

      const planetAction = resolveLayerOverviewFramingAction(singlePlanetLayer, TEST_CORPUS);
      expect(planetAction).toEqual({
        kind: 'enter-scale',
        targetScope: 'system',
        targetId: 'mars',
        href: '/discover/system/sol?select=layer:red-planet&layer=red-planet',
      });

      const singleMoonLayer: DatasetLayerManifest = {
        layerId: 'overlay-ocean-moon',
        title: 'Ocean Moon',
        kind: 'scientific-overlay',
        description: 'Single moon focus',
        version: 1,
        entries: {
          europa: {
            targetId: 'europa',
            targetType: 'moon',
            systemId: SOL_REFERENCE_TARGET.id,
            parentBodyId: 'jupiter',
            text: 'Subsurface ocean',
          },
        },
      };

      const moonAction = resolveLayerOverviewFramingAction(singleMoonLayer, TEST_CORPUS);
      expect(moonAction).toEqual({
        kind: 'enter-scale',
        targetScope: 'planet',
        targetId: 'europa',
        href: '/discover/planet/jupiter?select=layer:ocean-moon&layer=ocean-moon',
      });
    });

    it('returns none when layer entries have zero resolvable positions', () => {
      const unpositionedLayer: DatasetLayerManifest = {
        layerId: 'custom-unpositioned',
        title: 'Unpositioned Targets',
        kind: 'custom-user',
        description: 'Targets missing from corpus',
        version: 1,
        entries: {
          'unknown-star-1': {
            targetId: 'unknown-star-1',
            targetType: 'system',
            systemId: 'unknown-star-1',
            text: 'No coordinates available',
          },
          'unknown-planet-2': {
            targetId: 'unknown-planet-2',
            targetType: 'planet',
            systemId: 'unknown-star-2',
            text: 'Still no coordinates',
          },
        },
      };

      expect(resolveLayerOverviewFramingAction(unpositionedLayer, TEST_CORPUS)).toEqual({
        kind: 'none',
      });
    });

    it('uses computeEarthSkyFraming with deduplicated positions when overviewCamera.mode is earth-sky', () => {
      const layer: DatasetLayerManifest = {
        layerId: 'overlay-earth-sky-constellation',
        title: 'Earth Sky Constellation',
        kind: 'scientific-overlay',
        description: 'Stars viewed outward from Earth',
        version: 1,
        overviewCamera: { mode: 'earth-sky' },
        entries: {
          'tau-ceti-1': {
            targetId: 'gaia-2452378776434477184',
            targetType: 'system',
            systemId: 'gaia-2452378776434477184',
            text: 'Tau Ceti stop 1',
            order: 1,
          },
          'tau-ceti-2': {
            targetId: 'fictional:tau-ceti-b',
            targetType: 'planet',
            systemId: 'gaia-2452378776434477184',
            text: 'Co-located planet in Tau Ceti',
            order: 2,
          },
          'epsilon-eridani': {
            targetId: 'gaia-5164707970261890560',
            targetType: 'system',
            systemId: 'gaia-5164707970261890560',
            text: 'Epsilon Eridani stop 3',
            order: 3,
          },
        },
      };

      const options = {
        viewportWidth: 1280,
        viewportHeight: 720,
        maxDistance: 80,
        safeRect: {
          top: 64,
          right: 0,
          bottom: 0,
          left: 400,
          width: 880,
          height: 656,
          bypass: false,
        },
      };

      const action = resolveLayerOverviewFramingAction(layer, TEST_CORPUS, options);
      const expected = computeEarthSkyFraming(
        [
          [-1.03, 0.13, -3.5],
          [-2.07, -0.59, -2.39],
        ],
        options,
      );

      expect(expected).not.toBeNull();
      expect(action).toEqual({
        kind: 'frame-neighbourhood',
        target: expected!.target,
        distance: expected!.distance,
        direction: expected!.direction,
        up: expected!.up,
        unlockOrthographic: true,
        matchCount: 2,
      });
    });

    it('falls back cleanly to standard frame-neighbourhood action when earth-sky framing returns null', () => {
      const localCorpus: readonly CompactSearchEntry[] = [
        { i: 'sol', k: 1, n: 'Sol', p: [0, 0, 0], z: 1 },
        { i: 'antipode-a', k: 1, n: 'Antipode A', p: [5, 0, 0] },
        { i: 'antipode-b', k: 1, n: 'Antipode B', p: [-5, 0, 0] },
      ];
      const antipodalLayer: DatasetLayerManifest = {
        layerId: 'overlay-antipodal',
        title: 'Antipodal Stars',
        kind: 'scientific-overlay',
        description: 'Zero angular mean vector',
        version: 1,
        overviewCamera: { mode: 'earth-sky' },
        entries: {
          'antipode-a': {
            targetId: 'antipode-a',
            targetType: 'system',
            systemId: 'antipode-a',
            text: 'East',
            order: 1,
          },
          'antipode-b': {
            targetId: 'antipode-b',
            targetType: 'system',
            systemId: 'antipode-b',
            text: 'West',
            order: 2,
          },
        },
      };

      const action = resolveLayerOverviewFramingAction(antipodalLayer, localCorpus);
      expect(action.kind).toBe('frame-neighbourhood');
      if (action.kind === 'frame-neighbourhood') {
        expect(action.direction).toBeUndefined();
        expect(action.up).toBeUndefined();
        expect(action.unlockOrthographic).toBeUndefined();
        expect(action.matchCount).toBe(2);
      }
    });

    it('preserves enter-scale action for single-system layers even when overviewCamera.mode is earth-sky', () => {
      const solarLayer: DatasetLayerManifest = {
        layerId: 'overlay-earth-sky-solar',
        title: 'Solar Tour',
        kind: 'scientific-overlay',
        description: 'Single-system tour',
        version: 1,
        overviewCamera: { mode: 'earth-sky' },
        entries: {
          earth: {
            targetId: 'earth',
            targetType: 'planet',
            systemId: SOL_REFERENCE_TARGET.id,
            text: 'Earth',
            order: 1,
          },
          mars: {
            targetId: 'mars',
            targetType: 'planet',
            systemId: SOL_REFERENCE_TARGET.id,
            text: 'Mars',
            order: 2,
          },
        },
      };

      expect(resolveLayerOverviewFramingAction(solarLayer, TEST_CORPUS)).toEqual({
        kind: 'enter-scale',
        targetScope: 'system',
        targetId: 'sol',
        href: '/discover/system/sol?select=layer:earth-sky-solar&layer=earth-sky-solar',
      });
    });
  });

  describe('buildLayerOverviewFramingItems', () => {
    it('falls back to systemId position for child entries without p and derives categories from targetType when unmatched', () => {
      const layer: DatasetLayerManifest = {
        layerId: 'canon-mixed',
        title: 'Mixed Canon',
        kind: 'fictional-canon',
        description: 'Mixed entries',
        version: 1,
        entries: {
          'fictional:tau-ceti-e-base': {
            targetId: 'fictional:tau-ceti-e-base',
            targetType: 'planet',
            systemId: 'gaia-2452378776434477184',
            text: 'Fictional colony',
            order: 1,
          },
          'unknown-structure': {
            targetId: 'unknown-structure',
            targetType: 'structure',
            systemId: 'unknown-structure',
            text: 'Unmatched structure',
            order: 2,
          },
        },
      };

      const items = buildLayerOverviewFramingItems(layer, TEST_CORPUS);
      expect(items).toEqual([
        {
          id: 'tau-ceti-e-base',
          category: 'planets',
          entityKind: 'planet',
          href: '/system/tau-ceti?center=tau-ceti-e-base&focus=tau-ceti-e-base',
          position: [-1.03, 0.13, -3.5],
          isSolarSystem: false,
          systemId: 'gaia-2452378776434477184',
          parentBodyId: undefined,
        },
        {
          id: 'unknown-structure',
          category: 'structures',
          entityKind: 'structure',
          href: '/neighbourhood?center=unknown-structure&focus=unknown-structure',
          position: undefined,
          isSolarSystem: false,
          systemId: 'unknown-structure',
          parentBodyId: undefined,
        },
      ]);
    });

    it('preserves planets category and host star position for an unindexed moon entry with an indexed host star', () => {
      const layer: DatasetLayerManifest = {
        layerId: 'canon-moon',
        title: 'Exomoon Outpost',
        kind: 'fictional-canon',
        description: 'Unindexed moon orbiting an indexed host star',
        version: 1,
        entries: {
          'fictional:pandora': {
            targetId: 'fictional:pandora',
            targetType: 'moon',
            systemId: 'gaia-5853498713190525696',
            parentBodyId: 'polyphemus',
            text: 'Forested exomoon',
            order: 1,
          },
        },
      };

      const items = buildLayerOverviewFramingItems(layer, TEST_CORPUS);
      expect(items).toEqual([
        {
          id: 'pandora',
          category: 'planets',
          entityKind: 'moon',
          href: '/planet/polyphemus?center=pandora&focus=pandora',
          position: [0.95, -0.93, -0.02],
          isSolarSystem: false,
          systemId: 'gaia-5853498713190525696',
          parentBodyId: 'polyphemus',
        },
      ]);
    });

    it('marks an unindexed Sol child as isSolarSystem when its host systemEntry has z === 1', () => {
      const localCorpus: readonly CompactSearchEntry[] = [
        {
          i: 'sol-barycentre',
          k: 1,
          n: 'Sol Barycentre',
          p: [0, 0, 0],
          z: 1,
        },
      ];
      const layer: DatasetLayerManifest = {
        layerId: 'custom-sol-child',
        title: 'Unindexed Sol Child',
        kind: 'custom-user',
        description: 'Child body under a z === 1 host system entry',
        version: 1,
        entries: {
          'unindexed-sol-station': {
            targetId: 'unindexed-sol-station',
            targetType: 'planet',
            systemId: 'sol-barycentre',
            text: 'Unindexed Solar System child',
            order: 1,
          },
        },
      };

      const items = buildLayerOverviewFramingItems(layer, localCorpus);
      expect(items).toEqual([
        {
          id: 'unindexed-sol-station',
          category: 'planets',
          entityKind: 'planet',
          href: '/system/sol-barycentre?center=unindexed-sol-station&focus=unindexed-sol-station',
          position: [0, 0, 0],
          isSolarSystem: true,
          systemId: 'sol-barycentre',
          parentBodyId: undefined,
        },
      ]);
    });

    it('falls back to resolvedName when resolving consolidated multi-star system positions and hrefs', () => {
      const consolidatedCorpus: readonly CompactSearchEntry[] = [
        {
          i: 'hip-71683',
          k: 1,
          n: 'Alpha Centauri',
          p: [0.95, -0.93, -0.02],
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
            targetId: 'gaia-5853498713190525696',
            targetType: 'system',
            systemId: 'gaia-5853498713190525696',
            resolvedName: 'Alpha Centauri',
            text: 'Nearest stellar system',
            order: 1,
          },
        },
      };

      const items = buildLayerOverviewFramingItems(layer, consolidatedCorpus);
      expect(items).toEqual([
        {
          id: 'gaia-5853498713190525696',
          category: 'stars',
          entityKind: 'star-system',
          href: '/neighbourhood?center=alpha-centauri&focus=hip-71683',
          position: [0.95, -0.93, -0.02],
          isSolarSystem: false,
          systemId: 'gaia-5853498713190525696',
          parentBodyId: undefined,
        },
      ]);
    });
  });
});
