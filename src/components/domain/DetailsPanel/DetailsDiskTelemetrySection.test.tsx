import { describe, it, expect } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import { DetailsDiskTelemetrySection } from './DetailsDiskTelemetrySection';
import type { FocusedDiskTelemetry } from '../../../services/details/detailsTelemetryTypes';

describe('DetailsDiskTelemetrySection', () => {
  const baseDiskTelemetry: FocusedDiskTelemetry = {
    classification: 'debris-disk',
    classificationLabel: 'Debris Disk',
    innerRadiusAu: 30,
    outerRadiusAu: 150,
    semiMajorAxisAu: 90,
    composition: 'Silicate dust & planetesimals',
  };

  it('renders canonical Confirmed, Candidate, and Projected confidence badges', () => {
    const cases = [
      { confidence: 'confirmed', label: 'Confirmed' },
      { confidence: 'candidate', label: 'Candidate' },
      { confidence: 'projected', label: 'Projected' },
    ] as const;

    for (const { confidence, label } of cases) {
      const { unmount } = render(
        <DetailsDiskTelemetrySection
          diskTelemetry={{ ...baseDiskTelemetry, confidence }}
          entityId="fomalhaut-disk"
        />,
      );

      const datumValue = screen.getByTestId('details-disk-telemetry-confidence');
      const badge = within(datumValue).getByText(label);
      expect(badge).toHaveAttribute('data-confidence', confidence);
      unmount();
    }
  });
});
