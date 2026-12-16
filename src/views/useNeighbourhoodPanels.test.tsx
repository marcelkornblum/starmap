import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { renderHook, act, waitFor } from '@testing-library/react';
import {
  useNeighbourhoodPanels,
  stripFocusFromSearch,
  type UseNeighbourhoodPanelsParams,
} from './useNeighbourhoodPanels';
import {
  clearDetailsRepositoryCache,
  seedDetailRecord,
  seedSummaryNode,
} from '../data/detailsRepository';
import * as ismOverlayRepository from '../data/ismOverlayRepository';
import type { SystemManifest, SystemSummaryNode } from '../types/astro';
import type { DatasetLayerManifest } from '../types/datasetLayers';
import type { IsmStructuresOverlay } from '../types/ismOverlay';
import type { GalacticInstrumentApertureResult } from '../services/details/detailsNavigationTypes';

const TAU_CETI_FIXTURE: SystemManifest = {
  id: 'gaia-2452378776434477184',
  name: 'Tau Ceti',
  x: 3.156,
  y: 1.54,
  z: -1.003,
  dist: 3.65,
  sectorId: 'sector_+000_+000_-025',
  stars: [
    {
      id: '2452378776434477184-A',
      name: 'Tau Ceti',
      componentDesignation: 'A',
      spectralType: 'G8V',
      mag: 3.5,
      absmag: 5.68,
      massMsun: 0.783,
      radiusRsun: 0.793,
      luminosityLsun: 0.52,
      effectiveTempK: 5344,
    },
  ],
  planets: [
    {
      id: 'tau-ceti-e',
      name: 'Tau Ceti e',
      letter: 'e',
      massMearth: 3.93,
      radiusRearth: 1.81,
      equilibriumTempK: 282,
      surfaceGravityG: 1.2,
      composition: 'super-earth',
      isHabitableCandidate: true,
      orbit: {
        semiMajorAxis: 0.538,
        periodDays: 162.87,
        eccentricity: 0.18,
        inclination: 0,
        ascendingNode: 0,
        argumentOfPeriapsis: 22.3,
        meanAnomaly: 0,
      },
    },
  ],
};

const TAU_CETI_SUMMARY: SystemSummaryNode = {
  id: 'tau-ceti',
  name: 'Tau Ceti',
  x: 3.156,
  y: 1.54,
  z: -1.003,
  dist: 3.65,
  mag: 3.5,
  absmag: 5.68,
  spect: 'G8V',
  starCount: 1,
  planetCount: 1,
  hasHabitableCandidate: true,
  sectorId: 'sector_+000_+000_-025',
};

const dummyAperture: GalacticInstrumentApertureResult = {
  centerId: 'sol',
  centerName: 'Sol',
  centerCoordinatesPc: [0, 0, 0],
  rawAperturePc: 50,
  apertureRadiusPc: 50,
  apertureRadiusLy: 163,
  apertureIds: new Set<string>(),
  systemsById: new Map(),
};

