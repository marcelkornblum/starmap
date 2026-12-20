import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import React from 'react';
import { render, act } from '@testing-library/react';
import type { SpatialEntityDefinition } from '../entity';
import type { SystemSummaryNode } from '../../../types/astro';
import {
  getDeviceTierBudget,
  registerWebGLGpuTelemetry,
  resetDeviceTierRuntimeState,
  setRuntimeCutoffMultiplier,
} from '../../../services/deviceTierService';
import { useActiveStarsStore } from '../../../stores/useActiveStarsStore';
import { useNeighbourhoodIsmStore } from '../../../stores/useNeighbourhoodIsmStore';

let capturedEntities: SpatialEntityDefinition[] = [];
let capturedViewportProps: {
  minCameraDistance?: number;
  maxCameraDistance?: number;
} = {};
let triggerHydration: ((summaries: readonly SystemSummaryNode[]) => void) | undefined;

vi.mock('../viewport/SpatialViewport', () => ({
  SpatialViewport: ({
    entities,
    children,
    minCameraDistance,
    maxCameraDistance,
  }: {
    entities: SpatialEntityDefinition[];
    children: React.ReactNode;
    minCameraDistance?: number;
    maxCameraDistance?: number;
  }) => {
    capturedEntities = entities;
    capturedViewportProps = { minCameraDistance, maxCameraDistance };
    return <div data-testid="spatial-viewport">{children}</div>;
  },
}));

vi.mock('../entity/SectorPointCloud', () => ({
  SectorPointCloud: ({
    onHydratedSummariesChange,
  }: {
    onHydratedSummariesChange?: (summaries: readonly SystemSummaryNode[]) => void;
  }) => {
    triggerHydration = onHydratedSummariesChange;
    return <div data-testid="sector-point-cloud" />;
  },
}));

vi.mock('../galaxy/NeighbourhoodIsmHullsLayer', () => ({
  NeighbourhoodIsmHullsLayer: () => <div data-testid="neighbourhood-ism-hulls-layer" />,
}));

import { NeighbourhoodScene, NEIGHBOURHOOD_SCENE_MAX_STREAMED_ENTITIES } from './NeighbourhoodScene';
import { buildStreamedEntitiesIndex, mergeNeighbourhoodEntities } from './neighbourhoodEntityMerge';

