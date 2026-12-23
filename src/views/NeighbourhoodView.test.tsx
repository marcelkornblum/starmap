import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, act, fireEvent, within } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { NeighbourhoodView } from './NeighbourhoodView';

vi.mock('@tanstack/react-router', () => ({
  useParams: vi.fn(() => ({})),
  useSearch: vi.fn(() => ({})),
  useRouter: vi.fn(() => undefined),
}));
import { SpatialEntityProvider } from '../components/canvas/entity/SpatialEntityProvider';
import { createSpatialEntityStore } from '../components/canvas/entity/SpatialEntityStore';
import { useCanvasStageStore } from '../stores/useCanvasStageStore';
import { useNeighbourhoodIsmStore } from '../stores/useNeighbourhoodIsmStore';
import { GalaxyHullKindCode } from '../utils/galaxyTileCodec';
import {
  GALAXY_CONFIDENCE_CANDIDATE,
  GALAXY_CONFIDENCE_CONFIRMED,
} from '../utils/galaxyFieldCodec';
import {
  clearDetailsRepositoryCache,
  seedDetailRecord,
  seedSummaryNode,
} from '../data/detailsRepository';
import type { SystemManifest, SystemSummaryNode } from '../types/astro';
import type { CompactSearchEntry } from '../utils/compactDataTypes';
import {
  resetLayerRuntime,
  seedLayerRuntime,
} from '../../tests/fixtures/layerFixtures';
import * as detailsBreadcrumbs from '../services/details/detailsBreadcrumbs';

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

const corpus: CompactSearchEntry[] = [
  { i: 'tau-ceti', n: 'Tau Ceti', p: [3.156, 1.54, -1.003] },
  { i: 'sol', n: 'Sol', p: [0, 0, 0] },
];

