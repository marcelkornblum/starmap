import React from 'react';
import { describe, it, expect } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import { BodiesPanel, hasActiveBodiesSummary } from '../components/domain/BodiesPanel';
import { SpatialEntityProvider } from '../components/canvas/entity/SpatialEntityProvider';
import { resolveGalacticInstrumentAperture } from '../services/details/galacticAperture';
import { extractNeighbourhoodBodies } from '../services/details/neighbourhoodBodiesExtractor';
import type { IsmStructureRecord } from '../types/ismOverlay';
import type { CompactSearchEntry } from '../utils/compactDataTypes';
import { buildIsmStructuresOverlay } from '../../scripts/pipeline/ismStructures';
import {
  buildGalaxyRegionsCatalog,
  loadGalaxyRegionsSeed,
} from '../../scripts/pipeline/galaxyField';

const renderWithProvider = (ui: React.ReactElement) =>
  render(<SpatialEntityProvider>{ui}</SpatialEntityProvider>);

const SYNTHETIC_ISM_STRUCTURES: readonly IsmStructureRecord[] = [
  {
    id: 'ism-synth-cavity',
    slug: 'ism-synth-cavity',
    name: 'Synthetic Local Cavity',
    kind: 'bubble',
    type: 'InterstellarMedium',
    positionPc: [5, 0, 0],
    radiusPc: 35,
    semiAxesPc: [35, 35, 35],
    yawDeg: 0,
    confidence: 'confirmed',
  },
  {
    id: 'ism-synth-near-cloud',
    slug: 'ism-synth-near-cloud',
    name: 'Synthetic Near Cloud',
    kind: 'cloud',
    type: 'InterstellarMedium',
    positionPc: [12, 0, 0],
    radiusPc: 10,
    semiAxesPc: [10, 10, 10],
    yawDeg: 15,
    confidence: 'confirmed',
  },
  {
    id: 'ism-synth-rim-cloud',
    slug: 'ism-synth-rim-cloud',
    name: 'Synthetic Rim Cloud',
    kind: 'cloud',
    type: 'InterstellarMedium',
    positionPc: [140, 0, 0],
    radiusPc: 15,
    semiAxesPc: [15, 15, 15],
    yawDeg: 30,
    confidence: 'candidate',
  },
];

const SYNTHETIC_SPARSE_CORPUS: readonly CompactSearchEntry[] = [
  {
    i: 'synth-origin-star',
    n: 'Synthetic Origin Star',
    p: [0, 0, 0],
    m: [0, 'G2V', 1],
    c: 'stars',
  },
  {
    i: 'synth-rim-star',
    n: 'Synthetic Rim Star',
    p: [142, 0, 0],
    m: [142, 'K1V', 0],
    c: 'stars',
  },
];

