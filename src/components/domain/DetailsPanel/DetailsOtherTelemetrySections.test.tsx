import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { DetailsStructureTelemetrySection } from './DetailsOtherTelemetrySections';

describe('<DetailsStructureTelemetrySection />', () => {
  it('returns null when structureTelemetry is absent', () => {
    const { container } = render(
      <DetailsStructureTelemetrySection structureTelemetry={null} entityId="hyades" />,
    );
    expect(container.firstChild).toBeNull();
  });

  it('renders all rich structured telemetry rows for a galactic structure', () => {
    render(
      <DetailsStructureTelemetrySection
        entityId="cmz"
        structureTelemetry={{
          structureType: 'InterstellarMedium',
          structureTypeLabel: 'Interstellar Medium',
          symbolType: 'ism',
          confidence: 'candidate',
          sourceCitation: 'Henshaw et al. 2023',
          designations: ['CMZ', 'Galactic Centre Gas Ring'],
          distance: { value: 8.18, unit: 'kpc' },
          distanceUncertainty: { value: 0.25, unit: 'kpc' },
          radius: { value: 1.25, unit: 'kpc' },
          dimensions: {
            value: '1.25 × 0.82 × 0.41',
            semiAxes: [1.25, 0.82, 0.41],
            unit: 'kpc',
          },
          vlsr: { value: -6.54, unit: 'km/s' },
          mass: { value: 30000000, unit: 'M☉' },
          age: { value: 1.25, unit: 'Gyr' },
          memberCount: 420,
        }}
      />,
    );

    expect(screen.getByTestId('details-structure-telemetry-section')).toBeInTheDocument();
    expect(screen.getByTestId('details-structure-telemetry-type')).toHaveTextContent('Interstellar Medium');
    expect(screen.getByTestId('details-structure-telemetry-confidence')).toHaveTextContent('candidate');
    expect(screen.getByTestId('confidence-pip-wrapper')).toHaveAttribute('data-confidence', 'candidate');
    expect(screen.getByTestId('details-structure-telemetry-source')).toHaveTextContent('Henshaw et al. 2023');
    expect(screen.getByTestId('details-structure-telemetry-distance')).toHaveTextContent('8.18 ± 0.25');
    expect(screen.getByTestId('details-structure-telemetry-distance')).toHaveTextContent('kpc');
    expect(screen.getByTestId('details-structure-telemetry-dimensions')).toHaveTextContent('1.25 × 0.82 × 0.41');
    expect(screen.getByTestId('details-structure-telemetry-radius')).toHaveTextContent('1.25');
    expect(screen.getByTestId('details-structure-telemetry-vlsr')).toHaveTextContent('-6.54');
    expect(screen.getByTestId('details-structure-telemetry-vlsr')).toHaveTextContent('km/s');
    expect(screen.getByTestId('details-structure-telemetry-mass')).toHaveTextContent('30000000');
    expect(screen.getByTestId('details-structure-telemetry-mass')).toHaveTextContent('M☉');
    expect(screen.getByTestId('details-structure-telemetry-age')).toHaveTextContent('1.25');
    expect(screen.getByTestId('details-structure-telemetry-age')).toHaveTextContent('Gyr');
    expect(screen.getByTestId('details-structure-telemetry-members')).toHaveTextContent('420');
    expect(screen.getByTestId('details-structure-telemetry-designations')).toHaveTextContent(
      'CMZ, Galactic Centre Gas Ring',
    );
  });
});