describe('<NeighbourhoodView />', () => {
  beforeEach(() => {
    clearDetailsRepositoryCache();
    useNeighbourhoodIsmStore.getState().resetNeighbourhoodIsmStore();
  });

  afterEach(() => {
    useNeighbourhoodIsmStore.getState().resetNeighbourhoodIsmStore();
  });

  it('renders spatial shell, console dock, breadcrumbs, visor scale pill, search, and canvas layer without control bar', async () => {
    await act(async () => {
      render(
        <SpatialEntityProvider>
          <NeighbourhoodView
            initialCorpus={corpus}
            locationPathname="/neighbourhood"
            locationSearch=""
          />
        </SpatialEntityProvider>,
      );
    });

    expect(screen.getByTestId('neighbourhood-view-root')).toBeInTheDocument();
    expect(screen.getByTestId('console-dock')).toBeInTheDocument();
    expect(screen.getByTestId('view-breadcrumbs')).toBeInTheDocument();
    expect(screen.getByTestId('view-breadcrumbs').textContent).toContain('Galaxy');
    expect(screen.getByTestId('view-breadcrumbs').textContent).toContain('Neighbourhood');
    expect(screen.getByTestId('view-breadcrumbs').querySelector('a[href="/galaxy?pose=solar-quadrant"]')).not.toBeNull();
    expect(screen.getByTestId('visor-scale-pill')).toBeInTheDocument();
    expect(screen.getByTestId('search-root')).toBeInTheDocument();
    expect(screen.queryByTestId('control-bar')).toBeNull();
    expect(screen.getByTestId('canvas-layer')).toBeInTheDocument();
  });

  it('renders details panel when entity is focused and cached', async () => {
    seedDetailRecord('tau-ceti', { kind: 'system', record: TAU_CETI_FIXTURE });
    seedSummaryNode('tau-ceti', TAU_CETI_SUMMARY);

    await act(async () => {
      render(
        <SpatialEntityProvider>
          <NeighbourhoodView
            initialCorpus={corpus}
            locationPathname="/neighbourhood"
            locationSearch="?focus=tau-ceti"
          />
        </SpatialEntityProvider>,
      );
    });

    expect(screen.getByTestId('neighbourhood-view-root')).toBeInTheDocument();
    expect(screen.getByTestId('details-panel')).toBeInTheDocument();
  });

  it('renders directions panel when route query is provided', async () => {
    await act(async () => {
      render(
        <SpatialEntityProvider>
          <NeighbourhoodView
            initialCorpus={corpus}
            locationPathname="/neighbourhood"
            locationSearch="?route=sol,tau-ceti"
          />
        </SpatialEntityProvider>,
      );
    });

    expect(screen.getByTestId('directions-panel')).toBeInTheDocument();
  });

  it('enables Objects in View toggle when systems are in view and disables it when none are active', async () => {
    const { rerender } = await act(async () =>
      render(
        <SpatialEntityProvider>
          <NeighbourhoodView
            initialCorpus={corpus}
            locationPathname="/neighbourhood"
            locationSearch=""
          />
        </SpatialEntityProvider>,
      ),
    );

    expect(screen.getByTestId('spatial-shell-bodies-toggle')).toBeEnabled();

    await act(async () => {
      rerender(
        <SpatialEntityProvider>
          <NeighbourhoodView
            initialCorpus={[]}
            locationPathname="/neighbourhood"
            locationSearch=""
          />
        </SpatialEntityProvider>,
      );
    });

    expect(screen.getByTestId('spatial-shell-bodies-toggle')).toBeDisabled();
  });

  it('omits LayerCard on /neighbourhood even with ?layer=, and renders Discover workspace, breadcrumbs, LayerCard, and no Search on /discover', async () => {
    await seedLayerRuntime({ manifestIds: ['canon-project-hail-mary'] });
    try {
      const { rerender } = await act(async () =>
        render(
          <SpatialEntityProvider>
            <NeighbourhoodView
              initialCorpus={corpus}
              locationPathname="/neighbourhood"
              locationSearch="?layer=project-hail-mary"
            />
          </SpatialEntityProvider>,
        ),
      );

      expect(screen.queryByTestId('layer-card')).toBeNull();
      expect(screen.getByTestId('search-root')).toBeInTheDocument();
      expect(screen.getByTestId('console-dock-map').getAttribute('data-active')).toBe('true');
      expect(screen.getByTestId('view-breadcrumbs').textContent).toContain('Neighbourhood');

      await act(async () => {
        rerender(
          <SpatialEntityProvider>
            <NeighbourhoodView
              initialCorpus={corpus}
              locationPathname="/discover"
              locationSearch="?layer=project-hail-mary"
            />
          </SpatialEntityProvider>,
        );
      });

      expect(screen.getByTestId('layer-card')).toBeInTheDocument();
      expect(screen.queryByTestId('search-root')).toBeNull();
      expect(screen.getByTestId('console-dock-discover').getAttribute('data-active')).toBe('true');
      expect(screen.getByTestId('view-breadcrumbs').textContent).toContain('Discover');
      expect(screen.getByTestId('view-breadcrumbs').textContent).toContain('Hail Mary');
    } finally {
      resetLayerRuntime();
    }
  });

  it('renders Discover breadcrumb without an href self-link on /discover/ without ?layer=', async () => {
    const buildBreadcrumbsSpy = vi.spyOn(detailsBreadcrumbs, 'buildDiscoverBreadcrumbs');
    try {
      await act(async () => {
        render(
          <SpatialEntityProvider>
            <NeighbourhoodView
              initialCorpus={corpus}
              locationPathname="/discover/"
              locationSearch=""
            />
          </SpatialEntityProvider>,
        );
      });

      expect(buildBreadcrumbsSpy).toHaveBeenLastCalledWith(null, false);
      const breadcrumbs = screen.getByTestId('view-breadcrumbs');
      expect(breadcrumbs.textContent).toBe('Discover');
      expect(breadcrumbs.querySelector('a')).toBeNull();
    } finally {
      buildBreadcrumbsSpy.mockRestore();
    }
  });

  it('renders ranked LOD 2 ISM candidates in BodiesPanel with bidirectional hover sync', async () => {
    const entityStore = createSpatialEntityStore();

    await act(async () => {
      render(
        <SpatialEntityProvider store={entityStore}>
          <NeighbourhoodView
            initialCorpus={corpus}
            locationPathname="/neighbourhood"
            locationSearch=""
          />
        </SpatialEntityProvider>,
      );
    });

    await act(async () => {
      useNeighbourhoodIsmStore.getState().commitIsmSnapshot({
        rankedIsmCandidates: [
          {
            id: 'local-bubble',
            name: 'Local Bubble',
            positionPc: [12, -5, 4],
            characteristicRadiusPc: 150,
            kindCode: GalaxyHullKindCode.CavityBubble,
            confidenceCode: GALAXY_CONFIDENCE_CONFIRMED,
            isLandmark: true,
          },
          {
            id: 'coalsack-nebula',
            name: 'Coalsack Nebula',
            positionPc: [145, -100, -2],
            characteristicRadiusPc: 18,
            kindCode: GalaxyHullKindCode.MolecularCloud,
            confidenceCode: GALAXY_CONFIDENCE_CANDIDATE,
            isLandmark: false,
          },
        ],
        activeOrderedIsmIds: ['local-bubble', 'coalsack-nebula'],
        activeIsmSpatialEntities: [
          {
            id: 'local-bubble',
            name: 'Local Bubble',
            position: [12, -5, 4],
            classification: 'barycentre',
            alwaysShowActiveLabel: true,
            data: { isIsmStructure: true, reticleType: 'ism', radiusPc: 150 },
          },
          {
            id: 'coalsack-nebula',
            name: 'Coalsack Nebula',
            position: [145, -100, -2],
            classification: 'stellar-cluster',
            data: { isIsmStructure: true, reticleType: 'nebula', radiusPc: 18 },
          },
        ],
        focusPointPc: [0, 0, 0],
        apertureRadiusPc: 200,
        revision: 1,
      });
    });

    const ismSection = screen.getByTestId('bodies-neighbourhood-ism-section');
    expect(ismSection).toBeInTheDocument();

    const items = screen.getAllByTestId('bodies-galaxy-region-item');
    expect(items.map((el) => el.getAttribute('data-region-id'))).toEqual([
      'local-bubble',
      'coalsack-nebula',
    ]);

    const firstItem = items[0];
    if (!firstItem) {
      throw new Error('Expected ISM region row');
    }

    await act(async () => {
      fireEvent.mouseEnter(firstItem);
    });
    expect(entityStore.getState().hoveredId).toBe('local-bubble');

    await act(async () => {
      fireEvent.mouseLeave(firstItem);
    });
    expect(entityStore.getState().hoveredId).toBeNull();

    await act(async () => {
      entityStore.getState().setHovered('coalsack-nebula');
    });
    expect(
      screen
        .getAllByTestId('bodies-galaxy-region-item')
        .find((el) => el.getAttribute('data-region-id') === 'coalsack-nebula')
        ?.getAttribute('data-hovered'),
    ).toBe('true');
  });

  it('cold-loads /neighbourhood?focus=local-bubble with seeded structure record in parsecs and prefers hydrated ISM entity over placeholder', async () => {
    seedDetailRecord('local-bubble', {
      kind: 'structure',
      record: {
        id: 'local-bubble',
        name: 'Local Bubble',
        type: 'InterstellarMedium',
        reticleType: 'ism',
        x: 12,
        y: -5,
        z: 4,
        dist: 13.6,
        radiusPc: 150,
        confidence: 'confirmed',
        designations: ['Local Bubble', 'Local Cavity'],
        description: 'A supernova-excavated low-density cavity surrounding the Solar neighbourhood.',
      },
    });

    useNeighbourhoodIsmStore.getState().commitIsmSnapshot({
      rankedIsmCandidates: [
        {
          id: 'local-bubble',
          name: 'Local Bubble',
          positionPc: [12, -5, 4],
          characteristicRadiusPc: 150,
          kindCode: GalaxyHullKindCode.CavityBubble,
          confidenceCode: GALAXY_CONFIDENCE_CONFIRMED,
          isLandmark: true,
        },
      ],
      activeOrderedIsmIds: ['local-bubble'],
      activeIsmSpatialEntities: [
        {
          id: 'local-bubble',
          name: 'Local Bubble',
          position: [12, -5, 4],
          classification: 'barycentre',
          alwaysShowActiveLabel: true,
          data: { isIsmStructure: true, reticleType: 'ism', radiusPc: 150 },
        },
      ],
      focusPointPc: [0, 0, 0],
      apertureRadiusPc: 200,
      revision: 1,
    });

    const entityStore = createSpatialEntityStore();

    await act(async () => {
      render(
        <SpatialEntityProvider store={entityStore}>
          <NeighbourhoodView
            initialCorpus={corpus}
            locationPathname="/neighbourhood"
            locationSearch="?focus=local-bubble"
          />
        </SpatialEntityProvider>,
      );
    });

    const panel = screen.getByTestId('details-panel');
    expect(panel).toBeInTheDocument();
    expect(panel.getAttribute('data-entity-id')).toBe('local-bubble');
    expect(panel.getAttribute('data-focused-kind')).toBe('structure');
    expect(panel.textContent).toContain('Local Bubble');
    const astrometryCoords = screen.getByTestId('details-astrometry-coords');
    expect(astrometryCoords.textContent).toContain('12, -5, 4');
    expect(within(astrometryCoords).getByTestId('details-metric-unit-link').textContent).toBe('pc');
    expect(screen.getByTestId('details-structure-telemetry-distance').textContent).toContain('pc');
    expect(useCanvasStageStore.getState().stageProps?.centerCoordinates).toEqual([12, -5, 4]);
    const canvasEntity = useCanvasStageStore
      .getState()
      .stageProps?.selectedEntities?.find((e) => e.id === 'local-bubble');
    expect(canvasEntity?.position).toEqual([12, -5, 4]);
    expect(canvasEntity?.data?.isPlaceholder).toBeUndefined();
    expect(canvasEntity?.data?.isIsmStructure).toBe(true);
  });

  it('upgrades a cold-loaded placeholder focus to the hydrated ISM entity once useNeighbourhoodIsmStore populates', async () => {
    seedDetailRecord('local-bubble', {
      kind: 'structure',
      record: {
        id: 'local-bubble',
        name: 'Local Bubble',
        type: 'InterstellarMedium',
        reticleType: 'ism',
        x: 12,
        y: -5,
        z: 4,
        dist: 13.6,
        radiusPc: 150,
        confidence: 'confirmed',
        designations: ['Local Bubble'],
        description: 'A supernova-excavated low-density cavity surrounding the Solar neighbourhood.',
      },
    });

    const entityStore = createSpatialEntityStore();

    await act(async () => {
      render(
        <SpatialEntityProvider store={entityStore}>
          <NeighbourhoodView
            initialCorpus={corpus}
            locationPathname="/neighbourhood"
            locationSearch="?focus=local-bubble"
          />
        </SpatialEntityProvider>,
      );
    });

    expect(entityStore.getState().focusedId).toBe('local-bubble');
    expect(entityStore.getState().entities['local-bubble']?.data?.isPlaceholder).toBe(true);

    await act(async () => {
      useNeighbourhoodIsmStore.getState().commitIsmSnapshot({
        rankedIsmCandidates: [
          {
            id: 'local-bubble',
            name: 'Local Bubble',
            positionPc: [12, -5, 4],
            characteristicRadiusPc: 150,
            kindCode: GalaxyHullKindCode.CavityBubble,
            confidenceCode: GALAXY_CONFIDENCE_CONFIRMED,
            isLandmark: true,
          },
        ],
        activeOrderedIsmIds: ['local-bubble'],
        activeIsmSpatialEntities: [
          {
            id: 'local-bubble',
            name: 'Local Bubble',
            position: [12, -5, 4],
            classification: 'barycentre',
            alwaysShowActiveLabel: true,
            data: { isIsmStructure: true, reticleType: 'ism', radiusPc: 150 },
          },
        ],
        focusPointPc: [0, 0, 0],
        apertureRadiusPc: 200,
        revision: 1,
      });
    });

    expect(useCanvasStageStore.getState().stageProps?.centerCoordinates).toEqual([12, -5, 4]);
    expect(
      useCanvasStageStore.getState().stageProps?.selectedEntities?.find(
        (e) => e.id === 'local-bubble',
      )?.position,
    ).toEqual([12, -5, 4]);
  });
});
