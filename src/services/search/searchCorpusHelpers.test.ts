import { describe, expect, it } from 'vitest';
import {
  findFocusedEntryInCorpus,
  getOrBuildCorpusIndex,
  isArtificialSpacecraftEntry,
  isChildOfHostSystem,
  resolveEntityKind,
  resolveEntryCategory,
  resolveResultDisplayTitle,
  resolveResultSystemTitle,
  resolveReticleType,
  resolveStructureSearchTargetView,
} from './searchCorpusHelpers';
import {
  appendExtraEntriesToCorpus,
  mergeActiveStarsIntoCorpus,
} from '../details/activeStarsCorpus';
import type { CompactSearchEntry } from '../../utils/compactDataTypes';
import { SAMPLE_CORPUS } from '../../../tests/fixtures/searchFixtures';

const corpusEntryAt = (index: number): CompactSearchEntry => {
  const entry = SAMPLE_CORPUS[index];
  if (!entry) throw new Error(`Missing SAMPLE_CORPUS[${index}]`);
  return entry;
};

describe('searchCorpusHelpers', () => {
  it('maps CompactSearchEntry kind codes to categories and entity kinds', () => {
    expect(resolveEntryCategory(corpusEntryAt(0))).toBe('stars');
    expect(resolveEntityKind(corpusEntryAt(0))).toBe('star-system');

    expect(resolveEntryCategory(corpusEntryAt(3))).toBe('planets');
    expect(resolveEntityKind(corpusEntryAt(3))).toBe('planet');

    expect(resolveEntryCategory(corpusEntryAt(5))).toBe('planets');
    expect(resolveEntityKind(corpusEntryAt(5))).toBe('moon');

    expect(resolveEntryCategory(corpusEntryAt(6))).toBe('planets');
    expect(resolveEntityKind(corpusEntryAt(6))).toBe('dwarf-planet');

    expect(resolveEntryCategory(corpusEntryAt(7))).toBe('structures');
    expect(resolveEntityKind(corpusEntryAt(7))).toBe('galactic-structure');

    expect(resolveEntryCategory(corpusEntryAt(8))).toBe('minor-bodies');
    expect(resolveEntityKind(corpusEntryAt(8))).toBe('minor-body');

    expect(resolveEntryCategory(corpusEntryAt(9))).toBe('layers');
    expect(resolveEntityKind(corpusEntryAt(9))).toBe('fictional-entry');

    const parentLayerEntry: CompactSearchEntry = {
      i: 'canon-project-hail-mary',
      k: 7,
      n: 'Project Hail Mary',
      w: 'canon-project-hail-mary',
    };
    expect(resolveEntryCategory(parentLayerEntry)).toBe('layers');
    expect(resolveEntityKind(parentLayerEntry)).toBe('layer');
  });

  it('evaluates host/child relationships and artificial spacecraft predicates', () => {
    expect(isChildOfHostSystem('earth', 'sol')).toBe(true);
    expect(isChildOfHostSystem('sol', 'sol')).toBe(false);
    expect(isChildOfHostSystem('phm:tau-ceti', 'tau-ceti')).toBe(false);
    expect(isChildOfHostSystem('earth', undefined)).toBe(false);

    expect(
      isArtificialSpacecraftEntry({
        i: 'voyager-1',
        k: 6,
        n: 'Voyager 1',
        u: 'construct',
      }),
    ).toBe(true);
    expect(
      isArtificialSpacecraftEntry({
        i: 'custom-probe',
        k: 6,
        n: 'Custom Probe',
        a: 'customprobe spacecraft',
      }),
    ).toBe(true);
    expect(isArtificialSpacecraftEntry({ i: '433-eros', k: 6, n: '433 Eros' })).toBe(false);
  });

  it('resolves display titles and parent system titles', () => {
    expect(resolveResultDisplayTitle({ i: 'sol', n: '  Sol  ' })).toBe('Sol');
    expect(resolveResultDisplayTitle({ i: 'fallback-id', n: '   ' })).toBe('fallback-id');

    const sysMap = new Map<string, string>([['sol', 'Sol']]);
    expect(resolveResultSystemTitle({ i: 'earth', k: 2, n: 'Earth', s: 'sol' }, sysMap)).toBe('Sol');
    expect(resolveResultSystemTitle({ i: 'sol', n: 'Sol' }, sysMap)).toBeUndefined();
  });

  it('resolves reticle classification types with overrides', () => {
    expect(resolveReticleType({ i: 's1', n: 'WD', u: 'white-dwarf', m: [11, 'DA2', 0] })).toBe('white-dwarf');
    expect(resolveReticleType({ i: 's2', n: 'BD', u: 'brown-dwarf', m: [16, 'T8', 0] })).toBe('brown-dwarf');
    expect(resolveReticleType({ i: 's3', n: 'PSR', u: 'neutron-star', m: [20, 'PSR', 0] })).toBe('neutron-star');
    expect(resolveReticleType({ i: 'jupiter', k: 2, n: 'Jupiter', u: 'gas-giant' })).toBe('gas-giant');
    expect(resolveReticleType({ i: 'neptune', k: 2, n: 'Neptune', u: 'ice-giant' })).toBe('ice-giant');
    expect(resolveReticleType({ i: 'snr-crab', k: 5, n: 'Crab Remnant', u: 'hazard' })).toBe('hazard');
    expect(resolveReticleType({ i: 'voyager-1', k: 6, n: 'Voyager 1', u: 'construct' })).toBe('construct');
    expect(resolveReticleType({ i: '433-eros', k: 6, n: '433 Eros' })).toBe('terrestrial');
    expect(
      resolveReticleType({ i: 'phm:tau-ceti', k: 7, n: 'Tau Ceti', s: 'tau-ceti' }),
    ).toBe('stellar-system');
  });

  it('finds focused entries in corpus with WeakMap indexing', () => {
    expect(findFocusedEntryInCorpus('   ', SAMPLE_CORPUS)).toBeUndefined();
    expect(findFocusedEntryInCorpus('tau-ceti', [])).toBeUndefined();

    const tau = findFocusedEntryInCorpus('tau-ceti', SAMPLE_CORPUS);
    expect(tau?.i).toBe('gaia-2452378776434477184');

    const planet = findFocusedEntryInCorpus('tau-ceti-e', SAMPLE_CORPUS);
    expect(planet?.n).toBe('tau Ceti e');

    const segmentMatch = findFocusedEntryInCorpus('astrophage-destination', SAMPLE_CORPUS);
    expect(segmentMatch).toBeDefined();
  });

  it('incrementally indexes merged corpus extras on top of base corpus index', () => {
    const baseIndex = getOrBuildCorpusIndex(SAMPLE_CORPUS);
    const merged = mergeActiveStarsIntoCorpus(SAMPLE_CORPUS, [
      {
        id: 'streamed-star-1',
        name: 'Streamed Star 1',
        x: 10,
        y: 20,
        z: 30,
        dist: 37.4,
        mag: 6.0,
        absmag: 5.0,
        spect: 'G2V',
        starCount: 1,
        planetCount: 0,
        hasHabitableCandidate: false,
        sectorId: 'sector_1_2_3',
      },
    ]);

    const mergedIndex = getOrBuildCorpusIndex(merged);
    expect(mergedIndex).not.toBe(baseIndex);
    expect(mergedIndex.base).toBe(baseIndex);
    expect(mergedIndex.idMap.get('streamed-star-1')?.n).toBe('Streamed Star 1');
    expect(mergedIndex.base?.idMap.get('sol')?.i).toBe('sol');
    expect(findFocusedEntryInCorpus('streamed-star-1', merged)?.i).toBe('streamed-star-1');
    expect(findFocusedEntryInCorpus('sol', merged)?.i).toBe('sol');
  });

  it('indexes non-star entries in parts.extras while preserving star-preferred tie-breaking across base and extras', () => {
    const extras: CompactSearchEntry[] = [
      {
        i: 'sagittarius-a-star',
        k: 5,
        n: 'Sagittarius A* (Galactic Center)',
        p: [0, 0, -8178],
        V: 'g',
      },
      {
        i: 'kepler-186-f',
        k: 2,
        n: 'Kepler-186 f',
        s: 'kepler-186',
      },
      {
        i: 'voyager-2',
        k: 6,
        n: 'Voyager 2',
        s: 'sol',
      },
      {
        i: 'tau-ceti',
        k: 5,
        n: 'Tau Ceti Cloud (Astrophage Destination)',
        p: [10, 0, 0],
      },
      {
        i: 'vega-station',
        k: 5,
        n: 'Vega Station (Vega)',
        p: [20, 0, 0],
      },
      {
        i: 'vega-star',
        k: 1,
        n: 'Vega',
        p: [7.68, 0, 0],
      },
      {
        i: 'star-first-id',
        k: 1,
        n: 'Altair (Altair Prime)',
        p: [5.13, 0, 0],
      },
      {
        i: 'star-first-id',
        k: 2,
        n: 'Altair (Altair Prime)',
        s: 'star-first-id',
      },
    ];

    const merged = appendExtraEntriesToCorpus(SAMPLE_CORPUS, extras);

    expect(findFocusedEntryInCorpus('sagittarius-a-star', merged)?.i).toBe('sagittarius-a-star');
    expect(findFocusedEntryInCorpus('galactic-center', merged)?.i).toBe('sagittarius-a-star');
    expect(findFocusedEntryInCorpus('kepler-186-f', merged)?.i).toBe('kepler-186-f');
    expect(findFocusedEntryInCorpus('voyager-2', merged)?.i).toBe('voyager-2');

    expect(findFocusedEntryInCorpus('tau-ceti', merged)?.i).toBe('gaia-2452378776434477184');
    expect(findFocusedEntryInCorpus('vega', merged)?.i).toBe('vega-star');
    expect(findFocusedEntryInCorpus('altair-prime', merged)?.k).toBe(1);
  });

  it('resolves structure target view from V="g" or distance > 500 pc cutoff', () => {
    expect(resolveStructureSearchTargetView({ i: 'sgr-a', k: 5, n: 'Sagittarius A*', V: 'g' })).toBe('galaxy');
    expect(
      resolveStructureSearchTargetView({
        i: 'carina',
        k: 5,
        n: 'Carina Nebula',
        p: [0, 0, -2300],
      }),
    ).toBe('galaxy');
    expect(
      resolveStructureSearchTargetView({
        i: 'boundary-over',
        k: 5,
        n: 'Boundary Over',
        p: [300, 400, 1],
      }),
    ).toBe('galaxy');
    expect(
      resolveStructureSearchTargetView({
        i: 'boundary-exact',
        k: 5,
        n: 'Boundary Exact',
        p: [300, 400, 0],
      }),
    ).toBe('neighbourhood');
    expect(
      resolveStructureSearchTargetView({
        i: 'local-bubble',
        k: 5,
        n: 'Local Bubble',
        p: [10, 20, 30],
      }),
    ).toBe('neighbourhood');
    expect(resolveStructureSearchTargetView({ i: 'no-coords', k: 5, n: 'No Coords' })).toBe('neighbourhood');
  });
});
