import { describe, expect, it } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import { DetailsGalaxyRegionSection } from './DetailsGalaxyRegionSection';
import type { FocusedGalaxyRegionTelemetry } from '../../../services/details/detailsEntityTypes';

const baseTelemetry: FocusedGalaxyRegionTelemetry = {
  regionKind: 'arm',
  confidence: 'candidate',
  regime: 'radio-kinematic',
  provenance: 'Reid et al. 2019 VLBI maser parallaxes',
  summary: 'Local spiral segment hosting nearby star-forming complexes.',
  galactocentricRadius: { value: 8.15, unit: 'kpc' },
  heliocentricDistance: { value: 0.45, unit: 'kpc' },
  span: { value: 3.2, unit: 'kpc' },
  hullCount: 2,
  coordinatesKpc: [0.32, -0.31, 0.02],
};

describe('<DetailsGalaxyRegionSection />', () => {
  it('returns null when telemetry is null or undefined', () => {
    const { container } = render(<DetailsGalaxyRegionSection telemetry={null} />);
    expect(container.firstChild).toBeNull();
  });

  it('renders structured kpc telemetry, data regime, provenance, and zero pc/system/sector leakage', () => {
    render(<DetailsGalaxyRegionSection telemetry={baseTelemetry} />);

    const section = screen.getByTestId('details-galaxy-region-section');
    expect(section).toBeInTheDocument();

    const helio = screen.getByTestId('details-galaxy-region-heliocentric');
    expect(helio).toHaveAttribute('data-quantity', 'true');
    expect(helio.textContent).toContain('0.45');
    expect(helio.textContent).toContain('kpc');

    const galacto = screen.getByTestId('details-galaxy-region-galactocentric');
    expect(galacto).toHaveAttribute('data-quantity', 'true');
    expect(galacto.textContent).toContain('8.15');
    expect(galacto.textContent).toContain('kpc');

    const span = screen.getByTestId('details-galaxy-region-span');
    expect(span).toHaveAttribute('data-quantity', 'true');
    expect(span.textContent).toContain('3.2');
    expect(span.textContent).toContain('kpc');

    const coords = screen.getByTestId('galaxy-region-coordinates');
    expect(coords).toHaveAttribute('data-quantity', 'true');
    expect(coords.textContent).toContain('0.32, -0.31, 0.02');
    expect(coords.textContent).toContain('kpc');

    expect(screen.getByTestId('details-galaxy-region-regime').textContent).toBe('Radio-Kinematic');
    expect(screen.getByTestId('details-galaxy-region-provenance').textContent).toBe(
      'Reid et al. 2019 VLBI maser parallaxes',
    );

    expect(screen.queryByText('System ID')).toBeNull();
    expect(screen.queryByText('Sector')).toBeNull();
    expect(screen.queryByText('Coordinates (Galactic pc)')).toBeNull();
  });

  it('omits Extent row when span is undefined', () => {
    render(
      <DetailsGalaxyRegionSection
        telemetry={{
          ...baseTelemetry,
          span: undefined,
          hullCount: 0,
        }}
      />,
    );

    expect(screen.queryByTestId('details-galaxy-region-span')).toBeNull();
    expect(screen.queryByText('Extent')).toBeNull();
  });

  it('renders canonical Confirmed, Candidate, and Projected confidence badges and all Data Regime labels', () => {
    const cases = [
      { confidence: 'confirmed', confLabel: 'Confirmed', regime: 'empirical', regimeLabel: 'Empirical' },
      { confidence: 'candidate', confLabel: 'Candidate', regime: 'radio-kinematic', regimeLabel: 'Radio-Kinematic' },
      { confidence: 'projected', confLabel: 'Projected', regime: 'parametric', regimeLabel: 'Parametric' },
    ] as const;

    for (const { confidence, confLabel, regime, regimeLabel } of cases) {
      const { unmount } = render(
        <DetailsGalaxyRegionSection
          telemetry={{ ...baseTelemetry, confidence, regime }}
        />,
      );

      const confValue = screen.getByTestId('details-galaxy-region-confidence');
      const badge = within(confValue).getByText(confLabel);
      expect(badge).toHaveAttribute('data-confidence', confidence);
      expect(screen.getByTestId('details-galaxy-region-regime').textContent).toBe(regimeLabel);
      unmount();
    }
  });
});
