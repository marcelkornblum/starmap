import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen, act } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { PlanetView } from './PlanetView';

vi.mock('@tanstack/react-router', () => ({
  useParams: vi.fn(() => ({})),
  useSearch: vi.fn(() => ({})),
  useRouter: vi.fn(() => undefined),
}));
import { SpatialEntityProvider } from '../components/canvas/entity/SpatialEntityProvider';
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

const SOL_FIXTURE: SystemManifest = {
  id: 'sol',
  name: 'Sol',
  x: 0,
  y: 0,
  z: 0,
  dist: 0,
  sectorId: 'sector_0_0_0',
  stars: [
    {
      id: 'sol-star',
      name: 'Sol',
      componentDesignation: 'A',
      spectralType: 'G2V',
      mag: -26.7,
      absmag: 4.83,
    },
  ],
  planets: [
    {
      id: 'earth',
      name: 'Earth',
      letter: 'd',
      composition: 'terrestrial',
      satellites: [
        {
          id: 'moon',
          name: 'Moon',
          parentId: 'earth',
          radiusEarth: 0.27,
          massEarth: 0.012,
          orbit: {
            semiMajorAxis: 0.00257,
            eccentricity: 0.0549,
            inclination: 5.145,
            ascendingNode: 125.08,
            argumentOfPeriapsis: 318.15,
            meanAnomaly: 115.36,
            periodDays: 27.32,
          },
        },
      ],
    },
  ],
};

const SOL_SUMMARY: SystemSummaryNode = {
  id: 'sol',
  name: 'Sol',
  x: 0,
  y: 0,
  z: 0,
  dist: 0,
  mag: -26.7,
  absmag: 4.83,
  spect: 'G2V',
  starCount: 1,
  planetCount: 1,
  hasHabitableCandidate: true,
  sectorId: 'sector_0_0_0',
};

const corpus: CompactSearchEntry[] = [
  { i: 'earth', n: 'Earth', s: 'sol', p: [0, 0, 0] },
  { i: 'moon', n: 'Moon', s: 'sol', o: 'earth', p: [0, 0, 0] },
  { i: 'mars', n: 'Mars', s: 'sol', p: [1.5, 0, 0] },
];

describe('<PlanetView />', () => {
  beforeEach(() => {
    clearDetailsRepositoryCache();
    seedDetailRecord('sol', { kind: 'system', record: SOL_FIXTURE });
    seedSummaryNode('sol', SOL_SUMMARY);
    seedDetailRecord('earth', { kind: 'system', record: SOL_FIXTURE });
  });

  it('renders planet spatial shell, console dock, breadcrumbs, visor scale pill, search, and canvas layer without control bar', async () => {
    await act(async () => {
      render(
        <SpatialEntityProvider>
          <PlanetView
            planetId="earth"
            initialCorpus={corpus}
            locationPathname="/planet/earth"
            locationSearch=""
          />
        </SpatialEntityProvider>,
      );
    });

    expect(screen.getByTestId('planet-view-root')).toBeInTheDocument();
    expect(screen.getByTestId('console-dock')).toBeInTheDocument();
    expect(screen.getByTestId('view-breadcrumbs')).toBeInTheDocument();
    expect(screen.getByTestId('view-breadcrumbs').textContent).toContain('Neighbourhood');
    expect(screen.getByTestId('view-breadcrumbs').textContent).toContain('Earth');
    expect(screen.getByTestId('visor-scale-pill')).toBeInTheDocument();
    expect(screen.getByTestId('search-root')).toBeInTheDocument();
    expect(screen.queryByTestId('control-bar')).toBeNull();
    const canvas = screen.getByTestId('canvas-layer');
    expect(canvas.getAttribute('data-scope')).toBe('planet');
  });

  it('renders details panel when satellite is focused and cached in planet scope', async () => {
    await act(async () => {
      render(
        <SpatialEntityProvider>
          <PlanetView
            planetId="earth"
            initialCorpus={corpus}
            locationPathname="/planet/earth"
            locationSearch="?focus=moon"
          />
        </SpatialEntityProvider>,
      );
    });

    expect(screen.getByTestId('planet-view-root')).toBeInTheDocument();
    expect(screen.getByTestId('details-panel')).toBeInTheDocument();
  });

  it('renders directions panel when route query is provided', async () => {
    await act(async () => {
      render(
        <SpatialEntityProvider>
          <PlanetView
            planetId="earth"
            initialCorpus={corpus}
            locationPathname="/planet/earth"
            locationSearch="?route=earth,mars"
          />
        </SpatialEntityProvider>,
      );
    });

    expect(screen.getByTestId('directions-panel')).toBeInTheDocument();
  });

  it('enables Objects in View toggle when planetary bodies are active and disables it when empty', async () => {
    const { rerender } = await act(async () =>
      render(
        <SpatialEntityProvider>
          <PlanetView
            planetId="earth"
            initialCorpus={corpus}
            locationPathname="/planet/earth"
            locationSearch=""
          />
        </SpatialEntityProvider>,
      ),
    );

    expect(screen.getByTestId('spatial-shell-bodies-toggle')).toBeEnabled();

    await act(async () => {
      rerender(
        <SpatialEntityProvider>
          <PlanetView
            planetId="unseeded-planet"
            initialCorpus={[]}
            locationPathname="/planet/unseeded-planet"
            locationSearch=""
          />
        </SpatialEntityProvider>,
      );
    });

    expect(screen.getByTestId('spatial-shell-bodies-toggle')).toBeDisabled();
  });

  it('omits LayerCard on /planet/earth even with ?layer=, and renders Discover workspace, breadcrumbs, LayerCard, and no Search on /discover/planet/earth', async () => {
    await seedLayerRuntime({ manifestIds: ['canon-project-hail-mary'] });
    try {
      const { rerender } = await act(async () =>
        render(
          <SpatialEntityProvider>
            <PlanetView
              planetId="earth"
              initialCorpus={corpus}
              locationPathname="/planet/earth"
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
            <PlanetView
              planetId="earth"
              initialCorpus={corpus}
              locationPathname="/discover/planet/earth"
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
});
