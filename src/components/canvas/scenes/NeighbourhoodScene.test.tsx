import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import React from 'react';
import { render, act } from '@testing-library/react';
import { GALAXY_CONFIDENCE_CONFIRMED } from '../../../config/galacticConstants';
import type { ApertureCandidateSpatialIndex } from '../../../services/aperture/apertureTypes';
import type { NeighbourhoodIsmBatchSnapshot } from '../../../services/galaxy/neighbourhoodIsmPacker';
import { GalaxySpatialHashGrid } from '../../../services/galaxy/galaxySpatialHash';
import { GalaxyHullKindCode } from '../../../utils/galaxyTileCodec';
import type { SpatialEntityDefinition } from '../entity';
import type { SystemSummaryNode } from '../../../types/astro';
import {
  getDeviceTierBudget,
  registerWebGLGpuTelemetry,
  resetDeviceTierRuntimeState,
} from '../../../services/deviceTierService';
import { useActiveStarsStore } from '../../../stores/useActiveStarsStore';
import { useApertureStore } from '../../../stores/useApertureStore';

let capturedEntities: SpatialEntityDefinition[] = [];
let capturedViewportProps: {
  apertureSource?: ApertureCandidateSpatialIndex;
  isApertureHydrated?: boolean;
  onCommittedActiveEntities?: (entities: SpatialEntityDefinition[]) => void;
  minCameraDistance?: number;
  maxCameraDistance?: number;
} = {};
let triggerHydration: ((summaries: readonly SystemSummaryNode[]) => void) | undefined;
let triggerIsmBatch: ((batch: NeighbourhoodIsmBatchSnapshot) => void) | undefined;