describe('NeighbourhoodScene - Streamed Stars Deduplication & Classification Derivation', () => {
  beforeEach(() => {
    capturedEntities = [];
    capturedViewportProps = {};
    triggerHydration = undefined;
    useActiveStarsStore.getState().clear();
    useNeighbourhoodIsmStore.getState().resetNeighbourhoodIsmStore();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    resetDeviceTierRuntimeState();
    useActiveStarsStore.getState().clear();
    useNeighbourhoodIsmStore.getState().resetNeighbourhoodIsmStore();
  });

  const baseEntity: SpatialEntityDefinition = {
    id: 'alpha-centauri',
    name: 'Alpha Centauri',
    classification: 'star',
    spectralType: 'G2V',
    position: [-0.495, -0.414, -1.157],
    multiplicity: 1,
  };

  const makeStreamedSummary = (
    id: string,
    name: string,
    x: number,
    y: number,
    z: number,
    starCount: number = 1,
    overrides: Partial<SystemSummaryNode> = {},
  ): SystemSummaryNode => ({
    id,
    name,
    x,
    y,
    z,
    dist: Math.hypot(x, y, z),
    mag: 0,
    absmag: 4,
    spect: 'G2V',
    starCount,
    planetCount: 0,
    hasHabitableCandidate: false,
    sectorId: 'sector_+000_+000_+000',
    ...overrides,
  });

  it('exports 1.5x expanded NEIGHBOURHOOD_SCENE_MAX_STREAMED_ENTITIES = 1200', () => {
    expect(NEIGHBOURHOOD_SCENE_MAX_STREAMED_ENTITIES).toBe(1200);
  });

  it('deduplicates streamed stars matching additionalEntities by canonical ID', () => {
    render(<NeighbourhoodScene additionalEntities={[baseEntity]} />);
    expect(capturedEntities).toHaveLength(1);
    expect(capturedEntities[0]?.id).toBe('alpha-centauri');
    expect(capturedEntities[0]?.multiplicity).toBe(1);

    // Stream a star with matching ID "alpha-centauri"
    act(() => {
      triggerHydration?.([
        makeStreamedSummary('alpha-centauri', 'Alpha Centauri', -0.495, -0.414, -1.157, 3),
      ]);
    });

    expect(capturedEntities).toHaveLength(1);
    expect(capturedEntities[0]?.id).toBe('alpha-centauri');
  });

  it('pushes streamed stars as new reticle entities when their canonical ID does not match additionalEntities', () => {
    render(<NeighbourhoodScene additionalEntities={[baseEntity]} />);
    expect(capturedEntities).toHaveLength(1);

    // Stream a star with a distinct canonical ID
    act(() => {
      triggerHydration?.([
        makeStreamedSummary('hip-8102', 'Tau Ceti', 3.156, 1.54, -1.003, 1),
      ]);
    });

    expect(capturedEntities).toHaveLength(2);
    expect(capturedEntities.map((e) => e.id)).toEqual(['alpha-centauri', 'hip-8102']);
  });

  it('reads precalculated classification and maps planetCensus into planets list', () => {
    render(<NeighbourhoodScene additionalEntities={[]} />);

    act(() => {
      triggerHydration?.([
        makeStreamedSummary('wd-1', 'Sirius B', -0.494, 2.477, -0.759, 1, {
          spect: 'DA2',
          classification: 'white-dwarf',
        }),
        makeStreamedSummary('bd-1', 'Luhman 16 A', -1.137, 0.362, -1.602, 1, {
          spect: 'L7.5',
          classification: 'brown-dwarf',
        }),
        makeStreamedSummary('psr-1', 'Vela Pulsar', 10.0, 5.0, 2.0, 1, {
          spect: 'PSR B0833-45',
          classification: 'neutron-star',
        }),
        makeStreamedSummary('exo-1', 'Trappist-1', 12.0, 2.0, 1.0, 1, {
          spect: 'M8V',
          classification: 'star',
          planetCensus: ['terrestrial', 'super-earth'],
        }),
      ]);
    });

    expect(capturedEntities).toHaveLength(4);
    const byId = new Map(capturedEntities.map((e) => [e.id, e]));
    expect(byId.get('wd-1')?.classification).toBe('white-dwarf');
    expect(byId.get('bd-1')?.classification).toBe('brown-dwarf');
    expect(byId.get('psr-1')?.classification).toBe('neutron-star');
    const exo = byId.get('exo-1');
    expect(exo?.classification).toBe('star');
    expect(exo?.planets).toHaveLength(2);
    expect(exo?.planets?.[0]?.classification).toBe('terrestrial');
    expect(exo?.planets?.[1]?.classification).toBe('super-earth');
  });

  it('stabilises entity references via WeakMap cache and activates fast-path when additionalEntities match by slug', () => {
    const summary = makeStreamedSummary('hip-8102', 'Tau Ceti', 3.156, 1.54, -1.003, 1, {
      planetCensus: ['terrestrial'],
    });

    const { rerender } = render(<NeighbourhoodScene additionalEntities={[]} />);

    act(() => {
      triggerHydration?.([summary]);
    });

    const firstCapture = capturedEntities;
    const firstPlanets = capturedEntities[0]?.planets;

    // Rerender with additionalEntities matching by display name slug
    const matchingEntity: SpatialEntityDefinition = {
      id: 'tau-ceti-slug',
      name: 'Tau Ceti',
      classification: 'star',
      position: [3.156, 1.54, -1.003],
    };

    rerender(<NeighbourhoodScene additionalEntities={[matchingEntity]} />);

    // Fast-path should return the exact same streamedEntities reference!
    expect(capturedEntities).toBe(firstCapture);
    expect(capturedEntities[0]?.planets).toBe(firstPlanets);
  });

  it('coalesces hydration state updates and skips re-render when summary IDs and focus point are unchanged', () => {
    const summary = makeStreamedSummary('hip-8102', 'Tau Ceti', 3.156, 1.54, -1.003, 1);
    render(<NeighbourhoodScene additionalEntities={[]} />);

    act(() => {
      triggerHydration?.([summary]);
    });
    const firstCapture = capturedEntities;

    // Re-trigger with new array containing identical summary ID
    act(() => {
      triggerHydration?.([{ ...summary }]);
    });

    expect(capturedEntities).toBe(firstCapture);
  });

  it('retains all explicitly selected additionalEntities beyond ceilingRadiusSq when hasReachedCeiling is true', () => {
    const budget = getDeviceTierBudget();
    const maxActive = Math.min(budget.maxActiveEntities, NEIGHBOURHOOD_SCENE_MAX_STREAMED_ENTITIES);
    const hydratedSummaries = Array.from({ length: maxActive }, (_, idx) => {
      const dist = idx === maxActive - 1 ? 10 : (idx / maxActive) * 9.5;
      return makeStreamedSummary(`star-${idx}`, `Star ${idx}`, dist, 0, 0);
    });

    const selectedNear: SpatialEntityDefinition = {
      id: 'selected-near',
      name: 'Selected Near',
      classification: 'stellar-system',
      position: [2, 0, 0],
    };
    const selectedFar: SpatialEntityDefinition = {
      id: 'selected-far',
      name: 'Selected Far',
      classification: 'stellar-system',
      position: [50, 0, 0],
    };

    render(<NeighbourhoodScene additionalEntities={[selectedNear, selectedFar]} />);

    act(() => {
      triggerHydration?.(hydratedSummaries);
    });

    const ids = new Set(capturedEntities.map((e) => e.id));
    expect(ids.has('selected-near')).toBe(true);
    expect(ids.has('selected-far')).toBe(true);
  });

  it('culls bulk overlay additionalEntities (> 24) beyond ceilingRadiusSq when hasReachedCeiling is true', () => {
    const budget = getDeviceTierBudget();
    const maxActive = Math.min(budget.maxActiveEntities, NEIGHBOURHOOD_SCENE_MAX_STREAMED_ENTITIES);
    const hydratedSummaries = Array.from({ length: maxActive }, (_, idx) => {
      const dist = idx === maxActive - 1 ? 10 : (idx / maxActive) * 9.5;
      return makeStreamedSummary(`star-${idx}`, `Star ${idx}`, dist, 0, 0);
    });

    const bulkOverlay: SpatialEntityDefinition[] = Array.from({ length: 25 }, (_, idx) => ({
      id: `bulk-${idx}`,
      name: `Bulk ${idx}`,
      classification: 'stellar-system',
      position: idx === 24 ? [50, 0, 0] : [2, 0, 0],
    }));

    render(<NeighbourhoodScene additionalEntities={bulkOverlay} />);

    act(() => {
      triggerHydration?.(hydratedSummaries);
    });

    const ids = new Set(capturedEntities.map((e) => e.id));
    expect(ids.has('bulk-0')).toBe(true);
    expect(ids.has('bulk-24')).toBe(false);
  });

  it('forwards minCameraDistance and maxCameraDistance to SpatialViewport', () => {
    render(<NeighbourhoodScene additionalEntities={[]} minCameraDistance={2.5} maxCameraDistance={142} />);
    expect(capturedViewportProps.minCameraDistance).toBe(2.5);
    expect(capturedViewportProps.maxCameraDistance).toBe(142);
  });

  it('reactively updates activeCutoff and device tier budget when setRuntimeCutoffMultiplier or registerWebGLGpuTelemetry fires post-mount', () => {
    vi.stubGlobal('innerWidth', 1440);
    vi.stubGlobal('navigator', { hardwareConcurrency: 8, deviceMemory: 16 });
    const onCeilingApertureRadiusChange = vi.fn();

    // 60 stars: <= 96 desktop cutoff (renders reticles), > 48 when multiplier=0.5 (hides reticles)
    const summaries = Array.from({ length: 60 }, (_, idx) =>
      makeStreamedSummary(`hip-${idx}`, `Star ${idx}`, idx + 1, 0, 0),
    );

    render(
      <NeighbourhoodScene
        additionalEntities={[]}
        onCeilingApertureRadiusChange={onCeilingApertureRadiusChange}
      />,
    );

    act(() => {
      triggerHydration?.(summaries);
    });
    expect(capturedEntities).toHaveLength(60);

    act(() => {
      setRuntimeCutoffMultiplier(0.5);
    });
    expect(capturedEntities).toHaveLength(0);

    // Hydrate 500 stars: below tier3/tier2 maxActiveEntities (1200/750), above tier1 (450)
    const denseSummaries = Array.from({ length: 500 }, (_, idx) =>
      makeStreamedSummary(`dense-${idx}`, `Dense ${idx}`, idx + 1, 0, 0),
    );
    act(() => {
      triggerHydration?.(denseSummaries);
    });
    expect(onCeilingApertureRadiusChange).not.toHaveBeenCalled();

    act(() => {
      registerWebGLGpuTelemetry({ gpuRenderer: 'SwiftShader' });
    });
    expect(onCeilingApertureRadiusChange).toHaveBeenLastCalledWith(450);
  });

  it('mounts NeighbourhoodIsmHullsLayer, merges activeIsmSpatialEntities when combined stars + ISM <= activeCutoff, suppresses active ISM when > activeCutoff, and resets store on unmount', () => {
    const budget = getDeviceTierBudget();
    const maxActive = Math.min(budget.maxActiveEntities, NEIGHBOURHOOD_SCENE_MAX_STREAMED_ENTITIES);
    const hydratedOverCutoff = Array.from({ length: maxActive }, (_, idx) => {
      const dist = idx === maxActive - 1 ? 10 : (idx / maxActive) * 9.5;
      return makeStreamedSummary(`star-${idx}`, `Star ${idx}`, dist, 0, 0);
    });
    const hydratedWithinCutoff = [makeStreamedSummary('sol', 'Sol', 0, 0, 0)];

    const ismEntity: SpatialEntityDefinition = {
      id: 'local-bubble',
      name: 'Local Bubble',
      classification: 'ism',
      position: [20, 10, 20],
      data: { isIsmStructure: true, reticleType: 'ism', radiusPc: 165 },
    };

    const { getByTestId, unmount } = render(<NeighbourhoodScene additionalEntities={[]} />);
    expect(getByTestId('sector-point-cloud')).toBeInTheDocument();
    expect(getByTestId('neighbourhood-ism-hulls-layer')).toBeInTheDocument();

    act(() => {
      triggerHydration?.(hydratedOverCutoff);
      useNeighbourhoodIsmStore.getState().commitIsmSnapshot({
        rankedIsmCandidates: [],
        activeOrderedIsmIds: [],
        activeIsmSpatialEntities: [],
        pinnedIsmSpatialEntities: [],
        totalInApertureIsmCount: 1,
        focusPointPc: [0, 0, 0],
        apertureRadiusPc: 200,
        revision: 1,
      });
    });

    expect(capturedEntities.find((e) => e.id === 'local-bubble')).toBeUndefined();

    act(() => {
      triggerHydration?.(hydratedWithinCutoff);
      useNeighbourhoodIsmStore.getState().commitIsmSnapshot({
        rankedIsmCandidates: [
          {
            id: 'local-bubble',
            name: 'Local Bubble',
            positionPc: [20, 10, 20],
            characteristicRadiusPc: 165,
            isLandmark: true,
          },
        ],
        activeOrderedIsmIds: ['local-bubble'],
        activeIsmSpatialEntities: [ismEntity],
        pinnedIsmSpatialEntities: [],
        totalInApertureIsmCount: 1,
        focusPointPc: [0, 0, 0],
        apertureRadiusPc: 200,
        revision: 2,
      });
    });

    const mergedIsm = capturedEntities.find((e) => e.id === 'local-bubble');
    expect(mergedIsm).toBeDefined();
    expect(mergedIsm?.position).toEqual([20, 10, 20]);
    expect(mergedIsm?.data?.isIsmStructure).toBe(true);

    unmount();
    expect(useNeighbourhoodIsmStore.getState().activeIsmSpatialEntities).toHaveLength(0);
    expect(useNeighbourhoodIsmStore.getState().activeOrderedIsmIds).toHaveLength(0);
  });

  it('defers ambient ISM entities until starfield hydrates', () => {
    const ismEntity: SpatialEntityDefinition = {
      id: 'g-cloud',
      name: 'G-Cloud',
      classification: 'nebula',
      position: [1.3, -1.2, 0],
      data: { isIsmStructure: true, reticleType: 'nebula', radiusPc: 3.5 },
    };

    act(() => {
      useNeighbourhoodIsmStore.getState().commitIsmSnapshot({
        rankedIsmCandidates: [
          { id: 'g-cloud', name: 'G-Cloud', positionPc: [1.3, -1.2, 0], characteristicRadiusPc: 3.5, isLandmark: true },
        ],
        activeOrderedIsmIds: ['g-cloud'],
        activeIsmSpatialEntities: [ismEntity],
        pinnedIsmSpatialEntities: [],
        totalInApertureIsmCount: 1,
        focusPointPc: [0, 0, 0],
        apertureRadiusPc: 1.15,
        revision: 1,
      });
    });

    const { unmount } = render(<NeighbourhoodScene additionalEntities={[]} />);
    expect(capturedEntities.find((e) => e.id === 'g-cloud')).toBeUndefined();

    act(() => {
      triggerHydration?.([makeStreamedSummary('sol', 'Sol', 0, 0, 0)]);
    });
    expect(capturedEntities.find((e) => e.id === 'g-cloud')).toBeDefined();
    unmount();
  });

  it('preserves rich ISM classification and data.isIsmStructure when additionalEntities contains a bare fallback entry for local-bubble', () => {
    const bareFallback: SpatialEntityDefinition = {
      id: 'local-bubble',
      name: 'Local Bubble',
      classification: 'stellar-system',
      position: [0, 0, 0],
    };
    const richIsm: SpatialEntityDefinition = {
      id: 'local-bubble',
      name: 'Local Bubble',
      classification: 'ism',
      position: [-14, 22, 3],
      data: { isIsmStructure: true, reticleType: 'ism', radiusPc: 145 },
    };

    const index = buildStreamedEntitiesIndex([], true, 96, 96);
    const merged = mergeNeighbourhoodEntities(
      [bareFallback],
      index,
      [],
      [0, 0, 0],
      96,
      undefined,
      [richIsm],
    );

    expect(merged).toHaveLength(1);
    expect(merged[0]).toEqual(richIsm);
    expect(merged[0]?.classification).toBe('ism');
    expect(merged[0]?.data?.isIsmStructure).toBe(true);
  });
});
