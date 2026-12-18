import { describe, it, expect } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import { DetailsPlanetTelemetrySection } from './DetailsPlanetTelemetrySection';
import type { FocusedPlanetTelemetry } from '../../../services/details/detailsTelemetryTypes';

describe('DetailsPlanetTelemetrySection (AUD-024 / DEC-R019)', () => {
  const baseTelemetry: FocusedPlanetTelemetry = {
    composition: 'terrestrial',
    isHabitableCandidate: false,
    semiMajorAxisAu: 1.0,
    isProjectedOrbit: false,
    periodDays: 365.25,
    isTidallyLocked: false,
    hazardCount: 0,
    hazards: [],
  };

  it('renders standard semi-major axis without ConfidencePip when isProjectedOrbit is false or absent', () => {
    render(
      <DetailsPlanetTelemetrySection
        planetTelemetry={baseTelemetry}
        entityId="earth-analog"
      />,
    );

    const axisElement = screen.getByTestId('details-planet-telemetry-axis');
    expect(axisElement.textContent).toContain('1');
    expect(screen.queryByTestId('confidence-pip-wrapper')).toBeNull();
  });

  it('renders ConfidencePip with projected status when isProjectedOrbit is true', () => {
    const projectedTelemetry: FocusedPlanetTelemetry = {
      ...baseTelemetry,
      semiMajorAxisAu: 0.052,
      isProjectedOrbit: true,
    };

    render(
      <DetailsPlanetTelemetrySection
        planetTelemetry={projectedTelemetry}
        entityId="projected-planet"
      />,
    );

    const axisElement = screen.getByTestId('details-planet-telemetry-axis');
    expect(axisElement.textContent).toContain('0.052');

    const pip = within(axisElement).getByTestId('confidence-pip-wrapper');
    expect(pip).toBeDefined();
    const isProjected =
      pip.getAttribute('data-level') === 'projected' ||
      pip.getAttribute('data-confidence') === 'projected';
    expect(isProjected).toBe(true);

    const trigger = within(axisElement).getByRole('button', {
      name: /projected confidence/i,
    });
    expect(trigger).toBeDefined();
  });
});
