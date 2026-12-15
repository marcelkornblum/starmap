import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import type { GalaxyBodyRegionItem } from '../../../services/details/detailsHierarchyTypes';
import { Stack } from '../../interface';
import {
  BodiesGalaxyRegionRow,
  type BodiesGalaxyRegionRowProps,
} from './BodiesGalaxyRegionRow';

const FOCUSED_ORIGIN_REGION: GalaxyBodyRegionItem = {
  id: 'reg-origin',
  slug: 'reg-origin',
  name: 'Origin Marker',
  kind: 'origin',
  reticleType: 'star',
  confidence: 'confirmed',
  regime: 'empirical',
  href: '/galaxy?focus=reg-origin',
  isFocused: true,
  isSelected: false,
  distanceFromFocus: { value: 0, unit: 'kpc' },
  heliocentricDistance: { value: 0, unit: 'kpc' },
  galactocentricRadius: { value: 8.178, unit: 'kpc' },
};

const HULL_CANDIDATE_REGION: GalaxyBodyRegionItem = {
  id: 'reg-cloud',
  slug: 'reg-cloud',
  name: 'Filament Cloud',
  kind: 'cloud',
  reticleType: 'nebula',
  confidence: 'candidate',
  regime: 'radio-kinematic',
  href: '/galaxy?focus=reg-cloud',
  isFocused: false,
  isSelected: false,
  distanceFromFocus: { value: 0.42, unit: 'kpc' },
  heliocentricDistance: { value: 0.42, unit: 'kpc' },
  galactocentricRadius: { value: 8.3, unit: 'kpc' },
  span: { value: 1.4, unit: 'kpc' },
};

const PROJECTED_REGION: GalaxyBodyRegionItem = {
  id: 'reg-arm',
  slug: 'reg-arm',
  name: 'Outer Arm Segment',
  kind: 'arm',
  reticleType: 'stellar-cluster',
  confidence: 'projected',
  regime: 'parametric',
  href: '/galaxy?focus=reg-arm',
  isFocused: false,
  isSelected: false,
  distanceFromFocus: { value: 4.82, unit: 'kpc' },
  heliocentricDistance: { value: 4.82, unit: 'kpc' },
  galactocentricRadius: { value: 13.0, unit: 'kpc' },
};

describe('BodiesGalaxyRegionRow', () => {
  it('renders data attributes, stretched link, reticle symbol, and focused origin badge when distance is 0', () => {
    render(
      <Stack as="ul">
        <BodiesGalaxyRegionRow
          region={FOCUSED_ORIGIN_REGION}
          isItemFocused={true}
          isItemSelected={false}
          isItemHovered={false}
        />
      </Stack>,
    );

    const row = screen.getByTestId('bodies-galaxy-region-item');
    expect(row).toHaveAttribute('data-region-id', 'reg-origin');
    expect(row).toHaveAttribute('data-region-kind', 'origin');
    expect(row).toHaveAttribute('data-focused', 'true');
    expect(row).not.toHaveAttribute('data-selected');

    const link = screen.getByTestId('bodies-galaxy-region-link');
    expect(link).toHaveAttribute('href', '/galaxy?focus=reg-origin');
    expect(link).toHaveAttribute('data-stretch-link', 'true');
    expect(screen.getByTestId('bodies-galaxy-region-reticle')).toHaveAttribute(
      'data-celestial-badge',
      'star',
    );

    expect(screen.getByTestId('bodies-focused-origin-badge')).toBeInTheDocument();
    expect(screen.getByText('Focused')).toBeInTheDocument();
    expect(screen.getByTestId('bodies-galaxy-region-distance')).toHaveTextContent('0kpc');
    expect(screen.getByTestId('bodies-galaxy-region-confidence')).toHaveTextContent('Confirmed');
    expect(screen.getByTestId('bodies-galaxy-region-confidence')).toHaveAttribute(
      'data-confidence',
      'confirmed',
    );
    expect(screen.queryByTestId('bodies-galaxy-region-span')).toBeNull();
  });

  it('renders selected/hovered attributes, distance in kpc, canonical Candidate badge, and optional span', () => {
    render(
      <Stack as="ul">
        <BodiesGalaxyRegionRow
          region={HULL_CANDIDATE_REGION}
          isItemFocused={false}
          isItemSelected={true}
          isItemHovered={true}
        />
      </Stack>,
    );

    const row = screen.getByTestId('bodies-galaxy-region-item');
    expect(row).toHaveAttribute('data-selected', 'true');
    expect(row).toHaveAttribute('data-hovered', 'true');
    expect(screen.queryByTestId('bodies-focused-origin-badge')).toBeNull();

    expect(screen.getByTestId('bodies-galaxy-region-distance')).toHaveTextContent('0.42kpc');
    expect(screen.getByTestId('bodies-galaxy-region-confidence')).toHaveTextContent('Candidate');
    expect(screen.getByTestId('bodies-galaxy-region-confidence')).toHaveAttribute(
      'data-confidence',
      'candidate',
    );
    expect(screen.getByTestId('bodies-galaxy-region-span')).toHaveTextContent('1.4kpc');
  });

  it('renders canonical Projected confidence label for projected regions', () => {
    render(
      <Stack as="ul">
        <BodiesGalaxyRegionRow
          region={PROJECTED_REGION}
          isItemFocused={false}
          isItemSelected={false}
          isItemHovered={false}
        />
      </Stack>,
    );

    const badge = screen.getByTestId('bodies-galaxy-region-confidence');
    expect(badge).toHaveTextContent('Projected');
    expect(badge).toHaveAttribute('data-confidence', 'projected');
  });

  it('handles mouseEnter, mouseLeave, focus, and blur hover callbacks', () => {
    const onHoverEntity = vi.fn();
    render(
      <Stack as="ul">
        <BodiesGalaxyRegionRow
          region={HULL_CANDIDATE_REGION}
          isItemFocused={false}
          isItemSelected={false}
          isItemHovered={false}
          onHoverEntity={onHoverEntity}
        />
      </Stack>,
    );

    const row = screen.getByTestId('bodies-galaxy-region-item');
    fireEvent.mouseEnter(row);
    expect(onHoverEntity).toHaveBeenCalledWith('reg-cloud');
    fireEvent.mouseLeave(row);
    expect(onHoverEntity).toHaveBeenCalledWith(null);
    fireEvent.focus(row);
    expect(onHoverEntity).toHaveBeenCalledWith('reg-cloud');
    fireEvent.blur(row);
    expect(onHoverEntity).toHaveBeenCalledWith(null);
  });

  it('compares row props structurally via React.memo comparator', () => {
    const compare = (
      BodiesGalaxyRegionRow as unknown as {
        compare?: (prev: BodiesGalaxyRegionRowProps, next: BodiesGalaxyRegionRowProps) => boolean;
      }
    ).compare;

    expect(compare).toBeTypeOf('function');
    expect(
      compare?.(
        {
          region: HULL_CANDIDATE_REGION,
          isItemFocused: false,
          isItemSelected: false,
          isItemHovered: false,
        },
        {
          region: { ...HULL_CANDIDATE_REGION },
          isItemFocused: false,
          isItemSelected: false,
          isItemHovered: false,
        },
      ),
    ).toBe(true);

    expect(
      compare?.(
        {
          region: HULL_CANDIDATE_REGION,
          isItemFocused: false,
          isItemSelected: false,
          isItemHovered: false,
        },
        {
          region: { ...HULL_CANDIDATE_REGION, confidence: 'confirmed' },
          isItemFocused: false,
          isItemSelected: false,
          isItemHovered: false,
        },
      ),
    ).toBe(false);
  });
});