describe('Neighbourhood ISM Integration', () => {
  describe('Dynamic ISM Aperture Population in <BodiesPanel scope="neighbourhood" />', () => {
    it('populates overlapping cavity and near cloud at [0, 0, 0] while excluding distant rim cloud', () => {
      const aperture = resolveGalacticInstrumentAperture({
        corpus: SYNTHETIC_SPARSE_CORPUS,
        liveApertureCenterPc: [0, 0, 0],
        liveApertureRadiusPc: 20,
      });

      const summary = extractNeighbourhoodBodies({
        corpus: SYNTHETIC_SPARSE_CORPUS,
        aperture,
        ismStructures: SYNTHETIC_ISM_STRUCTURES,
      });

      expect(hasActiveBodiesSummary(summary)).toBe(true);
      renderWithProvider(<BodiesPanel elements={summary} />);

      const panel = screen.getByTestId('bodies-panel');
      expect(panel).toHaveAttribute('data-scope', 'neighbourhood');

      const ismList = screen.getByTestId('bodies-neighbourhood-ism-list');
      expect(
        screen.getByRole('heading', { level: 3, name: 'Interstellar Medium' }),
      ).toBeInTheDocument();
      const ismRows = within(ismList).getAllByTestId('bodies-neighbourhood-ism-item');
      const cavityRow = ismRows.find(
        (row) => row.getAttribute('data-ism-id') === 'ism-synth-cavity',
      );
      const nearCloudRow = ismRows.find(
        (row) => row.getAttribute('data-ism-id') === 'ism-synth-near-cloud',
      );
      const rimCloudRow = ismRows.find(
        (row) => row.getAttribute('data-ism-id') === 'ism-synth-rim-cloud',
      );

      expect(cavityRow).toBeDefined();
      expect(cavityRow).toHaveAttribute('data-ism-kind', 'bubble');
      expect(nearCloudRow).toBeDefined();
      expect(nearCloudRow).toHaveAttribute('data-ism-kind', 'cloud');
      expect(rimCloudRow).toBeUndefined();
    });

    it('updates dynamically when instrument moves to [140, 0, 0] (rim cloud enters, near cloud exits)', () => {
      const initialAperture = resolveGalacticInstrumentAperture({
        corpus: SYNTHETIC_SPARSE_CORPUS,
        liveApertureCenterPc: [0, 0, 0],
        liveApertureRadiusPc: 20,
      });
      const initialSummary = extractNeighbourhoodBodies({
        corpus: SYNTHETIC_SPARSE_CORPUS,
        aperture: initialAperture,
        ismStructures: SYNTHETIC_ISM_STRUCTURES,
      });

      const movedAperture = resolveGalacticInstrumentAperture({
        corpus: SYNTHETIC_SPARSE_CORPUS,
        liveApertureCenterPc: [140, 0, 0],
        liveApertureRadiusPc: 25,
      });
      const movedSummary = extractNeighbourhoodBodies({
        corpus: SYNTHETIC_SPARSE_CORPUS,
        aperture: movedAperture,
        ismStructures: SYNTHETIC_ISM_STRUCTURES,
      });

      const { rerender } = renderWithProvider(<BodiesPanel elements={initialSummary} />);
      const initialRows = screen.getAllByTestId('bodies-neighbourhood-ism-item');
      expect(
        initialRows.some((row) => row.getAttribute('data-ism-id') === 'ism-synth-near-cloud'),
      ).toBe(true);
      expect(
        initialRows.some((row) => row.getAttribute('data-ism-id') === 'ism-synth-rim-cloud'),
      ).toBe(false);

      rerender(
        <SpatialEntityProvider>
          <BodiesPanel elements={movedSummary} />
        </SpatialEntityProvider>,
      );

      const ismList = screen.getByTestId('bodies-neighbourhood-ism-list');
      const movedRows = within(ismList).getAllByTestId('bodies-neighbourhood-ism-item');
      const rimCloudRow = movedRows.find(
        (row) => row.getAttribute('data-ism-id') === 'ism-synth-rim-cloud',
      );
      expect(rimCloudRow).toBeDefined();
      expect(rimCloudRow).toHaveAttribute('data-ism-kind', 'cloud');
      expect(
        movedRows.some((row) => row.getAttribute('data-ism-id') === 'ism-synth-near-cloud'),
      ).toBe(false);
      expect(
        movedRows.some((row) => row.getAttribute('data-ism-id') === 'ism-synth-cavity'),
      ).toBe(false);
    });

    it('retains overlapping ISM structures and active status under dense star-field cutoff with empty systems', () => {
      const denseCorpus: readonly CompactSearchEntry[] = Array.from(
        { length: 120 },
        (_, i): CompactSearchEntry => ({
          i: `synth-dense-star-${i}`,
          n: `Synthetic Dense Star ${i}`,
          p: [0.05 * i, 0, 0],
          m: [0.05 * i, 'G2V', 0],
          c: 'stars',
        }),
      );

      const aperture = resolveGalacticInstrumentAperture({
        corpus: denseCorpus,
        liveApertureCenterPc: [0, 0, 0],
        liveApertureRadiusPc: 20,
        maxActiveEntities: 40,
      });

      expect(aperture.apertureIds.size).toBe(0);

      const summary = extractNeighbourhoodBodies({
        corpus: denseCorpus,
        aperture,
        ismStructures: SYNTHETIC_ISM_STRUCTURES,
      });

      expect(summary.systems).toEqual([]);
      expect(hasActiveBodiesSummary(summary)).toBe(true);

      renderWithProvider(<BodiesPanel elements={summary} />);

      expect(screen.queryByTestId('bodies-neighbourhood-systems-empty')).toBeNull();
      const ismList = screen.getByTestId('bodies-neighbourhood-ism-list');
      const ismRows = within(ismList).getAllByTestId('bodies-neighbourhood-ism-item');
      expect(
        ismRows.some((row) => row.getAttribute('data-ism-id') === 'ism-synth-cavity'),
      ).toBe(true);
      expect(
        ismRows.some((row) => row.getAttribute('data-ism-id') === 'ism-synth-near-cloud'),
      ).toBe(true);
      expect(
        ismRows.some((row) => row.getAttribute('data-ism-id') === 'ism-synth-rim-cloud'),
      ).toBe(false);
    });
  });

  describe('Cross-Scale Twist-Free Local Bubble Continuity (GV-011)', () => {
    it('aligns local-bubble centre, semi-axes, yawDeg, and confirmed confidence identically across galactic-structures.json and galaxy-regions.json', () => {
      const ismOverlay = buildIsmStructuresOverlay();
      const galaxyCatalog = buildGalaxyRegionsCatalog(loadGalaxyRegionsSeed());

      const ismLocalBubble = ismOverlay.structures.find(
        (structure) => structure.id === 'local-bubble',
      );
      const galaxyLocalBubble = galaxyCatalog.regions.find(
        (region) => region.id === 'local-bubble',
      );

      expect(ismLocalBubble).toBeDefined();
      expect(galaxyLocalBubble).toBeDefined();
      if (!ismLocalBubble || !galaxyLocalBubble) {
        throw new Error('Expected local-bubble entry in both ISM overlay and galaxy regions catalogue.');
      }

      const primaryHull = galaxyLocalBubble.hulls?.[0];
      expect(primaryHull).toBeDefined();
      if (!primaryHull) {
        throw new Error('Expected primary hull for local-bubble in galaxy-regions.json.');
      }

      expect(ismLocalBubble.positionPc).toEqual([
        galaxyLocalBubble.positionKpc[0] * 1000,
        galaxyLocalBubble.positionKpc[1] * 1000,
        galaxyLocalBubble.positionKpc[2] * 1000,
      ]);
      expect(ismLocalBubble.positionPc).toEqual([
        primaryHull.positionKpc[0] * 1000,
        primaryHull.positionKpc[1] * 1000,
        primaryHull.positionKpc[2] * 1000,
      ]);

      expect(ismLocalBubble.semiAxesPc).toEqual([
        primaryHull.semiAxesKpc[0] * 1000,
        primaryHull.semiAxesKpc[1] * 1000,
        primaryHull.semiAxesKpc[2] * 1000,
      ]);

      expect(ismLocalBubble.yawDeg).toBe(primaryHull.yawDeg);
      expect(ismLocalBubble.confidence).toBe('confirmed');
      expect(galaxyLocalBubble.confidence).toBe('confirmed');

      const solAperture = resolveGalacticInstrumentAperture({
        corpus: [],
        liveApertureCenterPc: [0, 0, 0],
        liveApertureRadiusPc: 20,
      });
      const solSummary = extractNeighbourhoodBodies({
        corpus: [],
        aperture: solAperture,
        ismStructures: ismOverlay.structures,
      });

      expect(
        solSummary.ismStructures?.some((structure) => structure.id === 'local-bubble'),
      ).toBe(true);
    });
  });
});
