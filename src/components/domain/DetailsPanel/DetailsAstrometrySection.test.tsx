import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { DetailsAstrometrySection } from './DetailsAstrometrySection';

describe('<DetailsAstrometrySection />', () => {
  it('renders System ID, Sector, and pc coordinates for non-structure entities', () => {
    render(
      <DetailsAstrometrySection
        entityId="tau-ceti"
        systemId="tau-ceti"
        sectorId="sector_01"
        coordinatesPc={[-0.94, 2.37, -2.93]}
        focusedKind="system"
      />,
    );

    expect(screen.getByTestId('details-astrometry-system-id')).toHaveTextContent('tau-ceti');
    expect(screen.getByTestId('details-astrometry-sector')).toHaveTextContent('sector_01');
    expect(screen.getByText('Coordinates (Galactic pc)')).toBeInTheDocument();
    expect(screen.getByTestId('details-astrometry-coords')).toHaveTextContent('-0.94, 2.37, -2.93');
  });

  it('omits System ID and Sector and formats kpc coordinates when distance >= 500 pc for structures', () => {
    render(
      <DetailsAstrometrySection
        entityId="sagittarius-a-star"
        systemId="sagittarius-a-star"
        sectorId="sector_macro"
        coordinatesPc={[8178, -125, 42]}
        focusedKind="structure"
      />,
    );

    expect(screen.queryByTestId('details-astrometry-system-id')).toBeNull();
    expect(screen.queryByTestId('details-astrometry-sector')).toBeNull();
    expect(screen.getByText('Coordinates (Galactic kpc)')).toBeInTheDocument();
    expect(screen.getByTestId('details-astrometry-coords')).toHaveTextContent('8.178, -0.125, 0.042');
    expect(screen.getByTestId('details-astrometry-coords')).toHaveTextContent('kpc');
  });

  it('omits System ID and Sector and keeps pc coordinates when distance < 500 pc for structures', () => {
    render(
      <DetailsAstrometrySection
        entityId="hyades"
        systemId="hyades"
        sectorId="sector_local"
        coordinatesPc={[-44.3, 0.3, -17.1]}
        focusedKind="structure"
      />,
    );

    expect(screen.queryByTestId('details-astrometry-system-id')).toBeNull();
    expect(screen.queryByTestId('details-astrometry-sector')).toBeNull();
    expect(screen.getByText('Coordinates (Galactic pc)')).toBeInTheDocument();
    expect(screen.getByTestId('details-astrometry-coords')).toHaveTextContent('-44.3, 0.3, -17.1');
    expect(screen.getByTestId('details-astrometry-coords')).toHaveTextContent('pc');
  });
});