describe('useNeighbourhoodPanels', () => {
  beforeEach(() => {
    clearDetailsRepositoryCache();
    ismOverlayRepository.clearIsmOverlayRepositoryCache();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    ismOverlayRepository.clearIsmOverlayRepositoryCache();
  });

  const baseParams: UseNeighbourhoodPanelsParams = {
    focusedEntity: null,
    apertureCorpus: [],
    targetSystemId: '',
    urlFocusSlug: null,
    hasExplicitFocus: false,
    pathname: '/neighbourhood',
    search: '',
    activeCorpus: [],
    loadedLayers: [],
    layerParam: null,
    cameraState: {},
    centerEntity: null,
    selectedEntities: [],
    instrumentAperture: dummyAperture,
  };

  it('computes empty panels safely when no entity is focused', async () => {
    let hookResult!: ReturnType<typeof renderHook<ReturnType<typeof useNeighbourhoodPanels>, unknown>>;
    await act(async () => {
      hookResult = renderHook(() => useNeighbourhoodPanels(baseParams));
    });

    expect(hookResult.result.current.focusedDetails).toBeNull();
    expect(hookResult.result.current.focusedPreview).toBeNull();
    expect(hookResult.result.current.neighbourhoodBodies.systems).toEqual([]);
    expect(hookResult.result.current.activeJourney).toBeNull();
    expect(hookResult.result.current.orbitalSchematic).toBeNull();
    expect(hookResult.result.current.activeLayerCard).toBeNull();
  });

  it('resolves focusedDetails and preview when system is focused and cached', async () => {
    seedDetailRecord('tau-ceti', { kind: 'system', record: TAU_CETI_FIXTURE });
    seedSummaryNode('tau-ceti', TAU_CETI_SUMMARY);

    let hookResult!: ReturnType<typeof renderHook<ReturnType<typeof useNeighbourhoodPanels>, unknown>>;
    await act(async () => {
      hookResult = renderHook(() =>
        useNeighbourhoodPanels({
          ...baseParams,
          targetSystemId: 'tau-ceti',
          focusedEntity: {
            id: 'tau-ceti',
            name: 'Tau Ceti',
            classification: 'stellar-system',
            position: [3.156, 1.54, -1.003],
          },
          hasExplicitFocus: true,
        }),
      );
    });

    expect(hookResult.result.current.focusedDetails).toBeTruthy();
    expect(hookResult.result.current.focusedDetails?.id).toBe('tau-ceti');
    expect(hookResult.result.current.focusedPreview).toBeTruthy();
    expect(hookResult.result.current.minimapOrientation).toBeTruthy();
  });

  it('builds activeJourney when route query is supplied', async () => {
    let hookResult!: ReturnType<typeof renderHook<ReturnType<typeof useNeighbourhoodPanels>, unknown>>;
    await act(async () => {
      hookResult = renderHook(() =>
        useNeighbourhoodPanels({
          ...baseParams,
          route: 'sol,tau-ceti',
        }),
      );
    });

    expect(hookResult.result.current.routeStops).toEqual(['sol', 'tau-ceti']);
    expect(hookResult.result.current.activeJourney).toBeTruthy();
    expect(hookResult.result.current.activeJourney?.steps.length).toBe(1);
  });

  it('short-circuits route parsing in O(1) when route and search.includes("route=") are absent', async () => {
    let hookResult!: ReturnType<typeof renderHook<ReturnType<typeof useNeighbourhoodPanels>, unknown>>;
    await act(async () => {
      hookResult = renderHook(() =>
        useNeighbourhoodPanels({
          ...baseParams,
          route: undefined,
          search: '',
        }),
      );
    });

    expect(hookResult.result.current.routeStops).toBeNull();
    expect(hookResult.result.current.activeJourney).toBeNull();
  });

  it('computes activeLayerCard only on /discover routes and returns null on Map routes', async () => {
    const sampleLayer: DatasetLayerManifest = {
      version: 1,
      layerId: 'canon-project-hail-mary',
      title: 'Hail Mary',
      kind: 'fictional-canon',
      description: 'Project Hail Mary canon.',
      entries: {
        'tau-ceti': {
          targetId: 'tau-ceti',
          targetType: 'system',
          systemId: 'tau-ceti',
          text: 'Destination star system.',
        },
      },
    };

    let mapHook!: ReturnType<typeof renderHook<ReturnType<typeof useNeighbourhoodPanels>, unknown>>;
    await act(async () => {
      mapHook = renderHook(() =>
        useNeighbourhoodPanels({
          ...baseParams,
          pathname: '/neighbourhood',
          search: '?layer=project-hail-mary',
          layerParam: 'project-hail-mary',
          loadedLayers: [sampleLayer],
        }),
      );
    });
    expect(mapHook.result.current.activeLayerCard).toBeNull();

    let discoverHook!: ReturnType<typeof renderHook<ReturnType<typeof useNeighbourhoodPanels>, unknown>>;
    await act(async () => {
      discoverHook = renderHook(() =>
        useNeighbourhoodPanels({
          ...baseParams,
          pathname: '/discover',
          search: '?layer=project-hail-mary',
          layerParam: 'project-hail-mary',
          loadedLayers: [sampleLayer],
        }),
      );
    });
    expect(discoverHook.result.current.activeLayerCard).not.toBeNull();
    expect(discoverHook.result.current.activeLayerCard?.layerId).toBe('canon-project-hail-mary');
  });

  it('lazily loads ISM structures overlay, passes overlapping structures to neighbourhoodBodies, and aborts on unmount', async () => {
    const sampleOverlay: IsmStructuresOverlay = {
      v: 1,
      structures: [
        {
          id: 'ism-test-cloud',
          slug: 'ism-test-cloud',
          name: 'Test Cloud Alpha',
          kind: 'cloud',
          type: 'InterstellarMedium',
          positionPc: [3, 0, 0],
          radiusPc: 2,
          semiAxesPc: [2, 2, 2],
          yawDeg: 0,
          confidence: 'confirmed',
        },
      ],
    };

    let capturedSignal: AbortSignal | undefined;
    const loadSpy = vi
      .spyOn(ismOverlayRepository, 'loadIsmStructuresOverlay')
      .mockImplementation((options) => {
        capturedSignal = options?.signal;
        return Promise.resolve(sampleOverlay);
      });

    const { result, unmount } = renderHook(() => useNeighbourhoodPanels(baseParams));

    expect(loadSpy).toHaveBeenCalledTimes(1);
    expect(capturedSignal).toBeDefined();
    expect(capturedSignal?.aborted).toBe(false);

    await waitFor(() => {
      expect(result.current.neighbourhoodBodies.ismStructures).toHaveLength(1);
    });
    expect(result.current.neighbourhoodBodies.ismStructures?.[0]?.id).toBe('ism-test-cloud');

    unmount();
    expect(capturedSignal?.aborted).toBe(true);
  });

  it('initialises ISM structures synchronously from cached overlay without triggering a redundant fetch', () => {
    const sampleOverlay: IsmStructuresOverlay = {
      v: 1,
      structures: [
        {
          id: 'ism-cached-cavity',
          slug: 'ism-cached-cavity',
          name: 'Test Cavity Cached',
          kind: 'bubble',
          type: 'InterstellarMedium',
          positionPc: [0, 0, 0],
          radiusPc: 50,
          semiAxesPc: [50, 50, 50],
          yawDeg: 0,
          confidence: 'candidate',
        },
      ],
    };

    vi.spyOn(ismOverlayRepository, 'getCachedIsmStructuresOverlay').mockReturnValue(sampleOverlay);
    const loadSpy = vi.spyOn(ismOverlayRepository, 'loadIsmStructuresOverlay');

    const { result } = renderHook(() => useNeighbourhoodPanels(baseParams));

    expect(loadSpy).not.toHaveBeenCalled();
    expect(result.current.neighbourhoodBodies.ismStructures).toHaveLength(1);
    expect(result.current.neighbourhoodBodies.ismStructures?.[0]?.id).toBe('ism-cached-cavity');
  });

  it('ignores AbortError when loadIsmStructuresOverlay rejects on unmount', async () => {
    let rejectLoad!: (reason?: unknown) => void;
    vi.spyOn(ismOverlayRepository, 'loadIsmStructuresOverlay').mockImplementation(
      () =>
        new Promise<IsmStructuresOverlay>((_resolve, reject) => {
          rejectLoad = reject;
        }),
    );

    const { unmount } = renderHook(() => useNeighbourhoodPanels(baseParams));
    unmount();

    await act(async () => {
      rejectLoad(new DOMException('The operation was aborted.', 'AbortError'));
      await Promise.resolve();
    });
  });

  it('re-fetches ISM structures when clearIsmOverlayRepositoryCache() is called via shared useIsmStructuresOverlay', async () => {
    const firstOverlay: IsmStructuresOverlay = {
      v: 1,
      structures: [
        {
          id: 'ism-first-cloud',
          slug: 'ism-first-cloud',
          name: 'First Cloud',
          kind: 'cloud',
          type: 'InterstellarMedium',
          positionPc: [2, 0, 0],
          radiusPc: 2,
          semiAxesPc: [2, 2, 2],
          yawDeg: 0,
          confidence: 'confirmed',
        },
      ],
    };
    const secondOverlay: IsmStructuresOverlay = {
      v: 1,
      structures: [
        {
          id: 'ism-second-cavity',
          slug: 'ism-second-cavity',
          name: 'Second Cavity',
          kind: 'bubble',
          type: 'InterstellarMedium',
          positionPc: [1, 0, 0],
          radiusPc: 20,
          semiAxesPc: [20, 20, 20],
          yawDeg: 0,
          confidence: 'candidate',
        },
      ],
    };

    const loadSpy = vi
      .spyOn(ismOverlayRepository, 'loadIsmStructuresOverlay')
      .mockResolvedValueOnce(firstOverlay)
      .mockResolvedValueOnce(secondOverlay);

    const { result } = renderHook(() => useNeighbourhoodPanels(baseParams));

    await waitFor(() => {
      expect(result.current.neighbourhoodBodies.ismStructures?.[0]?.id).toBe('ism-first-cloud');
    });
    expect(loadSpy).toHaveBeenCalledTimes(1);

    act(() => {
      ismOverlayRepository.clearIsmOverlayRepositoryCache();
    });

    await waitFor(() => {
      expect(result.current.neighbourhoodBodies.ismStructures?.[0]?.id).toBe('ism-second-cavity');
    });
    expect(loadSpy).toHaveBeenCalledTimes(2);
  });

  describe('stripFocusFromSearch', () => {
    it('returns empty string for empty, undefined, or ? search', () => {
      expect(stripFocusFromSearch('')).toBe('');
      expect(stripFocusFromSearch('?')).toBe('');
    });

    it('returns empty string when focus is the sole param', () => {
      expect(stripFocusFromSearch('?focus=sol')).toBe('');
      expect(stripFocusFromSearch('focus=sol')).toBe('');
    });

    it('preserves other params without focus and keeps : and , unencoded', () => {
      expect(stripFocusFromSearch('?select=earth')).toBe('?select=earth');
      expect(stripFocusFromSearch('?select=layer:project-hail-mary,sol&focus=sol')).toBe(
        '?select=layer:project-hail-mary,sol',
      );
    });
  });
});
