import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { Stack } from '../../../interface';
import {
  BodiesGalaxyRegionRow,
  type BodiesGalaxyRegionRowProps,
} from './BodiesGalaxyRegionRow';
import type { GalaxyBodyRegionItem } from '../../../../services/details/detailsHierarchyTypes';

const FOCUSED_ORIGIN_REGION: GalaxyBodyRegionItem = {
  id: 'cygnus-cavity',
  name: 'Cygnus Cavity',
  href: '/galaxy?focus=cygnus-cavity',
  tier: 'focused',
  reticleType: 'ism',
  categoryLabel: 'Superbubble Cavity',
  confidence: 'confirmed',
  distanceFromFocus: { value: 0, unit: 'kpc' },
  characteristicRadius: { value: 145, unit: 'pc' },
  isFocusedOrigin: true,
};

const ACTIVE_REGION: GalaxyBodyRegionItem = {
  id: 'carina-ridge',
  name: 'Carina Ridge',
  href: '/galaxy?focus=carina-ridge',
  tier: 'active',
  reticleType: 'nebula',
  categoryLabel: 'Molecular Cloud',
  confidence: 'candidate',
  distanceFromFocus: { value: 1.45, unit: 'kpc' },
  characteristicRadius: { value: 1.2, unit: 'kpc' },
};

const REGION_WITHOUT_RADIUS: GalaxyBodyRegionItem = {
  id: 'perseus-spur',
  name: 'Perseus Spur',
  href: '/galaxy?focus=perseus-spur',
  tier: 'selected',
  reticleType: 'barycentre',
  categoryLabel: 'Spiral Arm / Landmark',
  confidence: 'projected',
  distanceFromFocus: { value: 320, unit: 'pc' },
};

describe('BodiesGalaxyRegionRow', () => {
  it('renders focused origin row attributes, badge, radius, and confidence pip', () => {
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
    expect(row).toHaveAttribute('data-region-id', 'cygnus-cavity');
    expect(row).toHaveAttribute('data-tier', 'focused');
    expect(row).toHaveAttribute('data-focused', 'true');
    expect(row).not.toHaveAttribute('data-selected');
    expect(row).not.toHaveAttribute('data-hovered');

    const link = screen.getByTestId('bodies-galaxy-region-link');
    expect(link).toHaveAttribute('href', '/galaxy?focus=cygnus-cavity');
    expect(link).toHaveAttribute('data-stretch-link', 'true');
    expect(link).toHaveTextContent('Cygnus Cavity');

    expect(screen.getByTestId('bodies-galaxy-region-reticle')).toBeInTheDocument();
    const originBadge = screen.getByTestId('bodies-focused-origin-badge');
    expect(originBadge).toHaveTextContent('Focused');
    expect(originBadge).toHaveTextContent('0');
    expect(originBadge).toHaveTextContent('kpc');

    expect(screen.getByText('Superbubble Cavity')).toBeInTheDocument();
    const radius = screen.getByTestId('bodies-galaxy-region-radius');
    expect(radius).toHaveTextContent('145');
    expect(radius).toHaveTextContent('pc');

    const confidence = screen.getByTestId('confidence-pip-wrapper');
    expect(confidence).toHaveAttribute('data-confidence', 'confirmed');
  });

  it('renders distance quantity in kpc or pc when not focused origin and omits radius when undefined', () => {
    const { rerender } = render(
      <Stack as="ul">
        <BodiesGalaxyRegionRow
          region={ACTIVE_REGION}
          isItemFocused={false}
          isItemSelected={false}
          isItemHovered={false}
        />
      </Stack>,
    );

    expect(screen.queryByTestId('bodies-focused-origin-badge')).toBeNull();
    const distCluster = screen.getByTestId('bodies-galaxy-region-distance');
    expect(distCluster).toHaveTextContent('1.45');
    expect(distCluster).toHaveTextContent('kpc');
    expect(screen.getByTestId('bodies-galaxy-region-radius')).toHaveTextContent('1.2');
    expect(screen.getByTestId('bodies-galaxy-region-radius')).toHaveTextContent('kpc');
    expect(screen.getByTestId('confidence-pip-wrapper')).toHaveAttribute('data-confidence', 'candidate');

    rerender(
      <Stack as="ul">
        <BodiesGalaxyRegionRow
          region={REGION_WITHOUT_RADIUS}
          isItemFocused={false}
          isItemSelected={true}
          isItemHovered={true}
        />
      </Stack>,
    );

    const row = screen.getByTestId('bodies-galaxy-region-item');
    expect(row).toHaveAttribute('data-selected', 'true');
    expect(row).toHaveAttribute('data-hovered', 'true');
    expect(screen.getByTestId('bodies-galaxy-region-distance')).toHaveTextContent('320');
    expect(screen.getByTestId('bodies-galaxy-region-distance')).toHaveTextContent('pc');
    expect(screen.queryByTestId('bodies-galaxy-region-radius')).toBeNull();
    expect(screen.getByTestId('confidence-pip-wrapper')).toHaveAttribute('data-confidence', 'projected');
  });

  it('handles mouseEnter, mouseLeave, focus, and blur hover callbacks', () => {
    const handleHover = vi.fn();
    render(
      <Stack as="ul">
        <BodiesGalaxyRegionRow
          region={ACTIVE_REGION}
          isItemFocused={false}
          isItemSelected={false}
          isItemHovered={false}
          onHoverEntity={handleHover}
        />
      </Stack>,
    );

    const row = screen.getByTestId('bodies-galaxy-region-item');

    fireEvent.mouseEnter(row);
    expect(handleHover).toHaveBeenCalledWith('carina-ridge');

    fireEvent.mouseLeave(row);
    expect(handleHover).toHaveBeenCalledWith(null);

    fireEvent.focus(row);
    expect(handleHover).toHaveBeenCalledWith('carina-ridge');

    fireEvent.blur(row);
    expect(handleHover).toHaveBeenCalledWith(null);
  });

  it('compares region rows structurally via React.memo comparator', () => {
    const compare = (
      BodiesGalaxyRegionRow as unknown as {
        compare?: (
          prev: BodiesGalaxyRegionRowProps,
          next: BodiesGalaxyRegionRowProps,
        ) => boolean;
      }
    ).compare;

    expect(compare).toBeTypeOf('function');
    expect(
      compare?.(
        {
          region: ACTIVE_REGION,
          isItemFocused: false,
          isItemSelected: false,
          isItemHovered: false,
        },
        {
          region: {
            ...ACTIVE_REGION,
            distanceFromFocus: { ...ACTIVE_REGION.distanceFromFocus },
            characteristicRadius: ACTIVE_REGION.characteristicRadius
              ? { ...ACTIVE_REGION.characteristicRadius }
              : undefined,
          },
          isItemFocused: false,
          isItemSelected: false,
          isItemHovered: false,
        },
      ),
    ).toBe(true);

    expect(
      compare?.(
        {
          region: ACTIVE_REGION,
          isItemFocused: false,
          isItemSelected: false,
          isItemHovered: false,
        },
        {
          region: {
            ...ACTIVE_REGION,
            distanceFromFocus: { value: 2.1, unit: 'kpc' },
          },
          isItemFocused: false,
          isItemSelected: false,
          isItemHovered: false,
        },
      ),
    ).toBe(false);

    expect(
      compare?.(
        {
          region: ACTIVE_REGION,
          isItemFocused: false,
          isItemSelected: false,
          isItemHovered: false,
        },
        {
          region: ACTIVE_REGION,
          isItemFocused: false,
          isItemSelected: false,
          isItemHovered: true,
        },
      ),
    ).toBe(false);
  });
});