vi.mock('../viewport/SpatialViewport', () => ({
  SpatialViewport: ({
    entities,
    apertureSource,
    isApertureHydrated,
    onCommittedActiveEntities,
    children,
    minCameraDistance,
    maxCameraDistance,
  }: {
    entities: SpatialEntityDefinition[];
    apertureSource?: ApertureCandidateSpatialIndex;
    isApertureHydrated?: boolean;
    onCommittedActiveEntities?: (entities: SpatialEntityDefinition[]) => void;
    children: React.ReactNode;
    minCameraDistance?: number;
    maxCameraDistance?: number;
  }) => {
    capturedEntities = entities;
    capturedViewportProps = {
      apertureSource,
      isApertureHydrated,
      onCommittedActiveEntities,
      minCameraDistance,
      maxCameraDistance,
    };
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
  NeighbourhoodIsmHullsLayer: ({
    onBatchSnapshotChange,
  }: {
    onBatchSnapshotChange?: (batch: NeighbourhoodIsmBatchSnapshot) => void;
  }) => {
    triggerIsmBatch = onBatchSnapshotChange;
    return <div data-testid="neighbourhood-ism-hulls-layer" />;
  },
}));

import {
  NeighbourhoodScene,
  NEIGHBOURHOOD_SCENE_MAX_STREAMED_ENTITIES,
} from './NeighbourhoodScene';

describe('NeighbourhoodScene - Unified Aperture Source', () => {
  beforeEach(() => {
    capturedEntities = [];
    capturedViewportProps = {};
    triggerHydration = undefined;
    triggerIsmBatch = undefined;
    useActiveStarsStore.getState().clear();
    useApertureStore.getState().resetApertureStore();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    resetDeviceTierRuntimeState();
    useActiveStarsStore.getState().clear();
    useApertureStore.getState().resetApertureStore();
  });

  const makeStreamedSummary = (
    id: string,
    name: string,
    x: number,
    y: number,
    z: number,
    starCount: number = 1,
    overrides: Partial<SystemSummaryNode> = {},
  ): SystemSummaryNode => ({
    id, name, x, y, z, dist: Math.hypot(x, y, z), mag: 0, absmag: 4, spect: 'G2V',
    starCount, planetCount: 0, hasHabitableCandidate: false, sectorId: 'sector_+000_+000_+000',
    ...overrides,
  });

  it('exports NEIGHBOURHOOD_SCENE_MAX_STREAMED_ENTITIES = 1200', () => {
    expect(NEIGHBOURHOOD_SCENE_MAX_STREAMED_ENTITIES).toBe(1200);
  });

  it('builds a unified apertureSource combining hydrated stars, additionalEntities, and ISM batch items', () => {
    const baseEntity: SpatialEntityDefinition = {
      id: 'alpha-centauri',
      name: 'Alpha Centauri',
      classification: 'star',
      spectralType: 'G2V',
      position: [-0.495, -0.414, -1.157],
      multiplicity: 1,
    };
    const { getByTestId } = render(<NeighbourhoodScene additionalEntities={[baseEntity]} />);
    expect(getByTestId('sector-point-cloud')).toBeInTheDocument();
    expect(getByTestId('neighbourhood-ism-hulls-layer')).toBeInTheDocument();
    expect(capturedViewportProps.isApertureHydrated).toBe(false);
    expect(capturedViewportProps.apertureSource?.resolveByIdOrSlug('alpha-centauri')).toBeDefined();

    act(() => {
      triggerHydration?.([
        makeStreamedSummary('alpha-centauri', 'Alpha Centauri', -0.495, -0.414, -1.157, 3),
        makeStreamedSummary('hip-8102', 'Tau Ceti', 3.156, 1.54, -1.003, 1, {
          planetCensus: ['terrestrial', 'super-earth'],
        }),
      ]);
    });

    expect(capturedViewportProps.isApertureHydrated).toBe(true);
    expect(capturedViewportProps.apertureSource?.itemCount).toBe(2);
    expect(capturedViewportProps.apertureSource?.resolveByIdOrSlug('hip-8102')?.entity?.planets).toHaveLength(2);

    const ismBatch: NeighbourhoodIsmBatchSnapshot = {
      revision: 1,
      meshChunks: [],
      ellipsoidBatches: [],
      activeIsmEntities: [],
      spatialGridPc: new GalaxySpatialHashGrid([
        {
          entityId: 'local-bubble',
          name: 'Local Bubble',
          kindCode: GalaxyHullKindCode.CavityBubble,
          confidenceCode: GALAXY_CONFIDENCE_CONFIRMED,
          centerKpc: [12, 0, 0],
          characteristicRadiusKpc: 150,
          aabbKpc: [-138, -150, -150, 162, 150, 150],
          isLandmark: true,
        },
      ], 80),
      totalDrawCalls: 0,
    };

    act(() => {
      triggerIsmBatch?.(ismBatch);
    });

    expect(capturedViewportProps.apertureSource?.itemCount).toBe(3);
    expect(capturedViewportProps.apertureSource?.resolveByIdOrSlug('local-bubble')?.sourceKind).toBe('ism');
  });

  it('merges committed scene entities with additionalEntities without slug duplication', () => {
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

    render(<NeighbourhoodScene additionalEntities={[bareFallback]} />);
    act(() => {
      capturedViewportProps.onCommittedActiveEntities?.([richIsm]);
    });

    expect(capturedEntities).toHaveLength(1);
    expect(capturedEntities[0]).toEqual(richIsm);
  });

  it('forwards minCameraDistance and maxCameraDistance to SpatialViewport and updates ceiling radius on tier changes', () => {
    vi.stubGlobal('navigator', { hardwareConcurrency: 8, deviceMemory: 16 });
    const onCeilingApertureRadiusChange = vi.fn();
    render(
      <NeighbourhoodScene
        additionalEntities={[]}
        minCameraDistance={2.5}
        maxCameraDistance={142}
        onCeilingApertureRadiusChange={onCeilingApertureRadiusChange}
      />,
    );
    expect(capturedViewportProps.minCameraDistance).toBe(2.5);
    expect(capturedViewportProps.maxCameraDistance).toBe(142);

    const budget = getDeviceTierBudget();
    const summaries = Array.from({ length: Math.min(budget.maxActiveEntities, 500) }, (_, idx) =>
      makeStreamedSummary(`dense-${idx}`, `Dense ${idx}`, idx + 1, 0, 0),
    );
    act(() => {
      triggerHydration?.(summaries);
    });
    act(() => {
      registerWebGLGpuTelemetry({ gpuRenderer: 'SwiftShader' });
    });
    expect(onCeilingApertureRadiusChange).toHaveBeenLastCalledWith(450);
  });

  it('resets galactic-scoped useApertureStore on unmount', () => {
    const { unmount } = render(<NeighbourhoodScene additionalEntities={[]} />);
    act(() => {
      useApertureStore.getState().commitApertureSnapshot({
        scope: 'galactic',
        rankedItems: [],
        activeOrderedIds: ['sol'],
        activeSpatialEntities: [],
        pinnedSpatialEntities: [],
        totalInApertureCount: 1,
        effectiveCutoff: 96,
        viewportWidthPx: 1440,
        focusPoint: [0, 0, 0],
        apertureRadius: 10,
        revision: 1,
        isHydrated: true,
      });
    });
    expect(useApertureStore.getState().scope).toBe('galactic');
    unmount();
    expect(useApertureStore.getState().scope).toBeNull();
  });
});
