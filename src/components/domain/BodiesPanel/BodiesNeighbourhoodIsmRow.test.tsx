import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import type { NeighbourhoodBodyIsmItem } from '../../../services/details/detailsHierarchyTypes';
import { Stack } from '../../interface';
import {
  BodiesNeighbourhoodIsmRow,
  type BodiesNeighbourhoodIsmRowProps,
} from './BodiesNeighbourhoodIsmRow';

const CLOUD_ITEM: NeighbourhoodBodyIsmItem = {
  id: 'ism-test-cloud',
  slug: 'ism-test-cloud',
  name: 'Test Cloud Alpha',
  kind: 'cloud',
  confidence: 'confirmed',
  distanceFromFocus: { value: 4.12, unit: 'pc' },
  extent: { value: 3, unit: 'pc' },
  href: '/neighbourhood?focus=ism-test-cloud',
  isFocused: false,
  isSelected: false,
};

const FOCUSED_CAVITY_ITEM: NeighbourhoodBodyIsmItem = {
  id: 'ism-test-cavity',
  slug: 'ism-test-cavity',
  name: 'Test Cavity Beta',
  kind: 'bubble',
  confidence: 'candidate',
  distanceFromFocus: { value: 0, unit: 'pc' },
  extent: { value: 150, unit: 'pc' },
  href: '/neighbourhood?focus=ism-test-cavity',
  isFocused: true,
  isSelected: false,
};

