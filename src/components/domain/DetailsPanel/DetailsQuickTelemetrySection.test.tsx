import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import type { FocusedStructureEntityDetails } from '../../../services/details/detailsEntityTypes';
import { DetailsQuickTelemetrySection } from './DetailsQuickTelemetrySection';

const structureDetails: FocusedStructureEntityDetails = {
  id: 'radcliffe-orion-a',
  systemId: 'radcliffe-orion-a',
  name: 'Orion A',
  systemName: 'Orion A',
  focusedKind: 'structure',
  reticleType: 'stellar-cluster',
  starCount: 0,
  planetCount: 0,
  planetCompositionBreakdown: [],
  planetCompositionSummary: '',
  hasHabitableCandidate: false,
  hazardCount: 0,
  hazards: [],
  hazardSummaryLabel: '0 hazards',
  systemSummary: 'Dense star-forming molecular filament.',
  systemSummarySegments: [{ kind: 'text', text: 'Dense star-forming molecular filament.' }],
  coordinatesPc: [-336, -158, -133],
  sectorId: 'sector_0',
  tags: [],
  directionsHref: '/galaxy?focus=radcliffe-orion-a&route=sol,radcliffe-orion-a',
  stars: [],
  planets: [],
  canonAnnotations: [],
  structureTelemetry: {
    structureType: 'InterstellarMedium',
    structureTypeLabel: 'Interstellar Medium',
    symbolType: 'ism',
    confidence: 'confirmed',
    sourceCitation: 'Zucker et al. 2020',
    distance: { value: 394.1, unit: 'pc' },
    distanceUncertainty: { value: 18.5, unit: 'pc' },
    dimensions: {
      value: '24 × 20 × 14',
      semiAxes: [24, 20, 14],
      unit: 'pc',
    },
    radius: { value: 24, unit: 'pc' },
  },
};

describe('<DetailsQuickTelemetrySection />', () => {
  it('renders key quick telemetry rows for focused galactic structures', () => {
    render(<DetailsQuickTelemetrySection details={structureDetails} />);

    const peek = screen.getByTestId('details-focused-entity-peek');
    expect(peek).toHaveTextContent('Interstellar Medium');
    expect(peek).toHaveTextContent('confirmed');
    expect(screen.getByTestId('confidence-pip-wrapper')).toHaveAttribute('data-confidence', 'confirmed');
    expect(peek).toHaveTextContent('394.1 ± 18.5');
    expect(peek).toHaveTextContent('pc');
    expect(peek).toHaveTextContent('24 × 20 × 14');
    expect(peek).toHaveTextContent('Zucker et al. 2020');
  });
});
