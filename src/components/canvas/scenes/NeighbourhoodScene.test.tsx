import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import React from 'react';
import { render, act } from '@testing-library/react';
import type { SpatialEntityDefinition } from '../entity';
import type { SystemSummaryNode } from '../../../types/astro';
import type { IsmStructureRecord } from '../../../types/ismOverlay';
import {
  getDeviceTierBudget,
  registerWebGLGpuTelemetry,
  resetDeviceTierRuntimeState,
  setRuntimeCutoffMultiplier,
} from '../../../services/deviceTierService';

let capturedEntities: SpatialEntityDefinition[] = [];
let capturedViewportProps: {
  minCameraDistance?: number;
  maxCameraDistance?: number;
} = {};
let triggerHydration: ((summaries: readonly SystemSummaryNode[]) => void) | undefined;
let capturedHullsStructures: readonly IsmStructureRecord[] | undefined;

const mockUseIsmStructuresOverlay = vi.fn<() => readonly IsmStructureRecord[] | null>(() => null);

vi.mock('../../../hooks/useIsmStructuresOverlay', () => ({
  useIsmStructuresOverlay: () => mockUseIsmStructuresOverlay(),
}));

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

vi.mock('./NeighbourhoodIsmHullsLayer', () => ({
  NeighbourhoodIsmHullsLayer: ({
    structures,
  }: {
    structures?: readonly IsmStructureRecord[];
  }) => {
    capturedHullsStructures = structures;
    return <div data-testid="neighbourhood-ism-hulls-layer" />;
  },
}));

import { NeighbourhoodScene, NEIGHBOURHOOD_SCENE_MAX_STREAMED_ENTITIES } from './NeighbourhoodScene';

describe('NeighbourhoodScene - Streamed Stars Deduplication & Classification Derivation', () => {
  beforeEach(() => {
    capturedEntities = [];
    capturedViewportProps = {};
    triggerHydration = undefined;
    capturedHullsStructures = undefined;
    mockUseIsmStructuresOverlay.mockReset();
    mockUseIsmStructuresOverlay.mockReturnValue(null);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    resetDeviceTierRuntimeState();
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

  it('mounts NeighbourhoodIsmHullsLayer inside SpatialViewport alongside SectorPointCloud', () => {
    const { getByTestId } = render(<NeighbourhoodScene additionalEntities={[]} />);
    const viewport = getByTestId('spatial-viewport');
    expect(viewport).toContainElement(getByTestId('sector-point-cloud'));
    expect(viewport).toContainElement(getByTestId('neighbourhood-ism-hulls-layer'));
    expect(capturedHullsStructures).toBeUndefined();
  });

  it('registers loaded ISM structures as labelled 3D entity anchors and forwards them to NeighbourhoodIsmHullsLayer', () => {
    const ismStructures: IsmStructureRecord[] = [
      {
        id: 'ism-cloud-test',
        slug: 'ism-cloud-test',
        name: 'Test ISM Cloud',
        kind: 'cloud',
        type: 'InterstellarMedium',
        positionPc: [14, -22, 6],
        radiusPc: 18,
        semiAxesPc: [18, 12, 8],
        yawDeg: 15,
        confidence: 'confirmed',
      },
      {
        id: 'ism-bubble-test',
        slug: 'ism-bubble-test',
        name: 'Test ISM Bubble',
        kind: 'bubble',
        type: 'InterstellarMedium',
        positionPc: [-5, 9, -3],
        radiusPc: 75,
        semiAxesPc: [75, 60, 45],
        yawDeg: 0,
        confidence: 'candidate',
      },
    ];
    mockUseIsmStructuresOverlay.mockReturnValue(ismStructures);

    render(<NeighbourhoodScene additionalEntities={[]} />);

    expect(capturedHullsStructures).toBe(ismStructures);
    expect(capturedEntities).toEqual([
      {
        id: 'ism-cloud-test',
        name: 'Test ISM Cloud',
        position: [14, -22, 6],
        classification: 'ism',
        volumetricRadius: 18,
        data: {
          ismKind: 'cloud',
          slug: 'ism-cloud-test',
          confidence: 'confirmed',
        },
      },
      {
        id: 'ism-bubble-test',
        name: 'Test ISM Bubble',
        position: [-5, 9, -3],
        classification: 'ism',
        volumetricRadius: 75,
        data: {
          ismKind: 'bubble',
          slug: 'ism-bubble-test',
          confidence: 'candidate',
        },
      },
    ]);
  });

  it('deduplicates ISM entities by ID so additionalEntities and streamedIndex entries take precedence', () => {
    const ismStructures: IsmStructureRecord[] = [
      {
        id: 'alpha-centauri',
        slug: 'alpha-centauri',
        name: 'Colliding Additional Entity',
        kind: 'cloud',
        type: 'InterstellarMedium',
        positionPc: [1, 2, 3],
        radiusPc: 12,
        semiAxesPc: [12, 10, 8],
        yawDeg: 0,
        confidence: 'confirmed',
      },
      {
        id: 'hip-8102',
        slug: 'hip-8102',
        name: 'Colliding Streamed Entity',
        kind: 'bubble',
        type: 'InterstellarMedium',
        positionPc: [4, 5, 6],
        radiusPc: 40,
        semiAxesPc: [40, 30, 20],
        yawDeg: 0,
        confidence: 'confirmed',
      },
      {
        id: 'ism-unique-test',
        slug: 'ism-unique-test',
        name: 'Unique ISM Entity',
        kind: 'cloud',
        type: 'InterstellarMedium',
        positionPc: [10, 20, 30],
        radiusPc: 15,
        semiAxesPc: [15, 10, 8],
        yawDeg: 20,
        confidence: 'projected',
      },
    ];
    mockUseIsmStructuresOverlay.mockReturnValue(ismStructures);

    render(<NeighbourhoodScene additionalEntities={[baseEntity]} />);

    act(() => {
      triggerHydration?.([
        makeStreamedSummary('hip-8102', 'Tau Ceti', 3.156, 1.54, -1.003, 1),
      ]);
    });

    const byId = new Map(capturedEntities.map((e) => [e.id, e]));
    expect(capturedEntities).toHaveLength(3);
    expect(byId.get('alpha-centauri')?.classification).toBe('star');
    expect(byId.get('hip-8102')?.classification).toBe('star');
    expect(byId.get('ism-unique-test')?.classification).toBe('ism');
    expect(byId.get('ism-unique-test')?.volumetricRadius).toBe(15);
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
});