describe('BodiesNeighbourhoodIsmRow', () => {
  it('renders title, href, stretched link, reticle symbol, confidence badge, kind caption, and pc quantities for a cloud', () => {
    render(
      <Stack as="ul">
        <BodiesNeighbourhoodIsmRow
          structure={CLOUD_ITEM}
          isItemFocused={false}
          isItemSelected={false}
          isItemHovered={false}
        />
      </Stack>,
    );

    const row = screen.getByTestId('bodies-neighbourhood-ism-item');
    expect(row).toHaveAttribute('data-ism-id', 'ism-test-cloud');
    expect(row).toHaveAttribute('data-ism-kind', 'cloud');
    expect(row).not.toHaveAttribute('data-selected');
    expect(row).not.toHaveAttribute('data-focused');
    expect(row).not.toHaveAttribute('data-hovered');

    const link = screen.getByTestId('bodies-neighbourhood-ism-link');
    expect(link).toHaveTextContent('Test Cloud Alpha');
    expect(link).toHaveAttribute('href', '/neighbourhood?focus=ism-test-cloud');
    expect(link).toHaveAttribute('data-stretch-link', 'true');

    expect(screen.getByTestId('bodies-neighbourhood-ism-reticle')).toHaveAttribute(
      'data-celestial-badge',
      'ism',
    );
    expect(screen.getByTestId('bodies-neighbourhood-ism-distance')).toHaveTextContent('4.12pc');

    const confidenceBadge = screen.getByTestId('bodies-neighbourhood-ism-confidence');
    expect(confidenceBadge).toHaveTextContent('Confirmed');
    expect(confidenceBadge).toHaveAttribute('data-confidence', 'confirmed');

    const kindLabel = screen.getByTestId('bodies-neighbourhood-ism-kind');
    expect(kindLabel).toHaveTextContent('Cloud');
    expect(kindLabel).not.toHaveAttribute('data-status');
    expect(screen.getByTestId('bodies-neighbourhood-ism-extent')).toHaveTextContent('3pc');
  });

  it('renders focused origin badge and Cavity caption for a focused bubble at 0 pc', () => {
    render(
      <Stack as="ul">
        <BodiesNeighbourhoodIsmRow
          structure={FOCUSED_CAVITY_ITEM}
          isItemFocused={true}
          isItemSelected={false}
          isItemHovered={false}
        />
      </Stack>,
    );

    const row = screen.getByTestId('bodies-neighbourhood-ism-item');
    expect(row).toHaveAttribute('data-ism-id', 'ism-test-cavity');
    expect(row).toHaveAttribute('data-ism-kind', 'bubble');
    expect(row).toHaveAttribute('data-selected', 'true');
    expect(row).toHaveAttribute('data-focused', 'true');

    expect(screen.getByTestId('bodies-focused-origin-badge')).toBeInTheDocument();
    expect(screen.getByText('Focused')).toBeInTheDocument();
    expect(screen.getByTestId('bodies-neighbourhood-ism-distance')).toHaveTextContent('0pc');
    expect(screen.getByTestId('bodies-neighbourhood-ism-confidence')).toHaveTextContent('Candidate');
    const kindLabel = screen.getByTestId('bodies-neighbourhood-ism-kind');
    expect(kindLabel).toHaveTextContent('Cavity');
    expect(kindLabel).not.toHaveAttribute('data-status');
    expect(screen.getByTestId('bodies-neighbourhood-ism-extent')).toHaveTextContent('150pc');
  });

  it('renders selected and hovered data attributes when selected or hovered', () => {
    render(
      <Stack as="ul">
        <BodiesNeighbourhoodIsmRow
          structure={CLOUD_ITEM}
          isItemFocused={false}
          isItemSelected={true}
          isItemHovered={true}
        />
      </Stack>,
    );

    const row = screen.getByTestId('bodies-neighbourhood-ism-item');
    expect(row).toHaveAttribute('data-selected', 'true');
    expect(row).toHaveAttribute('data-hovered', 'true');
    expect(row).not.toHaveAttribute('data-focused');
  });

  it('handles mouseEnter, mouseLeave, focus, and blur hover callbacks', () => {
    const onHoverEntity = vi.fn();
    render(
      <Stack as="ul">
        <BodiesNeighbourhoodIsmRow
          structure={CLOUD_ITEM}
          isItemFocused={false}
          isItemSelected={false}
          isItemHovered={false}
          onHoverEntity={onHoverEntity}
        />
      </Stack>,
    );

    const row = screen.getByTestId('bodies-neighbourhood-ism-item');
    fireEvent.mouseEnter(row);
    expect(onHoverEntity).toHaveBeenCalledWith('ism-test-cloud');
    fireEvent.mouseLeave(row);
    expect(onHoverEntity).toHaveBeenCalledWith(null);
    fireEvent.focus(row);
    expect(onHoverEntity).toHaveBeenCalledWith('ism-test-cloud');
    fireEvent.blur(row);
    expect(onHoverEntity).toHaveBeenCalledWith(null);
  });

  it('compares row props structurally via React.memo comparator', () => {
    const compare = (
      BodiesNeighbourhoodIsmRow as unknown as {
        compare?: (prev: BodiesNeighbourhoodIsmRowProps, next: BodiesNeighbourhoodIsmRowProps) => boolean;
      }
    ).compare;

    expect(compare).toBeTypeOf('function');
    expect(
      compare?.(
        {
          structure: CLOUD_ITEM,
          isItemFocused: false,
          isItemSelected: false,
          isItemHovered: false,
        },
        {
          structure: {
            ...CLOUD_ITEM,
            distanceFromFocus: { ...CLOUD_ITEM.distanceFromFocus },
            extent: { ...CLOUD_ITEM.extent },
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
          structure: CLOUD_ITEM,
          isItemFocused: false,
          isItemSelected: false,
          isItemHovered: false,
        },
        {
          structure: { ...CLOUD_ITEM },
          isItemFocused: false,
          isItemSelected: true,
          isItemHovered: false,
        },
      ),
    ).toBe(false);

    expect(
      compare?.(
        {
          structure: CLOUD_ITEM,
          isItemFocused: false,
          isItemSelected: false,
          isItemHovered: false,
        },
        {
          structure: { ...CLOUD_ITEM, extent: { value: 6, unit: 'pc' } },
          isItemFocused: false,
          isItemSelected: false,
          isItemHovered: false,
        },
      ),
    ).toBe(false);
  });
});
